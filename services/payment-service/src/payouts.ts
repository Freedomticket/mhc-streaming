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
  reserveSummary,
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
 *  - NOTHING MOVES ON ITS OWN: a run only PROPOSES payouts. An admin must approve each one. At
 *    $200 or more the exact amount must be typed again. A sale over $200 is flagged and is not payable
 *    until an admin clears it. A rolling 24-hour cap limits what can leave no matter who approves.
 */

const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: parseInt(process.env.PAYOUT_WRITE_LIMIT || '20', 10), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again later.' } });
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

/** Who is being paid: a name and an email for each user id, so an admin never approves money to a bare code. */
export async function peopleById(ids: string[]): Promise<Record<string, { name: string; email: string }>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return {};
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, email: true, username: true, displayName: true } });
  const out: Record<string, { name: string; email: string }> = {};
  for (const u of users as any[]) out[u.id] = { name: u.displayName || u.username || 'Unknown', email: u.email || '' };
  return out;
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
  const flaggedIds = new Set([...purchases, ...syncs].filter((x: any) => x.flagged).map((x: any) => x.id));
  const eligible = items.filter((i) => i.paidAt && new Date(i.paidAt) <= cut && !flaggedIds.has(i.id));
  const flagged = items.filter((i) => flaggedIds.has(i.id));
  const held = items.filter((i) => !flaggedIds.has(i.id) && (!i.paidAt || new Date(i.paidAt) > cut));
  const sum = (a: typeof items) => a.reduce((n, i) => n + i.cents, 0);
  const paidRows = await prisma.payout.findMany({ where: { userId, status: 'paid' } });
  const waiting = await prisma.payout.findMany({ where: { userId, status: 'awaiting_approval' } });
  return {
    eligible,
    availableCents: sum(eligible),
    heldCents: sum(held),
    flaggedCents: sum(flagged),
    awaitingApprovalCents: waiting.reduce((n: number, p: any) => n + p.amountCents, 0),
    paidOutCents: paidRows.reduce((n: number, p: any) => n + p.amountCents, 0),
  };
}

export type ProposeResult =
  | { status: 'proposed'; payoutId: string; amountCents: number }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; reason: string; payoutId: string };

async function releaseItems(payoutId: string) {
  await prisma.purchase.updateMany({ where: { payoutId }, data: { payoutId: null } });
  await prisma.syncLicense.updateMany({ where: { payoutId }, data: { payoutId: null } });
}

/** Step 1: work out what a creator is owed and RESERVE it. No money moves. Safe to call repeatedly and concurrently. */
export async function proposePayout(stripe: Stripe, userId: string, actorId: string | null): Promise<ProposeResult> {
  const held = await prisma.user.findUnique({ where: { id: userId }, select: { safetyHold: true } });
  if (held?.safetyHold) return { status: 'skipped', reason: 'account is under safety review' };
  const acct = await prisma.payoutAccount.findUnique({ where: { userId } });
  if (!acct) return { status: 'skipped', reason: 'no payout account' };
  // Trust Stripe's live answer, not our cached copy.
  const live = await stripe.accounts.retrieve(acct.stripeAccountId);
  if (!live.payouts_enabled) return { status: 'skipped', reason: 'payouts not enabled (onboarding incomplete)' };

  const bal = await computeBalance(userId);
  if (bal.availableCents < PAYOUT.MIN_CENTS) return { status: 'skipped', reason: 'below minimum' };

  const purchaseIds = bal.eligible.filter((i) => i.kind === 'purchase').map((i) => i.id);
  const syncIds = bal.eligible.filter((i) => i.kind === 'sync').map((i) => i.id);
  const payout = await prisma.payout.create({
    data: { userId, amountCents: bal.availableCents, status: 'awaiting_approval', itemCount: bal.eligible.length, proposedBy: actorId },
  });

  // Atomic claim: only rows still unclaimed, still paid and not flagged are taken.
  const c1 = purchaseIds.length ? (await prisma.purchase.updateMany({ where: { id: { in: purchaseIds }, status: 'paid', payoutId: null, flagged: false }, data: { payoutId: payout.id } })).count : 0;
  const c2 = syncIds.length ? (await prisma.syncLicense.updateMany({ where: { id: { in: syncIds }, status: 'paid', payoutId: null, flagged: false }, data: { payoutId: payout.id } })).count : 0;
  if (c1 !== purchaseIds.length || c2 !== syncIds.length) {
    await releaseItems(payout.id);
    await prisma.payout.update({ where: { id: payout.id }, data: { status: 'failed', failureReason: 'items changed during claim (another run or a refund)' } });
    await audit(actorId, 'payout.claim_conflict', 'payout', payout.id, { userId });
    return { status: 'failed', reason: 'items changed during claim', payoutId: payout.id };
  }
  await audit(actorId, 'payout.proposed', 'payout', payout.id, { userId, amountCents: bal.availableCents, items: bal.eligible.length });
  void alert('payout_proposed', `A payout of $${(bal.availableCents / 100).toFixed(2)} is waiting for your approval. Nothing has been sent.`, { payoutId: payout.id, userId, amountCents: bal.availableCents, needsTypedAmount: bal.availableCents >= PAYOUT.CONFIRM_CENTS });
  return { status: 'proposed', payoutId: payout.id, amountCents: bal.availableCents };
}

