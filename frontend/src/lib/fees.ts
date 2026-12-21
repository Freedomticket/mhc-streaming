// The ONE place the fee wording lives. Every page that mentions the split uses these, so they never disagree.
// The numbers are enforced in packages/common/src/margin.ts and checked by preflight at every price.

export const FEES_SHORT =
  'After payment-processing costs, artists keep at least 70% of every payment, and 80% on most sales. The small share the platform keeps pays the card fees and the reserve that keeps this site independent, sovereign and running.'

export const FEES_FULL = [
  'Artists keep at least 70% of every payment, and 80% on most sales.',
  'Small payments carry a slightly larger platform share, because card processors charge a fixed fee on every payment, and that fee weighs more on a small one. Larger payments stay at the base split.',
  'The platform share covers three things: the card fees, an operating reserve, and a modest operating profit. The reserve is set aside from every sale and is never paid out. It exists to keep this site up, independent and sovereign, with no dependence on any outside platform, and running even on a day when nobody is watching it.',
  'Production-house licensing, when it opens, shares 70% of every licensing fee with the artists whose tracks were licensed that month, in proportion to how many of their tracks were licensed. The other 30% covers the admin work and keeps this site independent, sovereign and running.',
  'Streaming is always free. Nothing is paid out automatically: every payout is reviewed and approved by a person.',
]
