import { createHmac, timingSafeEqual } from 'node:crypto';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../env.js';

const EXPIRES_PARAM = 'expires';
const SIGNATURE_PARAM = 'signature';
const SIGNATURE_VERSION = 'alif-playback-v1';

type CachedSignedUrl = { url: string; expiresAt: number };

/**
 * Signed URLs must stay stable for their lifetime. Re-signing on every read
 * changes the X-Amz and signature query parameters and makes video players
 * reload the same object, so reuse one URL until it is close to expiry.
 */
const signedUrlCache = new Map<string, CachedSignedUrl>();

function cacheSafetyWindowMs(): number {
  const ttlMs = env.LIVE_PLAYBACK_URL_TTL_SECONDS * 1000;
  return Math.min(60_000, Math.max(1_000, Math.floor(ttlMs / 10)));
}

function cachedSignedUrl(key: string, now = Date.now()): string | null {
  for (const [cachedKey, value] of signedUrlCache) {
    if (value.expiresAt <= now) signedUrlCache.delete(cachedKey);
  }
  const value = signedUrlCache.get(key);
  if (!value || value.expiresAt - now <= cacheSafetyWindowMs()) return null;
  return value.url;
}

function rememberSignedUrl(key: string, url: string, now = Date.now()): string {
  signedUrlCache.set(key, {
    url,
    expiresAt: now + env.LIVE_PLAYBACK_URL_TTL_SECONDS * 1000,
  });
  return url;
}

function signingSecret(): string {
  return env.LIVE_PLAYBACK_SIGNING_SECRET ?? env.JWT_ACCESS_SECRET;
}

/**
 * Canonical input shared by the app and the CDN/edge verifier. It contains only
 * values visible in the URL, so an edge can recompute the HMAC without a
 * database lookup or a hidden session identifier.
 */
function canonicalUrl(parsed: URL): string {
  parsed.searchParams.delete(EXPIRES_PARAM);
  parsed.searchParams.delete(SIGNATURE_PARAM);
  return `${SIGNATURE_VERSION}|${parsed.origin}${parsed.pathname}${parsed.search}`;
}

/**
 * Signs the CDN playback URL with a short-lived HMAC. The server authorizes the
 * viewer before issuing it; the CDN/edge must validate `expires` and `signature`
 * with the same secret so a leaked URL cannot be replayed after expiry.
 */
export function signPlaybackUrl(url: string, now = Date.now()): string {
  const parsed = new URL(url);
  const canonical = canonicalUrl(parsed);
  const expires = Math.floor(now / 1000) + env.LIVE_PLAYBACK_URL_TTL_SECONDS;
  const signature = createHmac('sha256', signingSecret())
    .update(`${canonical}|${EXPIRES_PARAM}=${expires}`)
    .digest('base64url');
  parsed.searchParams.set(EXPIRES_PARAM, String(expires));
  parsed.searchParams.set(SIGNATURE_PARAM, signature);
  return parsed.toString();
}

/** HMAC playback URLs are cached too, for the same no-reload reason as S3 URLs. */
export function stableSignedPlaybackUrl(
  url: string,
  now = Date.now(),
  forceRefresh = false,
): string {
  const secretFingerprint = createHmac('sha256', signingSecret())
    .update('playback-url-cache')
    .digest('hex')
    .slice(0, 16);
  const cacheKey = `hmac|${secretFingerprint}|${url}`;
  if (!forceRefresh) {
    const cached = cachedSignedUrl(cacheKey, now);
    if (cached) return cached;
  }
  const signed = signPlaybackUrl(url, now);
  rememberSignedUrl(cacheKey, signed, now);
  return signed;
}

/** Constant-time check used by CDN-compatible verifiers and tests. */
export function verifyPlaybackSignature(url: string, now = Date.now()): boolean {
  try {
    const parsed = new URL(url);
    const expiresText = parsed.searchParams.get(EXPIRES_PARAM);
    const signature = parsed.searchParams.get(SIGNATURE_PARAM);
    if (!expiresText || !signature || !/^\d+$/.test(expiresText)) return false;
    const expires = Number(expiresText);
    if (!Number.isSafeInteger(expires) || expires <= Math.floor(now / 1000)) return false;

    const canonical = canonicalUrl(parsed);
    const expected = createHmac('sha256', signingSecret())
      .update(`${canonical}|${EXPIRES_PARAM}=${expires}`)
      .digest('base64url');
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
  } catch {
    return false;
  }
}

export function s3PresigningConfigured(): boolean {
  return Boolean(
    env.EGRESS_S3_ACCESS_KEY &&
      env.EGRESS_S3_SECRET_ACCESS_KEY &&
      !env.EGRESS_S3_BUCKET.startsWith('change-me'),
  );
}

/**
 * Authorized playback is served by a short-lived S3 SigV4 GET when the app owns
 * read credentials. The CDN template/HMAC path remains the fallback for setups
 * that terminate playback access at the edge instead.
 */
export async function presignRecordingUrl(
  recordingKey: string,
  forceRefresh = false,
): Promise<string | null> {
  if (!s3PresigningConfigured()) return null;
  const key = recordingKey.replace(/^\/+/, '');
  if (!key) return null;

  const cacheKey = [
    's3',
    env.EGRESS_S3_BUCKET,
    env.EGRESS_S3_REGION,
    env.EGRESS_S3_ENDPOINT ?? '',
    env.EGRESS_S3_ACCESS_KEY ?? '',
    key,
  ].join('|');
  const cached = forceRefresh ? null : cachedSignedUrl(cacheKey);
  if (cached) return cached;

  const client = new S3Client({
    region: env.EGRESS_S3_REGION,
    credentials: {
      accessKeyId: env.EGRESS_S3_ACCESS_KEY!,
      secretAccessKey: env.EGRESS_S3_SECRET_ACCESS_KEY!,
    },
    ...(env.EGRESS_S3_ENDPOINT
      ? { endpoint: env.EGRESS_S3_ENDPOINT, forcePathStyle: true }
      : {}),
  });
  const url = await getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: env.EGRESS_S3_BUCKET, Key: key }),
    { expiresIn: env.LIVE_PLAYBACK_URL_TTL_SECONDS },
  );
  return rememberSignedUrl(cacheKey, url);
}

export function recordingRetentionCutoff(now = Date.now()): Date {
  return new Date(now - env.LIVE_RECORDING_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

export function recordingRetentionExpiry(now = Date.now()): Date {
  return new Date(now + env.LIVE_RECORDING_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/** Playback stops at the configured retention age; S3 lifecycle removes the object. */
export function isRecordingWithinRetention(recordingAt: string | Date, now = Date.now()): boolean {
  const time = recordingAt instanceof Date ? recordingAt.getTime() : Date.parse(recordingAt);
  if (!Number.isFinite(time)) return false;
  return time >= recordingRetentionCutoff(now).getTime();
}
