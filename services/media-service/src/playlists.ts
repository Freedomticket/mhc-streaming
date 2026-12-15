import { Router, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import {
  authenticateToken,
  optionalAuth,
  AuthRequest,
  industryAiLabel,
  PLAYLIST_LIMITS,
  cleanPlaylistInput,
  validatePlaylistOrder,
  isValidId,
} from '@mhc/common';

// Playlists, saved playlists and liked tracks. Only ACTIVE tracks are ever shown or
// added, so pending, rejected or removed tracks can never leak through someone's list.

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' },
});
const readLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMIT' },
});

function fail(res: Response, err: unknown) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('[media-service] playlist error', err);
  return res.status(500).json({ error: 'Something went wrong' });
}

const isAdmin = (req: AuthRequest) => req.user?.role === 'ADMIN';

function requireId(value: unknown, what: string): string {
  if (!isValidId(value)) throw new HttpError(400, 'BAD_ID', `Invalid ${what}.`);
  return value;
}

/** Load a playlist the caller may change (owner, or admin for removal/edit). */
async function ownedPlaylist(req: AuthRequest, id: string, opts: { adminOk: boolean }) {
  const pl = await prisma.playlist.findUnique({ where: { id } });
  if (!pl) throw new HttpError(404, 'NOT_FOUND', 'Playlist not found.');
  const isOwner = pl.ownerId === req.user!.userId;
  if (!isOwner && !(opts.adminOk && isAdmin(req))) {
    // do not reveal that someone else's private playlist exists
    throw new HttpError(pl.isPublic ? 403 : 404, pl.isPublic ? 'FORBIDDEN' : 'NOT_FOUND', pl.isPublic ? 'This is not your playlist.' : 'Playlist not found.');
  }
  return pl;
}

async function visibleTracks(ids: string[]) {
  if (ids.length === 0) return new Map<string, any>();
  const tracks = await prisma.track.findMany({
    where: { id: { in: ids }, status: 'active' },
    select: { id: true, title: true, isrc: true, aiStatus: true, userId: true, createdAt: true },
  });
  const creators = await prisma.user.findMany({
    where: { id: { in: [...new Set(tracks.map((t: any) => t.userId))] as string[] } },
    select: { id: true, username: true, displayName: true },
  });
  const names = new Map(creators.map((c: any) => [c.id, c.displayName || c.username]));
  return new Map(
    tracks.map((t: any) => [
      t.id,
      {
        id: t.id,
        title: t.title,
        isrc: t.isrc,
        aiStatus: t.aiStatus,
        industryLabel: industryAiLabel(t.aiStatus),
        creator: names.get(t.userId) ?? null,
        createdAt: t.createdAt,
      },
    ])
  );
}

function summary(p: any) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    isPublic: p.isPublic,
    trackCount: p._count?.tracks ?? 0,
    updatedAt: p.updatedAt,
  };
}

export const playlistRouter = Router();
export const libraryRouter = Router();

// ── Playlists ────────────────────────────────────────────────────────────────

playlistRouter.post('/', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const input = cleanPlaylistInput(req.body, { partial: false });
    if (!input.ok) throw new HttpError(400, 'INVALID', input.error);
    const userId = req.user!.userId;
    const count = await prisma.playlist.count({ where: { ownerId: userId } });
    if (count >= PLAYLIST_LIMITS.maxPlaylistsPerUser) {
      throw new HttpError(409, 'PLAYLIST_LIMIT', `You can have up to ${PLAYLIST_LIMITS.maxPlaylistsPerUser} playlists.`);
    }
    const created = await prisma.playlist.create({
      data: {
        ownerId: userId,
        name: input.value.name!,
        description: input.value.description ?? null,
        isPublic: input.value.isPublic ?? false,
      },
    });
    return res.status(201).json({ playlist: summary({ ...created, _count: { tracks: 0 } }) });
  } catch (err) { return fail(res, err); }
});

playlistRouter.get('/mine', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await prisma.playlist.findMany({
      where: { ownerId: req.user!.userId },
      orderBy: { updatedAt: 'desc' },
      take: PLAYLIST_LIMITS.maxPlaylistsPerUser,
      include: { _count: { select: { tracks: true } } },
    });
    return res.json({ playlists: rows.map(summary) });
  } catch (err) { return fail(res, err); }
});

