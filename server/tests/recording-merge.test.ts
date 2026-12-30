import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  execFile: vi.fn(),
  mkdtemp: vi.fn(),
  writeFile: vi.fn(),
  rm: vi.fn(),
  createReadStream: vi.fn(),
  createWriteStream: vi.fn(),
  pipeline: vi.fn(),
}));

vi.mock('node:child_process', () => ({ execFile: mocks.execFile }));
vi.mock('node:fs', () => ({
  createReadStream: mocks.createReadStream,
  createWriteStream: mocks.createWriteStream,
}));
vi.mock('node:fs/promises', () => ({
  mkdtemp: mocks.mkdtemp,
  writeFile: mocks.writeFile,
  rm: mocks.rm,
}));
vi.mock('node:stream/promises', () => ({ pipeline: mocks.pipeline }));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn().mockImplementation(function () {
    return { send: mocks.send };
  }),
  GetObjectCommand: vi.fn().mockImplementation(function (input) {
    return { type: 'get', input };
  }),
  PutObjectCommand: vi.fn().mockImplementation(function (input) {
    return { type: 'put', input };
  }),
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
  concurrency: env.LIVE_RECORDING_MERGE_CONCURRENCY,
  allowReencode: env.LIVE_RECORDING_ALLOW_REENCODE,
};

const probeJson = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    streams: [
      { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080 },
      { codec_type: 'audio', codec_name: 'aac' },
    ],
    format: { duration: '42' },
    ...overrides,
  });

