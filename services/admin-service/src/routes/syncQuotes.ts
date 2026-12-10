import { Router, Request, Response } from 'express';
import { prisma } from '@mhc/database';
import { HTTP_STATUS, successResponse, errorResponse, ERROR_CODES } from '@mhc/common';

const router = Router();
const STATUSES = ['new', 'contacted', 'closed'] as const;

/** GET /api/admin/sync-quotes?status=new — enterprise / national TV quote requests */
router.get('/', async (req: Request, res: Response) => {
  try {
    const status = req.query.status ? String(req.query.status) : undefined;
    if (status && !(STATUSES as readonly string[]).includes(status)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: `status must be one of: ${STATUSES.join(', ')}` })
      );
    }
    const quotes = await prisma.syncQuote.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json(successResponse(quotes));
  } catch (error) {
    console.error('List sync quotes error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to load quotes' })
    );
  }
});

/** PUT /api/admin/sync-quotes/:id  { status } */
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const status = req.body?.status;
    if (!(STATUSES as readonly string[]).includes(status)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: `status must be one of: ${STATUSES.join(', ')}` })
      );
    }
    const existing = await prisma.syncQuote.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Quote not found' })
      );
    }
    res.json(successResponse(await prisma.syncQuote.update({ where: { id: existing.id }, data: { status } })));
  } catch (error) {
    console.error('Update sync quote error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to update quote' })
    );
  }
});

export default router;
