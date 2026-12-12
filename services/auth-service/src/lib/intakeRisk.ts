/**
 * Automatic intake triage. The goal is that the admin queue only ever contains
 * applications that look clean: obvious farms are rejected, suspicious ones are held
 * on the waitlist, and related accounts are merged into one person (shared upload quota)
 * without anyone lifting a finger. Pure functions, no database.
 */

export interface IntakeSignals {
  accountAgeMs: number;
  honeypotFilled: boolean;
  disposableEmail: boolean;
  reservedName: boolean;
  /** Other accounts whose application shares this payout destination. */
  sharedPayoutUserIds: string[];
  sharedPayoutRejected: boolean;
  /** Other accounts that submitted the same sample link. */
  sharedSampleUserIds: string[];
  sharedSampleRejected: boolean;
  /** Other accounts that listed one of the same profile links. */
  sharedLinkUserIds: string[];
  /** Other applications from the same network in the last 30 days (any status / not rejected). */
  networkOthersAll30d: number;
  networkOthersNonRejected: number;
  /** Other accounts with an identical or near-identical artist name. */
  similarNameUserIds: string[];
  /** Other accounts whose description is the same text (copy-paste / template farms). */
  duplicateTextUserIds: string[];
}

export type IntakeDecision = 'pending' | 'waitlist' | 'rejected';

export interface IntakeAssessment {
  score: number;
  flags: string[];
  decision: IntakeDecision;
  /** Internal reason for an automatic reject/hold. Never shown to the applicant. */
  reason?: string;
  /** Accounts that are almost certainly the same person: merge their upload quota. */
  mergeUserIds: string[];
}

export const NETWORK_NON_REJECTED_CAP = 3;
export const NETWORK_ALL_CAP = 8;
export const HOLD_SCORE = 5;
const INSTANT_MS = 10 * 60 * 1000;

export function assessIntake(s: IntakeSignals): IntakeAssessment {
  const flags: string[] = [];
  let score = 0;
  const merge = new Set<string>();

  // ── Hard rejects: no human time spent ─────────────────────────────────────
  const hard: string[] = [];
  if (s.honeypotFilled) hard.push('honeypot');
  if (s.disposableEmail) hard.push('disposable_email');
  if (s.reservedName) hard.push('reserved_name');
  if (s.sharedPayoutRejected) hard.push('payout_of_rejected_application');
  if (s.sharedSampleRejected) hard.push('sample_of_rejected_application');
  if (s.networkOthersNonRejected >= NETWORK_NON_REJECTED_CAP) hard.push('too_many_applications_from_network');
  if (s.networkOthersAll30d >= NETWORK_ALL_CAP) hard.push('persistent_applications_from_network');

  // ── Soft signals ──────────────────────────────────────────────────────────
  if (s.accountAgeMs < INSTANT_MS) { flags.push('instant_application'); score += 2; }
  if (s.sharedPayoutUserIds.length) {
    flags.push('shared_payout'); score += 3; s.sharedPayoutUserIds.forEach(u => merge.add(u));
  }
  if (s.sharedSampleUserIds.length) {
    flags.push('shared_sample'); score += 3; s.sharedSampleUserIds.forEach(u => merge.add(u));
  }
  if (s.sharedLinkUserIds.length) {
    flags.push('shared_links'); score += 2; s.sharedLinkUserIds.forEach(u => merge.add(u));
  }
  if (s.networkOthersAll30d > 0) {
    flags.push('shared_network'); score += Math.min(s.networkOthersAll30d, 3);
  }
  if (s.similarNameUserIds.length) { flags.push('similar_name'); score += 2; }
  if (s.duplicateTextUserIds.length) { flags.push('duplicate_text'); score += 3; }

  const allFlags = [...hard.map(h => `HARD:${h}`), ...flags];
  if (hard.length) {
    return { score, flags: allFlags, decision: 'rejected', reason: hard.join(', '), mergeUserIds: [...merge] };
  }
  if (score >= HOLD_SCORE) {
    return { score, flags, decision: 'waitlist', reason: `risk score ${score}: ${flags.join(', ')}`, mergeUserIds: [...merge] };
  }
  return { score, flags, decision: 'pending', mergeUserIds: [...merge] };
}

// ── Normalizers (used to build the comparison keys stored on the application) ──

export function nameKey(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function urlKey(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const p = u.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${p}`;
  } catch {
    return null;
  }
}

export function linkKeys(links: string | null | undefined): string[] {
  if (!links) return [];
  const found = links.match(/https?:\/\/[^\s,;]+/gi) || [];
  const keys = found.map(urlKey).filter((k): k is string => !!k && k.includes('/'));
  return Array.from(new Set(keys)).slice(0, 10);
}

export function textKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 400);
}

/** Levenshtein distance, early-exit above 2 (we only care about "nearly the same"). */
export function editDistanceAtMost(a: string, b: string, max = 1): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > max) return false;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return false;
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
  }
  return prev[b.length] <= max;
}

export function similarNames(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 5 && b.length >= 5 && editDistanceAtMost(a, b, 1);
}
