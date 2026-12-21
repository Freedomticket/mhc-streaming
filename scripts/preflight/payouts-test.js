// Stripe Connect payouts against an in-memory database and a fake Stripe.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.FRONTEND_URL = 'https://site.test'; process.env.NODE_ENV = 'test'; process.env.PAYOUT_WRITE_LIMIT = '1000';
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
  T.user.push({ id: 'artist01', email: 'a@x.com', username: 'artistone', displayName: 'Artist One' }, { id: 'other001', email: 'o@x.com' });
  T.track.push({ id: 'track0001', userId: 'artist01' });
  const sale = (cents, daysAgo, extra = {}) => { const row = { id: 'pu' + String(++seq).padStart(6, '0'), buyerId: 'buyer001', creatorId: 'artist01', amountCents: cents, creatorShareCents: cents, status: 'paid', paidAt: new Date(Date.now() - daysAgo * DAY), payoutId: null, flagged: false, ...extra }; T.purchase.push(row); return row; };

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
  T.syncLicense.push({ id: 'sy000001', trackId: 'track0001', amountCents: 3000, creatorShareCents: 3000, status: 'paid', paidAt: new Date(Date.now() - 20 * DAY), payoutId: null, flagged: false });
  r = await call('GET', '/p/payouts/status', 'artist01');
  ok('available counts old paid sales + sync license', r.j.data.availableCents === 5200);
  ok('recent sale is held', r.j.data.heldCents === 900);
  ok('refunded and others excluded', r.j.data.availableCents + r.j.data.heldCents === 6100);
  ok('status says not enabled', r.j.data.account.payoutsEnabled === false);
  ok('status needs login', (await call('GET', '/p/payouts/status', null)).s === 401);

  const ADM = ['adm1', 'ADMIN'], ADM2 = ['adm2', 'ADMIN'];
  const run = (who = ADM, body = {}) => call('POST', '/p/payouts/run', who, body);
  const approve = (id, who = ADM, body = {}) => call('POST', '/p/payouts/' + id + '/approve', who, body);
  const resetItems = () => { T.purchase.forEach((x) => { x.payoutId = null; }); T.syncLicense.forEach((x) => { x.payoutId = null; }); };

  // auth on every admin route
  ok('run needs login', (await call('POST', '/p/payouts/run', null, {})).s === 401);
  ok('run refused for normal user', (await call('POST', '/p/payouts/run', 'artist01', {})).s === 403);
  ok('creator cannot run for self', (await call('POST', '/p/payouts/run', 'artist01', { userId: 'artist01' })).s === 403);
  ok('approve refused for normal user', (await call('POST', '/p/payouts/idxxxxxxxx/approve', 'artist01', {})).s === 403);
  ok('cancel refused for normal user', (await call('POST', '/p/payouts/idxxxxxxxx/cancel', 'artist01', {})).s === 403);
  ok('pending list admin only', (await call('GET', '/p/payouts/pending', 'artist01')).s === 403);
  ok('flagged list admin only', (await call('GET', '/p/payouts/flagged', 'artist01')).s === 403);
  ok('clear flag admin only', (await call('POST', '/p/payouts/flagged/clear', 'artist01', { kind: 'purchase', id: 'abcdefgh1' })).s === 403);
  ok('bad userId refused', (await run(ADM, { userId: '../x' })).s === 400);
  ok('bad payout id refused', (await approve('bad!id')).s === 400);

  // before onboarding is complete
  r = await run();
  ok('no proposal until onboarding done', r.s === 200 && r.j.data.results.artist01.status === 'skipped' && T.payout.length === 0);
  payoutsEnabled = true;

  // a run only PROPOSES
  r = await run();
  const prop = r.j.data.results.artist01;
  ok('run proposes', prop.status === 'proposed' && prop.amountCents === 5200);
  ok('run moves no money', calls.transfers.length === 0);
  ok('proposal waits for approval', T.payout[0].status === 'awaiting_approval' && T.payout[0].proposedBy === 'adm1');
  ok('items are reserved', T.purchase.filter((p) => p.payoutId === prop.payoutId).length === 2 && T.syncLicense[0].payoutId === prop.payoutId);
  ok('proposal raised an alert', alerts.some((a) => /waiting for your approval/.test(a)));
  r = await run();
  ok('running again does not duplicate', T.payout.length === 1 && r.j.data.results.artist01.status === 'skipped');
  ok('pending list shows it', (await call('GET', '/p/payouts/pending', ADM)).j.data.payouts.length === 1);
  { const pj = (await call('GET', '/p/payouts/pending', ADM)).j.data; const pr = pj.payouts[0];
    ok('pending shows WHO is being paid (name and email)', pr.artistName === 'Artist One' && pr.artistEmail === 'a@x.com');
    ok('pending shows room under the 24-hour limit', pj.dailyCapCents > 0 && pj.dailyLeftCents <= pj.dailyCapCents && pj.dailyLeftCents >= 0); }
  r = await call('GET', '/p/payouts/status', 'artist01');
  ok('artist sees awaiting approval', r.j.data.awaitingApprovalCents === 5200 && r.j.data.availableCents === 0);

  // approval: failure first
  failTransfer = true;
  r = await approve(prop.payoutId);
  ok('failed transfer reported', r.s === 502);
  ok('failed transfer releases items', T.purchase.every((p) => p.payoutId === null) && T.syncLicense[0].payoutId === null);
  ok('failed payout recorded', T.payout[0].status === 'failed');
  ok('failed payout raised an alert', alerts.some((a) => /payout to an artist FAILED/.test(a)));
  failTransfer = false;
  ok('failed payout cannot be approved again', (await approve(prop.payoutId)).s === 409);

  // propose again, then approve twice at the same instant
  r = await run(); const p2 = r.j.data.results.artist01.payoutId;
  const [x, y] = await Promise.all([po.approvePayout(fakeStripe, p2, 'adm1', undefined), po.approvePayout(fakeStripe, p2, 'adm2', undefined)]);
  ok('double approval pays once', calls.transfers.length === 1);
  ok('exactly one approval wins', [x, y].filter((q) => q.status === 'paid').length === 1);
  const t = calls.transfers[0];
  ok('transfer amount and destination', t.a.amount === 5200 && t.a.currency === 'usd' && t.a.destination === 'acct_1');
  ok('transfer is idempotent', t.o.idempotencyKey === 'payout_' + p2);
  ok('approval is recorded', T.payout.find((q) => q.id === p2).approvedBy && T.payout.find((q) => q.id === p2).status === 'paid');
  ok('held, refunded, other-creator sales untouched', T.purchase.find((q) => q.creatorShareCents === 900).payoutId === null && T.purchase.find((q) => q.status === 'refunded').payoutId === null && T.purchase.find((q) => q.creatorId === 'other001').payoutId === null);
  r = await run();
  ok('nothing left to propose', r.j.data.results.artist01.status === 'skipped' && calls.transfers.length === 1);

  // below minimum
  sale(300, 20);
  ok('below minimum waits', (await run()).j.data.results.artist01.reason === 'below minimum');

  // cancel
  sale(1500, 20);
  r = await run(); const p3 = r.j.data.results.artist01.payoutId;
  ok('cancel works', (await call('POST', '/p/payouts/' + p3 + '/cancel', ADM, {})).s === 200 && T.payout.find((q) => q.id === p3).status === 'cancelled');
  ok('cancel releases items', T.purchase.every((q) => q.payoutId === null || T.payout.find((z) => z.id === q.payoutId).status === 'paid'));
  ok('cancelled cannot be approved', (await approve(p3)).s === 409);

  // refund between proposal and approval cancels the payout
  r = await run(); const p4 = r.j.data.results.artist01.payoutId;
  T.purchase.find((q) => q.payoutId === p4).status = 'refunded';
  r = await approve(p4);
  ok('refund after proposal blocks approval', r.s === 409 && T.payout.find((q) => q.id === p4).status === 'cancelled' && calls.transfers.length === 1);

  // large sales are flagged and kept out of payouts until cleared
  const small = sale(5000, 20), big = sale(25000, 20);
  ok('flag line: exactly $200 is not flagged', (await po.flagIfLarge('purchase', small.id, 20000)) === false && small.flagged === false);
  ok('flag line: over $200 is flagged', (await po.flagIfLarge('purchase', big.id, 20001)) === true && big.flagged === true);
  ok('large sale raised an alert', alerts.some((a) => /came in \(over \$200\)/.test(a)));
  r = await call('GET', '/p/payouts/status', 'artist01');
  ok('flagged amount shown, not payable', r.j.data.flaggedCents === 25000);
  ok('flagged list shows it', (await call('GET', '/p/payouts/flagged', ADM)).j.data.items.some((i) => i.id === big.id));
  ok('flagged list shows WHO the sale belongs to', (await call('GET', '/p/payouts/flagged', ADM)).j.data.items.some((i) => i.id === big.id && i.artistName === 'Artist One' && i.artistEmail === 'a@x.com'));
  r = await run(); const p5 = r.j.data.results.artist01;
  ok('flagged sale left out of the proposal', big.payoutId === null && p5.amountCents < 25000);
  await call('POST', '/p/payouts/' + p5.payoutId + '/cancel', ADM, {});
  ok('clear flag rejects bad input', (await call('POST', '/p/payouts/flagged/clear', ADM, { kind: 'nope', id: big.id })).s === 400);
  ok('clear flag works', (await call('POST', '/p/payouts/flagged/clear', ADM, { kind: 'purchase', id: big.id })).s === 200 && big.flagged === false);

  // $200 or more needs the exact amount typed
  r = await run(); const p6 = r.j.data.results.artist01;
  ok('large payout proposed', p6.status === 'proposed' && p6.amountCents >= 20000);
  const beforeT = calls.transfers.length;
  ok('large payout needs the amount', (await approve(p6.payoutId)).s === 409 && calls.transfers.length === beforeT);
  ok('wrong amount refused', (await approve(p6.payoutId, ADM, { confirmAmountCents: p6.amountCents - 1 })).s === 409 && calls.transfers.length === beforeT);
  ok('amount as text refused', (await approve(p6.payoutId, ADM, { confirmAmountCents: String(p6.amountCents) })).s === 409);
  ok('exact amount approves', (await approve(p6.payoutId, ADM, { confirmAmountCents: p6.amountCents })).s === 200 && calls.transfers.length === beforeT + 1);

  // 24-hour cap
  const huge = sale(95000, 25);
  r = await run(); const p7 = r.j.data.results.artist01;
  r = await approve(p7.payoutId, ADM, { confirmAmountCents: p7.amountCents });
  ok('24-hour cap stops the payout', r.s === 409 && /24-hour/.test(r.j.error.message) && alerts.some((a) => /24-hour limit/.test(a)));
  ok('capped payout stays waiting', T.payout.find((q) => q.id === p7.payoutId).status === 'awaiting_approval');
  await call('POST', '/p/payouts/' + p7.payoutId + '/cancel', ADM, {});

  huge.status = 'refunded'; // drop it so the next proposal is small
  // second admin option
  process.env.PAYOUT_REQUIRE_SECOND_ADMIN = 'true';
  sale(2000, 25);
  r = await run(ADM); const p8 = r.j.data.results.artist01;
  ok('proposer cannot approve own payout', (await approve(p8.payoutId, ADM)).s === 403);
  ok('another admin can', (await approve(p8.payoutId, ADM2)).s === 200);
  delete process.env.PAYOUT_REQUIRE_SECOND_ADMIN;
  // safety hold: a frozen artist is never paid, whether proposed before or after the freeze
  sale(2000, 25);
  r = await run(ADM); const p9 = r.j.data.results.artist01;
  ok('proposed before the freeze', p9.status === 'proposed');
  T.user.find((u) => u.id === 'artist01').safetyHold = true;
  const beforeH = calls.transfers.length;
  r = await approve(p9.payoutId, ADM);
  ok('frozen artist cannot be paid even if already proposed', r.s >= 400 && calls.transfers.length === beforeH && T.payout.find((x) => x.id === p9.payoutId).status === 'awaiting_approval');
  sale(2000, 25);
  r = await run(ADM);
  ok('frozen artist is not proposed new payouts', r.j.data.results.artist01.status === 'skipped' && /safety/i.test(r.j.data.results.artist01.reason || ''));
  T.user.find((u) => u.id === 'artist01').safetyHold = false;
  ok('released artist can be paid', (await approve(p9.payoutId, ADM)).s === 200 && calls.transfers.length === beforeH + 1);

  // history and privacy
  r = await call('GET', '/p/payouts/history', 'artist01');
  ok('history lists payouts', r.j.data.payouts.length >= 3);
  ok('history is private', (await call('GET', '/p/payouts/history', 'other001')).j.data.payouts.length === 0);
  // refund after payout shows up for review
  const paidOne = T.purchase.find((q) => q.payoutId && T.payout.find((z) => z.id === q.payoutId).status === 'paid');
  paidOne.status = 'refunded';
  ok('clawback list shows refunded paid-out sale', (await call('GET', '/p/payouts/clawbacks', ADM)).j.data.items.some((i) => i.id === paidOne.id));
  ok('clawback list is admin only', (await call('GET', '/p/payouts/clawbacks', 'artist01')).s === 403);
  // webhook sync
  await po.handleAccountUpdated({ id: 'acct_1', details_submitted: true, charges_enabled: true, payouts_enabled: false, country: 'US' });
  ok('account.updated syncs', T.payoutAccount[0].payoutsEnabled === false && T.payoutAccount[0].detailsSubmitted === true);
  await po.handleAccountUpdated({ id: 'acct_unknown', payouts_enabled: true });
  ok('unknown account ignored', T.payoutAccount.length === 1);
  const acts = T.auditEvent.map((e) => e.action);
  ok('audit trail written', ['payout.account_created', 'payout.proposed', 'payout.approved', 'payout.paid', 'payout.failed', 'payout.cancelled', 'payout.cancelled_changed', 'sale.flagged', 'sale.flag_cleared', 'payout.run'].every((a) => acts.includes(a)));
  console.log('payouts fails=', fails);
  process.exit(fails ? 1 : 0);
})();
