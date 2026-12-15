// Password reset (single use, expiry, no account probing), change-password, profile edit.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.FRONTEND_URL = 'https://site.test';
process.env.SMTP_HOST = 'x'; process.env.NOTIFY_EMAIL_USER = 'x'; process.env.NOTIFY_EMAIL_PASS = 'x';
const Module = require('module');
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/auth-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const bcrypt = req2('bcryptjs'), jwt = req2('jsonwebtoken'), express = req2('express');
const users = [];
const prismaFake = { user: {
  findUnique: async ({ where }) => users.find((u) => (where.id ? u.id === where.id : u.email === where.email)) || null,
  update: async ({ where, data }) => { const u = users.find((x) => x.id === where.id); Object.assign(u, data); return { ...u }; },
} };
const mails = [];
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === '@mhc/database') return { prisma: prismaFake };
  if (req === 'nodemailer') return { createTransport: () => ({ sendMail: async (m) => { mails.push(m); } }) };
  return origLoad.call(this, req, ...rest);
};
const account = require(path.join(ROOT, 'services/auth-service/dist/routes/account')).default;
const app = express(); app.use(express.json()); app.use('/api/auth', account);
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const GOOD = 'Correct-Horse-Battery-9';
const server = app.listen(0, async () => {
  users.push({ id: 'u1', email: 'a@b.com', passwordHash: bcrypt.hashSync('Old-Password-123456', 4), displayName: null });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/auth';
  const call = async (m, u, body, tok) => { const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  // forgot: identical answer for real and unknown accounts
  const a = await call('POST', '/forgot-password', { email: 'a@b.com' });
  const b = await call('POST', '/forgot-password', { email: 'nobody@b.com' });
  ok('same answer', a.s === 200 && b.s === 200 && JSON.stringify(a.j) === JSON.stringify(b.j));
  ok('one mail only, to the real account', mails.length === 1 && mails[0].to === 'a@b.com');
  const token = decodeURIComponent(/token=([^"&]+)/.exec(mails[0].html)[1]);
  ok('link goes to the site', mails[0].html.includes('https://site.test/reset-password?token='));
  ok('weak password refused', (await call('POST', '/reset-password', { token, password: 'short' })).s === 400);
  ok('garbage token refused', (await call('POST', '/reset-password', { token: 'abc', password: GOOD })).s === 400);
  const forged = jwt.sign({ purpose: 'pw-reset', uid: 'u1' }, 'wrong-key', { expiresIn: '1h' });
  ok('forged token refused', (await call('POST', '/reset-password', { token: forged, password: GOOD })).s === 400);
  const loginTok = jwt.sign({ userId: 'u1' }, 'preflight');
  ok('login token is not a reset token', (await call('POST', '/reset-password', { token: loginTok, password: GOOD })).s === 400);
  ok('reset works', (await call('POST', '/reset-password', { token, password: GOOD })).s === 200);
  ok('new password stored', bcrypt.compareSync(GOOD, users[0].passwordHash));
  ok('link is single use', (await call('POST', '/reset-password', { token, password: 'Another-Good-Pass-77' })).s === 400);
  // change password
  ok('change needs login', (await call('POST', '/change-password', { currentPassword: GOOD, newPassword: 'Third-Good-Pass-88' })).s === 401);
  const t = jwt.sign({ userId: 'u1', email: 'a@b.com', role: 'USER' }, 'preflight');
  ok('wrong current refused', (await call('POST', '/change-password', { currentPassword: 'nope', newPassword: 'Third-Good-Pass-88' }, t)).s === 400);
  ok('weak new refused', (await call('POST', '/change-password', { currentPassword: GOOD, newPassword: 'abc' }, t)).s === 400);
  ok('change works', (await call('POST', '/change-password', { currentPassword: GOOD, newPassword: 'Third-Good-Pass-88' }, t)).s === 200);
  // profile
  ok('profile needs login', (await call('PATCH', '/profile', { bio: 'x' })).s === 401);
  ok('http avatar refused', (await call('PATCH', '/profile', { avatar: 'http://x/y.png' }, t)).s === 400);
  ok('javascript avatar refused', (await call('PATCH', '/profile', { avatar: 'javascript:alert(1)' }, t)).s === 400);
  ok('long bio refused', (await call('PATCH', '/profile', { bio: 'x'.repeat(501) }, t)).s === 400);
  ok('empty update refused', (await call('PATCH', '/profile', {}, t)).s === 400);
  const p = await call('PATCH', '/profile', { displayName: ' ISM ', bio: 'hi', role: 'ADMIN', email: 'z@z.z' }, t);
  ok('profile ok', p.s === 200 && p.j.data.displayName === 'ISM');
  ok('cannot change role or email', users[0].role === undefined && users[0].email === 'a@b.com');
  console.log('account fails=', fails);
  server.close(); process.exit(fails ? 1 : 0);
});
