// Production-house licensing end to end against an in-memory database:
// licensed downloads (plan, allowance, daily cap, AI exclusion, races) and the monthly 70/30 artist pool.
const path = require('path'); const fs = require('fs'); const os = require('os');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.NODE_ENV = 'test'; process.env.FRONTEND_URL = 'https://site.test'; process.env.LICENSED_DOWNLOAD_RATE_LIMIT = '100000';
const Module = require('module');
const T = { user: [], productionHouseAccount: [], track: [], licenseDownload: [], licenseRevenue: [], revenueDistribution: [], purchase: [], auditEvent: [] };
let seq = 0;
const eq = (a, b) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : (a ?? null) === (b ?? null));
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const x = row[k];
    if ('in' in v) return v.in.includes(x);
    if ('not' in v) return !eq(x, v.not);
    if ('gte' in v) return x >= v.gte;
    if ('lte' in v) return x <= v.lte;
    return true;
  }
  return eq(row[k], v);
});
const uniq = { purchase: [['stripeInvoiceId']], licenseDownload: [['houseUserId', 'trackId', 'month']] };
const table = (n) => ({
  findUnique: async ({ where }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); return r ? { ...r } : null; },
  findFirst: async ({ where } = {}) => { const r = T[n].find((x) => matches(x, where)); return r ? { ...r } : null; },
  findMany: async ({ where } = {}) => T[n].filter((r) => matches(r, where)).map((r) => ({ ...r })),
  count: async ({ where } = {}) => { await new Promise((r) => setImmediate(r)); return T[n].filter((r) => matches(r, where)).length; },
  create: async ({ data }) => {
    await new Promise((r) => setImmediate(r));
    for (const cols of uniq[n] || []) if (cols.every((c) => data[c] != null) && T[n].some((x) => cols.every((c) => eq(x[c], data[c])))) { const e = new Error('unique'); e.code = 'P2002'; throw e; }
    const r = { id: 'id' + String(++seq).padStart(8, '0'), createdAt: new Date(), ...(n === 'purchase' ? { currency: 'usd', flagged: false, payoutId: null } : {}), ...(n === 'licenseDownload' ? { downloadCount: 1 } : {}), ...data };
    T[n].push(r); return { ...r };
  },
  update: async ({ where, data }) => {
    const r = T[n].find((x) => x.id === where.id);
    for (const [k, v] of Object.entries(data)) { if (v && typeof v === 'object' && 'increment' in v) r[k] += v.increment; else r[k] = v; }
    return { ...r };
  },
  updateMany: async ({ where, data }) => { const rs = T[n].filter((r) => matches(r, where)); rs.forEach((r) => Object.assign(r, data)); return { count: rs.length }; },
  deleteMany: async ({ where }) => { const keep = T[n].filter((r) => !matches(r, where)); const c = T[n].length - keep.length; T[n] = keep; return { count: c }; },
});
const prismaFake = Object.fromEntries(Object.keys(T).map((n) => [n, table(n)]));
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: prismaFake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/payment-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'), jwt = req2('jsonwebtoken'), common = req2('@mhc/common');
const alerts = []; common.__setAlertTransport(async (to, subject, text) => { alerts.push(subject + ' ' + text); }); process.env.ALERT_EMAIL_TO = 'ops@example.com';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lic-'));
const FILE = '11111111-2222-3333-4444-555555555555';
fs.writeFileSync(path.join(dir, FILE + '.mp3'), 'audio');
const lic = require(path.join(ROOT, 'services/media-service/dist/licensed'));
const pool = require(path.join(ROOT, 'services/payment-service/dist/licensing'));
const A = express(); A.use('/', lic.createLicensedRouter(dir));
const B = express(); B.use(express.json()); B.use('/pay', pool.createLicensingRouter());
const tok = (id, role = 'USER') => jwt.sign({ userId: id, email: id + '@x.com', role }, 'preflight');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const sA = A.listen(0), sB = B.listen(0);
const now = new Date();
const thisMonth = common.licensingMonth(now);
const addMonths = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
// Pool money is held 30 days after a month ends, so the months shared in these tests are old enough.
const prev = addMonths(thisMonth, -3), prev2 = addMonths(thisMonth, -4);
const lastMonth = addMonths(thisMonth, -1);

