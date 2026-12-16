import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import {
  AuthRequest,
  authenticateToken,
  requireAdminRole,
  successResponse,
  errorResponse,
  ERROR_CODES,
  HTTP_STATUS,
  isValidId,
  alert,
} from '@mhc/common';

/**
 * Illegal-content safety.
 *
 * What this does: every upload is hashed (SHA-256) and compared with the blocklist of known-illegal files.
 * A match is quarantined (never deleted, so it can be reported and preserved), the account is frozen
 * (not banned), and a person decides what happens next. Nothing here ever shows file contents to anyone.
 *
 * What this does NOT do: an exact hash only catches a byte-for-byte copy of a file that is already known.
 * Catching altered copies or new material needs a vetted perceptual-hash or classification service,
 * which is a separate application and decision (see SAFETY.md).
 */

const SHA256 = /^[0-9a-f]{64}$/;
export const normalizeSha256 = (v: unknown): string | null => (typeof v === 'string' && SHA256.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : null);

export function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(filePath);
    s.on('error', reject);
    s.on('data', (c) => h.update(c));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

export function quarantineDir(uploadDir: string): string {
  return process.env.QUARANTINE_DIR || path.join(path.dirname(path.resolve(uploadDir)), 'quarantine');
}

/** Move a file out of the served folder into a private one. Preserved on purpose: it may need to be reported. */
export function quarantineFile(filePath: string, uploadDir: string, incidentId: string): boolean {
  try {
    const dir = quarantineDir(uploadDir);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const dest = path.join(dir, incidentId + path.extname(filePath).toLowerCase());
    try { fs.renameSync(filePath, dest); } catch { fs.copyFileSync(filePath, dest); fs.unlinkSync(filePath); }
    fs.chmodSync(dest, 0o600);
    return true;
  } catch (e) {
    console.error('[safety] quarantine failed', e);
    return false;
  }
}

async function audit(actorId: string | null, action: string, subjectId: string, meta: Record<string, unknown>) {
  try {
    await prisma.auditEvent.create({ data: { actorId, action, subjectType: 'safety', subjectId, meta: meta as any } });
  } catch (e) { console.error('[safety] audit failed', e); }
}

async function freezeAndRecord(args: { kind: string; userId: string; trackId?: string | null; sha256: string; originalName?: string | null; mimeType?: string | null; sizeBytes?: number | null; moveFrom?: string; uploadDir: string }) {
  const inc = await prisma.safetyIncident.create({
    data: { kind: args.kind, userId: args.userId, trackId: args.trackId ?? null, sha256: args.sha256, originalName: args.originalName ?? null, mimeType: args.mimeType ?? null, sizeBytes: args.sizeBytes ?? null },
  });
  let moved = false;
  if (args.moveFrom) moved = quarantineFile(args.moveFrom, args.uploadDir, inc.id);
  if (moved) await prisma.safetyIncident.update({ where: { id: inc.id }, data: { quarantined: true } });
  await prisma.user.update({ where: { id: args.userId }, data: { safetyHold: true } });
  await audit(null, 'safety.' + args.kind, inc.id, { userId: args.userId, trackId: args.trackId ?? null, quarantined: moved });
  void alert('illegal_content_match', 'An upload matched the known-illegal blocklist. The file is quarantined and the account is frozen. Review it in the safety queue. Do not open the file.', { incidentId: inc.id, userId: args.userId });
  return inc;
}

export type ScanResult = { blocked: false; sha256: string } | { blocked: true; incidentId: string };

/** Hash a just-uploaded file and compare it with the blocklist. Called before anything else touches the upload. */
export async function scanUploadedFile(file: { path: string; originalname?: string; mimetype?: string; size?: number }, userId: string, uploadDir: string): Promise<ScanResult> {
  const sha256 = await sha256File(file.path);
  const hit = await prisma.blockedContent.findFirst({ where: { type: 'hash', value: sha256 } });
  if (!hit) return { blocked: false, sha256 };
  const inc = await freezeAndRecord({ kind: 'hash_match', userId, sha256, originalName: file.originalname, mimeType: file.mimetype, sizeBytes: file.size, moveFrom: file.path, uploadDir });
  return { blocked: true, incidentId: inc.id };
}

