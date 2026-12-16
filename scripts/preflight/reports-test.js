// Reports: information for a person, never automatic; counts never matter; written rule + note + appeal for every removal.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.NODE_ENV = 'test';
const Module = require('module');
const T = { track: [], reportCase: [], reportEntry: [], auditEvent: [] };
let seq = 0;
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) { if ('not' in v) return row[k] !== v.not; if ('in' in v) return v.in.includes(row[k]); return true; }
  return (row[k] ?? null) === (v ?? null);
});
const uniq = { reportCase: [['openKey']], reportEntry: [['caseId', 'reporterId']] };
const table = (n) => ({
  findUnique: async ({ where }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); return r ? { ...r } : null; },
  findFirst: async ({ where }) => { const r = T[n].find((x) => matches(x, where)); return r ? { ...r } : null; },
  findMany: async ({ where, take } = {}) => { let o = T[n].filter((r) => matches(r, where)); if (take) o = o.slice(0, take); return o.map((r) => ({ ...r })); },
  create: async ({ data }) => {
    for (const cols of uniq[n] || []) if (cols.every((c) => data[c] != null) && T[n].some((x) => cols.every((c) => x[c] === data[c]))) { const e = new Error('unique'); e.code = 'P2002'; throw e; }
    const r = { id: 'id' + String(++seq).padStart(8, '0'), createdAt: new Date(), ...(n === 'reportCase' ? { status: 'open', urgent: false, openKey: null } : {}), ...data }; T[n].push(r); return { ...r };
  },
  update: async ({ where, data }) => { const [k, v] = Object.entries(where)[0]; const r = T[n].find((x) => x[k] === v); Object.assign(r, data); return { ...r }; },
  updateMany: async ({ where, data }) => { const rs = T[n].filter((r) => matches(r, where)); rs.forEach((r) => Object.assign(r, data)); return { count: rs.length }; },
});
const prismaFake = { track: table('track'), reportCase: table('reportCase'), reportEntry: table('reportEntry'), auditEvent: table('auditEvent') };
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: prismaFake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/media-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'), jwt = req2('jsonwebtoken'), common = req2('@mhc/common');
const alerts = []; common.__setAlertTransport(async (to, subject) => { alerts.push(subject); }); process.env.ALERT_EMAIL_TO = 'ops@example.com';
const rep = require(path.join(ROOT, 'services/media-service/dist/reports'));
const tok = (id, role = 'USER') => jwt.sign({ userId: id, email: id + '@x.com', role }, 'preflight');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const app = express(); app.use(express.json()); app.use('/', rep.createReportsRouter());
const srv = app.listen(0);
(async () => {
  let b = 'http://127.0.0.1:' + srv.address().port;
  const call = async (m, u, who, body) => { const [id, role] = Array.isArray(who) ? who : [who, 'USER']; const r = await fetch(b + u, { method: m, headers: { 'content-type': 'application/json', ...(who ? { authorization: 'Bearer ' + tok(id, role) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  const ADM = ['adm00001', 'ADMIN'];
  const track = (id, owner, status = 'active', title = 't') => T.track.push({ id, userId: owner, status, title });
  track('trackAAAA', 'creator1'); track('trackBBBB', 'creator1'); track('trackGone', 'creator1', 'removed');
  const report = (who, trackId, reason = 'hate', detail) => call('POST', '/reports', who, { trackId, reason, detail });

  // validation
  ok('login required', (await report(null, 'trackAAAA')).s === 401);
  ok('bad track id', (await report('fan00001', '../x')).s === 400);
  ok('reason must be listed', (await report('fan00001', 'trackAAAA', 'dislike')).s === 400);
  ok('other needs words', (await report('fan00001', 'trackAAAA', 'other', 'bad')).s === 400);
  ok('missing track', (await report('fan00001', 'trackNone1')).s === 404);
  ok('removed track', (await report('fan00001', 'trackGone')).s === 404);
  ok('cannot report your own', (await report('creator1', 'trackAAAA')).s === 403);
  ok('refusals create nothing', T.reportCase.length === 0 && T.reportEntry.length === 0);

  // the crowd rule: a pile-on is one case, and changes nothing
  for (let i = 1; i <= 12; i++) await report('mob' + String(i).padStart(5, '0'), 'trackAAAA', 'hate');
  ok('twelve reports make ONE case', T.reportCase.length === 1 && T.reportEntry.length === 12);
  ok('nothing hidden by reports', T.track[0].status === 'active' && T.reportCase[0].status === 'open');
  await report('mob00001', 'trackAAAA', 'hate');
  ok('same person twice is one entry', T.reportEntry.length === 12);
  // one quiet report on another track gets the same treatment
  await report('fan00002', 'trackBBBB', 'harassment', 'x');
  ok('single report is a case too', T.reportCase.length === 2 && T.track[1].status === 'active');

  // daily limit stops one person flooding
  for (let i = 0; i < 11; i++) track('flood' + String(i).padStart(4, '0'), 'creator2');
  let last;
  for (let i = 0; i < 11; i++) last = await report('flooder1', 'flood' + String(i).padStart(4, '0'), 'hate');
  ok('daily report limit', last.s === 429 && T.reportEntry.filter((e) => e.reporterId === 'flooder1').length === 10);

  // urgent: illegal reports are seen sooner but still change nothing automatically
  track('trackCCCC', 'creator3');
  await report('fan00003', 'trackCCCC', 'illegal');
  const urgent = T.reportCase.find((c) => c.trackId === 'trackCCCC');
  ok('illegal report is urgent, not automatic', urgent.urgent === true && T.track.find((t) => t.id === 'trackCCCC').status === 'active');
  ok('operator alerted', alerts.some((a) => /urgent_report|illegal/i.test(a)));

  // admin queue
  ok('queue is admin only', (await call('GET', '/admin/reports/cases', 'fan00001')).s === 403);
  let r = await call('GET', '/admin/reports/cases', ADM);
  const list = r.j.data.cases;
  ok('urgent first, not most-reported', list[0].trackId === 'trackCCCC');
  const big = list.find((c) => c.trackId === 'trackAAAA');
  ok('pile-on warning shown for a burst', big.possiblePileOn === true && list.find((c) => c.trackId === 'trackBBBB').possiblePileOn === false);
  ok('reporter identities not exposed', !JSON.stringify(r.j).includes('mob0000') && !JSON.stringify(r.j).includes('fan0000'));

  // decisions
  const dec = (id, body, who = ADM) => call('POST', '/admin/reports/cases/' + id + '/decide', who, body);
  ok('decide is admin only', (await dec(big.id, { decision: 'remove', rule: 'hate_content', note: 'x' }, 'fan00001')).s === 403);
  ok('note required', (await dec(big.id, { decision: 'dismiss' })).s === 400);
  ok('removal needs a written rule', (await dec(big.id, { decision: 'remove', note: 'angry crowd' })).s === 400);
  ok('unlisted rule refused', (await dec(big.id, { decision: 'remove', rule: 'controversial', note: 'people are upset' })).s === 400);
  ok('unknown decision refused', (await dec(big.id, { decision: 'ban', note: 'x' })).s === 400);
  ok('nothing changed by refusals', T.track[0].status === 'active' && T.reportCase.find((c) => c.id === big.id).status === 'open');
  ok('crowd dismissed as abusive', (await dec(big.id, { decision: 'dismiss_abusive', note: 'coordinated pile-on, track follows the rules' })).s === 200 && T.track[0].status === 'active');
  ok('case closed and track untouched', T.reportCase.find((c) => c.id === big.id).status === 'dismissed_abusive' && T.reportCase.find((c) => c.id === big.id).openKey === null);
  ok('cannot decide twice', (await dec(big.id, { decision: 'dismiss', note: 'again' })).s === 404);
  // a later honest report opens a new case, and the reviewer can see the reporter history of abusive ones
  await report('mob00001', 'trackAAAA', 'hate');
  r = await call('GET', '/admin/reports/cases', ADM);
  const again = r.j.data.cases.find((c) => c.trackId === 'trackAAAA');
  ok('new report opens a fresh case', !!again && again.id !== big.id);
  ok('reviewer sees past abusive reporting', again.reasons[0].reporterPastAbusive === 1);

  // removal by written rule
  const caseB = T.reportCase.find((c) => c.trackId === 'trackBBBB');
  ok('remove with rule and note', (await dec(caseB.id, { decision: 'remove', rule: 'harassment', note: 'targets a named person with abuse' })).s === 200);
  ok('track removed, rule on record', T.track[1].status === 'removed' && caseB.ruleCode === 'harassment' && caseB.trackStatusBefore === 'active' && caseB.decidedBy === 'adm00001');
  ok('dismiss leaves the track alone', (await dec(urgent.id, { decision: 'dismiss', note: 'reviewed, fine' })).s === 200 && T.track.find((t) => t.id === 'trackCCCC').status === 'active');

  // creator side
  r = await call('GET', '/reports/mine', 'creator1');
  ok('creator sees the rule cited', r.s === 200 && r.j.data.removed.length === 1 && r.j.data.removed[0].rule === 'harassment');
  ok('other creators see nothing', (await call('GET', '/reports/mine', 'creator2')).j.data.removed.length === 0);
  ok('reporters are not revealed to the creator', !JSON.stringify(r.j).includes('fan0000'));
  ok('appeal needs words', (await call('POST', '/reports/mine/' + caseB.id + '/appeal', 'creator1', { message: 'no' })).s === 400);
  ok('only the owner can appeal', (await call('POST', '/reports/mine/' + caseB.id + '/appeal', 'creator2', { message: 'this is not even mine' })).s === 404);
  ok('owner appeals', (await call('POST', '/reports/mine/' + caseB.id + '/appeal', 'creator1', { message: 'This lyric is about a fictional character.' })).s === 200 && !!caseB.appealText);
  ok('one appeal only', (await call('POST', '/reports/mine/' + caseB.id + '/appeal', 'creator1', { message: 'second try with more words' })).s === 409);
  r = await call('GET', '/admin/reports/cases?view=appeals', ADM);
  ok('appeal reaches the reviewer', r.j.data.cases.length === 1 && /fictional/.test(r.j.data.cases[0].appealText));
  const ad = (id, body, who = ADM) => call('POST', '/admin/reports/cases/' + id + '/appeal-decision', who, body);
  ok('appeal decision admin only', (await ad(caseB.id, { decision: 'restore', note: 'x' }, 'creator1')).s === 403);
  ok('appeal decision needs note', (await ad(caseB.id, { decision: 'restore' })).s === 400);
  ok('restore puts the track back as it was', (await ad(caseB.id, { decision: 'restore', note: 'on review it is fiction' })).s === 200 && T.track[1].status === 'active' && caseB.status === 'restored');
  ok('appeal cannot be decided twice', (await ad(caseB.id, { decision: 'uphold', note: 'x' })).s === 404);
  ok('restored case leaves the creator list', (await call('GET', '/reports/mine', 'creator1')).j.data.removed.length === 0);
  // uphold path
  track('trackDDDD', 'creator4'); await report('fan00009', 'trackDDDD', 'hate');
  const caseD = T.reportCase.find((c) => c.trackId === 'trackDDDD');
  await dec(caseD.id, { decision: 'remove', rule: 'hate_content', note: 'content attacks a group of people' });
  await call('POST', '/reports/mine/' + caseD.id + '/appeal', 'creator4', { message: 'I disagree with this decision, please look again.' });
  ok('uphold keeps it removed', (await ad(caseD.id, { decision: 'uphold', note: 'second reviewer agrees' })).s === 200 && T.track.find((t) => t.id === 'trackDDDD').status === 'removed' && caseD.appealDecision === 'uphold');

  // fresh router so the hourly request limiter of the earlier checks does not carry over
  delete require.cache[require.resolve(path.join(ROOT, 'services/media-service/dist/reports'))];
  const app2 = express(); app2.use(express.json()); app2.use('/', require(path.join(ROOT, 'services/media-service/dist/reports')).createReportsRouter());
  const srv2 = app2.listen(0); b = 'http://127.0.0.1:' + srv2.address().port;
  // consequences: abuse pauses reporting, a burst alerts the owner, neither touches the creator
  for (const n of [1, 2, 3]) { track('trackF00' + n, 'creator5'); await report('abuser01', 'trackF00' + n, 'hate'); const cf = T.reportCase.find((c) => c.trackId === 'trackF00' + n); await dec(cf.id, { decision: 'dismiss_abusive', note: 'report was retaliation, not a rule break' }); }
  track('trackF004', 'creator5');
  ok('3 abusive reports pause reporting', (await report('abuser01', 'trackF004', 'hate')).s === 403);
  ok('pause is per person', (await report('fan00077', 'trackF004', 'hate')).s === 200);
  ok('two abusive reports do not pause', (await (async () => { for (const n of [1, 2]) { track('trackG00' + n, 'creator5'); await report('mild0001', 'trackG00' + n, 'hate'); await dec(T.reportCase.find((c) => c.trackId === 'trackG00' + n).id, { decision: 'dismiss_abusive', note: 'not a rule break at all' }); } track('trackG003', 'creator5'); return report('mild0001', 'trackG003', 'hate'); })()).s === 200);
  track('trackH001', 'creator6'); common.__setAlertTransport(async (to, subject) => { alerts.push(subject); }); const alertsBefore = alerts.length;
  for (const w of ['burst001', 'burst002', 'burst003', 'burst004']) await report(w, 'trackH001', 'harassment');
  ok('four reports in an hour do not alert', !alerts.slice(alertsBefore).some((a) => /pile_on|pile-on|Many reports arrived/i.test(a)));
  await report('burst005', 'trackH001', 'harassment');
  await new Promise((r) => setTimeout(r, 100));
  ok('five reports in an hour alert the owner', alerts.slice(alertsBefore).some((a) => /pile_on|pile-on|Many reports arrived/i.test(a)));
  ok('pile-on does not touch the track', T.track.find((t) => t.id === 'trackH001').status === 'active');

  const acts = T.auditEvent.map((e) => e.action);
  ok('every decision is on record', ['report.dismiss_abusive', 'report.remove', 'report.dismiss', 'report.appeal', 'report.appeal_restore', 'report.appeal_uphold'].every((a) => acts.includes(a)));
  ok('removal record names the rule', T.auditEvent.some((e) => e.action === 'report.remove' && e.meta && e.meta.rule === 'harassment'));
  console.log('reports fails=', fails);
  srv.close(); srv2.close(); process.exit(fails ? 1 : 0);
})();
