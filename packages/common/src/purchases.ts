// Direct sales rules shared by the media and payment services.
// Stripe takes about 2.9% + 30 cents out of every sale, so the minimums keep the platform's
// share from going negative on small sales. Prices are always read from the database,
// never from the browser.

export const DIRECT_SALE = {
  MIN_TRACK_CENTS: 150,
  MIN_ALBUM_CENTS: 400,
  MAX_CENTS: 50000,
  ARTIST_SHARE: 0.8,
  MAX_ALBUMS_PER_USER: 200,
  MAX_TRACKS_PER_ALBUM: 100,
  TITLE_MAX: 150,
  DESCRIPTION_MAX: 1000,
} as const;

export function splitDirectSale(amountCents: number): { creatorShareCents: number; platformShareCents: number } {
  const creatorShareCents = Math.floor(amountCents * DIRECT_SALE.ARTIST_SHARE);
  return { creatorShareCents, platformShareCents: amountCents - creatorShareCents };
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
