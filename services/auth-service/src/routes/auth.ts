import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { prisma } from '@mhc/database';
import { alert, registerSchema, loginSchema, successResponse, errorResponse, ERROR_CODES, HTTP_STATUS, isReservedHandle, canUseReservedHandle, personKeyFromEmail, isDisposableEmail, MAX_ACCOUNTS_PER_PERSON } from '@mhc/common';
import { hashPassword, comparePassword } from '../utils/password';
import { generateTokens, verifyRefreshToken, verifyAccessToken } from '../utils/jwt';

const router = Router();

// Rate limiters for auth endpoints
const strictAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 attempts
  message: 'Too many attempts, please try again later',
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(HTTP_STATUS.TOO_MANY_REQUESTS).json(
      errorResponse({
        code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
        message: 'Too many attempts from this IP, please try again after 15 minutes',
      })
    );
  },
});

// Per-account lockout: slows credential stuffing that rotates IPs (botnets, AI agents).
// In-memory per instance; add a shared store (Redis/Postgres) if you scale out.
const FAIL_LIMIT = 5;
const LOCK_MS = 15 * 60 * 1000;
const failedLogins = new Map<string, { count: number; first: number }>();

function isLocked(key: string): boolean {
  const f = failedLogins.get(key);
  if (!f) return false;
  if (Date.now() - f.first > LOCK_MS) { failedLogins.delete(key); return false; }
  return f.count >= FAIL_LIMIT;
}
function recordFailure(key: string) {
  const f = failedLogins.get(key);
  if (!f || Date.now() - f.first > LOCK_MS) failedLogins.set(key, { count: 1, first: Date.now() });
  else {
    f.count++;
    if (f.count === FAIL_LIMIT) void alert('login_lockout', 'An account was locked after repeated failed logins (possible password guessing)', { windowMinutes: LOCK_MS / 60000 });
  }
  if (failedLogins.size > 50000) failedLogins.clear(); // bound memory under attack
}

// A real bcrypt hash of a random string: compared when the account doesn't exist so
// response time doesn't reveal which emails are registered.
// Signup spike: far more new accounts in one hour than normal usually means bots.
const SIGNUP_SPIKE = 40;
const recentSignups: number[] = [];
export function noteSignup(now: number = Date.now()): void {
  recentSignups.push(now);
  while (recentSignups.length && now - recentSignups[0] > 60 * 60 * 1000) recentSignups.shift();
  if (recentSignups.length === SIGNUP_SPIKE) void alert('signup_spike', 'Unusually many new accounts in the last hour (possible bot signups)', { count: recentSignups.length });
}

const DUMMY_HASH_PROMISE: Promise<string> = hashPassword(require('crypto').randomBytes(16).toString('hex'));

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100, // More lenient for general endpoints
  standardHeaders: true,
  legacyHeaders: false,
});

