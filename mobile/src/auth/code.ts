/**
 * Mirrors the server's student-code normalization so the field, validation and
 * helper text agree: lowercase and spaces are accepted, then normalized to
 * ALF-XXXX-XXXX before submission.
 */
export function normalizeStudentCode(value: string): string {
  const compact = value
    .trim()
    .toUpperCase()
    .replace(/^ALF[-\s]*/, '')
    .replace(/[^A-Z0-9]/g, '');
  return `ALF-${compact.slice(0, 4)}-${compact.slice(4, 8)}`;
}

export function isValidStudentCode(value: string): boolean {
  return /^ALF-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalizeStudentCode(value));
}
