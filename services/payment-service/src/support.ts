import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import Stripe from 'stripe';
import { prisma } from '@mhc/database';
import { flagIfLarge } from './payouts';
import {
  AuthRequest,
  authenticateToken,
  successResponse,
  errorResponse,
  ERROR_CODES,
  HTTP_STATUS,
  SUPPORT,
  splitSupport,
  validateTip,
  isValidId,
  alert,
} from '@mhc/common';

/**
 * Fan support: one-off tips and monthly artist subscriptions.
 * Every paid tip or subscription invoice becomes a Purchase row (kind "tip" / "subscription"), so the
 * payout hold, approval, $200 flag, refund and reserve rules apply to it exactly like a sale.
 * Amounts are decided on the server. Stripe is the only thing that can mark one paid.
 */

const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again later.' } });
const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });

const bad = (res: Response, message: string, status: number = HTTP_STATUS.BAD_REQUEST) =>
  res.status(status).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message }));

async function artistCanReceive(artistId: string): Promise<boolean> {
  const acct = await prisma.payoutAccount.findUnique({ where: { userId: artistId } });
  return !!acct && acct.payoutsEnabled === true;
}

export function createSupportRouter(stripe: Stripe | null): Router {
  const router = Router();

  // Public: can this artist take support, and on what terms?
  router.get('/support/artist/:artistId', readLimiter, async (req, res) => {
    const { artistId } = req.params;
    if (!isValidId(artistId)) return bad(res, 'Invalid artist.');
    const can = await artistCanReceive(artistId);
    const supporters = can ? await prisma.fanSubscription.count({ where: { artistId, status: 'active' } }) : 0;
    res.json(successResponse({ canReceive: can, minTipCents: SUPPORT.MIN_TIP_CENTS, tiersCents: SUPPORT.SUB_TIERS_CENTS, supporters }));
  });

  router.post('/support/tip', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      const fanId = req.user!.userId;
      const { artistId, amountCents } = req.body ?? {};
      if (!isValidId(artistId)) return bad(res, 'Invalid artist.');
      const v = validateTip(amountCents);
      if (!v.ok) return bad(res, v.error);
      if (!stripe) {
        void alert('payments_not_configured', 'A fan tried to tip but Stripe is not configured', { path: 'support/tip' });
        return res.status(503).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payments are not configured' }));
      }
      if (artistId === fanId) return bad(res, 'You cannot tip yourself.', HTTP_STATUS.FORBIDDEN);
      const artist = await prisma.user.findUnique({ where: { id: artistId }, select: { id: true } });
      if (!artist || !(await artistCanReceive(artistId))) return bad(res, 'This artist is not set up to receive tips yet.', HTTP_STATUS.NOT_FOUND);

      const split = splitSupport('tip', v.cents);
      const purchase = await prisma.purchase.create({
        data: { buyerId: fanId, creatorId: artistId, kind: 'tip', amountCents: v.cents, creatorShareCents: split.creatorShareCents, platformShareCents: split.platformShareCents, status: 'pending' },
      });
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        client_reference_id: fanId,
        line_items: [{ price_data: { currency: 'usd', product_data: { name: 'Tip for an artist on MHC' }, unit_amount: v.cents }, quantity: 1 }],
        success_url: `${process.env.FRONTEND_URL}/support/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.FRONTEND_URL}/support/cancel`,
        // kind "purchase" reuses the audited purchase webhook path (paid + exact amount, idempotent)
        metadata: { kind: 'purchase', purchaseId: purchase.id },
        payment_intent_data: { metadata: { kind: 'purchase', purchaseId: purchase.id } },
      });
      res.json(successResponse({ url: session.url, purchaseId: purchase.id }));
    } catch (error) {
      console.error('Tip checkout error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Failed to start checkout' }));
    }
  });

  router.post('/support/subscribe', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      const fanId = req.user!.userId;
      const { artistId, tierCents } = req.body ?? {};
      if (!isValidId(artistId)) return bad(res, 'Invalid artist.');
      if (typeof tierCents !== 'number' || !SUPPORT.SUB_TIERS_CENTS.includes(tierCents)) return bad(res, 'Choose one of the listed monthly amounts.');
      if (!stripe) {
        void alert('payments_not_configured', 'A fan tried to subscribe to an artist but Stripe is not configured', { path: 'support/subscribe' });
        return res.status(503).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payments are not configured' }));
      }
      if (artistId === fanId) return bad(res, 'You cannot support yourself.', HTTP_STATUS.FORBIDDEN);
      const artist = await prisma.user.findUnique({ where: { id: artistId }, select: { id: true } });
      if (!artist || !(await artistCanReceive(artistId))) return bad(res, 'This artist is not set up to receive support yet.', HTTP_STATUS.NOT_FOUND);
      const existing = await prisma.fanSubscription.findFirst({ where: { fanId, artistId, status: 'active' } });
      if (existing) return bad(res, 'You already support this artist.', HTTP_STATUS.CONFLICT);

      const meta = { kind: 'artist_support', fanId, artistId, tierCents: String(tierCents) };
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        client_reference_id: fanId,
        line_items: [{ price_data: { currency: 'usd', product_data: { name: 'Monthly support for an artist on MHC' }, unit_amount: tierCents, recurring: { interval: 'month' } }, quantity: 1 }],
        success_url: `${process.env.FRONTEND_URL}/support/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.FRONTEND_URL}/support/cancel`,
        metadata: meta,
        subscription_data: { metadata: meta },
      });
      res.json(successResponse({ url: session.url }));
    } catch (error) {
      console.error('Support subscribe error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Failed to start checkout' }));
    }
  });

  // My subscriptions (as a fan)
  router.get('/support/mine', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const rows = await prisma.fanSubscription.findMany({ where: { fanId: req.user!.userId }, orderBy: { createdAt: 'desc' }, take: 200 });
    const names = new Map<string, string>();
    for (const u of await prisma.user.findMany({ where: { id: { in: rows.map((r: any) => r.artistId) } }, select: { id: true, username: true, displayName: true } })) names.set(u.id, u.displayName || u.username);
    res.json(successResponse({ subscriptions: rows.map((r: any) => ({ id: r.id, artistId: r.artistId, artistName: names.get(r.artistId) || 'Artist', tierCents: r.tierCents, status: r.status, currentPeriodEnd: r.currentPeriodEnd })) }));
  });

  // What support I have received (as an artist). Counts and money only: supporters' identities are never shown.
  router.get('/support/earnings', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const me = req.user!.userId;
    const subs = await prisma.fanSubscription.findMany({ where: { artistId: me }, take: 1000 });
    const live = subs.filter((x: any) => x.status === 'active' || x.status === 'cancelling');
    const rows = await prisma.purchase.findMany({ where: { creatorId: me, status: 'paid' }, take: 1000 });
    const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const recent = rows.filter((r: any) => (r.kind === 'tip' || r.kind === 'subscription') && r.paidAt && new Date(r.paidAt).getTime() >= since);
    const sum = (k: string) => recent.filter((r: any) => r.kind === k).reduce((n: number, r: any) => n + r.creatorShareCents, 0);
    res.json(successResponse({
      supporters: live.length,
      monthlySupportCents: live.reduce((n: number, x: any) => n + splitSupport('subscription', x.tierCents).creatorShareCents, 0),
      last30DaysTipsCents: sum('tip'),
      last30DaysSubscriptionsCents: sum('subscription'),
      last30DaysSiteCents: recent.reduce((n: number, r: any) => n + (r.amountCents - r.creatorShareCents), 0),
    }));
  });

  // Stop at the end of the paid month. Only the fan who owns it can do this.
  router.post('/support/subscriptions/:id/cancel', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      if (!isValidId(req.params.id)) return bad(res, 'Invalid subscription.');
      const sub = await prisma.fanSubscription.findUnique({ where: { id: req.params.id } });
      if (!sub || sub.fanId !== req.user!.userId) return bad(res, 'Subscription not found.', HTTP_STATUS.NOT_FOUND);
      if (sub.status !== 'active') return bad(res, 'This subscription is not active.', HTTP_STATUS.CONFLICT);
      if (!stripe) return res.status(503).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payments are not configured' }));
      await stripe.subscriptions.update(sub.stripeSubscriptionId, { cancel_at_period_end: true });
      await prisma.fanSubscription.update({ where: { id: sub.id }, data: { status: 'cancelling' } });
      res.json(successResponse({ message: 'Your support will end after the month you already paid for.' }));
    } catch (error) {
      console.error('Support cancel error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Failed to cancel' }));
    }
  });

  return router;
}

