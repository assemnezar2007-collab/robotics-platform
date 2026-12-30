import { API_ERROR_CODES, type PaymentMethod } from '@robotics-platform/shared';
import {
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../errors/index.js';
import type {
  CreatePaymentIntentInput,
  CreatePaymentIntentResult,
  IPaymentProvider,
  ParsedPaymentWebhookEvent,
  PaymentWebhookInput,
} from './payment.interface.js';

export interface InstaPayProviderConfig {
  instructionsEn?: string;
  instructionsAr?: string;
  merchantWebhookSecret?: string;
}

const DEFAULT_INSTRUCTIONS_EN =
  'Transfer the exact order total in EGP via InstaPay, then submit your transaction reference (and optional transfer receipt) on your order page. Your order remains pending until an Admin independently verifies the transfer against our bank statement.';
const DEFAULT_INSTRUCTIONS_AR =
  'قم بتحويل المبلغ الإجمالي للطلب بدقة بالجنيه المصري عبر إنستاباي، ثم أدخل الرقم المرجعي للعملية (ويمكنك إرفاق صورة إيصال التحويل اختيارياً) في صفحة الطلب. يبقى الطلب قيد المراجعة حتى تتحقق الإدارة من التحويل في كشف الحساب البنكي.';

/**
 * Foundation-stage InstaPay adapter (`instapay_manual`).
 * Extensible for future authorized InstaPay merchant QR / Request-to-Pay webhooks.
 * Never hardcodes personal or production bank credentials in source code.
 */
export class InstaPayPaymentProvider implements IPaymentProvider {
  public readonly providerName = 'instapay' as const;
  public readonly supportedMethods: readonly PaymentMethod[] = [
    'instapay_manual',
  ];

  constructor(private readonly config: InstaPayProviderConfig = {}) {}

  getInstructions(): { en: string; ar: string } {
    return {
      en: this.config.instructionsEn ?? DEFAULT_INSTRUCTIONS_EN,
      ar: this.config.instructionsAr ?? DEFAULT_INSTRUCTIONS_AR,
    };
  }

  isConfiguredForMethod(method: PaymentMethod): boolean {
    return method === 'instapay_manual';
  }

  async createPaymentIntent(
    input: CreatePaymentIntentInput
  ): Promise<CreatePaymentIntentResult> {
    if (input.paymentMethod !== 'instapay_manual') {
      throw new ServiceUnavailableError(
        `Unsupported InstaPay payment method: ${input.paymentMethod}`
      );
    }
    const instructions = this.getInstructions();
    return {
      providerIntentId: `ipm_${input.orderNumber}`,
      referenceCode: null,
      referenceExpiresAt: input.expiresAt,
      paymentMethodSummary: 'InstaPay Manual Transfer',
      nextAction: {
        type: 'manual_transfer',
        redirectUrl: null,
        referenceCode: null,
        instructions: instructions.en,
        instructionsAr: instructions.ar,
      },
    };
  }

  async verifyAndParseWebhook(
    _input: PaymentWebhookInput
  ): Promise<ParsedPaymentWebhookEvent> {
    if (!this.config.merchantWebhookSecret) {
      throw new UnauthorizedError(
        'Authorized InstaPay merchant webhook is not configured',
        API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
      );
    }
    throw new ServiceUnavailableError(
      'Authorized InstaPay QR/RTP webhooks activate upon merchant onboarding'
    );
  }
}
