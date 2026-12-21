import express, { Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import { checkUploadQuota, getPersonContext } from './quota';
import { alert, installCrashAlerts } from '@mhc/common';
import { catalogRouter } from './catalog';
import { albumRouter } from './albums';
import { createArtistsRouter } from './artists';
import { createLicensedRouter } from './licensed';
import { createSafetyRouter, scanUploadedFile } from './safety';
import { createReportsRouter } from './reports';
import { ownsTrack } from './entitlements';
import { playlistRouter, libraryRouter } from './playlists';
import {
  authenticateToken,
  optionalAuth,
  getIpSalt,
  AuthRequest,
  validateUploadRights,
  industryAiLabel,
  normalizeIsrc,
  MERCH_KINDS,
  AI_STATUSES,
  allowedSyncScopes,
  SYNC_LICENSE_SCOPES,
} from '@mhc/common';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3003;

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
}));
app.use(express.json({ limit: '256kb' }));
app.use('/playlists', playlistRouter);
app.use('/library', libraryRouter);
app.use('/tracks', catalogRouter);
app.use('/albums', albumRouter);
app.use('/artists', createArtistsRouter());
app.use('/', createLicensedRouter(process.env.UPLOAD_DIR || '/tmp/mhc-uploads'));
app.use('/', createSafetyRouter(process.env.UPLOAD_DIR || '/tmp/mhc-uploads'));
app.use('/', createReportsRouter());

// Local upload directory (swap for S3/Backblaze in production)
const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/mhc-uploads';
if (process.env.NODE_ENV === 'production' && UPLOAD_DIR.startsWith('/tmp')) {
  console.warn('[media] WARNING: UPLOAD_DIR is in /tmp, so uploaded files are deleted on every redeploy. Attach a Render disk and set UPLOAD_DIR to its path.');
  void alert('upload_dir_ephemeral', 'Uploads are being saved to temporary storage and WILL be lost on the next deploy. Attach a Render disk and set UPLOAD_DIR.', { uploadDir: UPLOAD_DIR });
}
if (!fs.existsSync(UPLOAD_DIR)) {
  try {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  } catch (e: any) {
    // Stop on purpose: quietly saving somewhere else would lose every upload at the next deploy.
    console.error(`[media] Cannot create the uploads folder ${UPLOAD_DIR} (${e?.code || 'error'}). In Render: open this service, click Disks, Add Disk with mount path equal to the start of UPLOAD_DIR (for example /var/data), then redeploy.`);
    process.exit(1);
  }
}

// Multer — disk storage
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const id = crypto.randomUUID();
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 * 1024 }, // 4 GB (supports 45-min broadcast quality)
  fileFilter: (_req, file, cb) => {
    if (/^(audio|video|image)\//.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only audio, video, and image files are allowed'));
    }
  },
});

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'healthy', service: 'media-service', timestamp: new Date().toISOString() });
});

// ── Upload ────────────────────────────────────────────────────────────────────
// Requires login. Every upload must carry the non-PRO warranty; AI-involved tracks
// must also carry the AI commercial-rights confirmation. Fully-AI tracks can never
// be opted into sync licensing. Warranty acceptance is timestamped on the Track.

// Curated onboarding: only approved accounts (or admins) may upload or list merch.
async function requireOnboarded(req: AuthRequest, res: Response, next: express.NextFunction) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { uploadApproved: true, role: true, safetyHold: true },
    });
    if (user?.safetyHold) {
      return res.status(403).json({ error: 'Your account is under review. Please contact support.', code: 'ACCOUNT_UNDER_REVIEW' });
    }
    if (user && (user.uploadApproved || user.role === 'ADMIN')) return next();
    return res.status(403).json({
      error: 'Your artist application has not been approved yet.',
      code: 'ONBOARDING_REQUIRED',
    });
  } catch (err) {
    console.error('[media-service] onboarding check error', err);
    return res.status(500).json({ error: 'Authorization check failed' });
  }
}

function hashIp(ip: string | undefined): string {
  return crypto
    .createHash('sha256')
    .update((ip || 'unknown') + getIpSalt())
    .digest('hex')
    .slice(0, 32);
}

