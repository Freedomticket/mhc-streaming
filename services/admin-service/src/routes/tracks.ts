import { Router, Request, Response } from 'express';
import { prisma } from '@mhc/database';
import { HTTP_STATUS, successResponse, errorResponse, ERROR_CODES, PRO_STATUSES } from '@mhc/common';

const router = Router();
const STATUSES = ['pending', 'active', 'rejected', 'removed', 'rights_paused'] as const;

/**
 * GET /api/admin/tracks?status=pending&page=1&limit=20
 * Review queue for uploaded tracks, including the rights each uploader warranted.
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const status = String(req.query.status ?? 'pending');
    if (!(STATUSES as readonly string[]).includes(status)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: `status must be one of: ${STATUSES.join(', ')}` })
      );
    }
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '20'), 10) || 20));

    const [tracks, total] = await Promise.all([
      prisma.track.findMany({ where: { status }, orderBy: { createdAt: 'asc' }, skip: (page - 1) * limit, take: limit }),
      prisma.track.count({ where: { status } }),
    ]);
    res.json(successResponse({ tracks, total, page, limit }));
  } catch (error) {
    console.error('List tracks error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to load tracks' })
    );
  }
});

/**
 * PUT /api/admin/tracks/:id
 * Body: { status?, proStatus? }
 * status: approve (active) / reject / remove a track.
 * proStatus: the "upgrade switch" — flip to pro_registered once PRO licenses are in place.
 */
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const { status, proStatus } = req.body ?? {};
    const data: Record<string, string> = {};

    if (status !== undefined) {
      if (!(STATUSES as readonly string[]).includes(status)) {
        return res.status(HTTP_STATUS.BAD_REQUEST).json(
          errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: `status must be one of: ${STATUSES.join(', ')}` })
        );
      }
      data.status = status;
    }
    if (proStatus !== undefined) {
      if (!(PRO_STATUSES as readonly string[]).includes(proStatus)) {
        return res.status(HTTP_STATUS.BAD_REQUEST).json(
          errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: `proStatus must be one of: ${PRO_STATUSES.join(', ')}` })
        );
      }
      data.proStatus = proStatus;
    }
    if (Object.keys(data).length === 0) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'Nothing to update' })
      );
    }

    const existing = await prisma.track.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Track not found' })
      );
    }

    const track = await prisma.track.update({ where: { id: existing.id }, data });
    console.log(`[admin] track ${track.id} updated ${JSON.stringify(data)}`);
    res.json(successResponse(track));
  } catch (error) {
    console.error('Update track error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to update track' })
    );
  }
});

export default router;
