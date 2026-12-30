import type {
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
  PublicPaymentMethodDto,
} from '@robotics-platform/shared';

export interface PaymentMethodActivationConfig {
  method: PaymentMethod;
  provider: PaymentProvider;
  isEnabled: boolean;
  displayLabel: string;
  displayLabelAr: string;
  description: string;
  descriptionAr: string;
  requiresManualReview: boolean;
  physicalOnly: boolean;
  reservationTtlMinutes: number;
  instructions: string | null;
  instructionsAr: string | null;
}

export interface CreatePaymentIntentInput {
  orderId: string;
  orderNumber: string;
  paymentTransactionId: string;
  paymentMethod: PaymentMethod;
  amount: number; // EGP piasters
  currency: 'EGP';
  customerEmail: string;
  customerName: string;
  customerPhone?: string | null;
  expiresAt: Date;
}

export interface CreatePaymentIntentResult {
  providerIntentId: string | null;
  referenceCode: string | null;
  referenceExpiresAt: Date | null;
  paymentMethodSummary: string;
  nextAction: {
    type:
      | 'redirect'
      | 'manual_transfer'
      | 'reference_code'
      | 'cod_pending'
      | 'mock_confirm';
    redirectUrl: string | null;
    referenceCode: string | null;
    instructions: string | null;
    instructionsAr: string | null;
  };
}

export interface PaymentWebhookInput {
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
}

export interface ParsedPaymentWebhookEvent {
  provider: PaymentProvider;
  providerEventId: string;
  eventType: string;
  orderId?: string | null;
  paymentTransactionId?: string | null;
  providerIntentId?: string | null;
  providerTransactionId?: string | null;
  referenceCode?: string | null;
  status: Extract<PaymentStatus, 'paid' | 'failed' | 'cancelled' | 'processing'>;
  amount?: number;
  currency?: string;
  failureCode?: string | null;
  failureMessage?: string | null;
}

export interface RefundPaymentInput {
  orderId: string;
  orderNumber: string;
  paymentMethod: PaymentMethod;
  providerTransactionId: string | null;
  amount: number; // EGP piasters
  currency: 'EGP';
  reason: string;
  idempotencyKey: string;
}

export interface RefundPaymentResult {
  providerRefundId: string | null;
  status: 'refunded';
  mode: 'gateway' | 'manual_recorded';
}

export interface IPaymentProvider {
  readonly providerName: PaymentProvider;
  readonly supportedMethods: readonly PaymentMethod[];
  isConfiguredForMethod(method: PaymentMethod): boolean;
  createPaymentIntent(
    input: CreatePaymentIntentInput
  ): Promise<CreatePaymentIntentResult>;
  verifyAndParseWebhook(
    input: PaymentWebhookInput
  ): Promise<ParsedPaymentWebhookEvent>;
  refundPayment?(input: RefundPaymentInput): Promise<RefundPaymentResult>;
}

export function toPublicPaymentMethodDto(
  cfg: PaymentMethodActivationConfig
): PublicPaymentMethodDto {
  return {
    method: cfg.method,
    provider: cfg.provider,
    displayLabel: cfg.displayLabel,
    displayLabelAr: cfg.displayLabelAr,
    description: cfg.description,
    descriptionAr: cfg.descriptionAr,
    requiresManualReview: cfg.requiresManualReview,
    physicalOnly: cfg.physicalOnly,
    reservationTtlMinutes: cfg.reservationTtlMinutes,
    instructions: cfg.instructions,
    instructionsAr: cfg.instructionsAr,
  };
}
