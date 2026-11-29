import type { GridSelection } from './grid.js';
import type { AssessmentKind, ParticipantMode } from './kinds.js';
import type { TextNormalizationOptions } from './normalize.js';

export interface GridPosition {
  row: number;
  col: number;
}

export type GridDirection = 'ACROSS' | 'DOWN' | 'DIAGONAL_DOWN' | 'DIAGONAL_UP';

interface BaseConfig {
  skillCodes: string[];
  participantMode: ParticipantMode;
  normalization?: TextNormalizationOptions;
  /** Optional reporting metadata; never affects grading. */
  assessmentKind?: AssessmentKind;
  /** Optional live/self-paced countdown shown by the player and broadcast canvas. */
  timeLimitSeconds?: number;
  /** Frozen at launch; default is one attempt per participant/group. */
  attemptLimit?: number;
}

export type ActivityConfig =
  | (BaseConfig & { kind: 'SINGLE_CHOICE'; options: string[] })
  | (BaseConfig & { kind: 'MULTIPLE_CHOICE'; options: string[] })
  | (BaseConfig & { kind: 'TRUE_FALSE' })
  | (BaseConfig & { kind: 'CROSSWORD'; grid: string[][]; clues: CrosswordClue[] })
  | (BaseConfig & { kind: 'WORD_SEARCH'; grid: string[][]; targets: WordSearchTarget[] })
  | (BaseConfig & { kind: 'MATCHING'; left: string[]; right: string[] })
  | (BaseConfig & { kind: 'ORDERING'; items: string[] })
  | (BaseConfig & { kind: 'FILL_IN_THE_BLANKS'; blankIds: string[]; text?: string })
  | (BaseConfig & { kind: 'POLL'; options: string[] })
  | (BaseConfig & { kind: 'OPEN' });

export interface CrosswordEntry {
  id: string;
  answer: string;
  clue?: string;
  start: GridPosition;
  direction: GridDirection;
}

export interface WordSearchWord {
  id: string;
  value: string;
  start: GridPosition;
  direction: GridDirection;
}

export interface FillBlank {
  id: string;
  acceptedAnswers: string[];
  hint?: string;
}

/** Public clue geometry tells learners where to enter letters. */
export interface CrosswordClue {
  id: string;
  clue: string;
  length: number;
  start?: GridPosition;
  direction?: GridDirection;
}

export interface WordSearchTarget {
  id: string;
  label: string;
}

/** Private authoring data. Never serialize this to a learner. */
export type ActivityAnswerSpec =
  | { kind: 'SINGLE_CHOICE'; options: string[]; correctIndex: number }
  | { kind: 'MULTIPLE_CHOICE'; options: string[]; correctIndexes: number[] }
  | { kind: 'TRUE_FALSE'; correctValue: boolean }
  | { kind: 'CROSSWORD'; entries: CrosswordEntry[] }
  | { kind: 'WORD_SEARCH'; words: WordSearchWord[] }
  | { kind: 'MATCHING'; correctPairs: Record<string, string> }
  | { kind: 'ORDERING'; correctOrderIds: string[] }
  | { kind: 'FILL_IN_THE_BLANKS'; blanks: FillBlank[] }
  | { kind: 'POLL'; options: string[] }
  | { kind: 'OPEN'; guidance?: string };

/** Learner-submitted answer. Correctness is always computed on the server. */
export type ActivityAnswer =
  | { kind: 'SINGLE_CHOICE'; choiceIndex: number | null }
  | { kind: 'MULTIPLE_CHOICE'; choiceIndexes: number[] }
  | { kind: 'TRUE_FALSE'; value: boolean | null }
  | { kind: 'CROSSWORD'; entries: Record<string, string> }
  | { kind: 'WORD_SEARCH'; paths: GridSelection[] }
  | { kind: 'MATCHING'; pairs: Record<string, string> }
  | { kind: 'ORDERING'; orderedIds: string[] }
  | { kind: 'FILL_IN_THE_BLANKS'; blanks: Record<string, string> }
  | { kind: 'POLL'; optionIndex: number | null }
  | { kind: 'OPEN'; text: string };

export function emptyAnswer(kind: ActivityConfig['kind']): ActivityAnswer {
  switch (kind) {
    case 'SINGLE_CHOICE':
      return { kind, choiceIndex: null };
    case 'POLL':
      return { kind, optionIndex: null };
    case 'MULTIPLE_CHOICE':
      return { kind, choiceIndexes: [] };
    case 'TRUE_FALSE':
      return { kind, value: null };
    case 'CROSSWORD':
      return { kind, entries: {} };
    case 'WORD_SEARCH':
      return { kind, paths: [] };
    case 'MATCHING':
      return { kind, pairs: {} };
    case 'ORDERING':
      return { kind, orderedIds: [] };
    case 'FILL_IN_THE_BLANKS':
      return { kind, blanks: {} };
    case 'OPEN':
      return { kind, text: '' };
  }
}
