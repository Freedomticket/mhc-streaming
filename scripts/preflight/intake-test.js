// Creator application: rights attestation, tool disclosure, one application per account, no washing a rejection away.
const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight-secret-for-intake-test-0123456789';
delete process.env.SMTP_HOST;
process.env.AUDIT_IP_SALT = 'preflight';
const Module = require('module');
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/auth-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const jwt = req2('jsonwebtoken'), express = req2('express');
const intakes = [];
const users = [{ id: 'u1', email: 'creator@example.org', role: 'USER', createdAt: new Date(Date.now() - 9 * 864e5), emailVerified: true, personKey: null, personGroup: null }];
const prismaFake = {
  user: { findUnique: async ({ where }) => users.find((u) => u.id === where.id) || null, findMany: async () => [], updateMany: async () => ({}) },
  artistIntake: {
    findUnique: async ({ where }) => intakes.find((i) => i.userId === where.userId) || null,
    findMany: async () => [],
    upsert: async ({ where, update, create }) => { const i = intakes.find((x) => x.userId === where.userId); if (i) { Object.assign(i, update); return i; } const n = { id: 'i' + intakes.length, ...create }; intakes.push(n); return n; },
  },
};
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: prismaFake }; return origLoad.call(this, req, ...rest); };
const intake = require(path.join(ROOT, 'services/auth-service/dist/routes/intake')).default;
const app = express(); app.use(express.json()); app.use('/api/intake', intake);
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const server = app.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port + '/api/intake';
  const tok = jwt.sign({ userId: 'u1' }, process.env.JWT_SECRET);
  const post = async (body, t = tok) => { const r = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(body) }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
  const good = { artistName: 'Test Collective', genre: 'hip-hop', whatYouMake: 'Biblical hip hop made with AI tools and human direction.', creationMethod: 'ai_assisted', toolUsed: 'Suno and a DAW', payoutEmail: 'pay@example.org', rightsConfirmed: true, noImitation: true };
  ok('needs login', (await post(good, null)).s === 401);
  ok('rights box required', (await post({ ...good, rightsConfirmed: false })).s === 400);
  ok('no-imitation box required', (await post({ ...good, noImitation: undefined })).s === 400);
  ok('string true is not true', (await post({ ...good, rightsConfirmed: 'true' })).s === 400);
  ok('tool required for AI music', (await post({ ...good, toolUsed: '' })).s === 400);
  ok('human music needs no tool', (await post({ ...good, creationMethod: 'human', toolUsed: '', artistName: 'Human Band Name' })).s === 201);
  intakes.length = 0;
  const r = await post(good);
  ok('good application accepted', r.s === 201 && r.j.success === true);
  ok('tool and attestation time stored', intakes[0] && intakes[0].toolUsed === 'Suno and a DAW' && intakes[0].rightsAttestedAt instanceof Date);
  const ai = await post({ ...good, creationMethod: 'ai_generated' }); ok('fully AI note shown', ai.s === 201 && (ai.j.notes || []).some((n) => /sync/i.test(n)));
  if (ai.s !== 201) console.log('ai response', ai.s, JSON.stringify(ai.j));
  intakes[0].status = 'rejected';
  ok('rejection cannot be washed away', (await post(good)).s === 403);
  intakes[0].status = 'approved';
  ok('approved cannot reapply', (await post(good)).s === 409);
  console.log('intake fails=', fails);
  server.close(); process.exit(fails ? 1 : 0);
});
