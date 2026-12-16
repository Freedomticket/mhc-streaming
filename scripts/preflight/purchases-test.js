// Albums, track prices, direct purchases, entitlements, webhook handlers, against an in-memory database.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.FRONTEND_URL = 'https://site.test'; process.env.NODE_ENV = 'test';
const Module = require('module');
const T = { track: [], user: [], album: [], albumTrack: [], purchase: [] };
let seq = 0;
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('in' in v) return v.in.includes(row[k]);
    if ('not' in v) return row[k] !== v.not;
    return true;
  }
  return row[k] === v;
});
const table = (n) => ({
  findUnique: async ({ where }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); return r ? { ...r } : null; },
  findFirst: async ({ where }) => { const r = T[n].find((x) => matches(x, where)); return r ? { ...r } : null; },
  findMany: async ({ where, orderBy, skip, take } = {}) => {
    let out = T[n].filter((r) => matches(r, where));
    if (orderBy) { const [k, d] = Object.entries(orderBy)[0]; out = [...out].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (d === 'desc' ? -1 : 1)); }
    if (skip) out = out.slice(skip); if (take) out = out.slice(0, take);
    return out.map((r) => ({ ...r }));
  },
  count: async ({ where } = {}) => T[n].filter((r) => matches(r, where)).length,
  create: async ({ data }) => { const r = { id: 'id' + String(++seq).padStart(8, '0'), createdAt: new Date(), updatedAt: new Date(), ...(n === 'purchase' ? { status: 'pending', currency: 'usd', kind: 'sale' } : {}), ...data }; T[n].push(r); return { ...r }; },
  update: async ({ where, data }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); Object.assign(r, data); return { ...r }; },
  updateMany: async ({ where, data }) => { const rs = T[n].filter((r) => matches(r, where)); rs.forEach((r) => Object.assign(r, data)); return { count: rs.length }; },
  deleteMany: async ({ where }) => { const before = T[n].length; T[n] = T[n].filter((r) => !matches(r, where)); return { count: before - T[n].length }; },
});
const prismaFake = { track: table('track'), user: table('user'), album: table('album'), albumTrack: table('albumTrack'), purchase: table('purchase'), $transaction: async (fn) => fn(prismaFake) };
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: prismaFake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/media-service'), path.join(ROOT, 'services/payment-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'), jwt = req2('jsonwebtoken');
const { albumRouter } = require(path.join(ROOT, 'services/media-service/dist/albums'));
const { catalogRouter } = require(path.join(ROOT, 'services/media-service/dist/catalog'));
const { ownsTrack } = require(path.join(ROOT, 'services/media-service/dist/entitlements'));
const pay = require(path.join(ROOT, 'services/payment-service/dist/purchases'));
const alerts = [];
req2('@mhc/common').__setAlertTransport(async (to, subject) => { alerts.push(subject); });
process.env.ALERT_EMAIL_TO = 'ops@example.com';
const captured = [];
const fakeStripe = { checkout: { sessions: { create: async (args) => { captured.push(args); return { id: 'cs_test_1', url: 'https://stripe.test/pay' }; } } } };

const app = express(); app.use(express.json());
app.use('/albums', albumRouter); app.use('/tracks', catalogRouter);
app.use('/pay', pay.createPurchaseRouter(fakeStripe));
const app2 = express(); app2.use(express.json()); app2.use('/pay', pay.createPurchaseRouter(null)); // dev mode
const tok = (id, role = 'USER') => jwt.sign({ userId: id, email: id + '@x.com', role }, 'preflight');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };

