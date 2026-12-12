import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import argon2 from 'argon2';
import { PASSWORD_MAX_LENGTH } from '@robotics-platform/shared';

/**
 * OWASP Password Storage Cheat Sheet recommended Argon2id baseline for web APIs:
 *   - Variant: Argon2id (hybrid resistance against GPU & side-channel attacks)
 *   - Memory:  19 MiB (19,456 KiB)
 *   - Time:    2 iterations
 *   - Lanes:   1 thread (parallelism)
 *   - Output:  32-byte (256-bit) derived hash with 16-byte random salt
 */
export const ARGON2ID_PARAMS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
  saltLength: 16,
} as const);

/**
 * Strict bounds enforced on encoded Argon2id PHC strings BEFORE invoking native
 * Argon2 verification, preventing CPU/memory DoS from hostile or corrupted hashes
 * while still allowing approved future parameter upgrades and legacy rehashing.
 */
export const ARGON2ID_VERIFICATION_BOUNDS = Object.freeze({
  version: 19,
  maxEncodedLength: 256,
  minMemoryCost: 8_192, // 8 MiB
  maxMemoryCost: 131_072, // 128 MiB
  minTimeCost: 1,
  maxTimeCost: 10,
  minParallelism: 1,
  maxParallelism: 4,
  minSaltBytes: 16,
  maxSaltBytes: 32,
  minHashBytes: 32,
  maxHashBytes: 64,
} as const);

const PASSWORD_MAX_UTF8_BYTES = 512;
const PHC_PARAMS_REGEX = /^m=([1-9]\d*),t=([1-9]\d*),p=([1-9]\d*)$/;
const PHC_UNPADDED_BASE64_REGEX = /^[A-Za-z0-9+/]+$/;

export const DEFAULT_SECURE_TOKEN_BYTES = 32;
export const MIN_SECURE_TOKEN_BYTES = 16;
export const MAX_SECURE_TOKEN_BYTES = 128;

const MAX_OPAQUE_TOKEN_INPUT_LENGTH = 4_096;
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;

export interface ParsedArgon2idHash {
  version: number;
  memoryCost: number;
  timeCost: number;
  parallelism: number;
  saltBytes: number;
  hashBytes: number;
}

function decodeCanonicalUnpaddedBase64ByteLength(segment: string): number | null {
  if (
    segment.length === 0 ||
    segment.length % 4 === 1 ||
    !PHC_UNPADDED_BASE64_REGEX.test(segment)
  ) {
    return null;
  }

  const decoded = Buffer.from(segment, 'base64');
  if (decoded.length === 0) {
    return null;
  }

  // Ensure canonical PHC base64 encoding without trailing non-zero padding bits or garbage.
  const reencoded = decoded.toString('base64').replace(/=+$/, '');
  if (reencoded !== segment) {
    return null;
  }

  return decoded.length;
}

/**
 * Strictly parses and validates an Argon2id PHC string (`$argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>`)
 * against approved version, parameter, salt-length, hash-length, and total-length bounds.
 * Returns `null` if the string is malformed, oversized, uses an unsupported variant/version,
 * or specifies parameters outside `ARGON2ID_VERIFICATION_BOUNDS`.
 */
export function parseAndValidateArgon2idHash(
  passwordHash: unknown
): ParsedArgon2idHash | null {
  if (
    typeof passwordHash !== 'string' ||
    passwordHash.length === 0 ||
    passwordHash.length > ARGON2ID_VERIFICATION_BOUNDS.maxEncodedLength
  ) {
    return null;
  }

  const parts = passwordHash.split('$');
  if (parts.length !== 6) {
    return null;
  }

  const [leading, variant, versionPart, paramsPart, saltPart, hashPart] = parts;
  if (
    leading !== '' ||
    variant !== 'argon2id' ||
    versionPart !== `v=${ARGON2ID_VERIFICATION_BOUNDS.version}` ||
    !paramsPart ||
    !saltPart ||
    !hashPart
  ) {
    return null;
  }

  const paramsMatch = PHC_PARAMS_REGEX.exec(paramsPart);
  if (!paramsMatch) {
    return null;
  }

  const memoryCost = Number(paramsMatch[1]);
  const timeCost = Number(paramsMatch[2]);
  const parallelism = Number(paramsMatch[3]);

  if (
    !Number.isSafeInteger(memoryCost) ||
    !Number.isSafeInteger(timeCost) ||
    !Number.isSafeInteger(parallelism)
  ) {
    return null;
  }

  if (
    memoryCost < ARGON2ID_VERIFICATION_BOUNDS.minMemoryCost ||
    memoryCost > ARGON2ID_VERIFICATION_BOUNDS.maxMemoryCost ||
    timeCost < ARGON2ID_VERIFICATION_BOUNDS.minTimeCost ||
    timeCost > ARGON2ID_VERIFICATION_BOUNDS.maxTimeCost ||
    parallelism < ARGON2ID_VERIFICATION_BOUNDS.minParallelism ||
    parallelism > ARGON2ID_VERIFICATION_BOUNDS.maxParallelism
  ) {
    return null;
  }

  const saltBytes = decodeCanonicalUnpaddedBase64ByteLength(saltPart);
  if (
    saltBytes === null ||
    saltBytes < ARGON2ID_VERIFICATION_BOUNDS.minSaltBytes ||
    saltBytes > ARGON2ID_VERIFICATION_BOUNDS.maxSaltBytes
  ) {
    return null;
  }

  const hashBytes = decodeCanonicalUnpaddedBase64ByteLength(hashPart);
  if (
    hashBytes === null ||
    hashBytes < ARGON2ID_VERIFICATION_BOUNDS.minHashBytes ||
    hashBytes > ARGON2ID_VERIFICATION_BOUNDS.maxHashBytes
  ) {
    return null;
  }

  return {
    version: ARGON2ID_VERIFICATION_BOUNDS.version,
    memoryCost,
    timeCost,
    parallelism,
    saltBytes,
    hashBytes,
  };
}

