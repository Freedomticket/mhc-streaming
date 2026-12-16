/**
 * Margin floor. On every payment the platform's share must cover, in this order:
 *   1. the card processor's fee (priced high enough to cover international cards and currency conversion),
 *   2. the operating reserve that keeps the site running,
 *   3. a real operating profit.
 * Each kind of payment has a base split (e.g. 80/20). Where that base would not cover the floor
 * (small payments, because the processor's fixed 30 cent fee weighs more), the platform's share rises
 * to the floor. It never rises above MAX_PLATFORM_RATE for the floor, so artists always keep at least
 * 70% of any payment. Larger payments stay at their base split.
 */
export const MARGIN = {
  FEE_RATE: 0.044,
  FEE_FIXED_CENTS: 30,
  RESERVE_RATE: 0.05,
  PROFIT_RATE: 0.05,
  MAX_PLATFORM_RATE: 0.3,
} as const;

export function platformFloorCents(amountCents: number): number {
  return Math.ceil(amountCents * (MARGIN.FEE_RATE + MARGIN.RESERVE_RATE + MARGIN.PROFIT_RATE) + MARGIN.FEE_FIXED_CENTS);
}

export function splitWithFloor(amountCents: number, artistShare: number): { creatorShareCents: number; platformShareCents: number } {
  const base = amountCents - Math.floor(amountCents * artistShare);
  const cap = Math.ceil(amountCents * MARGIN.MAX_PLATFORM_RATE);
  const platformShareCents = Math.min(amountCents, Math.max(base, Math.min(platformFloorCents(amountCents), cap)));
  return { creatorShareCents: amountCents - platformShareCents, platformShareCents };
}
