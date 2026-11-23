import { randomInt } from 'node:crypto';

/** Ambiguous characters (0, O, 1, I) are excluded so codes are easy to read aloud. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Canonical display format: ALF-XXXX-XXXX. */
export function generateStudentCode(): string {
  let body = '';
  for (let i = 0; i < 8; i += 1) {
    body += ALPHABET[randomInt(ALPHABET.length)];
  }
  return `ALF-${body.slice(0, 4)}-${body.slice(4)}`;
}

/** Accepts lowercase input and common spacing so students can type codes easily. */
export function normalizeStudentCode(value: string): string {
  const compact = value.trim().toUpperCase().replace(/^ALF[-\s]*/, '').replace(/[^A-Z0-9]/g, '');
  return `ALF-${compact.slice(0, 4)}-${compact.slice(4, 8)}`;
}

export function isValidStudentCode(value: string): boolean {
  return /^ALF-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(normalizeStudentCode(value));
}