export type ApproveResult =
  | { status: 'paid'; payoutId: string; amountCents: number }
  | { status: 'refused'; code: string; reason: string }
  | { status: 'failed'; reason: string; payoutId: string };

/** Step 2: a human approves ONE proposed payout. All safety checks run again right now. */
export async function approvePayout(stripe: Stripe, payoutId: string, actorId: string, confirmAmountCents: unknown): Promise<ApproveResult> {
  const payout = await prisma.payout.findUnique({ where: { id: payoutId } });
  if (!payout || payout.status !== 'awaiting_approval') return { status: 'refused', code: 'NOT_AWAITING', reason: 'This payout is not waiting for approval.' };

  if (process.env.PAYOUT_REQUIRE_SECOND_ADMIN === 'true' && payout.proposedBy && payout.proposedBy === actorId) {
    return { status: 'refused', code: 'SECOND_ADMIN_REQUIRED', reason: 'A different admin must approve this payout.' };
  }
  if (payout.amountCents >= PAYOUT.CONFIRM_CENTS && confirmAmountCents !== payout.amountCents) {
    return { status: 'refused', code: 'CONFIRM_AMOUNT', reason: `Type the exact amount ($${(payout.amountCents / 100).toFixed(2)}) to approve this payout.` };
  }
  // Rolling 24h cap
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recent = await prisma.payout.findMany({ where: { status: 'paid' } });
  const sent = recent.filter((p: any) => p.paidAt && new Date(p.paidAt) >= since).reduce((n: number, p: any) => n + p.amountCents, 0);
  if (sent + payout.amountCents > PAYOUT.DAILY_CAP_CENTS) {
    void alert('payout_cap_hit', 'A payout was refused because it would pass the 24-hour limit.', { payoutId, sentLast24hCents: sent, amountCents: payout.amountCents, capCents: PAYOUT.DAILY_CAP_CENTS });
    return { status: 'refused', code: 'DAILY_CAP', reason: 'This would pass the 24-hour payout limit. Try again later.' };
  }
  const heldUser = await prisma.user.findUnique({ where: { id: payout.userId }, select: { safetyHold: true } });
  if (heldUser?.safetyHold) return { status: 'refused', code: 'SAFETY_HOLD', reason: 'This artist\'s account is under safety review. Nothing can be sent until a person clears it.' };
  const acct = await prisma.payoutAccount.findUnique({ where: { userId: payout.userId } });
  if (!acct) return { status: 'refused', code: 'NO_ACCOUNT', reason: 'No payout account.' };
  const live = await stripe.accounts.retrieve(acct.stripeAccountId);
  if (!live.payouts_enabled) return { status: 'refused', code: 'NOT_ENABLED', reason: 'The artist\'s Stripe account cannot receive payouts right now.' };

  // Everything reserved must still be paid and unflagged (a refund or flag since the proposal cancels it).
  const pItems = await prisma.purchase.findMany({ where: { payoutId } });
  const sItems = await prisma.syncLicense.findMany({ where: { payoutId } });
  const total = [...pItems, ...sItems].reduce((n: number, x: any) => n + x.creatorShareCents, 0);
  const stillGood = [...pItems, ...sItems].every((x: any) => x.status === 'paid' && !x.flagged);
  if (!stillGood || total !== payout.amountCents || pItems.length + sItems.length !== payout.itemCount) {
    await releaseItems(payoutId);
    await prisma.payout.update({ where: { id: payoutId }, data: { status: 'cancelled', failureReason: 'a sale changed (refund or flag) after the proposal' } });
    await audit(actorId, 'payout.cancelled_changed', 'payout', payoutId, { userId: payout.userId });
    return { status: 'refused', code: 'ITEMS_CHANGED', reason: 'A sale changed after this payout was proposed (refund or flag). It was cancelled; run payouts again.' };
  }

  // Take the approval atomically so a double click or two admins cannot both send it.
  const taken = await prisma.payout.updateMany({ where: { id: payoutId, status: 'awaiting_approval' }, data: { status: 'pending', approvedBy: actorId, approvedAt: new Date() } });
  if (taken.count !== 1) return { status: 'refused', code: 'NOT_AWAITING', reason: 'This payout was already handled.' };
  await audit(actorId, 'payout.approved', 'payout', payoutId, { userId: payout.userId, amountCents: payout.amountCents });

  try {
    const transfer = await stripe.transfers.create(
      { amount: payout.amountCents, currency: 'usd', destination: acct.stripeAccountId, transfer_group: `payout_${payoutId}`, metadata: { payoutId, userId: payout.userId } },
      { idempotencyKey: `payout_${payoutId}` }
    );
    await prisma.payout.update({ where: { id: payoutId }, data: { status: 'paid', stripeTransferId: transfer.id, paidAt: new Date() } });
    await audit(actorId, 'payout.paid', 'payout', payoutId, { userId: payout.userId, amountCents: payout.amountCents, transferId: transfer.id });
    return { status: 'paid', payoutId, amountCents: payout.amountCents };
  } catch (e: any) {
    await releaseItems(payoutId);
    const reason = String(e?.message || 'transfer failed').slice(0, 300);
    await prisma.payout.update({ where: { id: payoutId }, data: { status: 'failed', failureReason: reason } });
    await audit(actorId, 'payout.failed', 'payout', payoutId, { userId: payout.userId, reason });
    void alert('payout_failed', 'A payout to an artist FAILED. Nothing was sent; it will be proposed again on the next run.', { payoutId, userId: payout.userId, amountCents: payout.amountCents, reason });
    return { status: 'failed', reason, payoutId };
  }
}

