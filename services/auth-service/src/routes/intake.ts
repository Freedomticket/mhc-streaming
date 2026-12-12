/**
 * Curated artist intake
 *
 * POST /api/intake               — (auth) apply, or update a pending/waitlisted/rejected application
 * GET  /api/intake/me            — (auth) my application status
 * GET  /api/intake/admin/list    — (admin) review queue, oldest first
 * PUT  /api/intake/admin/:id     — (admin) approve | waitlist | reject
 *
 * Approval sets User.uploadApproved, which media-service requires for uploads and merch.
 */
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import { AI_STATUSES } from '@mhc/common';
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

router.post('/', requireAuth, applyLimit, async (req: Request, res: Response) => {
  try {
    const b = req.body ?? {};
    const artistName = text(b.artistName, 120);
    const whatYouMake = text(b.whatYouMake, 2000);
    const genre = text(b.genre, 80);
    const creationMethod = text(b.creationMethod, 20);

    if (!artistName || !genre) {
      return res.status(400).json({ error: 'artistName and genre are required.', code: 'INVALID_INPUT' });
    }
    if (whatYouMake.length < 20) {
      return res.status(400).json({ error: 'Tell us a little more about what you make (20+ characters).', code: 'INVALID_INPUT' });
    }
    if (!(AI_STATUSES as readonly string[]).includes(creationMethod)) {
      return res.status(400).json({ error: `creationMethod must be one of: ${AI_STATUSES.join(', ')}`, code: 'INVALID_INPUT' });
    }
    const sampleUrl = httpsUrl(b.sampleUrl);
    if (b.sampleUrl && !sampleUrl) {
      return res.status(400).json({ error: 'sampleUrl must be a valid https link.', code: 'INVALID_INPUT' });
    }

    const existing = await prisma.artistIntake.findUnique({ where: { userId: req.userId! } });
    if (existing?.status === 'approved') {
      return res.status(409).json({ error: 'You are already approved.', code: 'ALREADY_APPROVED' });
    }

    const data = {
      artistName, whatYouMake, genre, creationMethod,
      links: text(b.links, 1000) || null,
      sampleUrl,
      proRegistered: b.proRegistered === true,
      wantsSync: b.wantsSync === true && creationMethod !== 'ai_generated',
      status: 'pending',
      reviewNote: null,
      reviewedAt: null,
      reviewedBy: null,
    };

    const intake = await prisma.artistIntake.upsert({
      where: { userId: req.userId! },
      update: data,
      create: { userId: req.userId!, ...data },
    });

    const notes: string[] = [];
    if (intake.proRegistered) {
      notes.push('Tracks registered with a PRO cannot be uploaded at launch (uploads warrant they are not PRO-registered).');
    }
    if (creationMethod === 'ai_generated') {
      notes.push('Fully AI-generated tracks can be streamed but are not eligible for sync licensing.');
    }
    res.status(201).json({ success: true, status: intake.status, notes });
  } catch (error) {
    console.error('[intake] submit error', error);
    res.status(500).json({ error: 'Failed to submit application.', code: 'SERVER_ERROR' });
  }
});

router.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const intake = await prisma.artistIntake.findUnique({
      where: { userId: req.userId! },
      select: { status: true, reviewNote: true, createdAt: true, reviewedAt: true },
    });
    const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { uploadApproved: true } });
    res.json({ success: true, intake, uploadApproved: user?.uploadApproved === true });
  } catch (error) {
    console.error('[intake] status error', error);
    res.status(500).json({ error: 'Failed to load status.', code: 'SERVER_ERROR' });
  }
});

router.get('/admin/list', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const status = req.query.status ? String(req.query.status) : 'pending';
    const applications = await prisma.artistIntake.findMany({
      where: { status },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const users = await prisma.user.findMany({
      where: { id: { in: applications.map((a) => a.userId) } },
      select: { id: true, email: true, username: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    const counts = await prisma.artistIntake.groupBy({ by: ['status'], _count: { id: true } });
    res.json({
      success: true,
      applications: applications.map((a) => ({
        ...a,
        user: byId.get(a.userId) ?? null,
        // flags so you can triage quickly
        proConflict: a.proRegistered,
        syncEligible: a.creationMethod !== 'ai_generated',
      })),
      byStatus: Object.fromEntries(counts.map((c) => [c.status, c._count.id])),
    });
  } catch (error) {
    console.error('[intake] list error', error);
    res.status(500).json({ error: 'Failed to list applications.', code: 'SERVER_ERROR' });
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
