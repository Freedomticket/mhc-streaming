// Direct sales rules shared by the media and payment services. Prices are always read from the database,
// never from the browser. Every split goes through splitWithFloor (margin.ts), so the platform's share always
// covers the card fee, the operating reserve and a real profit.
import { MARGIN, splitWithFloor } from './margin';

export const DIRECT_SALE = {
  MIN_TRACK_CENTS: 249,
  MIN_ALBUM_CENTS: 599,
  MAX_CENTS: 50000,
  ARTIST_SHARE: 0.8,
  MAX_ALBUMS_PER_USER: 200,
  MAX_TRACKS_PER_ALBUM: 100,
  TITLE_MAX: 150,
  DESCRIPTION_MAX: 1000,
} as const;

export function splitDirectSale(amountCents: number): { creatorShareCents: number; platformShareCents: number } {
  return splitWithFloor(amountCents, DIRECT_SALE.ARTIST_SHARE);
}

/** null means "not for sale". Returns an error message for a bad price. */
export function validatePrice(kind: 'track' | 'album', value: unknown): { ok: true; cents: number | null } | { ok: false; error: string } {
  if (value === null) return { ok: true, cents: null };
  if (typeof value !== 'number' || !Number.isInteger(value)) return { ok: false, error: 'Price must be a whole number of cents.' };
  const min = kind === 'track' ? DIRECT_SALE.MIN_TRACK_CENTS : DIRECT_SALE.MIN_ALBUM_CENTS;
  if (value < min) return { ok: false, error: `The minimum price for a ${kind} is $${(min / 100).toFixed(2)}.` };
  if (value > DIRECT_SALE.MAX_CENTS) return { ok: false, error: `The maximum price is $${(DIRECT_SALE.MAX_CENTS / 100).toFixed(2)}.` };
  return { ok: true, cents: value };
}

export function cleanText(value: unknown, max: number, required: boolean): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') return required ? { ok: false, error: 'This field is required.' } : { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, error: 'Must be text.' };
  // eslint-disable-next-line no-control-regex
  const t = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!t) return required ? { ok: false, error: 'This field is required.' } : { ok: true, value: null };
  if (t.length > max) return { ok: false, error: `Must be ${max} characters or fewer.` };
  return { ok: true, value: t };
}

/** Creator payout rules. Money is held after a sale so refunds and disputes can land before it leaves. */
export const PAYOUT = {
  HOLD_DAYS: 14,
  MIN_CENTS: 1000,
  /** A single sale above this is flagged: alert, and not payable until an admin clears it. */
  FLAG_CENTS: 20000,
  /** A payout of at least this much needs its exact amount typed in again to approve. */
  CONFIRM_CENTS: 20000,
  /** Most money that may leave in any rolling 24 hours, whatever the approvals. */
  DAILY_CAP_CENTS: 100000,
} as const;

/**
 * Operating reserve: this share of every sale is set aside to keep the site running
 * (hosting, database, email, domain) even if nobody is watching. It comes out of the platform's
 * share, never the creator's, and is never paid out to anyone. Refunded sales release it again.
 */
export const RESERVE = {
  RATE: MARGIN.RESERVE_RATE,
  /** Aim to hold this many months of running costs before any platform profit is treated as spendable. */
  TARGET_MONTHS: 6,
} as const;

export function reserveFor(amountCents: number, platformShareCents: number): number {
  const r = Math.floor(amountCents * RESERVE.RATE);
  return Math.max(0, Math.min(r, platformShareCents));
}

export function reserveSummary(
  sales: { amountCents: number; platformShareCents: number }[],
  monthlyCostCents: number
) {
  const platformCents = sales.reduce((n, s) => n + s.platformShareCents, 0);
  const reserveCents = sales.reduce((n, s) => n + reserveFor(s.amountCents, s.platformShareCents), 0);
  const targetCents = monthlyCostCents * RESERVE.TARGET_MONTHS;
  return {
    platformCents,
    reserveCents,
    spendableCents: platformCents - reserveCents,
    monthlyCostCents,
    targetCents,
    runwayMonths: monthlyCostCents > 0 ? Math.floor((reserveCents / monthlyCostCents) * 10) / 10 : null,
    funded: targetCents > 0 && reserveCents >= targetCents,
  };
}

/**
 * Fan support. The card fee is paid out of the platform's share, which the margin floor keeps covered. Tips
 * have a minimum and subscriptions are fixed tiers chosen on the server, never by the browser.
 */
export const SUPPORT = {
  TIP_ARTIST_SHARE: 0.9,
  SUB_ARTIST_SHARE: 0.85,
  MIN_TIP_CENTS: 500,
  MAX_TIP_CENTS: 50000,
  SUB_TIERS_CENTS: [500, 1000, 2000] as readonly number[],
} as const;

export function splitSupport(kind: 'tip' | 'subscription', amountCents: number): { creatorShareCents: number; platformShareCents: number } {
  return splitWithFloor(amountCents, kind === 'tip' ? SUPPORT.TIP_ARTIST_SHARE : SUPPORT.SUB_ARTIST_SHARE);
}

export function validateTip(value: unknown): { ok: true; cents: number } | { ok: false; error: string } {
  if (typeof value !== 'number' || !Number.isInteger(value)) return { ok: false, error: 'The tip must be a whole number of cents.' };
  if (value < SUPPORT.MIN_TIP_CENTS) return { ok: false, error: `The minimum tip is $${(SUPPORT.MIN_TIP_CENTS / 100).toFixed(2)}.` };
  if (value > SUPPORT.MAX_TIP_CENTS) return { ok: false, error: `The maximum tip is $${(SUPPORT.MAX_TIP_CENTS / 100).toFixed(2)}.` };
  return { ok: true, cents: value };
}

/** What a payment splits into, from the SAME rules checkout uses. The pay-summary card reads this so what you see is what happens. */
export function splitPreview(kind: 'sale' | 'tip' | 'subscription', amountCents: number): { amountCents: number; artistCents: number; siteCents: number } {
  const r = kind === 'sale' ? splitDirectSale(amountCents) : splitSupport(kind, amountCents);
  return { amountCents, artistCents: r.creatorShareCents, siteCents: r.platformShareCents };
}