playlistRouter.get('/:id', readLimiter, optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = requireId(req.params.id, 'playlist id');
    const pl = await prisma.playlist.findUnique({ where: { id } });
    const uid = req.user?.userId;
    const isOwner = !!uid && pl?.ownerId === uid;
    if (!pl || (!pl.isPublic && !isOwner && !isAdmin(req))) {
      throw new HttpError(404, 'NOT_FOUND', 'Playlist not found.');
    }
    const items = await prisma.playlistTrack.findMany({
      where: { playlistId: id },
      orderBy: { position: 'asc' },
      take: PLAYLIST_LIMITS.maxTracksPerPlaylist,
    });
    const byId = await visibleTracks(items.map((i: any) => i.trackId));
    const tracks = items.map((i: any) => byId.get(i.trackId)).filter(Boolean);
    let saved = false;
    if (uid && !isOwner) {
      const s = await prisma.savedPlaylist.findUnique({ where: { userId_playlistId: { userId: uid, playlistId: id } } });
      saved = !!s;
    }
    const owner = await prisma.user.findUnique({ where: { id: pl.ownerId }, select: { username: true, displayName: true } });
    return res.json({
      playlist: {
        id: pl.id,
        name: pl.name,
        description: pl.description,
        isPublic: pl.isPublic,
        owner: owner ? owner.displayName || owner.username : null,
        isOwner,
        saved,
        trackCount: tracks.length,
        updatedAt: pl.updatedAt,
      },
      tracks,
    });
  } catch (err) { return fail(res, err); }
});

playlistRouter.patch('/:id', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const id = requireId(req.params.id, 'playlist id');
    const input = cleanPlaylistInput(req.body, { partial: true });
    if (!input.ok) throw new HttpError(400, 'INVALID', input.error);
    await ownedPlaylist(req, id, { adminOk: true });
    const updated = await prisma.playlist.update({ where: { id }, data: input.value });
    return res.json({ playlist: summary(updated) });
  } catch (err) { return fail(res, err); }
});

playlistRouter.delete('/:id', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const id = requireId(req.params.id, 'playlist id');
    await ownedPlaylist(req, id, { adminOk: true });
    await prisma.playlist.delete({ where: { id } });
    return res.json({ ok: true });
  } catch (err) { return fail(res, err); }
});

playlistRouter.post('/:id/tracks', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const id = requireId(req.params.id, 'playlist id');
    const trackId = requireId(req.body?.trackId, 'track id');
    await ownedPlaylist(req, id, { adminOk: false });
    const track = await prisma.track.findUnique({ where: { id: trackId }, select: { id: true, status: true } });
    if (!track || track.status !== 'active') throw new HttpError(404, 'TRACK_NOT_FOUND', 'Track not found.');

    await prisma.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'playlist:' + id}))`;
      const count = await tx.playlistTrack.count({ where: { playlistId: id } });
      if (count >= PLAYLIST_LIMITS.maxTracksPerPlaylist) {
        throw new HttpError(409, 'PLAYLIST_FULL', `A playlist can hold up to ${PLAYLIST_LIMITS.maxTracksPerPlaylist} tracks.`);
      }
      const dup = await tx.playlistTrack.findUnique({ where: { playlistId_trackId: { playlistId: id, trackId } } });
      if (dup) throw new HttpError(409, 'ALREADY_IN_PLAYLIST', 'That track is already in this playlist.');
      const last = await tx.playlistTrack.aggregate({ where: { playlistId: id }, _max: { position: true } });
      await tx.playlistTrack.create({ data: { playlistId: id, trackId, position: (last._max.position ?? -1) + 1 } });
      await tx.playlist.update({ where: { id }, data: { updatedAt: new Date() } });
    });
    return res.status(201).json({ ok: true });
  } catch (err) { return fail(res, err); }
});

playlistRouter.delete('/:id/tracks/:trackId', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const id = requireId(req.params.id, 'playlist id');
    const trackId = requireId(req.params.trackId, 'track id');
    await ownedPlaylist(req, id, { adminOk: false });
    await prisma.playlistTrack.deleteMany({ where: { playlistId: id, trackId } });
    await prisma.playlist.update({ where: { id }, data: { updatedAt: new Date() } });
    return res.json({ ok: true });
  } catch (err) { return fail(res, err); }
});

playlistRouter.put('/:id/order', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const id = requireId(req.params.id, 'playlist id');
    await ownedPlaylist(req, id, { adminOk: false });
    await prisma.$transaction(async (tx: any) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'playlist:' + id}))`;
      const current = await tx.playlistTrack.findMany({
        where: { playlistId: id },
        orderBy: { position: 'asc' },
        take: PLAYLIST_LIMITS.maxTracksPerPlaylist,
      });
      const check = validatePlaylistOrder(current.map((c: any) => c.trackId), req.body?.trackIds);
      if (!check.ok) throw new HttpError(400, 'INVALID_ORDER', check.error);
      const rowByTrack = new Map(current.map((c: any) => [c.trackId, c.id]));
      for (let i = 0; i < check.value.length; i++) {
        await tx.playlistTrack.update({ where: { id: rowByTrack.get(check.value[i]) }, data: { position: i } });
      }
      await tx.playlist.update({ where: { id }, data: { updatedAt: new Date() } });
    });
    return res.json({ ok: true });
  } catch (err) { return fail(res, err); }
});

