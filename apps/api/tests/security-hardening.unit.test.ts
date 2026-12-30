import assert from 'node:assert/strict';
import http from 'node:http';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { REDACTED_PATHS, createLogger } from '../src/logger/logger.js';
import { createDefaultSettings } from '../src/modules/settings/settings.service.js';
import { PaymentProviderRegistry } from '../src/providers/payments/index.js';

describe('Phase 8 Security Hardening, Headers, Secret Redaction & Prod Mock Guard (unit)', () => {
  it('sets strict OWASP security headers, CSP, Permissions-Policy, and strips X-Powered-By', async () => {
    const env = parseEnv({
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://robotics-platform.eg',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/rp_prod_test?replicaSet=rs0',
      REDIS_URL: 'redis://127.0.0.1:6379',
      APP_WEB_URL: 'https://robotics-platform.eg',
      JWT_ACCESS_SECRET: 'production-test-jwt-secret-at-least-32-characters-long',
      SMTP_HOST: 'smtp.robotics-platform.eg',
      LOG_LEVEL: 'silent',
    });

    const app = createApp({
      env,
      rateLimit: { onRedisUnavailable: 'memory-fallback', limit: 100 },
      authRateLimit: { onRedisUnavailable: 'memory-fallback' },
    });

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr !== 'string');
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/v1/health/live`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-powered-by'), null);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(
        res.headers.get('referrer-policy'),
        'strict-origin-when-cross-origin'
      );
      assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-site');
      assert.ok(
        (res.headers.get('content-security-policy') ?? '').includes(
          "default-src 'none'"
        )
      );
      assert.ok(
        (res.headers.get('permissions-policy') ?? '').includes('camera=()')
      );
      assert.ok(
        (res.headers.get('strict-transport-security') ?? '').includes(
          'max-age=31536000'
        )
      );

      // Verify mock payment webhook fails closed in production (503 Service Unavailable)
      const mockWebhookRes = await fetch(
        `http://127.0.0.1:${addr.port}/api/v1/webhooks/payments/mock`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventId: 'evt-prod-attack' }),
        }
      );
      assert.equal(mockWebhookRes.status, 503);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it('redacts payment gateway, video, S3, SMTP, and auth secrets in Pino logs', () => {
    const chunks: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString('utf8'));
        callback();
      },
    });

    const logger = createLogger({ nodeEnv: 'production', logLevel: 'info' }, stream);
    logger.info(
      {
        password: 'plain-password-123',
        paymobApiKey: 'paymob-secret-key',
        paymobHmacSecret: 'paymob-hmac-secret',
        fawrySecurityKey: 'fawry-secret-key',
        bunnyApiKey: 'bunny-secret-key',
        bunnyTokenAuthKey: 'bunny-token-secret',
        s3SecretAccessKey: 's3-secret-key',
        smtpPass: 'smtp-secret-pass',
        res: {
          headers: {
            'set-cookie': 'rp_refresh=secret-cookie-value; HttpOnly',
          },
        },
        req: {
          headers: {
            'x-mock-payment-signature': 'mock-sig-secret-value',
          },
        },
        nested: {
          webhookSecret: 'nested-webhook-secret',
          accessToken: 'nested-jwt-token',
        },
      },
      'Audit redaction check'
    );

    const output = chunks.join('');
    assert.ok(REDACTED_PATHS.includes('paymobHmacSecret'));
    assert.ok(REDACTED_PATHS.includes('res.headers["set-cookie"]'));
    assert.ok(!output.includes('plain-password-123'));
    assert.ok(!output.includes('paymob-secret-key'));
    assert.ok(!output.includes('paymob-hmac-secret'));
    assert.ok(!output.includes('fawry-secret-key'));
    assert.ok(!output.includes('bunny-secret-key'));
    assert.ok(!output.includes('bunny-token-secret'));
    assert.ok(!output.includes('s3-secret-key'));
    assert.ok(!output.includes('smtp-secret-pass'));
    assert.ok(!output.includes('secret-cookie-value'));
    assert.ok(!output.includes('mock-sig-secret-value'));
    assert.ok(!output.includes('nested-webhook-secret'));
    assert.ok(!output.includes('nested-jwt-token'));
    assert.ok(output.includes('[REDACTED]'));
  });

  it('parses TRUST_PROXY_HOPS cleanly for multi-hop reverse proxy topologies', () => {
    const singleHop = parseEnv({
      NODE_ENV: 'test',
      TRUST_PROXY: 'true',
    });
    assert.equal(singleHop.trustProxy, true);
    assert.equal(singleHop.trustProxyHops, 1);

    const twoHops = parseEnv({
      NODE_ENV: 'test',
      TRUST_PROXY: 'true',
      TRUST_PROXY_HOPS: '2',
    });
    assert.equal(twoHops.trustProxyHops, 2);

    assert.throws(() =>
      parseEnv({
        NODE_ENV: 'test',
        TRUST_PROXY: 'true',
        TRUST_PROXY_HOPS: '99',
      })
    );
  });

  it('guarantees zero payment secrets in default settings and hard-disables mock in production registry', () => {
    const prodDefaults = createDefaultSettings(true);
    assert.equal(prodDefaults.payments.methods.mock.isEnabled, false);
    const serialized = JSON.stringify(prodDefaults).toLowerCase();
    assert.ok(!serialized.includes('apikey'));
    assert.ok(!serialized.includes('hmac'));
    assert.ok(!serialized.includes('securitykey'));

    const prodRegistry = new PaymentProviderRegistry({
      isProduction: true,
      enableMockInNonProd: true,
      mockWebhookSecret: 'ignored-in-prod',
    });
    assert.equal(
      prodRegistry.getProvider('mock')?.isConfiguredForMethod('mock'),
      false
    );
    assert.equal(
      prodRegistry.listEligibleMethods().some((m) => m.method === 'mock'),
      false
    );
    assert.throws(() =>
      prodRegistry.resolveForCheckout({
        method: 'mock',
        hasPhysicalItems: true,
        hasDigitalItems: false,
        grandTotal: 10_000,
      })
    );
  });
});
