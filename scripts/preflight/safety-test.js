// Illegal-content safety: hash match on upload, quarantine, freeze (not ban), retroactive takedown, appeal, human decisions.
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.NODE_ENV = 'test';
const Module = require('module');
const T = { user: [], track: [], blockedContent: [], safetyIncident: [], auditEvent: [] };
let seq = 0;
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) { if ('not' in v) return row[k] !== v.not; if ('in' in v) return v.in.includes(row[k]); return true; }
  return row[k] === v;
});
const table = (n) => ({
  findUnique: async ({ where }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); return r ? { ...r } : null; },
  findFirst: async ({ where }) => { const r = T[n].find((x) => matches(x, where)); return r ? { ...r } : null; },
  findMany: async ({ where, take } = {}) => { let o = T[n].filter((r) => matches(r, where)); if (take) o = o.slice(0, take); return o.map((r) => ({ ...r })); },
  count: async ({ where } = {}) => T[n].filter((r) => matches(r, where)).length,
  create: async ({ data }) => { const r = { id: 'id' + String(++seq).padStart(8, '0'), createdAt: new Date(), ...(n === 'safetyIncident' ? { status: 'open', quarantined: false } : {}), ...data }; T[n].push(r); return { ...r }; },
  update: async ({ where, data }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); Object.assign(r, data); return { ...r }; },
  updateMany: async ({ where, data }) => { const rs = T[n].filter((r) => matches(r, where)); rs.forEach((r) => Object.assign(r, data)); return { count: rs.length }; },
});
const prismaFake = { user: table('user'), track: table('track'), blockedContent: table('blockedContent'), safetyIncident: table('safetyIncident'), auditEvent: table('auditEvent') };
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: prismaFake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/media-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'), jwt = req2('jsonwebtoken');
const common = req2('@mhc/common');
const alerts = []; common.__setAlertTransport(async (to, subject) => { alerts.push(subject); }); process.env.ALERT_EMAIL_TO = 'ops@example.com';
const safety = require(path.join(ROOT, 'services/media-service/dist/safety'));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'safety-'));
const UP = path.join(base, 'uploads'); fs.mkdirSync(UP);
process.env.QUARANTINE_DIR = path.join(base, 'quarantine');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const mkfile = (name, content) => { const p = path.join(UP, name); fs.writeFileSync(p, content); return p; };
const tok = (id, role = 'USER') => jwt.sign({ userId: id, email: id + '@x.com', role }, 'preflight');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const app = express(); app.use(express.json()); app.use('/', safety.createSafetyRouter(UP));
const srv = app.listen(0);
(async () => {
  const b = 'http://127.0.0.1:' + srv.address().port;
  const call = async (m, u, who, body, role) => { const r = await fetch(b + u, { method: m, headers: { 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + tok(who, role) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  const ADM = ['adm00001', 'ADMIN'];
  const A = (m, u, who, body) => call(m, u, who ? who[0] || who : null, body, who && who[1]);
  T.user.push({ id: 'artist01', safetyHold: false }, { id: 'artist02', safetyHold: false }, { id: 'adm00001', role: 'ADMIN' });

  // sha helpers
  ok('hash normalized', safety.normalizeSha256('  ' + sha('x').toUpperCase() + ' ') === sha('x'));
  ok('short hash refused', safety.normalizeSha256('abc') === null && safety.normalizeSha256(123) === null);
  ok('streamed hash is right', (await safety.sha256File(mkfile('probe.bin', 'hello'))) === sha('hello'));

  // clean upload passes and is untouched
  const clean = mkfile('clean.mp3', 'a perfectly normal song');
  let r = await safety.scanUploadedFile({ path: clean, originalname: 'song.mp3', mimetype: 'audio/mpeg', size: 23 }, 'artist01', UP);
  ok('clean file passes with its hash', r.blocked === false && r.sha256 === sha('a perfectly normal song') && fs.existsSync(clean));
  ok('clean upload creates nothing', T.safetyIncident.length === 0 && T.user[0].safetyHold === false);

  // admin: blocklist rules
  ok('blocklist needs login', (await A('POST', '/admin/safety/blocklist', null, { sha256: sha('bad1'), reason: 'x' })).s === 401);
  ok('blocklist is admin only', (await A('POST', '/admin/safety/blocklist', ['artist01', 'USER'], { sha256: sha('bad1'), reason: 'x' })).s === 403);
  ok('bad hash refused', (await A('POST', '/admin/safety/blocklist', ADM, { sha256: 'nothex', reason: 'x' })).s === 400);
  ok('reason required', (await A('POST', '/admin/safety/blocklist', ADM, { sha256: sha('bad1') })).s === 400);
  r = await A('POST', '/admin/safety/blocklist', ADM, { sha256: sha('bad1').toUpperCase(), reason: 'known illegal file' });
  ok('hash added', r.s === 201 && T.blockedContent.length === 1 && T.blockedContent[0].value === sha('bad1'));
  ok('adding twice is harmless', (await A('POST', '/admin/safety/blocklist', ADM, { sha256: sha('bad1'), reason: 'again' })).s === 200 && T.blockedContent.length === 1);

  // blocked upload
  const evil = mkfile('evil.jpg', 'bad1');
  r = await safety.scanUploadedFile({ path: evil, originalname: 'cover.jpg', mimetype: 'image/jpeg', size: 4 }, 'artist01', UP);
  ok('known-bad file blocked', r.blocked === true);
  ok('file left the served folder', !fs.existsSync(evil));
  const inc = T.safetyIncident[0];
  const q = path.join(process.env.QUARANTINE_DIR, inc.id + '.jpg');
  ok('file preserved in quarantine, private', fs.existsSync(q) && (fs.statSync(q).mode & 0o077) === 0 && fs.readFileSync(q, 'utf8') === 'bad1' && inc.quarantined === true);
  ok('account frozen, not banned', T.user[0].safetyHold === true && T.user[0].role !== 'BANNED');
  ok('incident recorded as open', inc.status === 'open' && inc.kind === 'hash_match' && inc.sha256 === sha('bad1') && inc.userId === 'artist01');
  ok('reason on record', T.auditEvent.some((e) => e.action === 'safety.hash_match'));
  ok('operator alerted', alerts.length > 0 && alerts.some((a) => /illegal/i.test(a)));

  // retroactive takedown
  const oldFile = mkfile('file-old-1.mp3', 'bad2');
  T.track.push({ id: 't1', userId: 'artist02', fileId: 'file-old-1', status: 'active', contentSha256: sha('bad2') }, { id: 't2', userId: 'artist02', fileId: 'file-ok', status: 'active', contentSha256: sha('fine') });
  r = await A('POST', '/admin/safety/blocklist', ADM, { sha256: sha('bad2'), reason: 'newly listed' });
  ok('existing copy taken down', r.s === 201 && r.j.data.tracksTakenDown === 1 && T.track[0].status === 'removed' && T.track[1].status === 'active');
  ok('its file quarantined and owner frozen', !fs.existsSync(oldFile) && T.user[1].safetyHold === true);

  // backfill hashes old uploads and catches a bad one
  mkfile('file-bf-1.mp3', 'bad3'); mkfile('file-bf-2.mp3', 'innocent');
  T.track.push({ id: 't3', userId: 'artist01', fileId: 'file-bf-1', status: 'active', contentSha256: null }, { id: 't4', userId: 'artist01', fileId: 'file-bf-2', status: 'active', contentSha256: null }, { id: 't5', userId: 'artist01', fileId: 'file-gone', status: 'active', contentSha256: null });
  await A('POST', '/admin/safety/blocklist', ADM, { sha256: sha('bad3'), reason: 'listed before backfill' });
  ok('backfill is admin only', (await A('POST', '/admin/safety/backfill', ['artist01', 'USER'], {})).s === 403);
  r = await A('POST', '/admin/safety/backfill', ADM, {});
  ok('backfill hashes and catches', r.s === 200 && r.j.data.hashed === 2 && r.j.data.missingFiles === 1 && r.j.data.remaining === 0 && T.track.find((t) => t.id === 't3').status === 'removed' && T.track.find((t) => t.id === 't4').status === 'active' && T.track.find((t) => t.id === 't4').contentSha256 === sha('innocent'));

  // queue is metadata only
  r = await A('GET', '/admin/safety/incidents', ADM);
  ok('admin sees the queue', r.s === 200 && r.j.data.incidents.length >= 3);
  ok('queue never exposes file content or paths', !JSON.stringify(r.j).includes(base) && !/quarantinePath/.test(JSON.stringify(r.j)));
  ok('queue is admin only', (await A('GET', '/admin/safety/incidents', ['artist01', 'USER'])).s === 403);

  // appeal
  ok('frozen creator sees a neutral status', (await A('GET', '/safety/status', ['artist01', 'USER'])).j.data.underReview === true);
  ok('appeal needs words', (await A('POST', '/safety/appeal', ['artist01', 'USER'], { message: 'no' })).s === 400);
  ok('not-frozen user cannot appeal', (await A('POST', '/safety/appeal', ['adm00001', 'USER'], { message: 'this is a mistake please look' })).s === 409);
  r = await A('POST', '/safety/appeal', ['artist01', 'USER'], { message: 'This is my own artwork, please review it again.' });
  ok('appeal saved for a person', r.s === 200 && T.safetyIncident.some((i) => i.userId === 'artist01' && i.appealText && i.appealAt));
  ok('appeal response reveals nothing about the file', !/sha|hash|bad1|jpg/i.test(JSON.stringify(r.j)));

  // human decision and release rules
  const openInc = T.safetyIncident.find((i) => i.userId === 'artist02' && i.status === 'open');
  ok('resolve is admin only', (await A('POST', '/admin/safety/incidents/' + openInc.id + '/resolve', ['artist01', 'USER'], { action: 'cleared', note: 'x' })).s === 403);
  ok('note required', (await A('POST', '/admin/safety/incidents/' + openInc.id + '/resolve', ADM, { action: 'cleared' })).s === 400);
  ok('report needs its reference', (await A('POST', '/admin/safety/incidents/' + openInc.id + '/resolve', ADM, { action: 'reported', note: 'filed' })).s === 400);
  ok('unknown action refused', (await A('POST', '/admin/safety/incidents/' + openInc.id + '/resolve', ADM, { action: 'ban', note: 'x' })).s === 400);
  ok('cannot release while an incident is open', (await A('POST', '/admin/safety/users/artist02/release', ADM, { note: 'trying' })).s === 409);
  ok('reported', (await A('POST', '/admin/safety/incidents/' + openInc.id + '/resolve', ADM, { action: 'reported', note: 'filed with authorities', reportRef: 'REF-123' })).s === 200 && openInc.status === 'reported' || T.safetyIncident.find((i) => i.id === openInc.id).status === 'reported');
  ok('cannot resolve twice', (await A('POST', '/admin/safety/incidents/' + openInc.id + '/resolve', ADM, { action: 'cleared', note: 'oops' })).s === 404);
  ok('reported account cannot be released here', (await A('POST', '/admin/safety/users/artist02/release', ADM, { note: 'trying' })).s === 409 && T.user[1].safetyHold === true);
  // artist01: clear every open incident as false positives, then release with a note
  for (const i of T.safetyIncident.filter((x) => x.userId === 'artist01' && x.status === 'open')) await A('POST', '/admin/safety/incidents/' + i.id + '/resolve', ADM, { action: 'cleared', note: 'reviewed by a person' });
  ok('release needs a note', (await A('POST', '/admin/safety/users/artist01/release', ADM, {})).s === 400);
  ok('release is admin only', (await A('POST', '/admin/safety/users/artist01/release', ['artist01', 'USER'], { note: 'let me out' })).s === 403);
  ok('a person lifts the freeze', (await A('POST', '/admin/safety/users/artist01/release', ADM, { note: 'false positive confirmed' })).s === 200 && T.user[0].safetyHold === false);
  const acts = T.auditEvent.map((e) => e.action);
  ok('every step is on record', ['safety.hash_match', 'safety.blocklist_add', 'safety.hash_added_takedown', 'safety.takedown_sweep', 'safety.appeal', 'safety.resolve', 'safety.release'].every((a) => acts.includes(a)));

  // wiring: the upload route must scan BEFORE it creates a track, and frozen accounts cannot upload
  const idx = fs.readFileSync(path.join(ROOT, 'services/media-service/dist/index.js'), 'utf8');
  const iScan = idx.indexOf('scanUploadedFile'), iCreate = idx.indexOf('track.create');
  ok('upload scans before creating a track', iScan > 0 && iCreate > iScan && /contentSha256/.test(idx));
  ok('frozen accounts cannot upload', /safetyHold/.test(idx) && /ACCOUNT_UNDER_REVIEW/.test(idx));
  console.log('safety fails=', fails);
  fs.rmSync(base, { recursive: true, force: true });
  srv.close(); process.exit(fails ? 1 : 0);
})();
