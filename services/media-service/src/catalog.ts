import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import { industryAiLabel, isValidId } from '@mhc/common';

// Public catalog: only ACTIVE tracks are ever listed. Nothing here needs a login.
const readLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' },
});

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
    aiStatus: t.aiStatus,
    industryLabel: industryAiLabel(t.aiStatus),
    createdAt: t.createdAt,
  }));
}

const SELECT = { id: true, title: true, userId: true, aiStatus: true, createdAt: true } as const;

export const catalogRouter = Router();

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

catalogRouter.get('/:id', readLimiter, async (req: Request, res: Response) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid id.', code: 'INVALID_ID' });
    const t = await prisma.track.findUnique({ where: { id: req.params.id }, select: { ...SELECT, status: true, syncLicensing: true } });
    if (!t || t.status !== 'active') return res.status(404).json({ error: 'Track not found.', code: 'NOT_FOUND' });
    const shaped = (await shape([t]))[0];
    res.json({ track: { ...shaped, syncLicensing: t.syncLicensing === true && t.aiStatus !== 'ai_generated' } });
  } catch (error) {
    console.error('[catalog] get error', error);
    res.status(500).json({ error: 'Could not load the track.', code: 'SERVER_ERROR' });
  }
});
