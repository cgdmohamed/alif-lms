import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const run = promisify(execFile);
const sends: Array<{ type: string; input?: { Key?: string } }> = [];

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn().mockImplementation(function () {
    return { send: (command: { type: string; input?: { Key?: string } }) => {
    sends.push(command);
    if (command.type === 'get') {
      const name = (command.input?.Key ?? '').endsWith('silent.mp4') ? 'silent.mp4' : 'segment.mp4';
      return Promise.resolve({ Body: createReadStream(join(workDir, name)) });
    }
    return Promise.resolve({});
  } };
  }),
  GetObjectCommand: vi.fn().mockImplementation(function (input) {
    return { type: 'get', input };
  }),
  PutObjectCommand: vi.fn().mockImplementation(function (input) {
    return { type: 'put', input };
  }),
}));

import { env } from '../src/env.js';
import { mergeRecordingSegments } from '../src/modules/live/recording-merge.service.js';

let workDir = '';
const original = {
  accessKey: env.EGRESS_S3_ACCESS_KEY,
  secretKey: env.EGRESS_S3_SECRET_ACCESS_KEY,
  bucket: env.EGRESS_S3_BUCKET,
  prefix: env.EGRESS_S3_KEY_PREFIX,
  mergeDir: env.LIVE_RECORDING_MERGE_DIR,
  resolution: env.LIVE_EGRESS_RESOLUTION,
  ffmpeg: env.LIVE_RECORDING_FFMPEG_PATH,
  ffprobe: env.LIVE_RECORDING_FFPROBE_PATH,
};

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'alif-recording-media-'));
  await run(env.LIVE_RECORDING_FFMPEG_PATH, [
    '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-t', '1.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-shortest', join(workDir, 'segment.mp4'),
  ]);
  await run(env.LIVE_RECORDING_FFMPEG_PATH, [
    '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=15',
    '-t', '1.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    join(workDir, 'silent.mp4'),
  ]);
  env.EGRESS_S3_ACCESS_KEY = 'key';
  env.EGRESS_S3_SECRET_ACCESS_KEY = 'secret';
  env.EGRESS_S3_BUCKET = 'test-recordings';
  env.EGRESS_S3_KEY_PREFIX = '';
  env.LIVE_RECORDING_MERGE_DIR = workDir;
  env.LIVE_EGRESS_RESOLUTION = '1920x1080';
}, 60_000);

afterAll(async () => {
  Object.assign(env, original);
  await rm(workDir, { recursive: true, force: true });
});

describe('recording media verification with real ffmpeg/ffprobe', () => {
  it('accepts and reuses a valid single Egress MP4 with video and audio', async () => {
    const result = await mergeRecordingSegments('session-1', 1, ['live/segment.mp4']);

    expect(result).toEqual({ recordingKey: 'live/segment.mp4', durationSeconds: 2 });
    expect(sends.filter((send) => send.type === 'put')).toHaveLength(0);
  }, 60_000);

  it('rejects a recording without an audio stream', async () => {
    await expect(mergeRecordingSegments('session-1', 1, ['live/silent.mp4'])).rejects.toThrow(
      /MISSING_VIDEO_OR_AUDIO_STREAM/,
    );
    expect(sends.filter((send) => send.type === 'put')).toHaveLength(0);
  }, 60_000);
});
