import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const migrationsDir = fileURLToPath(new URL('../prisma/migrations/', import.meta.url));
const prefixPattern = /^(\d{14})_/;

// These prefixes were already applied before the convention check existed.
// Existing migrations must never be renamed, so they are grandfathered here.
const legacyDuplicatePrefixes = new Set(['20261125120000', '20261127000000']);

function prefixesByDirectory() {
  const groups = new Map<string, string[]>();
  for (const entry of readdirSync(migrationsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const match = prefixPattern.exec(entry.name);
    if (!match) continue;
    const prefix = match[1] as string;
    groups.set(prefix, [...(groups.get(prefix) ?? []), entry.name]);
  }
  return groups;
}

describe('migration ordering convention', () => {
  it('does not introduce duplicate timestamp prefixes', () => {
    const duplicates = [...prefixesByDirectory()]
      .filter(([prefix]) => !legacyDuplicatePrefixes.has(prefix))
      .filter(([, dirs]) => dirs.length > 1);
    expect(duplicates).toEqual([]);
  });

  it('keeps the PR-0 migration as a new unique timestamp', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261128140000')).toEqual(['20261128140000_pr0_security_hardening']);
  });

  it('keeps the PR-1 staff roles migration as a new unique timestamp', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261128160000')).toEqual(['20261128160000_pr1_staff_roles']);
  });

  it('keeps the PR-2 school details migration as a new unique timestamp', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261128170000')).toEqual(['20261128170000_pr2_school_details']);
  });

  it('keeps the PR-4 instructor context migrations as new unique timestamps', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261128190000')).toEqual(['20261128190000_pr4_instructor_context']);
    expect(groups.get('20261128193000')).toEqual(['20261128193000_pr4_former_instructor_marker']);
  });

  it('keeps the PR-5 course runs migration as a new unique timestamp', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261128200000')).toEqual(['20261128200000_pr5_course_runs']);
  });

  it('keeps the PR-6 scheduling migration as a new unique timestamp', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261128210000')).toEqual(['20261128210000_pr6_scheduling']);
  });

  it('keeps the PR-7 execution results migration as a new unique timestamp', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261128220000')).toEqual(['20261128220000_pr7_execution_results']);
  });

  it('keeps the PR-8 contracts migration as a new unique timestamp', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261128230000')).toEqual(['20261128230000_pr8_contracts']);
  });

  it('keeps the PR-9 finance migrations as new unique timestamps', () => {
    const groups = prefixesByDirectory();
    expect(groups.get('20261129000000')).toEqual(['20261129000000_pr9_finance']);
    expect(groups.get('20261129001000')).toEqual(['20261129001000_pr9_invoice_discount_reason']);
  });
});
