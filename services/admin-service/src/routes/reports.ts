import { Router, Request, Response } from 'express';
import { prisma } from '@mhc/database';
import { HTTP_STATUS, successResponse, errorResponse, ERROR_CODES } from '@mhc/common';

const router = Router();

/**
 * GET /api/admin/reports
 * Returns ContentReport queue with pagination and status filter
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const {
      page = '1',
      limit = '50',
      status = 'pending',
    } = req.query;

    const pageNum = parseInt(page as string, 10);
    const limitNum = parseInt(limit as string, 10);
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (status && status !== 'all') {
      where.status = status as string;
    }

    const [reports, total] = await Promise.all([
      prisma.contentReport.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          contentId: true,
          reporterId: true,
          reason: true,
          status: true,
          createdAt: true,
          reviewedAt: true,
        },
      }),
      prisma.contentReport.count({ where }),
    ]);

    return res.status(HTTP_STATUS.OK).json(
      successResponse({
        data: {
          reports,
          pagination: {
            page: pageNum,
            limit: limitNum,
            total,
            totalPages: Math.ceil(total / limitNum),
          },
        },
      })
    );
  } catch (error: any) {
    console.error('Fetch reports error:', error);
    return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to fetch reports' })
    );
  }
});

/**
 * POST /api/admin/reports/:id/resolve
 * Resolve a content report with an admin action
 */
router.post('/:id/resolve', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { action, notes } = req.body;

    if (typeof notes !== 'string' || !notes.trim()) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.VALIDATION_ERROR, message: 'Write a note explaining the decision.' })
      );
    }

    if (!action || !['dismiss', 'takedown'].includes(action)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid action. Must be: dismiss or takedown. Track reports are handled in the safety review with a written rule, a note and an appeal.',
        })
      );
    }

    const report = await prisma.contentReport.findUnique({ where: { id } });
    if (!report) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Report not found' })
      );
    }

    const updated = await prisma.contentReport.update({
      where: { id },
      data: { status: 'reviewed', reviewedAt: new Date() },
    });

    // If takedown: mark the video as FAILED moderation
    if (action === 'takedown') {
      await prisma.video.updateMany({
        where: { id: report.contentId },
        data: { status: 'FAILED' },
      });
    }

    console.log(
      `Admin ${req.user?.userId} resolved report ${id} (content: ${report.contentId}) with action: ${action}. Notes: ${notes ?? ''}`
    );

    return res.status(HTTP_STATUS.OK).json(
      successResponse({
        data: {
          message: 'Report resolved successfully',
          report: updated,
          action,
        },
      })
    );
  } catch (error: any) {
    console.error('Resolve report error:', error);
    return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to resolve report' })
    );
  }
});

export default router;
