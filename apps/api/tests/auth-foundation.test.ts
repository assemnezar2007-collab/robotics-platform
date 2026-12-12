import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test, { describe } from 'node:test';
import argon2 from 'argon2';
import { SignJWT } from 'jose';
import {
  API_ERROR_CODES,
  PASSWORD_MAX_LENGTH,
  accessTokenMetadataSchema,
} from '@robotics-platform/shared';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/logger/logger.js';
import {
  ARGON2ID_PARAMS,
  ARGON2ID_VERIFICATION_BOUNDS,
  compareTokenHashes,
  generateSecureToken,
  hashPassword,
  hashToken,
  needsPasswordRehash,
  parseAndValidateArgon2idHash,
  verifyPassword,
  verifyTokenHash,
} from '../src/utils/crypto.js';
import {
  DEFAULT_JWT_AUDIENCE,
  DEFAULT_JWT_ISSUER,
  JWT_ACCESS_ALGORITHM,
  JWT_ACCESS_TYP,
  JwtVerificationError,
  createJwtConfigFromEnv,
  parseJwtDurationToSeconds,
  signAccessToken,
  verifyAccessToken,
  type JwtAccessConfig,
} from '../src/utils/jwt.js';

const TEST_SECRET = 'test-only-deterministic-jwt-signing-secret-32+bytes!';
const OTHER_SECRET = 'different-deterministic-jwt-signing-secret-32+bytes!';

function createMemoryLogger(level: 'info' | 'warn' | 'error' = 'info') {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString('utf8'));
      cb();
    },
  });
  const logger = createLogger({ nodeEnv: 'test', logLevel: level }, sink);
  return {
    logger,
    getOutput: () => lines.join('\n'),
  };
}

