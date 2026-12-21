// Starts the built api-gateway in front of stub services and proves that every mount
// forwards GET and POST bodies (a body parser in front of a proxy makes POSTs hang).
const http = require('http');
const path = require('path');
const ROOT = process.env.ROOT;
if (!ROOT || !path.isAbsolute(ROOT)) { console.log('FAIL: ROOT must be absolute'); process.exit(1); }
let fails = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log('  FAIL:', m); } };
const seen = {};
const stub = (port, name) => http.createServer((req, res) => {
  let b = ''; req.on('data', d => b += d);
  req.on('end', () => { seen[name] = { method: req.method, url: req.url, body: b, auth: req.headers.authorization };
    res.setHeader('content-type', 'application/json'); res.end('{"ok":true}'); });
}).listen(port, '127.0.0.1');
const P = { auth: 24001, media: 24002, stream: 24003, payment: 24004, analytics: 24005, admin: 24006 };
for (const [n, p] of Object.entries(P)) stub(p, n);
Object.assign(process.env, { PORT: '24000', NODE_ENV: 'production',
  AUTH_SERVICE_URL: 'http://127.0.0.1:' + P.auth, MEDIA_SERVICE_URL: 'http://127.0.0.1:' + P.media,
  STREAM_SERVICE_URL: 'http://127.0.0.1:' + P.stream, PAYMENT_SERVICE_URL: 'http://127.0.0.1:' + P.payment,
  ANALYTICS_SERVICE_URL: 'http://127.0.0.1:' + P.analytics, ADMIN_SERVICE_URL: 'http://127.0.0.1:' + P.admin });
require(path.join(ROOT, 'services/api-gateway/dist/index.js'));
const call = async (method, url, body) => {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
  try { const r = await fetch('http://127.0.0.1:24000' + url, { method, signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: body ? JSON.stringify(body) : undefined });
    return r.status; } catch (e) { return 'timeout'; } finally { clearTimeout(t); }
};
setTimeout(async () => {
  const cases = [
    ['POST', '/api/auth/login', 'auth'], ['POST', '/api/media/playlists', 'media'],
    ['PUT', '/api/media/playlists/x/order', 'media'], ['PATCH', '/api/media/playlists/x', 'media'],
    ['POST', '/api/payments/subscribe', 'payment'], ['POST', '/api/founders/apply', 'auth'],
    ['POST', '/api/intake', 'auth'], ['POST', '/api/analytics/event', 'analytics'],
    ['POST', '/api/streams/start', 'stream'], ['POST', '/api/admin/x', 'admin'],
  ];
  for (const [m, u, svc] of cases) {
    delete seen[svc];
    const st = await call(m, u, { hello: 'world' });
    ok(st === 200, `${m} ${u} -> ${st}`);
    ok(seen[svc] && seen[svc].url === (svc === 'media' ? u.replace(/^\/api\/media/, '') : u) && seen[svc].body.includes('hello') && seen[svc].auth === 'Bearer t', `${m} ${u} reached ${svc} intact`);
  }
  ok((await call('GET', '/api/media/library')) === 200, 'GET /api/media/library');
  delete seen.media;
  await call('GET', '/api/media/albums?page=2');
  ok(seen.media && seen.media.url === '/albums?page=2', 'media gets /albums?page=2, got ' + (seen.media && seen.media.url));
  delete seen.media;
  await call('GET', '/api/media/stream/abc');
  ok(seen.media && seen.media.url === '/stream/abc', 'media gets /stream/abc, got ' + (seen.media && seen.media.url));
  ok((await call('GET', '/health')) === 200, 'GET /health');
  console.log('gateway checks=', checks, 'fails=', fails);
  process.exit(0);
}, 1500);
