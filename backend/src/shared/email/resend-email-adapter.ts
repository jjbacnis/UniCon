/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Uses native fetch with bounded retries and immutable idempotent payloads; no raw errors escape.
 */
import type { EmailAdapter, EmailMessage } from './email-adapter';
import { ApplicationError } from '../errors';
export function createResendEmailAdapter(options: {
  apiKey: string;
  timeoutMs: number;
  maxRetries: number;
  fetch?: typeof fetch;
}): EmailAdapter {
  if (
    !/^[\x21-\x7e]{1,512}$/.test(options.apiKey) ||
    !Number.isInteger(options.timeoutMs) ||
    options.timeoutMs < 100 ||
    options.timeoutMs > 30000 ||
    !Number.isInteger(options.maxRetries) ||
    options.maxRetries < 0 ||
    options.maxRetries > 2
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const transport = options.fetch ?? fetch;
  return {
    kind: 'resend',
    async send(message: Readonly<EmailMessage>, deliveryId, beforeAttempt) {
      if (!/^[a-f0-9]{24}$/.test(deliveryId)) throw new ApplicationError('INTERNAL_ERROR');
      const body = JSON.stringify({
        from: `Unicon <${message.from}>`,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
      let uncertain = false;
      let reason: 'provider' | 'timeout' | 'transport' | 'admission' = 'provider';
      for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
        try {
          if (!(await beforeAttempt()))
            return { status: uncertain ? 'unknown' : 'failed', reason: 'admission' };
        } catch {
          return { status: uncertain ? 'unknown' : 'failed', reason: 'admission' };
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), options.timeoutMs);
        let retry = false;
        try {
          const response = await transport('https://api.resend.com/emails', {
            method: 'POST',
            redirect: 'error',
            headers: {
              Authorization: `Bearer ${options.apiKey}`,
              'Content-Type': 'application/json',
              'Idempotency-Key': `unicon/${deliveryId}`,
            },
            body,
            signal: controller.signal,
          });
          if (response.ok) {
            // Bound response parsing as well as the HTTP request. Never retain provider bodies/errors.
            const reader = response.body?.getReader();
            if (!reader) throw new Error('Missing response');
            const chunks: Uint8Array[] = [];
            let size = 0;
            try {
              while (true) {
                const part = await reader.read();
                if (part.done) break;
                size += part.value.length;
                if (size > 4096) throw new Error('Oversized response');
                chunks.push(part.value);
              }
            } finally {
              await reader.cancel().catch(() => undefined);
            }
            const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (
              typeof data === 'object' &&
              data !== null &&
              'id' in data &&
              typeof data.id === 'string' &&
              /^[a-zA-Z0-9_-]{1,128}$/.test(data.id)
            )
              return { status: 'accepted', providerId: data.id };
            uncertain = true;
            retry = true;
          } else {
            await response.body?.cancel().catch(() => undefined);
            retry = response.status === 429 || response.status >= 500 || response.status === 409;
            // A 5xx/conflict may follow processing; retain uncertainty across later rejections.
            if (response.status >= 500 || response.status === 409) uncertain = true;
          }
          reason = 'provider';
        } catch {
          uncertain = true;
          retry = true;
          reason = controller.signal.aborted ? 'timeout' : 'transport';
        } finally {
          clearTimeout(timer);
        }
        if (!retry) break;
        if (attempt < options.maxRetries)
          await new Promise<void>((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
      return { status: uncertain ? 'unknown' : 'failed', reason };
    },
  };
}