// Save (keep) someone else's PUBLIC playlist in the library
playlistRouter.post('/:id/save', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const id = requireId(req.params.id, 'playlist id');
    const userId = req.user!.userId;
    const pl = await prisma.playlist.findUnique({ where: { id } });
    if (!pl || !pl.isPublic) throw new HttpError(404, 'NOT_FOUND', 'Playlist not found.');
    if (pl.ownerId === userId) throw new HttpError(400, 'OWN_PLAYLIST', 'This is already your playlist.');
    const existing = await prisma.savedPlaylist.findUnique({ where: { userId_playlistId: { userId, playlistId: id } } });
    if (!existing) {
      const count = await prisma.savedPlaylist.count({ where: { userId } });
      if (count >= PLAYLIST_LIMITS.maxSavedPlaylists) {
        throw new HttpError(409, 'SAVED_LIMIT', 'Your library of saved playlists is full.');
      }
      await prisma.savedPlaylist.create({ data: { userId, playlistId: id } });
    }
    return res.status(201).json({ ok: true });
  } catch (err) { return fail(res, err); }
});

playlistRouter.delete('/:id/save', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const id = requireId(req.params.id, 'playlist id');
    await prisma.savedPlaylist.deleteMany({ where: { userId: req.user!.userId, playlistId: id } });
    return res.json({ ok: true });
  } catch (err) { return fail(res, err); }
});

// ── Library: my playlists, saved playlists, liked tracks ─────────────────────

libraryRouter.get('/', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const mine = await prisma.playlist.findMany({
      where: { ownerId: userId },
      orderBy: { updatedAt: 'desc' },
      take: PLAYLIST_LIMITS.maxPlaylistsPerUser,
      include: { _count: { select: { tracks: true } } },
    });
    const savedRows = await prisma.savedPlaylist.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const savedPlaylists = savedRows.length
      ? await prisma.playlist.findMany({
          where: { id: { in: savedRows.map((s: any) => s.playlistId) }, isPublic: true },
          include: { _count: { select: { tracks: true } } },
        })
      : [];
    const likedRows = await prisma.savedTrack.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const byId = await visibleTracks(likedRows.map((l: any) => l.trackId));
    return res.json({
      playlists: mine.map(summary),
      saved: savedPlaylists.map(summary),
      likedTracks: likedRows.map((l: any) => byId.get(l.trackId)).filter(Boolean),
    });
  } catch (err) { return fail(res, err); }
});

libraryRouter.post('/tracks/:trackId', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const trackId = requireId(req.params.trackId, 'track id');
    const userId = req.user!.userId;
    const track = await prisma.track.findUnique({ where: { id: trackId }, select: { id: true, status: true } });
    if (!track || track.status !== 'active') throw new HttpError(404, 'TRACK_NOT_FOUND', 'Track not found.');
    const existing = await prisma.savedTrack.findUnique({ where: { userId_trackId: { userId, trackId } } });
    if (!existing) {
      const count = await prisma.savedTrack.count({ where: { userId } });
      if (count >= PLAYLIST_LIMITS.maxSavedTracks) {
        throw new HttpError(409, 'SAVED_LIMIT', 'Your saved tracks library is full.');
      }
      await prisma.savedTrack.create({ data: { userId, trackId } });
    }
    return res.status(201).json({ ok: true });
  } catch (err) { return fail(res, err); }
});

libraryRouter.delete('/tracks/:trackId', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const trackId = requireId(req.params.trackId, 'track id');
    await prisma.savedTrack.deleteMany({ where: { userId: req.user!.userId, trackId } });
    return res.json({ ok: true });
  } catch (err) { return fail(res, err); }
});
