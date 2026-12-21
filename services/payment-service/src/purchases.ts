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
  splitDirectSale,
  splitPreview,
  isValidId,
  alert,
} from '@mhc/common';

/**
 * Direct purchases of a track or an album (download rights; streaming stays free).
 * The price is ALWAYS read from the database. In production without Stripe, checkout refuses.
 */

const checkoutLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many checkout attempts. Try again later.' } });
const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });

const bad = (res: Response, message: string, status: number = HTTP_STATUS.BAD_REQUEST) =>
  res.status(status).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message }));

export async function buyerOwnsTrack(buyerId: string, trackId: string): Promise<boolean> {
  const direct = await prisma.purchase.findFirst({ where: { buyerId, status: 'paid', trackId }, select: { id: true } });
  if (direct) return true;
  const links = await prisma.albumTrack.findMany({ where: { trackId }, select: { albumId: true } });
  if (links.length === 0) return false;
  const viaAlbum = await prisma.purchase.findFirst({ where: { buyerId, status: 'paid', albumId: { in: links.map((l: any) => l.albumId) } }, select: { id: true } });
  return !!viaAlbum;
}

export function createPurchaseRouter(stripe: Stripe | null): Router {
  const router = Router();
  const devMode = !stripe && process.env.NODE_ENV !== 'production';

  router.post('/purchase/checkout', checkoutLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      const buyerId = req.user!.userId;
      const { trackId, albumId } = req.body ?? {};
      if ((trackId === undefined) === (albumId === undefined)) return bad(res, 'Send either trackId or albumId.');
      if (!stripe && !devMode) {
        void alert('payments_not_configured', 'A customer tried to buy but Stripe is not configured', { path: 'purchase/checkout' });
        return res.status(503).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payments are not configured' }));
      }

      let creatorId: string, amountCents: number, name: string;
      const item: { trackId?: string; albumId?: string } = {};
      if (trackId !== undefined) {
        if (!isValidId(trackId)) return bad(res, 'Invalid trackId.');
        const t = await prisma.track.findUnique({ where: { id: trackId }, select: { id: true, userId: true, title: true, status: true, priceCents: true, fileId: true } });
        if (!t || t.status !== 'active' || t.priceCents == null || !t.fileId) return bad(res, 'This track is not for sale.', HTTP_STATUS.NOT_FOUND);
        if (t.userId === buyerId) return bad(res, 'You cannot buy your own track.', HTTP_STATUS.FORBIDDEN);
        if (await buyerOwnsTrack(buyerId, t.id)) return bad(res, 'You already own this track.', HTTP_STATUS.CONFLICT);
        creatorId = t.userId; amountCents = t.priceCents; name = `${t.title} (download)`; item.trackId = t.id;
      } else {
        if (!isValidId(albumId)) return bad(res, 'Invalid albumId.');
        const a = await prisma.album.findUnique({ where: { id: albumId } });
        if (!a || a.status !== 'active' || a.priceCents == null) return bad(res, 'This album is not for sale.', HTTP_STATUS.NOT_FOUND);
        if (a.userId === buyerId) return bad(res, 'You cannot buy your own album.', HTTP_STATUS.FORBIDDEN);
        const have = await prisma.purchase.findFirst({ where: { buyerId, status: 'paid', albumId: a.id }, select: { id: true } });
        if (have) return bad(res, 'You already own this album.', HTTP_STATUS.CONFLICT);
        creatorId = a.userId; amountCents = a.priceCents; name = `${a.title} (album download)`; item.albumId = a.id;
      }

      const split = splitDirectSale(amountCents);
      const purchase = await prisma.purchase.create({
        data: { buyerId, creatorId, ...item, amountCents, creatorShareCents: split.creatorShareCents, platformShareCents: split.platformShareCents, status: 'pending' },
      });

      if (!stripe) {
        // Dev mode only (guarded above)
        const paid = await prisma.purchase.update({ where: { id: purchase.id }, data: { status: 'paid', paidAt: new Date() } });
        return res.json(successResponse({ purchase: paid, message: 'Purchased (dev mode)' }));
      }

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        client_reference_id: buyerId,
        line_items: [{ price_data: { currency: 'usd', product_data: { name }, unit_amount: amountCents }, quantity: 1 }],
        success_url: `${process.env.FRONTEND_URL}/purchases/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.FRONTEND_URL}/purchases/cancel`,
        metadata: { kind: 'purchase', purchaseId: purchase.id },
        payment_intent_data: { metadata: { kind: 'purchase', purchaseId: purchase.id } },
      });
      res.json(successResponse({ sessionId: session.id, url: session.url, purchaseId: purchase.id }));
    } catch (error) {
      console.error('Purchase checkout error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Failed to start checkout' }));
    }
  });

  // What I own
  // Public, read-only: the split for an amount, from the same rules checkout uses. Moves no money.
  router.get('/split', readLimiter, async (req: AuthRequest, res: Response) => {
    const kind = String(req.query.kind || '');
    const cents = Number(req.query.amountCents);
    if (!['sale', 'tip', 'subscription'].includes(kind) || !Number.isInteger(cents) || cents < 100 || cents > 1000000) {
      return res.status(400).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'kind must be sale, tip or subscription and amountCents a whole number from 100 to 1000000' }));
    }
    res.json(successResponse(splitPreview(kind as 'sale' | 'tip' | 'subscription', cents)));
  });

  router.get('/purchases/mine', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const rows = await prisma.purchase.findMany({ where: { buyerId: req.user!.userId, status: 'paid', kind: 'sale' }, orderBy: { paidAt: 'desc' }, take: 500 });
    const tracks = await prisma.track.findMany({ where: { id: { in: rows.filter((r: any) => r.trackId).map((r: any) => r.trackId) } }, select: { id: true, title: true } });
    const albums = await prisma.album.findMany({ where: { id: { in: rows.filter((r: any) => r.albumId).map((r: any) => r.albumId) } }, select: { id: true, title: true } });
    const tName = new Map(tracks.map((t: any) => [t.id, t.title]));
    const aName = new Map(albums.map((a: any) => [a.id, a.title]));
    res.json(successResponse({
      purchases: rows.map((r: any) => ({ id: r.id, trackId: r.trackId, albumId: r.albumId, title: r.trackId ? tName.get(r.trackId) : aName.get(r.albumId), amountCents: r.amountCents, paidAt: r.paidAt })),
    }));
  });

  // What I earned (artist view)
  router.get('/purchases/earnings', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const rows = await prisma.purchase.findMany({ where: { creatorId: req.user!.userId, status: 'paid' }, orderBy: { paidAt: 'desc' }, take: 500 });
    const totalCreatorCents = rows.reduce((n: number, r: any) => n + r.creatorShareCents, 0);
    res.json(successResponse({ sales: rows.length, totalCreatorCents, recent: rows.slice(0, 50).map((r: any) => ({ id: r.id, kind: r.kind, trackId: r.trackId, albumId: r.albumId, amountCents: r.amountCents, creatorShareCents: r.creatorShareCents, paidAt: r.paidAt })) }));
  });

  return router;
}

