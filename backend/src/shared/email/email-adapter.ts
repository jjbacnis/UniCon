/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines provider-independent bounded email outcomes; acceptance is not delivery.
 */
export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}
export type DeliveryOutcome =
  | { status: 'accepted'; providerId: string }
  | {
      status: 'failed' | 'unknown';
      reason: 'provider' | 'timeout' | 'transport' | 'admission' | 'render';
    };
export interface EmailAdapter {
  readonly kind: 'fake' | 'resend';
  send(
    message: Readonly<EmailMessage>,
    deliveryId: string,
    beforeAttempt: () => Promise<boolean>,
  ): Promise<DeliveryOutcome>;
}
