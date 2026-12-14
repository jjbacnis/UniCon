/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Provides versioned OTP and security variants with identical semantic plain-text fallbacks.
 */
import { z } from 'zod';
import { ApplicationError } from '../errors';
import { emailLayout, escapeHtml } from './email.layout';
export const templateVersion = 'unicon-email-v1' as const;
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
  | { kind: 'otp'; code: string }
  | ({ kind: 'newSignIn' | 'sessionCompromise' } & SecurityDetails);
export const otpValidityCopy = 'This code is valid for 10 minutes from your initial request.';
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
    subject = 'Sign in to UniCon';
    footer = 'If you didn’t request this email, you can safely ignore it.';
    content = `<p style="margin:0 0 20px;font-size:22px;line-height:1.4;">Use this code to continue:</p><div style="border:2px solid #C5D0E5;border-radius:24px;padding:20px 8px;color:#15418A;font-size:36px;line-height:1.3;font-weight:700;letter-spacing:8px;white-space:nowrap;">${input.code}</div><p style="margin:64px 0 0;font-size:16px;line-height:1.5;">${otpValidityCopy}</p>`;
    text = `${subject}\n\nUse this code to continue:\n${input.code}\n\n${otpValidityCopy}\n\n${footer}\n© UniCon`;
  } else {
    const parsed = securityDetailsSchema.safeParse({
      occurredAt: input.occurredAt,
      browser: input.browser,
      os: input.os,
    });
    if (!parsed.success) throw new ApplicationError('INTERNAL_ERROR');
    subject = input.kind === 'newSignIn' ? 'New sign-in to UniCon' : 'UniCon security alert';
    const explanation =
      input.kind === 'newSignIn'
        ? 'A new session signed in to your account.'
        : 'A session was revoked after refresh credential reuse was detected.';
    footer =
      'Review your active sessions in UniCon Settings → Sessions. If this was not you, review your account security.';
    content = `<p style="font-size:18px;line-height:1.5;margin:0 0 24px;">${explanation}</p><p style="font-size:16px;line-height:1.7;overflow-wrap:anywhere;word-break:break-word;">Date/time (UTC): ${escapeHtml(parsed.data.occurredAt)}<br>Browser: ${escapeHtml(parsed.data.browser)}<br>Operating system: ${escapeHtml(parsed.data.os)}</p>`;
    text = `${subject}\n\n${explanation}\nDate/time (UTC): ${parsed.data.occurredAt}\nBrowser: ${parsed.data.browser}\nOperating system: ${parsed.data.os}\n\n${footer}\n© UniCon`;
  }
  return { subject, html: emailLayout(subject, content, footer, logoUrl), text };
}
