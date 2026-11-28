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
];
/** Execution context, not content kind. The same definition works in all three modes. */
export const EXECUTION_MODES = ['QUIZ', 'PRACTICE', 'LIVE'];
export const PARTICIPANT_MODES = ['INDIVIDUAL', 'GROUP'];
export const GRADING_STATUSES = [
    'GRADED',
    'PENDING',
    'POLL',
    'UNANSWERED',
    'INVALID',
];
/** Optional reporting classification carried in the public activity config. */
export const ASSESSMENT_KINDS = ['PRE', 'POST', 'NONE'];
export const ACTIVITY_CAPABILITIES = {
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
//# sourceMappingURL=kinds.js.map