(async () => {
  const ba = 'http://127.0.0.1:' + sA.address().port, bb = 'http://127.0.0.1:' + sB.address().port;
  const get = async (base, u, who, role) => { const r = await fetch(base + u, { headers: who ? { authorization: 'Bearer ' + tok(who, role) } : {} }); let j = null; try { j = await r.clone().json(); } catch {} return { s: r.status, j }; };
  const post = async (base, u, who, body, role) => { const r = await fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok(who, role) }, body: JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  const mkTrack = (id, artist, o = {}) => T.track.push({ id, userId: artist, title: 'Song ' + id, status: 'active', fileId: FILE, aiStatus: 'human', syncLicensing: true, ...o });
  const dl = (id, who) => get(ba, '/licensed-download/' + id, who);

  // ── licensed downloads ──
  for (let i = 1; i <= 12; i++) mkTrack('trackAAA' + String(i).padStart(2, '0'), i <= 6 ? 'artistAA1' : 'artistBB2');
  mkTrack('trackAI001', 'artistAA1', { aiStatus: 'ai_generated' });
  mkTrack('trackOPT01', 'artistAA1', { syncLicensing: false });
  mkTrack('trackOFF01', 'artistAA1', { status: 'removed' });
  T.productionHouseAccount.push(
    { userId: 'houseBasic', tier: 'basic', status: 'active' },
    { userId: 'housePro01', tier: 'pro', status: 'active' },
    { userId: 'housePend1', tier: 'basic', status: 'pending' },
    { userId: 'houseOld01', tier: 'basic', status: 'canceled' },
  );
  ok('needs sign-in', (await dl('trackAAA01', null)).s === 401);
  ok('no plan: refused', (await dl('trackAAA01', 'nobody001')).s === 403);
  ok('pending plan: refused', (await dl('trackAAA01', 'housePend1')).s === 403);
  ok('canceled plan: refused', (await dl('trackAAA01', 'houseOld01')).s === 403);
  ok('bad track id', (await dl('x', 'houseBasic')).s === 400);
  ok('unknown track', (await dl('doesNotExist1', 'houseBasic')).s === 404);
  ok('fully AI track refused', (await dl('trackAI001', 'housePro01')).s === 404);
  ok('track not opted in refused', (await dl('trackOPT01', 'housePro01')).s === 404);
  mkTrack('trackPAU01', 'artistAA1', { status: 'rights_paused' });
  ok('paused (PRO-registered) track refused', (await dl('trackPAU01', 'housePro01')).s === 404);
  ok('removed track refused', (await dl('trackOFF01', 'housePro01')).s === 404);
  ok('refused downloads leave no record', T.licenseDownload.length === 0);

  let r = await dl('trackAAA01', 'houseBasic');
  ok('basic: first download works', r.s === 200);
  ok('record written with the artist and month', T.licenseDownload.length === 1 && T.licenseDownload[0].artistUserId === 'artistAA1' && T.licenseDownload[0].month.getTime() === thisMonth.getTime() && T.licenseDownload[0].houseUserId === 'houseBasic');
  ok('same track again is free and counted once', (await dl('trackAAA01', 'houseBasic')).s === 200 && T.licenseDownload.length === 1 && T.licenseDownload[0].downloadCount === 2);
  for (let i = 2; i <= 10; i++) await dl('trackAAA' + String(i).padStart(2, '0'), 'houseBasic');
  ok('basic: 10 different tracks allowed', T.licenseDownload.filter((x) => x.houseUserId === 'houseBasic').length === 10);
  r = await dl('trackAAA11', 'houseBasic');
  ok('basic: 11th track refused', r.s === 429 && r.j.code === 'MONTHLY_LIMIT');
  ok('refused 11th leaves no record', T.licenseDownload.filter((x) => x.houseUserId === 'houseBasic').length === 10);
  ok('basic: repeat of a licensed track still works at the limit', (await dl('trackAAA05', 'houseBasic')).s === 200);
  let u = (await get(ba, '/licensed-download/usage', 'houseBasic')).j;
  ok('usage numbers', u.active && u.tier === 'basic' && u.tracksThisMonth === 10 && u.monthlyAllowance === 10 && u.remainingThisMonth === 0 && u.dailyCap === 200);
  u = (await get(ba, '/licensed-download/usage', 'nobody001')).j;
  ok('usage for someone with no plan', u.active === false && u.monthlyAllowance === null);

  ok('pro: more than 10 tracks', (await Promise.all(Array.from({ length: 12 }, (_, i) => dl('trackAAA' + String(i + 1).padStart(2, '0'), 'housePro01')))).every((x) => x.s === 200));
  ok('pro: usage shows no monthly limit', (await get(ba, '/licensed-download/usage', 'housePro01')).j.monthlyAllowance === null);

  // daily cap: a house that already licensed 200 new tracks today
  T.productionHouseAccount.push({ userId: 'houseBusy1', tier: 'pro', status: 'active' });
  for (let i = 0; i < 200; i++) T.licenseDownload.push({ id: 'seed' + i, houseUserId: 'houseBusy1', trackId: 'seedTrack' + i, artistUserId: 'artistAA1', month: thisMonth, downloadCount: 1, createdAt: new Date() });
  r = await dl('trackAAA01', 'houseBusy1');
  ok('daily cap: 201st new track refused', r.s === 429 && r.j.code === 'DAILY_LIMIT');
  ok('daily cap: refused one leaves no record', !T.licenseDownload.some((x) => x.houseUserId === 'houseBusy1' && x.trackId === 'trackAAA01'));

  // two at once at the edge of the monthly limit: never over 10
  T.productionHouseAccount.push({ userId: 'houseRace1', tier: 'basic', status: 'active' });
  for (let i = 1; i <= 9; i++) await dl('trackAAA' + String(i).padStart(2, '0'), 'houseRace1');
  const race = await Promise.all(['trackAAA10', 'trackAAA11', 'trackAAA12'].map((t) => dl(t, 'houseRace1')));
  ok('race: never more than the allowance', T.licenseDownload.filter((x) => x.houseUserId === 'houseRace1').length <= 10);
  ok('race: someone got the last place', race.filter((x) => x.s === 200).length >= 1 && race.filter((x) => x.s === 429).length >= 1);

  // ── monthly artist pool ──
  T.licenseDownload = [];
  const seedDl = (house, track, artist) => T.licenseDownload.push({ id: 'd' + (++seq), houseUserId: house, trackId: track, artistUserId: artist, month: prev, downloadCount: 1, createdAt: new Date() });
  for (let i = 0; i < 6; i++) seedDl('h1', 'tA' + i, 'artistAA1');   // 6 tracks
  for (let i = 0; i < 2; i++) seedDl('h1', 'tB' + i, 'artistBB2');   // 2 tracks
  seedDl('h2', 'tA0', 'artistAA1');                                   // 1 more for artist A from another house
  T.licenseRevenue.push(
    { id: 'rev1', amount: 9900, billingMonth: prev, processed: false },
    { id: 'rev2', amount: 49900, billingMonth: prev, processed: false },
  );
  T.user.push({ id: 'artistAA1', email: 'aa@x.com', username: 'aa', displayName: 'Artist A' }, { id: 'artistBB2', email: 'bb@x.com', username: 'bbuser', displayName: null });
  const ADMIN = 'adminUser1';
  ok('preview: not for ordinary users', (await get(bb, '/pay/licensing/preview?month=' + common.monthLabel(prev), 'artistAA1')).s === 403);
  ok('preview: needs sign-in', (await get(bb, '/pay/licensing/preview?month=' + common.monthLabel(prev), null)).s === 401);
  ok('preview: bad month', (await get(bb, '/pay/licensing/preview?month=2026-13', ADMIN, 'ADMIN')).s === 400);
  const pv = (await get(bb, '/pay/licensing/preview?month=' + common.monthLabel(prev), ADMIN, 'ADMIN')).j.data;
  const total = 9900 + 49900, poolWant = Math.floor(total * 0.7);
  ok('preview: totals', pv.totalPaidCents === total && pv.poolCents === poolWant && pv.platformCents === total - poolWant && pv.revenuePayments === 2 && pv.licensedTracks === 9 && pv.finished === true);
  ok('preview: shares add up to the pool', pv.artists.reduce((n, a) => n + a.cents, 0) === poolWant);
  const a1 = pv.artists.find((a) => a.artistId === 'artistAA1'), b2 = pv.artists.find((a) => a.artistId === 'artistBB2');
  ok('preview: proportional to licensed tracks (7 vs 2)', a1.tracks === 7 && b2.tracks === 2 && Math.abs(a1.cents / b2.cents - 3.5) < 0.01);
  ok('preview shows WHO each share goes to', a1.artistName === 'Artist A' && a1.artistEmail === 'aa@x.com' && b2.artistName === 'bbuser' && b2.artistEmail === 'bb@x.com');
  ok('preview changes nothing', T.purchase.length === 0 && T.licenseRevenue.every((x) => !x.processed));

  const dist = (body, who = ADMIN, role = 'ADMIN') => post(bb, '/pay/licensing/distribute', who, body, role);
  const label = common.monthLabel(prev);
  ok('distribute: not for ordinary users', (await dist({ month: label, confirmPoolCents: poolWant }, 'artistAA1', 'USER')).s === 403);
  ok('distribute: current month refused', (await dist({ month: common.monthLabel(thisMonth), confirmPoolCents: poolWant })).s === 400);
  ok('distribute: bad month', (await dist({ month: 'soon', confirmPoolCents: poolWant })).s === 400);
  ok('distribute: must type the exact amount', (await dist({ month: label })).s === 400 && (await dist({ month: label, confirmPoolCents: poolWant + 1 })).s === 400 && (await dist({ month: label, confirmPoolCents: String(poolWant) })).s === 400);
  ok('refused attempts changed nothing', T.purchase.length === 0 && T.licenseRevenue.every((x) => !x.processed));

  // money is held for 30 days after a month ends (in case a rights claim arrives)
  T.licenseRevenue.push({ id: 'revHold', amount: 10000, billingMonth: lastMonth, processed: false });
  const heldPreview = (await get(bb, '/pay/licensing/preview?month=' + common.monthLabel(lastMonth), ADMIN, 'ADMIN')).j.data;
  ok('hold: last month is not shareable yet and says when', heldPreview.finished === false && new Date(heldPreview.shareableOn).getTime() > Date.now());
  r = await dist({ month: common.monthLabel(lastMonth), confirmPoolCents: 7000 });
  ok('hold: sharing last month is refused with the date', r.s === 400 && /cannot be shared until/.test(r.j.error ? r.j.error.message || '' : JSON.stringify(r.j)));
  ok('hold: refused attempt changed nothing', T.licenseRevenue.find((x) => x.id === 'revHold').processed === false && T.purchase.length === 0);
  T.licenseRevenue = T.licenseRevenue.filter((x) => x.id !== 'revHold');

  r = await dist({ month: label, confirmPoolCents: poolWant });
  ok('distribute: works', r.s === 200 && r.j.data.distributed === true && r.j.data.artists === 2 && r.j.data.poolCents === poolWant);
  const credits = T.purchase.filter((p) => p.kind === 'license_pool');
  ok('credits add up to exactly the pool', credits.reduce((n, p) => n + p.creatorShareCents, 0) === poolWant);
  ok('credits are paid, unclaimed, and carry no platform share', credits.every((p) => p.status === 'paid' && p.payoutId === null && p.platformShareCents === 0 && p.paidAt instanceof Date && p.creatorShareCents === p.amountCents));
  ok('the big credit is flagged for review (over $200)', credits.every((p) => p.flagged === (p.creatorShareCents > 20000)) && credits.some((p) => p.flagged));
  ok('revenue marked as shared', T.licenseRevenue.every((x) => x.processed === true));
  ok('distribution record', T.revenueDistribution.length === 1 && T.revenueDistribution[0].artistPool === poolWant && T.revenueDistribution[0].platformOps === total - poolWant && T.revenueDistribution[0].distributed === true && T.revenueDistribution[0].ismFund === 0);
  ok('audit trail', T.auditEvent.some((e) => e.action === 'licensing.distributed' && e.actorId === ADMIN));
  ok('owner was told', alerts.some((a) => /pool of/.test(a)));
  ok('a second run is refused', (await dist({ month: label, confirmPoolCents: poolWant })).s === 409 && T.purchase.filter((p) => p.kind === 'license_pool').length === 2);
  ok('preview now says already shared', (await get(bb, '/pay/licensing/preview?month=' + label, ADMIN, 'ADMIN')).j.data.alreadyShared === true);

  // a month with money but no licensed tracks pays nobody and carries forward
  T.licenseRevenue.push({ id: 'rev3', amount: 9900, billingMonth: prev2, processed: false });
  const before = T.purchase.length;
  const month2 = common.monthLabel(prev2);
  r = await dist({ month: month2, confirmPoolCents: 6930 });
  ok('no licensed tracks: nobody paid, nothing lost', r.s === 200 && r.j.data.distributed === false && T.purchase.length === before && T.licenseRevenue.find((x) => x.id === 'rev3').processed === false);

  // earlier unshared money joins a later month
  seedDl('h1', 'tC0', 'artistCC3'); T.licenseDownload[T.licenseDownload.length - 1].month = thisMonth;
  const nextMonth = addMonths(thisMonth, 1);
  T.licenseRevenue.push({ id: 'rev4', amount: 9900, billingMonth: thisMonth, processed: false });
  // the "current" month is not finished, so test the carry-forward with a finished one: move the download to prev2's month
  T.licenseDownload[T.licenseDownload.length - 1].month = prev2;
  const pv2 = (await get(bb, '/pay/licensing/preview?month=' + month2, ADMIN, 'ADMIN')).j.data;
  ok('carry-forward: only revenue up to that month counts', pv2.totalPaidCents === 9900 && pv2.poolCents === 6930);
  r = await dist({ month: month2, confirmPoolCents: 6930 });
  ok('carry-forward: shared once there is a licensed track', r.s === 200 && r.j.data.distributed === true && T.purchase.some((p) => p.kind === 'license_pool' && p.creatorId === 'artistCC3' && p.creatorShareCents === 6930));
  ok('revenue of a later month is untouched', T.licenseRevenue.find((x) => x.id === 'rev4').processed === false);

  // two admins at once: the money is shared only once
  const prev3 = addMonths(thisMonth, -5); const m3 = common.monthLabel(prev3);
  T.licenseRevenue.push({ id: 'rev5', amount: 20000, billingMonth: prev3, processed: false });
  T.licenseDownload.push({ id: 'dz', houseUserId: 'h9', trackId: 'tZ', artistUserId: 'artistDD4', month: prev3, downloadCount: 1, createdAt: new Date() });
  const both = await Promise.all([dist({ month: m3, confirmPoolCents: 14000 }), dist({ month: m3, confirmPoolCents: 14000 })]);
  ok('double click: shared exactly once', T.purchase.filter((p) => p.creatorId === 'artistDD4').length === 1 && T.purchase.filter((p) => p.creatorId === 'artistDD4')[0].creatorShareCents === 14000);
  ok('double click: the other got a clear refusal', both.filter((x) => x.s === 200).length >= 1 && both.every((x) => [200, 409].includes(x.s)));

  // revenue changes under the admin's feet (another run claims one payment): nothing is shared, nothing is stuck
  const prev4 = addMonths(thisMonth, -6); const m4 = common.monthLabel(prev4);
  T.licenseRevenue.push({ id: 'rev6', amount: 10000, billingMonth: prev4, processed: false }, { id: 'rev7', amount: 10000, billingMonth: prev4, processed: false });
  T.licenseDownload.push({ id: 'dy', houseUserId: 'h9', trackId: 'tY', artistUserId: 'artistEE5', month: prev4, downloadCount: 1, createdAt: new Date() });
  const realUM = prismaFake.licenseRevenue.updateMany; let tripped = false;
  prismaFake.licenseRevenue.updateMany = async (a) => { if (!tripped && a.data && a.data.processed === true) { tripped = true; T.licenseRevenue.find((x) => x.id === 'rev6').processed = true; } return realUM(a); };
  const purchasesBefore = T.purchase.length;
  r = await dist({ month: m4, confirmPoolCents: 14000 });
  prismaFake.licenseRevenue.updateMany = realUM;
  ok('changed underneath: refused', r.s === 409);
  ok('changed underneath: nobody paid', T.purchase.length === purchasesBefore);
  ok('changed underneath: unclaimed money is put back', T.licenseRevenue.find((x) => x.id === 'rev7').processed === false);

  sA.close(); sB.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('licensing fails=', fails);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
