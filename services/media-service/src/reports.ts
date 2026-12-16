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
 * Reports about tracks. These follow the written fair-process rules (see SAFETY.md):
 *  - A report is information for a person. It never hides, removes or penalizes anything on its own.
 *  - The number of reports is never evidence: one report and a thousand get the same single case and the same review.
 *  - Only a named person can remove a track, and only by citing a written rule and writing a note.
 *  - Organized false reporting is itself against the house rule, so the reviewer can mark a case as abusive.
 *  - The creator always has an appeal, read by a person.
 */

export const REPORT_REASONS = ['hate', 'harassment', 'illegal', 'other'] as const;
export const REMOVAL_RULES = ['hate_content', 'harassment'] as const;
const ABUSIVE_PAUSE_AT = 3;
const PILE_ON_AT = 5;
const MAX_REPORTS_PER_DAY = 10;

const bad = (res: Response, message: string, status: number = HTTP_STATUS.BAD_REQUEST) => res.status(status).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message }));
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again later.' } });
const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
const appealLimiter = rateLimit({ windowMs: 24 * 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false });

async function audit(actorId: string | null, action: string, subjectId: string, meta: Record<string, unknown>) {
  try { await prisma.auditEvent.create({ data: { actorId, action, subjectType: 'report', subjectId, meta: meta as any } }); }
  catch (e) { console.error('[reports] audit failed', e); }
}

