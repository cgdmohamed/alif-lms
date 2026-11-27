import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../../env.js';

const runProcess = promisify(execFile);

export type MergedRecording = {
  recordingKey: string;
  durationSeconds?: number;
};

type MediaInfo = {
  durationSeconds: number;
  videoCodec: string;
  audioCodec: string;
  width: number;
  height: number;
};

function s3Client(): S3Client | null {
  if (!recordingMergeConfigured()) return null;
  return new S3Client({
    region: env.EGRESS_S3_REGION,
    credentials: {
      accessKeyId: env.EGRESS_S3_ACCESS_KEY!,
      secretAccessKey: env.EGRESS_S3_SECRET_ACCESS_KEY!,
    },
    ...(env.EGRESS_S3_ENDPOINT ? { endpoint: env.EGRESS_S3_ENDPOINT, forcePathStyle: true } : {}),
  });
}

/** The API process needs read/write S3 access to merge pause/resume segments. */
export function recordingMergeConfigured(): boolean {
  return (
    Boolean(env.EGRESS_S3_ACCESS_KEY && env.EGRESS_S3_SECRET_ACCESS_KEY) &&
    !env.EGRESS_S3_BUCKET.startsWith('change-me')
  );
}

export function mergedRecordingKey(sessionId: string, generation: number): string {
  const prefix = env.EGRESS_S3_KEY_PREFIX.replace(/^\/+|\/+$/g, '');
  const folder = prefix ? `${prefix}/` : '';
  return `${folder}${sessionId}/final-${generation}-${randomUUID()}.mp4`;
}

function asKey(recordingKey: string): string {
  return recordingKey.replace(/^\/+/, '');
}

/** Streams S3 bodies to disk so large recordings never sit in API memory. */
async function downloadSegment(client: S3Client, key: string, destination: string): Promise<void> {
  const object = await client.send(new GetObjectCommand({ Bucket: env.EGRESS_S3_BUCKET, Key: asKey(key) }));
  if (!object.Body) throw new Error(`Recording segment is empty: ${key}`);
  await pipeline(object.Body as NodeJS.ReadableStream, createWriteStream(destination));
}

async function ffmpeg(args: string[], cwd: string): Promise<void> {
  await runProcess(env.LIVE_RECORDING_FFMPEG_PATH, args, {
    cwd,
    timeout: env.LIVE_RECORDING_MERGE_TIMEOUT_MS,
    maxBuffer: 4 * 1024 * 1024,
  });
}

/**
 * Egress writes one video and one audio stream. A readable container without
 * either is not a valid lesson recording, even if the Egress webhook said OK.
 */
function parseMediaInfo(stdout: string): MediaInfo {
  let parsed: { streams?: unknown; format?: { duration?: unknown } };
  try {
    parsed = JSON.parse(stdout) as typeof parsed;
  } catch {
    throw new Error('INVALID_MEDIA_PROBE');
  }
  const streams = Array.isArray(parsed.streams) ? (parsed.streams as Record<string, unknown>[]) : [];
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  if (!video || !audio || typeof video.codec_name !== 'string' || typeof audio.codec_name !== 'string') {
    throw new Error('MISSING_VIDEO_OR_AUDIO_STREAM');
  }
  const duration = Number(parsed.format?.duration ?? video.duration ?? audio.duration);
  const width = Number(video.width);
  const height = Number(video.height);
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(height) ||
    height <= 0
  ) {
    throw new Error('INVALID_MEDIA_DURATION_OR_SIZE');
  }
  return {
    durationSeconds: Math.round(duration),
    videoCodec: video.codec_name,
    audioCodec: audio.codec_name,
    width,
    height,
  };
}

async function probeMedia(path: string, cwd: string): Promise<MediaInfo> {
  const { stdout } = await runProcess(
    env.LIVE_RECORDING_FFPROBE_PATH,
    ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path],
    { cwd, timeout: 30_000, maxBuffer: 2 * 1024 * 1024 },
  );
  return parseMediaInfo(stdout);
}

