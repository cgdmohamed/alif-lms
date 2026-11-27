import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../../env.js';

const runProcess = promisify(execFile);

export type MergedRecording = {
  recordingKey: string;
  durationSeconds?: number;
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

async function downloadSegment(client: S3Client, key: string, destination: string): Promise<void> {
  const object = await client.send(new GetObjectCommand({ Bucket: env.EGRESS_S3_BUCKET, Key: asKey(key) }));
  if (!object.Body) throw new Error(`Recording segment is empty: ${key}`);
  const bytes = await object.Body.transformToByteArray();
  await writeFile(destination, Buffer.from(bytes));
}

async function ffmpeg(args: string[], cwd: string): Promise<void> {
  await runProcess(env.LIVE_RECORDING_FFMPEG_PATH, args, {
    cwd,
    timeout: env.LIVE_RECORDING_MERGE_TIMEOUT_MS,
    maxBuffer: 4 * 1024 * 1024,
  });
}

async function probeDuration(mp4Path: string, cwd: string): Promise<number | undefined> {
  try {
    const { stdout } = await runProcess(
      env.LIVE_RECORDING_FFPROBE_PATH,
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', mp4Path],
      { cwd, timeout: 30_000, maxBuffer: 64 * 1024 },
    );
    const seconds = Math.round(Number.parseFloat(stdout.trim()));
    return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Concatenates the MP4 files written by each Egress segment into a single,
 * streamable MP4. `-c copy` preserves the studio profile and avoids a slow
 * re-encode; a re-encode is only used when the segments cannot be stream-copied.
 */
export async function mergeRecordingSegments(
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

    const listPath = join(workDir, 'concat.txt');
    await writeFile(listPath, names.map((name) => `file '${name}'`).join('\n') + '\n');

    const outputName = 'final.mp4';
    try {
      await ffmpeg(
        ['-y', '-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c', 'copy', '-movflags', '+faststart', outputName],
        workDir,
      );
    } catch {
      // Segments with slightly different timebases can fail stream copy. A
      // single re-encode is still cheaper than losing the recording entirely.
      await ffmpeg(
        [
          '-y', '-f', 'concat', '-safe', '0', '-i', 'concat.txt',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputName,
        ],
        workDir,
      );
    }

    const recordingKey = mergedRecordingKey(sessionId, generation);
    const finalPath = join(workDir, outputName);
    await client.send(
      new PutObjectCommand({
        Bucket: env.EGRESS_S3_BUCKET,
        Key: asKey(recordingKey),
        Body: createReadStream(finalPath),
        ContentType: 'video/mp4',
      }),
    );

    return {
      recordingKey,
      durationSeconds: await probeDuration(outputName, workDir),
    };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
