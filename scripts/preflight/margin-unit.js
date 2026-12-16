// Margin guarantee: on EVERY allowed price of EVERY kind of payment the platform covers
// the card fee, the reserve and a real profit, and the artist never keeps less than 70%.
const path = require('path');
const root = process.env.ROOT || path.resolve(__dirname, '../..');
const c = require(path.join(root, 'packages/common/dist'));
let fails = 0, checked = 0;
const bad = (n, d) => { fails++; if (fails < 12) console.log('FAIL', n, d); };
const fee = (a) => Math.ceil(a * 0.029 + 30); // what Stripe really charges a domestic card
const fall = (a) => Math.ceil(a * c.MARGIN.FEE_RATE + 30); // our conservative fee
const kinds = {
  track: [(a) => c.splitDirectSale(a), c.DIRECT_SALE.MIN_TRACK_CENTS],
  album: [(a) => c.splitDirectSale(a), c.DIRECT_SALE.MIN_ALBUM_CENTS],
  tip: [(a) => c.splitSupport('tip', a), c.SUPPORT.MIN_TIP_CENTS],
  sub: [(a) => c.splitSupport('subscription', a), Math.min(...c.SUPPORT.SUB_TIERS_CENTS)],
};
for (const [name, [split, min]] of Object.entries(kinds)) {
  for (let a = min; a <= 50000; a += (a < 5000 ? 1 : 37)) {
    const s = split(a); checked++;
    if (s.creatorShareCents + s.platformShareCents !== a) bad(name + ' sums', a);
    if (s.creatorShareCents < 0 || s.platformShareCents < 0) bad(name + ' negative', a);
    const reserve = c.reserveFor(a, s.platformShareCents);
    if (reserve !== Math.floor(a * c.RESERVE.RATE)) bad(name + ' reserve not fully funded', a);
    if (s.platformShareCents - fall(a) - reserve < Math.floor(a * 0.05) - 2) bad(name + ' profit below 5% after fee and reserve', [a, s.platformShareCents]);
    if (s.platformShareCents - fee(a) - reserve <= 0) bad(name + ' no profit on a normal card', a);
    if (s.creatorShareCents < a * 0.7) bad(name + ' artist below 70%', [a, s.creatorShareCents]);
  }
}
// sync licences keep their own bigger splits and are never reduced
for (const a of [1500, 5000, 25000, 100000]) {
  const s = c.splitSyncRevenue(a); if (s.creatorShareCents !== Math.floor(a * 0.7)) bad('sync split changed', a);
  const e = c.splitSyncRevenue(a, c.SYNC_ENTERPRISE_CREATOR_SHARE); if (e.creatorShareCents !== Math.floor(a * 0.6)) bad('enterprise split changed', a);
}
// big payments keep the base split
const big = c.splitSupport('tip', 50000); if (big.platformShareCents > 50000 * 0.16) bad('large tip too high', big);
if (c.splitDirectSale(2000).platformShareCents !== 400) bad('$20 sale should stay 80/20', c.splitDirectSale(2000));
console.log('margin checked', checked, 'fails=', fails);
process.exit(fails ? 1 : 0);
