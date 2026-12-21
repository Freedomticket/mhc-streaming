import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import {
  AuthRequest,
  authenticateToken,
  requireAdminRole,
  successResponse,
  errorResponse,
  ERROR_CODES,
  HTTP_STATUS,
  allocatePool,
  artistPoolCents,
  licensingMonth,
  isPoolShareable,
  poolShareableOn,
  LICENSING,
  monthLabel,
  parseMonth,
  alert,
} from '@mhc/common';
import { audit, flagIfLarge, peopleById } from './payouts';

/**
 * Monthly artist pool for production-house licensing.
 *
 *  - 70% of what production houses paid goes to artists, shared by how many of each artist's tracks were licensed that month.
 *  - A month can only be shared 30 days after it ends (held in case a rights claim arrives).
 *  - NOTHING RUNS ON ITS OWN. An admin previews a finished month, then confirms by typing the exact pool amount.
 *  - Each artist's share becomes an ordinary paid credit, so the same rules apply as for a sale: 14-day hold, a person
 *    approves every payout, the 24-hour cap, big amounts flagged, and an account under safety review is not paid.
 *  - Revenue is claimed with one atomic update before any credit is written, so a month can never be shared twice.
 *  - A month with revenue but no licensed tracks pays nobody; the money stays unclaimed and carries into the next month.
 */
const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again later.' } });
const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

export async function computePool(month: Date) {
  const revenue = await prisma.licenseRevenue.findMany({ where: { processed: false, billingMonth: { lte: month } } });
  const totalPaidCents = revenue.reduce((n: number, r: any) => n + r.amount, 0);
  const poolCents = artistPoolCents(totalPaidCents);
  const downloads = await prisma.licenseDownload.findMany({ where: { month } });
  const byArtist = new Map<string, number>();
  for (const d of downloads) byArtist.set(d.artistUserId, (byArtist.get(d.artistUserId) || 0) + 1);
  const weights = [...byArtist.entries()].map(([artistId, weight]) => ({ artistId, weight }));
  const allocation = allocatePool(poolCents, weights);
  return { revenue, totalPaidCents, poolCents, platformCents: totalPaidCents - poolCents, licensedTracks: downloads.length, byArtist, allocation };
}

export function createLicensingRouter(): Router {
  const router = Router();

  router.get('/licensing/preview', readLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const month = parseMonth(req.query.month);
    if (!month) return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'month must look like 2026-12' }));
    try {
      const p = await computePool(month);
      const done = await prisma.revenueDistribution.findFirst({ where: { month, distributed: true } });
      const who = await peopleById(p.allocation.map((a) => a.artistId));
      res.json(successResponse({
        month: monthLabel(month),
        finished: isPoolShareable(month, new Date()),
        shareableOn: poolShareableOn(month).toISOString(),
        alreadyShared: !!done,
        totalPaidCents: p.totalPaidCents,
        poolCents: p.poolCents,
        platformCents: p.platformCents,
        revenuePayments: p.revenue.length,
        licensedTracks: p.licensedTracks,
        artists: p.allocation.map((a) => ({ artistId: a.artistId, artistName: who[a.artistId]?.name || 'Unknown', artistEmail: who[a.artistId]?.email || '', tracks: p.byArtist.get(a.artistId) || 0, cents: a.cents })),
      }));
    } catch (e) {
      console.error('Licensing preview error:', e);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Preview failed' }));
    }
  });

  router.post('/licensing/distribute', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const month = parseMonth(req.body?.month);
    if (!month) return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'month must look like 2026-12' }));
    if (!isPoolShareable(month, new Date())) {
      return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: `This month cannot be shared until ${poolShareableOn(month).toISOString().slice(0, 10)}. Licensing money is held for ${LICENSING.HOLD_DAYS} days after the month ends, in case a rights claim arrives.` }));
    }
    const label = monthLabel(month);
    try {
      if (await prisma.revenueDistribution.findFirst({ where: { month, distributed: true } })) {
        return res.status(409).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'This month has already been shared.' }));
      }
      const p = await computePool(month);
      if (p.poolCents <= 0 || p.allocation.length === 0) {
        return res.json(successResponse({ distributed: false, reason: p.poolCents <= 0 ? 'No licensing revenue to share yet.' : 'No tracks were licensed that month, so the money stays unclaimed and carries forward.' }));
      }
      if (req.body?.confirmPoolCents !== p.poolCents) {
        return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: `Type the exact pool amount ($${(p.poolCents / 100).toFixed(2)}) to confirm.` }));
      }

      // Claim the revenue first, atomically. If anything changed underneath us, put it back and stop.
      const ids = p.revenue.map((r: any) => r.id);
      const stamp = new Date();
      const claimed = await prisma.licenseRevenue.updateMany({ where: { id: { in: ids }, processed: false }, data: { processed: true, processedAt: stamp } });
      if (claimed.count !== ids.length) {
        await prisma.licenseRevenue.updateMany({ where: { id: { in: ids }, processedAt: stamp }, data: { processed: false, processedAt: null } });
        return res.status(409).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'The revenue changed while this ran. Nothing was shared. Preview and try again.' }));
      }

      const now = new Date();
      let credited = 0;
      for (const a of p.allocation) {
        try {
          const row = await prisma.purchase.create({
            data: {
              buyerId: 'license-pool',
              creatorId: a.artistId,
              amountCents: a.cents,
              creatorShareCents: a.cents,
              platformShareCents: 0,
              status: 'paid',
              paidAt: now,
              kind: 'license_pool',
              stripeInvoiceId: `pool:${label}:${a.artistId}`, // one credit per artist per month, ever
            },
          });
          await flagIfLarge('purchase', row.id, a.cents);
          credited += 1;
        } catch (e: any) {
          if (e?.code !== 'P2002') throw e; // already credited for this month
        }
      }

      const next = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
      await prisma.revenueDistribution.create({
        data: {
          periodStart: month, periodEnd: next, month,
          totalRevenue: p.totalPaidCents, platformOps: p.platformCents, ismFund: 0, governanceFund: 0, aiFund: 0, artistPool: p.poolCents,
          totalArtists: credited, ismArtists: 0, avgArtistShare: credited ? Math.floor(p.poolCents / credited) : 0,
          calculated: true, distributed: true, calculatedAt: now, distributedAt: now,
          metadata: { revenueIds: ids, perArtist: p.allocation, licensedTracks: p.licensedTracks } as any,
        },
      });
      await audit(req.user!.userId, 'licensing.distributed', 'licensingMonth', label, { poolCents: p.poolCents, artists: credited, revenuePayments: ids.length });
      void alert('license_pool_shared', `The ${label} production-house pool of $${(p.poolCents / 100).toFixed(2)} was shared among ${credited} artist(s). Payouts still need your approval.`, { month: label, poolCents: p.poolCents, artists: credited });
      res.json(successResponse({ distributed: true, month: label, poolCents: p.poolCents, artists: credited, note: 'Credits were added. Nothing was paid out: approve payouts as usual.' }));
    } catch (e) {
      console.error('Licensing distribute error:', e);
      void alert('license_pool_failed', `Sharing the ${label} licensing pool failed part-way. Check it before running again.`, { month: label });
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Sharing failed. Check the month before trying again.' }));
    }
  });

  return router;
}
