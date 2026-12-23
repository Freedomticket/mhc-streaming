// Sign-up end to end against an in-memory database: what a new person is told, and that a fresh email and username always works.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight-secret-that-is-long-enough-for-tests-1234'; process.env.JWT_REFRESH_SECRET = 'preflight-refresh-secret-long-enough-1234567'; process.env.NODE_ENV = 'test';
const Module = require('module');
const users = []; let seq = 0;
const fake = {
  user: {
    count: async ({ where }) => users.filter((u) => u.personKey === where.personKey).length,
    findFirst: async ({ where }) => users.find((u) => (where.OR || [where]).some((c) => Object.entries(c).every(([k, v]) => u[k] === v))) || null,
    create: async ({ data }) => { const u = { id: 'u' + ++seq, role: 'USER', createdAt: new Date(), avatar: null, ...data }; delete u.subscription; users.push(u); return u; },
  },
  founderApplication: { findUnique: async () => null },
};
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: fake }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/auth-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'); const common = req2('@mhc/common');
common.__setAlertTransport(async () => {});
const auth = require(path.join(ROOT, 'services/auth-service/dist/routes/auth'));
const A = express(); A.use(express.json()); A.set('trust proxy', 1); A.use('/auth', auth.default);
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const s = A.listen(0);
(async () => {
  const base = 'http://127.0.0.1:' + s.address().port;
  let n = 0; // a different client address per call, like real visitors, so the attempt limit is not what is under test
  const reg = async (body) => { const r = await fetch(base + '/auth/register', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.' + (++n) }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const pw = 'Str0ng!Passw0rd';
  let r = await reg({ username: 'firstartist', email: 'first@example.com', password: pw, realm: 'paradiso' });
  ok('a new person can sign up', r.s === 201 && r.j.data.user.username === 'firstartist' && r.j.data.accessToken);
  r = await reg({ username: 'secondartist', email: 'second@example.com', password: pw });
  ok('a second, different person can sign up too', r.s === 201);
  r = await reg({ username: 'thirdartist', email: 'third@other.org', password: pw });
  ok('and a third', r.s === 201 && users.length === 3);
  r = await reg({ username: 'firstartist', email: 'brand.new@example.com', password: pw });
  ok('same username, new email: told the USERNAME is taken', r.s === 409 && /username is already taken/i.test(r.j.error.message));
  const otherPw = 'Diff3rent!Passw0rd';
  r = await reg({ username: 'freshname', email: 'first@example.com', password: otherPw });
  ok('same email, new username: told it is already registered (and how to sign in)', r.s === 409 && /already registered/.test(r.j.error.message) && /sign in/i.test(r.j.error.message));
  ok('the email message does not say which username it had', !/firstartist/.test(JSON.stringify(r.j)));
  r = await reg({ username: 'freshname', email: 'FIRST@Example.com ', password: otherPw });
  ok('a capital or a trailing space does not get around it (wrong password)', r.s === 409);
  const before = users.length;
  r = await reg({ username: 'firstartist', email: 'first@example.com', password: pw });
  ok('RETRY: same email and the right password just signs them in, no second account', r.s === 200 && r.j.data.accessToken && r.j.data.refreshToken && r.j.data.user.email === 'first@example.com' && users.length === before);
  ok('the retry response never carries the password hash', !/passwordHash|\$2[aby]\$/.test(JSON.stringify(r.j)));
  r = await reg({ username: 'differentname', email: ' First@Example.com', password: pw });
  ok('RETRY with a changed username and a stray capital still signs them in', r.s === 200 && r.j.data.user.username === 'firstartist' && users.length === before);
  r = await reg({ username: 'secondartist', email: 'first@example.com', password: pw });
  ok('RETRY finds their own account by email even when the username they typed belongs to someone else', r.s === 200 && r.j.data.user.email === 'first@example.com');
  r = await reg({ username: 'firstartist', email: 'someone.else@example.com', password: pw });
  ok('a different email with a taken username is still refused (password alone proves nothing)', r.s === 409);
  r = await reg({ username: 'freshname', email: 'brand.new@example.com', password: pw });
  ok('a new username with a new email works after those refusals', r.s === 201);
  r = await reg({ username: 'plainpw', email: 'plain@example.com', password: 'nonumbers!Here' });
  ok('a weak password lists what is missing', r.s === 400 && JSON.stringify(r.j).includes('number'));
  r = await reg({ username: 'burner', email: 'x@mailinator.com', password: pw });
  ok('throwaway email services are refused with a clear message', r.s === 400 && /permanent email/.test(r.j.error.message));
  for (let i = 0; i < 3; i++) await reg({ username: 'dots' + i, email: ['d.ots', 'do.ts', 'dots+' + i][i] + '@gmail.com', password: pw });
  r = await reg({ username: 'dots9', email: 'dot.s@gmail.com', password: pw });
  ok('a fourth variation of one Gmail is refused: three accounts per person', r.s === 409 && /Too many accounts/.test(r.j.error.message));
  const keep = process.env.JWT_REFRESH_SECRET; delete process.env.JWT_REFRESH_SECRET;
  r = await reg({ username: 'nosecret', email: 'nosecret@example.com', password: pw });
  ok('a missing JWT secret is refused BEFORE saving: 503 and the email stays free', r.s === 503);
  process.env.JWT_REFRESH_SECRET = keep;
  r = await reg({ username: 'nosecret', email: 'nosecret@example.com', password: pw });
  ok('the same email works once the secret is back (nothing was burned)', r.s === 201);
  s.close();
  console.log('register fails=', fails); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
