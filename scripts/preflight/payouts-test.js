// Stripe Connect payouts against an in-memory database and a fake Stripe.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.FRONTEND_URL = 'https://site.test'; process.env.NODE_ENV = 'test';
const Module = require('module');
const T = { track: [], user: [], purchase: [], syncLicense: [], payoutAccount: [], payout: [], auditEvent: [] };
let seq = 0;
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v === null) return row[k] == null;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('in' in v) return v.in.includes(row[k]);
    if ('not' in v) return v.not === null ? row[k] != null : row[k] !== v.not;
    return true;
  }
  return row[k] === v;
});
const table = (n) => ({
  findUnique: async ({ where }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); return r ? { ...r } : null; },
  findMany: async ({ where, orderBy, take } = {}) => { let o = T[n].filter((r) => matches(r, where)); if (orderBy) o = [...o].reverse(); if (take) o = o.slice(0, take); return o.map((r) => ({ ...r })); },
  create: async ({ data }) => { if (n === 'payoutAccount' && T[n].some((x) => x.userId === data.userId)) throw new Error('unique'); const r = { id: 'id' + String(++seq).padStart(8, '0'), createdAt: new Date(), ...data }; T[n].push(r); return { ...r }; },
  update: async ({ where, data }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); Object.assign(r, data); return { ...r }; },
  updateMany: async ({ where, data }) => { const rs = T[n].filter((r) => matches(r, where)); rs.forEach((r) => Object.assign(r, data)); return { count: rs.length }; },
});
const prismaFake = {}; for (const n of Object.keys(T)) prismaFake[n] = table(n);
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: prismaFake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/payment-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'), jwt = req2('jsonwebtoken');
const po = require(path.join(ROOT, 'services/payment-service/dist/payouts'));

