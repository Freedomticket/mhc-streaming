/**
 * Curated artist intake
 *
 * POST /api/intake               — (auth) apply, or update a pending/waitlisted/rejected application
 * GET  /api/intake/me            — (auth) my application status
 * GET  /api/intake/admin/list    — (admin) review queue, oldest first
 * POST /api/intake/admin/approve-clean — (admin) approve every clean pending application
 * PUT  /api/intake/admin/:id     — (admin) approve | waitlist | reject
 *
 * Approval sets User.uploadApproved, which media-service requires for uploads and merch.
 */
import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import { AI_STATUSES, getIpSalt, personKeyFromEmail, isDisposableEmail, isReservedHandle, canUseReservedHandle } from '@mhc/common';
import { assessIntake, nameKey, urlKey, linkKeys, textKey, similarNames } from '../lib/intakeRisk';
import { mailConfigured } from '../utils/mailer';
import { requireAuth } from '../middleware/requireAuth';
import { requireAdmin } from '../middleware/requireAdmin';

const router = Router();
const REVIEW_STATUSES = ['approved', 'waitlist', 'rejected'] as const;

const applyLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: { error: 'Too many submissions. Try again later.', code: 'RATE_LIMIT_INTAKE' },
  standardHeaders: true,
  legacyHeaders: false,
});

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function httpsUrl(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function hashIp(ip: string | undefined): string {
  return crypto.createHash('sha256').update((ip || 'unknown') + getIpSalt()).digest('hex').slice(0, 32);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY_MS = 24 * 60 * 60 * 1000;

// Applicants see the same neutral wording whatever the automatic decision was,
// so attackers learn nothing about which rule fired.
const GENERIC_NOTE = 'Applications are reviewed in batches. We will email you when there is a decision.';

function publicStatus(i: { status: string; autoDecided: boolean }): string {
  if (!i.autoDecided) return i.status;
  if (i.status === 'rejected') return 'waitlist';
  if (i.status === 'waitlist') return 'pending';
  return i.status;
}

router.post('/', requireAuth, applyLimit, async (req: Request, res: Response) => {
  try {
    const b = req.body ?? {};
    const artistName = text(b.artistName, 120);
    const whatYouMake = text(b.whatYouMake, 2000);
    const genre = text(b.genre, 80);
    const creationMethod = text(b.creationMethod, 20);
    const payoutEmail = text(b.payoutEmail, 254).toLowerCase();
    const toolUsed = text(b.toolUsed, 200);

    if (!artistName || !genre) {
      return res.status(400).json({ error: 'artistName and genre are required.', code: 'INVALID_INPUT' });
    }
    if (whatYouMake.length < 20) {
      return res.status(400).json({ error: 'Tell us a little more about what you make (20+ characters).', code: 'INVALID_INPUT' });
    }
    if (!(AI_STATUSES as readonly string[]).includes(creationMethod)) {
      return res.status(400).json({ error: `creationMethod must be one of: ${AI_STATUSES.join(', ')}`, code: 'INVALID_INPUT' });
    }
    if (!EMAIL_RE.test(payoutEmail)) {
      return res.status(400).json({ error: 'A contact email for payments is required.', code: 'INVALID_INPUT' });
    }
    if (b.rightsConfirmed !== true || b.noImitation !== true) {
      return res.status(400).json({ error: 'Please confirm you hold the rights to your music and will not imitate real artists.', code: 'ATTESTATION_REQUIRED' });
    }
    if (creationMethod !== 'human' && !toolUsed) {
      return res.status(400).json({ error: 'Tell us which tools you used to make your music.', code: 'INVALID_INPUT' });
    }
    const sampleUrl = httpsUrl(b.sampleUrl);
    if (b.sampleUrl && !sampleUrl) {
      return res.status(400).json({ error: 'sampleUrl must be a valid https link.', code: 'INVALID_INPUT' });
    }

    const me = await prisma.user.findUnique({
      where: { id: req.userId! },
      select: { id: true, email: true, role: true, createdAt: true, emailVerified: true, personKey: true, personGroup: true },
    });
    if (!me) return res.status(404).json({ error: 'User not found.', code: 'NOT_FOUND' });

    // Verified email is required whenever outgoing mail is configured.
    if (mailConfigured() && !me.emailVerified) {
      return res.status(403).json({ error: 'Please confirm your email address first.', code: 'EMAIL_NOT_VERIFIED' });
    }

    const existing = await prisma.artistIntake.findUnique({ where: { userId: req.userId! } });
    if (existing?.status === 'approved') {
      return res.status(409).json({ error: 'You are already approved.', code: 'ALREADY_APPROVED' });
    }
    // A rejection is final unless an admin reverses it: resubmitting must not wash a decision away.
    if (existing?.status === 'rejected') {
      return res.status(403).json({ error: 'This application has already been reviewed.', code: 'ALREADY_REVIEWED' });
    }

    // ── Build comparison keys ───────────────────────────────────────────────
    const ipHash = hashIp(req.ip);
    const payoutKey = personKeyFromEmail(payoutEmail);
    const nKey = nameKey(artistName);
    const sKey = sampleUrl ? urlKey(sampleUrl) : null;
    const lKeys = linkKeys(text(b.links, 1000));
    const tKey = textKey(whatYouMake);

    // ── Gather signals from other applicants ────────────────────────────────
    const others = { userId: { not: req.userId! } };
    const since = new Date(Date.now() - 30 * DAY_MS);
    const [payoutHits, sampleHits, linkHits, networkHits, nameCandidates, textHits] = await Promise.all([
      prisma.artistIntake.findMany({ where: { ...others, payoutKey }, select: { userId: true, status: true } }),
      sKey ? prisma.artistIntake.findMany({ where: { ...others, sampleKey: sKey }, select: { userId: true, status: true } }) : Promise.resolve([]),
      lKeys.length ? prisma.artistIntake.findMany({ where: { ...others, linkKeys: { hasSome: lKeys } }, select: { userId: true } }) : Promise.resolve([]),
      prisma.artistIntake.findMany({ where: { ...others, ipHash, createdAt: { gt: since } }, select: { status: true } }),
      nKey.length >= 4
        ? prisma.artistIntake.findMany({ where: { ...others, nameKey: { startsWith: nKey.slice(0, 4) } }, select: { userId: true, nameKey: true }, take: 100 })
        : prisma.artistIntake.findMany({ where: { ...others, nameKey: nKey }, select: { userId: true, nameKey: true }, take: 100 }),
      tKey.length >= 40 ? prisma.artistIntake.findMany({ where: { ...others, textHash: tKey }, select: { userId: true } }) : Promise.resolve([]),
    ]);

    const assessment = assessIntake({
      accountAgeMs: Date.now() - me.createdAt.getTime(),
      honeypotFilled: !!(text(b.company, 200) || text(b.website, 200)),
      disposableEmail: isDisposableEmail(me.email) || isDisposableEmail(payoutEmail),
      reservedName: me.role !== 'ADMIN' && isReservedHandle(artistName) && !canUseReservedHandle(me.email),
      sharedPayoutUserIds: payoutHits.map(h => h.userId),
      sharedPayoutRejected: payoutHits.some(h => h.status === 'rejected'),
      sharedSampleUserIds: sampleHits.map(h => h.userId),
      sharedSampleRejected: sampleHits.some(h => h.status === 'rejected'),
      sharedLinkUserIds: linkHits.map(h => h.userId),
      networkOthersAll30d: networkHits.length,
      networkOthersNonRejected: networkHits.filter(h => h.status !== 'rejected').length,
      similarNameUserIds: nameCandidates.filter(c => c.nameKey && similarNames(nKey, c.nameKey)).map(c => c.userId),
      duplicateTextUserIds: textHits.map(h => h.userId),
    });

    // Never downgrade: an application already held stays held until an admin releases it.
    const status =
      assessment.decision === 'rejected' ? 'rejected'
      : existing?.status === 'waitlist' ? 'waitlist'
      : assessment.decision;
    const autoDecided = status !== 'pending';

    const data = {
      artistName, whatYouMake, genre, creationMethod,
      links: text(b.links, 1000) || null,
      sampleUrl,
      proRegistered: b.proRegistered === true,
      wantsSync: b.wantsSync === true && creationMethod !== 'ai_generated',
      payoutEmail, payoutKey, ipHash,
      toolUsed: toolUsed || null,
      rightsAttestedAt: new Date(),
      nameKey: nKey, sampleKey: sKey, linkKeys: lKeys, textHash: tKey || null,
      riskScore: assessment.score,
      riskFlags: assessment.flags.join(',') || null,
      autoDecided: existing?.autoDecided ? true : autoDecided,
      status,
      reviewNote: status === 'rejected' ? GENERIC_NOTE : null,
      reviewedAt: status === 'rejected' ? new Date() : null,
      reviewedBy: status === 'rejected' ? 'auto' : null,
    };

    const intake = await prisma.artistIntake.upsert({
      where: { userId: req.userId! },
      update: data,
      create: { userId: req.userId!, ...data },
    });

    // Accounts that are clearly the same person share one upload quota.
    if (assessment.mergeUserIds.length) {
      const group = await prisma.user.findMany({
        where: { id: { in: assessment.mergeUserIds } },
        select: { id: true, email: true, personKey: true, personGroup: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      });
      const anchor = group[0];
      const key = anchor ? (anchor.personGroup || anchor.personKey || personKeyFromEmail(anchor.email)) : null;
      if (key) {
        await prisma.user.updateMany({ where: { id: { in: [...group.map(g => g.id), req.userId!] } }, data: { personGroup: key } });
      }
    }

    console.log('[intake] submitted', { id: intake.id, userId: req.userId, status, score: assessment.score, flags: assessment.flags });

    const notes: string[] = [];
    if (intake.proRegistered) {
      notes.push('Tracks registered with a PRO cannot be uploaded at launch (uploads warrant they are not PRO-registered).');
    }
    if (creationMethod === 'ai_generated') {
      notes.push('Fully AI-generated tracks can be streamed but are not eligible for sync licensing.');
    }
    res.status(201).json({ success: true, status: publicStatus(intake), notes });
  } catch (error) {
    console.error('[intake] submit error', error);
    res.status(500).json({ error: 'Failed to submit application.', code: 'SERVER_ERROR' });
  }
});

router.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const row = await prisma.artistIntake.findUnique({
      where: { userId: req.userId! },
      select: { status: true, reviewNote: true, createdAt: true, reviewedAt: true, autoDecided: true },
    });
    const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { uploadApproved: true } });
    const intake = row
      ? {
          status: publicStatus(row),
          reviewNote: row.autoDecided && row.status !== 'approved' ? null : row.reviewNote,
          createdAt: row.createdAt,
          reviewedAt: row.autoDecided && row.status !== 'approved' ? null : row.reviewedAt,
        }
      : null;
    res.json({ success: true, intake, uploadApproved: user?.uploadApproved === true });
  } catch (error) {
    console.error('[intake] status error', error);
    res.status(500).json({ error: 'Failed to load status.', code: 'SERVER_ERROR' });
  }
});

