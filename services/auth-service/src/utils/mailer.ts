import nodemailer from 'nodemailer';

/** True when a provider-neutral SMTP server is configured (no Google dependency). */
export function mailConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.NOTIFY_EMAIL_USER && process.env.NOTIFY_EMAIL_PASS);
}

export async function sendMail(to: string, subject: string, html: string): Promise<void> {
  if (!mailConfigured()) throw new Error('SMTP not configured');
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.NOTIFY_EMAIL_USER, pass: process.env.NOTIFY_EMAIL_PASS },
  });
  await transport.sendMail({ from: `"MHC Streaming" <${process.env.NOTIFY_EMAIL_USER}>`, to, subject, html });
}
