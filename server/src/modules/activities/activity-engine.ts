import {
  ACTIVITY_CAPABILITIES,
  gridEntry,
  gridSelectionCells,
  gridSelectionKey,
  normalizeText,
  STRICT_TEXT_NORMALIZATION,
  type ActivityAnswer,
  type ActivityAnswerSpec,
  type ActivityConfig,
  type TextNormalizationOptions,
} from '@alif/activities';
import { ActivityResultStatus } from '@prisma/client';

/** A learner answer cannot be graded against a different activity definition. */
export class AnswerKindMismatchError extends Error {
  constructor() {
    super('ACTIVITY_ANSWER_KIND_MISMATCH');
  }
}

/** Duplicate, unknown or out-of-range learner values are never graded. */
export class InvalidActivityAnswerError extends Error {
  constructor() {
    super('ACTIVITY_INVALID_ANSWER');
  }
}

export type GradedItem = {
  ordinal: number;
  itemId?: string;
  /** Shared answer format, narrowed to this item. Stored on Attempt.answer. */
  answer: Record<string, unknown>;
  /** Legacy numeric field; -1 means "not applicable" for non-choice kinds. */
  answerIndex: number;
  correct: boolean;
  pointsEarned: number;
  pointsPossible: number;
  status: ActivityResultStatus;
};

export type ActivityGrade = {
  score: number;
  maxScore: number;
  scorePercent: number | null;
  status: ActivityResultStatus;
  items: GradedItem[];
};

type DraftItem = Omit<GradedItem, 'pointsEarned' | 'pointsPossible'>;

/** Keeps integer points exact across every item; remainder goes to the first item. */
export function distributePoints(total: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(total / count);
  const points = Array.from({ length: count }, () => base);
  for (let index = 0; index < total - base * count; index += 1) points[index] += 1;
  return points;
}

function sameSet<T>(left: T[], right: T[]): boolean {
  const first = new Set(left);
  const second = new Set(right);
  return (
    first.size === left.length &&
    second.size === right.length &&
    first.size === second.size &&
    [...second].every((value) => first.has(value))
  );
}

function normalized(value: string, options?: TextNormalizationOptions): string {
  return normalizeText(value, options ?? STRICT_TEXT_NORMALIZATION);
}

function invalid(): never {
  throw new InvalidActivityAnswerError();
}

function inRange(index: number, length: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < length;
}

/**
 * Validates learner values against the frozen definition. Schema parsing checks
 * shapes; only this function knows which ids/indexes belong to this activity.
 */
export function assertActivityAnswerValid(
  config: ActivityConfig,
  spec: ActivityAnswerSpec,
  answer: ActivityAnswer,
): void {
  if (answer.kind !== config.kind || answer.kind !== spec.kind) {
    throw new AnswerKindMismatchError();
  }
  switch (answer.kind) {
    case 'SINGLE_CHOICE':
      if (spec.kind !== 'SINGLE_CHOICE' || config.kind !== 'SINGLE_CHOICE') {
        throw new AnswerKindMismatchError();
      }
      if (answer.choiceIndex !== null && !inRange(answer.choiceIndex, config.options.length)) {
        invalid();
      }
      break;
    case 'MULTIPLE_CHOICE':
      if (spec.kind !== 'MULTIPLE_CHOICE' || config.kind !== 'MULTIPLE_CHOICE') {
        throw new AnswerKindMismatchError();
      }
      if (
        new Set(answer.choiceIndexes).size !== answer.choiceIndexes.length ||
        answer.choiceIndexes.some((index) => !inRange(index, config.options.length))
      ) {
        invalid();
      }
      break;
    case 'TRUE_FALSE':
      break;
    case 'CROSSWORD': {
      if (spec.kind !== 'CROSSWORD') throw new AnswerKindMismatchError();
      const ids = new Set(spec.entries.map((entry) => entry.id));
      if (Object.keys(answer.entries).some((key) => !ids.has(key))) invalid();
      break;
    }
    case 'WORD_SEARCH': {
      if (config.kind !== 'WORD_SEARCH') throw new AnswerKindMismatchError();
      if (
        answer.paths.length > config.targets.length ||
        new Set(answer.paths.map(gridSelectionKey)).size !== answer.paths.length ||
        answer.paths.some((path) => !gridSelectionCells(config.grid, path))
      ) {
        invalid();
      }
      break;
    }
    case 'MATCHING': {
      if (spec.kind !== 'MATCHING' || config.kind !== 'MATCHING') {
        throw new AnswerKindMismatchError();
      }
      const left = new Set(config.left);
      const right = new Set(config.right);
      const values = Object.values(answer.pairs);
      if (
        Object.keys(answer.pairs).some((key) => !left.has(key)) ||
        values.some((value) => !right.has(value)) ||
        new Set(values).size !== values.length
      ) {
        invalid();
      }
      break;
    }
    case 'ORDERING':
      if (config.kind !== 'ORDERING') throw new AnswerKindMismatchError();
      if (
        new Set(answer.orderedIds).size !== answer.orderedIds.length ||
        answer.orderedIds.some((id) => !config.items.includes(id))
      ) {
        invalid();
      }
      break;
    case 'FILL_IN_THE_BLANKS': {
      if (spec.kind !== 'FILL_IN_THE_BLANKS') throw new AnswerKindMismatchError();
      const ids = new Set(spec.blanks.map((blank) => blank.id));
      if (Object.keys(answer.blanks).some((key) => !ids.has(key))) invalid();
      break;
    }
    case 'POLL':
      if (config.kind !== 'POLL') throw new AnswerKindMismatchError();
      if (answer.optionIndex !== null && !inRange(answer.optionIndex, config.options.length)) {
        invalid();
      }
      break;
    case 'OPEN':
      break;
  }
}

