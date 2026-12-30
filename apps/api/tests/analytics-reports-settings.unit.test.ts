import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ReportTableDto } from '@robotics-platform/shared';
import {
  formatCsvCell,
  generateReportCsv,
  generateReportPdf,
} from '../src/modules/reports/report-formatter.js';
import {
  createDefaultSettings,
  projectPublicSettings,
  validateSettingsGroupPayload,
} from '../src/modules/settings/settings.service.js';

describe('Phase 7 Reports CSV & PDF Formatter (unit)', () => {
  it('neutralizes CSV formula injection across all dangerous prefixes and quotes RFC-4180 cells', () => {
    assert.equal(formatCsvCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
    assert.equal(formatCsvCell('+SUM(A1:A10)'), "'+SUM(A1:A10)");
    assert.equal(formatCsvCell('-2+3'), "'-2+3");
    assert.equal(formatCsvCell('@HYPERLINK("http://evil")'), `"'@HYPERLINK(""http://evil"")"`);
    assert.equal(formatCsvCell('\t=1+1'), "'\t=1+1");
    assert.equal(formatCsvCell('   =IMPORTXML("http://x")'), `"'   =IMPORTXML(""http://x"")"`);
    assert.equal(formatCsvCell('Arduino, Uno "R3"'), '"Arduino, Uno ""R3"""');
    assert.equal(formatCsvCell('Safe Text'), 'Safe Text');
    assert.equal(formatCsvCell(1250), '1250');
    assert.equal(formatCsvCell(true), 'true');
    assert.equal(formatCsvCell(null), '');
  });

  it('generates RFC-4180 CSV buffer with formula-safe headers and cells', () => {
    const table: ReportTableDto = {
      reportType: 'sales',
      generatedAt: '2026-04-15T10:00:00.000Z',
      columns: [
        { key: 'orderNumber', label: 'Order Number' },
        { key: 'customer', label: 'Customer' },
        { key: 'grandTotalEgp', label: 'Total (EGP)' },
      ],
      rows: [
        {
          orderNumber: 'ORD-2026-0001',
          customer: '=HYPERLINK("https://phish.test","Click")',
          grandTotalEgp: '250.00',
        },
        {
          orderNumber: 'ORD-2026-0002',
          customer: 'Ali, Hassan',
          grandTotalEgp: '150.00',
        },
      ],
      summary: { ordersCount: 2 },
    };

    const csv = generateReportCsv(table).toString('utf8');
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length, 3);
    assert.equal(lines[0], 'Order Number,Customer,Total (EGP)');
    assert.ok(lines[1]!.includes(`"'=HYPERLINK(""https://phish.test"",""Click"")"`));
    assert.equal(lines[2], 'ORD-2026-0002,"Ali, Hassan",150.00');
  });

  it('generates valid multi-page PDF 1.4 tabular report for large datasets', () => {
    const rows = Array.from({ length: 65 }, (_, i) => ({
      sku: `SKU-${String(i + 1).padStart(3, '0')}`,
      onHand: 10 + i,
      available: 8 + i,
    }));

    const table: ReportTableDto = {
      reportType: 'inventory',
      generatedAt: '2026-04-15T10:00:00.000Z',
      columns: [
        { key: 'sku', label: 'SKU' },
        { key: 'onHand', label: 'On Hand' },
        { key: 'available', label: 'Available' },
      ],
      rows,
      summary: { skuCount: 65, lowStockCount: 3 },
    };

    const pdf = generateReportPdf(table);
    const text = pdf.toString('utf8');
    assert.ok(text.startsWith('%PDF-1.4\n'));
    assert.ok(text.includes('xref\n'));
    assert.ok(text.trimEnd().endsWith('%%EOF'));
    assert.ok(text.includes('SKU-001'));
    assert.ok(text.includes('SKU-065'));
    assert.ok(text.includes('\\(Page 2\\)'));
    const countMatch = text.match(/\/Count (\d+)/);
    assert.ok(countMatch && Number(countMatch[1]) >= 2);
  });
});

describe('Phase 7 Settings Zero-Secret Validation & Public Projection (unit)', () => {
  it('rejects secret fields and non-EGP currency via strict group schemas', () => {
    const defaults = createDefaultSettings(false);

    assert.throws(() =>
      validateSettingsGroupPayload(
        'payments',
        {
          ...defaults.payments,
          paymobApiKey: 'sk_live_secret_must_never_be_stored',
        },
        false
      )
    );

    assert.throws(() =>
      validateSettingsGroupPayload(
        'notifications',
        {
          ...defaults.notifications,
          smtpPassword: 'super-secret-password',
        },
        false
      )
    );

    assert.throws(() =>
      validateSettingsGroupPayload(
        'commerce',
        {
          ...defaults.commerce,
          currency: 'USD',
        },
        false
      )
    );
  });

  it('rejects enabling mock payment method in production mode and unconfigured/pending_kyc gateways', () => {
    const defaults = createDefaultSettings(true);
    assert.throws(() =>
      validateSettingsGroupPayload(
        'payments',
        {
          ...defaults.payments,
          methods: {
            ...defaults.payments.methods,
            mock: {
              ...defaults.payments.methods.mock,
              isEnabled: true,
            },
          },
        },
        true
      )
    );

    assert.throws(() =>
      validateSettingsGroupPayload(
        'payments',
        {
          ...defaults.payments,
          methods: {
            paymob_card: {
              ...defaults.payments.methods.paymob_card,
              isEnabled: true,
              onboardingStatus: 'not_configured',
            },
          },
        },
        false
      )
    );

    assert.throws(() =>
      validateSettingsGroupPayload(
        'payments',
        {
          ...defaults.payments,
          methods: {
            fawry_reference_code: {
              ...defaults.payments.methods.fawry_reference_code,
              isEnabled: true,
              onboardingStatus: 'pending_kyc',
            },
          },
        },
        false
      )
    );

    // Partial update of a valid configured method succeeds cleanly
    const partialOk = validateSettingsGroupPayload(
      'payments',
      {
        methods: {
          instapay_manual: {
            ...defaults.payments.methods.instapay_manual,
            sortOrder: 1,
          },
        },
        manualInstapayAccountLabel: defaults.payments.manualInstapayAccountLabel,
        manualInstapayInstructions: defaults.payments.manualInstapayInstructions,
        manualInstapayInstructionsAr:
          defaults.payments.manualInstapayInstructionsAr,
      },
      false
    );
    assert.equal(partialOk.methods.instapay_manual?.isEnabled, true);
  });

  it('projects safe public settings without mock in production and sorted by sortOrder', () => {
    const defaults = createDefaultSettings(false);
    const all = {
      ...defaults,
      updatedAt: '2026-04-15T10:00:00.000Z',
    };

    const pubProd = projectPublicSettings(all, true);
    assert.equal(pubProd.currency, 'EGP');
    assert.ok(
      pubProd.enabledPaymentMethods.every((m) => m.method !== 'mock')
    );
    assert.deepEqual(
      pubProd.enabledPaymentMethods.map((m) => m.method),
      ['instapay_manual', 'cod']
    );
    assert.equal('manualInstapayAccountLabel' in pubProd, false);
  });
});
