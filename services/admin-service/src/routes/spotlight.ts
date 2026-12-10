import { Router, Request, Response } from 'express';
import { prisma } from '@mhc/database';
import { HTTP_STATUS, successResponse, errorResponse, ERROR_CODES } from '@mhc/common';
import { getArtistGrowth, qualifiesForAuto } from '../lib/spotlight';

const router = Router();
const MODES = ['off', 'manual', 'auto'] as const;

/**
 * GET /api/admin/spotlight
 * Every artist with visibility, mode, 30-day growth and whether auto currently qualifies.
 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const artists = await prisma.artist.findMany({ orderBy: { name: 'asc' } });
    const rows = await Promise.all(
      artists.map(async (a) => {
        const growth = await getArtistGrowth(a.id);
        const autoQualifies = qualifiesForAuto(growth, a);
        const onFrontPage =
          a.isPublic && (a.spotlightMode === 'manual' || (a.spotlightMode === 'auto' && autoQualifies));
        return {
          id: a.id, name: a.name, slug: a.slug,
          isPublic: a.isPublic, spotlightMode: a.spotlightMode,
          autoMinPlays: a.autoMinPlays, autoMinGrowth: a.autoMinGrowth,
          growth, autoQualifies, onFrontPage,
        };
      })
    );
    res.json(successResponse(rows));
  } catch (error) {
    console.error('List spotlight error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to load spotlight settings' })
    );
  }
});

/**
 * PUT /api/admin/spotlight/:artistId
 * Body: { isPublic?, spotlightMode?, autoMinPlays?, autoMinGrowth? }
 * The switch: set isPublic + spotlightMode 'manual' to put an artist on the front page now,
 * 'auto' to let growth decide, or turn either off to pull them back to private.
 */
router.put('/:artistId', async (req: Request, res: Response) => {
  try {
    const { isPublic, spotlightMode, autoMinPlays, autoMinGrowth } = req.body ?? {};
    const data: Record<string, unknown> = {};

    if (isPublic !== undefined) {
      if (typeof isPublic !== 'boolean') {
        return res.status(HTTP_STATUS.BAD_REQUEST).json(
          errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'isPublic must be a boolean' })
        );
      }
      data.isPublic = isPublic;
    }
    if (spotlightMode !== undefined) {
      if (!(MODES as readonly string[]).includes(spotlightMode)) {
        return res.status(HTTP_STATUS.BAD_REQUEST).json(
          errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: `spotlightMode must be one of: ${MODES.join(', ')}` })
        );
      }
      data.spotlightMode = spotlightMode;
    }
    if (autoMinPlays !== undefined) {
      if (!Number.isInteger(autoMinPlays) || autoMinPlays < 0) {
        return res.status(HTTP_STATUS.BAD_REQUEST).json(
          errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'autoMinPlays must be a non-negative integer' })
        );
      }
      data.autoMinPlays = autoMinPlays;
    }
    if (autoMinGrowth !== undefined) {
      if (typeof autoMinGrowth !== 'number' || !Number.isFinite(autoMinGrowth)) {
        return res.status(HTTP_STATUS.BAD_REQUEST).json(
          errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'autoMinGrowth must be a number' })
        );
      }
      data.autoMinGrowth = autoMinGrowth;
    }
    if (Object.keys(data).length === 0) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'No valid fields supplied' })
      );
    }

    const existing = await prisma.artist.findUnique({ where: { id: req.params.artistId } });
    if (!existing) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Artist not found' })
      );
    }

    const artist = await prisma.artist.update({ where: { id: existing.id }, data });
    console.log(`[admin] spotlight updated artist=${artist.id} ${JSON.stringify(data)}`);
    res.json(successResponse(artist));
  } catch (error) {
    console.error('Update spotlight error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to update spotlight' })
    );
  }
});

export default router;
