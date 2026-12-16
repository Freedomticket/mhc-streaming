// Fan support: tips, artist subscriptions, invoices, refunds, flags, cancel, against an in-memory database.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.FRONTEND_URL = 'https://site.test'; process.env.NODE_ENV = 'test';
const Module = require('module');
const T = { user: [], payoutAccount: [], purchase: [], fanSubscription: [], track: [], album: [], auditEvent: [] };
let seq = 0;
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) { if ('in' in v) return v.in.includes(row[k]); if ('not' in v) return row[k] !== v.not; return true; }
  return row[k] === v;
});
const uniq = { purchase: ['stripeSessionId', 'stripeInvoiceId'], fanSubscription: ['stripeSubscriptionId'] };
const table = (n) => ({
  findUnique: async ({ where }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); return r ? { ...r } : null; },
  findFirst: async ({ where }) => { const r = T[n].find((x) => matches(x, where)); return r ? { ...r } : null; },
  findMany: async ({ where, take } = {}) => { let o = T[n].filter((r) => matches(r, where)); if (take) o = o.slice(0, take); return o.map((r) => ({ ...r })); },
  count: async ({ where } = {}) => T[n].filter((r) => matches(r, where)).length,
  create: async ({ data }) => {
    for (const k of uniq[n] || []) if (data[k] != null && T[n].some((x) => x[k] === data[k])) { const e = new Error('unique'); e.code = 'P2002'; throw e; }
    const r = { id: 'id' + String(++seq).padStart(8, '0'), createdAt: new Date(), ...(n === 'purchase' ? { status: 'pending', currency: 'usd', flagged: false, payoutId: null, kind: 'sale' } : {}), ...data }; T[n].push(r); return { ...r };
  },
  update: async ({ where, data }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); Object.assign(r, data); return { ...r }; },
  updateMany: async ({ where, data }) => { const rs = T[n].filter((r) => matches(r, where)); rs.forEach((r) => Object.assign(r, data)); return { count: rs.length }; },
});
const prismaFake = { user: table('user'), payoutAccount: table('payoutAccount'), purchase: table('purchase'), fanSubscription: table('fanSubscription'), track: table('track'), album: table('album'), auditEvent: table('auditEvent'), $transaction: async (fn) => fn(prismaFake) };
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: prismaFake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/payment-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'), jwt = req2('jsonwebtoken');
const common = req2('@mhc/common');
const sup = require(path.join(ROOT, 'services/payment-service/dist/support'));
const pur = require(path.join(ROOT, 'services/payment-service/dist/purchases'));
const alerts = [];
common.__setAlertTransport(async (to, subject) => { alerts.push(subject); });
process.env.ALERT_EMAIL_TO = 'ops@example.com';
const sessions = []; const updates = [];
const subs = {};
const fakeStripe = {
  checkout: { sessions: { create: async (a) => { sessions.push(a); return { id: 'cs_' + sessions.length, url: 'https://stripe.test/pay' }; } } },
  subscriptions: { retrieve: async (id) => subs[id], update: async (id, a) => { updates.push([id, a]); return {}; } },
};
const app = express(); app.use(express.json()); app.use('/pay', sup.createSupportRouter(fakeStripe), pur.createPurchaseRouter(fakeStripe));
const app2 = express(); app2.use(express.json()); app2.use('/pay', sup.createSupportRouter(null));
const tok = (id) => jwt.sign({ userId: id, email: id + '@x.com', role: 'USER' }, 'preflight');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const s1 = app.listen(0), s2 = app2.listen(0);
(async () => {
  const b1 = 'http://127.0.0.1:' + s1.address().port, b2 = 'http://127.0.0.1:' + s2.address().port;
  const call = async (base, m, u, who, body) => { const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + tok(who) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  const A = (m, u, who, body) => call(b1, m, u, who, body);
  T.user.push({ id: 'artist01' }, { id: 'fan00001' }, { id: 'fan00002' }, { id: 'noacct01' }, { id: 'pending1' });
  T.payoutAccount.push({ userId: 'artist01', payoutsEnabled: true }, { userId: 'pending1', payoutsEnabled: false });

  // public info
  let r = await A('GET', '/pay/support/artist/artist01', null);
  ok('public terms', r.s === 200 && r.j.data.canReceive === true && r.j.data.minTipCents === 500 && r.j.data.tiersCents.join() === '500,1000,2000');
  ok('artist without payouts cannot receive', (await A('GET', '/pay/support/artist/pending1', null)).j.data.canReceive === false);
  ok('bad artist id refused', (await A('GET', '/pay/support/artist/bad!id', null)).s === 400);

  // tips
  const tip = (who, body) => A('POST', '/pay/support/tip', who, body);
  ok('tip needs login', (await tip(null, { artistId: 'artist01', amountCents: 1000 })).s === 401);
  ok('tip below minimum', (await tip('fan00001', { artistId: 'artist01', amountCents: 499 })).s === 400);
  ok('tip above maximum', (await tip('fan00001', { artistId: 'artist01', amountCents: 50001 })).s === 400);
  ok('tip string refused', (await tip('fan00001', { artistId: 'artist01', amountCents: '1000' })).s === 400);
  ok('tip float refused', (await tip('fan00001', { artistId: 'artist01', amountCents: 1000.5 })).s === 400);
  ok('tip bad artist id', (await tip('fan00001', { artistId: '../x', amountCents: 1000 })).s === 400);
  ok('cannot tip yourself', (await tip('artist01', { artistId: 'artist01', amountCents: 1000 })).s === 403);
  ok('artist with no account', (await tip('fan00001', { artistId: 'noacct01', amountCents: 1000 })).s === 404);
  ok('artist with payouts off', (await tip('fan00001', { artistId: 'pending1', amountCents: 1000 })).s === 404);
  ok('no stripe in any mode: 503', (await call(b2, 'POST', '/pay/support/tip', 'fan00001', { artistId: 'artist01', amountCents: 1000 })).s === 503);
  ok('nothing created by refusals', T.purchase.length === 0 && sessions.length === 0);
  r = await tip('fan00001', { artistId: 'artist01', amountCents: 1000 });
  const p1 = T.purchase[0];
  ok('tip session created', r.s === 200 && sessions.length === 1 && sessions[0].mode === 'payment' && sessions[0].line_items[0].price_data.unit_amount === 1000);
  ok('tip split covers fee, reserve and profit', p1 && p1.kind === 'tip' && p1.creatorShareCents === 825 && p1.platformShareCents === 175 && p1.creatorId === 'artist01' && p1.buyerId === 'fan00001' && p1.status === 'pending');
  ok('tip not paid until Stripe says so', p1.status === 'pending');
  ok('mismatch not granted', (await pur.handlePurchasePaid({ id: 'cs_x', payment_status: 'paid', amount_total: 100, currency: 'usd', metadata: { purchaseId: p1.id }, payment_intent: 'pi_t1' })) === 'mismatch' && p1.status === 'pending' && alerts.some((a) => /payment_mismatch|did not match/i.test(a)));
  ok('unpaid session ignored', (await pur.handlePurchasePaid({ id: 'cs_x', payment_status: 'unpaid', amount_total: 1000, currency: 'usd', metadata: { purchaseId: p1.id } })) === 'ignored');
  ok('exact paid tip recorded', (await pur.handlePurchasePaid({ id: 'cs_t1', payment_status: 'paid', amount_total: 1000, currency: 'usd', metadata: { purchaseId: p1.id }, payment_intent: 'pi_t1' })) === 'paid' && p1.status === 'paid');
  ok('replayed webhook harmless', (await pur.handlePurchasePaid({ id: 'cs_t1', payment_status: 'paid', amount_total: 1000, currency: 'usd', metadata: { purchaseId: p1.id }, payment_intent: 'pi_t1' })) === 'ignored');
  ok('small tip not flagged', p1.flagged === false);
  r = await tip('fan00002', { artistId: 'artist01', amountCents: 25000 });
  const big = T.purchase[1];
  await pur.handlePurchasePaid({ id: 'cs_t2', payment_status: 'paid', amount_total: 25000, currency: 'usd', metadata: { purchaseId: big.id }, payment_intent: 'pi_t2' });
  ok('tip over $200 flagged and held', big.flagged === true && T.auditEvent.some((e) => e.action === 'sale.flagged'));
  await pur.handlePurchaseRefunded({ payment_intent: 'pi_t2', refunded: true });
  ok('refunded tip marked refunded', big.status === 'refunded');

  // my purchases list excludes tips
  r = await A('GET', '/pay/purchases/mine', 'fan00001');
  ok('tips are not "owned downloads"', r.s === 200 && r.j.data.purchases.length === 0);

  // subscribe
  const sub = (who, body) => A('POST', '/pay/support/subscribe', who, body);
  ok('subscribe needs login', (await sub(null, { artistId: 'artist01', tierCents: 500 })).s === 401);
  ok('tier must be listed', (await sub('fan00001', { artistId: 'artist01', tierCents: 100 })).s === 400);
  ok('tier string refused', (await sub('fan00001', { artistId: 'artist01', tierCents: '500' })).s === 400);
  ok('cannot subscribe to self', (await sub('artist01', { artistId: 'artist01', tierCents: 500 })).s === 403);
  ok('artist without payouts', (await sub('fan00001', { artistId: 'pending1', tierCents: 500 })).s === 404);
  ok('subscribe no stripe: 503', (await call(b2, 'POST', '/pay/support/subscribe', 'fan00001', { artistId: 'artist01', tierCents: 500 })).s === 503);
  const before = sessions.length;
  r = await sub('fan00001', { artistId: 'artist01', tierCents: 1000 });
  const ss = sessions[before];
  ok('subscribe session', r.s === 200 && ss.mode === 'subscription' && ss.line_items[0].price_data.unit_amount === 1000 && ss.line_items[0].price_data.recurring.interval === 'month');
  ok('metadata carries artist and tier', ss.subscription_data.metadata.kind === 'artist_support' && ss.subscription_data.metadata.artistId === 'artist01' && ss.subscription_data.metadata.fanId === 'fan00001' && ss.subscription_data.metadata.tierCents === '1000');
  ok('no money rows until invoice paid', T.fanSubscription.length === 0);

  // invoice paid arrives BEFORE checkout.completed
  subs['sub_1'] = { id: 'sub_1', status: 'active', current_period_end: 1900000000, metadata: ss.subscription_data.metadata };
  const inv = (id, amt, extra = {}) => ({ id, subscription: 'sub_1', currency: 'usd', amount_paid: amt, payment_intent: 'pi_' + id, ...extra });
  ok('first invoice handled as support', (await sup.handleSupportInvoicePaid(fakeStripe, inv('in_1', 1000))) === true);
  const fs = T.fanSubscription[0];
  ok('subscription row created from invoice', fs && fs.fanId === 'fan00001' && fs.artistId === 'artist01' && fs.tierCents === 1000 && fs.status === 'active');
  const sp = T.purchase.find((x) => x.stripeInvoiceId === 'in_1');
  ok('invoice recorded with margin floor', sp && sp.kind === 'subscription' && sp.status === 'paid' && sp.creatorShareCents === 825 && sp.platformShareCents === 175 && sp.stripePaymentIntent === 'pi_in_1');
  await sup.handleSupportInvoicePaid(fakeStripe, inv('in_1', 1000));
  ok('same invoice twice is one payment', T.purchase.filter((x) => x.stripeInvoiceId === 'in_1').length === 1);
  await sup.handleSupportInvoicePaid(fakeStripe, inv('in_2', 1000));
  ok('next month is a new payment', T.purchase.filter((x) => x.kind === 'subscription').length === 2);
  const n = T.purchase.length;
  ok('wrong amount handled but not recorded', (await sup.handleSupportInvoicePaid(fakeStripe, inv('in_3', 1))) === true && T.purchase.length === n);
  ok('wrong currency not recorded', (await sup.handleSupportInvoicePaid(fakeStripe, inv('in_4', 1000, { currency: 'eur' }))) === true && T.purchase.length === n);
  subs['sub_other'] = { id: 'sub_other', metadata: { kind: 'production_house' } };
  ok('other invoices pass through', (await sup.handleSupportInvoicePaid(fakeStripe, { id: 'in_9', subscription: 'sub_other', currency: 'usd', amount_paid: 4900 })) === false);
  ok('invoice without subscription passes through', (await sup.handleSupportInvoicePaid(fakeStripe, { id: 'in_8', currency: 'usd', amount_paid: 100 })) === false);
  subs['sub_bad'] = { id: 'sub_bad', metadata: { kind: 'artist_support', fanId: 'fan00001', artistId: 'artist01', tierCents: '1' } };
  ok('forged tier in metadata records nothing', (await sup.handleSupportInvoicePaid(fakeStripe, { id: 'in_7', subscription: 'sub_bad', currency: 'usd', amount_paid: 1 })) === true && T.purchase.length === n && T.fanSubscription.length === 1);
  await sup.handleSupportCheckout(fakeStripe, { subscription: 'sub_1' });
  ok('checkout after invoice does not duplicate', T.fanSubscription.length === 1);
  ok('duplicate active refused', (await sub('fan00001', { artistId: 'artist01', tierCents: 500 })).s === 409);
  ok('public supporter count', (await A('GET', '/pay/support/artist/artist01', null)).j.data.supporters === 1);

  // refund of a subscription invoice
  await pur.handlePurchaseRefunded({ payment_intent: 'pi_in_2', refunded: true });
  ok('refunded invoice marked refunded', T.purchase.find((x) => x.stripeInvoiceId === 'in_2').status === 'refunded');

  // listing and cancel
  r = await A('GET', '/pay/support/mine', 'fan00001');
  ok('fan sees own subscription', r.s === 200 && r.j.data.subscriptions.length === 1 && r.j.data.subscriptions[0].tierCents === 1000);
  ok('other fan sees none', (await A('GET', '/pay/support/mine', 'fan00002')).j.data.subscriptions.length === 0);
  ok('artist name shown to fan', typeof r.j.data.subscriptions[0].artistName === 'string' && r.j.data.subscriptions[0].artistName.length > 0);
  const er = await A('GET', '/pay/support/earnings', 'artist01');
  const paidToArtist = T.purchase.filter((x) => x.creatorId === 'artist01' && x.status === 'paid' && (x.kind === 'tip' || x.kind === 'subscription')).reduce((n, x) => n + x.creatorShareCents, 0);
  ok('artist sees supporters and money', er.s === 200 && er.j.data.supporters === 1 && er.j.data.monthlySupportCents > 0 && er.j.data.last30DaysTipsCents + er.j.data.last30DaysSubscriptionsCents === paidToArtist);
  ok('earnings never show who', !/fan0000|fanId|buyerId/.test(JSON.stringify(er.j)));
  const er2 = await A('GET', '/pay/support/earnings', 'fan00002');
  ok('someone else sees only their own (zero)', er2.s === 200 && er2.j.data.supporters === 0 && er2.j.data.last30DaysTipsCents === 0 && er2.j.data.monthlySupportCents === 0);
  ok('earnings need login', (await A('GET', '/pay/support/earnings', null)).s === 401);
  ok('cancel needs login', (await A('POST', '/pay/support/subscriptions/' + fs.id + '/cancel', null)).s === 401);
  ok('cannot cancel someone else', (await A('POST', '/pay/support/subscriptions/' + fs.id + '/cancel', 'fan00002')).s === 404 && updates.length === 0);
  ok('artist cannot cancel fan', (await A('POST', '/pay/support/subscriptions/' + fs.id + '/cancel', 'artist01')).s === 404);
  ok('owner cancels at period end', (await A('POST', '/pay/support/subscriptions/' + fs.id + '/cancel', 'fan00001')).s === 200 && updates[0][0] === 'sub_1' && updates[0][1].cancel_at_period_end === true && fs.status === 'cancelling');
  ok('cannot cancel twice', (await A('POST', '/pay/support/subscriptions/' + fs.id + '/cancel', 'fan00001')).s === 409);
  ok('stripe says gone', (await sup.handleSupportSubscriptionChange({ id: 'sub_1', status: 'canceled', metadata: subs['sub_1'].metadata, current_period_end: 1900000000 })) === true && fs.status === 'cancelled');
  ok('other subscriptions not ours', (await sup.handleSupportSubscriptionChange({ id: 'x', status: 'active', metadata: { kind: 'production_house' } })) === false);
  ok('can resubscribe after cancel', (await sub('fan00001', { artistId: 'artist01', tierCents: 500 })).s === 200);

  // splits and reserve
  ok('tip split math', common.splitSupport('tip', 501).creatorShareCents === 398 && common.splitSupport('tip', 501).platformShareCents === 103);
  ok('creator never gets more than the amount', [500, 501, 999, 1000, 2000, 50000].every((c) => { const s = common.splitSupport('subscription', c); return s.creatorShareCents + s.platformShareCents === c && s.creatorShareCents >= c * 0.7; }));
  ok('reserve applies to support', common.reserveFor(1000, 175) === 50);

  console.log('support fails=', fails);
  s1.close(); s2.close(); process.exit(fails ? 1 : 0);
})();
