import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import { ownsTrack } from './entitlements';
import { industryAiLabel, isValidId, authenticateToken, AuthRequest, validatePrice, alert } from '@mhc/common';

// Public catalog: only ACTIVE tracks are ever listed. Nothing here needs a login.
const readLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' },
});

const PRO_BURST_AT = 5;

async function shape(tracks: any[]) {
  const creators = await prisma.user.findMany({
    where: { id: { in: [...new Set(tracks.map((t) => t.userId))] as string[] } },
    select: { id: true, username: true, displayName: true },
  });
  const names = new Map(creators.map((c: any) => [c.id, c.displayName || c.username]));
  return tracks.map((t) => ({
    id: t.id,
    title: t.title,
    creator: names.get(t.userId) ?? null,
    creatorId: t.userId,
    aiStatus: t.aiStatus,
    industryLabel: industryAiLabel(t.aiStatus),
    createdAt: t.createdAt,
  }));
}

const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' },
});

const SELECT = { id: true, title: true, userId: true, aiStatus: true, createdAt: true } as const;

export const catalogRouter = Router();

// GET /tracks/mine (login): the caller's own tracks, any status, with their sale price
catalogRouter.get('/mine', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await prisma.track.findMany({
      where: { userId: req.user!.userId },
      select: { ...SELECT, status: true, priceCents: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const shaped = await shape(rows);
    res.json({ tracks: shaped.map((t: any, i: number) => ({ ...t, status: rows[i].status, priceCents: rows[i].priceCents })) });
  } catch (error) {
    console.error('[catalog] mine error', error);
    res.status(500).json({ error: 'Could not load your tracks.', code: 'SERVER_ERROR' });
  }
});

// PATCH /tracks/:id/price (owner) { priceCents: number | null }
catalogRouter.patch('/:id/price', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid id.', code: 'INVALID_ID' });
    const p = validatePrice('track', req.body?.priceCents === undefined ? undefined : req.body.priceCents);
    if (!p.ok) return res.status(400).json({ error: p.error, code: 'INVALID_PRICE' });
    const t = await prisma.track.findUnique({ where: { id: req.params.id }, select: { id: true, userId: true } });
    if (!t || t.userId !== req.user!.userId) return res.status(404).json({ error: 'Track not found.', code: 'NOT_FOUND' });
    await prisma.track.update({ where: { id: t.id }, data: { priceCents: p.cents } });
    res.json({ success: true, priceCents: p.cents });
  } catch (error) {
    console.error('[catalog] price error', error);
    res.status(500).json({ error: 'Could not save the price.', code: 'SERVER_ERROR' });
  }
});

// POST /tracks/:id/pro-registered (owner): "This track is now registered with a PRO."
// One tap, no form, no proof, no penalty. Streaming, sales and licensing for THIS track pause right away; nothing is deleted
// and earnings are untouched. Only an admin can release the pause, after checking the track is cleared to stream.
catalogRouter.post('/:id/pro-registered', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid id.', code: 'INVALID_ID' });
    const t = await prisma.track.findUnique({ where: { id: req.params.id }, select: { id: true, userId: true, status: true, syncLicensing: true } });
    if (!t || t.userId !== req.user!.userId) return res.status(404).json({ error: 'Track not found.', code: 'NOT_FOUND' });
    if (t.status === 'rights_paused') return res.json({ success: true, status: 'rights_paused', message: 'This track is already paused.' });
    const pause = t.status === 'active' || t.status === 'pending';
    await prisma.track.update({ where: { id: t.id }, data: { proStatus: 'pro_registered', syncLicensing: false, ...(pause ? { status: 'rights_paused' } : {}) } });
    await prisma.auditEvent.create({ data: { actorId: req.user!.userId, action: 'track.pro_registered', subjectType: 'track', subjectId: t.id, meta: { previousStatus: t.status, previousSyncLicensing: t.syncLicensing } as any } });
    // Many in an hour is a warning sign (a rights claim, a mistake, or a mass opt-in), so the owner is told right away.
    const recent = await prisma.auditEvent.findMany({ where: { action: 'track.pro_registered', createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } }, take: 50 });
    if (recent.length >= PRO_BURST_AT) void alert('pro_registration_burst', 'Many tracks were marked as registered with a PRO within an hour. They are paused, not deleted. Check whether a rights claim or a mistake is behind it, and consider pausing licensing payouts.', { count: recent.length });
    res.json({ success: true, status: pause ? 'rights_paused' : t.status, message: 'Thank you. This track is paused for now. Nothing was deleted and your earnings are untouched.' });
  } catch (error) {
    console.error('[catalog] pro-registered error', error);
    res.status(500).json({ error: 'Could not pause the track. Try again.', code: 'SERVER_ERROR' });
  }
});

// GET /tracks?q=&page=1  (24 per page, newest first)
catalogRouter.get('/', readLimiter, async (req: Request, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const page = Math.min(Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1), 1000);
    const size = 24;
    const where: any = { status: 'active' };
    if (q) where.title = { contains: q, mode: 'insensitive' };
    const rows = await prisma.track.findMany({
      where,
      select: SELECT,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * size,
      take: size + 1,
    });
    const hasMore = rows.length > size;
    res.json({ tracks: await shape(rows.slice(0, size)), page, hasMore });
  } catch (error) {
    console.error('[catalog] list error', error);
    res.status(500).json({ error: 'Could not load tracks.', code: 'SERVER_ERROR' });
  }
});

// GET /tracks/:id/access (login): can I download this?
catalogRouter.get('/:id/access', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid id.', code: 'INVALID_ID' });
    const t = await prisma.track.findUnique({ where: { id: req.params.id }, select: { id: true, userId: true, status: true } });
    if (!t || (t.status !== 'active' && t.userId !== req.user!.userId)) return res.status(404).json({ error: 'Track not found.', code: 'NOT_FOUND' });
    res.json({ owned: await ownsTrack(req.user!.userId, t) });
  } catch (error) {
    console.error('[catalog] access error', error);
    res.status(500).json({ error: 'Could not check access.', code: 'SERVER_ERROR' });
  }
});

catalogRouter.get('/:id', readLimiter, async (req: Request, res: Response) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid id.', code: 'INVALID_ID' });
    const t = await prisma.track.findUnique({ where: { id: req.params.id }, select: { ...SELECT, status: true, syncLicensing: true, priceCents: true } });
    if (!t || t.status !== 'active') return res.status(404).json({ error: 'Track not found.', code: 'NOT_FOUND' });
    const shaped = (await shape([t]))[0];
    res.json({ track: { ...shaped, priceCents: t.priceCents, syncLicensing: t.syncLicensing === true && t.aiStatus !== 'ai_generated' } });
  } catch (error) {
    console.error('[catalog] get error', error);
    res.status(500).json({ error: 'Could not load the track.', code: 'SERVER_ERROR' });
  }
});
