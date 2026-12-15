import { Router, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import {
  authenticateToken,
  optionalAuth,
  AuthRequest,
  industryAiLabel,
  isValidId,
  DIRECT_SALE,
  validatePrice,
  cleanText,
} from '@mhc/common';

// Albums are a release unit owned by one account. Only the owner can edit; the public sees only
// ACTIVE albums and only their ACTIVE tracks. Price is stored here; payments reads it from the database.

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' } });
const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' } });

function fail(res: Response, err: unknown) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('[media-service] album error', err);
  return res.status(500).json({ error: 'Something went wrong' });
}
const isAdmin = (req: AuthRequest) => req.user?.role === 'ADMIN';
const wrap = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => (req: AuthRequest, res: Response, _n: NextFunction) => fn(req, res).catch((e) => fail(res, e));

function idParam(v: unknown): string {
  if (!isValidId(v)) throw new HttpError(400, 'BAD_ID', 'Invalid id.');
  return v;
}

async function ownedAlbum(req: AuthRequest, id: string, adminOk = false) {
  const a = await prisma.album.findUnique({ where: { id } });
  if (!a || a.status === 'removed') throw new HttpError(404, 'NOT_FOUND', 'Album not found.');
  if (a.userId !== req.user!.userId && !(adminOk && isAdmin(req))) {
    throw new HttpError(a.status === 'active' ? 403 : 404, a.status === 'active' ? 'FORBIDDEN' : 'NOT_FOUND', a.status === 'active' ? 'This is not your album.' : 'Album not found.');
  }
  return a;
}

async function albumView(a: any, includeInactiveTracks: boolean) {
  const links = await prisma.albumTrack.findMany({ where: { albumId: a.id }, orderBy: { position: 'asc' } });
  const tracks = links.length
    ? await prisma.track.findMany({
        where: { id: { in: links.map((l: any) => l.trackId) }, ...(includeInactiveTracks ? {} : { status: 'active' }) },
        select: { id: true, title: true, userId: true, aiStatus: true, status: true },
      })
    : [];
  const byId = new Map(tracks.map((t: any) => [t.id, t]));
  const owner = await prisma.user.findUnique({ where: { id: a.userId }, select: { username: true, displayName: true } });
  const creator = owner?.displayName || owner?.username || null;
  return {
    id: a.id,
    title: a.title,
    description: a.description,
    coverUrl: a.coverUrl,
    status: a.status,
    priceCents: a.priceCents,
    creator,
    createdAt: a.createdAt,
    tracks: links
      .map((l: any) => byId.get(l.trackId) as any)
      .filter(Boolean)
      .map((t: any) => ({ id: t.id, title: t.title, creator, aiStatus: t.aiStatus, industryLabel: industryAiLabel(t.aiStatus), status: t.status })),
  };
}

export const albumRouter = Router();

albumRouter.post('/', writeLimiter, authenticateToken, wrap(async (req, res) => {
  const userId = req.user!.userId;
  const title = cleanText(req.body?.title, DIRECT_SALE.TITLE_MAX, true);
  if (!title.ok) throw new HttpError(400, 'INVALID_INPUT', `Title: ${title.error}`);
  const desc = cleanText(req.body?.description, DIRECT_SALE.DESCRIPTION_MAX, false);
  if (!desc.ok) throw new HttpError(400, 'INVALID_INPUT', `Description: ${desc.error}`);
  const price = validatePrice('album', req.body?.priceCents === undefined ? null : req.body.priceCents);
  if (!price.ok) throw new HttpError(400, 'INVALID_PRICE', price.error);
  const count = await prisma.album.count({ where: { userId, status: { not: 'removed' } } });
  if (count >= DIRECT_SALE.MAX_ALBUMS_PER_USER) throw new HttpError(400, 'LIMIT', `You can have up to ${DIRECT_SALE.MAX_ALBUMS_PER_USER} albums.`);
  const album = await prisma.album.create({ data: { userId, title: title.value!, description: desc.value, priceCents: price.cents, status: 'draft' } });
  res.status(201).json({ album: await albumView(album, true) });
}));

albumRouter.get('/mine', readLimiter, authenticateToken, wrap(async (req, res) => {
  const rows = await prisma.album.findMany({ where: { userId: req.user!.userId, status: { not: 'removed' } }, orderBy: { createdAt: 'desc' }, take: DIRECT_SALE.MAX_ALBUMS_PER_USER });
  const albums = [];
  for (const a of rows) albums.push(await albumView(a, true));
  res.json({ albums });
}));

