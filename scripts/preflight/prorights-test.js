// "This track is now registered with a PRO": one tap pauses that one track, deletes nothing, and a burst alerts the owner.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.NODE_ENV = 'test'; process.env.FRONTEND_URL = 'https://site.test';
const Module = require('module');
const T = { track: [], auditEvent: [] }; let seq = 0;
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => v && typeof v === 'object' && !(v instanceof Date) ? ('gte' in v ? row[k] >= v.gte : true) : (row[k] ?? null) === (v ?? null));
const table = (n) => ({
  findUnique: async ({ where }) => { const r = T[n].find((x) => x.id === where.id); return r ? { ...r } : null; },
  findMany: async ({ where } = {}) => T[n].filter((r) => matches(r, where)).map((r) => ({ ...r })),
  create: async ({ data }) => { const r = { id: 'a' + ++seq, createdAt: new Date(), ...data }; T[n].push(r); return { ...r }; },
  update: async ({ where, data }) => { const r = T[n].find((x) => x.id === where.id); Object.assign(r, data); return { ...r }; },
});
const fake = { track: table('track'), auditEvent: table('auditEvent'), user: { findMany: async () => [] } };
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: fake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/media-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'), jwt = req2('jsonwebtoken'), common = req2('@mhc/common');
const alerts = []; common.__setAlertTransport(async (to, subject, text) => { alerts.push(subject + ' ' + text); }); process.env.ALERT_EMAIL_TO = 'ops@example.com';
const cat = require(path.join(ROOT, 'services/media-service/dist/catalog'));
const A = express(); A.use(express.json()); A.use('/tracks', cat.catalogRouter);
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const s = A.listen(0);
const tok = (id) => jwt.sign({ userId: id, email: id + '@x.com', role: 'USER' }, 'preflight');
(async () => {
  const base = 'http://127.0.0.1:' + s.address().port;
  const tap = async (id, who) => { const r = await fetch(`${base}/tracks/${id}/pro-registered`, { method: 'POST', headers: { 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + tok(who) } : {}) }, body: '{}' }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const mk = (id, userId, status = 'active', extra = {}) => T.track.push({ id, userId, status, proStatus: 'unregistered', syncLicensing: true, ...extra });
  mk('trackone1', 'artist01'); mk('tracktwo2', 'artist01', 'pending'); mk('trackgone3', 'artist01', 'removed'); mk('trackpart4', 'artist01'); mk('trackothr5', 'artist02');
  ok('needs sign-in', (await tap('trackone1', null)).s === 401);
  ok('bad id', (await tap('x', 'artist01')).s === 400);
  ok('cannot pause someone else\'s track', (await tap('trackothr5', 'artist01')).s === 404 && T.track.find((t) => t.id === 'trackothr5').status === 'active');
  ok('unknown track', (await tap('doesNotExist9', 'artist01')).s === 404);
  let r = await tap('trackone1', 'artist01'); const t1 = T.track.find((t) => t.id === 'trackone1');
  ok('one tap pauses the track', r.s === 200 && t1.status === 'rights_paused' && t1.proStatus === 'pro_registered');
  ok('licensing is switched off for it', t1.syncLicensing === false);
  ok('nothing is deleted', T.track.length === 5);
  ok('the message is kind: nothing deleted, earnings untouched', /Nothing was deleted/.test(r.j.message) && /earnings are untouched/.test(r.j.message));
  const ev = T.auditEvent.find((e) => e.subjectId === 'trackone1');
  ok('it is logged with who and what the track was before', ev && ev.action === 'track.pro_registered' && ev.actorId === 'artist01' && ev.meta.previousStatus === 'active' && ev.meta.previousSyncLicensing === true);
  ok('a second tap changes nothing and logs nothing new', (await tap('trackone1', 'artist01')).s === 200 && T.auditEvent.length === 1);
  ok('a pending track is paused too', (await tap('tracktwo2', 'artist01')).s === 200 && T.track.find((t) => t.id === 'tracktwo2').status === 'rights_paused');
  await tap('trackgone3', 'artist01');
  ok('a removed track is NOT brought back, only noted', T.track.find((t) => t.id === 'trackgone3').status === 'removed' && T.track.find((t) => t.id === 'trackgone3').proStatus === 'pro_registered');
  ok('other tracks of the same artist keep streaming', T.track.find((t) => t.id === 'trackpart4').status === 'active' && T.track.find((t) => t.id === 'trackpart4').syncLicensing === true);
  ok('three pauses are not a burst', !alerts.some((a) => /registered with a PRO within an hour/.test(a)));
  for (let i = 0; i < 4; i++) { mk('burst' + i + 'xxxx', 'artist03'); await tap('burst' + i + 'xxxx', 'artist03'); }
  ok('a burst of five in an hour alerts the owner', alerts.some((a) => /registered with a PRO within an hour/.test(a)));
  s.close();
  console.log('prorights fails=', fails);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
