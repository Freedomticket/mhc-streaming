// One-command self-test of sign-up and login against the REAL database. Run it in the auth service Shell:
//   cd ~/project
//   node scripts/diagnose-signup.js
// It creates ONE throwaway account, checks every step, then deletes it. It prints no passwords or secrets.
const path = require('path');
const { createRequire } = require('module');
const ROOT = process.env.ROOT || process.cwd();
const req = createRequire(path.join(ROOT, 'services/auth-service/package.json'));

const mask = (e) => { const [l = '', d = ''] = String(e).split('@'); return (l[0] || '') + '***@' + d; };
const say = (ok, msg, extra) => console.log((ok ? 'PASS  ' : 'FAIL  ') + msg + (extra ? '\n        ' + extra : ''));
const why = (e) => [e && e.name, e && e.code, e && e.message && String(e.message).split('\n').filter(Boolean).slice(-3).join(' | ')].filter(Boolean).join(' / ');

(async () => {
  let prisma, jwtUtil, bcrypt, common;
  try {
    prisma = req('@mhc/database').prisma; bcrypt = req('bcryptjs'); common = req('@mhc/common');
    jwtUtil = req(path.join(ROOT, 'services/auth-service/dist/utils/jwt'));
    say(true, 'code loads (database client, password hashing, token code)');
  } catch (e) { say(false, 'code did not load', why(e)); process.exit(1); }

  say(!!process.env.JWT_SECRET, 'JWT_SECRET is set on this service');
  say(!!process.env.JWT_REFRESH_SECRET, 'JWT_REFRESH_SECRET is set on this service');
  say(!!process.env.DATABASE_URL, 'DATABASE_URL is set on this service');

  try {
    const n = await prisma.user.count();
    say(true, 'database answers; accounts in it: ' + n);
    const recent = await prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 8, select: { email: true, username: true, createdAt: true, passwordHash: true, personKey: true } });
    recent.forEach((u) => console.log('        ' + u.createdAt.toISOString().slice(0, 16) + '  ' + mask(u.email) + '  username=' + u.username + '  hasPassword=' + !!u.passwordHash + '  personKey=' + (u.personKey ? 'yes' : 'MISSING')));
  } catch (e) { say(false, 'could not read accounts', why(e)); }

  const stamp = Date.now();
  const email = 'diag' + stamp + '@example.com';
  const username = 'diag' + stamp;
  const password = 'Str0ng!Passw0rd';
  let userId = null;
  try {
    const personKey = common.personKeyFromEmail(email);
    const c = await prisma.user.count({ where: { personKey } });
    say(true, 'the per-person account count works (' + c + ')');
    const found = await prisma.user.findFirst({ where: { email } });
    say(!found, 'a brand-new email is NOT reported as already existing');
    const found2 = await prisma.user.findFirst({ where: { username } });
    say(!found2, 'a brand-new username is NOT reported as already taken');
    const fa = await prisma.founderApplication.findUnique({ where: { email } });
    say(true, 'founder lookup works');
    const passwordHash = await bcrypt.hash(password, 10);
    say(true, 'password hashing works');
    const u = await prisma.user.create({ data: { email, personKey, username, displayName: username, passwordHash, realm: null, isFounder: false, subscription: { create: { tier: 'FREE', status: 'ACTIVE' } } }, select: { id: true, email: true, role: true } });
    userId = u.id;
    say(true, 'saving a new account works');
    const t = jwtUtil.generateTokens({ userId: u.id, email: u.email, role: u.role });
    say(!!(t.accessToken && t.refreshToken), 'sign-in tokens can be made');
    const full = await prisma.user.findUnique({ where: { id: u.id }, select: { id: true, email: true, username: true, displayName: true, avatar: true, role: true, realm: true, isFounder: true, createdAt: true, bio: true, subscription: { select: { tier: true, status: true } } } });
    say(!!full, 'the full account record (what the dashboard asks for) can be read');
    await prisma.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
    say(true, 'saving the last-login time works');
    const back = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { passwordHash: true } });
    say(!!back && (await bcrypt.compare(password, back.passwordHash)), 'login would find the account and accept the password');
    // Now the same login, over HTTP, the way the website does it: straight to this service, then through the gateway.
    const tryLogin = async (label, url) => {
      try {
        const r = await fetch(url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(25000) });
        const txt = (await r.text()).replace(/"(accessToken|refreshToken)":"[^"]+"/g, '"$1":"(hidden)"').slice(0, 400);
        say(r.status === 200, label + ' login answered ' + r.status, txt);
      } catch (e) { say(false, label + ' login could not be reached', why(e)); }
    };
    await tryLogin('DIRECT to this service (port ' + (process.env.PORT || 10000) + ')', 'http://127.0.0.1:' + (process.env.PORT || 10000));
    await tryLogin('THROUGH the gateway', process.env.DIAG_GATEWAY || 'https://mhc-api-gateway.onrender.com');
  } catch (e) { say(false, 'THIS STEP FAILED', why(e)); }
  finally {
    if (userId) {
      try { await prisma.subscription.deleteMany({ where: { userId } }); } catch (e) {}
      try { await prisma.user.delete({ where: { id: userId } }); say(true, 'test account removed again'); } catch (e) { say(false, 'could not remove the test account (diag' + stamp + '@example.com): safe to leave', why(e)); }
    }
    await prisma.$disconnect().catch(() => {});
  }
  console.log('\nDone. Send me everything printed above.');
  process.exit(0);
})();
