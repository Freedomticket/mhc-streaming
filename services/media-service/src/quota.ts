import { prisma } from '@mhc/database';
import { evaluateUploadQuota, personKeyFromEmail, QuotaDecision } from '@mhc/common';

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * DAY_MS;

// Works with the shared client or a transaction client.
type Db = Pick<typeof prisma, 'user' | 'track'>;

export interface PersonContext {
  personKey: string;
  isAdmin: boolean;
}

export async function getPersonContext(db: Db, userId: string): Promise<PersonContext | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { email: true, role: true, personKey: true, personGroup: true },
  });
  if (!user) return null;
  return {
    personKey: user.personGroup || user.personKey || personKeyFromEmail(user.email),
    isAdmin: user.role === 'ADMIN',
  };
}

/** Evaluate the quota for a person. Counts every account that shares their person key. */
export async function checkUploadQuota(
  db: Db,
  userId: string,
  ipHash: string,
  aiStatus?: string
): Promise<QuotaDecision | null> {
  const ctx = await getPersonContext(db, userId);
  if (!ctx) return null;
  if (ctx.isAdmin) return { allowed: true, usage: evaluateUploadQuota({ now: new Date(), tracks: [], ipDayCount: 0 }).usage };

  const now = new Date();
  const accounts = await db.user.findMany({
    where: {
      OR: [
        { personGroup: ctx.personKey },
        { personGroup: null, personKey: ctx.personKey },
        { id: userId },
      ],
    },
    select: { id: true, monthlyUploadOverride: true, dailyUploadOverride: true },
  });
  const ids = Array.from(new Set(accounts.map(a => a.id).concat(userId)));
  const monthly = accounts.map(a => a.monthlyUploadOverride).filter((n): n is number => typeof n === 'number' && n > 0);
  const daily = accounts.map(a => a.dailyUploadOverride).filter((n): n is number => typeof n === 'number' && n > 0);

  const [tracks, ipDayCount] = await Promise.all([
    db.track.findMany({
      where: { userId: { in: ids }, createdAt: { gt: new Date(now.getTime() - MONTH_MS) }, status: { not: 'rejected' } },
      select: { createdAt: true, aiStatus: true },
    }),
    db.track.count({
      where: { warrantyIpHash: ipHash, createdAt: { gt: new Date(now.getTime() - DAY_MS) }, status: { not: 'rejected' } },
    }),
  ]);

  return evaluateUploadQuota({
    aiStatus,
    now,
    tracks,
    ipDayCount,
    monthlyOverride: monthly.length ? Math.max(...monthly) : null,
    dailyOverride: daily.length ? Math.max(...daily) : null,
  });
}