export function createReportsRouter(): Router {
  const router = Router();

  // File a report. Same response whatever happens next, and nothing changes on the site because of it.
  router.post('/reports', writeLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      const reporterId = req.user!.userId;
      const { trackId } = req.body ?? {};
      const reason = req.body?.reason;
      if (!isValidId(trackId)) return bad(res, 'Invalid track.');
      if (!REPORT_REASONS.includes(reason)) return bad(res, 'Choose a reason from the list.');
      const detail = text(req.body?.detail, 1000);
      if (reason === 'other' && detail.length < 10) return bad(res, 'Please tell the reviewer what is wrong.');

      const track = await prisma.track.findUnique({ where: { id: trackId }, select: { id: true, userId: true, status: true } });
      if (!track || track.status === 'removed') return bad(res, 'Track not found.', HTTP_STATUS.NOT_FOUND);
      if (track.userId === reporterId) return bad(res, 'You cannot report your own track.', HTTP_STATUS.FORBIDDEN);

      const since = Date.now() - 24 * 60 * 60 * 1000;
      const mine = await prisma.reportEntry.findMany({ where: { reporterId }, take: 100 });
      if (mine.filter((e: any) => new Date(e.createdAt).getTime() >= since).length >= MAX_REPORTS_PER_DAY) {
        return res.status(HTTP_STATUS.TOO_MANY_REQUESTS ?? 429).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'You have sent many reports today. Please try again tomorrow.' }));
      }

      // Consequence for abusing the report button: after 3 reports a reviewer marked abusive in the last 90 days, new reports are paused until the oldest of them is 90 days old. Real concerns still reach the owner through the contact address.
      const abusiveSince = Date.now() - 90 * 24 * 60 * 60 * 1000;
      let abusiveRecent = 0;
      for (const e of mine) {
        if (new Date(e.createdAt).getTime() < abusiveSince) continue;
        const ec = await prisma.reportCase.findUnique({ where: { id: e.caseId } });
        if (ec && ec.status === 'dismissed_abusive') abusiveRecent++;
      }
      if (abusiveRecent >= ABUSIVE_PAUSE_AT) {
        return res.status(HTTP_STATUS.FORBIDDEN).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'Reporting is paused on your account because several of your reports were reviewed and found to be misuse. If you have a real concern, contact the site owner directly.' }));
      }

      let c = await prisma.reportCase.findFirst({ where: { openKey: trackId } });
      if (!c) {
        try {
          c = await prisma.reportCase.create({ data: { trackId, creatorId: track.userId, openKey: trackId, urgent: reason === 'illegal' } });
        } catch (e: any) {
          if (e?.code !== 'P2002') throw e;
          c = await prisma.reportCase.findFirst({ where: { openKey: trackId } });
        }
      }
      if (!c) throw new Error('case missing');
      try {
        await prisma.reportEntry.create({ data: { caseId: c.id, reporterId, reason, detail: detail || null } });
      } catch (e: any) {
        if (e?.code !== 'P2002') throw e; // one entry per person per case: a repeat is ignored, same answer
      }
      // A burst of reports is sent to the owner right away so the warning is seen, not just shown on a page. It changes nothing about the track or the creator.
      const entries = await prisma.reportEntry.findMany({ where: { caseId: c.id }, take: 200 });
      const burstCount = entries.filter((e: any) => new Date(e.createdAt).getTime() >= Date.now() - 60 * 60 * 1000).length;
      if (burstCount >= PILE_ON_AT) void alert('pile_on_suspected', 'Many reports arrived on one track within an hour. This can be an organized pile-on. Nothing was hidden and the creator is not penalized. Review it with care.', { caseId: c.id, count: burstCount });
      if (reason === 'illegal' && !c.urgent) {
        await prisma.reportCase.update({ where: { id: c.id }, data: { urgent: true } });
      }
      if (reason === 'illegal') void alert('urgent_report', 'A listener reported a track as illegal. Nothing was hidden. A person should review it soon.', { caseId: c.id });
      res.json(successResponse({ message: 'Thank you. A person will review this. Nothing is removed automatically, and the number of reports does not change the outcome.' }));
    } catch (error) {
      console.error('Report error:', error);
      res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Could not send your report. Try again.' }));
    }
  });

  // ── Admin ────────────────────────────────────────────────────────────────
  router.get('/admin/reports/cases', readLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const view = req.query.view === 'appeals' ? 'appeals' : req.query.view === 'decided' ? 'decided' : 'open';
    let cases: any[];
    if (view === 'open') cases = await prisma.reportCase.findMany({ where: { status: 'open' }, take: 200 });
    else if (view === 'appeals') cases = (await prisma.reportCase.findMany({ where: { status: 'removed' }, take: 200 })).filter((c: any) => c.appealText && !c.appealDecision);
    else cases = (await prisma.reportCase.findMany({ where: { status: { not: 'open' } }, take: 100 }));
    // Order: urgent first, then oldest first. Never by how many people reported.
    cases.sort((a, b) => Number(b.urgent) - Number(a.urgent) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const out = [];
    for (const c of cases) {
      const entries = await prisma.reportEntry.findMany({ where: { caseId: c.id }, take: 200 });
      const times = entries.map((e: any) => new Date(e.createdAt).getTime()).sort((x: number, y: number) => x - y);
      let burst = false;
      for (let i = 0; i + 4 < times.length; i++) if (times[i + 4] - times[i] <= 60 * 60 * 1000) burst = true;
      const track = await prisma.track.findUnique({ where: { id: c.trackId }, select: { title: true, status: true } });
      const reasons = [];
      for (const e of entries) {
        const abusive = await prisma.reportEntry.findMany({ where: { reporterId: e.reporterId }, take: 200 });
        let abusiveCount = 0;
        for (const a of abusive) { const ac = await prisma.reportCase.findUnique({ where: { id: a.caseId } }); if (ac && ac.status === 'dismissed_abusive') abusiveCount++; }
        reasons.push({ reason: e.reason, detail: e.detail, reporterPastAbusive: abusiveCount });
      }
      out.push({
        id: c.id, trackId: c.trackId, trackTitle: track?.title ?? null, trackStatus: track?.status ?? null, creatorId: c.creatorId, status: c.status, urgent: c.urgent,
        // Shown only so a reviewer can spot a possible pile-on. It is a warning sign, never a reason to remove anything.
        possiblePileOn: burst, reasons, createdAt: c.createdAt, ruleCode: c.ruleCode, decisionNote: c.decisionNote, appealText: c.appealText, appealAt: c.appealAt, appealDecision: c.appealDecision,
      });
    }
    res.json(successResponse({ cases: out }));
  });

  router.post('/admin/reports/cases/:id/decide', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    if (!isValidId(id)) return bad(res, 'Invalid case.');
    const decision = req.body?.decision;
    const note = text(req.body?.note, 1000);
    if (!['dismiss', 'dismiss_abusive', 'remove'].includes(decision)) return bad(res, 'decision must be dismiss, dismiss_abusive or remove.');
    if (!note) return bad(res, 'Write a note explaining the decision.');
    const rule = req.body?.rule;
    if (decision === 'remove' && !REMOVAL_RULES.includes(rule)) return bad(res, 'Removal must cite a written rule: hate_content or harassment.');
    const c = await prisma.reportCase.findUnique({ where: { id } });
    if (!c || c.status !== 'open') return bad(res, 'That case is not open.', HTTP_STATUS.NOT_FOUND);
    const status = decision === 'remove' ? 'removed' : decision === 'dismiss' ? 'dismissed' : 'dismissed_abusive';
    // Take the case atomically so two admins cannot decide it twice.
    const took = await prisma.reportCase.updateMany({ where: { id, status: 'open' }, data: { status, openKey: null, ruleCode: decision === 'remove' ? rule : null, decisionNote: note, decidedBy: req.user!.userId, decidedAt: new Date() } });
    if (took.count === 0) return bad(res, 'That case was just decided by someone else.', HTTP_STATUS.CONFLICT);
    if (decision === 'remove') {
      const t = await prisma.track.findUnique({ where: { id: c.trackId }, select: { status: true } });
      await prisma.reportCase.update({ where: { id }, data: { trackStatusBefore: t?.status ?? null } });
      await prisma.track.update({ where: { id: c.trackId }, data: { status: 'removed' } });
    }
    await audit(req.user!.userId, 'report.' + decision, id, { trackId: c.trackId, rule: decision === 'remove' ? rule : null });
    res.json(successResponse({ id, status }));
  });

  router.post('/admin/reports/cases/:id/appeal-decision', writeLimiter, authenticateToken, requireAdminRole, async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    if (!isValidId(id)) return bad(res, 'Invalid case.');
    const decision = req.body?.decision;
    const note = text(req.body?.note, 1000);
    if (decision !== 'restore' && decision !== 'uphold') return bad(res, 'decision must be restore or uphold.');
    if (!note) return bad(res, 'Write a note explaining the decision.');
    const c = await prisma.reportCase.findUnique({ where: { id } });
    if (!c || c.status !== 'removed' || !c.appealText || c.appealDecision) return bad(res, 'There is no open appeal on that case.', HTTP_STATUS.NOT_FOUND);
    const took = await prisma.reportCase.updateMany({ where: { id, appealDecision: null }, data: { appealDecision: decision, appealNote: note, appealDecidedBy: req.user!.userId, ...(decision === 'restore' ? { status: 'restored' } : {}) } });
    if (took.count === 0) return bad(res, 'That appeal was just decided by someone else.', HTTP_STATUS.CONFLICT);
    if (decision === 'restore') await prisma.track.update({ where: { id: c.trackId }, data: { status: c.trackStatusBefore || 'pending' } });
    await audit(req.user!.userId, 'report.appeal_' + decision, id, { trackId: c.trackId });
    res.json(successResponse({ id, appealDecision: decision }));
  });

  // ── Creator: see what was removed and under which written rule, and reply ─────
  router.get('/reports/mine', readLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const rows = await prisma.reportCase.findMany({ where: { creatorId: req.user!.userId, status: 'removed' }, take: 100 });
    const out = [];
    for (const c of rows) {
      const t = await prisma.track.findUnique({ where: { id: c.trackId }, select: { title: true } });
      out.push({ id: c.id, trackTitle: t?.title ?? null, rule: c.ruleCode, decidedAt: c.decidedAt, appealed: !!c.appealText, appealDecision: c.appealDecision, appealNote: c.appealNote });
    }
    res.json(successResponse({ removed: out }));
  });

  router.post('/reports/mine/:id/appeal', appealLimiter, authenticateToken, async (req: AuthRequest, res: Response) => {
    const id = req.params.id;
    if (!isValidId(id)) return bad(res, 'Invalid case.');
    const message = text(req.body?.message, 2000);
    if (message.length < 10) return bad(res, 'Please write at least a sentence for the reviewer.');
    const c = await prisma.reportCase.findUnique({ where: { id } });
    if (!c || c.creatorId !== req.user!.userId || c.status !== 'removed') return bad(res, 'Case not found.', HTTP_STATUS.NOT_FOUND);
    if (c.appealText) return bad(res, 'You have already appealed. A person will review it.', HTTP_STATUS.CONFLICT);
    await prisma.reportCase.update({ where: { id }, data: { appealText: message, appealAt: new Date() } });
    await audit(req.user!.userId, 'report.appeal', id, {});
    res.json(successResponse({ message: 'Thank you. A person will review your appeal.' }));
  });

  return router;
}
