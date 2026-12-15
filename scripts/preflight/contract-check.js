// Static check: every API path the frontend calls must start with a prefix the gateway mounts,
// and /api/auth/* calls must exist as routes in auth-service.
const fs = require('fs'); const path = require('path');
const ROOT = process.env.ROOT;
if (!ROOT || !path.isAbsolute(ROOT)) { console.log('FAIL: ROOT must be absolute'); process.exit(1); }
const gw = fs.readFileSync(path.join(ROOT, 'services/api-gateway/src/index.ts'), 'utf8');
const mounts = new Set([...gw.matchAll(/'(\/api\/[a-z]+)'/g)].map(m => m[1]));
const authRoutes = fs.readFileSync(path.join(ROOT, 'services/auth-service/src/routes/auth.ts'), 'utf8');
const authPaths = new Set([...authRoutes.matchAll(/router\.(?:get|post|put|patch|delete)\(\s*'([^']+)'/g)].map(m => '/api/auth' + m[1]));
// Known gaps: calls whose backend does not exist yet. Each page shows an empty/error state. Remove from here when built.
const KNOWN_GAPS = new Set(['/videos', '/videos/', '/api/auth/profile', '/api/auth/change-password', '/api/auth/forgot-password', '/api/auth/reset-password', '/api/payment/checkout']);
// '/api/payment/checkout' (home pricing buttons, Basic $99 / Pro $499) has no backend: the real subscription route is POST /api/payments/subscribe with RealmTier names. The button shows an error message. Needs a pricing decision.
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  if (['node_modules', '.next'].includes(e.name)) continue;
  const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(tsx?|jsx?)$/.test(e.name)) files.push(p); } })(path.join(ROOT, 'frontend'));
let fails = 0, checks = 0;
const re = /(?:api|apiClient)\.(?:get|post|put|patch|delete|uploadFile)(?:<[^(]*>)?\(\s*[`'"]([^`'"]+)[`'"]|fetch\(\s*`\$\{API_BASE\}([^`]+)`/g;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  for (const m of src.matchAll(re)) {
    const url = (m[1] || m[2]).split('?')[0].replace(/\$\{[^}]*\}/g, '');
    const first = '/' + url.split('/').filter(Boolean).slice(0, 2).join('/');
    checks++;
    if ([...KNOWN_GAPS].some(g => url === g || (g.endsWith('/') && url.startsWith(g)))) continue;
    if (!first.startsWith('/api/') ) { if (![...KNOWN_GAPS].some(g => url.startsWith(g))) { fails++; console.log('  FAIL: no gateway route for', url, 'in', path.relative(ROOT, f)); } continue; }
    if (!mounts.has(first)) { fails++; console.log('  FAIL: gateway has no mount', first, 'for', url, 'in', path.relative(ROOT, f)); continue; }
    if (first === '/api/auth' && !authPaths.has(url.replace(/\/$/, '')) && !KNOWN_GAPS.has(url)) { fails++; console.log('  FAIL: auth-service has no route', url, 'in', path.relative(ROOT, f)); }
  }
}
console.log('mounts:', [...mounts].join(' '));
console.log('contract checks=', checks, 'fails=', fails);
process.exit(fails ? 1 : 0);