function discardUpload(file: Express.Multer.File | undefined) {
  if (file) fs.unlink(file.path, () => undefined);
}

// Anti-abuse: hard per-network ceiling on upload attempts, before any bytes are accepted.
const uploadAttemptLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many upload attempts. Please try again later.', code: 'UPLOAD_RATE_LIMIT' },
});

class QuotaError extends Error {
  constructor(public decision: import('@mhc/common').QuotaDecision) { super('quota'); }
}

function sendQuotaDenied(res: Response, d: import('@mhc/common').QuotaDecision) {
  const retry = Math.max(1, Math.ceil(((d.resetsAt?.getTime() ?? Date.now()) - Date.now()) / 1000));
  res.setHeader('Retry-After', String(retry));
  return res.status(429).json({
    error: d.message,
    code: 'UPLOAD_LIMIT',
    limit: d.limit,
    resetsAt: d.resetsAt?.toISOString(),
    usage: d.usage,
  });
}

// Cheap pre-check BEFORE multer reads the file: daily/network/total caps. The
// method-specific limit is checked again, atomically, once the declared creation
// method is known (see the upload handler).
async function uploadPrecheck(req: AuthRequest, res: Response, next: express.NextFunction) {
  try {
    const decision = await checkUploadQuota(prisma, req.user!.userId, hashIp(req.ip));
    if (decision && !decision.allowed) return sendQuotaDenied(res, decision);
    return next();
  } catch (err) {
    console.error('[media-service] quota precheck error', err);
    return res.status(500).json({ error: 'Upload check failed' });
  }
}

// Current usage for the signed-in artist (drives the "X of Y used" display).
app.get('/upload/quota', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const d = await checkUploadQuota(prisma, req.user!.userId, hashIp(req.ip));
    if (!d) return res.status(404).json({ error: 'User not found' });
    return res.json({ allowed: d.allowed, usage: d.usage, resetsAt: d.resetsAt?.toISOString(), message: d.message });
  } catch (err) {
    console.error('[media-service] quota read error', err);
    return res.status(500).json({ error: 'Failed to load upload quota' });
  }
});

app.post('/upload', uploadAttemptLimiter, authenticateToken, requireOnboarded, uploadPrecheck, upload.single('file'), async (req: AuthRequest, res: Response) => {
  const file = req.file;
  try {
    if (!file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }
    const userId = req.user!.userId;

    // Illegal-content check comes first, before the file is looked at in any other way.
    const scan = await scanUploadedFile(file, userId, UPLOAD_DIR);
    if (scan.blocked) {
      return res.status(422).json({ error: 'This file cannot be accepted. Your account is under review.', code: 'FILE_REJECTED' });
    }

    const rights = validateUploadRights(req.body);
    if (!rights.ok) {
      discardUpload(file);
      return res.status(400).json({ error: rights.error, code: 'RIGHTS_REQUIRED' });
    }

    let isrc: string | null = null;
    if (req.body.isrc) {
      isrc = normalizeIsrc(String(req.body.isrc));
      if (!isrc) {
        discardUpload(file);
        return res.status(400).json({ error: 'isrc is malformed (expected CC-XXX-YY-NNNNN)', code: 'INVALID_ISRC' });
      }
    }

    const fileId = path.basename(file.filename, path.extname(file.filename));
    const title = String(req.body.title || file.originalname).slice(0, 200);
    const r = rights.value;

    const ipHash = hashIp(req.ip);
    const ctx = await getPersonContext(prisma, userId);
    const track = await prisma.$transaction(async (tx) => {
      // Serialize concurrent uploads for the same person and network so parallel
      // requests cannot slip past the limits together (bot burst protection).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'person:' + (ctx?.personKey ?? userId)}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ip:' + ipHash}))`;
      const decision = await checkUploadQuota(tx as any, userId, ipHash, r.aiStatus);
      if (decision && !decision.allowed) throw new QuotaError(decision);

      const created = await tx.track.create({
        data: {
          userId,
          title,
          isrc,
          iswc: req.body.iswc ? String(req.body.iswc).slice(0, 32) : null,
          fileId,
          contentSha256: scan.sha256,
          status: 'pending',
          proStatus: r.proStatus,
          aiStatus: r.aiStatus,
          syncLicensing: r.syncLicensing,
          aiToolName: r.aiToolName,
          aiToolLicense: r.aiToolLicense,
          aiDisclosure: r.aiDisclosure ? (r.aiDisclosure as any) : undefined,
          nonProWarrantyAt: r.nonProWarrantyAt,
          aiRightsWarrantyAt: r.aiRightsWarrantyAt,
          warrantyVersion: r.warrantyVersion,
          warrantyIpHash: ipHash,
        },
      });
      if (isrc) {
        await tx.isrcRegistry.create({ data: { isrc, trackId: created.id, userId } });
      }
      return created;
    });

    // Permanent forensic log line
    console.log('[media-service] upload accepted', {
      trackId: track.id, userId, aiStatus: r.aiStatus, proStatus: r.proStatus,
      syncLicensing: r.syncLicensing, warrantyVersion: r.warrantyVersion,
    });

    return res.status(201).json({
      id: fileId,
      trackId: track.id,
      status: 'pending',
      message: 'Upload accepted and queued for review',
      data: {
        title: track.title,
        isrc: track.isrc,
        aiStatus: track.aiStatus,
        industryLabel: industryAiLabel(track.aiStatus),
        proStatus: track.proStatus,
        syncLicensing: track.syncLicensing,
        originalName: file.originalname,
        mimetype: file.mimetype,
        size: file.size,
      },
    });
  } catch (err: any) {
    discardUpload(file);
    if (err instanceof QuotaError) {
      console.log('[media-service] upload denied by quota', { userId: req.user?.userId, limit: err.decision.limit });
      return sendQuotaDenied(res, err.decision);
    }
    if (err?.code === 'P2002') {
      return res.status(409).json({ error: 'That ISRC is already registered to another track', code: 'ISRC_TAKEN' });
    }
    console.error('[media-service] upload error', err);
    return res.status(500).json({ error: 'Upload failed' });
  }
});