describe('Cryptography foundation — Argon2id password hashing (unit)', () => {
  test('hashes passwords with Argon2id OWASP parameters, unique salts, and verifies correctly', async () => {
    const plain = 'RoboticsLab#2026';
    const hash1 = await hashPassword(plain);
    const hash2 = await hashPassword(plain);

    assert.notEqual(hash1, plain);
    assert.notEqual(hash1, hash2);
    assert.match(
      hash1,
      new RegExp(
        `^\\$argon2id\\$v=19\\$m=${ARGON2ID_PARAMS.memoryCost},t=${ARGON2ID_PARAMS.timeCost},p=${ARGON2ID_PARAMS.parallelism}\\$`
      )
    );

    assert.equal(await verifyPassword(plain, hash1), true);
    assert.equal(await verifyPassword(plain, hash2), true);
    assert.equal(await verifyPassword('WrongPassword#2026', hash1), false);
    assert.equal(await verifyPassword('roboticslab#2026', hash1), false);
    assert.equal(needsPasswordRehash(hash1), false);
  });

  test('handles Unicode passwords and enforces input boundaries without echoing plaintext secrets', async () => {
    const unicodePass = 'مفتاح-روبوت-2026!';
    const hash = await hashPassword(unicodePass);
    assert.equal(await verifyPassword(unicodePass, hash), true);

    await assert.rejects(() => hashPassword(''), /must not be empty/i);
    await assert.rejects(
      () => hashPassword(null as unknown as string),
      /must be a string/i
    );

    const oversizedSecret = `SecretPrefix_${'A'.repeat(PASSWORD_MAX_LENGTH + 10)}`;
    await assert.rejects(
      () => hashPassword(oversizedSecret),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message.includes('SecretPrefix_'), false);
        return /maximum allowed length/i.test(err.message);
      }
    );
  });

  test('verifyPassword safely rejects malformed PHC strings, unsupported variants/versions, oversized hashes, and hostile parameter DoS', async () => {
    const validHash = await hashPassword('ValidPass123');
    const validParts = validHash.split('$');
    const validSalt = validParts[4]!;
    const validDigest = validParts[5]!;

    const argon2iHash = await argon2.hash('ValidPass123', {
      type: argon2.argon2i,
      memoryCost: 8_192,
      timeCost: 1,
      parallelism: 1,
    });
    const argon2dHash = await argon2.hash('ValidPass123', {
      type: argon2.argon2d,
      memoryCost: 8_192,
      timeCost: 1,
      parallelism: 1,
    });

    const shortSalt = Buffer.alloc(8, 1).toString('base64').replace(/=+$/, '');
    const hugeSalt = Buffer.alloc(48, 2).toString('base64').replace(/=+$/, '');
    const shortDigest = Buffer.alloc(16, 3).toString('base64').replace(/=+$/, '');
    const hugeDigest = Buffer.alloc(80, 4).toString('base64').replace(/=+$/, '');

    const rejectedHashes = [
      '',
      'not-a-phc-hash',
      '$2b$10$abcdefghijklmnopqrstuvwxyz123456789012345678901234567',
      argon2iHash,
      argon2dHash,
      // Malformed PHC structure / parameter syntax / version
      '$argon2id$corrupted$segments',
      `$argon2id$v=16$m=19456,t=2,p=1$${validSalt}$${validDigest}`,
      `$argon2id$v=19$t=2,m=19456,p=1$${validSalt}$${validDigest}`,
      `$argon2id$v=19$m=19456,t=2,p=1,x=1$${validSalt}$${validDigest}`,
      `$argon2id$v=19$m=19456,t=2,p=1$${validSalt}$${validDigest}$extra`,
      `$argon2id$v=19$m=19456,t=2,p=1$${validSalt}==$${validDigest}`,
      `$argon2id$v=19$m=19456,t=2,p=1$not!valid!b64$${validDigest}`,
      // Hostile excessive / below-minimum Argon2 parameters (must reject BEFORE native verify)
      `$argon2id$v=19$m=4194304,t=100,p=16$${validSalt}$${validDigest}`,
      `$argon2id$v=19$m=262144,t=2,p=1$${validSalt}$${validDigest}`,
      `$argon2id$v=19$m=1024,t=2,p=1$${validSalt}$${validDigest}`,
      `$argon2id$v=19$m=19456,t=25,p=1$${validSalt}$${validDigest}`,
      `$argon2id$v=19$m=19456,t=2,p=8$${validSalt}$${validDigest}`,
      // Salt & digest byte-length bounds
      `$argon2id$v=19$m=19456,t=2,p=1$${shortSalt}$${validDigest}`,
      `$argon2id$v=19$m=19456,t=2,p=1$${hugeSalt}$${validDigest}`,
      `$argon2id$v=19$m=19456,t=2,p=1$${validSalt}$${shortDigest}`,
      `$argon2id$v=19$m=19456,t=2,p=1$${validSalt}$${hugeDigest}`,
      // Oversized encoded hash (> maxEncodedLength)
      `$argon2id$v=19$m=19456,t=2,p=1$${validSalt}$${'A'.repeat(ARGON2ID_VERIFICATION_BOUNDS.maxEncodedLength)}`,
    ];

    const startedAt = Date.now();
    for (const badHash of rejectedHashes) {
      assert.equal(
        parseAndValidateArgon2idHash(badHash),
        null,
        `Expected PHC parser to reject: ${badHash.slice(0, 64)}`
      );
      assert.equal(
        await verifyPassword('ValidPass123', badHash),
        false,
        `Expected verifyPassword to reject: ${badHash.slice(0, 64)}`
      );
      assert.equal(needsPasswordRehash(badHash), false);
    }
    const elapsedMs = Date.now() - startedAt;
    // Hostile 4 GiB / t=100 hash must be rejected upfront in milliseconds, never executed natively
    assert.ok(elapsedMs < 100, `Expected upfront PHC rejection, took ${elapsedMs}ms`);

    // Empty, oversized, and non-string passwords return false safely
    assert.equal(await verifyPassword('', validHash), false);
    assert.equal(
      await verifyPassword('A'.repeat(PASSWORD_MAX_LENGTH + 1), validHash),
      false
    );
    assert.equal(
      await verifyPassword(null as unknown as string, validHash),
      false
    );
    assert.equal(
      await verifyPassword('ValidPass123', undefined as unknown as string),
      false
    );
  });

  test('needsPasswordRehash detects weaker approved Argon2id parameters while still allowing verification', async () => {
    const weakerHash = await argon2.hash('UpgradeMe123', {
      type: argon2.argon2id,
      memoryCost: 8_192,
      timeCost: 1,
      parallelism: 1,
      hashLength: 32,
    });
    assert.equal(await verifyPassword('UpgradeMe123', weakerHash), true);
    assert.equal(needsPasswordRehash(weakerHash), true);
    assert.equal(needsPasswordRehash('invalid-hash'), false);
    assert.equal(needsPasswordRehash(''), false);
  });
});

