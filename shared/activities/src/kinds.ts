/** Platform-independent identifiers. Keep these values stable; they are persisted in JSON. */
export const ACTIVITY_KINDS = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'CROSSWORD',
  'WORD_SEARCH',
  'MATCHING',
  'ORDERING',
  'FILL_IN_THE_BLANKS',
  'POLL',
  'OPEN',
] as const;

export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Execution context, not content kind. The same definition works in all three modes. */
export const EXECUTION_MODES = ['QUIZ', 'PRACTICE', 'LIVE'] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export const PARTICIPANT_MODES = ['INDIVIDUAL', 'GROUP'] as const;
export type ParticipantMode = (typeof PARTICIPANT_MODES)[number];

export const GRADING_STATUSES = [
  'GRADED',
  'PENDING',
  'POLL',
  'UNANSWERED',
  'INVALID',
] as const;
export type GradingStatus = (typeof GRADING_STATUSES)[number];

/** Optional reporting classification carried in the public activity config. */
export const ASSESSMENT_KINDS = ['PRE', 'POST', 'NONE'] as const;
export type AssessmentKind = (typeof ASSESSMENT_KINDS)[number];

export const ACTIVITY_CAPABILITIES: Record<
  ActivityKind,
  { autoGradable: boolean; exposesCorrectAnswer: boolean; requiresOptions: boolean }
> = {
  SINGLE_CHOICE: { autoGradable: true, exposesCorrectAnswer: true, requiresOptions: true },
  MULTIPLE_CHOICE: { autoGradable: true, exposesCorrectAnswer: true, requiresOptions: true },
  TRUE_FALSE: { autoGradable: true, exposesCorrectAnswer: true, requiresOptions: false },
  CROSSWORD: { autoGradable: true, exposesCorrectAnswer: true, requiresOptions: false },
  WORD_SEARCH: { autoGradable: true, exposesCorrectAnswer: true, requiresOptions: false },
  MATCHING: { autoGradable: true, exposesCorrectAnswer: true, requiresOptions: false },
  ORDERING: { autoGradable: true, exposesCorrectAnswer: true, requiresOptions: false },
  FILL_IN_THE_BLANKS: { autoGradable: true, exposesCorrectAnswer: true, requiresOptions: false },
  POLL: { autoGradable: false, exposesCorrectAnswer: false, requiresOptions: true },
  OPEN: { autoGradable: false, exposesCorrectAnswer: false, requiresOptions: false },
};