// ── Sync library (production houses) ──────────────────────────────────────────
// Only active production-house accounts can browse. Fully-AI tracks never appear.

async function hasActiveProductionHouse(userId: string): Promise<boolean> {
  const acct = await prisma.productionHouseAccount.findUnique({ where: { userId } });
  if (!acct || acct.status !== 'active') return false;
  return !acct.currentPeriodEnd || acct.currentPeriodEnd.getTime() > Date.now();
}

app.get('/library/sync', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await hasActiveProductionHouse(req.user!.userId))) {
      return res.status(403).json({ error: 'Active production house subscription required', code: 'NO_PRODUCTION_HOUSE' });
    }

    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? '20'), 10) || 20));
    const aiStatus = req.query.aiStatus ? String(req.query.aiStatus) : null;
    const q = req.query.q ? String(req.query.q).slice(0, 100) : null;

    if (aiStatus && (aiStatus === 'ai_generated' || !(AI_STATUSES as readonly string[]).includes(aiStatus))) {
      return res.status(400).json({ error: 'aiStatus must be one of: human, hybrid, ai_assisted' });
    }

    // ?scope=broadcast → only tracks cleared for that tier (human-created only)
    const scope = req.query.scope ? String(req.query.scope) : null;
    if (scope && !(scope in SYNC_LICENSE_SCOPES)) {
      return res.status(400).json({ error: `scope must be one of: ${Object.keys(SYNC_LICENSE_SCOPES).join(', ')}` });
    }
    const scopeStatuses = scope
      ? AI_STATUSES.filter((st) => allowedSyncScopes(st).includes(scope as keyof typeof SYNC_LICENSE_SCOPES))
      : null;
    if (aiStatus && scopeStatuses && !(scopeStatuses as readonly string[]).includes(aiStatus)) {
      return res.json({ tracks: [], page, limit, total: 0 });
    }

    const where = {
      status: 'active',
      syncLicensing: true,
      aiStatus: aiStatus
        ? aiStatus
        : scopeStatuses
          ? { in: [...scopeStatuses] }
          : { not: 'ai_generated' },
      ...(q ? { title: { contains: q, mode: 'insensitive' as const } } : {}),
    };

    const [tracks, total] = await Promise.all([
      prisma.track.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        select: { id: true, title: true, isrc: true, aiStatus: true, proStatus: true, userId: true, createdAt: true },
      }),
      prisma.track.count({ where }),
    ]);

    const creators = await prisma.user.findMany({
      where: { id: { in: [...new Set(tracks.map((t) => t.userId))] } },
      select: { id: true, username: true, displayName: true },
    });
    const byId = new Map(creators.map((c) => [c.id, c.displayName || c.username]));

    return res.json({
      tracks: tracks.map((t) => ({
        id: t.id, title: t.title, isrc: t.isrc, aiStatus: t.aiStatus, proStatus: t.proStatus,
        industryLabel: industryAiLabel(t.aiStatus),
        // creator-declared; becomes "verified" only once admin review confirms it
        humanCreated: t.aiStatus === 'human',
        allowedScopes: allowedSyncScopes(t.aiStatus),
        creator: byId.get(t.userId) ?? null, createdAt: t.createdAt,
      })),
      page, limit, total,
    });
  } catch (err) {
    console.error('[media-service] sync library error', err);
    return res.status(500).json({ error: 'Failed to load sync library' });
  }
});