export async function cancelPayout(payoutId: string, actorId: string): Promise<boolean> {
  const taken = await prisma.payout.updateMany({ where: { id: payoutId, status: 'awaiting_approval' }, data: { status: 'cancelled', failureReason: 'cancelled by admin' } });
  if (taken.count !== 1) return false;
  await releaseItems(payoutId);
  await audit(actorId, 'payout.cancelled', 'payout', payoutId, {});
  return true;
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
        flaggedCents: bal.flaggedCents,
        awaitingApprovalCents: bal.awaitingApprovalCents,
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

  // Admin: PROPOSE payouts for everyone who is eligible (or one user). Moves no money.
  router.post('/payouts/run', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    if (!stripe) return unavailable(res);
    try {
      const only = req.body?.userId;
      if (only !== undefined && !isValidId(only)) return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'Invalid userId' }));
      const accounts = await prisma.payoutAccount.findMany({ where: only ? { userId: only } : {} });
      const results: Record<string, ProposeResult> = {};
      for (const a of accounts) results[a.userId] = await proposePayout(stripe, a.userId, req.user!.userId);
      await audit(req.user!.userId, 'payout.run', 'payoutRun', String(Date.now()), { accounts: accounts.length });
      res.json(successResponse({ results, note: 'Nothing has been sent. Approve each proposed payout to send it.' }));
    } catch (error) {
      console.error('Payout run error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payout run failed' }));
    }
  });

  router.get('/payouts/pending', readLimiter, authenticateToken, requireAdminRole, async (_req: AuthRequest, res: Response) => {
    const rows = await prisma.payout.findMany({ where: { status: 'awaiting_approval' }, orderBy: { createdAt: 'desc' }, take: 200 });
    const who = await peopleById(rows.map((p: any) => p.userId));
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const paid = await prisma.payout.findMany({ where: { status: 'paid' } });
    const sent = paid.filter((p: any) => p.paidAt && new Date(p.paidAt) >= since).reduce((n: number, p: any) => n + p.amountCents, 0);
    res.json(successResponse({
      dailyCapCents: PAYOUT.DAILY_CAP_CENTS,
      dailyLeftCents: Math.max(0, PAYOUT.DAILY_CAP_CENTS - sent),
      payouts: rows.map((p: any) => ({ id: p.id, userId: p.userId, artistName: who[p.userId]?.name || 'Unknown', artistEmail: who[p.userId]?.email || '', amountCents: p.amountCents, itemCount: p.itemCount, proposedBy: p.proposedBy, createdAt: p.createdAt, needsTypedAmount: p.amountCents >= PAYOUT.CONFIRM_CENTS })),
    }));
  });

  // Admin: approve ONE payout. Body: { confirmAmountCents } (required from $200 up).
  router.post('/payouts/:id/approve', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    if (!stripe) return unavailable(res);
    try {
      if (!isValidId(req.params.id)) return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'Invalid payout id' }));
      const r = await approvePayout(stripe, req.params.id, req.user!.userId, req.body?.confirmAmountCents);
      if (r.status === 'refused') return res.status(r.code === 'SECOND_ADMIN_REQUIRED' ? 403 : 409).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: r.reason }));
      if (r.status === 'failed') return res.status(502).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: `Transfer failed: ${r.reason}` }));
      res.json(successResponse(r));
    } catch (error) {
      console.error('Payout approve error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Could not approve the payout' }));
    }
  });

  router.post('/payouts/:id/cancel', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    if (!isValidId(req.params.id)) return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'Invalid payout id' }));
    const ok = await cancelPayout(req.params.id, req.user!.userId);
    if (!ok) return res.status(409).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'This payout is not waiting for approval.' }));
    res.json(successResponse({ cancelled: true }));
  });

  // Admin: large sales waiting for review, and clearing them once checked in Stripe.
  router.get('/payouts/flagged', readLimiter, authenticateToken, requireAdminRole, async (_req: AuthRequest, res: Response) => {
    const p = await prisma.purchase.findMany({ where: { flagged: true, status: 'paid' }, take: 500 });
    const s = await prisma.syncLicense.findMany({ where: { flagged: true, status: 'paid' }, take: 500 });
    const who = await peopleById([...p.map((x: any) => x.creatorId), ...s.map((x: any) => x.creatorId)]);
    const named = (x: any) => ({ artistName: who[x.creatorId]?.name || 'Unknown', artistEmail: who[x.creatorId]?.email || '' });
    res.json(successResponse({
      items: [
        ...p.map((x: any) => ({ kind: 'purchase', id: x.id, amountCents: x.amountCents, creatorShareCents: x.creatorShareCents, paidAt: x.paidAt, ...named(x) })),
        ...s.map((x: any) => ({ kind: 'sync', id: x.id, amountCents: x.amountCents, creatorShareCents: x.creatorShareCents, paidAt: x.paidAt, ...named(x) })),
      ],
    }));
  });

  // Admin: clear a flagged sale after checking it in Stripe.
  router.post('/payouts/flagged/clear', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const { kind, id } = req.body ?? {};
    if ((kind !== 'purchase' && kind !== 'sync') || !isValidId(id)) return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'kind must be purchase or sync, and id valid' }));
    const r = kind === 'purchase'
      ? await prisma.purchase.updateMany({ where: { id, flagged: true }, data: { flagged: false } })
      : await prisma.syncLicense.updateMany({ where: { id, flagged: true }, data: { flagged: false } });
    if (r.count !== 1) return res.status(404).json(errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'No flagged item with that id' }));
    await audit(req.user!.userId, 'sale.flag_cleared', kind, id, {});
    res.json(successResponse({ cleared: true }));
  });

  // Admin: refunded sales whose creator share was already paid out (needs a manual clawback decision).
  // Operating reserve: 5% of every sale is set aside for running costs and is never paid out.
  router.get('/payouts/reserve', readLimiter, authenticateToken, requireAdminRole, async (_req: AuthRequest, res: Response) => {
    const buys = await prisma.purchase.findMany({ where: { status: 'paid' }, select: { amountCents: true, platformShareCents: true } });
    const syncs = await prisma.syncLicense.findMany({ where: { status: 'paid' }, select: { amountCents: true, platformShareCents: true } });
    const monthly = Math.max(0, parseInt(process.env.RESERVE_MONTHLY_COST_CENTS || '0', 10) || 0);
    const lic = (await prisma.licenseRevenue.findMany({ select: { amount: true, platformOps: true } })).map((r: any) => ({ amountCents: r.amount, platformShareCents: r.platformOps }));
    res.json(successResponse(reserveSummary([...buys, ...syncs, ...lic], monthly)));
  });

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

/** A single sale over the flag line: remember it, tell the owner, keep it out of payouts until cleared. */
export async function flagIfLarge(kind: 'purchase' | 'sync', id: string, amountCents: number): Promise<boolean> {
  if (amountCents <= PAYOUT.FLAG_CENTS) return false;
  if (kind === 'purchase') await prisma.purchase.updateMany({ where: { id }, data: { flagged: true } });
  else await prisma.syncLicense.updateMany({ where: { id }, data: { flagged: true } });
  await audit(null, 'sale.flagged', kind, id, { amountCents });
  void alert('large_payment', `A payment of $${(amountCents / 100).toFixed(2)} came in (over $${PAYOUT.FLAG_CENTS / 100}). Check it in Stripe. The artist's share will not be paid out until you clear it.`, { kind, id, amountCents });
  return true;
}