const periodEnd = (s: Stripe.Subscription) => (s.current_period_end ? new Date(s.current_period_end * 1000) : null);

/** Make sure our FanSubscription row exists for a Stripe subscription that carries our metadata. */
async function ensureFanSubscription(sub: Stripe.Subscription) {
  const m = sub.metadata || {};
  if (m.kind !== 'artist_support' || !isValidId(m.fanId) || !isValidId(m.artistId)) return null;
  const tier = parseInt(m.tierCents || '', 10);
  if (!SUPPORT.SUB_TIERS_CENTS.includes(tier)) return null;
  const have = await prisma.fanSubscription.findUnique({ where: { stripeSubscriptionId: sub.id } });
  if (have) return have;
  return prisma.fanSubscription.create({
    data: { fanId: m.fanId, artistId: m.artistId, tierCents: tier, status: 'active', stripeSubscriptionId: sub.id, currentPeriodEnd: periodEnd(sub) },
  });
}

/** checkout.session.completed for an artist subscription. Money is recorded on invoice.paid, not here. */
export async function handleSupportCheckout(stripe: Stripe, session: Stripe.Checkout.Session): Promise<void> {
  const id = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
  if (!id) return;
  await ensureFanSubscription(await stripe.subscriptions.retrieve(id));
}

/**
 * invoice.paid. Returns true when the invoice belongs to artist support (so other handlers skip it).
 * One Purchase row per invoice, guarded by a unique invoice id so retries never double-count.
 */
