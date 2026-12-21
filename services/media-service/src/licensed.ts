import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { prisma } from '@mhc/database';
import {
  AuthRequest,
  authenticateToken,
  decideLicensedDownload,
  licensingMonth,
  monthlyAllowance,
  LICENSING,
} from '@mhc/common';

// Licensed downloads for production houses. A house with an active plan may license tracks that the artist opted in
// to licensing and that are not fully AI-generated. Every first download of a track in a month is recorded: that record is
// what the monthly artist payout is shared by, so it is written BEFORE the file is sent and checked again afterwards,
// so two requests at once cannot get past a limit.
const FILE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const limiter = rateLimit({ windowMs: 60 * 1000, max: parseInt(process.env.LICENSED_DOWNLOAD_RATE_LIMIT || '30', 10), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many downloads. Please slow down.' } });

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

async function usageFor(userId: string, now: Date) {
  const account = await prisma.productionHouseAccount.findUnique({ where: { userId } });
  const month = licensingMonth(now);
  const [tracksThisMonth, newTracksToday] = await Promise.all([
    prisma.licenseDownload.count({ where: { houseUserId: userId, month } }),
    prisma.licenseDownload.count({ where: { houseUserId: userId, createdAt: { gte: startOfUtcDay(now) } } }),
  ]);
  return { account, month, tracksThisMonth, newTracksToday };
}

export function createLicensedRouter(uploadDir: string): Router {
  const router = Router();

  // What the signed-in production house has used this month.
  router.get('/licensed-download/usage', limiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      const u = await usageFor(req.user!.userId, new Date());
      const active = u.account?.status === 'active';
      const allowance = active ? monthlyAllowance(u.account!.tier) : null;
      return res.json({
        active,
        tier: active ? u.account!.tier : null,
        tracksThisMonth: u.tracksThisMonth,
        monthlyAllowance: allowance,
        remainingThisMonth: allowance === null ? null : Math.max(0, allowance - u.tracksThisMonth),
        newTracksToday: u.newTracksToday,
        dailyCap: LICENSING.DAILY_NEW_TRACK_CAP,
      });
    } catch (e) {
      console.error('[licensed] usage error', e);
      return res.status(500).json({ error: 'Could not load usage' });
    }
  });

  router.get('/licensed-download/:trackId', limiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      const trackId = req.params.trackId;
      if (!/^[A-Za-z0-9_-]{8,40}$/.test(trackId)) return res.status(400).json({ error: 'Invalid track id' });
      const me = req.user!.userId;
      const now = new Date();
      const track = await prisma.track.findUnique({
        where: { id: trackId },
        select: { id: true, userId: true, title: true, status: true, fileId: true, aiStatus: true, syncLicensing: true },
      });
      const u = await usageFor(me, now);
      const existing = track
        ? await prisma.licenseDownload.findFirst({ where: { houseUserId: me, trackId, month: u.month } })
        : null;

      const decision = decideLicensedDownload({
        accountStatus: u.account?.status,
        tier: u.account?.tier,
        trackStatus: track?.status,
        aiStatus: track?.aiStatus,
        syncLicensing: track?.syncLicensing,
        alreadyLicensedThisMonth: !!existing,
        tracksThisMonth: u.tracksThisMonth,
        newTracksToday: u.newTracksToday,
      });
      if (!decision.allowed) {
        const status = decision.code === 'NO_ACCOUNT' ? 403 : decision.code === 'NOT_AVAILABLE' ? 404 : 429;
        return res.status(status).json({ error: decision.message, code: decision.code });
      }
      if (!track || !track.fileId || !FILE_ID_RE.test(track.fileId)) return res.status(404).json({ error: 'File not found' });
      const file = fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir).find((f) => path.basename(f, path.extname(f)) === track.fileId) : undefined;
      if (!file) return res.status(404).json({ error: 'File not found' });

      if (existing) {
        await prisma.licenseDownload.update({ where: { id: existing.id }, data: { downloadCount: { increment: 1 } } });
      } else {
        const row = await prisma.licenseDownload.create({
          data: { houseUserId: me, trackId, artistUserId: track.userId, month: u.month },
        });
        // Count again now that our row is in: if parallel requests slipped past a limit, undo this one.
        const cap = monthlyAllowance(u.account!.tier);
        const [monthNow, todayNow] = await Promise.all([
          prisma.licenseDownload.count({ where: { houseUserId: me, month: u.month } }),
          prisma.licenseDownload.count({ where: { houseUserId: me, createdAt: { gte: startOfUtcDay(now) } } }),
        ]);
        if ((cap !== null && monthNow > cap) || todayNow > LICENSING.DAILY_NEW_TRACK_CAP) {
          await prisma.licenseDownload.deleteMany({ where: { id: row.id } });
          const monthly = cap !== null && monthNow > cap;
          return res.status(429).json({
            error: monthly ? 'Your plan includes a fixed number of tracks a month and you have used them all.' : 'Daily limit reached. Try again tomorrow.',
            code: monthly ? 'MONTHLY_LIMIT' : 'DAILY_LIMIT',
          });
        }
      }

      const safe = track.title.replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 80) || 'track';
      return res.download(path.join(uploadDir, file), safe + path.extname(file));
    } catch (e) {
      console.error('[licensed] download error', e);
      return res.status(500).json({ error: 'Download failed' });
    }
  });

  return router;
}
