export type StorageVisibility = 'public' | 'private';

export interface SignedUploadRequest {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  visibility: StorageVisibility;
  expiresInSeconds?: number;
}

export interface SignedUploadResult {
  provider: 'local' | 's3';
  storageKey: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
  /**
   * Public URL is ALWAYS `null` when `visibility === 'private'`.
   */
  publicUrl: string | null;
}

export interface SignedDownloadRequest {
  storageKey: string;
  fileName?: string;
  expiresInSeconds?: number;
  inline?: boolean;
  mimeType?: string;
}

export interface SignedDownloadResult {
  downloadUrl: string;
  expiresAt: string;
}

export interface VerifiedLocalUploadToken {
  action: 'upload';
  storageKey: string;
  mimeType: string;
  maxSizeBytes: number;
  visibility: StorageVisibility;
  exp: number;
}

export interface VerifiedLocalDownloadToken {
  action: 'download';
  storageKey: string;
  fileName?: string;
  inline?: boolean;
  mimeType?: string;
  exp: number;
}

export interface IStorageProvider {
  readonly providerName: 'local' | 's3';
  createSignedUploadUrl(
    request: SignedUploadRequest
  ): Promise<SignedUploadResult>;
  createSignedDownloadUrl(
    request: SignedDownloadRequest
  ): Promise<SignedDownloadResult>;
  deleteObject(storageKey: string): Promise<void>;
  objectExists?(
    storageKey: string,
    visibility: StorageVisibility
  ): Promise<boolean>;
}