// Register new user
router.post('/register', strictAuthLimiter, async (req, res) => {
  try {
    const validatedData = registerSchema.parse(req.body);
    validatedData.email = validatedData.email.trim().toLowerCase();

    // Reserved / look-alike handles (ISM, NO FM, Bezalel, staff names) can only be
    // registered by the founder emails listed in RESERVED_HANDLE_ALLOWED_EMAILS.
    if (
      (isReservedHandle(validatedData.username) ||
        (validatedData.displayName && isReservedHandle(validatedData.displayName))) &&
      !canUseReservedHandle(validatedData.email)
    ) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'That name is reserved. Please choose another.',
        })
      );
    }

    // Entry anti-abuse: no throwaway-mail domains, and limited accounts per person
    // (a.b+1@x.com, ab@x.com and a.b@x.com are the same person).
    if (isDisposableEmail(validatedData.email)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Please use a permanent email address.',
        })
      );
    }
    const personKey = personKeyFromEmail(validatedData.email);
    const accountsForPerson = await prisma.user.count({ where: { personKey } });
    if (accountsForPerson >= MAX_ACCOUNTS_PER_PERSON) {
      console.warn('[register] too many accounts for one person', { accountsForPerson });
      return res.status(HTTP_STATUS.CONFLICT).json(
        errorResponse({
          code: ERROR_CODES.USER_ALREADY_EXISTS,
          message: 'Too many accounts are already registered for this email address.',
        })
      );
    }

    // Check if user already exists
    // Look the EMAIL up first: it is the person's identity. A repeat sign-up must find their own account even if
    // some other account happens to hold the username they typed this time.
    const byEmail = await prisma.user.findFirst({ where: { email: validatedData.email } });
    const existingUser = byEmail || (await prisma.user.findFirst({ where: { username: validatedData.username } }));
    
    if (existingUser) {
      // Sign-up that is repeated (a slow phone, a page that errored after the account was saved) must never lock a
      // person out of their own account: same email AND the right password for it just signs them in.
      if (existingUser.email === validatedData.email && existingUser.passwordHash &&
          (await comparePassword(validatedData.password, existingUser.passwordHash))) {
        const tokens = generateTokens({ userId: existingUser.id, email: existingUser.email, role: existingUser.role });
        const { passwordHash: _ph, ...safeUser } = existingUser as any;
        return res.status(HTTP_STATUS.OK).json(
          successResponse({
            user: { id: safeUser.id, email: safeUser.email, username: safeUser.username, displayName: safeUser.displayName, avatar: safeUser.avatar, role: safeUser.role, realm: safeUser.realm, isFounder: safeUser.isFounder, createdAt: safeUser.createdAt },
            ...tokens,
          })
        );
      }
      console.warn('[register] conflict', { sameEmail: existingUser.email === validatedData.email, sameUsername: existingUser.username === validatedData.username });
      // Only the username matched: say so. Usernames are public, so this reveals nothing about who has an email on file.
      if (existingUser.email !== validatedData.email) {
        return res.status(HTTP_STATUS.CONFLICT).json(
          errorResponse({
            code: ERROR_CODES.USER_ALREADY_EXISTS,
            message: 'That username is already taken. Please choose a different one.',
          })
        );
      }
      return res.status(HTTP_STATUS.CONFLICT).json(
        errorResponse({
          code: ERROR_CODES.USER_ALREADY_EXISTS,
          message: 'That email or username is already registered. If it is yours, sign in instead, or use Forgot password. If not, choose a different username.',
        })
      );
    }
    
    // Validate realm if provided
    const realm = req.body.realm;
    if (realm && !['inferno', 'paradiso'].includes(realm)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid realm. Must be inferno or paradiso.',
        })
      );
    }

    // Make sure sign-in tokens can be issued BEFORE saving anything, so a missing JWT secret
    // can never leave a saved account behind with an error screen.
    try {
      generateTokens({ userId: 'preflight', email: validatedData.email, role: 'USER' as any });
    } catch (tokenErr: any) {
      console.error('[register] cannot issue tokens, check JWT_SECRET and JWT_REFRESH_SECRET on this service:', tokenErr?.message);
      return res.status(503).json(errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Sign-up is temporarily unavailable. Nothing was saved. Please try again later.' }));
    }

    // Hash password
    const passwordHash = await hashPassword(validatedData.password);

    // Check if this email has an approved founder application — apply discount
    const founderApp = await prisma.founderApplication.findUnique({
      where: { email: validatedData.email.toLowerCase() },
      select: { status: true, realm: true },
    });
    const isFounder = founderApp?.status === 'approved';

    // Create user — realm from signup form, fallback to founder application realm
    const user = await prisma.user.create({
      data: {
        email: validatedData.email,
        personKey,
        username: validatedData.username,
        displayName: validatedData.displayName || validatedData.username,
        passwordHash,
        realm: realm || (isFounder ? founderApp!.realm : null),
        isFounder,
        subscription: {
          create: {
            tier: 'FREE',
            status: 'ACTIVE',
          },
        },
      },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        avatar: true,
        role: true,
        realm: true,
        isFounder: true,
        createdAt: true,
      },
    });
    
    // Generate tokens
    const tokens = generateTokens({
      userId: user.id,
      email: user.email,
      role: user.role,
    });
    
    noteSignup();
    res.status(HTTP_STATUS.CREATED).json(
      successResponse({
        user,
        ...tokens,
      })
    );
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Validation failed',
          details: error.errors,
        })
      );
    }
    
    console.error('Registration error:', error);
    // Safe diagnostic: error type and database code only (never the message, which can contain data).
    const diag = [error?.name, error?.code].filter(Boolean).join(' ');
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Failed to register user' + (diag ? ' [' + diag + ']' : ''),
      })
    );
  }
});

