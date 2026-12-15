import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import Stripe from 'stripe';
import { prisma } from '@mhc/database';
import {
  AuthRequest,
  authenticateToken,
  requireAdminRole,
  successResponse,
  errorResponse,
  ERROR_CODES,
  HTTP_STATUS,
  PAYOUT,
  isValidId,
  alert,
} from '@mhc/common';

/**
 * Creator payouts through Stripe Connect Express.
 *
 *  - Stripe collects identity and tax forms (W-9 for US, W-8 for others). We never see or store a tax ID.
 *  - Money only ever goes to the Stripe account WE created for that user. The browser cannot name a destination.
 *  - A sale is held HOLD_DAYS before it can be paid out, so refunds and disputes land first.
 *  - Each item is claimed with one atomic update before any money moves, so it can never be paid twice,
 *    even with two payout runs at once. A failed transfer releases its claim.
 *  - Every step writes an append-only AuditEvent.
 */

const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again later.' } });
const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });

const unavailable = (res: Response) =>
  res.status(HTTP_STATUS.SERVICE_UNAVAILABLE ?? 503).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payouts are not configured' }));

export async function audit(actorId: string | null, action: string, subjectType: string, subjectId: string, meta: Record<string, unknown> = {}) {
  try {
    await prisma.auditEvent.create({ data: { actorId, action, subjectType, subjectId, meta: meta as any } });
  } catch (e) {
    console.error('[audit] could not write event', action, e);
  }
}

const cutoff = () => new Date(Date.now() - PAYOUT.HOLD_DAYS * 24 * 60 * 60 * 1000);

/** All paid, not-yet-claimed creator shares for a user, split into payable now and still held. */
export async function computeBalance(userId: string) {
  const myTracks = await prisma.track.findMany({ where: { userId }, select: { id: true } });
  const trackIds = myTracks.map((t: any) => t.id);
  const purchases = await prisma.purchase.findMany({ where: { creatorId: userId, status: 'paid', payoutId: null } });
  const syncs = trackIds.length
    ? await prisma.syncLicense.findMany({ where: { trackId: { in: trackIds }, status: 'paid', payoutId: null } })
    : [];
  const cut = cutoff();
  const items: { kind: 'purchase' | 'sync'; id: string; cents: number; paidAt: Date | null }[] = [
    ...purchases.map((p: any) => ({ kind: 'purchase' as const, id: p.id, cents: p.creatorShareCents, paidAt: p.paidAt })),
    ...syncs.map((s: any) => ({ kind: 'sync' as const, id: s.id, cents: s.creatorShareCents, paidAt: s.paidAt })),
  ];
  const eligible = items.filter((i) => i.paidAt && new Date(i.paidAt) <= cut);
  const held = items.filter((i) => !i.paidAt || new Date(i.paidAt) > cut);
  const sum = (a: typeof items) => a.reduce((n, i) => n + i.cents, 0);
  const paidRows = await prisma.payout.findMany({ where: { userId, status: 'paid' } });
  return { eligible, availableCents: sum(eligible), heldCents: sum(held), paidOutCents: paidRows.reduce((n: number, p: any) => n + p.amountCents, 0) };
}

export type PayoutResult =
  | { status: 'paid'; payoutId: string; amountCents: number }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; reason: string; payoutId: string };

