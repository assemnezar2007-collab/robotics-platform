import mongoose, { Types, type Connection } from 'mongoose';
import {
  CURRENCY_EGP,
  PAYMENT_METHODS,
  commerceSettingsSchema,
  generalSettingsSchema,
  lmsSettingsSchema,
  notificationsSettingsSchema,
  paymentsSettingsInputSchema,
  type AllSettingsDto,
  type CommerceSettingsDto,
  type GeneralSettingsDto,
  type LmsSettingsDto,
  type NotificationsSettingsDto,
  type PaymentMethod,
  type PaymentsSettingsDto,
  type PaymentsSettingsInputDto,
  type PublicSettingsDto,
  type SettingsGroup,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import { getRedisClient, isRedisReady } from '../../config/redis.js';
import {
  UnprocessableEntityError,
  ValidationError,
} from '../../errors/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import { getSettingModel, type SettingRecord } from './setting.model.js';

export type SettingsGroupPayloadMap = {
  general: GeneralSettingsDto;
  commerce: CommerceSettingsDto;
  lms: LmsSettingsDto;
  payments: PaymentsSettingsInputDto;
  notifications: NotificationsSettingsDto;
};

export function createDefaultSettings(isProduction: boolean): {
  general: GeneralSettingsDto;
  commerce: CommerceSettingsDto;
  lms: LmsSettingsDto;
  payments: PaymentsSettingsDto;
  notifications: NotificationsSettingsDto;
} {
  return {
    general: {
      siteName: 'Robotics & Electronics Platform',
      siteNameAr: 'منصة الروبوتات والإلكترونيات',
      supportEmail: 'support@robotics-platform.local',
      defaultLanguage: 'ar',
      maintenanceMode: false,
    },
    commerce: {
      currency: CURRENCY_EGP,
      taxRatePct: 0,
      defaultShippingFeePiasters: 5_000,
      freeShippingThresholdPiasters: 150_000,
      codMaxOrderPiasters: 500_000,
      maxPendingPhysicalOrdersPerUser: 3,
    },
    lms: {
      defaultMinVideoWatchPct: 80,
      allowFreeSelfEnrollment: true,
      requireAdminCourseApproval: true,
    },
    payments: {
      methods: {
        instapay_manual: {
          isEnabled: true,
          onboardingStatus: 'live',
          displayLabel: 'InstaPay (Manual Verification)',
          displayLabelAr: 'إنستا باي (مراجعة يدوية)',
          sortOrder: 1,
          reservationTtlMinutes: 1_440,
        },
        cod: {
          isEnabled: true,
          onboardingStatus: 'live',
          displayLabel: 'Cash on Delivery',
          displayLabelAr: 'الدفع عند الاستلام',
          sortOrder: 2,
          reservationTtlMinutes: 1_440,
        },
        paymob_card: {
          isEnabled: false,
          onboardingStatus: 'not_configured',
          displayLabel: 'Credit / Debit Card (Paymob)',
          displayLabelAr: 'بطاقة بنكية (باي موب)',
          sortOrder: 3,
          reservationTtlMinutes: 30,
        },
        paymob_vodafone_cash: {
          isEnabled: false,
          onboardingStatus: 'not_configured',
          displayLabel: 'Vodafone Cash (Paymob)',
          displayLabelAr: 'فودافون كاش (باي موب)',
          sortOrder: 4,
          reservationTtlMinutes: 30,
        },
        paymob_mobile_wallet: {
          isEnabled: false,
          onboardingStatus: 'not_configured',
          displayLabel: 'Mobile Wallet (Paymob)',
          displayLabelAr: 'محفظة إلكترونية (باي موب)',
          sortOrder: 5,
          reservationTtlMinutes: 30,
        },
        fawry_reference_code: {
          isEnabled: false,
          onboardingStatus: 'not_configured',
          displayLabel: 'Fawry Reference Code',
          displayLabelAr: 'كود مرجع فوري',
          sortOrder: 6,
          reservationTtlMinutes: 1_440,
        },
        mock: {
          isEnabled: !isProduction,
          onboardingStatus: 'sandbox',
          displayLabel: 'Dev Mock Gateway',
          displayLabelAr: 'بوابة دفع تجريبية للتطوير',
          sortOrder: 99,
          reservationTtlMinutes: 60,
        },
      },
      manualInstapayAccountLabel: 'Robotics Platform Official InstaPay',
      manualInstapayInstructions:
        'Transfer the exact order amount in EGP and upload your receipt screenshot along with the transaction reference.',
      manualInstapayInstructionsAr:
        'حوّل المبلغ المطلوب بالجنيه المصري بالضبط وارفع صورة إيصال التحويل مع رقم المرجع.',
    },
    notifications: {
      sendOrderConfirmationEmail: true,
      sendShippingNotificationEmail: true,
      sendCertificateIssuedEmail: true,
    },
  };
}

/**
 * Strictly validates a settings group payload against its `.strict()` Zod schema
 * so arbitrary keys, API secrets, HMAC keys, or credentials can NEVER be stored in DB.
 */
export function validateSettingsGroupPayload<G extends SettingsGroup>(
  group: G,
  payload: unknown,
  isProduction: boolean
): SettingsGroupPayloadMap[G] {
  const schemaMap = {
    general: generalSettingsSchema,
    commerce: commerceSettingsSchema,
    lms: lmsSettingsSchema,
    payments: paymentsSettingsInputSchema,
    notifications: notificationsSettingsSchema,
  } as const;

  const parsed = schemaMap[group].safeParse(payload);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => ({
      field: issue.path.join('.') || group,
      issue: issue.message,
    }));
    throw new ValidationError(
      details,
      `Invalid configuration payload for settings group "${group}"`
    );
  }

  if (group === 'payments') {
    const data = parsed.data as PaymentsSettingsInputDto;
    if (isProduction && data.methods.mock?.isEnabled) {
      throw new UnprocessableEntityError(
        'Mock payment method cannot be enabled in production'
      );
    }
    for (const [method, cfg] of Object.entries(data.methods)) {
      if (
        cfg &&
        cfg.isEnabled &&
        (cfg.onboardingStatus === 'not_configured' ||
          cfg.onboardingStatus === 'pending_kyc')
      ) {
        throw new UnprocessableEntityError(
          `Payment method "${method}" cannot be enabled while onboardingStatus is "${cfg.onboardingStatus}"`
        );
      }
    }
  }

  return parsed.data as SettingsGroupPayloadMap[G];
}