function assertValidPasswordForHashing(password: unknown): asserts password is string {
  if (typeof password !== 'string') {
    throw new TypeError('Password must be a string');
  }

  if (password.length === 0) {
    throw new RangeError('Password must not be empty');
  }

  if (
    password.length > PASSWORD_MAX_LENGTH ||
    Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_UTF8_BYTES
  ) {
    throw new RangeError(
      `Password exceeds maximum allowed length of ${PASSWORD_MAX_LENGTH} characters`
    );
  }
}

/**
 * Hashes a user password using Argon2id with explicitly reviewed OWASP parameters.
 * Never logs or echoes plaintext password input in error messages.
 */
export async function hashPassword(password: string): Promise<string> {
  assertValidPasswordForHashing(password);
  return argon2.hash(password, ARGON2ID_PARAMS);
}

/**
 * Verifies a plaintext password against a stored Argon2id PHC hash.
 * Strictly validates the PHC format, version, parameter bounds, salt/hash byte
 * lengths, and max encoded length BEFORE invoking native Argon2 verification.
 */
export async function verifyPassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  if (typeof password !== 'string' || typeof passwordHash !== 'string') {
    return false;
  }

  if (
    password.length === 0 ||
    password.length > PASSWORD_MAX_LENGTH ||
    Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_UTF8_BYTES
  ) {
    return false;
  }

  if (parseAndValidateArgon2idHash(passwordHash) === null) {
    return false;
  }

  try {
    return await argon2.verify(passwordHash, password);
  } catch {
    return false;
  }
}

/**
 * Checks whether an existing valid Argon2id hash was created with weaker parameters
 * than the current `ARGON2ID_PARAMS` and should be transparently upgraded on login.
 */
export function needsPasswordRehash(passwordHash: string): boolean {
  if (parseAndValidateArgon2idHash(passwordHash) === null) {
    return false;
  }

  try {
    return argon2.needsRehash(passwordHash, ARGON2ID_PARAMS);
  } catch {
    return false;
  }
}

/**
 * Generates a cryptographically secure URL-safe random token using Node.js CSPRNG.
 * Defaults to 32 random bytes (256 bits of entropy) encoded as unpadded base64url.
 */
export function generateSecureToken(
  byteLength = DEFAULT_SECURE_TOKEN_BYTES
): string {
  if (
    typeof byteLength !== 'number' ||
    !Number.isSafeInteger(byteLength) ||
    byteLength < MIN_SECURE_TOKEN_BYTES ||
    byteLength > MAX_SECURE_TOKEN_BYTES
  ) {
    throw new RangeError(
      `Token byteLength must be an integer between ${MIN_SECURE_TOKEN_BYTES} and ${MAX_SECURE_TOKEN_BYTES}`
    );
  }

  return randomBytes(byteLength).toString('base64url');
}

/**
 * Computes a deterministic SHA-256 hex digest for high-entropy opaque tokens
 * (such as refresh, email-verification, and password-reset tokens).
 *
 * Strictly separated from `hashPassword()` — NEVER use this function for user passwords.
 */
export function hashToken(rawToken: string): string {
  if (typeof rawToken !== 'string') {
    throw new TypeError('Token must be a string');
  }

  if (rawToken.length === 0 || rawToken.length > MAX_OPAQUE_TOKEN_INPUT_LENGTH) {
    throw new RangeError(
      `Token length must be between 1 and ${MAX_OPAQUE_TOKEN_INPUT_LENGTH} characters`
    );
  }

  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

/**
 * Performs constant-time comparison of two fixed-length SHA-256 hex digests.
 * Safely returns `false` on malformed or mismatched-length inputs without throwing.
 */
export function compareTokenHashes(
  expectedHashHex: string,
  actualHashHex: string
): boolean {
  if (typeof expectedHashHex !== 'string' || typeof actualHashHex !== 'string') {
    return false;
  }

  if (
    !SHA256_HEX_REGEX.test(expectedHashHex) ||
    !SHA256_HEX_REGEX.test(actualHashHex)
  ) {
    return false;
  }

  const expectedBuffer = Buffer.from(expectedHashHex, 'hex');
  const actualBuffer = Buffer.from(actualHashHex, 'hex');

  if (expectedBuffer.length !== 32 || actualBuffer.length !== 32) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, actualBuffer);
}

/**
 * Hashes an incoming opaque token and compares its SHA-256 digest against a stored
 * hex digest in constant time. Safely returns `false` for malformed inputs.
 */
export function verifyTokenHash(
  rawToken: string,
  storedHashHex: string
): boolean {
  if (
    typeof rawToken !== 'string' ||
    rawToken.length === 0 ||
    rawToken.length > MAX_OPAQUE_TOKEN_INPUT_LENGTH
  ) {
    return false;
  }

  if (typeof storedHashHex !== 'string' || !SHA256_HEX_REGEX.test(storedHashHex)) {
    return false;
  }

  const candidateHashHex = hashToken(rawToken);
  return compareTokenHashes(storedHashHex, candidateHashHex);
}
