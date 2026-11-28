/** Platform-independent identifiers. Keep these values stable; they are persisted in JSON. */
export declare const ACTIVITY_KINDS: readonly ["SINGLE_CHOICE", "MULTIPLE_CHOICE", "TRUE_FALSE", "CROSSWORD", "WORD_SEARCH", "MATCHING", "ORDERING", "FILL_IN_THE_BLANKS", "POLL", "OPEN"];
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
/** Execution context, not content kind. The same definition works in all three modes. */
export declare const EXECUTION_MODES: readonly ["QUIZ", "PRACTICE", "LIVE"];
export type ExecutionMode = (typeof EXECUTION_MODES)[number];
export declare const PARTICIPANT_MODES: readonly ["INDIVIDUAL", "GROUP"];
export type ParticipantMode = (typeof PARTICIPANT_MODES)[number];
export declare const GRADING_STATUSES: readonly ["GRADED", "PENDING", "POLL", "UNANSWERED", "INVALID"];
export type GradingStatus = (typeof GRADING_STATUSES)[number];
/** Optional reporting classification carried in the public activity config. */
export declare const ASSESSMENT_KINDS: readonly ["PRE", "POST", "NONE"];
export type AssessmentKind = (typeof ASSESSMENT_KINDS)[number];
export declare const ACTIVITY_CAPABILITIES: Record<ActivityKind, {
    autoGradable: boolean;
    exposesCorrectAnswer: boolean;
    requiresOptions: boolean;
}>;