albumRouter.get('/', readLimiter, wrap(async (req, res) => {
  const page = Math.min(Math.max(parseInt(String(req.query.page ?? '1'), 10) || 1, 1), 1000);
  const size = 24;
  const rows = await prisma.album.findMany({ where: { status: 'active' }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * size, take: size + 1 });
  const albums = [];
  for (const a of rows.slice(0, size)) { const v = await albumView(a, false); albums.push({ ...v, trackCount: v.tracks.length, tracks: undefined }); }
  res.json({ albums, page, hasMore: rows.length > size });
}));

albumRouter.get('/:id', readLimiter, optionalAuth, wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const a = await prisma.album.findUnique({ where: { id } });
  const isOwner = !!a && !!req.user && a.userId === req.user.userId;
  if (!a || a.status === 'removed' || (a.status !== 'active' && !isOwner && !isAdmin(req))) throw new HttpError(404, 'NOT_FOUND', 'Album not found.');
  res.json({ album: await albumView(a, isOwner), isOwner });
}));

albumRouter.patch('/:id', writeLimiter, authenticateToken, wrap(async (req, res) => {
  const a = await ownedAlbum(req, idParam(req.params.id), true);
  const data: any = {};
  const b = req.body || {};
  if (b.title !== undefined) { const t = cleanText(b.title, DIRECT_SALE.TITLE_MAX, true); if (!t.ok) throw new HttpError(400, 'INVALID_INPUT', `Title: ${t.error}`); data.title = t.value; }
  if (b.description !== undefined) { const d = cleanText(b.description, DIRECT_SALE.DESCRIPTION_MAX, false); if (!d.ok) throw new HttpError(400, 'INVALID_INPUT', `Description: ${d.error}`); data.description = d.value; }
  if (b.priceCents !== undefined) { const p = validatePrice('album', b.priceCents); if (!p.ok) throw new HttpError(400, 'INVALID_PRICE', p.error); data.priceCents = p.cents; }
  if (b.status !== undefined) {
    if (b.status !== 'draft' && b.status !== 'active') throw new HttpError(400, 'INVALID_INPUT', 'Status must be draft or active.');
    if (b.status === 'active') {
      const n = await prisma.albumTrack.count({ where: { albumId: a.id } });
      if (n === 0) throw new HttpError(400, 'EMPTY_ALBUM', 'Add at least one track before publishing.');
    }
    data.status = b.status;
  }
  if (Object.keys(data).length === 0) throw new HttpError(400, 'INVALID_INPUT', 'Nothing to update.');
  const album = await prisma.album.update({ where: { id: a.id }, data });
  res.json({ album: await albumView(album, true) });
}));

// Replace the album's track list (and order). Every track must be the owner's own active track.
albumRouter.put('/:id/tracks', writeLimiter, authenticateToken, wrap(async (req, res) => {
  const a = await ownedAlbum(req, idParam(req.params.id));
  const ids = req.body?.trackIds;
  if (!Array.isArray(ids) || ids.length > DIRECT_SALE.MAX_TRACKS_PER_ALBUM || !ids.every((x: unknown) => isValidId(x)) || new Set(ids).size !== ids.length) {
    throw new HttpError(400, 'INVALID_INPUT', `trackIds must be a list of up to ${DIRECT_SALE.MAX_TRACKS_PER_ALBUM} different track ids.`);
  }
  if (ids.length) {
    const found = await prisma.track.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, status: true } });
    const okIds = new Set(found.filter((t: any) => t.userId === a.userId && t.status === 'active').map((t: any) => t.id));
    if (!ids.every((x: string) => okIds.has(x))) throw new HttpError(400, 'INVALID_TRACKS', 'Albums can only contain your own published tracks.');
  }
  if (ids.length === 0 && a.status === 'active') throw new HttpError(400, 'EMPTY_ALBUM', 'A published album needs at least one track. Unpublish it first.');
  await prisma.$transaction(async (tx: any) => {
    await tx.albumTrack.deleteMany({ where: { albumId: a.id } });
    for (let i = 0; i < ids.length; i++) await tx.albumTrack.create({ data: { albumId: a.id, trackId: ids[i], position: i } });
  });
  res.json({ album: await albumView(a, true) });
}));

albumRouter.delete('/:id', writeLimiter, authenticateToken, wrap(async (req, res) => {
  const a = await ownedAlbum(req, idParam(req.params.id), true);
  // Soft removal: buyers keep what they paid for.
  await prisma.album.update({ where: { id: a.id }, data: { status: 'removed' } });
  res.json({ success: true });
}));
