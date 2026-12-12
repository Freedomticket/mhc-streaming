/**
 * Upload quotas: keep human-pace catalogues and make mass-production by bots or AI
 * farms uneconomic. Pure functions only (no database) so the rules are testable.
 *
 * Rules (rolling windows):
 *  - Monthly (30 days) per creation-method class: human 30, hybrid/AI-assisted 20,
 *    100% AI 12 (tighter than hybrid on purpose: it is the easiest to mass-produce).
 *  - Monthly total across all classes: 40, so classes can't be stacked.
 *  - Daily (24h) burst cap: 5 tracks. Per-IP daily ceiling: 15 (catches account farms).
 *  - Limits follow the PERSON: all accounts sharing a person key (canonical email, or an
 *    admin-set personGroup) share one pool.
 *  - An admin can set a monthly and/or daily override per person; admins are exempt.
 */

export type QuotaClass = 'human' | 'hybrid' | 'ai';

export const MONTHLY_UPLOAD_LIMITS: Record<QuotaClass, number> = { human: 30, hybrid: 20, ai: 12 };
export const MONTHLY_TOTAL_LIMIT = 40;
export const DAILY_UPLOAD_LIMIT = 5;
export const IP_DAILY_UPLOAD_LIMIT = 15;
export const MAX_ACCOUNTS_PER_PERSON = 3;

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * DAY_MS;

const CLASS_LABEL: Record<QuotaClass, string> = {
  human: 'human-made',
  hybrid: 'hybrid / AI-assisted',
  ai: 'AI-generated',
};

export function quotaClassOf(aiStatus: string): QuotaClass {
  if (aiStatus === 'ai_generated') return 'ai';
  if (aiStatus === 'hybrid' || aiStatus === 'ai_assisted') return 'hybrid';
  return 'human';
}

/**
 * Canonical identity key for an email: lower-case, "+tag" removed, dots in the local
 * part ignored. a.b+1@x.com and ab@x.com are the same person key. Must stay in sync
 * with the SQL backfill in the upload_quota migration.
 */
export function personKeyFromEmail(email: string): string {
  const [local = '', domain = ''] = email.trim().toLowerCase().split('@');
  const base = local.split('+')[0].replace(/\./g, '');
  return `${base}@${domain}`;
}

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', '10minutemail.com',
  'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com', 'getnada.com', 'dispostable.com',
  'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mintemail.com', 'moakt.com', 'mohmal.com',
  'emailondeck.com', 'tempinbox.com', 'spamgourmet.com',
]);

export function isDisposableEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split('@')[1] || '';
  return DISPOSABLE_DOMAINS.has(domain);
}

export interface QuotaTrack {
  createdAt: Date;
  aiStatus: string;
}

export interface QuotaInput {
  /** Declared creation method of the track being uploaded; omit for a pre-check. */
  aiStatus?: string;
  now: Date;
  /** The person's tracks from the last 30 days across ALL their accounts (rejected excluded). */
  tracks: QuotaTrack[];
  /** Tracks uploaded from this IP hash in the last 24h by anyone (rejected excluded). */
  ipDayCount: number;
  monthlyOverride?: number | null;
  dailyOverride?: number | null;
}

export type QuotaLimitKind = 'ip' | 'daily' | 'class' | 'total';

export interface QuotaUsage {
  daily: { used: number; limit: number };
  total: { used: number; limit: number };
  classes: Record<QuotaClass, { used: number; limit: number }>;
}

export interface QuotaDecision {
  allowed: boolean;
  limit?: QuotaLimitKind;
  message?: string;
  resetsAt?: Date;
  usage: QuotaUsage;
}

export function formatResetDate(d: Date): string {
  const date = d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false });
  return `${date} at ${time} UTC`;
}

/** When does the bucket drop below its limit? The (count-limit+1)-th oldest item must age out. */
function resetFor(items: Date[], limit: number, windowMs: number): Date {
  const sorted = [...items].sort((a, b) => a.getTime() - b.getTime());
  const idx = Math.max(0, sorted.length - limit);
  return new Date(sorted[idx].getTime() + windowMs);
}

export function evaluateUploadQuota(input: QuotaInput): QuotaDecision {
  const nowMs = input.now.getTime();
  const hasMonthlyOverride = typeof input.monthlyOverride === 'number' && input.monthlyOverride > 0;
  const hasDailyOverride = typeof input.dailyOverride === 'number' && input.dailyOverride > 0;

  // An override is an explicit admin decision: it replaces the defaults.
  const classLimit = (c: QuotaClass) => (hasMonthlyOverride ? input.monthlyOverride! : MONTHLY_UPLOAD_LIMITS[c]);
  const totalLimit = hasMonthlyOverride ? input.monthlyOverride! : MONTHLY_TOTAL_LIMIT;
  const dailyLimit = hasDailyOverride ? input.dailyOverride! : DAILY_UPLOAD_LIMIT;
  const ipLimit = hasDailyOverride ? Math.max(IP_DAILY_UPLOAD_LIMIT, input.dailyOverride! * 3) : IP_DAILY_UPLOAD_LIMIT;

  const month = input.tracks.filter(t => t.createdAt.getTime() > nowMs - MONTH_MS);
  const day = month.filter(t => t.createdAt.getTime() > nowMs - DAY_MS);
  const byClass: Record<QuotaClass, Date[]> = { human: [], hybrid: [], ai: [] };
  for (const t of month) byClass[quotaClassOf(t.aiStatus)].push(t.createdAt);

  const usage: QuotaUsage = {
    daily: { used: day.length, limit: dailyLimit },
    total: { used: month.length, limit: totalLimit },
    classes: {
      human: { used: byClass.human.length, limit: classLimit('human') },
      hybrid: { used: byClass.hybrid.length, limit: classLimit('hybrid') },
      ai: { used: byClass.ai.length, limit: classLimit('ai') },
    },
  };

  const deny = (limit: QuotaLimitKind, resetsAt: Date, message: string): QuotaDecision => ({
    allowed: false, limit, resetsAt, usage,
    message: `${message} You can upload again on ${formatResetDate(resetsAt)}.`,
  });

  if (input.ipDayCount >= ipLimit) {
    return deny('ip', new Date(nowMs + DAY_MS), 'Too many uploads from this network in the last 24 hours.');
  }
  if (day.length >= dailyLimit) {
    return deny('daily', resetFor(day.map(t => t.createdAt), dailyLimit, DAY_MS),
      `Daily upload limit reached: ${day.length} of ${dailyLimit} tracks in the last 24 hours.`);
  }
  if (month.length >= totalLimit) {
    return deny('total', resetFor(month.map(t => t.createdAt), totalLimit, MONTH_MS),
      `Monthly upload limit reached: ${month.length} of ${totalLimit} tracks in the last 30 days.`);
  }
  if (input.aiStatus) {
    const c = quotaClassOf(input.aiStatus);
    const limit = classLimit(c);
    if (byClass[c].length >= limit) {
      return deny('class', resetFor(byClass[c], limit, MONTH_MS),
        `Upload limit reached for ${CLASS_LABEL[c]} tracks: ${byClass[c].length} of ${limit} in the last 30 days.`);
    }
  }
  return { allowed: true, usage };
}
