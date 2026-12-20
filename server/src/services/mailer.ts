import { createTransport } from 'nodemailer';
import type { Env } from '../config/env';

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(email: Email): Promise<void>;
}

export class SmtpMailer implements Mailer {
  private readonly transport;

  constructor(private readonly env: Pick<Env, 'SMTP_URL' | 'MAIL_FROM'>) {
    this.transport = createTransport(env.SMTP_URL);
  }

  async send(email: Email): Promise<void> {
    await this.transport.sendMail({ from: this.env.MAIL_FROM, ...email });
  }
}

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_TIMEOUT_MS = 15_000;

/** Accepts `Name <address>` or a bare address. */
export function parseSender(value: string): { name: string; email: string } {
  const match = /^(.*)<([^<>]+)>$/.exec(value.trim());
  return {
    name: match?.[1]?.trim().replace(/^"(.*)"$/, '$1') || 'Chat',
    email: (match?.[2] ?? value).trim(),
  };
}

/** Sends over HTTPS, for hosts that block the SMTP ports. */
export class BrevoMailer implements Mailer {
  constructor(private readonly env: Pick<Env, 'BREVO_API_KEY' | 'MAIL_FROM'>) {}

  async send({ to, subject, text, html }: Email): Promise<void> {
    const res = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': this.env.BREVO_API_KEY },
      body: JSON.stringify({
        sender: parseSender(this.env.MAIL_FROM),
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
    });
    if (!res.ok) {
      const reason = (await res.text()).slice(0, 300);
      throw new Error(`Brevo refused the email (${res.status}): ${reason}`);
    }
  }
}

export function createMailer(env: Env): Mailer {
  return env.BREVO_API_KEY ? new BrevoMailer(env) : new SmtpMailer(env);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

interface ActionEmail {
  to: string;
  name: string;
  subject: string;
  message: string;
  action: string;
  url: string;
  footer: string;
}

function actionEmail({ to, name, subject, message, action, url, footer }: ActionEmail): Email {
  return {
    to,
    subject,
    text: `Hi ${name},\n\n${message}\n\n${action}: ${url}\n\n${footer}\n`,
    html: `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#0f172a;max-width:480px">
<p>Hi ${escapeHtml(name)},</p>
<p>${escapeHtml(message)}</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#0f766e;color:#ffffff;text-decoration:none">${escapeHtml(action)}</a></p>
<p style="color:#475569;font-size:14px">${escapeHtml(footer)}</p>
</div>`,
  };
}

export function verificationEmail(to: string, name: string, url: string): Email {
  return actionEmail({
    to,
    name,
    url,
    subject: 'Verify your email address',
    message: 'Confirm this address to start chatting.',
    action: 'Verify email',
    footer: 'The link works for 24 hours. If you did not sign up, ignore this email.',
  });
}

export function passwordResetEmail(to: string, name: string, url: string): Email {
  return actionEmail({
    to,
    name,
    url,
    subject: 'Reset your password',
    message: 'Someone asked to reset the password for your account.',
    action: 'Choose a new password',
    footer:
      'The link works once, for 1 hour. If this was not you, ignore this email and your password stays the same.',
  });
}