/** Number of independently scoreable items, used when a lesson has no maxPoints. */
export function gradableItemCount(config: ActivityConfig, spec: ActivityAnswerSpec): number {
  if (!ACTIVITY_CAPABILITIES[config.kind].autoGradable) return 1;
  switch (spec.kind) {
    case 'CROSSWORD':
      return spec.entries.length;
    case 'WORD_SEARCH':
      return spec.words.length;
    case 'MATCHING':
      return Object.keys(spec.correctPairs).length;
    case 'FILL_IN_THE_BLANKS':
      return spec.blanks.length;
    default:
      return 1;
  }
}

/**
 * Pure, authoritative grading. The private spec never leaves this function:
 * callers persist only the outcome and the learner's own answer.
 */
export function gradeActivity(
  config: ActivityConfig,
  spec: ActivityAnswerSpec,
  answer: ActivityAnswer,
  maxScore: number,
): ActivityGrade {
  assertActivityAnswerValid(config, spec, answer);
  const options = config.normalization;
  let draft: DraftItem[];

  switch (answer.kind) {
    case 'SINGLE_CHOICE': {
      if (spec.kind !== 'SINGLE_CHOICE') throw new AnswerKindMismatchError();
      const choice = answer.choiceIndex;
      draft = [
        {
          ordinal: 0,
          answer: { kind: answer.kind, choiceIndex: choice },
          answerIndex: choice ?? -1,
          correct: choice !== null && spec.correctIndex === choice,
          status:
            choice === null ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        },
      ];
      break;
    }
    case 'MULTIPLE_CHOICE': {
      if (spec.kind !== 'MULTIPLE_CHOICE') throw new AnswerKindMismatchError();
      const choices = answer.choiceIndexes;
      draft = [
        {
          ordinal: 0,
          answer: { kind: answer.kind, choiceIndexes: choices },
          answerIndex: -1,
          correct: choices.length > 0 && sameSet(choices, spec.correctIndexes),
          status:
            choices.length === 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        },
      ];
      break;
    }
    case 'TRUE_FALSE': {
      if (spec.kind !== 'TRUE_FALSE') throw new AnswerKindMismatchError();
      draft = [
        {
          ordinal: 0,
          answer: { kind: answer.kind, value: answer.value },
          answerIndex: -1,
          correct: answer.value !== null && answer.value === spec.correctValue,
          status: answer.value === null ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        },
      ];
      break;
    }
    case 'CROSSWORD': {
      if (spec.kind !== 'CROSSWORD') throw new AnswerKindMismatchError();
      draft = spec.entries.map((entry, ordinal) => {
        const value = answer.entries[entry.id] ?? '';
        return {
          ordinal,
          itemId: entry.id,
          answer: { kind: answer.kind, entries: { [entry.id]: value } },
          answerIndex: -1,
          correct: value.trim().length > 0 && normalized(value, options) === normalized(entry.answer, options),
          status:
            value.trim().length === 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        };
      });
      break;
    }
    case 'WORD_SEARCH': {
      if (spec.kind !== 'WORD_SEARCH' || config.kind !== 'WORD_SEARCH') {
        throw new AnswerKindMismatchError();
      }
      const selected = new Map(answer.paths.map(path => [gridSelectionKey(path), path]));
      draft = spec.words.map((word, ordinal) => {
        const cells = gridEntry(word.start, word.direction, word.value.length);
        const end = cells[cells.length - 1];
        const path = selected.get(gridSelectionKey({ start: word.start, end }));
        const spelling = cells.map(({ row, col }) => config.grid[row]?.[col] ?? '').join('');
        return {
          ordinal,
          itemId: word.id,
          answer: { kind: answer.kind, paths: path ? [path] : [] },
          answerIndex: -1,
          correct: Boolean(path) && normalized(spelling, options) === normalized(word.value, options),
          status: selected.size === 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        };
      });
      break;
    }
    case 'MATCHING': {
      if (spec.kind !== 'MATCHING' || config.kind !== 'MATCHING') {
        throw new AnswerKindMismatchError();
      }
      draft = config.left.map((left, ordinal) => {
        const value = answer.pairs[left] ?? '';
        return {
          ordinal,
          itemId: left,
          answer: { kind: answer.kind, pairs: { [left]: value } },
          answerIndex: -1,
          correct: value.length > 0 && value === spec.correctPairs[left],
          status: value.length === 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        };
      });
      break;
    }
    case 'ORDERING': {
      if (spec.kind !== 'ORDERING') throw new AnswerKindMismatchError();
      const ordered = answer.orderedIds;
      draft = [
        {
          ordinal: 0,
          answer: { kind: answer.kind, orderedIds: ordered },
          answerIndex: -1,
          correct:
            ordered.length === spec.correctOrderIds.length &&
            ordered.every((id, index) => id === spec.correctOrderIds[index]),
          status:
            ordered.length === 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        },
      ];
      break;
    }
    case 'FILL_IN_THE_BLANKS': {
      if (spec.kind !== 'FILL_IN_THE_BLANKS') throw new AnswerKindMismatchError();
      draft = spec.blanks.map((blank, ordinal) => {
        const value = answer.blanks[blank.id] ?? '';
        const accepted = blank.acceptedAnswers.map((candidate) => normalized(candidate, options));
        return {
          ordinal,
          itemId: blank.id,
          answer: { kind: answer.kind, blanks: { [blank.id]: value } },
          answerIndex: -1,
          correct: value.trim().length > 0 && accepted.includes(normalized(value, options)),
          status:
            value.trim().length === 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        };
      });
      break;
    }
    case 'POLL': {
      draft = [
        {
          ordinal: 0,
          answer: { kind: answer.kind, optionIndex: answer.optionIndex },
          answerIndex: answer.optionIndex ?? -1,
          correct: false,
          status:
            answer.optionIndex === null ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.POLL,
        },
      ];
      break;
    }
    case 'OPEN': {
      draft = [
        {
          ordinal: 0,
          answer: { kind: answer.kind, text: answer.text },
          answerIndex: -1,
          correct: false,
          status:
            answer.text.trim().length === 0
              ? ActivityResultStatus.UNANSWERED
              : ActivityResultStatus.PENDING,
        },
      ];
      break;
    }
  }

  const points = distributePoints(maxScore, draft.length);
  const items: GradedItem[] = draft.map((item, index) => ({
    ...item,
    pointsPossible: points[index],
    pointsEarned: item.correct ? points[index] : 0,
  }));
  const score = items.reduce((sum, item) => sum + item.pointsEarned, 0);
  const status =
    items.some((item) => item.status === ActivityResultStatus.PENDING)
      ? ActivityResultStatus.PENDING
      : items.some((item) => item.status === ActivityResultStatus.POLL)
        ? ActivityResultStatus.POLL
        : items.every((item) => item.status === ActivityResultStatus.UNANSWERED)
          ? ActivityResultStatus.UNANSWERED
          : ActivityResultStatus.GRADED;

  return {
    score,
    maxScore,
    scorePercent: maxScore > 0 ? Math.round((score / maxScore) * 100) : null,
    status,
    items,
  };
}