// The queue shows only applications that passed automatic triage, cleanest first.
// ?status=waitlist and ?status=rejected include the automatically held / rejected ones
// (check them occasionally; releasing a false positive is one PUT).
router.get('/admin/list', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const status = req.query.status ? String(req.query.status) : 'pending';
    const applications = await prisma.artistIntake.findMany({
      where: { status },
      orderBy: [{ riskScore: 'asc' }, { createdAt: 'asc' }],
      take: 200,
    });
    const users = await prisma.user.findMany({
      where: { id: { in: applications.map((a) => a.userId) } },
      select: { id: true, email: true, username: true, personGroup: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    const counts = await prisma.artistIntake.groupBy({ by: ['status'], _count: { id: true } });
    const autoHeld = await prisma.artistIntake.count({ where: { autoDecided: true, status: { in: ['waitlist', 'rejected'] } } });
    res.json({
      success: true,
      applications: applications.map((a) => ({
        id: a.id,
        userId: a.userId,
        artistName: a.artistName,
        genre: a.genre,
        creationMethod: a.creationMethod,
        whatYouMake: a.whatYouMake,
        links: a.links,
        sampleUrl: a.sampleUrl,
        payoutEmail: a.payoutEmail,
        status: a.status,
        reviewNote: a.reviewNote,
        createdAt: a.createdAt,
        riskScore: a.riskScore,
        riskFlags: a.riskFlags ? a.riskFlags.split(',') : [],
        autoDecided: a.autoDecided,
        user: byId.get(a.userId) ?? null,
        proConflict: a.proRegistered,
        syncEligible: a.creationMethod !== 'ai_generated',
      })),
      byStatus: Object.fromEntries(counts.map((c) => [c.status, c._count.id])),
      autoHeld,
    });
  } catch (error) {
    console.error('[intake] list error', error);
    res.status(500).json({ error: 'Failed to list applications.', code: 'SERVER_ERROR' });
  }
});

// One click: approve every pending application that is completely clean
// (risk score 0, nothing flagged, no PRO conflict). Anything else stays for you to look at.
router.post('/admin/approve-clean', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const clean = await prisma.artistIntake.findMany({
      where: { status: 'pending', riskScore: 0, autoDecided: false, proRegistered: false },
      select: { id: true, userId: true },
      take: 200,
    });
    if (!clean.length) return res.json({ success: true, approved: 0 });
    await prisma.$transaction([
      prisma.artistIntake.updateMany({
        where: { id: { in: clean.map(c => c.id) } },
        data: { status: 'approved', reviewedAt: new Date(), reviewedBy: req.userId, reviewNote: null },
      }),
      prisma.user.updateMany({ where: { id: { in: clean.map(c => c.userId) } }, data: { uploadApproved: true } }),
    ]);
    console.log(`[intake] bulk approved ${clean.length} clean applications by ${req.userId}`);
    res.json({ success: true, approved: clean.length });
  } catch (error) {
    console.error('[intake] approve-clean error', error);
    res.status(500).json({ error: 'Failed to approve applications.', code: 'SERVER_ERROR' });
  }
});

router.put('/admin/:id', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const status = req.body?.status;
    if (!(REVIEW_STATUSES as readonly string[]).includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${REVIEW_STATUSES.join(', ')}`, code: 'INVALID_INPUT' });
    }
    const existing = await prisma.artistIntake.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Application not found.', code: 'NOT_FOUND' });

    const [intake] = await prisma.$transaction([
      prisma.artistIntake.update({
        where: { id: existing.id },
        data: { status, reviewNote: text(req.body?.reviewNote, 1000) || null, reviewedAt: new Date(), reviewedBy: req.userId },
      }),
      prisma.user.update({ where: { id: existing.userId }, data: { uploadApproved: status === 'approved' } }),
    ]);
    console.log(`[intake] ${intake.id} -> ${status} by ${req.userId}`);
    res.json({ success: true, intake });
  } catch (error) {
    console.error('[intake] review error', error);
    res.status(500).json({ error: 'Failed to review application.', code: 'SERVER_ERROR' });
  }
});

export default router;