export async function handleSupportInvoicePaid(stripe: Stripe, invoice: Stripe.Invoice): Promise<boolean> {
  const subId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
  if (!subId) return false;
  let fan = await prisma.fanSubscription.findUnique({ where: { stripeSubscriptionId: subId } });
  if (!fan) {
    const sub = await stripe.subscriptions.retrieve(subId);
    if (sub.metadata?.kind !== 'artist_support') return false;
    fan = await ensureFanSubscription(sub);
    if (!fan) return true; // ours, but the metadata is not valid: record nothing
  }
  if (!invoice.id) return true;
  if (invoice.currency !== 'usd' || invoice.amount_paid !== fan.tierCents) {
    void alert('payment_mismatch', 'A subscription payment did not match the tier. It was NOT recorded.', { invoiceId: invoice.id, expectedCents: fan.tierCents, receivedCents: invoice.amount_paid });
    return true;
  }
  const dup = await prisma.purchase.findUnique({ where: { stripeInvoiceId: invoice.id } });
  if (dup) return true;
  const pi = typeof invoice.payment_intent === 'string' ? invoice.payment_intent : invoice.payment_intent?.id ?? null;
  const split = splitSupport('subscription', fan.tierCents);
  let row: any;
  try {
    row = await prisma.purchase.create({
      data: {
        buyerId: fan.fanId, creatorId: fan.artistId, kind: 'subscription', amountCents: fan.tierCents,
        creatorShareCents: split.creatorShareCents, platformShareCents: split.platformShareCents,
        status: 'paid', paidAt: new Date(), stripeInvoiceId: invoice.id, stripePaymentIntent: pi,
      },
    });
  } catch (e: any) {
    if (e?.code === 'P2002') return true; // a retry raced us: already recorded
    throw e;
  }
  await flagIfLarge('purchase', row.id, row.amountCents);
  return true;
}

/** customer.subscription.updated / deleted for artist support. Returns true when it was ours. */
export async function handleSupportSubscriptionChange(sub: Stripe.Subscription): Promise<boolean> {
  if (sub.metadata?.kind !== 'artist_support') return false;
  const row = await prisma.fanSubscription.findUnique({ where: { stripeSubscriptionId: sub.id } });
  if (!row) return true;
  let status = row.status;
  if (sub.status === 'canceled') status = 'cancelled';
  else if (sub.status === 'past_due' || sub.status === 'unpaid') status = 'past_due';
  else if (sub.status === 'active') status = sub.cancel_at_period_end ? 'cancelling' : 'active';
  await prisma.fanSubscription.update({ where: { id: row.id }, data: { status, currentPeriodEnd: periodEnd(sub) } });
  return true;
}