describe('Cryptography foundation — Secure random tokens & SHA-256 digests (unit)', () => {
  test('generates unique URL-safe high-entropy random tokens and validates byteLength bounds', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      const token = generateSecureToken();
      assert.match(token, /^[A-Za-z0-9_-]{43}$/);
      tokens.add(token);
    }
    assert.equal(tokens.size, 100);

    const token16 = generateSecureToken(16);
    assert.match(token16, /^[A-Za-z0-9_-]{22}$/);

    assert.throws(() => generateSecureToken(8), /between 16 and 128/);
    assert.throws(() => generateSecureToken(256), /between 16 and 128/);
    assert.throws(() => generateSecureToken(32.5), /between 16 and 128/);
    assert.throws(() => generateSecureToken(Number.NaN), /between 16 and 128/);
  });

  test('hashes opaque tokens deterministically with SHA-256 and verifies with constant-time comparison', () => {
    const rawToken = generateSecureToken(32);
    const digest1 = hashToken(rawToken);
    const digest2 = hashToken(rawToken);

    assert.equal(digest1, digest2);
    assert.match(digest1, /^[0-9a-f]{64}$/);
    assert.equal(digest1.startsWith('$argon2id$'), false);

    assert.equal(compareTokenHashes(digest1, digest2), true);
    assert.equal(compareTokenHashes(digest1, digest2.toUpperCase()), true);
    assert.equal(verifyTokenHash(rawToken, digest1), true);

    // Mutate one hex character -> must fail
    const flippedFirstChar = digest1.startsWith('0') ? '1' : '0';
    const tamperedDigest = `${flippedFirstChar}${digest1.slice(1)}`;
    assert.equal(compareTokenHashes(digest1, tamperedDigest), false);
    assert.equal(verifyTokenHash(`${rawToken}x`, digest1), false);

    // Malformed / wrong-length inputs return false without throwing RangeError
    assert.equal(compareTokenHashes(digest1, 'short'), false);
    assert.equal(compareTokenHashes('zzzz'.repeat(16), digest1), false);
    assert.equal(compareTokenHashes('', ''), false);
    assert.equal(verifyTokenHash('', digest1), false);
    assert.equal(verifyTokenHash(rawToken, 'not-a-hex-digest'), false);

    // hashToken rejects empty/oversized inputs without echoing raw token
    assert.throws(() => hashToken(''), /Token length/);
    const hugeToken = `RawTokenSecret_${'z'.repeat(5_000)}`;
    assert.throws(
      () => hashToken(hugeToken),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message.includes('RawTokenSecret_'), false);
        return /Token length/.test(err.message);
      }
    );
  });
});