const alerts = [];
req2('@mhc/common').__setAlertTransport(async (to, subject) => { alerts.push(subject); });
process.env.ALERT_EMAIL_TO = 'ops@example.com';
const calls = { accountsCreate: [], links: [], transfers: [] };
let payoutsEnabled = false, failTransfer = false;
const fakeStripe = {
  accounts: {
    create: async (a) => { calls.accountsCreate.push(a); return { id: 'acct_' + calls.accountsCreate.length }; },
    del: async () => ({}),
    retrieve: async (id) => ({ id, details_submitted: payoutsEnabled, charges_enabled: payoutsEnabled, payouts_enabled: payoutsEnabled, country: 'US' }),
  },
  accountLinks: { create: async (a) => { calls.links.push(a); return { url: 'https://connect.stripe.test/onboard' }; } },
  transfers: { create: async (a, o) => { await new Promise((r) => setTimeout(r, 15)); if (failTransfer) throw new Error('insufficient funds'); calls.transfers.push({ a, o }); return { id: 'tr_' + calls.transfers.length }; } },
};
const app = express(); app.use(express.json()); app.use('/p', po.createPayoutRouter(fakeStripe));
const appNo = express(); appNo.use(express.json()); appNo.use('/p', po.createPayoutRouter(null));
const tok = (id, role = 'USER') => jwt.sign({ userId: id, email: id + '@x.com', role }, 'preflight');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const DAY = 86400000;
const s1 = app.listen(0), s2 = appNo.listen(0);
(async () => {
  const b1 = 'http://127.0.0.1:' + s1.address().port;
  const call = async (m, u, who, body, base = b1) => { const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + tok(...[].concat(who)) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  T.user.push({ id: 'artist01', email: 'a@x.com' }, { id: 'other001', email: 'o@x.com' });
  T.track.push({ id: 'track0001', userId: 'artist01' });
  const sale = (cents, daysAgo, extra = {}) => T.purchase.push({ id: 'pu' + String(++seq).padStart(6, '0'), buyerId: 'buyer001', creatorId: 'artist01', creatorShareCents: cents, status: 'paid', paidAt: new Date(Date.now() - daysAgo * DAY), payoutId: null, ...extra });

  // onboarding
  ok('onboarding needs login', (await call('POST', '/p/payouts/onboarding', null, {})).s === 401);
  ok('onboarding refused without Stripe', (await call('POST', '/p/payouts/onboarding', 'artist01', {}, 'http://127.0.0.1:' + s2.address().port)).s === 503);
  let r = await call('POST', '/p/payouts/onboarding', 'artist01', { destination: 'acct_evil', country: 'XX' });
  ok('onboarding returns Stripe link', r.s === 200 && r.j.data.url.startsWith('https://connect.stripe.test'));
  ok('express account created for this user only', calls.accountsCreate.length === 1 && calls.accountsCreate[0].type === 'express' && calls.accountsCreate[0].metadata.userId === 'artist01');
  ok('browser cannot set the account', T.payoutAccount[0].stripeAccountId === 'acct_1');
  ok('return urls are ours', calls.links[0].return_url === 'https://site.test/payouts?done=1' && calls.links[0].refresh_url.startsWith('https://site.test/'));
  await call('POST', '/p/payouts/onboarding', 'artist01', {});
  ok('second click reuses the account', calls.accountsCreate.length === 1 && T.payoutAccount.length === 1);

  // balance and hold
  sale(1500, 20); sale(700, 20); sale(900, 3); sale(400, 30, { status: 'refunded' }); sale(5000, 20, { creatorId: 'other001' });
  T.syncLicense.push({ id: 'sy000001', trackId: 'track0001', creatorShareCents: 3000, status: 'paid', paidAt: new Date(Date.now() - 20 * DAY), payoutId: null });
  r = await call('GET', '/p/payouts/status', 'artist01');
  ok('available counts old paid sales + sync license', r.j.data.availableCents === 5200);
  ok('recent sale is held', r.j.data.heldCents === 900);
  ok('refunded and others excluded', r.j.data.availableCents + r.j.data.heldCents === 6100);
  ok('status says not enabled', r.j.data.account.payoutsEnabled === false);
  ok('status needs login', (await call('GET', '/p/payouts/status', null)).s === 401);

  // running payouts
  ok('run needs login', (await call('POST', '/p/payouts/run', null, {})).s === 401);
  ok('run refused for normal user', (await call('POST', '/p/payouts/run', 'artist01', {})).s === 403);
  ok('run refused for creator even for self', (await call('POST', '/p/payouts/run', 'artist01', { userId: 'artist01' })).s === 403);
  ok('bad userId refused', (await call('POST', '/p/payouts/run', ['adm1', 'ADMIN'], { userId: '../x' })).s === 400);
  r = await call('POST', '/p/payouts/run', ['adm1', 'ADMIN'], {});
  ok('no payout until onboarding done', r.s === 200 && r.j.data.results.artist01.status === 'skipped' && calls.transfers.length === 0);
  payoutsEnabled = true; failTransfer = true;
  r = await call('POST', '/p/payouts/run', ['adm1', 'ADMIN'], {});
  ok('failed transfer reported', r.j.data.results.artist01.status === 'failed');
  ok('failed transfer releases the items', T.purchase.every((p) => p.payoutId === null) && T.syncLicense[0].payoutId === null);
  ok('failed payout raised an alert', alerts.some((a) => /payout to an artist FAILED/.test(a)));
  ok('failed payout recorded', T.payout.length === 1 && T.payout[0].status === 'failed');
  failTransfer = false;
  // two runs at the same moment must pay once
  const [a, b] = await Promise.all([call('POST', '/p/payouts/run', ['adm1', 'ADMIN'], {}), call('POST', '/p/payouts/run', ['adm2', 'ADMIN'], {})]);
  ok('exactly one transfer for concurrent runs', calls.transfers.length === 1);
  const t = calls.transfers[0];
  ok('transfer amount is eligible total', t.a.amount === 5200 && t.a.currency === 'usd');
  ok('transfer goes to the creator account', t.a.destination === 'acct_1');
  ok('transfer is idempotent', /^payout_/.test(t.o.idempotencyKey));
  const paidRows = T.payout.filter((p) => p.status === 'paid');
  ok('one paid payout row', paidRows.length === 1 && paidRows[0].amountCents === 5200 && paidRows[0].stripeTransferId === 'tr_1');
  ok('held sale not paid', T.purchase.find((p) => p.creatorShareCents === 900).payoutId === null);
  ok('other creator untouched', T.purchase.find((p) => p.creatorId === 'other001').payoutId === null);
  ok('refunded sale untouched', T.purchase.find((p) => p.status === 'refunded').payoutId === null);
  r = await call('POST', '/p/payouts/run', ['adm1', 'ADMIN'], {});
  ok('run again pays nothing', calls.transfers.length === 1 && r.j.data.results.artist01.status === 'skipped');
  // below minimum
  sale(300, 20);
  r = await call('POST', '/p/payouts/run', ['adm1', 'ADMIN'], {});
  ok('below minimum waits', r.j.data.results.artist01.reason === 'below minimum' && calls.transfers.length === 1);
  r = await call('GET', '/p/payouts/history', 'artist01');
  ok('history lists payouts', r.j.data.payouts.length === 2);
  ok('history is private', (await call('GET', '/p/payouts/history', 'other001')).j.data.payouts.length === 0);
  // true same-instant race: both calls read the balance before either claims
  sale(2500, 25);
  const before = calls.transfers.length;
  const race = await Promise.all([po.executePayout(fakeStripe, 'artist01', 'adm1'), po.executePayout(fakeStripe, 'artist01', 'adm2')]);
  ok('same-instant race pays once', calls.transfers.length === before + 1);
  ok('same-instant race: loser did not pay', race.filter((x) => x.status === 'paid').length === 1);
  ok('same-instant race: no item claimed twice', new Set(T.purchase.filter((p) => p.payoutId).map((p) => p.id)).size === T.purchase.filter((p) => p.payoutId).length);
  ok('same-instant race: loser claim released', T.payout.every((p) => p.status !== 'pending') && T.purchase.filter((p) => p.payoutId).every((p) => T.payout.find((q) => q.id === p.payoutId && q.status === 'paid')));
  // refund after payout shows up for review
  T.purchase.find((p) => p.creatorShareCents === 1500).status = 'refunded';
  r = await call('GET', '/p/payouts/clawbacks', ['adm1', 'ADMIN']);
  ok('clawback list shows refunded paid-out sale', r.j.data.items.some((i) => i.creatorShareCents === 1500));
  ok('clawback list is admin only', (await call('GET', '/p/payouts/clawbacks', 'artist01')).s === 403);
  // webhook sync
  await po.handleAccountUpdated({ id: 'acct_1', details_submitted: true, charges_enabled: true, payouts_enabled: false, country: 'US' });
  ok('account.updated syncs', T.payoutAccount[0].payoutsEnabled === false && T.payoutAccount[0].detailsSubmitted === true);
  await po.handleAccountUpdated({ id: 'acct_unknown', payouts_enabled: true });
  ok('unknown account ignored', T.payoutAccount.length === 1);
  const acts = T.auditEvent.map((e) => e.action);
  ok('audit trail written', ['payout.account_created', 'payout.claimed', 'payout.paid', 'payout.failed', 'payout.run'].every((a) => acts.includes(a)));
  console.log('payouts fails=', fails);
  process.exit(fails ? 1 : 0);
})();
