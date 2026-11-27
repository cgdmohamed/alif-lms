import { describe, expect, it } from 'vitest';
import { recordingKeyFrom } from '../src/modules/live/livekit-webhook.service.js';

describe('recordingKeyFrom', () => {
  it('keeps the S3 key prefix from the stored object location', () => {
    const filename = 'session-1/recording.mp4';
    const location = 'https://bucket.s3.amazonaws.com/live-recordings/session-1/recording.mp4';

    expect(recordingKeyFrom([{ filename, location }])).toBe(
      'live-recordings/session-1/recording.mp4',
    );
  });

  it('supports s3 URIs and falls back to the filename', () => {
    expect(recordingKeyFrom([{ uri: 's3://bucket/live-recordings/a b.mp4' }])).toBe(
      'live-recordings/a b.mp4',
    );
    expect(recordingKeyFrom([{ filename: 'session-2/recording.mp4' }])).toBe(
      'session-2/recording.mp4',
    );
  });
});
