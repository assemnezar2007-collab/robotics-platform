import crypto from 'node:crypto';
import { API_ERROR_CODES, type PaymentMethod } from '@robotics-platform/shared';
import {
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from '../../errors/index.js';
import type {
  CreatePaymentIntentInput,
  CreatePaymentIntentResult,
  IPaymentProvider,
  ParsedPaymentWebhookEvent,
  PaymentWebhookInput,
  RefundPaymentInput,
  RefundPaymentResult,
} from './payment.interface.js';

export interface MockPaymentProviderConfig {
  isProduction: boolean;
  webhookSecret: string;
}

/**
 * Dev/Test-only mock payment provider.
 * SECURITY INVARIANT: Hard-disabled whenever `isProduction === true`.
 */
export class MockPaymentProvider implements IPaymentProvider {
  public readonly providerName = 'mock' as const;
  public readonly supportedMethods: readonly PaymentMethod[] = ['mock'];

  constructor(private readonly config: MockPaymentProviderConfig) {}

  private assertNotProduction(): void {
    if (this.config.isProduction) {
      throw new ServiceUnavailableError(
        'Mock payment provider is permanently disabled in production'
      );
    }
  }

  isConfiguredForMethod(method: PaymentMethod): boolean {
    return !this.config.isProduction && method === 'mock';
  }

  async createPaymentIntent(
    input: CreatePaymentIntentInput
  ): Promise<CreatePaymentIntentResult> {
    this.assertNotProduction();
    const intentId = `mock_intent_${input.orderNumber}`;
    return {
      providerIntentId: intentId,
      referenceCode: `MOCK-${input.orderNumber}`,
      referenceExpiresAt: input.expiresAt,
      paymentMethodSummary: 'Mock Test Gateway (Dev/Test Only)',
      nextAction: {
        type: 'mock_confirm',
        redirectUrl: null,
        referenceCode: `MOCK-${input.orderNumber}`,
        instructions:
          'Development/test mock payment initialized. Confirm via signed POST /api/v1/webhooks/payments/mock.',
        instructionsAr:
          'تم تهيئة دفع تجريبي للتطوير فقط. يتم التأكيد عبر Webhook موقّع.',
      },
    };
  }

  signWebhookBody(rawBody: Buffer): string {
    return crypto
      .createHmac('sha256', this.config.webhookSecret)
      .update(rawBody)
      .digest('hex');
  }

  async verifyAndParseWebhook(
    input: PaymentWebhookInput
  ): Promise<ParsedPaymentWebhookEvent> {
    this.assertNotProduction();

    const sigHeader = input.headers['x-mock-payment-signature'];
    const received = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
    if (!received || typeof received !== 'string') {
      throw new UnauthorizedError(
        'Missing mock payment webhook signature',
        API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
      );
    }

    const expected = this.signWebhookBody(input.rawBody);
    const a = Buffer.from(received, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedError(
        'Invalid mock payment webhook signature',
        API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(input.rawBody.toString('utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      throw new ValidationError(
        [{ field: 'body', issue: 'Invalid JSON webhook payload' }],
        'Invalid JSON webhook payload'
      );
    }

    const providerEventId = String(parsed.eventId ?? '').trim();
    const status = parsed.status;
    if (!providerEventId) {
      throw new ValidationError(
        [{ field: 'eventId', issue: 'eventId is required' }],
        'eventId is required'
      );
    }
    if (
      status !== 'paid' &&
      status !== 'failed' &&
      status !== 'cancelled' &&
      status !== 'processing'
    ) {
      throw new ValidationError(
        [{ field: 'status', issue: 'Unsupported mock payment status' }],
        'Unsupported mock payment status'
      );
    }

    const providerTransactionId =
      typeof parsed.providerTransactionId === 'string' &&
      parsed.providerTransactionId.trim()
        ? parsed.providerTransactionId.trim()
        : null;

    return {
      provider: 'mock',
      providerEventId,
      eventType: `mock.payment.${status}`,
      orderId:
        typeof parsed.orderId === 'string' && parsed.orderId.trim()
          ? parsed.orderId.trim()
          : null,
      paymentTransactionId:
        typeof parsed.paymentTransactionId === 'string' &&
        parsed.paymentTransactionId.trim()
          ? parsed.paymentTransactionId.trim()
          : null,
      providerIntentId:
        typeof parsed.providerIntentId === 'string' &&
        parsed.providerIntentId.trim()
          ? parsed.providerIntentId.trim()
          : null,
      providerTransactionId,
      status,
      ...(typeof parsed.amount === 'number' ? { amount: parsed.amount } : {}),
      ...(typeof parsed.currency === 'string'
        ? { currency: parsed.currency }
        : {}),
      failureCode:
        typeof parsed.failureCode === 'string' ? parsed.failureCode : null,
      failureMessage:
        typeof parsed.failureMessage === 'string'
          ? parsed.failureMessage
          : null,
    };
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentResult> {
    this.assertNotProduction();
    return {
      providerRefundId: `mock_refund_${input.orderNumber}_${input.idempotencyKey.slice(0, 8)}`,
      status: 'refunded',
      mode: 'gateway',
    };
  }
}
