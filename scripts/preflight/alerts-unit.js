const path = require('path');
const ROOT = process.env.ROOT || process.cwd();
const common = require(path.join(ROOT, 'packages/common/dist/alerts'));
let fails = 0; const ok = (n, c) => { if (!c) { fails++; console.log('FAIL', n); } };
const origErr = console.error; console.error = () => {};
(async () => {
  const sent = [];
  common.__setAlertTransport(async (to, subject, text) => { sent.push({ to, subject, text }); });
  delete process.env.ALERT_EMAIL_TO; delete process.env.FOUNDERS_NOTIFY_TO;
  await common.alert('payout_failed', 'x', {});
  ok('no recipient: nothing sent, no throw', sent.length === 0);
  process.env.ALERT_EMAIL_TO = 'ops@example.com';
  await common.alert('payout_failed', 'Payout failed', { payoutId: 'p1', reason: 'no funds', stripeSecretKey: 'sk_live_abc', authorization: 'Bearer zzz', nested: { a: 1 }, multi: 'a\nb\r\nc' });
  ok('sent to the configured address', sent.length === 1 && sent[0].to === 'ops@example.com');
  ok('subject tagged', sent[0].subject.startsWith('[MHC ALERT]'));
  ok('details included', sent[0].text.includes('payoutId: p1') && sent[0].text.includes('reason: no funds'));
  ok('secrets hidden', !sent[0].text.includes('sk_live_abc') && !sent[0].text.includes('Bearer zzz') && sent[0].text.includes('stripeSecretKey: [hidden]'));
  ok('objects not dumped', sent[0].text.includes('nested: [object]'));
  ok('newlines flattened', sent[0].text.includes('multi: a b c'));
  await common.alert('payout_failed', 'Payout failed again', {});
  await common.alert('payout_failed', 'Payout failed again', {});
  ok('same type held for an hour', sent.length === 1);
  await common.alert('payment_mismatch', 'Mismatch', {});
  ok('different type still sent', sent.length === 2);
  // after the hour passes the held count is reported
  const realNow = Date.now; Date.now = () => realNow() + 61 * 60 * 1000;
  await common.alert('payout_failed', 'Payout failed once more', {});
  Date.now = realNow;
  ok('sent again after an hour', sent.length === 3);
  ok('mentions held-back alerts', /2 more alert/.test(sent[2].text));
  // a broken mail server must never throw
  common.__setAlertTransport(async () => { throw new Error('smtp down'); });
  let threw = false; try { await common.alert('x1', 'will fail', {}); } catch { threw = true; }
  ok('transport failure does not throw', !threw);
  common.__setAlertTransport(async () => new Promise(() => {}));
  const t0 = Date.now(); common.__setAlertTransport(null);
  ok('unconfigured SMTP is a quiet no-op', await (async () => { delete process.env.SMTP_HOST; await common.alert('x2', 'quiet', {}); return true; })());
  ok('cleanDetails caps size', common.cleanDetails(Object.fromEntries(Array.from({ length: 50 }, (_, i) => ['k' + i, 'v'.repeat(500)]))).split('\n').length === 20);
  console.error = origErr;
  console.log('alerts fails=', fails);
  process.exit(fails ? 1 : 0);
})();
