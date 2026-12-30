import type {
  CertificateDto,
  PublicCertificateVerificationDto,
} from '@robotics-platform/shared';
import type { CertificateRecord } from './certificate.model.js';

export function toCertificateDto(record: CertificateRecord): CertificateDto {
  return {
    id: record._id.toString(),
    certificateCode: record.certificateCode,
    userId: record.userId.toString(),
    courseId: record.courseId.toString(),
    enrollmentId: record.enrollmentId.toString(),
    recipientName: record.recipientName,
    courseTitle: record.courseTitle,
    instructorName: record.instructorName,
    issuedAt: record.issuedAt.toISOString(),
    status: record.status,
    revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
    revocationReason: record.revocationReason ?? null,
  };
}

/**
 * Public verification payload — omits internal userId/courseId/enrollmentId/revokedBy.
 */
export function toPublicCertificateVerificationDto(
  record: CertificateRecord
): PublicCertificateVerificationDto {
  return {
    certificateCode: record.certificateCode,
    recipientName: record.recipientName,
    courseTitle: record.courseTitle,
    instructorName: record.instructorName,
    issuedAt: record.issuedAt.toISOString(),
    status: record.status,
    revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
    revocationReason: record.revocationReason ?? null,
  };
}
