import { Router, Response } from 'express';
import crypto from 'crypto';
import Stripe from 'stripe';
import PDFDocument from 'pdfkit';
import { prisma } from '@mhc/database';
import { flagIfLarge } from './payouts';
import {
  AuthRequest,
  authenticateToken,
  successResponse,
  errorResponse,
  ERROR_CODES,
  HTTP_STATUS,
  PRODUCTION_HOUSE_TIERS,
  ProductionHouseTier,
  SYNC_LICENSE_SCOPES,
  SyncLicenseScope,
  splitLicenseRevenue,
  splitSyncRevenue,
  buildLicenseClauses,
  allowedSyncScopes,
  alert,
} from '@mhc/common';

/**
 * Production house subscriptions + per-track sync/master licenses.
 * Without Stripe configured these routes only run outside production (dev mode);
 * in production they refuse rather than hand out free licenses.
 */
export function createHybridRouter(stripe: Stripe | null): Router {
  const router = Router();
  const devMode = !stripe && process.env.NODE_ENV !== 'production';

  const unavailable = (res: Response) =>
    (void alert('payments_not_configured', 'A customer tried to pay but Stripe is not configured', { path: 'production-house or sync' }), res).status(503).json(
      errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payments are not configured' })
    );

  const bad = (res: Response, message: string) =>
    res.status(HTTP_STATUS.BAD_REQUEST).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message }));

  // ── Production house tiers ────────────────────────────────────────────────
  router.get('/production-house/tiers', (_req, res) => {
    res.json(
      successResponse({
        tiers: PRODUCTION_HOUSE_TIERS,
        syncScopes: SYNC_LICENSE_SCOPES,
      })
    );
  });

  router.get('/production-house/status', authenticateToken, async (req: AuthRequest, res) => {
    const acct = await prisma.productionHouseAccount.findUnique({ where: { userId: req.user!.userId } });
    res.json(successResponse(acct));
  });

  router.post('/production-house/subscribe', authenticateToken, async (req: AuthRequest, res) => {
    try {
      // Paid licensing stays closed until downloads, usage records and artist payouts are built and checked.
      if (process.env.PRODUCTION_HOUSE_ENABLED !== 'true') {
        return res.status(503).json(
          errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Production-house licensing is not open yet.' })
        );
      }
      const userId = req.user!.userId;
      const tier = req.body?.tier as ProductionHouseTier;
      const companyName = typeof req.body?.companyName === 'string' ? req.body.companyName.trim().slice(0, 140) : '';

      if (!(tier in PRODUCTION_HOUSE_TIERS)) return bad(res, 'tier must be basic or pro');
      if (!companyName) return bad(res, 'companyName is required');
      if (!stripe && !devMode) return unavailable(res);

      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) {
        return res.status(HTTP_STATUS.NOT_FOUND).json(
          errorResponse({ code: ERROR_CODES.USER_NOT_FOUND, message: 'User not found' })
        );
      }

      const existing = await prisma.productionHouseAccount.findUnique({ where: { userId } });
      if (existing?.status === 'active') {
        return res.status(HTTP_STATUS.CONFLICT).json(
          errorResponse({ code: ERROR_CODES.ALREADY_EXISTS, message: 'Production house subscription already active' })
        );
      }

      const cfg = PRODUCTION_HOUSE_TIERS[tier];

      if (!stripe) {
        // Dev mode only (guarded above)
        const now = new Date();
        const end = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
        const account = await prisma.productionHouseAccount.upsert({
          where: { userId },
          update: { tier, companyName, status: 'active', currentPeriodStart: now, currentPeriodEnd: end },
          create: { userId, tier, companyName, status: 'active', currentPeriodStart: now, currentPeriodEnd: end },
        });
        return res.json(successResponse({ account, message: 'Activated (dev mode)' }));
      }

      await prisma.productionHouseAccount.upsert({
        where: { userId },
        update: { tier, companyName, status: 'pending' },
        create: { userId, tier, companyName, status: 'pending' },
      });

      const meta = { kind: 'production_house', userId, tier, companyName };
      const session = await stripe.checkout.sessions.create({
        customer_email: user.email,
        payment_method_types: ['card'],
        mode: 'subscription',
        line_items: [
          {
            price_data: {
              currency: 'usd',
              product_data: { name: cfg.name },
              unit_amount: cfg.price,
              recurring: { interval: 'month' },
            },
            quantity: 1,
          },
        ],
        success_url: `${process.env.FRONTEND_URL}/production-house/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.FRONTEND_URL}/production-house/cancel`,
        metadata: meta,
        subscription_data: { metadata: meta },
      });

      res.json(successResponse({ sessionId: session.id, url: session.url }));
    } catch (error: any) {
      console.error('Production house subscribe error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
        errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Failed to start subscription' })
      );
    }
  });

  // ── Sync + master license checkout ────────────────────────────────────────
  router.post('/sync/checkout', authenticateToken, async (req: AuthRequest, res) => {
    try {
      const buyerId = req.user!.userId;
      const { trackId } = req.body ?? {};
      const scope = req.body?.scope as SyncLicenseScope;
      const projectTitle = typeof req.body?.projectTitle === 'string' ? req.body.projectTitle.trim().slice(0, 200) : '';

      if (typeof trackId !== 'string' || !trackId) return bad(res, 'trackId is required');
      if (!(scope in SYNC_LICENSE_SCOPES)) return bad(res, `scope must be one of: ${Object.keys(SYNC_LICENSE_SCOPES).join(', ')}`);
      if (!projectTitle) return bad(res, 'projectTitle is required');
      if (!stripe && !devMode) return unavailable(res);

      const account = await prisma.productionHouseAccount.findUnique({ where: { userId: buyerId } });
      const accountOk =
        account && account.status === 'active' &&
        (!account.currentPeriodEnd || account.currentPeriodEnd.getTime() > Date.now());
      if (!accountOk) {
        return res.status(HTTP_STATUS.FORBIDDEN).json(
          errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'Active production house subscription required' })
        );
      }

      const track = await prisma.track.findUnique({ where: { id: trackId } });
      if (!track || track.status !== 'active') {
        return res.status(HTTP_STATUS.NOT_FOUND).json(
          errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Track not available' })
        );
      }
      if (!track.syncLicensing || track.aiStatus === 'ai_generated') {
        return res.status(HTTP_STATUS.FORBIDDEN).json(
          errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'This track is not available for sync licensing' })
        );
      }

      if (!allowedSyncScopes(track.aiStatus).includes(scope)) {
        return res.status(HTTP_STATUS.FORBIDDEN).json(
          errorResponse({
            code: ERROR_CODES.FORBIDDEN,
            message: `This track is not available for the ${SYNC_LICENSE_SCOPES[scope].label} tier`,
          })
        );
      }

      const scopeCfg = SYNC_LICENSE_SCOPES[scope];
      const { creatorShareCents, platformShareCents } = splitSyncRevenue(scopeCfg.price);
      const certificateNumber = `MHC-SYNC-${new Date().getUTCFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      const license = await prisma.syncLicense.create({
        data: {
          certificateNumber,
          trackId: track.id,
          buyerId,
          buyerCompany: account!.companyName,
          projectTitle,
          scope,
          amountCents: scopeCfg.price,
          creatorShareCents,
          platformShareCents,
          isrcAtSale: track.isrc,
          proStatusAtSale: track.proStatus,
          aiStatusAtSale: track.aiStatus,
        },
      });

      if (!stripe) {
        const paid = await prisma.syncLicense.update({
          where: { id: license.id },
          data: { status: 'paid', paidAt: new Date() },
        });
        return res.json(successResponse({ license: paid, message: 'Licensed (dev mode)' }));
      }

      const session = await stripe.checkout.sessions.create({
        customer_email: req.user!.email,
        payment_method_types: ['card'],
        mode: 'payment',
        line_items: [
          {
            price_data: {
              currency: 'usd',
              product_data: {
                name: `Sync + Master License — ${track.title}`,
                description: `${scopeCfg.label}, worldwide, perpetual, non-exclusive. Project: ${projectTitle}`,
              },
              unit_amount: scopeCfg.price,
            },
            quantity: 1,
          },
        ],
        success_url: `${process.env.FRONTEND_URL}/licenses/${license.id}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.FRONTEND_URL}/library`,
        metadata: { kind: 'sync_license', licenseId: license.id, buyerId },
      });

      await prisma.syncLicense.update({ where: { id: license.id }, data: { stripeSessionId: session.id } });
      res.json(successResponse({ sessionId: session.id, url: session.url, licenseId: license.id }));
    } catch (error: any) {
      console.error('Sync checkout error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
        errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Failed to start license checkout' })
      );
    }
  });

  // Licenses I bought
  router.get('/sync/mine', authenticateToken, async (req: AuthRequest, res) => {
    const licenses = await prisma.syncLicense.findMany({
      where: { buyerId: req.user!.userId },
      orderBy: { createdAt: 'desc' },
      include: { track: { select: { title: true } } },
    });
    res.json(successResponse(licenses));
  });

  // Licenses sold on my tracks (creator earnings)
  router.get('/sync/earnings', authenticateToken, async (req: AuthRequest, res) => {
    const licenses = await prisma.syncLicense.findMany({
      where: { status: 'paid', track: { userId: req.user!.userId } },
      orderBy: { paidAt: 'desc' },
      include: { track: { select: { title: true } } },
    });
    const totalCreatorCents = licenses.reduce((sum, l) => sum + l.creatorShareCents, 0);
    res.json(successResponse({ licenses, totalCreatorCents }));
  });

  // ── Enterprise / national TV: request a quote (never self-serve) ──────────
  router.post('/sync/quote', authenticateToken, async (req: AuthRequest, res) => {
    try {
      const company = typeof req.body?.company === 'string' ? req.body.company.trim().slice(0, 140) : '';
      const projectTitle = typeof req.body?.projectTitle === 'string' ? req.body.projectTitle.trim().slice(0, 200) : '';
      const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 2000) : '';
      const trackId = typeof req.body?.trackId === 'string' && req.body.trackId ? req.body.trackId : null;
      if (!company || !projectTitle || !details) return bad(res, 'company, projectTitle and details are required');

      if (trackId) {
        const t = await prisma.track.findUnique({ where: { id: trackId } });
        if (!t || t.status !== 'active' || !t.syncLicensing || !allowedSyncScopes(t.aiStatus).includes('broadcast')) {
          return bad(res, 'That track is not available for enterprise licensing');
        }
      }

      const quote = await prisma.syncQuote.create({
        data: { userId: req.user!.userId, company, projectTitle, details, trackId },
      });
      res.status(HTTP_STATUS.CREATED).json(successResponse({ id: quote.id, status: quote.status }));
    } catch (error) {
      console.error('Sync quote error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
        errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to submit quote request' })
      );
    }
  });

  // ── PDF certificate ───────────────────────────────────────────────────────
  router.get('/sync/:id/certificate', authenticateToken, async (req: AuthRequest, res) => {
    try {
      const license = await prisma.syncLicense.findUnique({
        where: { id: req.params.id },
        include: { track: true },
      });
      if (!license || license.status !== 'paid') {
        return res.status(HTTP_STATUS.NOT_FOUND).json(
          errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'License not found' })
        );
      }
      const uid = req.user!.userId;
      const allowed = license.buyerId === uid || license.track.userId === uid || req.user!.role === 'ADMIN';
      if (!allowed) {
        return res.status(HTTP_STATUS.FORBIDDEN).json(
          errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'Not your license' })
        );
      }

      // Clause 6 needs the LLC's governing state — refuse rather than print a blank/placeholder
      const governingLaw = process.env.LICENSE_GOVERNING_LAW?.trim();
      if (!governingLaw) {
        console.error('LICENSE_GOVERNING_LAW is not set — cannot issue certificates');
        return res.status(503).json(
          errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Certificates are temporarily unavailable' })
        );
      }

      const creator = await prisma.user.findUnique({
        where: { id: license.track.userId },
        select: { username: true, displayName: true },
      });
      const creatorName = creator?.displayName || creator?.username || 'Unknown';
      const scopeLabel = SYNC_LICENSE_SCOPES[license.scope as SyncLicenseScope]?.label ?? license.scope;
      const aiLabel: Record<string, string> = {
        human: 'Human-created',
        hybrid: 'Hybrid (human + AI)',
        ai_assisted: 'AI-assisted',
        ai_generated: 'AI-generated',
      };

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${license.certificateNumber}.pdf"`);

      const doc = new PDFDocument({ size: 'LETTER', margin: 56 });
      doc.pipe(res);

      doc.fontSize(20).text('SYNC + MASTER USE LICENSE CERTIFICATE', { align: 'center' });
      doc.moveDown(0.3).fontSize(10).fillColor('#555').text('MHC Streaming — Direct-Licensed Catalogue', { align: 'center' });
      doc.moveDown(1.5).fillColor('#000');

      const rows: Array<[string, string]> = [
        ['Certificate No.', license.certificateNumber],
        ['Issued', (license.paidAt ?? license.createdAt).toISOString().slice(0, 10)],
        ['Track', license.track.title],
        ['ISRC', license.isrcAtSale ?? 'Not assigned at time of sale'],
        ['Creator', creatorName],
        ['Creation method', aiLabel[license.aiStatusAtSale] ?? license.aiStatusAtSale],
        ['Licensee', license.buyerCompany],
        ['Project', license.projectTitle],
        ['Use', scopeLabel],
        ['Territory', license.territory],
        ['Term', license.term],
        ['Grant', 'Non-exclusive synchronization and master use'],
        [
          'PRO status',
          license.proStatusAtSale === 'unregistered'
            ? 'Non-PRO / direct-licensed. Not registered with ASCAP, BMI, SESAC, GMR or any foreign PRO.'
            : 'PRO-registered',
        ],
        ['License fee (USD)', (license.amountCents / 100).toFixed(2)],
      ];

      doc.fontSize(11);
      for (const [label, value] of rows) {
        doc.font('Helvetica-Bold').text(`${label}: `, { continued: true });
        doc.font('Helvetica').text(value);
        doc.moveDown(0.4);
      }

      doc.moveDown(0.6).fontSize(13).font('Helvetica-Bold').fillColor('#000').text('License Terms');
      doc.moveDown(0.5);
      const clauses = buildLicenseClauses({
        aiStatus: license.aiStatusAtSale,
        aiToolName: license.track.aiToolName,
        governingLaw,
      });
      for (const c of clauses) {
        doc.fontSize(10).font('Helvetica-Bold').fillColor('#000').text(c.title);
        doc.font('Helvetica').fontSize(9).fillColor('#222').text(c.body, { align: 'justify' });
        doc.moveDown(0.6);
      }
      doc.moveDown(0.4).fontSize(8).fillColor('#555').font('Helvetica')
        .text(
          `Certificate ${license.certificateNumber}. Issued through MHC under the creator's rights warranty ` +
          `made at upload (version ${license.track.warrantyVersion ?? 'n/a'}). Keep with your project clearance files.`
        );
      doc.end();
    } catch (error) {
      console.error('Certificate error:', error);
      if (!res.headersSent) {
        res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
          errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to generate certificate' })
        );
      }
    }
  });

  return router;
}