function findStoredFile(uploadDir: string, fileId: string): string | null {
  try {
    const name = fs.readdirSync(uploadDir).find((f) => f.startsWith(fileId + '.') || f === fileId);
    return name ? path.join(uploadDir, name) : null;
  } catch { return null; }
}

/** After a hash is added: take down every existing track that carries it. */
async function takedownExisting(sha256: string, uploadDir: string, actorId: string): Promise<number> {
  const tracks = await prisma.track.findMany({ where: { contentSha256: sha256 }, select: { id: true, userId: true, fileId: true, status: true } });
  for (const t of tracks) {
    await prisma.track.update({ where: { id: t.id }, data: { status: 'removed' } });
    const stored = t.fileId ? findStoredFile(uploadDir, t.fileId) : null;
    await freezeAndRecord({ kind: 'hash_added_takedown', userId: t.userId, trackId: t.id, sha256, moveFrom: stored ?? undefined, uploadDir });
  }
  if (tracks.length) await audit(actorId, 'safety.takedown_sweep', sha256, { tracks: tracks.length });
  return tracks.length;
}

const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false });
const appealLimiter = rateLimit({ windowMs: 24 * 60 * 60 * 1000, max: 3, standardHeaders: true, legacyHeaders: false, message: { error: 'You have already sent your message. A person will review it.' } });
const bad = (res: Response, message: string, status: number = HTTP_STATUS.BAD_REQUEST) => res.status(status).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message }));
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function createSafetyRouter(uploadDir: string): Router {
  const router = Router();

  // A frozen creator can say their piece. A person reads it. They are never told which file or rule.
  router.get('/safety/status', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const u = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { safetyHold: true } });
    res.json(successResponse({ underReview: !!u?.safetyHold }));
  });

  router.post('/safety/appeal', appealLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const userId = req.user!.userId;
    const message = text(req.body?.message, 2000);
    if (message.length < 10) return bad(res, 'Please write at least a sentence for the reviewer.');
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { safetyHold: true } });
    if (!u?.safetyHold) return bad(res, 'Your account is not under review.', HTTP_STATUS.CONFLICT);
    const inc = await prisma.safetyIncident.findFirst({ where: { userId, status: 'open' } });
    if (!inc) return bad(res, 'Your account is not under review.', HTTP_STATUS.CONFLICT);
    await prisma.safetyIncident.update({ where: { id: inc.id }, data: { appealText: message, appealAt: new Date() } });
    await audit(userId, 'safety.appeal', inc.id, {});
    res.json(successResponse({ message: 'Thank you. A person will review your account and reply by email.' }));
  });

  // ── Admin ────────────────────────────────────────────────────────────────
  router.get('/admin/safety/incidents', readLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const status = req.query.status === 'reported' || req.query.status === 'cleared' ? String(req.query.status) : 'open';
    const rows = await prisma.safetyIncident.findMany({ where: { status }, orderBy: { createdAt: 'desc' }, take: 200 });
    // Metadata only. There is deliberately no route that returns file contents.
    res.json(successResponse({ incidents: rows.map((r: any) => ({ id: r.id, kind: r.kind, status: r.status, userId: r.userId, trackId: r.trackId, sha256: r.sha256, originalName: r.originalName, mimeType: r.mimeType, sizeBytes: r.sizeBytes, quarantined: r.quarantined, reportRef: r.reportRef, appealText: r.appealText, appealAt: r.appealAt, createdAt: r.createdAt })) }));
  });

  router.get('/admin/safety/blocklist', readLimiter, authenticateToken, requireAdminRole, async (_req: AuthRequest, res: Response) => {
    const rows = await prisma.blockedContent.findMany({ where: { type: 'hash' }, take: 1000 });
    res.json(successResponse({ count: rows.length, hashes: rows.map((r: any) => ({ sha256: r.value, reason: r.reason, createdAt: r.createdAt })) }));
  });

  router.post('/admin/safety/blocklist', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const sha = normalizeSha256(req.body?.sha256);
    if (!sha) return bad(res, 'sha256 must be 64 hexadecimal characters.');
    const reason = text(req.body?.reason, 300);
    if (!reason) return bad(res, 'Write down why this hash is being blocked.');
    const have = await prisma.blockedContent.findFirst({ where: { type: 'hash', value: sha } });
    if (!have) await prisma.blockedContent.create({ data: { type: 'hash', value: sha, reason } });
    await audit(req.user!.userId, 'safety.blocklist_add', sha, { reason });
    const takenDown = await takedownExisting(sha, uploadDir, req.user!.userId);
    res.status(have ? 200 : 201).json(successResponse({ sha256: sha, alreadyListed: !!have, tracksTakenDown: takenDown }));
  });

  // Hash tracks uploaded before this system existed, in small batches, so old uploads can be matched too.
  router.post('/admin/safety/backfill', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const rows = await prisma.track.findMany({ where: { contentSha256: null, fileId: { not: null } }, select: { id: true, fileId: true }, take: 25 });
    let hashed = 0, missing = 0, matched = 0;
    for (const t of rows) {
      const stored = t.fileId ? findStoredFile(uploadDir, t.fileId) : null;
      if (!stored) { missing++; await prisma.track.update({ where: { id: t.id }, data: { contentSha256: 'missing' } }); continue; }
      const sha = await sha256File(stored);
      await prisma.track.update({ where: { id: t.id }, data: { contentSha256: sha } });
      hashed++;
      if (await prisma.blockedContent.findFirst({ where: { type: 'hash', value: sha } })) matched += await takedownExisting(sha, uploadDir, req.user!.userId);
    }
    const remaining = await prisma.track.count({ where: { contentSha256: null, fileId: { not: null } } });
    res.json(successResponse({ hashed, missingFiles: missing, taken_down: matched, remaining }));
  });

  // A person records the outcome. Reporting to the authorities happens outside this app; the reference is kept here.
  router.post('/admin/safety/incidents/:id/resolve', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    if (!isValidId(id)) return bad(res, 'Invalid incident.');
    const action = req.body?.action;
    const note = text(req.body?.note, 1000);
    const reportRef = text(req.body?.reportRef, 200);
    if (action !== 'reported' && action !== 'cleared') return bad(res, 'action must be "reported" or "cleared".');
    if (!note) return bad(res, 'Write a note explaining the decision.');
    if (action === 'reported' && !reportRef) return bad(res, 'Enter the reference of the report you filed.');
    const r = await prisma.safetyIncident.updateMany({ where: { id, status: 'open' }, data: { status: action, note, reportRef: reportRef || null, resolvedBy: req.user!.userId, resolvedAt: new Date() } });
    if (r.count === 0) return bad(res, 'That incident is not open.', HTTP_STATUS.NOT_FOUND);
    await audit(req.user!.userId, 'safety.resolve', id, { action });
    res.json(successResponse({ id, status: action }));
  });

  // Lifting a freeze is its own deliberate step with its own note. Reported incidents cannot be lifted here.
  router.post('/admin/safety/users/:id/release', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    if (!isValidId(id)) return bad(res, 'Invalid user.');
    const note = text(req.body?.note, 1000);
    if (!note) return bad(res, 'Write a note explaining why the freeze is being lifted.');
    if (await prisma.safetyIncident.findFirst({ where: { userId: id, status: 'open' } })) return bad(res, 'Resolve the open incidents first.', HTTP_STATUS.CONFLICT);
    if (await prisma.safetyIncident.findFirst({ where: { userId: id, status: 'reported' } })) return bad(res, 'This account has a reported incident. Take legal advice before lifting the freeze.', HTTP_STATUS.CONFLICT);
    await prisma.user.update({ where: { id }, data: { safetyHold: false } });
    await audit(req.user!.userId, 'safety.release', id, { note });
    res.json(successResponse({ id, underReview: false }));
  });

  return router;
}
