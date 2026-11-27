import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  execFile: vi.fn(),
  mkdtemp: vi.fn(),
  writeFile: vi.fn(),
  rm: vi.fn(),
  createReadStream: vi.fn(),
}));

vi.mock('node:child_process', () => ({ execFile: mocks.execFile }));
vi.mock('node:fs', () => ({ createReadStream: mocks.createReadStream }));
vi.mock('node:fs/promises', () => ({
  mkdtemp: mocks.mkdtemp,
  writeFile: mocks.writeFile,
  rm: mocks.rm,
}));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn().mockImplementation(() => ({ send: mocks.send })),
  GetObjectCommand: vi.fn().mockImplementation((input) => ({ type: 'get', input })),
  PutObjectCommand: vi.fn().mockImplementation((input) => ({ type: 'put', input })),
}));

import { env } from '../src/env.js';
import {
  mergeRecordingSegments,
  recordingMergeConfigured,
} from '../src/modules/live/recording-merge.service.js';

const original = {
  accessKey: env.EGRESS_S3_ACCESS_KEY,
  secretKey: env.EGRESS_S3_SECRET_ACCESS_KEY,
  bucket: env.EGRESS_S3_BUCKET,
  prefix: env.EGRESS_S3_KEY_PREFIX,
  ffmpeg: env.LIVE_RECORDING_FFMPEG_PATH,
  ffprobe: env.LIVE_RECORDING_FFPROBE_PATH,
  timeout: env.LIVE_RECORDING_MERGE_TIMEOUT_MS,
};

beforeEach(() => {
  env.EGRESS_S3_ACCESS_KEY = 'key';
  env.EGRESS_S3_SECRET_ACCESS_KEY = 'secret';
  env.EGRESS_S3_BUCKET = 'test-recordings';
  env.EGRESS_S3_KEY_PREFIX = 'live-recordings';
  env.LIVE_RECORDING_FFMPEG_PATH = 'ffmpeg';
  env.LIVE_RECORDING_FFPROBE_PATH = 'ffprobe';
  env.LIVE_RECORDING_MERGE_TIMEOUT_MS = 1000;

  mocks.mkdtemp.mockResolvedValue('/tmp/alif-recording-1');
  mocks.writeFile.mockResolvedValue(undefined);
  mocks.rm.mockResolvedValue(undefined);
  mocks.createReadStream.mockReturnValue('final-stream');
  mocks.send.mockImplementation((command: { type: string; input?: { Key?: string } }) =>
    command.type === 'get'
      ? { Body: { transformToByteArray: async () => Buffer.from('mp4') } }
      : {},
  );
  mocks.execFile.mockImplementation(
    (_file: string, args: string[], _options: unknown, callback: (error?: Error, result?: unknown) => void) => {
      if (args.includes('-c') && args.includes('copy')) {
        callback(new Error('stream copy failed'));
      } else if (args.includes('-show_entries')) {
        callback(undefined, { stdout: '42\n', stderr: '' });
      } else {
        callback(undefined, { stdout: '', stderr: '' });
      }
    },
  );
});

afterEach(() => {
  Object.assign(env, original);
  vi.clearAllMocks();
});

describe('recording segment merge', () => {
  it('downloads each segment, falls back to a re-encode, and uploads one final MP4', async () => {
    const result = await mergeRecordingSegments('session-1', 2, [
      'live-recordings/a.mp4',
      '/live-recordings/b.mp4',
    ]);

    expect(recordingMergeConfigured()).toBe(true);
    expect(result.durationSeconds).toBe(42);
    expect(result.recordingKey).toMatch(
      /^live-recordings\/session-1\/final-2-[0-9a-f-]+\.mp4$/,
    );

    const getKeys = mocks.send.mock.calls
      .filter(([command]) => command.type === 'get')
      .map(([command]) => command.input.Key);
    expect(getKeys).toEqual(['live-recordings/a.mp4', 'live-recordings/b.mp4']);
    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.stringContaining('concat.txt'),
      "file 'segment-0001.mp4'\nfile 'segment-0002.mp4'\n",
    );
    // stream copy, re-encode fallback, then duration probe
    expect(mocks.execFile).toHaveBeenCalledTimes(3);
    expect(mocks.send).toHaveBeenCalledTimes(3);
    expect(mocks.rm).toHaveBeenCalledTimes(1);
  });

  it('requires S3 credentials on the API worker', async () => {
    env.EGRESS_S3_ACCESS_KEY = undefined;

    expect(recordingMergeConfigured()).toBe(false);
    await expect(mergeRecordingSegments('session-1', 1, ['a.mp4'])).rejects.toThrow(
      /configured S3 credentials/,
    );
  });
});
