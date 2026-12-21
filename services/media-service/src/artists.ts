import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import { industryAiLabel } from '@mhc/common';

// Public artist pages. An artist appears here ONLY when an admin has made the profile public AND put it on the
// front page ("manual" spotlight). Everything else, including a profile that is hidden for now, answers exactly
// like an artist that does not exist. Nothing about money, owners or contact details is ever returned.
const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' } });

const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const PUBLIC = { isPublic: true, spotlightMode: 'manual' } as const;
const card = (a: any) => ({ id: a.id, name: a.name, slug: a.slug, bio: a.bio ?? null, theme: a.theme });

export function createArtistsRouter(): Router {
  const router = Router();

  router.get('/', readLimiter, async (_req: Request, res: Response) => {
    try {
      const rows = await prisma.artist.findMany({ where: { ...PUBLIC }, orderBy: { name: 'asc' }, take: 100 });
      res.json({ artists: rows.map(card) });
    } catch (error) {
      console.error('[artists] list error', error);
      res.status(500).json({ error: 'Could not load artists.', code: 'SERVER_ERROR' });
    }
  });

  router.get('/:slug', readLimiter, async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || '').toLowerCase();
      if (!SLUG.test(slug)) return res.status(404).json({ error: 'Artist not found.', code: 'NOT_FOUND' });
      const a = await prisma.artist.findFirst({ where: { slug, ...PUBLIC } });
      if (!a) return res.status(404).json({ error: 'Artist not found.', code: 'NOT_FOUND' });
      const tracks = a.ownerUserId
        ? await prisma.track.findMany({ where: { userId: a.ownerUserId, status: 'active' }, orderBy: { createdAt: 'desc' }, take: 50 })
        : [];
      res.json({
        artist: card(a),
        tracks: tracks.map((t: any) => ({ id: t.id, title: t.title, aiStatus: t.aiStatus, industryLabel: industryAiLabel(t.aiStatus), createdAt: t.createdAt })),
      });
    } catch (error) {
      console.error('[artists] get error', error);
      res.status(500).json({ error: 'Could not load the artist.', code: 'SERVER_ERROR' });
    }
  });

  return router;
}
