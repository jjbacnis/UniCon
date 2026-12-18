/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Renders the shared table-based inline-CSS shell; logo originates from design/assets/branding/icon.svg.
 */
import { ApplicationError } from '../errors';
export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? '',
  );
}
export function checkedLogoUrl(value: string): string {
  try {
    const url = new URL(value);
    if (
      value.length > 512 ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.pathname.endsWith('.png')
    )
      throw new Error();
    return url.href;
  } catch {
    throw new ApplicationError('INTERNAL_ERROR');
  }
}
export function emailLayout(
  title: string,
  content: string,
  footer: string,
  logoUrl: string,
): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>@media screen and (min-width:480px){.otp-code{letter-spacing:20px!important;}}</style></head><body style="margin:0;padding:0;background:#ffffff;color:#111827;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;"><tr><td align="center" style="padding:32px 16px;"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:collapse;"><tr><td align="center" style="padding:8px 0 20px;"><img src="${escapeHtml(checkedLogoUrl(logoUrl))}" width="112" height="109" alt="Unicon" style="display:block;width:112px;height:109px;border:0;"></td></tr><tr><td align="center"><h1 style="margin:0;font-size:32px;line-height:1.25;font-weight:700;">${escapeHtml(title)}</h1></td></tr><tr><td align="center" style="padding:64px 0;">${content}</td></tr><tr><td align="center" style="padding:20px 0;border-top:2px solid #15418A;font-size:16px;line-height:1.5;">${escapeHtml(footer)}</td></tr><tr><td align="center" style="color:#F9A531;padding:0 0 16px;font-size:18px;font-weight:700;">© Unicon</td></tr></table></td></tr></table></body></html>`;
}
