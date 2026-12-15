/**
 * Account routes: password reset, password change, profile edit.
 *
 * POST  /api/auth/forgot-password  { email }                  always answers the same (no account probing)
 * POST  /api/auth/reset-password   { token, password }        single-use link from the email
 * POST  /api/auth/change-password  (auth) { currentPassword, newPassword }
 * PATCH /api/auth/profile          (auth) { displayName?, bio?, avatar? }
 *
 * Reset tokens are stateless: signed with JWT_SECRET plus the account's CURRENT password hash,
 * so the moment the password changes every older reset link stops working (single use, no table).
 */
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { prisma } from '@mhc/database';
import { registerSchema } from '@mhc/common';
import { hashPassword, comparePassword } from '../utils/password';
import { requireAuth } from '../middleware/requireAuth';
import { mailConfigured, sendMail } from '../utils/mailer';

const router = Router();
const passwordRule = registerSchema.shape.password;

const forgotLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false });
const resetLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
const changeLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false });

export function resetKey(passwordHash: string): string {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET is not configured');
  return `${s}:pw-reset:${passwordHash}`;
}

const INVALID = { error: 'This reset link is invalid or has expired.', code: 'INVALID_TOKEN' };

router.post('/forgot-password', forgotLimit, async (req: Request, res: Response) => {
  // Same answer whether or not the account exists.
  const done = () => res.json({ success: true });
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
    if (!email || !mailConfigured()) {
      if (email && !mailConfigured()) console.error('[forgot-password] SMTP is not configured; no email sent');
      return done();
    }
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, passwordHash: true } });
    if (user?.passwordHash) {
      const token = jwt.sign({ purpose: 'pw-reset', uid: user.id }, resetKey(user.passwordHash), { expiresIn: '1h' });
      const base = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
      const link = `${base}/reset-password?token=${encodeURIComponent(token)}`;
      await sendMail(
        user.email,
        'Reset your password - MHC Streaming',
        `<p>Use this link to choose a new password:</p><p><a href="${link}">Reset my password</a></p><p>It works once and expires in 1 hour. If you did not ask for this, ignore this message; your password has not changed.</p>`
      );
    }
    done();
  } catch (error) {
    console.error('[forgot-password] error', error);
    done();
  }
});

router.post('/reset-password', resetLimit, async (req: Request, res: Response) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const parsed = passwordRule.safeParse(req.body?.password);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password.', code: 'INVALID_INPUT' });
    }
    const unverified: any = jwt.decode(token);
    if (!unverified?.uid || unverified.purpose !== 'pw-reset') return res.status(400).json(INVALID);
    const user = await prisma.user.findUnique({ where: { id: String(unverified.uid) }, select: { id: true, passwordHash: true } });
    if (!user?.passwordHash) return res.status(400).json(INVALID);
    try {
      const p: any = jwt.verify(token, resetKey(user.passwordHash));
      if (p.purpose !== 'pw-reset' || p.uid !== user.id) return res.status(400).json(INVALID);
    } catch {
      return res.status(400).json(INVALID);
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(parsed.data) } });
    res.json({ success: true });
  } catch (error) {
    console.error('[reset-password] error', error);
    res.status(500).json({ error: 'Could not reset the password.', code: 'SERVER_ERROR' });
  }
});

router.post('/change-password', requireAuth, changeLimit, async (req: Request, res: Response) => {
  try {
    const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const parsed = passwordRule.safeParse(req.body?.newPassword);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password.', code: 'INVALID_INPUT' });
    }
    const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { id: true, passwordHash: true } });
    if (!user?.passwordHash || !(await comparePassword(current, user.passwordHash))) {
      return res.status(400).json({ error: 'Current password is incorrect.', code: 'INVALID_CREDENTIALS' });
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(parsed.data) } });
    res.json({ success: true });
  } catch (error) {
    console.error('[change-password] error', error);
    res.status(500).json({ error: 'Could not change the password.', code: 'SERVER_ERROR' });
  }
});

router.patch('/profile', requireAuth, changeLimit, async (req: Request, res: Response) => {
  try {
    const data: { displayName?: string | null; bio?: string | null; avatar?: string | null } = {};
    const b = req.body || {};
    if (b.displayName !== undefined) {
      if (typeof b.displayName !== 'string' || b.displayName.length > 50) return res.status(400).json({ error: 'Display name must be 50 characters or fewer.', code: 'INVALID_INPUT' });
      data.displayName = b.displayName.trim() || null;
    }
    if (b.bio !== undefined) {
      if (typeof b.bio !== 'string' || b.bio.length > 500) return res.status(400).json({ error: 'Bio must be 500 characters or fewer.', code: 'INVALID_INPUT' });
      data.bio = b.bio.trim() || null;
    }
    if (b.avatar !== undefined) {
      if (b.avatar !== null && b.avatar !== '' && (typeof b.avatar !== 'string' || b.avatar.length > 500 || !/^https:\/\//i.test(b.avatar))) {
        return res.status(400).json({ error: 'Avatar must be an https link.', code: 'INVALID_INPUT' });
      }
      data.avatar = b.avatar || null;
    }
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to update.', code: 'INVALID_INPUT' });
    const user = await prisma.user.update({
      where: { id: req.userId! },
      data,
      select: { id: true, email: true, username: true, displayName: true, bio: true, avatar: true, role: true },
    });
    res.json({ success: true, data: user });
  } catch (error) {
    console.error('[profile] error', error);
    res.status(500).json({ error: 'Could not update the profile.', code: 'SERVER_ERROR' });
  }
});

export default router;
