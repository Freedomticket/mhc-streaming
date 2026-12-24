// The sign-up form must catch, in plain words, everything the server would reject, and clean what phones mangle.
const path = require('path'); const fs = require('fs');
const ROOT = process.env.ROOT || process.cwd();
const req2 = (m) => require(require.resolve(m, { paths: [path.join(ROOT, 'services/auth-service'), path.join(ROOT, 'packages/common'), ROOT] }));
const ts = req2('typescript'); const common = req2('@mhc/common');
const m = { exports: {} };
new Function('module', 'exports', ts.transpileModule(fs.readFileSync(path.join(ROOT, 'frontend/src/lib/signup.ts'), 'utf8'), { compilerOptions: { module: 'commonjs', target: 'es2019' } }).outputText)(m, m.exports);
const { cleanSignup, signupProblem, serverProblem } = m.exports;
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const good = { username: 'artist_one', email: 'me@example.com', password: 'Str0ng!Passw0rd', confirmPassword: 'Str0ng!Passw0rd' };
ok('a good form passes', signupProblem(good) === null);
const bad = (o) => signupProblem({ ...good, ...o });
ok('short username', /at least 3/.test(bad({ username: 'ab' })));
ok('long username', /20 characters/.test(bad({ username: 'a'.repeat(21) })));
ok('username with a space', /no spaces/.test(bad({ username: 'my name' })));
ok('bad email', /valid email/.test(bad({ email: 'nope' })));
ok('short password', /at least 12/.test(bad({ password: 'Sh0rt!', confirmPassword: 'Sh0rt!' })));
ok('no capital', /capital/.test(bad({ password: 'str0ng!passw0rd', confirmPassword: 'str0ng!passw0rd' })));
ok('no lowercase', /lowercase/.test(bad({ password: 'STR0NG!PASSW0RD', confirmPassword: 'STR0NG!PASSW0RD' })));
ok('no number', /number/.test(bad({ password: 'Strong!Password', confirmPassword: 'Strong!Password' })));
ok('no symbol', /symbol/.test(bad({ password: 'Str0ngPassw0rdd', confirmPassword: 'Str0ngPassw0rdd' })));
ok('passwords differ', /do not match/.test(bad({ confirmPassword: 'Different1!Passw0rd' })));
ok('a trailing space on the email is cleaned, not rejected', signupProblem({ ...good, email: ' Me@Example.com ' }) === null && cleanSignup({ username: ' a ', email: ' Me@Example.COM ' }).email === 'me@example.com');
// the form and the server agree: whatever the form accepts, the server accepts, and the other way round
const cases = []; const pw = ['Str0ng!Passw0rd', 'short', 'alllowercase1!x', 'ALLUPPERCASE1!X', 'NoNumbers!Here!', 'NoSymbols1Here12', 'Ok1!Ok1!Ok1!Ok1!', 'a'.repeat(130)];
const un = ['artist_one', 'ab', 'bad name', 'a'.repeat(21), 'good-name', 'weird$']; const em = ['me@example.com', 'nope', 'a@b', 'x y@z.com'];
for (const p of pw) for (const u of un) for (const e of em) cases.push({ username: u, email: e, password: p, confirmPassword: p });
let agree = true, firstDisagree = '';
for (const c of cases) { const form = signupProblem(c) === null; const server = common.registerSchema.safeParse({ username: c.username, email: cleanSignup(c).email, password: c.password }).success; if (form !== server) { agree = false; firstDisagree = firstDisagree || JSON.stringify(c); } }
ok('the form accepts exactly what the server accepts (' + cases.length + ' combinations) ' + firstDisagree, agree);
// server messages
ok('server details become a readable list', serverProblem({ error: { message: 'Validation failed', details: [{ message: 'Password must contain at least one number' }, { message: 'Password must contain at least one number' }, { message: 'Username can only contain letters' }] } }) === 'Password must contain at least one number Username can only contain letters');
ok('falls back to the plain message', serverProblem({ error: { message: 'Email already in use' } }) === 'Email already in use' && serverProblem({ message: 'Nope' }) === 'Nope');
ok('nothing to say gives null', serverProblem({}) === null && serverProblem(undefined) === null);
{ const src = require('fs').readFileSync(require('path').join(process.env.ROOT || process.cwd(), 'frontend/src/lib/api.ts'), 'utf8');
  ok('a wrong password on login must NOT trigger the session-expired reload', /if \(isCredentialCall\) return Promise\.reject\(error\)/.test(src) && /login\|register\|refresh/.test(src) && src.indexOf('isCredentialCall') < src.indexOf('status === 401 && !originalRequest._retry'));
  ok('logout never reloads the login or register page it is already on', /!\/\^\\\/\(login\|register\)\/\.test\(window\.location\.pathname\)/.test(src)); }
{ const fs = require('fs'), pa = require('path'), R = process.env.ROOT || process.cwd();
  const lg = fs.readFileSync(pa.join(R, 'frontend/app/login/page.tsx'), 'utf8'), hd = fs.readFileSync(pa.join(R, 'frontend/app/components/Header.tsx'), 'utf8');
  ok('login has a show/hide password button', /showPassword \? 'text' : 'password'/.test(lg) && /Show password/.test(lg));
  { const cut = hd.indexOf('xl:hidden border-t'), act = hd.indexOf('<div className="flex items-center space-x-2 whitespace-nowrap">'), reg = hd.indexOf('href="/register"');
    ok('the sign-up button is in the always-visible part of the top bar (not behind the menu button)', act > 0 && reg > act && reg < cut); }
  ok('the top bar shows Sign Out (not Sign In) once signed in', /signedIn \?/.test(hd) && /Sign Out/.test(hd) && /access_token/.test(hd)); }
{ const fs = require('fs'), pa = require('path'), R = process.env.ROOT || process.cwd();
  const st = fs.readFileSync(pa.join(R, 'frontend/app/settings/page.tsx'), 'utf8');
  const missing = [...st.matchAll(/href="(\/[a-z][a-z0-9\/-]*)"/g)].map((m) => m[1]).filter((h) => !fs.existsSync(pa.join(R, 'frontend/app', h, 'page.tsx')));
  ok('every link on the Settings page goes to a page that exists (' + missing.join(',') + ')', missing.length === 0);
  const acct = fs.readFileSync(pa.join(R, 'frontend/app/settings/account/page.tsx'), 'utf8'), prof = fs.readFileSync(pa.join(R, 'frontend/app/settings/profile/page.tsx'), 'utf8');
  ok('Settings uses the site header and the Dashboard look (no old private top bar or red card style)', !/<nav/.test(st) && !/card-inferno/.test(st) && /#0a0a0a/.test(st));
  ok('Account page calls change-password and verify-email', /api\/auth\/change-password/.test(acct) && /api\/auth\/verify-email\/send/.test(acct));
  ok('Profile page saves through the profile endpoint', /api\.patch\('\/api\/auth\/profile'/.test(prof)); }
{ const fs = require('fs'), pa = require('path'), R = process.env.ROOT || process.cwd();
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'node_modules' || e.name === '.next' ? [] : walk(pa.join(d, e.name))) : /\.tsx$/.test(e.name) ? [pa.join(d, e.name)] : []);
  const bad = walk(pa.join(R, 'frontend/app')).filter((f) => /setError\([^\n]*data\??\.error\s*\|\|/.test(fs.readFileSync(f, 'utf8'))).map((f) => pa.relative(R, f));
  ok('no page puts the raw API error into the screen (an {code, message} object crashes React): ' + bad.join(','), bad.length === 0); }
console.log('signup fails=', fails); process.exit(fails ? 1 : 0);
