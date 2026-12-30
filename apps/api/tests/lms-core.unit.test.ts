import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/logger/logger.js';
import {
  BunnyStreamVideoProvider,
  LocalDevVideoProvider,
} from '../src/providers/video/index.js';

describe('Phase 3 IVideoProvider adapters & HTTP webhook raw-body verification (unit)', () => {
  let tempRoot: string;
  let localProvider: LocalDevVideoProvider;

  before(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'rp-video-test-'));
    localProvider = new LocalDevVideoProvider({
      rootDir: tempRoot,
      signingSecret: 'unit-test-video-signing-secret-min-32-chars',
      webhookSecret: 'unit-test-video-webhook-secret-min-32-chars',
    });
  });

  after(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('creates signed upload & short-lived playback URLs and verifies tokens safely', async () => {
    const intent = await localProvider.createDirectUploadIntent({
      providerAssetId: 'vid_1234567890ab',
      fileName: 'lesson1.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 1024 * 1024,
    });
    assert.equal(intent.provider, 'local');
    assert.match(intent.uploadUrl, /^\/api\/v1\/videos\/local\/upload\//);

    const uploadToken = intent.uploadUrl.split('/').pop()!;
    const verifiedUpload = localProvider.verifyUploadToken(uploadToken);
    assert.equal(verifiedUpload.providerAssetId, 'vid_1234567890ab');

    await localProvider.writeVideoBytes(
      'vid_1234567890ab',
      Buffer.from('fake-mp4-stream')
    );
    const readBack = await localProvider.readVideoBytes('vid_1234567890ab');
    assert.equal(readBack.toString('utf8'), 'fake-mp4-stream');

    const playback = await localProvider.createSignedPlaybackUrl({
      providerAssetId: 'vid_1234567890ab',
      hlsPlaybackPath: intent.hlsPlaybackPath,
      lessonId: '507f1f77bcf86cd799439011',
      userId: '507f1f77bcf86cd799439012',
    });
    const playbackToken = playback.playbackUrl.split('/').pop()!;
    const verifiedPlayback = localProvider.verifyPlaybackToken(playbackToken);
    assert.equal(verifiedPlayback.lessonId, '507f1f77bcf86cd799439011');

    // Tampered token must fail verification
    assert.throws(() => localProvider.verifyPlaybackToken(`${playbackToken}x`));
  });

  it('verifies HMAC-signed transcoding webhooks and rejects invalid signatures with INVALID_WEBHOOK_SIGNATURE', async () => {
    const payload = Buffer.from(
      '{\n  "providerAssetId": "vid_1234567890ab",\n  "status": "ready",\n  "durationSec": 420\n}\n',
      'utf8'
    );
    const sig = localProvider.signWebhookBody(payload);

    const event = await localProvider.verifyAndParseWebhook({
      rawBody: payload,
      headers: { 'x-video-webhook-signature': sig },
    });
    assert.equal(event.status, 'ready');
    assert.equal(event.durationSec, 420);

    await assert.rejects(
      () =>
        localProvider.verifyAndParseWebhook({
          rawBody: payload,
          headers: { 'x-video-webhook-signature': 'deadbeef' },
        }),
      (err: { code?: string; statusCode?: number }) =>
        err.statusCode === 401 &&
        err.code === API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
    );
  });

  it('preserves exact raw webhook bytes through createApp() without express.json() clobbering', async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'unit-test-app-jwt-secret-at-least-32-chars',
    });
    const logger = createLogger(env);

    let capturedRawBody: Buffer | null = null;
    const spyProvider = new LocalDevVideoProvider({
      rootDir: tempRoot,
      signingSecret: 'unit-test-video-signing-secret-min-32-chars',
      webhookSecret: 'unit-test-video-webhook-secret-min-32-chars',
    });
    const originalVerify = spyProvider.verifyAndParseWebhook.bind(spyProvider);
    spyProvider.verifyAndParseWebhook = async (input) => {
      capturedRawBody = input.rawBody;
      return originalVerify(input);
    };

    const app = createApp({
      env,
      logger,
      videoProvider: spyProvider,
      rateLimit: { onRedisUnavailable: 'memory-fallback' },
    });

    const server = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr !== 'string');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // Deliberately pretty-printed JSON with extra whitespace; express.json() would destroy these bytes
      const wireBody =
        '{\n    "status":   "ready",\n    "providerAssetId": "vid_1234567890ab"\n}';
      const badRes = await fetch(`${baseUrl}/api/v1/webhooks/video`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-video-webhook-signature': 'invalid-signature',
        },
        body: wireBody,
      });

      assert.equal(badRes.status, 401);
      const bodyJson = (await badRes.json()) as {
        error?: { code?: string };
      };
      assert.equal(
        bodyJson.error?.code,
        API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
      );
      assert.ok(Buffer.isBuffer(capturedRawBody));
      assert.equal((capturedRawBody as Buffer).toString('utf8'), wireBody);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('fails closed on unconfigured BunnyStreamVideoProvider, deleteAsset, and unsafe asset IDs', async () => {
    const unconfigured = new BunnyStreamVideoProvider({});
    await assert.rejects(() =>
      unconfigured.createSignedPlaybackUrl({
        providerAssetId: 'bunny-guid-123',
        hlsPlaybackPath: '/bunny-guid-123/playlist.m3u8',
        lessonId: '507f1f77bcf86cd799439011',
        userId: null,
      })
    );

    const configured = new BunnyStreamVideoProvider({
      libraryId: '12345',
      apiKey: 'test-api-key',
      cdnHostname: 'vz-test.b-cdn.net',
      tokenAuthKey: 'test-token-auth-key',
    });
    const signed = await configured.createSignedPlaybackUrl({
      providerAssetId: 'bunny-guid-123',
      hlsPlaybackPath: '/bunny-guid-123/playlist.m3u8',
      lessonId: '507f1f77bcf86cd799439011',
      userId: null,
    });
    assert.match(
      signed.playbackUrl,
      /^https:\/\/vz-test\.b-cdn\.net\/bunny-guid-123\/playlist\.m3u8\?token=.+&expires=\d+$/
    );

    // Path traversal / invalid asset ID must fail
    await assert.rejects(() =>
      configured.createSignedPlaybackUrl({
        providerAssetId: '../escape/asset',
        hlsPlaybackPath: '/escape/playlist.m3u8',
        lessonId: '507f1f77bcf86cd799439011',
        userId: null,
      })
    );

    // deleteAsset must fail closed until live onboarding
    await assert.rejects(() => configured.deleteAsset('bunny-guid-123'));
  });
});