beforeEach(() => {
  env.EGRESS_S3_ACCESS_KEY = 'key';
  env.EGRESS_S3_SECRET_ACCESS_KEY = 'secret';
  env.EGRESS_S3_BUCKET = 'test-recordings';
  env.EGRESS_S3_KEY_PREFIX = 'live-recordings';
  env.LIVE_RECORDING_FFMPEG_PATH = 'ffmpeg';
  env.LIVE_RECORDING_FFPROBE_PATH = 'ffprobe';
  env.LIVE_RECORDING_MERGE_TIMEOUT_MS = 1000;
  env.LIVE_RECORDING_MERGE_CONCURRENCY = 1;
  env.LIVE_RECORDING_ALLOW_REENCODE = false;

  mocks.mkdtemp.mockResolvedValue('/tmp/alif-recording-1');
  mocks.writeFile.mockResolvedValue(undefined);
  mocks.rm.mockResolvedValue(undefined);
  mocks.pipeline.mockResolvedValue(undefined);
  mocks.createReadStream.mockReturnValue('final-stream');
  mocks.createWriteStream.mockReturnValue('segment-stream');
  mocks.send.mockImplementation((command: { type: string; input?: { Key?: string } }) =>
    command.type === 'get' ? { Body: {} } : {},
  );
  mocks.execFile.mockImplementation(
    (_file: string, args: string[], _options: unknown, callback: (error?: Error, result?: unknown) => void) => {
      if (args.includes('-show_streams')) {
        callback(undefined, { stdout: probeJson(), stderr: '' });
      } else if (args.includes('-c') && args.includes('copy')) {
        callback(undefined, { stdout: '', stderr: '' });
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

function probeCalls() {
  return mocks.execFile.mock.calls.filter(([, args]) => (args as string[]).includes('-show_streams'));
}

function putCalls() {
  return mocks.send.mock.calls.filter(([command]) => command.type === 'put');
}

describe('recording segment merge', () => {
  it('reuses a valid single Egress object without ffmpeg or re-upload', async () => {
    const result = await mergeRecordingSegments('session-1', 2, ['live-recordings/a.mp4']);

    expect(recordingMergeConfigured()).toBe(true);
    expect(result).toEqual({ recordingKey: 'live-recordings/a.mp4', durationSeconds: 42 });
    expect(probeCalls()).toHaveLength(1);
    expect(putCalls()).toHaveLength(0);
    expect(mocks.pipeline).toHaveBeenCalledTimes(1);
    expect(mocks.execFile).not.toHaveBeenCalledWith(
      'ffmpeg',
      expect.arrayContaining(['-f', 'concat']),
      expect.anything(),
      expect.anything(),
    );
  });

  it('streams downloads, concatenates compatible segments and validates the final MP4', async () => {
    const result = await mergeRecordingSegments('session-1', 2, [
      'live-recordings/a.mp4',
      '/live-recordings/b.mp4',
    ]);

    expect(result.recordingKey).toMatch(/^live-recordings\/session-1\/final-2-[0-9a-f-]+\.mp4$/);
    expect(result.durationSeconds).toBe(42);
    expect(mocks.send.mock.calls.filter(([command]) => command.type === 'get')).toHaveLength(2);
    expect(mocks.pipeline).toHaveBeenCalledTimes(2);
    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.stringContaining('concat.txt'),
      "file 'segment-0001.mp4'\nfile 'segment-0002.mp4'\n",
    );
    expect(probeCalls()).toHaveLength(3);
    expect(putCalls()).toHaveLength(1);
    expect(mocks.rm).toHaveBeenCalledTimes(1);
  });

  it('fails closed when stream copy fails and re-encoding is not allowed', async () => {
    mocks.execFile.mockImplementation(
      (_file: string, args: string[], _options: unknown, callback: (error?: Error, result?: unknown) => void) => {
        if (args.includes('-show_streams')) {
          callback(undefined, { stdout: probeJson(), stderr: '' });
        } else if (args.includes('-c') && args.includes('copy')) {
          callback(new Error('stream copy failed'));
        } else {
          callback(undefined, { stdout: '', stderr: '' });
        }
      },
    );

    await expect(
      mergeRecordingSegments('session-1', 2, ['a.mp4', 'b.mp4']),
    ).rejects.toThrow(/STREAM_COPY_FAILED/);
    expect(putCalls()).toHaveLength(0);
  });

  it('uses the re-encode fallback only when explicitly enabled', async () => {
    env.LIVE_RECORDING_ALLOW_REENCODE = true;
    mocks.execFile.mockImplementation(
      (_file: string, args: string[], _options: unknown, callback: (error?: Error, result?: unknown) => void) => {
        if (args.includes('-show_streams')) {
          callback(undefined, { stdout: probeJson(), stderr: '' });
        } else if (args.includes('-c') && args.includes('copy')) {
          callback(new Error('stream copy failed'));
        } else {
          callback(undefined, { stdout: '', stderr: '' });
        }
      },
    );

    await expect(mergeRecordingSegments('session-1', 2, ['a.mp4', 'b.mp4'])).resolves.toMatchObject({
      durationSeconds: 42,
    });
    expect(putCalls()).toHaveLength(1);
  });

  it('rejects segments without a real audio stream before publishing', async () => {
    mocks.execFile.mockImplementation(
      (_file: string, args: string[], _options: unknown, callback: (error?: Error, result?: unknown) => void) => {
        if (args.includes('-show_streams')) {
          callback(undefined, {
            stdout: probeJson({ streams: [{ codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080 }] }),
            stderr: '',
          });
        } else {
          callback(undefined, { stdout: '', stderr: '' });
        }
      },
    );

    await expect(mergeRecordingSegments('session-1', 1, ['a.mp4'])).rejects.toThrow(
      /MISSING_VIDEO_OR_AUDIO_STREAM/,
    );
    expect(putCalls()).toHaveLength(0);
  });

  it('rejects incompatible segments instead of producing a mixed MP4', async () => {
    let probeCount = 0;
    mocks.execFile.mockImplementation(
      (_file: string, args: string[], _options: unknown, callback: (error?: Error, result?: unknown) => void) => {
        if (args.includes('-show_streams')) {
          probeCount += 1;
          callback(undefined, {
            stdout:
              probeCount === 2
                ? probeJson({
                    streams: [
                      { codec_type: 'video', codec_name: 'h265', width: 1920, height: 1080 },
                      { codec_type: 'audio', codec_name: 'aac' },
                    ],
                  })
                : probeJson(),
            stderr: '',
          });
        } else {
          callback(undefined, { stdout: '', stderr: '' });
        }
      },
    );

    await expect(mergeRecordingSegments('session-1', 2, ['a.mp4', 'b.mp4'])).rejects.toThrow(
      /INCOMPATIBLE_RECORDING_SEGMENTS/,
    );
    expect(putCalls()).toHaveLength(0);
  });

  it('serializes merges globally with the default concurrency of one', async () => {
    let active = 0;
    let peak = 0;
    let releaseFirst: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    mocks.pipeline.mockImplementation(async () => {
      active += 1;
      peak = Math.max(peak, active);
      if (active === 1) await gate;
      active -= 1;
    });

    const first = mergeRecordingSegments('session-1', 1, ['a.mp4']);
    const second = mergeRecordingSegments('session-2', 1, ['b.mp4']);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(peak).toBe(1);
    releaseFirst();
    await Promise.all([first, second]);
    expect(peak).toBe(1);
    expect(mocks.pipeline).toHaveBeenCalledTimes(2);
  });

  it('requires S3 credentials on the API worker', async () => {
    env.EGRESS_S3_ACCESS_KEY = undefined;

    expect(recordingMergeConfigured()).toBe(false);
    await expect(mergeRecordingSegments('session-1', 1, ['a.mp4'])).rejects.toThrow(
      /configured S3 credentials/,
    );
  });
});
