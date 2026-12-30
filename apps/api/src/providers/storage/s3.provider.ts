import { ServiceUnavailableError } from '../../errors/index.js';
import type {
  IStorageProvider,
  SignedDownloadRequest,
  SignedDownloadResult,
  SignedUploadRequest,
  SignedUploadResult,
} from './storage.interface.js';

export interface S3StorageProviderConfig {
  bucket?: string;
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  publicBaseUrl?: string;
}

/**
 * S3/R2-compatible storage adapter boundary.
 * Fails closed cleanly until production object-storage credentials are supplied
 * via environment variables.
 */
export class S3StorageProvider implements IStorageProvider {
  public readonly providerName = 's3' as const;

  constructor(private readonly config: S3StorageProviderConfig) {}

  private assertConfigured(): void {
    if (
      !this.config.bucket ||
      !this.config.region ||
      !this.config.accessKeyId ||
      !this.config.secretAccessKey
    ) {
      throw new ServiceUnavailableError(
        'S3/R2 object storage credentials are not configured in environment variables'
      );
    }
  }

  async createSignedUploadUrl(
    _request: SignedUploadRequest
  ): Promise<SignedUploadResult> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'S3 presigned upload requires @aws-sdk/s3-request-presigner configuration during production onboarding'
    );
  }

  async createSignedDownloadUrl(
    _request: SignedDownloadRequest
  ): Promise<SignedDownloadResult> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'S3 presigned download requires @aws-sdk/s3-request-presigner configuration during production onboarding'
    );
  }

  async deleteObject(_storageKey: string): Promise<void> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'S3 object deletion requires @aws-sdk/client-s3 configuration during production onboarding'
    );
  }
}
