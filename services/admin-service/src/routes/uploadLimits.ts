import { Router, Request, Response } from 'express';
import { prisma } from '@mhc/database';
import { HTTP_STATUS, successResponse, errorResponse, ERROR_CODES, quotaClassOf, personKeyFromEmail } from '@mhc/common';

const router = Router();
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

function intOrNull(v: unknown): number | null | undefined {
  if (v === undefined) return undefined; // leave unchanged
  if (v === null) return null; // clear
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000) return v;
  throw new Error('overrides must be whole numbers between 1 and 1000, or null to clear');
}

/** GET /api/admin/upload-limits/:userId - settings, linked accounts and 30-day usage by method. */
router.get('/:userId', async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.userId },
      select: { id: true, email: true, username: true, personKey: true, personGroup: true, monthlyUploadOverride: true, dailyUploadOverride: true },
    });
    if (!user) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(errorResponse({ code: ERROR_CODES.USER_NOT_FOUND, message: 'User not found' }));
    }
    const key = user.personGroup || user.personKey || personKeyFromEmail(user.email);
    const accounts = await prisma.user.findMany({
      where: { OR: [{ personGroup: key }, { personGroup: null, personKey: key }, { id: user.id }] },
      select: { id: true, username: true, email: true },
    });
    const tracks = await prisma.track.findMany({
      where: { userId: { in: accounts.map(a => a.id) }, createdAt: { gt: new Date(Date.now() - MONTH_MS) }, status: { not: 'rejected' } },
      select: { aiStatus: true },
    });
    const usage = { human: 0, hybrid: 0, ai: 0 };
    for (const t of tracks) usage[quotaClassOf(t.aiStatus)]++;
    res.json(successResponse({ user, personKey: key, accounts, usage30d: usage }));
  } catch (error) {
    console.error('Get upload limits error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to load upload limits' }));
  }
});

/**
 * PUT /api/admin/upload-limits/:userId
 * { monthlyUploadOverride?: number|null, dailyUploadOverride?: number|null, personGroup?: string|null }
 * personGroup merges accounts into one person (same value = shared limits). null clears.
 */
router.put('/:userId', async (req: Request, res: Response) => {
  try {
    let monthly: number | null | undefined;
    let daily: number | null | undefined;
    try {
      monthly = intOrNull(req.body?.monthlyUploadOverride);
      daily = intOrNull(req.body?.dailyUploadOverride);
    } catch (e: any) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: e.message }));
    }
    const group = req.body?.personGroup;
    if (group !== undefined && group !== null && (typeof group !== 'string' || !group.trim() || group.length > 254)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'personGroup must be a non-empty string or null' }));
    }
    const exists = await prisma.user.findUnique({ where: { id: req.params.userId }, select: { id: true } });
    if (!exists) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(errorResponse({ code: ERROR_CODES.USER_NOT_FOUND, message: 'User not found' }));
    }
    const data: Record<string, unknown> = {};
    if (monthly !== undefined) data.monthlyUploadOverride = monthly;
    if (daily !== undefined) data.dailyUploadOverride = daily;
    if (group !== undefined) data.personGroup = group === null ? null : group.trim().toLowerCase();
    const updated = await prisma.user.update({
      where: { id: req.params.userId },
      data,
      select: { id: true, personGroup: true, monthlyUploadOverride: true, dailyUploadOverride: true },
    });
    console.log('[admin] upload limits changed', { userId: updated.id, ...data });
    res.json(successResponse(updated));
  } catch (error) {
    console.error('Set upload limits error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to update upload limits' }));
  }
});

export default router;
