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

export interface FawryProviderConfig {
  merchantCode?: string;
  securityKey?: string;
}

/**
 * Planned Egypt merchant gateway adapter for Fawry Accept (Reference Codes / Outlet Cash).
 * Disabled and fail-closed until merchant onboarding & env credentials are configured.
 */
export class FawryPaymentProvider implements IPaymentProvider {
  public readonly providerName = 'fawry' as const;
  public readonly supportedMethods: readonly PaymentMethod[] = [
    'fawry_reference_code',
  ];

  constructor(private readonly config: FawryProviderConfig = {}) {}

  isConfiguredForMethod(method: PaymentMethod): boolean {
    return (
      method === 'fawry_reference_code' &&
      Boolean(this.config.merchantCode && this.config.securityKey)
    );
  }

  async createPaymentIntent(
    input: CreatePaymentIntentInput
  ): Promise<CreatePaymentIntentResult> {
    if (!this.isConfiguredForMethod(input.paymentMethod)) {
      throw new ServiceUnavailableError(
        'Fawry Accept merchant credentials are not configured'
      );
    }
    throw new ServiceUnavailableError(
      'Fawry Accept reference generation activates upon merchant onboarding completion'
    );
  }

  async verifyAndParseWebhook(
    _input: PaymentWebhookInput
  ): Promise<ParsedPaymentWebhookEvent> {
    if (!this.config.securityKey) {
      throw new UnauthorizedError(
        'Fawry Accept security key is not configured',
        API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
      );
    }
    throw new ServiceUnavailableError(
      'Fawry Accept webhook verification activates upon merchant onboarding completion'
    );
  }
}
