/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Provides versioned OTP and security variants with identical semantic plain-text fallbacks.
 */
import { z } from 'zod';
import { ApplicationError } from '../errors';
import { emailLayout, escapeHtml } from './email.layout';
export const templateVersion = 'unicon-email-v2' as const;
const safeText = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
export const securityDetailsSchema = z.strictObject({
  occurredAt: z.iso.datetime(),
  browser: safeText,
  os: safeText,
});
export type SecurityDetails = z.output<typeof securityDetailsSchema>;
export type TemplateInput =
  | { kind: 'otp'; code: string; lifetimeSeconds: number }
  | ({ kind: 'newSignIn' | 'sessionCompromise' } & SecurityDetails);
/** Derive from immutable original challenge timestamps, never resend time or current deployment settings. */
export function otpValidityCopy(lifetimeSeconds: number): string {
  if (!Number.isSafeInteger(lifetimeSeconds) || lifetimeSeconds < 1 || lifetimeSeconds > 86400)
    throw new ApplicationError('INTERNAL_ERROR');
  const minutes = lifetimeSeconds / 60;
  const value = Number.isInteger(minutes) ? minutes : lifetimeSeconds;
  const unit = Number.isInteger(minutes) ? 'minute' : 'second';
  return `This code is valid for ${value} ${unit}${value === 1 ? '' : 's'} from your initial request.`;
}
export function formatSecurityTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new ApplicationError('INTERNAL_ERROR');
  const day = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${day}, at ${time} (UTC)`;
}
export function renderEmail(
  input: TemplateInput,
  logoUrl: string,
  version: string = templateVersion,
) {
  if (version !== templateVersion) throw new ApplicationError('EMAIL_DELIVERY_UNAVAILABLE');
  let subject: string, content: string, text: string, footer: string;
  if (input.kind === 'otp') {
    if (!/^[0-9]{6}$/.test(input.code) || input.code.length !== 6)
      throw new ApplicationError('INTERNAL_ERROR');
    subject = 'Sign in to Unicon';
    const validity = otpValidityCopy(input.lifetimeSeconds);
    footer = 'If you didn’t request this email, you can safely ignore it.';
    content = `<p style="margin:0 0 20px;font-size:22px;line-height:1.4;">Use this code to continue:</p><div class="otp-code" style="border:2px solid #C5D0E5;border-radius:24px;padding:20px 8px;color:#15418A;font-size:36px;line-height:1.3;font-weight:700;letter-spacing:8px;white-space:nowrap;">${input.code}</div><p style="margin:64px 0 0;font-size:16px;line-height:1.5;">${validity}</p>`;
    text = `${subject}\n\nUse this code to continue:\n${input.code}\n\n${validity}\n\n${footer}\n© Unicon`;
  } else {
    const parsed = securityDetailsSchema.safeParse({
      occurredAt: input.occurredAt,
      browser: input.browser,
      os: input.os,
    });
    if (!parsed.success) throw new ApplicationError('INTERNAL_ERROR');
    subject = input.kind === 'newSignIn' ? 'New sign-in to Unicon' : 'Unicon security alert';
    const explanation =
      input.kind === 'newSignIn'
        ? 'A new session signed in to your account.'
        : 'A session was revoked after refresh credential reuse was detected.';
    footer =
      'Review your active sessions in Unicon Settings → Sessions. If this was not you, review your account security.';
    const occurredAt = formatSecurityTime(parsed.data.occurredAt);
    content = `<p style="font-size:18px;line-height:1.5;margin:0 0 24px;">${explanation}</p><p style="font-size:16px;line-height:1.7;overflow-wrap:anywhere;word-break:break-word;">Date/time: ${escapeHtml(occurredAt)}<br>Browser: ${escapeHtml(parsed.data.browser)}<br>Operating system: ${escapeHtml(parsed.data.os)}</p>`;
    text = `${subject}\n\n${explanation}\nDate/time: ${occurredAt}\nBrowser: ${parsed.data.browser}\nOperating system: ${parsed.data.os}\n\n${footer}\n© Unicon`;
  }
  return { subject, html: emailLayout(subject, content, footer, logoUrl), text };
}