// ── Merch / CDs (link-out) ────────────────────────────────────────────────────
// Artists list items they sell elsewhere (Stripe Payment Link, Bandcamp, Shopify…).
// MHC never handles inventory, shipping or tax. Links must be https.

function parseMerchBody(body: any): { ok: true; data: any } | { ok: false; error: string } {
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
  if (!title) return { ok: false, error: 'title is required' };
  if (!(MERCH_KINDS as readonly string[]).includes(body.kind)) {
    return { ok: false, error: `kind must be one of: ${MERCH_KINDS.join(', ')}` };
  }
  let externalUrl: URL;
  try {
    externalUrl = new URL(String(body.externalUrl));
  } catch {
    return { ok: false, error: 'externalUrl must be a valid URL' };
  }
  if (externalUrl.protocol !== 'https:') return { ok: false, error: 'externalUrl must use https' };

  let priceCents: number | null = null;
  if (body.priceCents !== undefined && body.priceCents !== null) {
    if (!Number.isInteger(body.priceCents) || body.priceCents < 0) {
      return { ok: false, error: 'priceCents must be a non-negative integer' };
    }
    priceCents = body.priceCents;
  }

  let imageUrl: string | null = null;
  if (body.imageUrl) {
    try {
      const u = new URL(String(body.imageUrl));
      if (u.protocol !== 'https:') return { ok: false, error: 'imageUrl must use https' };
      imageUrl = u.toString();
    } catch {
      return { ok: false, error: 'imageUrl must be a valid URL' };
    }
  }

  return {
    ok: true,
    data: {
      title,
      kind: body.kind,
      description: typeof body.description === 'string' ? body.description.trim().slice(0, 1000) : null,
      priceCents,
      imageUrl,
      externalUrl: externalUrl.toString(),
    },
  };
}

app.get('/merch/artist/:userId', async (req: Request, res: Response) => {
  try {
    const items = await prisma.merchItem.findMany({
      where: { userId: req.params.userId, active: true },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ items });
  } catch (err) {
    console.error('[media-service] merch list error', err);
    return res.status(500).json({ error: 'Failed to load merch' });
  }
});

app.post('/merch', authenticateToken, requireOnboarded, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = parseMerchBody(req.body ?? {});
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const item = await prisma.merchItem.create({ data: { ...parsed.data, userId: req.user!.userId } });
    return res.status(201).json({ item });
  } catch (err) {
    console.error('[media-service] merch create error', err);
    return res.status(500).json({ error: 'Failed to create merch item' });
  }
});

app.put('/merch/:id', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.merchItem.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.userId) {
      return res.status(404).json({ error: 'Merch item not found' });
    }
    const parsed = parseMerchBody({ ...existing, ...(req.body ?? {}) });
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const active = typeof req.body?.active === 'boolean' ? req.body.active : existing.active;
    const item = await prisma.merchItem.update({ where: { id: existing.id }, data: { ...parsed.data, active } });
    return res.json({ item });
  } catch (err) {
    console.error('[media-service] merch update error', err);
    return res.status(500).json({ error: 'Failed to update merch item' });
  }
});

