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

export interface PaymobProviderConfig {
  apiKey?: string;
  hmacSecret?: string;
  cardIntegrationId?: string;
  walletIntegrationId?: string;
}

/**
 * Planned Egypt merchant gateway adapter for Paymob (Cards, Vodafone Cash, Mobile Wallets).
 * Disabled and fail-closed until merchant onboarding & env credentials are configured.
 */
export class PaymobPaymentProvider implements IPaymentProvider {
  public readonly providerName = 'paymob' as const;
  public readonly supportedMethods: readonly PaymentMethod[] = [
    'paymob_card',
    'paymob_vodafone_cash',
    'paymob_mobile_wallet',
  ];

  constructor(private readonly config: PaymobProviderConfig = {}) {}

  isConfiguredForMethod(method: PaymentMethod): boolean {
    if (!this.config.apiKey || !this.config.hmacSecret) {
      return false;
    }
    if (method === 'paymob_card') {
      return Boolean(this.config.cardIntegrationId);
    }
    if (
      method === 'paymob_vodafone_cash' ||
      method === 'paymob_mobile_wallet'
    ) {
      return Boolean(this.config.walletIntegrationId);
    }
    return false;
  }

  async createPaymentIntent(
    input: CreatePaymentIntentInput
  ): Promise<CreatePaymentIntentResult> {
    if (!this.isConfiguredForMethod(input.paymentMethod)) {
      throw new ServiceUnavailableError(
        'Paymob merchant credentials are not configured'
      );
    }
    throw new ServiceUnavailableError(
      'Paymob payment initiation activates upon merchant onboarding completion'
    );
  }

  async verifyAndParseWebhook(
    _input: PaymentWebhookInput
  ): Promise<ParsedPaymentWebhookEvent> {
    if (!this.config.hmacSecret) {
      throw new UnauthorizedError(
        'Paymob HMAC secret is not configured',
        API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
      );
    }
    throw new ServiceUnavailableError(
      'Paymob webhook processing activates upon merchant onboarding completion'
    );
  }
}