/** checkout.session.completed for a purchase. Only marks paid if Stripe says paid AND the amount matches. Idempotent. */
export async function handlePurchasePaid(session: Stripe.Checkout.Session): Promise<'paid' | 'ignored' | 'mismatch'> {
  const purchaseId = session.metadata?.purchaseId;
  if (!purchaseId) return 'ignored';
  const p = await prisma.purchase.findUnique({ where: { id: purchaseId } });
  if (!p) return 'ignored';
  if (session.payment_status !== 'paid') return 'ignored';
  if (session.amount_total !== p.amountCents || (session.currency ?? 'usd') !== p.currency) {
    console.error('Purchase amount mismatch', purchaseId, session.amount_total, p.amountCents);
    void alert('payment_mismatch', 'A payment amount did not match the price. Possible tampering. The sale was NOT granted.', { purchaseId, expectedCents: p.amountCents, receivedCents: session.amount_total ?? 'none', sessionId: session.id });
    return 'mismatch';
  }
  const pi = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
  const r = await prisma.purchase.updateMany({
    where: { id: purchaseId, status: 'pending' },
    data: { status: 'paid', paidAt: new Date(), stripeSessionId: session.id, stripePaymentIntent: pi },
  });
  if (r.count > 0) await flagIfLarge('purchase', purchaseId, p.amountCents);
  return r.count > 0 ? 'paid' : 'ignored';
}

/** charge.refunded: a fully refunded purchase stops granting downloads. */
export async function handlePurchaseRefunded(charge: Stripe.Charge): Promise<void> {
  const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
  if (!pi || !charge.refunded) return;
  const hit = await prisma.purchase.findMany({ where: { stripePaymentIntent: pi, status: 'paid' } });
  await prisma.purchase.updateMany({ where: { stripePaymentIntent: pi, status: 'paid' }, data: { status: 'refunded' } });
  const paidOut = hit.filter((h: any) => h.payoutId);
  if (paidOut.length) {
    void alert('refund_after_payout', 'A sale was refunded AFTER the artist was paid. Decide whether to reverse the transfer.', { purchaseId: paidOut[0].id, creatorId: paidOut[0].creatorId, creatorShareCents: paidOut[0].creatorShareCents });
  }
}