function assertCompatibleSegments(infos: MediaInfo[]): void {
  const [baseline, ...rest] = infos;
  const [expectedWidth, expectedHeight] = env.LIVE_EGRESS_RESOLUTION.toLowerCase().split('x').map(Number);
  if (baseline.width !== expectedWidth || baseline.height !== expectedHeight) {
    throw new Error(`UNEXPECTED_RESOLUTION: ${baseline.width}x${baseline.height}`);
  }
  if (
    rest.some(
      (info) =>
        info.width !== baseline.width ||
        info.height !== baseline.height ||
        info.videoCodec !== baseline.videoCodec ||
        info.audioCodec !== baseline.audioCodec,
    )
  ) {
    throw new Error('INCOMPATIBLE_RECORDING_SEGMENTS');
  }
}

/**
 * One merge at a time per process by default. FFmpeg and S3 transfers are
 * shared resources; the limit is global, not per session.
 */
let activeMerges = 0;
const mergeWaiters: Array<() => void> = [];

function releaseMergeSlot(): void {
  activeMerges -= 1;
  const next = mergeWaiters.shift();
  if (next) next();
}

async function withMergeSlot<T>(task: () => Promise<T>): Promise<T> {
  const limit = Math.max(1, Math.min(8, env.LIVE_RECORDING_MERGE_CONCURRENCY));
  if (activeMerges < limit) {
    activeMerges += 1;
    try {
      return await task();
    } finally {
      releaseMergeSlot();
    }
  }
  return new Promise<T>((resolve, reject) => {
    mergeWaiters.push(() => {
      activeMerges += 1;
      task().then(resolve, reject).finally(releaseMergeSlot);
    });
  });
}

async function mergeInternal(
  sessionId: string,
  generation: number,
  segmentKeys: string[],
): Promise<MergedRecording> {
  if (!segmentKeys.length) throw new Error('No recording segments to merge');
  const client = s3Client();
  if (!client) throw new Error('Recording merge requires configured S3 credentials');

  const workDir = await mkdtemp(join(env.LIVE_RECORDING_MERGE_DIR ?? tmpdir(), 'alif-recording-'));
  try {
    const names: string[] = [];
    for (const [index, key] of segmentKeys.entries()) {
      const name = `segment-${String(index + 1).padStart(4, '0')}.mp4`;
      await downloadSegment(client, key, join(workDir, name));
      names.push(name);
    }

    const infos = await Promise.all(names.map((name) => probeMedia(name, workDir)));
    assertCompatibleSegments(infos);

    // A valid single segment is already the final MP4. Reuse the Egress object
    // instead of downloading, re-encoding and re-uploading an identical copy.
    if (names.length === 1) {
      return { recordingKey: asKey(segmentKeys[0]), durationSeconds: infos[0].durationSeconds };
    }

    const listPath = join(workDir, 'concat.txt');
    await writeFile(listPath, names.map((name) => `file '${name}'`).join('\n') + '\n');

    const outputName = 'final.mp4';
    try {
      await ffmpeg(
        ['-y', '-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c', 'copy', '-movflags', '+faststart', outputName],
        workDir,
      );
    } catch (error) {
      if (!env.LIVE_RECORDING_ALLOW_REENCODE) {
        throw new Error(`STREAM_COPY_FAILED: ${(error as Error).message}`.slice(0, 300));
      }
      // Explicit opt-in only: re-encoding is never done silently by default.
      await ffmpeg(
        [
          '-y', '-f', 'concat', '-safe', '0', '-i', 'concat.txt',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputName,
        ],
        workDir,
      );
    }

    const finalInfo = await probeMedia(outputName, workDir);
    if (finalInfo.durationSeconds <= 0) throw new Error('INVALID_FINAL_RECORDING');

    const recordingKey = mergedRecordingKey(sessionId, generation);
    await client.send(
      new PutObjectCommand({
        Bucket: env.EGRESS_S3_BUCKET,
        Key: asKey(recordingKey),
        Body: createReadStream(join(workDir, outputName)),
        ContentType: 'video/mp4',
      }),
    );

    return { recordingKey, durationSeconds: finalInfo.durationSeconds };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Concatenates the MP4 files written by each Egress segment into a single,
 * streamable MP4. Every input and output is probed before publication.
 */
export async function mergeRecordingSegments(
  sessionId: string,
  generation: number,
  segmentKeys: string[],
): Promise<MergedRecording> {
  return withMergeSlot(() => mergeInternal(sessionId, generation, segmentKeys));
}
