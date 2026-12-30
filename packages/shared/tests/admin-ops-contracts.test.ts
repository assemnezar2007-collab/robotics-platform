import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  commerceSettingsSchema,
  createReportExportRequestSchema,
  paymentsSettingsInputSchema,
  publicSettingsDtoSchema,
} from '../src/index.js';

describe('Shared Phase 7 Analytics, Reports & Settings contracts', () => {
  it('enforces EGP-only currency on commerce settings and rejects secret keys in payments settings', () => {
    assert.equal(
      commerceSettingsSchema.safeParse({
        currency: 'USD',
        taxRatePct: 14,
        defaultShippingFeePiasters: 7_500,
        freeShippingThresholdPiasters: 200_000,
        codMaxOrderPiasters: 500_000,
        maxPendingPhysicalOrdersPerUser: 3,
      }).success,
      false
    );

    const validPartial = {
      methods: {
        instapay_manual: {
          isEnabled: true,
          onboardingStatus: 'live' as const,
          displayLabel: 'InstaPay',
          displayLabelAr: 'إنستاباي',
          sortOrder: 1,
          reservationTtlMinutes: 1440,
        },
      },
      manualInstapayAccountLabel: 'Robotics Lab Account',
      manualInstapayInstructions: 'Transfer and submit reference.',
      manualInstapayInstructionsAr: 'حوّل وأرسل الرقم المرجعي.',
    };
    // Baseline partial payload MUST pass before testing secret injection
    assert.equal(paymentsSettingsInputSchema.safeParse(validPartial).success, true);

    const withTopLevelSecret = paymentsSettingsInputSchema.safeParse({
      ...validPartial,
      paymobApiKey: 'secret-must-be-rejected',
    });
    assert.equal(withTopLevelSecret.success, false);

    const withUnknownMethodKey = paymentsSettingsInputSchema.safeParse({
      ...validPartial,
      methods: {
        ...validPartial.methods,
        stripe_secret: {
          isEnabled: true,
          onboardingStatus: 'live',
          displayLabel: 'Stripe',
          displayLabelAr: 'سترايب',
          sortOrder: 9,
          reservationTtlMinutes: 30,
        },
      },
    });
    assert.equal(withUnknownMethodKey.success, false);
  });

  it('validates public settings and report export request bounds', () => {
    const pub = publicSettingsDtoSchema.parse({
      siteName: 'Robotics Platform',
      siteNameAr: 'منصة الروبوتات',
      supportEmail: 'support@robotics.test',
      defaultLanguage: 'ar',
      maintenanceMode: false,
      currency: 'EGP',
      defaultShippingFeePiasters: 7_500,
      freeShippingThresholdPiasters: 200_000,
      enabledPaymentMethods: [
        {
          method: 'instapay_manual',
          displayLabel: 'InstaPay',
          displayLabelAr: 'إنستاباي',
          sortOrder: 1,
        },
      ],
    });
    assert.equal(pub.currency, 'EGP');

    assert.equal(
      createReportExportRequestSchema.safeParse({
        format: 'xlsx',
        days: 30,
      }).success,
      false
    );
    const exportReq = createReportExportRequestSchema.parse({
      format: 'csv',
      days: 30,
      limit: 200,
    });
    assert.equal(exportReq.format, 'csv');
  });
});