// ── Webhook helpers ───────────────────────────────────────────────────────────

const TIER_LABEL: Record<string, string> = { basic: 'Basic', pro: 'Pro' };

/** checkout.session.completed for a one-off sync license. Idempotent. */
export async function handleSyncLicensePaid(session: Stripe.Checkout.Session) {
  const licenseId = session.metadata?.licenseId;
  if (!licenseId) return;
  const r = await prisma.syncLicense.updateMany({
    where: { id: licenseId, status: 'pending' },
    data: { status: 'paid', paidAt: new Date(), stripeSessionId: session.id },
  });
  if (r.count > 0) {
    const lic = await prisma.syncLicense.findUnique({ where: { id: licenseId }, select: { amountCents: true } });
    if (lic) await flagIfLarge('sync', licenseId, lic.amountCents);
  }
}

/** Activate / refresh a production house account from its Stripe subscription. */
export async function syncProductionHouseFromSubscription(sub: Stripe.Subscription) {
  const m = sub.metadata ?? {};
  if (m.kind !== 'production_house' || !m.userId) return;
  const active = sub.status === 'active' || sub.status === 'trialing';
  const data = {
    tier: m.tier,
    status: active ? 'active' : sub.status === 'past_due' ? 'past_due' : 'canceled',
    stripeCustomerId: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    stripeSubscriptionId: sub.id,
    currentPeriodStart: new Date(sub.current_period_start * 1000),
    currentPeriodEnd: new Date(sub.current_period_end * 1000),
  };
  await prisma.productionHouseAccount.upsert({
    where: { userId: m.userId },
    update: data,
    create: { userId: m.userId, companyName: m.companyName || 'Production House', ...data },
  });
}

