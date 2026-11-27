import type { ActivityKind } from './kinds.js';

export type ActivityEditorShape =
  | 'options'
  | 'trueFalse'
  | 'crossword'
  | 'wordSearch'
  | 'matching'
  | 'ordering'
  | 'blanks'
  | 'poll'
  | 'open';

/**
 * Data-only descriptors shared by the server validator and both UI builders.
 * Runtime Zod schemas remain server-owned so clients need no new dependency.
 */
export const ACTIVITY_SCHEMA_DESCRIPTORS: Record<
  ActivityKind,
  {
    editor: ActivityEditorShape;
    hasCorrectAnswer: boolean;
    requiresGrid: boolean;
    requiresOptions: boolean;
    answerKey: string;
  }
> = {
  SINGLE_CHOICE: {
    editor: 'options',
    hasCorrectAnswer: true,
    requiresGrid: false,
    requiresOptions: true,
    answerKey: 'choiceIndex',
  },
  MULTIPLE_CHOICE: {
    editor: 'options',
    hasCorrectAnswer: true,
    requiresGrid: false,
    requiresOptions: true,
    answerKey: 'choiceIndexes',
  },
  TRUE_FALSE: {
    editor: 'trueFalse',
    hasCorrectAnswer: true,
    requiresGrid: false,
    requiresOptions: false,
    answerKey: 'value',
  },
  CROSSWORD: {
    editor: 'crossword',
    hasCorrectAnswer: true,
    requiresGrid: true,
    requiresOptions: false,
    answerKey: 'entries',
  },
  WORD_SEARCH: {
    editor: 'wordSearch',
    hasCorrectAnswer: true,
    requiresGrid: true,
    requiresOptions: false,
    answerKey: 'selectedWordIds',
  },
  MATCHING: {
    editor: 'matching',
    hasCorrectAnswer: true,
    requiresGrid: false,
    requiresOptions: false,
    answerKey: 'pairs',
  },
  ORDERING: {
    editor: 'ordering',
    hasCorrectAnswer: true,
    requiresGrid: false,
    requiresOptions: false,
    answerKey: 'orderedIds',
  },
  FILL_IN_THE_BLANKS: {
    editor: 'blanks',
    hasCorrectAnswer: true,
    requiresGrid: false,
    requiresOptions: false,
    answerKey: 'blanks',
  },
  POLL: {
    editor: 'poll',
    hasCorrectAnswer: false,
    requiresGrid: false,
    requiresOptions: true,
    answerKey: 'optionIndex',
  },
  OPEN: {
    editor: 'open',
    hasCorrectAnswer: false,
    requiresGrid: false,
    requiresOptions: false,
    answerKey: 'text',
  },
};
