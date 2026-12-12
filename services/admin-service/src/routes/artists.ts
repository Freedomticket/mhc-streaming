import { Router, Request, Response } from 'express';
import { prisma } from '@mhc/database';
import { HTTP_STATUS, successResponse, errorResponse, ERROR_CODES } from '@mhc/common';

const router = Router();

/**
 * PUT /api/admin/artists/:id/owner  { userId: string | null }
 * Sets the only account allowed to act for this artist profile (ISM, NO FM, Bezalel...).
 * null clears the owner (then only admins can act for it).
 */
router.put('/:id/owner', async (req: Request, res: Response) => {
  try {
    const userId = req.body?.userId;
    if (userId !== null && (typeof userId !== 'string' || !userId)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'userId must be a user id or null' })
      );
    }
    const artist = await prisma.artist.findUnique({ where: { id: req.params.id } });
    if (!artist) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Artist not found' })
      );
    }
    if (userId) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) {
        return res.status(HTTP_STATUS.NOT_FOUND).json(
          errorResponse({ code: ERROR_CODES.USER_NOT_FOUND, message: 'User not found' })
        );
      }
    }
    const updated = await prisma.artist.update({ where: { id: artist.id }, data: { ownerUserId: userId } });
    console.log(`[admin] artist ${artist.id} owner -> ${userId ?? 'none'}`);
    res.json(successResponse({ id: updated.id, name: updated.name, ownerUserId: updated.ownerUserId }));
  } catch (error) {
    console.error('Set artist owner error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to set owner' })
    );
  }
});

export default router;
