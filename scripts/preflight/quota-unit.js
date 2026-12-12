const q = require('' + (process.env.ROOT || '.') + '/packages/common/dist');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const now = new Date('2026-12-12T12:00:00Z'); const H = 3600e3, D = 24 * H;
const mk = (n, ai, ageH) => Array.from({ length: n }, (_, i) => ({ aiStatus: ai, createdAt: new Date(now - (ageH + i * 0.01) * H) }));
const ev = (o) => q.evaluateUploadQuota({ now, tracks: [], ipDayCount: 0, ...o });
// limits
ok('ai tighter than hybrid', q.MONTHLY_UPLOAD_LIMITS.ai < q.MONTHLY_UPLOAD_LIMITS.hybrid);
ok('ai 12 hybrid 20 human 30', q.MONTHLY_UPLOAD_LIMITS.ai === 12 && q.MONTHLY_UPLOAD_LIMITS.hybrid === 20 && q.MONTHLY_UPLOAD_LIMITS.human === 30);
// empty ok
ok('fresh allowed', ev({ aiStatus: 'ai_generated' }).allowed);
// daily cap: 5 in last 24h -> 6th denied
let d = ev({ aiStatus: 'human', tracks: mk(5, 'human', 2) });
ok('daily blocks 6th', !d.allowed && d.limit === 'daily');
const oldest = Math.min(...mk(5, 'human', 2).map(t => +t.createdAt));
ok('daily reset = oldest+24h', d.resetsAt && Math.abs(+d.resetsAt - (oldest + D)) < 1000);
ok('message has reset date', /You can upload again on Dec 13, 2026 at 09:57 UTC/.test(d.message));
ok('4 in a day ok', ev({ aiStatus: 'human', tracks: mk(4, 'human', 2) }).allowed);
// album over several days fits: 12 tracks, 4 per day for 3 days
const album = [...mk(4, 'hybrid', 1), ...mk(4, 'hybrid', 30), ...mk(4, 'hybrid', 55)];
ok('album over 3 days then next ok', ev({ aiStatus: 'hybrid', tracks: album }).allowed);
// AI class limit 12
d = ev({ aiStatus: 'ai_generated', tracks: mk(12, 'ai_generated', 100) });
ok('ai blocked at 12', !d.allowed && d.limit === 'class' && /AI-generated/.test(d.message));
ok('ai 11 ok', ev({ aiStatus: 'ai_generated', tracks: mk(11, 'ai_generated', 100) }).allowed);
ok('hybrid still ok when ai maxed', ev({ aiStatus: 'hybrid', tracks: mk(12, 'ai_generated', 100) }).allowed);
// class reset date: oldest ai track ages out
const aiT = Array.from({ length: 12 }, (_, i) => ({ aiStatus: 'ai_generated', createdAt: new Date(now - (200 + i) * H) }));
d = ev({ aiStatus: 'ai_generated', tracks: aiT });
ok('class reset = oldest+30d', Math.abs(d.resetsAt - (aiT[11].createdAt.getTime() + 30 * D)) < 1000);
// total cap 40: cannot stack classes (human 30 + hybrid 10 = 40)
d = ev({ aiStatus: 'hybrid', tracks: [...mk(30, 'human', 100), ...mk(10, 'hybrid', 100)] });
ok('total cap blocks stacking', !d.allowed && d.limit === 'total');
// flood can never reach 1000/month: max allowed in 30 days by any pattern <= 40, ai <= 12
ok('max 12 ai + 40 total', q.MONTHLY_TOTAL_LIMIT === 40);
// tracks older than 30d don't count
ok('old tracks expire', ev({ aiStatus: 'ai_generated', tracks: [...mk(12, 'ai_generated', 31 * 24)] }).allowed);
// IP ceiling
d = ev({ aiStatus: 'human', ipDayCount: 15 });
ok('ip ceiling', !d.allowed && d.limit === 'ip');
ok('ip 14 ok', ev({ aiStatus: 'human', ipDayCount: 14 }).allowed);
// overrides
ok('monthly override lifts ai', ev({ aiStatus: 'ai_generated', tracks: mk(12, 'ai_generated', 100), monthlyOverride: 60 }).allowed);
ok('daily override lifts daily', ev({ aiStatus: 'human', tracks: mk(5, 'human', 2), dailyOverride: 10 }).allowed);
ok('override ip ceiling scales', ev({ aiStatus: 'human', ipDayCount: 20, dailyOverride: 10 }).allowed);
ok('no override for bad values', !ev({ aiStatus: 'ai_generated', tracks: mk(12, 'ai_generated', 100), monthlyOverride: 0 }).allowed);
// no halving for new accounts (decision): limits identical for any account age
ok('no new-account halving', ev({ aiStatus: 'human' }).usage.daily.limit === 5);
// classes
ok('class map', q.quotaClassOf('ai_assisted') === 'hybrid' && q.quotaClassOf('human') === 'human' && q.quotaClassOf('ai_generated') === 'ai');
// person key
ok('personKey +tag', q.personKeyFromEmail('A.B+spam@Example.com') === 'ab@example.com');
ok('personKey same', q.personKeyFromEmail('ab@example.com') === q.personKeyFromEmail('a.b+1@EXAMPLE.com'));
ok('personKey diff domain', q.personKeyFromEmail('ab@x.com') !== q.personKeyFromEmail('ab@y.com'));
ok('disposable', q.isDisposableEmail('x@Mailinator.com') && !q.isDisposableEmail('x@proton.me'));
console.log('quota unit fails=', fails);
