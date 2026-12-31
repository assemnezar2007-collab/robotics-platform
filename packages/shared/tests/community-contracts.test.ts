import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  COMMUNITY_MAX_AUDIO_BYTES,
  COMMUNITY_MAX_IMAGE_BYTES,
  COMMUNITY_MAX_VIDEO_BYTES,
  communityMediaUploadUrlRequestSchema,
  createCommunityMessageRequestSchema,
} from '../src/index.js';

describe('Shared Course Community Zod contracts', () => {
  it('validates image, video, and voice-note upload intents with per-kind size bounds', () => {
    const imgOk = communityMediaUploadUrlRequestSchema.safeParse({
      fileName: 'circuit-photo.png',
      mimeType: 'image/png',
      sizeBytes: 1024 * 500,
    });
    assert.equal(imgOk.success, true);

    const imgTooLarge = communityMediaUploadUrlRequestSchema.safeParse({
      fileName: 'huge.png',
      mimeType: 'image/png',
      sizeBytes: COMMUNITY_MAX_IMAGE_BYTES + 1,
    });
    assert.equal(imgTooLarge.success, false);

    const audioOk = communityMediaUploadUrlRequestSchema.safeParse({
      fileName: 'voice-note.webm',
      mimeType: 'audio/webm',
      sizeBytes: 1024 * 300,
    });
    assert.equal(audioOk.success, true);

    const audioTooLarge = communityMediaUploadUrlRequestSchema.safeParse({
      fileName: 'voice-long.ogg',
      mimeType: 'audio/ogg',
      sizeBytes: COMMUNITY_MAX_AUDIO_BYTES + 1,
    });
    assert.equal(audioTooLarge.success, false);

    const videoOk = communityMediaUploadUrlRequestSchema.safeParse({
      fileName: 'robot-demo.mp4',
      mimeType: 'video/mp4',
      sizeBytes: COMMUNITY_MAX_VIDEO_BYTES,
    });
    assert.equal(videoOk.success, true);
  });

  it('rejects empty messages and mismatched attachment kind vs MIME type', () => {
    const empty = createCommunityMessageRequestSchema.safeParse({
      text: '   ',
      attachments: [],
    });
    assert.equal(empty.success, false);

    const mismatch = createCommunityMessageRequestSchema.safeParse({
      text: 'check this',
      attachments: [
        {
          kind: 'audio',
          storageKey: 'community/courses/507f1f77bcf86cd799439011/user/voice.png',
          fileName: 'voice.png',
          mimeType: 'image/png',
          sizeBytes: 2048,
        },
      ],
    });
    assert.equal(mismatch.success, false);

    const traversalKey = createCommunityMessageRequestSchema.safeParse({
      text: 'bad key',
      attachments: [
        {
          kind: 'image',
          storageKey: '../etc/passwd',
          fileName: 'pic.png',
          mimeType: 'image/png',
          sizeBytes: 2048,
        },
      ],
    });
    assert.equal(traversalKey.success, false);

    const craftedSpacesKey = createCommunityMessageRequestSchema.safeParse({
      text: 'bad key chars',
      attachments: [
        {
          kind: 'image',
          storageKey:
            'community/courses/507f1f77bcf86cd799439011/507f1f77bcf86cd799439012/bad key!.png',
          fileName: 'pic.png',
          mimeType: 'image/png',
          sizeBytes: 2048,
        },
      ],
    });
    assert.equal(craftedSpacesKey.success, false);

    const voiceOnlyOk = createCommunityMessageRequestSchema.safeParse({
      attachments: [
        {
          kind: 'audio',
          storageKey:
            'community/courses/507f1f77bcf86cd799439011/507f1f77bcf86cd799439012/note.webm',
          fileName: 'note.webm',
          mimeType: 'audio/webm',
          sizeBytes: 40_960,
          durationSec: 12.5,
        },
      ],
    });
    assert.equal(voiceOnlyOk.success, true);
  });
});
