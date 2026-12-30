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

/**
 * Physical-only Cash on Delivery (`cod`) adapter.
 * CRITICAL INVARIANT: COD orders are NEVER marked `paid` at creation.
 * Settlement happens strictly via Admin `POST /api/v1/admin/orders/:id/cod-collect`.
 */
export class CodPaymentProvider implements IPaymentProvider {
  public readonly providerName = 'cod' as const;
  public readonly supportedMethods: readonly PaymentMethod[] = ['cod'];

  isConfiguredForMethod(method: PaymentMethod): boolean {
    return method === 'cod';
  }

  async createPaymentIntent(
    input: CreatePaymentIntentInput
  ): Promise<CreatePaymentIntentResult> {
    if (input.paymentMethod !== 'cod') {
      throw new ServiceUnavailableError(`Unsupported COD method: ${input.paymentMethod}`);
    }
    return {
      providerIntentId: `cod_${input.orderNumber}`,
      referenceCode: null,
      referenceExpiresAt: null,
      paymentMethodSummary: 'Cash on Delivery (EGP)',
      nextAction: {
        type: 'cod_pending',
        redirectUrl: null,
        referenceCode: null,
        instructions:
          'Pay in cash (EGP) directly to the courier upon physical hardware delivery.',
        instructionsAr:
          'ادفع نقداً بالجنيه المصري للمندوب عند استلام مكونات الهاردوير.',
      },
    };
  }

  async verifyAndParseWebhook(
    _input: PaymentWebhookInput
  ): Promise<ParsedPaymentWebhookEvent> {
    throw new UnauthorizedError(
      'Cash on Delivery does not accept external webhooks',
      API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
    );
  }
}
