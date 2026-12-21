// Production-house licensing rules, shared by the media service (downloads) and the payment service (monthly pool).
//
//  - A production house pays a monthly plan. 70% of what it pays goes to the artists whose tracks were used that month,
//    in proportion to how many of their tracks were licensed. 30% is the platform's share (card fees, the reserve that
//    keeps the site running, operations).
//  - Basic may license 10 different tracks a month. Pro is unlimited, but nobody may license more than 200 new tracks a day.
//  - Fully AI-generated tracks, and tracks whose artist did not opt in to licensing, can never be licensed.
//  - Licensing the same track again in the same month costs nothing extra and counts once.

export const LICENSING = {
  ARTIST_SHARE: 0.7,
  BASIC_MONTHLY_TRACKS: 10,
  DAILY_NEW_TRACK_CAP: 200,
  // Licensing money is held this many days after a month ends before it can be shared, so a late rights claim can still be settled from it.
  HOLD_DAYS: 30,
} as const;

/** Tracks a plan may license in a calendar month. null = no monthly limit. */
export function monthlyAllowance(tier: string): number | null {
  return tier === 'basic' ? LICENSING.BASIC_MONTHLY_TRACKS : null;
}

/** First instant of the UTC calendar month containing d. */
export function licensingMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

/** "2026-12" -> first day of that month (UTC), or null if it is not a real month. */
export function parseMonth(s: unknown): Date | null {
  if (typeof s !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return null;
  return new Date(Date.UTC(parseInt(s.slice(0, 4), 10), parseInt(s.slice(5, 7), 10) - 1, 1));
}

export function monthLabel(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface LicensedDownloadInput {
  accountStatus: string | null | undefined; // production-house account status
  tier: string | null | undefined;
  trackStatus: string | null | undefined;
  aiStatus: string | null | undefined;
  syncLicensing: boolean | null | undefined; // artist opted this track in to licensing
  alreadyLicensedThisMonth: boolean; // this house already licensed this track this month
  tracksThisMonth: number; // distinct tracks this house licensed this month
  newTracksToday: number; // distinct new tracks this house licensed today (UTC)
}

export type LicensedDownloadDecision =
  | { allowed: true }
  | { allowed: false; code: 'NO_ACCOUNT' | 'NOT_AVAILABLE' | 'MONTHLY_LIMIT' | 'DAILY_LIMIT'; message: string };

export function decideLicensedDownload(i: LicensedDownloadInput): LicensedDownloadDecision {
  if (i.accountStatus !== 'active' || (i.tier !== 'basic' && i.tier !== 'pro')) {
    return { allowed: false, code: 'NO_ACCOUNT', message: 'An active production-house plan is required to license tracks.' };
  }
  if (i.trackStatus !== 'active' || i.syncLicensing !== true || i.aiStatus === 'ai_generated' || !i.aiStatus) {
    return { allowed: false, code: 'NOT_AVAILABLE', message: 'This track is not available for licensing.' };
  }
  if (i.alreadyLicensedThisMonth) return { allowed: true }; // a repeat download is free and counts once
  const cap = monthlyAllowance(i.tier);
  if (cap !== null && i.tracksThisMonth >= cap) {
    return { allowed: false, code: 'MONTHLY_LIMIT', message: `Your plan includes ${cap} tracks a month and you have used them all. It resets on the 1st.` };
  }
  if (i.newTracksToday >= LICENSING.DAILY_NEW_TRACK_CAP) {
    return { allowed: false, code: 'DAILY_LIMIT', message: `Daily limit of ${LICENSING.DAILY_NEW_TRACK_CAP} new tracks reached. Try again tomorrow.` };
  }
  return { allowed: true };
}

/** The artists' share of what production houses paid. Whole cents, rounded down (the platform keeps the remainder). */
export function artistPoolCents(totalPaidCents: number): number {
  return Math.floor(totalPaidCents * LICENSING.ARTIST_SHARE);
}

/**
 * Share a pool among artists in proportion to their weights (licensed tracks). Whole cents, adds up to exactly
 * the pool (largest remainder; ties go to the artist id that sorts first, so the result is the same every time).
 */
export function allocatePool(poolCents: number, weights: { artistId: string; weight: number }[]): { artistId: string; cents: number }[] {
  const w = weights.filter((x) => Number.isFinite(x.weight) && x.weight > 0).sort((a, b) => (a.artistId < b.artistId ? -1 : a.artistId > b.artistId ? 1 : 0));
  const total = w.reduce((n, x) => n + x.weight, 0);
  if (poolCents <= 0 || total <= 0) return [];
  const rows = w.map((x) => {
    const exact = (poolCents * x.weight) / total;
    const cents = Math.floor(exact);
    return { artistId: x.artistId, cents, frac: exact - cents };
  });
  let left = poolCents - rows.reduce((n, r) => n + r.cents, 0);
  [...rows].sort((a, b) => b.frac - a.frac || (a.artistId < b.artistId ? -1 : 1)).forEach((r) => {
    if (left > 0) { r.cents += 1; left -= 1; }
  });
  return rows.filter((r) => r.cents > 0).map((r) => ({ artistId: r.artistId, cents: r.cents }));
}

/** The first instant a month's pool may be shared: the month's end plus the hold. */
export function poolShareableOn(month: Date): Date {
  const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
  return new Date(end.getTime() + LICENSING.HOLD_DAYS * 24 * 60 * 60 * 1000);
}

export function isPoolShareable(month: Date, now: Date): boolean {
  return now.getTime() >= poolShareableOn(month).getTime();
}