const s1 = app.listen(0), s2 = app2.listen(0);
(async () => {
  const b1 = 'http://127.0.0.1:' + s1.address().port, b2 = 'http://127.0.0.1:' + s2.address().port;
  const call = async (base, m, u, who, body) => { const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + tok(...[].concat(who)) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  const A = (m, u, who, body) => call(b1, m, u, who, body);
  T.user.push({ id: 'artist01', username: 'ism', displayName: 'ISM' }, { id: 'other001', username: 'o', displayName: null }, { id: 'buyer001', username: 'b', displayName: null });
  const mk = (id, userId, status = 'active', price = null) => T.track.push({ id, userId, status, priceCents: price, title: 'T ' + id, aiStatus: 'human', fileId: '11111111-1111-1111-1111-111111111111', createdAt: new Date() });
  mk('track0001', 'artist01', 'active', 1000); mk('track0002', 'artist01', 'active', null); mk('track0003', 'artist01', 'pending', 500); mk('foreign01', 'other001', 'active', 500);

  // track price
  ok('price needs login', (await A('PATCH', '/tracks/track0002/price', null, { priceCents: 500 })).s === 401);
  ok('price below minimum refused', (await A('PATCH', '/tracks/track0002/price', 'artist01', { priceCents: 248 })).s === 400);
  ok('price above max refused', (await A('PATCH', '/tracks/track0002/price', 'artist01', { priceCents: 50001 })).s === 400);
  ok('price string refused', (await A('PATCH', '/tracks/track0002/price', 'artist01', { priceCents: '500' })).s === 400);
  ok('price float refused', (await A('PATCH', '/tracks/track0002/price', 'artist01', { priceCents: 150.5 })).s === 400);
  ok('price missing refused', (await A('PATCH', '/tracks/track0002/price', 'artist01', {})).s === 400);
  ok('not-owner price 404', (await A('PATCH', '/tracks/track0002/price', 'other001', { priceCents: 500 })).s === 404);
  ok('minimum price ok', (await A('PATCH', '/tracks/track0002/price', 'artist01', { priceCents: 249 })).s === 200 && T.track[1].priceCents === 249);
  ok('null unsets price', (await A('PATCH', '/tracks/track0002/price', 'artist01', { priceCents: null })).s === 200 && T.track[1].priceCents === null);

  // albums
  ok('album needs login', (await A('POST', '/albums', null, { title: 'x' })).s === 401);
  ok('album title required', (await A('POST', '/albums', 'artist01', { title: '  ' })).s === 400);
  ok('album price too low', (await A('POST', '/albums', 'artist01', { title: 'x', priceCents: 598 })).s === 400);
  let r = await A('POST', '/albums', 'artist01', { title: ' Bezalel One ', priceCents: 1200 });
  ok('album create', r.s === 201 && r.j.album.title === 'Bezalel One' && r.j.album.status === 'draft');
  const alb = r.j.album.id;
  ok('publish empty refused', (await A('PATCH', '/albums/' + alb, 'artist01', { status: 'active' })).s === 400);
  ok('foreign track refused', (await A('PUT', '/albums/' + alb + '/tracks', 'artist01', { trackIds: ['foreign01'] })).s === 400);
  ok('unpublished track refused', (await A('PUT', '/albums/' + alb + '/tracks', 'artist01', { trackIds: ['track0003'] })).s === 400);
  ok('duplicate tracks refused', (await A('PUT', '/albums/' + alb + '/tracks', 'artist01', { trackIds: ['track0001', 'track0001'] })).s === 400);
  ok('other user cannot edit', [403, 404].includes((await A('PUT', '/albums/' + alb + '/tracks', 'other001', { trackIds: ['track0001'] })).s));
  r = await A('PUT', '/albums/' + alb + '/tracks', 'artist01', { trackIds: ['track0002', 'track0001'] });
  ok('set tracks in order', r.s === 200 && r.j.album.tracks.map((t) => t.id).join() === 'track0002,track0001');
  ok('draft hidden from public', (await A('GET', '/albums/' + alb, null)).s === 404);
  ok('draft hidden from others', (await A('GET', '/albums/' + alb, 'other001')).s === 404);
  ok('draft visible to owner', (await A('GET', '/albums/' + alb, 'artist01')).s === 200);
  ok('publish ok', (await A('PATCH', '/albums/' + alb, 'artist01', { status: 'active' })).s === 200);
  ok('public sees album', (await A('GET', '/albums/' + alb, null)).s === 200);
  ok('public list has it', (await A('GET', '/albums', null)).j.albums.some((a) => a.id === alb));
  ok('bad status refused', (await A('PATCH', '/albums/' + alb, 'artist01', { status: 'removed' })).s === 400);

  // checkout (fake Stripe)
  const P = (who, body) => call(b1, 'POST', '/pay/purchase/checkout', who, body);
  ok('checkout needs login', (await P(null, { trackId: 'track0001' })).s === 401);
  ok('needs one id', (await P('buyer001', {})).s === 400);
  ok('not both ids', (await P('buyer001', { trackId: 'track0001', albumId: alb })).s === 400);
  ok('bad id', (await P('buyer001', { trackId: '../x' })).s === 400);
  ok('not for sale 404', (await P('buyer001', { trackId: 'track0002' })).s === 404);
  ok('pending track 404', (await P('buyer001', { trackId: 'track0003' })).s === 404);
  ok('own track refused', (await P('artist01', { trackId: 'track0001' })).s === 403);
  ok('own album refused', (await P('artist01', { albumId: alb })).s === 403);
  r = await P('buyer001', { trackId: 'track0001', amountCents: 1, priceCents: 1, amount: 1 });
  ok('checkout ok', r.s === 200 && r.j.data.url === 'https://stripe.test/pay');
  ok('price comes from database, not browser', captured[0].line_items[0].price_data.unit_amount === 1000);
  const pur = T.purchase[0];
  ok('split is 80/20', pur.creatorShareCents === 800 && pur.platformShareCents === 200 && pur.status === 'pending');
  ok('access: buyer not yet', (await A('GET', '/tracks/track0001/access', 'buyer001')).j.owned === false);
  ok('access needs login', (await A('GET', '/tracks/track0001/access', null)).s === 401);
  ok('pending grants nothing', (await ownsTrack('buyer001', T.track[0])) === false);
  const sess = (over = {}) => ({ id: 'cs_1', payment_status: 'paid', amount_total: 1000, currency: 'usd', payment_intent: 'pi_1', metadata: { kind: 'purchase', purchaseId: pur.id }, ...over });
  ok('unpaid session ignored', (await pay.handlePurchasePaid(sess({ payment_status: 'unpaid' }))) === 'ignored' && pur.status === 'pending');
  ok('wrong amount rejected', (await pay.handlePurchasePaid(sess({ amount_total: 100 }))) === 'mismatch' && pur.status === 'pending');
  ok('missing metadata ignored', (await pay.handlePurchasePaid(sess({ metadata: {} }))) === 'ignored');
  ok('mismatch raised an alert', alerts.some((a) => /Possible tampering/.test(a)));
  ok('paid marks purchase', (await pay.handlePurchasePaid(sess())) === 'paid' && pur.status === 'paid' && pur.stripePaymentIntent === 'pi_1');
  ok('replay is harmless', (await pay.handlePurchasePaid(sess())) === 'ignored');
  ok('paid grants download', (await ownsTrack('buyer001', T.track[0])) === true);
  ok('access: buyer yes', (await A('GET', '/tracks/track0001/access', 'buyer001')).j.owned === true);
  ok('other buyer gets nothing', (await ownsTrack('other001', T.track[0])) === false);
  ok('creator always owns', (await ownsTrack('artist01', T.track[0])) === true);
  ok('already owned 409', (await P('buyer001', { trackId: 'track0001' })).s === 409);
  ok('mine lists it', (await call(b1, 'GET', '/pay/purchases/mine', 'buyer001')).j.data.purchases.length === 1);
  ok('earnings for artist', (await call(b1, 'GET', '/pay/purchases/earnings', 'artist01')).j.data.totalCreatorCents === 800);
  ok('earnings not shared', (await call(b1, 'GET', '/pay/purchases/earnings', 'buyer001')).j.data.sales === 0);
  await pay.handlePurchaseRefunded({ payment_intent: 'pi_1', refunded: false });
  ok('partial refund keeps access', pur.status === 'paid');
  await pay.handlePurchaseRefunded({ payment_intent: 'pi_1', refunded: true });
  ok('refund before payout: no alert', !alerts.some((a) => /AFTER the artist was paid/.test(a)));
  ok('full refund removes access', pur.status === 'refunded' && (await ownsTrack('buyer001', T.track[0])) === false);

  // album purchase unlocks its tracks
  r = await P('buyer001', { albumId: alb });
  ok('album checkout', r.s === 200 && captured[1].line_items[0].price_data.unit_amount === 1200);
  const ap = T.purchase[1];
  await pay.handlePurchasePaid({ id: 'cs_2', payment_status: 'paid', amount_total: 1200, currency: 'usd', payment_intent: 'pi_2', metadata: { kind: 'purchase', purchaseId: ap.id } });
  ok('album grants track 1', (await ownsTrack('buyer001', T.track[0])) === true);
  ok('album grants track 2', (await ownsTrack('buyer001', T.track[1])) === true);
  ok('album does not grant others', (await ownsTrack('buyer001', T.track[3])) === false);
  ok('already own via album 409', (await P('buyer001', { trackId: 'track0001' })).s === 409);
  ok('album removal is soft', (await A('DELETE', '/albums/' + alb, 'artist01')).s === 200 && T.album[0].status === 'removed' && (await ownsTrack('buyer001', T.track[0])) === true);
  ok('removed album 404', (await A('GET', '/albums/' + alb, null)).s === 404);
  ok('removed album not for sale', (await P('other001', { albumId: alb })).s === 404);

  // dev mode (no Stripe, not production)
  r = await call(b2, 'POST', '/pay/purchase/checkout', 'other001', { trackId: 'track0001' });
  ok('dev mode marks paid', r.s === 200 && T.purchase.some((p) => p.buyerId === 'other001' && p.status === 'paid'));
  process.env.NODE_ENV = 'production';
  const app3 = express(); app3.use(express.json()); app3.use('/pay', pay.createPurchaseRouter(null));
  const s3 = app3.listen(0);
  r = await call('http://127.0.0.1:' + s3.address().port, 'POST', '/pay/purchase/checkout', 'buyer001', { trackId: 'foreign01' });
  ok('no-Stripe checkout raised an alert', alerts.some((a) => /Stripe is not configured/.test(a)));
  ok('production without Stripe refuses', r.s === 503 && !T.purchase.some((p) => p.buyerId === 'buyer001' && p.trackId === 'foreign01'));
  console.log('purchases fails=', fails);
  process.exit(fails ? 1 : 0);
})();