/** Pay one creator everything that is eligible. Safe to call repeatedly and concurrently. */
export async function executePayout(stripe: Stripe, userId: string, actorId: string | null): Promise<PayoutResult> {
  const acct = await prisma.payoutAccount.findUnique({ where: { userId } });
  if (!acct) return { status: 'skipped', reason: 'no payout account' };
  // Trust Stripe's live answer, not our cached copy.
  const live = await stripe.accounts.retrieve(acct.stripeAccountId);
  if (!live.payouts_enabled) return { status: 'skipped', reason: 'payouts not enabled (onboarding incomplete)' };

  const bal = await computeBalance(userId);
  if (bal.availableCents < PAYOUT.MIN_CENTS) return { status: 'skipped', reason: 'below minimum' };

  const purchaseIds = bal.eligible.filter((i) => i.kind === 'purchase').map((i) => i.id);
  const syncIds = bal.eligible.filter((i) => i.kind === 'sync').map((i) => i.id);
  const payout = await prisma.payout.create({ data: { userId, amountCents: bal.availableCents, status: 'pending', itemCount: bal.eligible.length } });

  const release = async () => {
    await prisma.purchase.updateMany({ where: { payoutId: payout.id }, data: { payoutId: null } });
    await prisma.syncLicense.updateMany({ where: { payoutId: payout.id }, data: { payoutId: null } });
  };

  // Atomic claim: only rows still unclaimed and still paid are taken.
  const c1 = purchaseIds.length ? (await prisma.purchase.updateMany({ where: { id: { in: purchaseIds }, status: 'paid', payoutId: null }, data: { payoutId: payout.id } })).count : 0;
  const c2 = syncIds.length ? (await prisma.syncLicense.updateMany({ where: { id: { in: syncIds }, status: 'paid', payoutId: null }, data: { payoutId: payout.id } })).count : 0;
  if (c1 !== purchaseIds.length || c2 !== syncIds.length) {
    await release();
    await prisma.payout.update({ where: { id: payout.id }, data: { status: 'failed', failureReason: 'items changed during claim (another run or a refund)' } });
    await audit(actorId, 'payout.claim_conflict', 'payout', payout.id, { userId });
    void alert('payout_failed', 'A payout was cancelled because items changed while it was being claimed', { payoutId: payout.id, userId });
    return { status: 'failed', reason: 'items changed during claim', payoutId: payout.id };
  }
  await audit(actorId, 'payout.claimed', 'payout', payout.id, { userId, amountCents: bal.availableCents, items: bal.eligible.length });

  try {
    const transfer = await stripe.transfers.create(
      {
        amount: bal.availableCents,
        currency: 'usd',
        destination: acct.stripeAccountId,
        transfer_group: `payout_${payout.id}`,
        metadata: { payoutId: payout.id, userId },
      },
      { idempotencyKey: `payout_${payout.id}` }
    );
    await prisma.payout.update({ where: { id: payout.id }, data: { status: 'paid', stripeTransferId: transfer.id, paidAt: new Date() } });
    await audit(actorId, 'payout.paid', 'payout', payout.id, { userId, amountCents: bal.availableCents, transferId: transfer.id });
    return { status: 'paid', payoutId: payout.id, amountCents: bal.availableCents };
  } catch (e: any) {
    await release();
    const reason = String(e?.message || 'transfer failed').slice(0, 300);
    await prisma.payout.update({ where: { id: payout.id }, data: { status: 'failed', failureReason: reason } });
    await audit(actorId, 'payout.failed', 'payout', payout.id, { userId, reason });
    void alert('payout_failed', 'A payout to an artist FAILED. Nothing was sent; it will retry on the next run.', { payoutId: payout.id, userId, amountCents: bal.availableCents, reason });
    return { status: 'failed', reason, payoutId: payout.id };
  }
}

