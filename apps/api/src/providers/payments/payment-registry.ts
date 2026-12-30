import {
  API_ERROR_CODES,
  type PaymentMethod,
  type PaymentProvider,
  type PublicPaymentMethodDto,
} from '@robotics-platform/shared';
import { UnprocessableEntityError } from '../../errors/index.js';
import { CodPaymentProvider } from './cod.provider.js';
import { FawryPaymentProvider } from './fawry.provider.js';
import { InstaPayPaymentProvider } from './instapay.provider.js';
import { MockPaymentProvider } from './mock.provider.js';
import {
  toPublicPaymentMethodDto,
  type IPaymentProvider,
  type PaymentMethodActivationConfig,
} from './payment.interface.js';
import { PaymobPaymentProvider } from './paymob.provider.js';

export interface PaymentRegistryOptions {
  isProduction: boolean;
  mockWebhookSecret: string;
  enableMockInNonProd?: boolean;
  codMaxOrderAmountPiasters?: number;
  manualReservationTtlMinutes?: number;
  onlineReservationTtlMinutes?: number;
  instaPayInstructionsEn?: string;
  instaPayInstructionsAr?: string;
  enabledMethodsOverride?: Partial<Record<PaymentMethod, boolean>>;
}

export class PaymentProviderRegistry {
  private readonly providers = new Map<PaymentProvider, IPaymentProvider>();
  private readonly methodConfigs = new Map<
    PaymentMethod,
    PaymentMethodActivationConfig
  >();
  public readonly codMaxOrderAmountPiasters: number;

