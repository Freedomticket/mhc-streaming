// Pure rules for production-house licensing: the 70/30 split, the fair share of the pool, and who may license what.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
const common = require(require.resolve('@mhc/common', { paths: [path.join(ROOT, 'packages/common'), ROOT] }));
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const { allocatePool, artistPoolCents, decideLicensedDownload, splitLicenseRevenue, parseMonth, monthLabel, licensingMonth } = common;

// 70 / 30, whole cents, adds up
for (const amt of [9900, 49900, 1, 3, 99, 12345, 0]) {
  const s = splitLicenseRevenue(amt);
  ok('split adds up ' + amt, s.artistPool + s.platformOps === amt && s.ismFund === 0 && s.governanceFund === 0 && s.aiFund === 0);
  ok('artists get 70% (rounded down) ' + amt, s.artistPool === Math.floor(amt * 0.7) && s.artistPool === artistPoolCents(amt));
}
ok('$99 -> $69.30 to artists', splitLicenseRevenue(9900).artistPool === 6930);

// fair share of a pool
let a = allocatePool(10000, [{ artistId: 'a', weight: 3 }, { artistId: 'b', weight: 1 }]);
ok('3:1 split', a.length === 2 && a.find((x) => x.artistId === 'a').cents === 7500 && a.find((x) => x.artistId === 'b').cents === 2500);
for (const pool of [1, 7, 100, 6930, 13860, 99999]) {
  for (const w of [[1, 1, 1], [5, 3, 2], [1, 1, 1, 1, 1, 1, 1], [100, 1]]) {
    const r = allocatePool(pool, w.map((x, i) => ({ artistId: 'u' + i, weight: x })));
    ok(`allocation sums to pool ${pool}/${w}`, r.reduce((n, x) => n + x.cents, 0) === pool);
    ok('no negative or zero credits', r.every((x) => x.cents > 0));
  }
}
const t1 = allocatePool(100, [{ artistId: 'z', weight: 1 }, { artistId: 'y', weight: 1 }, { artistId: 'x', weight: 1 }]);
const t2 = allocatePool(100, [{ artistId: 'x', weight: 1 }, { artistId: 'y', weight: 1 }, { artistId: 'z', weight: 1 }]);
ok('same result whatever the order', JSON.stringify(t1) === JSON.stringify(t2));
ok('empty or zero pool pays nobody', allocatePool(0, [{ artistId: 'a', weight: 1 }]).length === 0 && allocatePool(100, []).length === 0 && allocatePool(-5, [{ artistId: 'a', weight: 1 }]).length === 0);
ok('zero, negative and NaN weights ignored', allocatePool(100, [{ artistId: 'a', weight: 0 }, { artistId: 'b', weight: -2 }, { artistId: 'c', weight: NaN }, { artistId: 'd', weight: 2 }]).length === 1);
ok('proportional: more licensed tracks, more money', (() => { const r = allocatePool(9000, [{ artistId: 'a', weight: 9 }, { artistId: 'b', weight: 1 }]); return r[0].cents > r[1].cents * 5; })());

// who may license what
const base = { accountStatus: 'active', tier: 'basic', trackStatus: 'active', aiStatus: 'human', syncLicensing: true, alreadyLicensedThisMonth: false, tracksThisMonth: 0, newTracksToday: 0 };
const d = (o) => decideLicensedDownload({ ...base, ...o });
ok('active basic may license', d({}).allowed === true);
ok('no account', d({ accountStatus: null }).code === 'NO_ACCOUNT');
for (const st of ['pending', 'canceled', 'past_due']) ok('status ' + st + ' refused', d({ accountStatus: st }).code === 'NO_ACCOUNT');
ok('unknown tier refused', d({ tier: 'enterprise' }).code === 'NO_ACCOUNT');
ok('basic: 9 used, 10th allowed', d({ tracksThisMonth: 9 }).allowed === true);
ok('basic: 10 used, 11th refused', d({ tracksThisMonth: 10 }).code === 'MONTHLY_LIMIT');
ok('basic: repeat of a licensed track is free at the limit', d({ tracksThisMonth: 10, alreadyLicensedThisMonth: true }).allowed === true);
ok('pro: no monthly limit', d({ tier: 'pro', tracksThisMonth: 5000 }).allowed === true);
ok('daily cap 199 ok, 200 refused', d({ tier: 'pro', newTracksToday: 199 }).allowed === true && d({ tier: 'pro', newTracksToday: 200 }).code === 'DAILY_LIMIT');
ok('fully AI tracks can never be licensed', d({ aiStatus: 'ai_generated' }).code === 'NOT_AVAILABLE' && d({ tier: 'pro', aiStatus: 'ai_generated' }).code === 'NOT_AVAILABLE');
for (const s of ['human', 'hybrid', 'ai_assisted']) ok(s + ' tracks allowed', d({ aiStatus: s }).allowed === true);
ok('missing aiStatus refused', d({ aiStatus: null }).code === 'NOT_AVAILABLE');
ok('artist must have opted in', d({ syncLicensing: false }).code === 'NOT_AVAILABLE' && d({ syncLicensing: undefined }).code === 'NOT_AVAILABLE');
for (const st of ['pending', 'removed', 'rejected', undefined]) ok('track status ' + st + ' refused', d({ trackStatus: st }).code === 'NOT_AVAILABLE');
ok('no account beats everything', d({ accountStatus: 'pending', aiStatus: 'ai_generated' }).code === 'NO_ACCOUNT');

// months
ok('parseMonth good', parseMonth('2026-12').toISOString() === '2026-12-01T00:00:00.000Z');
for (const bad of ['2026-13', '2026-00', '26-12', '2026-1', '', null, undefined, 5, '2026-12-01', '2026/12']) ok('parseMonth rejects ' + String(bad), parseMonth(bad) === null);
ok('licensingMonth + label', monthLabel(licensingMonth(new Date('2026-12-31T23:59:59Z'))) === '2026-12' && monthLabel(licensingMonth(new Date('2027-01-01T00:00:00Z'))) === '2027-01');
// 30-day hold after a month ends
const C = require(require.resolve('@mhc/common', { paths: [process.env.ROOT || process.cwd(), (process.env.ROOT || process.cwd()) + '/packages/common'] }));
ok('hold: shareable date is month end plus 30 days', C.poolShareableOn(parseMonth('2026-11')).toISOString() === '2026-12-31T00:00:00.000Z');
ok('hold: not shareable the day before', C.isPoolShareable(parseMonth('2026-11'), new Date('2026-12-30T23:59:59Z')) === false);
ok('hold: shareable at the moment it ends', C.isPoolShareable(parseMonth('2026-11'), new Date('2026-12-31T00:00:00Z')) === true);
ok('hold: the running month is never shareable', C.isPoolShareable(parseMonth('2026-12'), new Date('2026-12-21T00:00:00Z')) === false);
ok('hold: year end', C.poolShareableOn(parseMonth('2026-12')).toISOString() === '2027-01-31T00:00:00.000Z');
console.log('licensing-unit fails=', fails);
process.exit(fails ? 1 : 0);