/** invoice.paid for a production house subscription → LicenseRevenue split. Idempotent per invoice. */
export async function handleProductionHouseInvoicePaid(stripe: Stripe, invoice: Stripe.Invoice) {
  const subId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
  if (!subId) return;

  const sub = await stripe.subscriptions.retrieve(subId);
  if (sub.metadata?.kind !== 'production_house') return;

  await syncProductionHouseFromSubscription(sub);

  const already = await prisma.licenseRevenue.findFirst({
    where: { metadata: { path: ['invoiceId'], equals: invoice.id } },
  });
  if (already) return;

  const amount = invoice.amount_paid;
  if (amount <= 0) return;

  const line = invoice.lines.data[0];
  const periodStart = new Date((line?.period?.start ?? invoice.period_start) * 1000);
  const periodEnd = new Date((line?.period?.end ?? invoice.period_end) * 1000);
  const billingMonth = new Date(Date.UTC(periodStart.getUTCFullYear(), periodStart.getUTCMonth(), 1));
  const split = splitLicenseRevenue(amount);

  await prisma.licenseRevenue.create({
    data: {
      subscriptionId: sub.id,
      userId: sub.metadata.userId,
      tier: TIER_LABEL[sub.metadata.tier] ?? sub.metadata.tier,
      amount,
      ...split,
      periodStart,
      periodEnd,
      billingMonth,
      metadata: { invoiceId: invoice.id },
    },
  });
}
