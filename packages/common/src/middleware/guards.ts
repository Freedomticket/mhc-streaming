import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AuthRequest } from './auth';
import { errorResponse, ERROR_CODES, HTTP_STATUS } from '../index';

export interface TokenUser {
  userId: string;
  email: string;
  role: string;
}

export function isAdminUser(req: AuthRequest): boolean {
  return req.user?.role === 'ADMIN';
}

/** Verify a bearer token string (e.g. a websocket handshake). Returns null if invalid. */
export function verifyAccessTokenString(token: string | undefined): TokenUser | null {
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return null;
  try {
    const p = jwt.verify(token, secret) as any;
    if (!p?.userId) return null;
    return { userId: p.userId, email: p.email, role: p.role };
  } catch {
    return null;
  }
}

/** After authenticateToken: caller must be the user named in req.params[param], or an admin. */
export function requireSelfOrAdmin(param: string) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (req.user && (req.user.userId === req.params[param] || req.user.role === 'ADMIN')) return next();
    return res.status(HTTP_STATUS.FORBIDDEN).json(
      errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'You can only access your own data' })
    );
  };
}

/** Role claim guard that also exists as requireRole('ADMIN'); kept explicit for readability. */
export function requireAdminRole(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role === 'ADMIN') return next();
  return res.status(HTTP_STATUS.FORBIDDEN).json(
    errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'Admin access required' })
  );
}

/**
 * Salt for IP hashing. In production it MUST be configured: a public default
 * would let anyone reverse the hashes by brute-forcing the IPv4 space.
 */
export function getIpSalt(): string {
  const salt = process.env.AUDIT_IP_SALT;
  if (salt) return salt;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUDIT_IP_SALT must be set in production');
  }
  return 'dev-only-salt';
}
