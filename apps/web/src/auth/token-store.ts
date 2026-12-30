import type { AccessTokenMetadataDto } from '@robotics-platform/shared';

export interface AccessTokenStore {
  getAccessToken(): string | null;
  getExpiresAtMs(): number | null;
  getEpoch(): number;
  setToken(token: AccessTokenMetadataDto, expectedEpoch?: number): boolean;
  startNewSession(token: AccessTokenMetadataDto): number;
  invalidate(): number;
}

/**
 * Strictly in-memory access-token store with a monotonic session epoch.
 *
 * Security invariants:
 * - Access tokens live exclusively in JavaScript heap memory (never localStorage,
 *   sessionStorage, IndexedDB, cookies, URLs, or BroadcastChannel).
 * - Every invalidation or new login increments `epoch`, allowing in-flight
 *   refreshes or delayed API responses to detect staleness and abort without
 *   resurrecting an invalidated session.
 */
export function createAccessTokenStore(
  now: () => number = () => Date.now(),
): AccessTokenStore {
  let accessToken: string | null = null;
  let expiresAtMs: number | null = null;
  let epoch = 0;

  return {
    getAccessToken(): string | null {
      return accessToken;
    },

    getExpiresAtMs(): number | null {
      return expiresAtMs;
    },

    getEpoch(): number {
      return epoch;
    },

    setToken(token: AccessTokenMetadataDto, expectedEpoch?: number): boolean {
      if (expectedEpoch !== undefined && expectedEpoch !== epoch) {
        return false;
      }

      accessToken = token.accessToken;
      expiresAtMs = now() + token.expiresIn * 1000;
      return true;
    },

    startNewSession(token: AccessTokenMetadataDto): number {
      epoch += 1;
      accessToken = token.accessToken;
      expiresAtMs = now() + token.expiresIn * 1000;
      return epoch;
    },

    invalidate(): number {
      epoch += 1;
      accessToken = null;
      expiresAtMs = null;
      return epoch;
    },
  };
}