export function createPayoutRouter(stripe: Stripe | null): Router {
  const router = Router();
  const base = () => (process.env.FRONTEND_URL || '').replace(/\/$/, '');

  // Start or resume onboarding (Stripe hosts the identity and tax forms).
  router.post('/payouts/onboarding', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    if (!stripe) return unavailable(res);
    try {
      const userId = req.user!.userId;
      let acct = await prisma.payoutAccount.findUnique({ where: { userId } });
      if (!acct) {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
        const created = await stripe.accounts.create({
          type: 'express',
          email: user?.email,
          capabilities: { transfers: { requested: true } },
          metadata: { userId },
        });
        try {
          acct = await prisma.payoutAccount.create({ data: { userId, stripeAccountId: created.id } });
        } catch {
          // lost a race with a second click: use the account that won and drop ours
          acct = await prisma.payoutAccount.findUnique({ where: { userId } });
          if (!acct) throw new Error('could not save payout account');
          try { await stripe.accounts.del(created.id); } catch { /* best effort */ }
        }
        await audit(userId, 'payout.account_created', 'payoutAccount', acct.id, { stripeAccountId: acct.stripeAccountId });
      }
      const link = await stripe.accountLinks.create({
        account: acct.stripeAccountId,
        type: 'account_onboarding',
        refresh_url: `${base()}/payouts?refresh=1`,
        return_url: `${base()}/payouts?done=1`,
      });
      res.json(successResponse({ url: link.url }));
    } catch (error) {
      console.error('Payout onboarding error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Could not start payout setup' }));
    }
  });

  // My payout status and balance
  router.get('/payouts/status', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user!.userId;
      let acct = await prisma.payoutAccount.findUnique({ where: { userId } });
      if (acct && stripe) {
        const live = await stripe.accounts.retrieve(acct.stripeAccountId);
        acct = await prisma.payoutAccount.update({
          where: { id: acct.id },
          data: { detailsSubmitted: !!live.details_submitted, chargesEnabled: !!live.charges_enabled, payoutsEnabled: !!live.payouts_enabled, country: live.country ?? null },
        });
      }
      const bal = await computeBalance(userId);
      res.json(successResponse({
        configured: !!stripe,
        account: acct ? { detailsSubmitted: acct.detailsSubmitted, payoutsEnabled: acct.payoutsEnabled } : null,
        availableCents: bal.availableCents,
        heldCents: bal.heldCents,
        paidOutCents: bal.paidOutCents,
        holdDays: PAYOUT.HOLD_DAYS,
        minCents: PAYOUT.MIN_CENTS,
      }));
    } catch (error) {
      console.error('Payout status error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Could not load payout status' }));
    }
  });

  router.get('/payouts/history', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const rows = await prisma.payout.findMany({ where: { userId: req.user!.userId }, orderBy: { createdAt: 'desc' }, take: 100 });
    res.json(successResponse({ payouts: rows.map((p: any) => ({ id: p.id, amountCents: p.amountCents, status: p.status, createdAt: p.createdAt, paidAt: p.paidAt })) }));
  });

  // Admin: pay everyone who is eligible (or one user). Run on a schedule or by hand.
  router.post('/payouts/run', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    if (!stripe) return unavailable(res);
    try {
      const only = req.body?.userId;
      if (only !== undefined && !isValidId(only)) return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'Invalid userId' }));
      const accounts = await prisma.payoutAccount.findMany({ where: only ? { userId: only } : {} });
      const results: Record<string, PayoutResult> = {};
      for (const a of accounts) results[a.userId] = await executePayout(stripe, a.userId, req.user!.userId);
      await audit(req.user!.userId, 'payout.run', 'payoutRun', String(Date.now()), { accounts: accounts.length });
      res.json(successResponse({ results }));
    } catch (error) {
      console.error('Payout run error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payout run failed' }));
    }
  });

  // Admin: refunded sales whose creator share was already paid out (needs a manual clawback decision).
  router.get('/payouts/clawbacks', readLimiter, authenticateToken, requireAdminRole, async (_req: AuthRequest, res: Response) => {
    const p = await prisma.purchase.findMany({ where: { status: 'refunded', payoutId: { not: null } }, take: 500 });
    const s = await prisma.syncLicense.findMany({ where: { status: 'refunded', payoutId: { not: null } }, take: 500 });
    res.json(successResponse({
      items: [
        ...p.map((x: any) => ({ kind: 'purchase', id: x.id, creatorId: x.creatorId, creatorShareCents: x.creatorShareCents, payoutId: x.payoutId })),
        ...s.map((x: any) => ({ kind: 'sync', id: x.id, creatorShareCents: x.creatorShareCents, payoutId: x.payoutId })),
      ],
    }));
  });

  return router;
}

/** account.updated webhook: keep our cached flags in step with Stripe. */
export async function handleAccountUpdated(account: Stripe.Account): Promise<void> {
  const acct = await prisma.payoutAccount.findUnique({ where: { stripeAccountId: account.id } });
  if (!acct) return;
  await prisma.payoutAccount.update({
    where: { id: acct.id },
    data: { detailsSubmitted: !!account.details_submitted, chargesEnabled: !!account.charges_enabled, payoutsEnabled: !!account.payouts_enabled, country: account.country ?? null },
  });
  await audit(null, 'payout.account_updated', 'payoutAccount', acct.id, { payoutsEnabled: !!account.payouts_enabled });
}