describe('JWT foundation — HS256 signing, strict claim verification & error safety (unit)', () => {
  const baseConfig: JwtAccessConfig = {
    secret: TEST_SECRET,
    expiresIn: '15m',
    issuer: DEFAULT_JWT_ISSUER,
    audience: DEFAULT_JWT_AUDIENCE,
  };

  test('parses supported JWT durations, rejects malformed/overflow/excessive durations consistently with parseEnv', () => {
    assert.equal(parseJwtDurationToSeconds('900s'), 900);
    assert.equal(parseJwtDurationToSeconds('15m'), 900);
    assert.equal(parseJwtDurationToSeconds('1h'), 3_600);
    assert.equal(parseJwtDurationToSeconds('1d'), 86_400);

    for (const invalidDuration of [
      '',
      '   ',
      '0s',
      '0m',
      '-15m',
      '1.5h',
      '15w',
      '2d', // > 24h access-token cap
      '365d',
      '9007199254740991d', // safe-integer multiplication overflow
      '999999999999999999999s',
    ]) {
      assert.throws(
        () => parseJwtDurationToSeconds(invalidDuration),
        /Invalid JWT duration/,
        `Expected parseJwtDurationToSeconds("${invalidDuration}") to fail`
      );
      if (invalidDuration !== '') {
        assert.throws(
          () => parseEnv({ NODE_ENV: 'test', JWT_ACCESS_TTL: invalidDuration }),
          /JWT_ACCESS_TTL/,
          `Expected parseEnv JWT_ACCESS_TTL="${invalidDuration}" to fail`
        );
      }
    }

    assert.throws(
      () => parseJwtDurationToSeconds(null as unknown as string),
      /Invalid JWT duration/
    );

    const env = parseEnv({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: `  ${TEST_SECRET}  `,
      JWT_ACCESS_TTL: '10m',
    });
    const config = createJwtConfigFromEnv(env);
    assert.equal(config.secret, TEST_SECRET);
    assert.equal(config.expiresIn, '10m');
    assert.equal(config.issuer, DEFAULT_JWT_ISSUER);
    assert.equal(config.audience, DEFAULT_JWT_AUDIENCE);
  });

  test('signs and verifies access token with deterministic timestamps and shared metadata compatibility', async () => {
    const fixedNowSec = 1_800_000_000;
    const signed = await signAccessToken(
      {
        sub: '675a11111111111111111111',
        roles: ['student', 'customer', 'student'],
        tokenVersion: 2,
      },
      baseConfig,
      { nowEpochSeconds: fixedNowSec }
    );

    assert.equal(signed.tokenType, 'Bearer');
    assert.equal(signed.expiresIn, 900);
    assert.equal(signed.issuedAt, fixedNowSec);
    assert.equal(signed.expiresAt, fixedNowSec + 900);
    assert.ok(signed.jti.length > 0);

    // Matches shared AccessTokenMetadataDto contract
    const metadata = accessTokenMetadataSchema.parse({
      accessToken: signed.accessToken,
      tokenType: signed.tokenType,
      expiresIn: signed.expiresIn,
    });
    assert.equal(metadata.accessToken, signed.accessToken);

    const claims = await verifyAccessToken(signed.accessToken, baseConfig, {
      currentDate: new Date((fixedNowSec + 60) * 1_000),
    });

    assert.equal(claims.sub, '675a11111111111111111111');
    assert.deepEqual(claims.roles, ['student', 'customer']);
    assert.equal(claims.tokenVersion, 2);
    assert.equal(claims.iss, DEFAULT_JWT_ISSUER);
    assert.equal(claims.aud, DEFAULT_JWT_AUDIENCE);
    assert.equal(claims.iat, fixedNowSec);
    assert.equal(claims.exp, fixedNowSec + 900);
    assert.equal(claims.jti, signed.jti);
  });

  test('rejects expired tokens with HTTP 401 and TOKEN_EXPIRED code', async () => {
    const fixedNowSec = 1_800_000_000;
    const signed = await signAccessToken(
      { sub: 'user-1', roles: ['student'], tokenVersion: 0 },
      baseConfig,
      { nowEpochSeconds: fixedNowSec }
    );

    await assert.rejects(
      () =>
        verifyAccessToken(signed.accessToken, baseConfig, {
          currentDate: new Date((fixedNowSec + 901) * 1_000),
        }),
      (err: unknown) => {
        assert.ok(err instanceof JwtVerificationError);
        assert.equal(err.statusCode, 401);
        assert.equal(err.code, API_ERROR_CODES.TOKEN_EXPIRED);
        assert.equal(err.message.includes(TEST_SECRET), false);
        assert.equal(err.message.includes(signed.accessToken), false);
        return true;
      }
    );
  });

  test('rejects wrong signature, wrong issuer, wrong audience, and tampered payloads', async () => {
    const fixedNowSec = 1_800_000_000;
    const verifyDate = new Date((fixedNowSec + 10) * 1_000);
    const signed = await signAccessToken(
      { sub: 'user-1', roles: ['student'], tokenVersion: 0 },
      baseConfig,
      { nowEpochSeconds: fixedNowSec }
    );

    // Wrong signing secret
    await assert.rejects(
      () =>
        verifyAccessToken(
          signed.accessToken,
          { ...baseConfig, secret: OTHER_SECRET },
          { currentDate: verifyDate }
        ),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.statusCode === 401 &&
        err.code === API_ERROR_CODES.UNAUTHORIZED &&
        !err.message.includes(OTHER_SECRET)
    );

    // Wrong issuer
    await assert.rejects(
      () =>
        verifyAccessToken(
          signed.accessToken,
          { ...baseConfig, issuer: 'unexpected-issuer' },
          { currentDate: verifyDate }
        ),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.code === API_ERROR_CODES.UNAUTHORIZED
    );

    // Wrong audience
    await assert.rejects(
      () =>
        verifyAccessToken(
          signed.accessToken,
          { ...baseConfig, audience: 'unexpected-audience' },
          { currentDate: verifyDate }
        ),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.code === API_ERROR_CODES.UNAUTHORIZED
    );

    // Tampered payload segment
    const parts = signed.accessToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        sub: 'user-1',
        roles: ['admin'],
        tokenVersion: 0,
        iss: DEFAULT_JWT_ISSUER,
        aud: DEFAULT_JWT_AUDIENCE,
        iat: fixedNowSec,
        exp: fixedNowSec + 900,
        jti: signed.jti,
      })
    ).toString('base64url');
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    await assert.rejects(
      () =>
        verifyAccessToken(tamperedToken, baseConfig, {
          currentDate: verifyDate,
        }),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.code === API_ERROR_CODES.UNAUTHORIZED
    );
  });

  test('rejects disallowed algorithms (HS384, alg=none), unexpected typ, malformed tokens, future iat, and invalid claims', async () => {
    const fixedNowSec = 1_800_000_000;
    const verifyDate = new Date((fixedNowSec + 10) * 1_000);
    const keyBytes = new TextEncoder().encode(TEST_SECRET);

    // 1. Disallowed algorithm HS384 signed with same secret
    const hs384Token = await new SignJWT({ roles: ['student'], tokenVersion: 0 })
      .setProtectedHeader({ alg: 'HS384', typ: JWT_ACCESS_TYP })
      .setSubject('user-1')
      .setIssuer(DEFAULT_JWT_ISSUER)
      .setAudience(DEFAULT_JWT_AUDIENCE)
      .setIssuedAt(fixedNowSec)
      .setExpirationTime(fixedNowSec + 900)
      .setJti('jti-hs384')
      .sign(keyBytes);

    await assert.rejects(
      () => verifyAccessToken(hs384Token, baseConfig, { currentDate: verifyDate }),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.code === API_ERROR_CODES.UNAUTHORIZED
    );

    // 2. Forged alg: 'none' unsigned token
    const noneHeader = Buffer.from(
      JSON.stringify({ alg: 'none', typ: 'JWT' })
    ).toString('base64url');
    const nonePayload = Buffer.from(
      JSON.stringify({
        sub: 'user-1',
        roles: ['admin'],
        tokenVersion: 0,
        iss: DEFAULT_JWT_ISSUER,
        aud: DEFAULT_JWT_AUDIENCE,
        iat: fixedNowSec,
        exp: fixedNowSec + 900,
        jti: 'jti-none',
      })
    ).toString('base64url');
    for (const forged of [
      `${noneHeader}.${nonePayload}.`,
      `${noneHeader}.${nonePayload}.fakesig`,
    ]) {
      await assert.rejects(
        () => verifyAccessToken(forged, baseConfig, { currentDate: verifyDate }),
        (err: unknown) =>
          err instanceof JwtVerificationError &&
          err.code === API_ERROR_CODES.UNAUTHORIZED
      );
    }

    // 3. Unexpected typ header
    const badTypToken = await new SignJWT({ roles: ['student'], tokenVersion: 0 })
      .setProtectedHeader({ alg: JWT_ACCESS_ALGORITHM, typ: 'at+jwt' })
      .setSubject('user-1')
      .setIssuer(DEFAULT_JWT_ISSUER)
      .setAudience(DEFAULT_JWT_AUDIENCE)
      .setIssuedAt(fixedNowSec)
      .setExpirationTime(fixedNowSec + 900)
      .setJti('jti-typ')
      .sign(keyBytes);

    await assert.rejects(
      () => verifyAccessToken(badTypToken, baseConfig, { currentDate: verifyDate }),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.code === API_ERROR_CODES.UNAUTHORIZED
    );

    // 4. Malformed & oversized token strings
    for (const malformed of [
      '',
      'not-a-jwt',
      'a.b',
      'a.b.c.d',
      'invalid!.chars?.here$',
      `${'a'.repeat(2000)}.${'b'.repeat(2000)}.${'c'.repeat(200)}`,
    ]) {
      await assert.rejects(
        () => verifyAccessToken(malformed, baseConfig, { currentDate: verifyDate }),
        (err: unknown) =>
          err instanceof JwtVerificationError &&
          err.code === API_ERROR_CODES.UNAUTHORIZED
      );
    }

    // 5. Future iat beyond clock tolerance
    const futureToken = await signAccessToken(
      { sub: 'user-1', roles: ['student'], tokenVersion: 0 },
      baseConfig,
      { nowEpochSeconds: fixedNowSec + 600 }
    );
    await assert.rejects(
      () => verifyAccessToken(futureToken.accessToken, baseConfig, { currentDate: verifyDate }),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.code === API_ERROR_CODES.UNAUTHORIZED
    );

    // 6. Validly signed token containing forbidden 'guest' role or negative tokenVersion
    const guestRoleToken = await new SignJWT({ roles: ['guest'], tokenVersion: 0 })
      .setProtectedHeader({ alg: JWT_ACCESS_ALGORITHM, typ: JWT_ACCESS_TYP })
      .setSubject('user-1')
      .setIssuer(DEFAULT_JWT_ISSUER)
      .setAudience(DEFAULT_JWT_AUDIENCE)
      .setIssuedAt(fixedNowSec)
      .setExpirationTime(fixedNowSec + 900)
      .setJti('jti-guest')
      .sign(keyBytes);

    await assert.rejects(
      () => verifyAccessToken(guestRoleToken, baseConfig, { currentDate: verifyDate }),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.code === API_ERROR_CODES.UNAUTHORIZED
    );

    const negVersionToken = await new SignJWT({ roles: ['student'], tokenVersion: -1 })
      .setProtectedHeader({ alg: JWT_ACCESS_ALGORITHM, typ: JWT_ACCESS_TYP })
      .setSubject('user-1')
      .setIssuer(DEFAULT_JWT_ISSUER)
      .setAudience(DEFAULT_JWT_AUDIENCE)
      .setIssuedAt(fixedNowSec)
      .setExpirationTime(fixedNowSec + 900)
      .setJti('jti-neg')
      .sign(keyBytes);

    await assert.rejects(
      () => verifyAccessToken(negVersionToken, baseConfig, { currentDate: verifyDate }),
      (err: unknown) =>
        err instanceof JwtVerificationError &&
        err.code === API_ERROR_CODES.UNAUTHORIZED
    );
  });

  test('rejects weak/whitespace JWT secrets, invalid clockTolerance, enforces consistent secret trimming, and redacts logs', async () => {
    const shortSecret = 'short-secret-value';
    for (const badSecret of [shortSecret, ' '.repeat(48), '']) {
      await assert.rejects(
        () =>
          signAccessToken(
            { sub: 'user-1', roles: ['student'], tokenVersion: 0 },
            { ...baseConfig, secret: badSecret }
          ),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          if (badSecret.trim().length > 0) {
            assert.equal(err.message.includes(badSecret), false);
          }
          return /at least 32 characters/i.test(err.message);
        }
      );

      await assert.rejects(
        () => verifyAccessToken('a.b.c', { ...baseConfig, secret: badSecret }),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          if (badSecret.trim().length > 0) {
            assert.equal(err.message.includes(badSecret), false);
          }
          return /at least 32 characters/i.test(err.message);
        }
      );
    }

    // Secret trimming consistency between parseEnv(), signAccessToken(), and verifyAccessToken()
    const fixedNowSec = 1_800_000_000;
    const env = parseEnv({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: `  ${TEST_SECRET}  `,
    });
    const signedWithPadded = await signAccessToken(
      { sub: 'user-trim', roles: ['student'], tokenVersion: 0 },
      { ...baseConfig, secret: `  ${TEST_SECRET}  ` },
      { nowEpochSeconds: fixedNowSec }
    );
    const verifiedWithEnv = await verifyAccessToken(
      signedWithPadded.accessToken,
      createJwtConfigFromEnv(env),
      { currentDate: new Date((fixedNowSec + 5) * 1_000) }
    );
    assert.equal(verifiedWithEnv.sub, 'user-trim');

    // Invalid clockToleranceSeconds rejected before verifying
    for (const badTolerance of [-1, Number.NaN, Number.POSITIVE_INFINITY, 301, 1.5]) {
      await assert.rejects(
        () =>
          verifyAccessToken(signedWithPadded.accessToken, {
            ...baseConfig,
            clockToleranceSeconds: badTolerance,
          }),
        /clock tolerance/i
      );
    }

    // Structured logger redacts auth crypto/JWT fields
    const { logger, getOutput } = createMemoryLogger('info');
    logger.info(
      {
        password: 'PlainPassword1',
        currentPassword: 'CurrentPassword1',
        newPassword: 'NewPassword2',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$hash',
        token: 'raw-opaque-token',
        tokenHash: 'a'.repeat(64),
        accessToken: 'eyJ.access.sig',
        refreshToken: 'opaque-refresh',
        jwtAccessSecret: TEST_SECRET,
      },
      'Auth redaction audit'
    );

    const output = getOutput();
    for (const secret of [
      'PlainPassword1',
      'CurrentPassword1',
      'NewPassword2',
      '$argon2id$',
      'raw-opaque-token',
      'a'.repeat(64),
      'eyJ.access.sig',
      'opaque-refresh',
      TEST_SECRET,
    ]) {
      assert.equal(
        output.includes(secret),
        false,
        `Sensitive value "${secret}" leaked in structured logs`
      );
    }
  });
});
