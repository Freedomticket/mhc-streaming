// Easy-pay: the split line shown next to every pay button must come from the same rules checkout uses,
// and the dollar/month helpers the admin screens use must be strict.
const path = require('path'); const fs = require('fs');
const ROOT = process.env.ROOT || process.cwd();
process.env.JWT_SECRET = 'preflight'; process.env.NODE_ENV = 'test'; process.env.FRONTEND_URL = 'https://site.test';
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req, ...rest) { if (req === '@mhc/database') return { prisma: {} }; return origLoad.call(this, req, ...rest); };
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/payment-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const express = req2('express'); const common = req2('@mhc/common');
const purchases = require(path.join(ROOT, 'services/payment-service/dist/purchases'));
const ts = req2('typescript');
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };

// money helpers, compiled straight from the frontend source
const src = fs.readFileSync(path.join(ROOT, 'frontend/src/lib/money.ts'), 'utf8');
const m = { exports: {} }; new Function('module', 'exports', ts.transpileModule(src, { compilerOptions: { module: 'commonjs', target: 'es2019' } }).outputText)(m, m.exports);
const { parseDollarsToCents, finishedMonths, dollarsText, shareableMonths } = m.exports;
ok('dollars parse: whole', parseDollarsToCents('123') === 12300);
ok('dollars parse: cents', parseDollarsToCents('123.45') === 12345 && parseDollarsToCents('$1,234.5') === 123450 && parseDollarsToCents('0.07') === 7);
ok('dollars parse: refuses junk', ['', 'abc', '12.345', '-5', '1e3', '12,34', '$', '1.2.3', ' ', '99999999999'].every((x) => parseDollarsToCents(x) === null));
ok('dollars text', dollarsText(12345) === '$123.45' && dollarsText(5) === '$0.05');
const fm = finishedMonths(3, new Date(Date.UTC(2026, 0, 15)));
ok('finished months run back from last month, across the year end', fm.join() === '2025-12,2025-11,2025-10');
ok('finished months never include the current month', !finishedMonths(12, new Date(Date.UTC(2026, 5, 1))).includes('2026-06'));

const sm = shareableMonths(3, new Date(Date.UTC(2026, 11, 21)));
ok('dropdown: only months held 30 days (on Dec 21 the newest is October)', sm.join() === '2026-10,2026-09,2026-08');
ok('dropdown: a month appears the moment its hold ends', shareableMonths(1, new Date(Date.UTC(2026, 11, 31)))[0] === '2026-11' && shareableMonths(1, new Date(Date.UTC(2026, 11, 30)))[0] === '2026-10');

// nobody is ever asked to think in cents
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', '.next', 'dist', '__tests__'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.(tsx|ts)$/.test(e.name)) out.push(p); } return out; };
const askedInCents = /\b(in|of) cents\b|\bcents\b\)? to confirm|\btype\b[^'"`]*\bcents\b/i;
const wording = [...walk(path.join(ROOT, 'frontend/app')), ...walk(path.join(ROOT, 'services/payment-service/src'))].filter((f) => fs.readFileSync(f, 'utf8').split('\n').some((line) => !/^\s*(\/\/|\*|\/\*)/.test(line) && askedInCents.test(line.replace(/\s\/\/ [^\n]*$/, ''))));
ok('no screen or message asks anyone to type or think in cents: ' + wording.join(','), wording.length === 0);

// the header lists each page once in the wide bar and once in the menu
{ const h = fs.readFileSync(path.join(ROOT, 'frontend/app/components/Header.tsx'), 'utf8'); const cut = h.indexOf('xl:hidden border-t');
  const dup = (part) => { const seen = {}; for (const m of part.matchAll(/href="(\/[a-z-]*)"/g)) seen[m[1]] = (seen[m[1]] || 0) + 1; return Object.entries(seen).filter(([k, n]) => n > 1 && k !== '/').map(([k]) => k); };
  ok('header: no page is listed twice in the wide bar (' + dup(h.slice(0, cut)).join(',') + ')', dup(h.slice(0, cut)).length === 0);
  ok('header: no page is listed twice in the menu (' + dup(h.slice(cut)).join(',') + ')', dup(h.slice(cut)).length === 0); }

const B = express(); B.use('/pay', purchases.createPurchaseRouter(null));
const s = B.listen(0);
(async () => {
  const base = 'http://127.0.0.1:' + s.address().port;
  const get = async (q) => { const r = await fetch(base + '/pay/split?' + q); return { s: r.status, j: await r.json().catch(() => null) }; };
  // same rules as checkout, at many prices
  const rules = { sale: (c) => common.splitDirectSale(c), tip: (c) => common.splitSupport('tip', c), subscription: (c) => common.splitSupport('subscription', c) };
  let good = true, floor = true, sums = true;
  for (const kind of Object.keys(rules)) for (const c of [100, 249, 500, 599, 999, 1000, 1999, 2000, 5000, 20000, 20001, 99999, 1000000]) {
    const r = await get(`kind=${kind}&amountCents=${c}`); const want = rules[kind](c); const d = r.j && r.j.data;
    if (!d || d.artistCents !== want.creatorShareCents || d.siteCents !== want.platformShareCents) good = false;
    if (d && d.artistCents + d.siteCents !== c) sums = false;
    if (d && d.artistCents < Math.floor(c * 0.7)) floor = false;
  }
  ok('split line equals the checkout rules at every price', good);
  ok('artist share + site share always equals the payment', sums);
  ok('artists always keep at least 70%', floor);
  ok('bad kind refused', (await get('kind=gift&amountCents=500')).s === 400);
  ok('bad amounts refused', (await Promise.all(['abc', '5.5', '-100', '99', '1000001', ''].map((a) => get('kind=sale&amountCents=' + a)))).every((r) => r.s === 400));
  s.close();
  console.log('easypay fails=', fails);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
