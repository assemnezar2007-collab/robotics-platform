import type { PaymentTransactionDto } from '@robotics-platform/shared';
import type { PaymentTransactionRecord } from './payment-transaction.model.js';

/**
 * PaymentTransaction DTO serializer.
 * Strictly excludes `rawMetadata` and private `receiptStorageKey` — receipts are
 * accessed exclusively through short-lived signed download URLs.
 */
export function toPaymentTransactionDto(
  record: PaymentTransactionRecord,
  options: { includeAdminFields?: boolean } = {}
): PaymentTransactionDto {
  const includeAdmin = options.includeAdminFields === true;
  return {
    id: record._id.toString(),
    orderId: record.orderId.toString(),
    userId: record.userId.toString(),
    provider: record.provider,
    paymentMethod: record.paymentMethod,
    type: record.type,
    providerIntentId: record.providerIntentId ?? null,
    providerTransactionId: record.providerTransactionId ?? null,
    referenceCode: record.referenceCode ?? null,
    referenceExpiresAt: record.referenceExpiresAt
      ? record.referenceExpiresAt.toISOString()
      : null,
    amount: record.amount,
    refundedAmount: record.refundedAmount,
    currency: record.currency,
    status: record.status,
    verificationSource: record.verificationSource ?? null,
    paymentMethodSummary: record.paymentMethodSummary ?? null,
    manualReview: record.manualReview
      ? {
          required: record.manualReview.required,
          reviewStatus: record.manualReview.reviewStatus,
          transactionReference:
            record.manualReview.transactionReference ?? null,
          senderIdentifier: record.manualReview.senderIdentifier ?? null,
          hasReceipt: Boolean(record.manualReview.receiptStorageKey),
          receiptMimeType: record.manualReview.receiptMimeType ?? null,
          receiptSizeBytes: record.manualReview.receiptSizeBytes ?? null,
          submittedAt: record.manualReview.submittedAt
            ? record.manualReview.submittedAt.toISOString()
            : null,
          reviewedBy: record.manualReview.reviewedBy
            ? record.manualReview.reviewedBy.toString()
            : null,
          reviewedAt: record.manualReview.reviewedAt
            ? record.manualReview.reviewedAt.toISOString()
            : null,
          // Internal Admin bank-verification notes are strictly excluded from non-Admin responses
          reviewNote: includeAdmin
            ? (record.manualReview.reviewNote ?? null)
            : null,
          rejectionReason: record.manualReview.rejectionReason ?? null,
        }
      : null,
    codSettlement: record.codSettlement
      ? {
          confirmedBy: record.codSettlement.confirmedBy.toString(),
          confirmedAt: record.codSettlement.confirmedAt.toISOString(),
          collectedAmount: record.codSettlement.collectedAmount,
          courierReference: record.codSettlement.courierReference ?? null,
          note: record.codSettlement.note ?? null,
        }
      : null,
    failureCode: record.failureCode ?? null,
    failureMessage: record.failureMessage ?? null,
    paidAt: record.paidAt ? record.paidAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
