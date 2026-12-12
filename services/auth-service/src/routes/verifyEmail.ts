/**
 * Email verification (stateless signed token, no extra tables).
 *
 * POST /api/auth/verify-email/send     (auth) email a 24h verification link
 * POST /api/auth/verify-email/confirm  { token } marks the account's email verified
 *
 * Tokens are signed with a key derived from JWT_SECRET that differs from the access-token
 * key, so a verification token can never be used as a login token.
 */
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { prisma } from '@mhc/database';
import { requireAuth } from '../middleware/requireAuth';
import { mailConfigured, sendMail } from '../utils/mailer';

const router = Router();

function verifyKey(): string {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET is not configured');
  return `${s}:email-verify`;
}

const sendLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification emails. Try again later.', code: 'RATE_LIMIT_VERIFY' },
});

const confirmLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });

router.post('/send', requireAuth, sendLimit, async (req: Request, res: Response) => {
  try {
    if (!mailConfigured()) {
      return res.status(503).json({ error: 'Email is not configured on this server.', code: 'MAIL_NOT_CONFIGURED' });
    }
    const user = await prisma.user.findUnique({
      where: { id: req.userId! },
      select: { id: true, email: true, emailVerified: true },
    });
    if (!user) return res.status(404).json({ error: 'User not found.', code: 'NOT_FOUND' });
    if (user.emailVerified) return res.json({ success: true, alreadyVerified: true });

    const token = jwt.sign({ purpose: 'verify-email', uid: user.id, email: user.email }, verifyKey(), { expiresIn: '24h' });
    const base = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    const link = `${base}/verify-email?token=${encodeURIComponent(token)}`;
    await sendMail(
      user.email,
      'Confirm your email - MHC Streaming',
      `<p>Confirm your email to finish setting up your MHC Streaming account:</p><p><a href="${link}">Confirm my email</a></p><p>This link expires in 24 hours. If you did not create an account, ignore this message.</p>`
    );
    res.json({ success: true });
  } catch (error) {
    console.error('[verify-email] send error', error);
    res.status(500).json({ error: 'Could not send the verification email.', code: 'SERVER_ERROR' });
  }
});

router.post('/confirm', confirmLimit, async (req: Request, res: Response) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    let payload: any;
    try {
      payload = jwt.verify(token, verifyKey());
    } catch {
      return res.status(400).json({ error: 'This link is invalid or has expired.', code: 'INVALID_TOKEN' });
    }
    if (payload?.purpose !== 'verify-email' || !payload.uid) {
      return res.status(400).json({ error: 'This link is invalid or has expired.', code: 'INVALID_TOKEN' });
    }
    const user = await prisma.user.findUnique({ where: { id: payload.uid }, select: { id: true, email: true } });
    // The token is only good for the exact address it was sent to.
    if (!user || user.email !== payload.email) {
      return res.status(400).json({ error: 'This link is invalid or has expired.', code: 'INVALID_TOKEN' });
    }
    await prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } });
    res.json({ success: true });
  } catch (error) {
    console.error('[verify-email] confirm error', error);
    res.status(500).json({ error: 'Could not verify the email.', code: 'SERVER_ERROR' });
  }
});

export default router;