// Login
router.post('/login', strictAuthLimiter, async (req, res) => {
  try {
    const validatedData = loginSchema.parse(req.body);
    const emailKey = validatedData.email.trim().toLowerCase();

    if (isLocked(emailKey)) {
      return res.status(HTTP_STATUS.TOO_MANY_REQUESTS).json(
        errorResponse({
          code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
          message: 'Too many failed attempts for this account. Try again in 15 minutes.',
        })
      );
    }
    
    // Find user (case-insensitive so Foo@x.com and foo@x.com are the same account)
    const user = await prisma.user.findFirst({
      where: { email: { equals: emailKey, mode: 'insensitive' } },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        avatar: true,
        role: true,
        passwordHash: true,
      },
    });
    
    if (!user || !user.passwordHash) {
      await comparePassword(validatedData.password, await DUMMY_HASH_PROMISE).catch(() => false);
      recordFailure(emailKey);
      return res.status(HTTP_STATUS.UNAUTHORIZED).json(
        errorResponse({
          code: ERROR_CODES.INVALID_CREDENTIALS,
          message: 'Invalid email or password',
        })
      );
    }
    
    // Verify password
    const isValidPassword = await comparePassword(validatedData.password, user.passwordHash);
    
    if (!isValidPassword) {
      recordFailure(emailKey);
      return res.status(HTTP_STATUS.UNAUTHORIZED).json(
        errorResponse({
          code: ERROR_CODES.INVALID_CREDENTIALS,
          message: 'Invalid email or password',
        })
      );
    }
    
    failedLogins.delete(emailKey);

    // Update last login
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    
    // Generate tokens
    const tokens = generateTokens({
      userId: user.id,
      email: user.email,
      role: user.role,
    });
    
    // Remove passwordHash from response
    const { passwordHash, ...userWithoutPassword } = user;
    
    res.json(
      successResponse({
        user: userWithoutPassword,
        ...tokens,
      })
    );
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Validation failed',
          details: error.errors,
        })
      );
    }
    
    console.error('Login error:', error);
    const diag = [error?.name, error?.code].filter(Boolean).join(' ');
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Failed to login' + (diag ? ' [' + diag + ']' : ''),
      })
    );
  }
});

// Refresh token
router.post('/refresh', generalLimiter, async (req, res) => {
  try {
    const { refreshToken } = req.body;
    
    if (!refreshToken) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({
          code: ERROR_CODES.INVALID_INPUT,
          message: 'Refresh token is required',
        })
      );
    }
    
    // Verify refresh token
    const payload = verifyRefreshToken(refreshToken);
    
    // Generate new tokens
    const tokens = generateTokens({
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
    });
    
    res.json(successResponse(tokens));
  } catch (error) {
    console.error('Token refresh error:', error);
    res.status(HTTP_STATUS.UNAUTHORIZED).json(
      errorResponse({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Invalid or expired refresh token',
      })
    );
  }
});

// Get current user
router.get('/me', generalLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(HTTP_STATUS.UNAUTHORIZED).json(
        errorResponse({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'No token provided',
        })
      );
    }
    
    const token = authHeader.substring(7);
    const payload = verifyAccessToken(token);
    
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        avatar: true,
        bio: true,
        role: true,
        realm: true,
        isFounder: true,
        createdAt: true,
        subscription: {
          select: {
            tier: true,
            status: true,
          },
        },
      },
    });
    
    if (!user) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({
          code: ERROR_CODES.USER_NOT_FOUND,
          message: 'User not found',
        })
      );
    }
    
    res.json(successResponse(user));
  } catch (error) {
    console.error('Get user error:', error);
    res.status(HTTP_STATUS.UNAUTHORIZED).json(
      errorResponse({
        code: ERROR_CODES.INVALID_TOKEN,
        message: 'Invalid or expired token',
      })
    );
  }
});

// Update realm — artists can switch between Inferno and Paradiso anytime
router.patch('/realm', generalLimiter, async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(HTTP_STATUS.UNAUTHORIZED).json(
        errorResponse({ code: ERROR_CODES.UNAUTHORIZED, message: 'No token provided' })
      );
    }

    const payload = verifyAccessToken(authHeader.substring(7));
    const { realm } = req.body;

    if (!realm || !['inferno', 'paradiso'].includes(realm)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.VALIDATION_ERROR, message: 'realm must be inferno or paradiso' })
      );
    }

    const user = await prisma.user.update({
      where: { id: payload.userId },
      data: { realm },
      select: { id: true, realm: true, displayName: true },
    });

    res.json(successResponse({ user, message: `Realm updated to ${realm}` }));
  } catch (error) {
    console.error('Realm update error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to update realm' })
    );
  }
});

export default router;
