// Owner tool: set a new password for ONE account directly in the database (run in the auth service Shell).
//   cd ~/project/src
//   NEWPW='YourNewPassw0rd!x' node scripts/set-password.js you@example.com
// The password must follow the site rules (12+ characters, capital, lowercase, number, symbol).
const path = require('path');
const { createRequire } = require('module');
const ROOT = process.env.ROOT || process.cwd();
const req = createRequire(path.join(ROOT, 'services/auth-service/package.json'));
(async () => {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  const pw = process.env.NEWPW || '';
  if (!email || !pw) { console.log('Usage: NEWPW=\'the new password\' node scripts/set-password.js email@example.com'); process.exit(1); }
  const common = req('@mhc/common');
  const check = common.registerSchema.shape.password.safeParse(pw);
  if (!check.success) { console.log('That password does not follow the rules:', check.error.errors.map((e) => e.message).join(' ')); process.exit(1); }
  const { prisma } = req('@mhc/database'); const bcrypt = req('bcryptjs');
  const u = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, username: true } });
  if (!u) { console.log('No account with that email.'); await prisma.$disconnect(); process.exit(1); }
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(pw, 10) } });
  console.log('Done. The password for username "' + u.username + '" is changed. You can sign in with it now.');
  await prisma.$disconnect();
})().catch((e) => { console.log('Failed:', e && e.message); process.exit(1); });