  constructor(options: PaymentRegistryOptions) {
    this.codMaxOrderAmountPiasters =
      options.codMaxOrderAmountPiasters ?? 500_000; // EGP 5,000 default V1 cap

    const manualTtl = options.manualReservationTtlMinutes ?? 1440; // 24h default
    const onlineTtl = options.onlineReservationTtlMinutes ?? 30;

    const instaPay = new InstaPayPaymentProvider({
      ...(options.instaPayInstructionsEn
        ? { instructionsEn: options.instaPayInstructionsEn }
        : {}),
      ...(options.instaPayInstructionsAr
        ? { instructionsAr: options.instaPayInstructionsAr }
        : {}),
      ...(process.env.INSTAPAY_MERCHANT_WEBHOOK_SECRET
        ? { merchantWebhookSecret: process.env.INSTAPAY_MERCHANT_WEBHOOK_SECRET }
        : {}),
    });
    const cod = new CodPaymentProvider();
    const mock = new MockPaymentProvider({
      isProduction: options.isProduction,
      webhookSecret: options.mockWebhookSecret,
    });
    const paymob = new PaymobPaymentProvider({
      ...(process.env.PAYMOB_API_KEY ? { apiKey: process.env.PAYMOB_API_KEY } : {}),
      ...(process.env.PAYMOB_HMAC_SECRET
        ? { hmacSecret: process.env.PAYMOB_HMAC_SECRET }
        : {}),
      ...(process.env.PAYMOB_CARD_INTEGRATION_ID
        ? { cardIntegrationId: process.env.PAYMOB_CARD_INTEGRATION_ID }
        : {}),
      ...(process.env.PAYMOB_WALLET_INTEGRATION_ID
        ? { walletIntegrationId: process.env.PAYMOB_WALLET_INTEGRATION_ID }
        : {}),
    });
    const fawry = new FawryPaymentProvider({
      ...(process.env.FAWRY_MERCHANT_CODE
        ? { merchantCode: process.env.FAWRY_MERCHANT_CODE }
        : {}),
      ...(process.env.FAWRY_SECURITY_KEY
        ? { securityKey: process.env.FAWRY_SECURITY_KEY }
        : {}),
    });

    this.providers.set('instapay', instaPay);
    this.providers.set('cod', cod);
    this.providers.set('mock', mock);
    this.providers.set('paymob', paymob);
    this.providers.set('fawry', fawry);

    const overrides = options.enabledMethodsOverride ?? {};
    const instaInstructions = instaPay.getInstructions();

    const configs: PaymentMethodActivationConfig[] = [
      {
        method: 'instapay_manual',
        provider: 'instapay',
        isEnabled: overrides.instapay_manual ?? true,
        displayLabel: 'InstaPay (Manual Bank Verification)',
        displayLabelAr: 'إنستاباي (تحويل بنكي بمراجعة يدوية)',
        description:
          'Transfer via InstaPay and submit your reference number for Admin bank-statement verification.',
        descriptionAr:
          'حوّل عبر إنستاباي وأرسل الرقم المرجعي لتأكيد الدفع بعد المراجعة البنكية.',
        requiresManualReview: true,
        physicalOnly: false,
        reservationTtlMinutes: manualTtl,
        instructions: instaInstructions.en,
        instructionsAr: instaInstructions.ar,
      },
      {
        method: 'cod',
        provider: 'cod',
        isEnabled: overrides.cod ?? true,
        displayLabel: 'Cash on Delivery (EGP)',
        displayLabelAr: 'الدفع نقداً عند الاستلام (جنيه مصري)',
        description:
          'Pay cash in EGP directly to the courier upon hardware delivery (physical items only).',
        descriptionAr:
          'ادفع نقداً للمندوب عند استلام مكونات الهاردوير (للمنتجات المادية فقط).',
        requiresManualReview: false,
        physicalOnly: true,
        reservationTtlMinutes: manualTtl,
        instructions: null,
        instructionsAr: null,
      },
      {
        method: 'paymob_card',
        provider: 'paymob',
        isEnabled: overrides.paymob_card ?? false,
        displayLabel: 'Bank Card (Paymob)',
        displayLabelAr: 'بطاقة بنكية (Paymob)',
        description: 'Visa / Mastercard / Meeza via Paymob.',
        descriptionAr: 'الدفع عبر فيزا وماستركارد وميزة بواسطة Paymob.',
        requiresManualReview: false,
        physicalOnly: false,
        reservationTtlMinutes: onlineTtl,
        instructions: null,
        instructionsAr: null,
      },
      {
        method: 'paymob_vodafone_cash',
        provider: 'paymob',
        isEnabled: overrides.paymob_vodafone_cash ?? false,
        displayLabel: 'Vodafone Cash (via Paymob)',
        displayLabelAr: 'فودافون كاش (عبر Paymob)',
        description: 'Pay using Vodafone Cash mobile wallet via Paymob.',
        descriptionAr: 'الدفع بمحفظة فودافون كاش عبر بوابة Paymob.',
        requiresManualReview: false,
        physicalOnly: false,
        reservationTtlMinutes: onlineTtl,
        instructions: null,
        instructionsAr: null,
      },
      {
        method: 'paymob_mobile_wallet',
        provider: 'paymob',
        isEnabled: overrides.paymob_mobile_wallet ?? false,
        displayLabel: 'Mobile Wallet (Paymob)',
        displayLabelAr: 'محفظة إلكترونية (Paymob)',
        description: 'Egyptian mobile wallets via Paymob.',
        descriptionAr: 'المحافظ الإلكترونية المصرية عبر Paymob.',
        requiresManualReview: false,
        physicalOnly: false,
        reservationTtlMinutes: onlineTtl,
        instructions: null,
        instructionsAr: null,
      },
      {
        method: 'fawry_reference_code',
        provider: 'fawry',
        isEnabled: overrides.fawry_reference_code ?? false,
        displayLabel: 'Fawry Reference Code',
        displayLabelAr: 'كود الدفع عبر فوري',
        description: 'Generate a Fawry Accept reference code and pay at any Fawry outlet.',
        descriptionAr: 'احصل على كود دفع فوري وادفع من أي منفذ فوري.',
        requiresManualReview: false,
        physicalOnly: false,
        reservationTtlMinutes: manualTtl,
        instructions: null,
        instructionsAr: null,
      },
      {
        method: 'mock',
        provider: 'mock',
        // Hard-disabled in production regardless of override
        isEnabled:
          !options.isProduction &&
          (overrides.mock ?? options.enableMockInNonProd ?? true),
        displayLabel: 'Mock Gateway (Dev/Test Only)',
        displayLabelAr: 'بوابة تجريبية (للتطوير والاختبار فقط)',
        description: 'Simulated payment provider for automated testing and local development.',
        descriptionAr: 'بوابة دفع تجريبية مخصصة لبيئة التطوير والاختبار فقط.',
        requiresManualReview: false,
        physicalOnly: false,
        reservationTtlMinutes: onlineTtl,
        instructions: null,
        instructionsAr: null,
      },
    ];

    for (const cfg of configs) {
      this.methodConfigs.set(cfg.method, cfg);
    }
  }

