import {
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

function sameSet(left: string[], right: string[]): boolean {
  return left.length === right.length && new Set(left).size === new Set([...left, ...right]).size;
}

function normalized(value: string, options?: TextNormalizationOptions): string {
  return normalizeText(value, options ?? STRICT_TEXT_NORMALIZATION);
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
  if (answer.kind !== config.kind || answer.kind !== spec.kind) {
    throw new AnswerKindMismatchError();
  }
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
          correct:
            choices.length > 0 &&
            choices.length === spec.correctIndexes.length &&
            choices.every((choice) => spec.correctIndexes.includes(choice)),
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
      if (spec.kind !== 'WORD_SEARCH') throw new AnswerKindMismatchError();
      const selected = answer.selectedWordIds;
      const expected = spec.words.map((word) => word.id);
      draft = [
        {
          ordinal: 0,
          answer: { kind: answer.kind, selectedWordIds: selected },
          answerIndex: -1,
          correct: sameSet(selected, expected),
          status:
            selected.length === 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        },
      ];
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