app.delete('/merch/:id', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const existing = await prisma.merchItem.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.userId) {
      return res.status(404).json({ error: 'Merch item not found' });
    }
    await prisma.merchItem.delete({ where: { id: existing.id } });
    return res.status(204).send();
  } catch (err) {
    console.error('[media-service] merch delete error', err);
    return res.status(500).json({ error: 'Failed to delete merch item' });
  }
});

// A file id is the UUID minted at upload. Anything else (dots, slashes, prefixes) is
// rejected, which also closes path traversal and prefix enumeration.
const FILE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolve an id to a stored filename only if the caller may see it.
 * Tracks that are not active (pending review, rejected, removed) are visible
 * only to their uploader and admins, so unreviewed or illegal uploads are never
 * publicly served.
 */
async function resolveServableFile(
  id: string,
  user: { userId: string; role: string } | undefined
): Promise<string | null> {
  if (!FILE_ID_RE.test(id)) return null;
  const file = fs.readdirSync(UPLOAD_DIR).find(f => path.basename(f, path.extname(f)) === id);
  if (!file) return null;
  const track = await prisma.track.findFirst({ where: { fileId: id }, select: { status: true, userId: true } });
  if (track && track.status !== 'active') {
    const allowed = !!user && (user.role === 'ADMIN' || user.userId === track.userId);
    if (!allowed) return null;
  }
  return file;
}

// ── Download (owner, or buyer with a paid purchase) ───────────────────────────
const downloadLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many downloads. Please slow down.' } });
app.get('/download/:trackId', downloadLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const trackId = req.params.trackId;
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(trackId)) return res.status(400).json({ error: 'Invalid track id' });
    const track = await prisma.track.findUnique({ where: { id: trackId }, select: { id: true, userId: true, title: true, status: true, fileId: true } });
    const me = req.user!;
    const isOwner = !!track && track.userId === me.userId;
    if (!track || !track.fileId || (track.status !== 'active' && !isOwner && me.role !== 'ADMIN')) {
      return res.status(404).json({ error: 'Track not found' });
    }
    if (me.role !== 'ADMIN' && !(await ownsTrack(me.userId, track))) {
      return res.status(403).json({ error: 'Buy this track to download it.', code: 'NOT_PURCHASED' });
    }
    if (!FILE_ID_RE.test(track.fileId)) return res.status(404).json({ error: 'File not found' });
    const file = fs.readdirSync(UPLOAD_DIR).find(f => path.basename(f, path.extname(f)) === track.fileId);
    if (!file) return res.status(404).json({ error: 'File not found' });
    const safe = track.title.replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 80) || 'track';
    return res.download(path.join(UPLOAD_DIR, file), safe + path.extname(file));
  } catch (error) {
    console.error('[media] download error', error);
    return res.status(500).json({ error: 'Download failed' });
  }
});

// ── Get file info ─────────────────────────────────────────────────────────────
app.get('/info/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const file = await resolveServableFile(id, req.user);
  if (!file) {
    return res.status(404).json({ error: 'Media not found' });
  }
  const stat = fs.statSync(path.join(UPLOAD_DIR, file));
  return res.json({ id, filename: file, size: stat.size, createdAt: stat.birthtime });
});

// ── Stream / serve file ───────────────────────────────────────────────────────
app.get('/stream/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const file = await resolveServableFile(id, req.user);
  if (!file) {
    return res.status(404).json({ error: 'Media not found' });
  }
  const filePath = path.join(UPLOAD_DIR, file);
  const stat = fs.statSync(filePath);
  const range = req.headers.range;

  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : stat.size - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end >= stat.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'application/octet-stream',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': stat.size,
      'Content-Type': 'application/octet-stream',
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

// Multer / upload errors (file too large, wrong type) → 400 instead of a stack trace
app.use((err: any, _req: Request, res: Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError || /Only audio, video/.test(err?.message ?? '')) {
    return res.status(400).json({ error: err.message });
  }
  console.error('[media-service] unhandled error', err);
  return res.status(500).json({ error: 'Internal server error' });
});

installCrashAlerts('media-service');

app.listen(PORT, () => {
  console.log(`[media-service] running on port ${PORT}`);
});

export default app;
