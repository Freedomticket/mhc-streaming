// Static check: every API path the frontend calls must start with a prefix the gateway mounts,
// and /api/auth/* calls must exist as routes in auth-service.
const fs = require('fs'); const path = require('path');
const ROOT = process.env.ROOT;
if (!ROOT || !path.isAbsolute(ROOT)) { console.log('FAIL: ROOT must be absolute'); process.exit(1); }
const gw = fs.readFileSync(path.join(ROOT, 'services/api-gateway/src/index.ts'), 'utf8');
const mounts = new Set([...gw.matchAll(/'(\/api\/[a-z]+)'/g)].map(m => m[1]));
const authPaths = new Set();
for (const [file, prefix] of [['auth.ts', '/api/auth'], ['account.ts', '/api/auth'], ['verifyEmail.ts', '/api/auth/verify-email']]) {
  const src = fs.readFileSync(path.join(ROOT, 'services/auth-service/src/routes', file), 'utf8');
  for (const m of src.matchAll(/router\.(?:get|post|put|patch|delete)\(\s*'([^']+)'/g)) authPaths.add(prefix + m[1]);
}
// The gateway removes /api/media before forwarding, so the media service answers on short paths. Collect the first segment of every route it defines.
const mediaBases = new Set();
(function walkMedia(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  const p = path.join(d, e.name); if (e.isDirectory()) { walkMedia(p); continue; }
  if (!/\.ts$/.test(e.name) || /selfhosted/.test(e.name)) continue;
  for (const m of fs.readFileSync(p, 'utf8').matchAll(/(?:app|router)\.(?:get|post|put|patch|delete|use)\(\s*'(\/[a-zA-Z-]+)/g)) mediaBases.add(m[1]);
} })(path.join(ROOT, 'services/media-service/src'));
// Known gaps: calls whose backend does not exist yet (add the path here, with a comment saying why). Empty = everything is wired.
const KNOWN_GAPS = new Set([]);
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
    if (first === '/api/media') {
      const seg = '/' + (url.split('/').filter(Boolean)[2] || '');
      if (seg !== '/' && !mediaBases.has(seg) && !KNOWN_GAPS.has(url)) { fails++; console.log('  FAIL: media-service has no route', url, 'in', path.relative(ROOT, f)); }
    }
    if (first === '/api/auth' && !authPaths.has(url.replace(/\/$/, '')) && !KNOWN_GAPS.has(url)) { fails++; console.log('  FAIL: auth-service has no route', url, 'in', path.relative(ROOT, f)); }
  }
}
console.log('mounts:', [...mounts].join(' '));
console.log('contract checks=', checks, 'fails=', fails);
process.exit(fails ? 1 : 0);