export function projectPublicSettings(
  all: AllSettingsDto,
  isProduction: boolean
): PublicSettingsDto {
  const enabledPaymentMethods = PAYMENT_METHODS.filter((method) => {
    if (isProduction && method === 'mock') return false;
    return Boolean(all.payments.methods[method]?.isEnabled);
  })
    .map((method) => {
      const cfg = all.payments.methods[method]!;
      return {
        method,
        displayLabel: cfg.displayLabel,
        displayLabelAr: cfg.displayLabelAr,
        sortOrder: cfg.sortOrder,
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    siteName: all.general.siteName,
    siteNameAr: all.general.siteNameAr,
    supportEmail: all.general.supportEmail,
    defaultLanguage: all.general.defaultLanguage,
    maintenanceMode: all.general.maintenanceMode,
    currency: all.commerce.currency,
    defaultShippingFeePiasters: all.commerce.defaultShippingFeePiasters,
    freeShippingThresholdPiasters: all.commerce.freeShippingThresholdPiasters,
    enabledPaymentMethods,
  };
}

export interface SettingsServiceDeps {
  auditService: AuditService;
  isProduction?: boolean;
  connection?: Connection;
  cacheTtlMs?: number;
}

export class SettingsService {
  private readonly auditService: AuditService;
  private readonly isProduction: boolean;
  private readonly connection: Connection;
  private readonly cacheTtlMs: number;
  private initPromise: Promise<void> | null = null;
  private cachedAll: { value: AllSettingsDto; expiresAt: number } | null = null;

  constructor(deps: SettingsServiceDeps) {
    this.auditService = deps.auditService;
    this.isProduction = deps.isProduction ?? false;
    this.connection = deps.connection ?? mongoose.connection;
    this.cacheTtlMs = deps.cacheTtlMs ?? 30_000;
  }

  private get SettingModel() {
    return getSettingModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.SettingModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private get redisCacheKey(): string {
    const dbScope = this.connection.name || 'default';
    return `settings:all:v1:${dbScope}`;
  }

  async invalidateCache(): Promise<void> {
    this.cachedAll = null;
    try {
      if (isRedisReady()) {
        const client = getRedisClient();
        await client?.call?.('DEL', this.redisCacheKey);
      }
    } catch {
      // Ignore transient Redis cache invalidation errors; local cache is already cleared.
    }
  }

  async getAllSettings(): Promise<AllSettingsDto> {
    if (this.cachedAll && Date.now() < this.cachedAll.expiresAt) {
      return structuredClone(this.cachedAll.value);
    }

    try {
      if (isRedisReady()) {
        const client = getRedisClient();
        const raw = await client?.call?.('GET', this.redisCacheKey);
        if (typeof raw === 'string' && raw.length > 0) {
          const parsed = JSON.parse(raw) as AllSettingsDto;
          if (this.isProduction && parsed.payments?.methods?.mock) {
            parsed.payments.methods.mock.isEnabled = false;
          }
          this.cachedAll = {
            value: structuredClone(parsed),
            expiresAt: Date.now() + this.cacheTtlMs,
          };
          return parsed;
        }
      }
    } catch {
      // Fall through to MongoDB source of truth on Redis unavailability.
    }

    await this.ensureModelsReady();
    const defaults = createDefaultSettings(this.isProduction);
    const docs = await this.SettingModel.find({})
      .lean<SettingRecord[]>()
      .exec();

    let latestUpdatedAt = new Date(0);
    const byGroup = new Map<SettingsGroup, SettingRecord>();
    for (const doc of docs) {
      byGroup.set(doc.group, doc);
      if (doc.updatedAt && doc.updatedAt.getTime() > latestUpdatedAt.getTime()) {
        latestUpdatedAt = doc.updatedAt;
      }
    }

    const generalParsed = generalSettingsSchema.safeParse(
      byGroup.get('general')?.data
    );
    const commerceParsed = commerceSettingsSchema.safeParse(
      byGroup.get('commerce')?.data
    );
    const lmsParsed = lmsSettingsSchema.safeParse(byGroup.get('lms')?.data);
    const paymentsParsed = paymentsSettingsInputSchema.safeParse(
      byGroup.get('payments')?.data
    );
    const notificationsParsed = notificationsSettingsSchema.safeParse(
      byGroup.get('notifications')?.data
    );

    // Ensure all known payment methods stay present even if a partial map was saved
    const mergedPaymentMethods: PaymentsSettingsDto['methods'] = {
      ...defaults.payments.methods,
    };
    if (paymentsParsed.success) {
      for (const method of PAYMENT_METHODS) {
        const stored = paymentsParsed.data.methods[method as PaymentMethod];
        if (stored) {
          mergedPaymentMethods[method] = stored;
        }
      }
    }
    // Hard production invariant: mock is never enabled in production even if DB was migrated from staging
    if (this.isProduction && mergedPaymentMethods.mock) {
      mergedPaymentMethods.mock = {
        ...mergedPaymentMethods.mock,
        isEnabled: false,
      };
    }

    const payments: PaymentsSettingsDto = paymentsParsed.success
      ? {
          ...paymentsParsed.data,
          methods: mergedPaymentMethods,
        }
      : defaults.payments;

    const all: AllSettingsDto = {
      general: generalParsed.success ? generalParsed.data : defaults.general,
      commerce: commerceParsed.success
        ? commerceParsed.data
        : defaults.commerce,
      lms: lmsParsed.success ? lmsParsed.data : defaults.lms,
      payments,
      notifications: notificationsParsed.success
        ? notificationsParsed.data
        : defaults.notifications,
      updatedAt:
        latestUpdatedAt.getTime() > 0
          ? latestUpdatedAt.toISOString()
          : new Date().toISOString(),
    };

    this.cachedAll = {
      value: structuredClone(all),
      expiresAt: Date.now() + this.cacheTtlMs,
    };

    try {
      if (isRedisReady()) {
        const client = getRedisClient();
        await client?.call?.(
          'SET',
          this.redisCacheKey,
          JSON.stringify(all),
          'PX',
          this.cacheTtlMs
        );
      }
    } catch {
      // Non-fatal: in-process cache and MongoDB remain authoritative.
    }

    return structuredClone(all);
  }

  async getPublicSettings(): Promise<PublicSettingsDto> {
    const all = await this.getAllSettings();
    return projectPublicSettings(all, this.isProduction);
  }

  async updateSettingsGroup(
    auth: AuthContext,
    group: SettingsGroup,
    rawPayload: unknown,
    meta: RequestMetadata = {}
  ): Promise<AllSettingsDto> {
    await this.ensureModelsReady();

    const validated = validateSettingsGroupPayload(
      group,
      rawPayload,
      this.isProduction
    );

    const beforeAll = await this.getAllSettings();
    const beforeGroup = beforeAll[group];

    let dataToPersist: Record<string, unknown> = validated as Record<
      string,
      unknown
    >;

    if (group === 'payments') {
      const payVal = validated as PaymentsSettingsInputDto;
      const mergedMethods: PaymentsSettingsDto['methods'] = {
        ...beforeAll.payments.methods,
        ...payVal.methods,
      };
      if (this.isProduction && mergedMethods.mock) {
        mergedMethods.mock = { ...mergedMethods.mock, isEnabled: false };
      }
      dataToPersist = {
        ...payVal,
        methods: mergedMethods,
      };
    }

    await this.SettingModel.findOneAndUpdate(
      { group },
      {
        $set: {
          group,
          data: dataToPersist,
          updatedBy: new Types.ObjectId(auth.userId),
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).exec();

    await this.invalidateCache();

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'settings.updated',
      resourceType: 'setting',
      resourceId: group,
      before: beforeGroup as unknown as Record<string, unknown>,
      after: dataToPersist,
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return this.getAllSettings();
  }
}
