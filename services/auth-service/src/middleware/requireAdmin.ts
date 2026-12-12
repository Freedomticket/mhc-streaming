import { Request, Response, NextFunction } from 'express';
import { prisma } from '@mhc/database';

/** Use after requireAuth. Checks the role in the database, never the token. */
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.userId) {
      return res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHORIZED' });
    }
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { role: true } });
    if (!user || user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Admin access required.', code: 'FORBIDDEN' });
    }
    next();
  } catch (err) {
    console.error('[auth-service] requireAdmin error', err);
    return res.status(500).json({ error: 'Authorization check failed.', code: 'SERVER_ERROR' });
  }
}
