/**
 * Operator alerts: a short plain email when money or security looks wrong.
 *
 *   alert('payout_failed', 'A payout failed', { payoutId, reason })
 *
 * - Always logs a line starting with [ALERT] (visible in Render logs).
 * - Emails ALERT_EMAIL_TO (falls back to FOUNDERS_NOTIFY_TO) through the same SMTP settings as the
 *   rest of the site. No third-party alert service, no Google dependency.
 * - At most one email per alert type per hour; the next email says how many were held back.
 * - Never throws. A broken mail server must not break a payment.
 * - Secrets are stripped from the details before anything is logged or sent.
 */

const WINDOW_MS = 60 * 60 * 1000;
const SECRET_KEY = /secret|token|password|passwd|key|authorization|cookie|signature|card|iban|ssn|tin/i;

type Transport = (to: string, subject: string, text: string) => Promise<void>;
let testTransport: Transport | null = null;
const lastSent = new Map<string, { at: number; held: number }>();

/** Test hook: capture alerts instead of emailing. Pass null to restore. */
export function __setAlertTransport(t: Transport | null): void {
  testTransport = t;
  lastSent.clear();
}

export function alertConfigured(): boolean {
  return !!(alertRecipient() && process.env.SMTP_HOST && process.env.NOTIFY_EMAIL_USER && process.env.NOTIFY_EMAIL_PASS);
}

function alertRecipient(): string {
  return (process.env.ALERT_EMAIL_TO || process.env.FOUNDERS_NOTIFY_TO || '').trim();
}

export function cleanDetails(details: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(details)) {
    const key = k.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40);
    if (!key) continue;
    let val = SECRET_KEY.test(key) ? '[hidden]' : typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : v == null ? '' : '[object]';
    val = val.replace(/[\r\n\t]+/g, ' ').slice(0, 200);
    lines.push(`${key}: ${val}`);
  }
  return lines.slice(0, 20).join('\n');
}

async function defaultTransport(to: string, subject: string, text: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodemailer = require('nodemailer');
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.NOTIFY_EMAIL_USER, pass: process.env.NOTIFY_EMAIL_PASS },
  });
  await transport.sendMail({ from: `"MHC Alerts" <${process.env.NOTIFY_EMAIL_USER}>`, to, subject, text });
}

export async function alert(type: string, summary: string, details: Record<string, unknown> = {}): Promise<void> {
  try {
    const safeType = type.replace(/[^a-z0-9_]/gi, '').slice(0, 40) || 'unknown';
    const body = cleanDetails(details);
    console.error(`[ALERT] ${safeType}: ${summary.slice(0, 200)}${body ? ' | ' + body.replace(/\n/g, ' | ') : ''}`);

    const to = alertRecipient();
    const transport = testTransport ?? (alertConfigured() ? defaultTransport : null);
    if (!to || !transport) return;

    const now = Date.now();
    const prev = lastSent.get(safeType);
    if (prev && now - prev.at < WINDOW_MS) { prev.held++; return; }
    const held = prev?.held ?? 0;
    lastSent.set(safeType, { at: now, held: 0 });

    const service = (process.env.SERVICE_NAME || process.env.RENDER_SERVICE_NAME || 'mhc').slice(0, 60);
    const text = [
      summary.slice(0, 300),
      '',
      body,
      '',
      `Service: ${service}`,
      `Time (UTC): ${new Date(now).toISOString()}`,
      held ? `${held} more alert(s) of this type were held back in the last hour.` : '',
      'Look in the Render logs for lines starting with [ALERT] for more.',
    ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i !== a.length - 1)).join('\n');
    await Promise.race([
      transport(to, `[MHC ALERT] ${summary.slice(0, 120)}`, text),
      new Promise<void>((_, rej) => setTimeout(() => rej(new Error('alert email timed out')), 10000)),
    ]);
  } catch (e) {
    console.error('[ALERT] could not send alert email:', (e as Error)?.message);
  }
}

/** Alert on crashes nobody caught. Call once at service start. */
export function installCrashAlerts(serviceName: string): void {
  process.env.SERVICE_NAME = process.env.SERVICE_NAME || serviceName;
  process.on('unhandledRejection', (reason) => {
    void alert('unhandled_rejection', `${serviceName}: unhandled error`, { reason: String((reason as any)?.message || reason) });
  });
  process.on('uncaughtException', (err) => {
    void alert('uncaught_exception', `${serviceName}: crashed`, { error: String(err?.message || err) }).finally(() => process.exit(1));
  });
}
