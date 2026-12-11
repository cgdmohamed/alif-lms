import { tooManyAttempts } from './http-error.js';

/**
 * In-memory per-key failure tracking with exponential lockout. Guards the
 * school student code and customer email/password login surfaces against
 * online guessing. Process-local by design (KISS): the route rate limiter is
 * the outer guard for multi-replica deployments, and this map bounds itself.
 */
const MAX_FAILURES = 5;
const BASE_LOCK_MS = 60_000;
const MAX_LOCK_MS = 60 * 60_000;
const MAX_TRACKED_KEYS = 10_000;

type Entry = { failures: number; lockedUntil: number };

const attempts = new Map<string, Entry>();

function prune(now: number): void {
  if (attempts.size <= MAX_TRACKED_KEYS) return;
  for (const [key, entry] of attempts) {
    if (entry.lockedUntil <= now) attempts.delete(key);
  }
}

/** Throws 429 (TOO_MANY_ATTEMPTS) while the key is locked out. */
export function assertAttemptAllowed(key: string, now = Date.now()): void {
  const entry = attempts.get(key);
  if (entry && entry.lockedUntil > now) {
    const minutes = Math.max(1, Math.ceil((entry.lockedUntil - now) / 60_000));
    throw tooManyAttempts(`محاولات كثيرة؛ حاول مجدداً بعد ${minutes} دقيقة`);
  }
}

export function recordFailure(key: string, now = Date.now()): void {
  prune(now);
  const entry = attempts.get(key) ?? { failures: 0, lockedUntil: 0 };
  entry.failures += 1;
  if (entry.failures >= MAX_FAILURES) {
    const lockMs = Math.min(BASE_LOCK_MS * 2 ** (entry.failures - MAX_FAILURES), MAX_LOCK_MS);
    entry.lockedUntil = now + lockMs;
  }
  attempts.set(key, entry);
}

export function recordSuccess(key: string): void {
  attempts.delete(key);
}

/** Test-only hook so suites never depend on wall-clock lock windows. */
export function resetLoginBackoff(): void {
  attempts.clear();
}
