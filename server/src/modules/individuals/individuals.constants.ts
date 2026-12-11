import { env } from '../../env.js';

/** Versioned terms + privacy acceptance captured at signup (plan v3.2 §3.2). */
export const POLICY_VERSION = '2026-12-11';

/** Internal compatibility tenant (virtual school) constants. */
export const DIRECT_SCHOOL_CODE = 'ALIF-DIRECT';
export const DIRECT_SCHOOL_NAME = 'التعلم الفردي — منصة ألف';

/**
 * Synthetic email domain for compatibility learner identities. Never a real
 * inbox; the placeholder password hash makes these rows unloginable by design.
 */
export const DIRECT_LEARNER_EMAIL_SUFFIX = '@direct.alif.internal';

/** Maximum learner profiles one buyer may own (checkout seat cap is 10). */
export const MAX_LEARNER_PROFILES = 10;

let individualsEnabled = env.INDIVIDUALS_ENABLED;

/** Individuals-channel kill switch; production truth is the env var. */
export function isIndividualsEnabled(): boolean {
  return individualsEnabled;
}

/** Test-only override so the kill switch is verifiable without env restarts. */
export function setIndividualsEnabledForTests(value: boolean): void {
  individualsEnabled = value;
}
