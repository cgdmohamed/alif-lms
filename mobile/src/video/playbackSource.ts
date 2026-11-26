/**
 * Signed playback URLs change their query string on every new signature even
 * though they point at the same object. Keep that identity separate from the
 * signed URL so a fresh signature cannot remount a playing video.
 */
export function playbackSourceIdentity(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url;
  }
}

function parseAwsDate(value: string): number {
  if (!/^\d{8}T\d{6}Z$/.test(value)) return NaN;
  const iso = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T${value.slice(9, 11)}:${value.slice(11, 13)}:${value.slice(13, 15)}Z`;
  return Date.parse(iso);
}

export function playbackExpiresAt(url: string | null): number | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const awsDate = parsed.searchParams.get('X-Amz-Date');
    const awsExpires = parsed.searchParams.get('X-Amz-Expires');
    if (awsDate && awsExpires) {
      const issuedAt = parseAwsDate(awsDate);
      const seconds = Number(awsExpires);
      if (Number.isFinite(issuedAt) && Number.isFinite(seconds)) {
        return issuedAt + seconds * 1000;
      }
    }
    const hmacExpires = parsed.searchParams.get('expires');
    if (hmacExpires && /^\d+$/.test(hmacExpires)) {
      return Number(hmacExpires) * 1000;
    }
  } catch {
    // Keep the existing URL when it cannot be inspected; never loop on refresh.
  }
  return null;
}

/** Keep the current signed URL unless the object changed or the old one expired. */
export function stablePlaybackUrl(current: string | null, next: string | null): string | null {
  if (!next) return current;
  if (!current || playbackSourceIdentity(current) !== playbackSourceIdentity(next)) return next;
  const expiresAt = playbackExpiresAt(current);
  if (expiresAt !== null && expiresAt <= Date.now()) return next;
  return current;
}