  getProvider(providerName: PaymentProvider): IPaymentProvider | undefined {
    return this.providers.get(providerName);
  }

  getMockProvider(): MockPaymentProvider {
    return this.providers.get('mock') as MockPaymentProvider;
  }

  listEligibleMethods(context: {
    hasPhysicalItems?: boolean;
    hasDigitalItems?: boolean;
    grandTotal?: number;
  } = {}): PublicPaymentMethodDto[] {
    const eligible: PublicPaymentMethodDto[] = [];
    for (const cfg of this.methodConfigs.values()) {
      if (!cfg.isEnabled) continue;
      const provider = this.providers.get(cfg.provider);
      if (!provider || !provider.isConfiguredForMethod(cfg.method)) continue;

      if (cfg.physicalOnly && context.hasDigitalItems === true) {
        continue;
      }
      if (
        cfg.method === 'cod' &&
        context.grandTotal !== undefined &&
        context.grandTotal > this.codMaxOrderAmountPiasters
      ) {
        continue;
      }
      eligible.push(toPublicPaymentMethodDto(cfg));
    }
    return eligible;
  }

  resolveForCheckout(params: {
    method: PaymentMethod;
    hasPhysicalItems: boolean;
    hasDigitalItems: boolean;
    grandTotal: number;
  }): {
    provider: IPaymentProvider;
    config: PaymentMethodActivationConfig;
  } {
    const cfg = this.methodConfigs.get(params.method);
    if (!cfg) {
      throw new UnprocessableEntityError(
        `Unsupported payment method: ${params.method}`,
        API_ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE
      );
    }

    // Check digital restriction explicitly first for clear canonical COD error code
    if (cfg.method === 'cod' && params.hasDigitalItems) {
      throw new UnprocessableEntityError(
        'Cash on Delivery is not allowed when the cart contains digital courses or course bundles',
        API_ERROR_CODES.COD_NOT_ALLOWED_FOR_DIGITAL
      );
    }

    if (cfg.method === 'cod' && !params.hasPhysicalItems) {
      throw new UnprocessableEntityError(
        'Cash on Delivery requires at least one physical hardware item',
        API_ERROR_CODES.COD_NOT_ALLOWED_FOR_DIGITAL
      );
    }

    const provider = this.providers.get(cfg.provider);
    if (!cfg.isEnabled || !provider || !provider.isConfiguredForMethod(cfg.method)) {
      throw new UnprocessableEntityError(
        `Payment method "${params.method}" is not enabled or configured`,
        API_ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE
      );
    }

    if (
      cfg.method === 'cod' &&
      params.grandTotal > this.codMaxOrderAmountPiasters
    ) {
      throw new UnprocessableEntityError(
        `Cash on Delivery orders cannot exceed ${this.codMaxOrderAmountPiasters / 100} EGP`,
        API_ERROR_CODES.PAYMENT_LIMIT_EXCEEDED
      );
    }

    return { provider, config: cfg };
  }
}
