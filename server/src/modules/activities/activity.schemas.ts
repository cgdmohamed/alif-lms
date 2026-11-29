import {
  ACTIVITY_LIMITS,
  ASSESSMENT_KINDS,
  type ActivityAnswerSpec,
  type ActivityConfig,
} from '@alif/activities';
import { z } from 'zod';

const textNormalizationSchema = z
  .object({
    normalizeWhitespace: z.boolean(),
    stripDiacritics: z.boolean(),
    foldAlef: z.boolean(),
    foldYa: z.boolean(),
    foldTaMarbuta: z.boolean(),
    caseFoldLatin: z.boolean(),
  })
  .strict();

const baseConfig = {
  skillCodes: z
    .array(z.string().trim().min(1).max(ACTIVITY_LIMITS.maxSkillCodeLength))
    .max(50)
    .default([]),
  participantMode: z.enum(['INDIVIDUAL', 'GROUP']),
  normalization: textNormalizationSchema.optional(),
  /** Reporting-only classification; never affects grading. */
  assessmentKind: z.enum(ASSESSMENT_KINDS).optional(),
  /** Countdown shown by player and broadcast canvas. */
  timeLimitSeconds: z.number().int().min(1).max(86_400).optional(),
  /** Frozen at launch; server-enforced for live runs. */
  attemptLimit: z.number().int().min(1).max(100).optional(),
};

const text = z.string().trim().min(1).max(500);
const id = z.string().trim().min(1).max(ACTIVITY_LIMITS.maxBlankIdLength);
const options = z.array(text).min(2).max(ACTIVITY_LIMITS.maxOptions);
const gridSchema = z
  .array(z.array(z.string().max(1)).min(2).max(ACTIVITY_LIMITS.maxGridColumns))
  .min(2)
  .max(ACTIVITY_LIMITS.maxGridRows)
  .refine((grid) => grid.every((row) => row.length === grid[0].length), 'شبكة النشاط غير منتظمة')
  .refine(
    (grid) => grid.flat().length <= ACTIVITY_LIMITS.maxGridCells,
    'شبكة النشاط كبيرة جداً',
  );
const directionSchema = z.enum(['ACROSS', 'DOWN', 'DIAGONAL_DOWN', 'DIAGONAL_UP']);
const positionSchema = z.object({
  row: z.number().int().min(0).max(ACTIVITY_LIMITS.maxGridRows - 1),
  col: z.number().int().min(0).max(ACTIVITY_LIMITS.maxGridColumns - 1),
}).strict();
const clueSchema = z.object({
  id,
  clue: z.string().trim().max(500),
  length: z.number().int().positive().max(ACTIVITY_LIMITS.maxAnswerLength),
  start: positionSchema.optional(),
  direction: directionSchema.optional(),
});
const targetSchema = z.object({ id, label: text });

export const activityConfigSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('SINGLE_CHOICE'), ...baseConfig, options }),
  z.object({ kind: z.literal('MULTIPLE_CHOICE'), ...baseConfig, options }),
  z.object({ kind: z.literal('TRUE_FALSE'), ...baseConfig }),
  z.object({
    kind: z.literal('CROSSWORD'),
    ...baseConfig,
    grid: gridSchema,
    clues: z.array(clueSchema).min(1).max(50),
  }),
  z.object({
    kind: z.literal('WORD_SEARCH'),
    ...baseConfig,
    grid: gridSchema,
    targets: z.array(targetSchema).min(1).max(50),
  }),
  z.object({ kind: z.literal('MATCHING'), ...baseConfig, left: options, right: options }),
  z.object({ kind: z.literal('ORDERING'), ...baseConfig, items: options }),
  z.object({
    kind: z.literal('FILL_IN_THE_BLANKS'),
    ...baseConfig,
    blankIds: z.array(id).min(1).max(ACTIVITY_LIMITS.maxOptions),
    text: z.string().trim().max(5000).optional(),
  }),
  z.object({ kind: z.literal('POLL'), ...baseConfig, options }),
  z.object({ kind: z.literal('OPEN'), ...baseConfig }),
]);

export const activityAnswerSpecSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('SINGLE_CHOICE'),
    options,
    correctIndex: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('MULTIPLE_CHOICE'),
    options,
    correctIndexes: z.array(z.number().int().min(0)).min(1).max(ACTIVITY_LIMITS.maxOptions),
  }),
  z.object({ kind: z.literal('TRUE_FALSE'), correctValue: z.boolean() }),
  z.object({
    kind: z.literal('CROSSWORD'),
    entries: z
      .array(
        z.object({
          id,
          answer: z.string().trim().min(1).max(ACTIVITY_LIMITS.maxAnswerLength),
          clue: z.string().trim().max(500).optional(),
          start: positionSchema,
          direction: directionSchema,
        }),
      )
      .min(1)
      .max(50),
  }),
  z.object({
    kind: z.literal('WORD_SEARCH'),
    words: z
      .array(
        z.object({
          id,
          value: z.string().trim().min(1).max(ACTIVITY_LIMITS.maxAnswerLength),
          start: positionSchema,
          direction: directionSchema,
        }),
      )
      .min(1)
      .max(50),
  }),
  z.object({
    kind: z.literal('MATCHING'),
    correctPairs: z.record(id, id),
  }),
  z.object({
    kind: z.literal('ORDERING'),
    correctOrderIds: z.array(id).min(2).max(ACTIVITY_LIMITS.maxOptions),
  }),
  z.object({
    kind: z.literal('FILL_IN_THE_BLANKS'),
    blanks: z
      .array(
        z.object({
          id,
          acceptedAnswers: z
            .array(z.string().trim().min(1).max(ACTIVITY_LIMITS.maxAnswerLength))
            .min(1)
            .max(20),
          hint: z.string().trim().max(500).optional(),
        }),
      )
      .min(1)
      .max(ACTIVITY_LIMITS.maxOptions),
  }),
  z.object({ kind: z.literal('POLL'), options }),
  z.object({ kind: z.literal('OPEN'), guidance: z.string().trim().max(5000).optional() }),
]);

export const activityAnswerSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('SINGLE_CHOICE'), choiceIndex: z.number().int().nullable() })
    .strict(),
  z
    .object({
      kind: z.literal('MULTIPLE_CHOICE'),
      choiceIndexes: z.array(z.number().int()).max(ACTIVITY_LIMITS.maxOptions),
    })
    .strict(),
  z.object({ kind: z.literal('TRUE_FALSE'), value: z.boolean().nullable() }).strict(),
  z
    .object({
      kind: z.literal('CROSSWORD'),
      entries: z.record(id, z.string().max(ACTIVITY_LIMITS.maxAnswerLength)),
    })
    .strict(),
  z
    .object({
      kind: z.literal('WORD_SEARCH'),
      paths: z.array(z.object({ start: positionSchema, end: positionSchema }).strict()).max(50),
    })
    .strict(),
  z.object({ kind: z.literal('MATCHING'), pairs: z.record(id, id) }).strict(),
  z
    .object({ kind: z.literal('ORDERING'), orderedIds: z.array(id).max(ACTIVITY_LIMITS.maxOptions) })
    .strict(),
  z
    .object({
      kind: z.literal('FILL_IN_THE_BLANKS'),
      blanks: z.record(id, z.string().max(ACTIVITY_LIMITS.maxAnswerLength)),
    })
    .strict(),
  z.object({ kind: z.literal('POLL'), optionIndex: z.number().int().nullable() }).strict(),
  z
    .object({
      kind: z.literal('OPEN'),
      text: z.string().max(ACTIVITY_LIMITS.maxOpenAnswerLength),
    })
    .strict(),
]);

function unique<T>(values: T[]): boolean {
  return new Set(values).size === values.length;
}

function sameSet(left: string[], right: string[]): boolean {
  return left.length === right.length && new Set(left).size === new Set([...left, ...right]).size;
}

function fitsGrid(
  grid: string[][],
  start: { row: number; col: number },
  direction: z.infer<typeof directionSchema>,
  length: number,
): boolean {
  const steps: Record<z.infer<typeof directionSchema>, [number, number]> = {
    ACROSS: [0, 1],
    DOWN: [1, 0],
    DIAGONAL_DOWN: [1, 1],
    DIAGONAL_UP: [-1, 1],
  };
  const [rowStep, colStep] = steps[direction];
  const endRow = start.row + rowStep * (length - 1);
  const endCol = start.col + colStep * (length - 1);
  return (
    start.row >= 0 &&
    start.row < grid.length &&
    start.col >= 0 &&
    start.col < grid[0].length &&
    endRow >= 0 &&
    endRow < grid.length &&
    endCol >= 0 &&
    endCol < grid[0].length
  );
}

/** Runtime pair validation; TypeScript types alone cannot verify cross-references. */
export function assertConfigSpecMatch(config: ActivityConfig, spec: ActivityAnswerSpec): void {
  if (config.kind !== spec.kind) {
    throw new Error('ACTIVITY_KIND_MISMATCH');
  }
  switch (config.kind) {
    case 'SINGLE_CHOICE': {
      if (spec.kind !== 'SINGLE_CHOICE') throw new Error('ACTIVITY_KIND_MISMATCH');
      if (JSON.stringify(config.options) !== JSON.stringify(spec.options) || !unique(config.options)) {
        throw new Error('ACTIVITY_OPTIONS_MISMATCH');
      }
      if (spec.correctIndex >= spec.options.length) {
        throw new Error('ACTIVITY_ANSWER_OUT_OF_RANGE');
      }
      break;
    }
    case 'MULTIPLE_CHOICE': {
      if (spec.kind !== 'MULTIPLE_CHOICE') throw new Error('ACTIVITY_KIND_MISMATCH');
      if (JSON.stringify(config.options) !== JSON.stringify(spec.options) || !unique(config.options)) {
        throw new Error('ACTIVITY_OPTIONS_MISMATCH');
      }
      if (
        !unique(spec.correctIndexes) ||
        spec.correctIndexes.some((index) => index >= spec.options.length)
      ) {
        throw new Error('ACTIVITY_ANSWER_OUT_OF_RANGE');
      }
      break;
    }
    case 'POLL': {
      if (spec.kind !== 'POLL') throw new Error('ACTIVITY_KIND_MISMATCH');
      if (JSON.stringify(config.options) !== JSON.stringify(spec.options) || !unique(config.options)) {
        throw new Error('ACTIVITY_OPTIONS_MISMATCH');
      }
      break;
    }
    case 'TRUE_FALSE':
      break;
    case 'CROSSWORD': {
      if (spec.kind !== 'CROSSWORD') throw new Error('ACTIVITY_KIND_MISMATCH');
      const ids = spec.entries.map((entry) => entry.id);
      if (!unique(ids)) throw new Error('ACTIVITY_DUPLICATE_ID');
      if (
        spec.entries.some(
          (entry) => !fitsGrid(config.grid, entry.start, entry.direction, entry.answer.length),
        )
      ) {
        throw new Error('ACTIVITY_ENTRY_OUTSIDE_GRID');
      }
      if (
        !sameSet(
          config.clues.map((clue) => clue.id),
          ids,
        ) ||
        config.clues.some((clue) => {
          const entry = spec.entries.find((item) => item.id === clue.id);
          return !entry || entry.answer.length !== clue.length;
        })
      ) {
        throw new Error('ACTIVITY_CLUES_MISMATCH');
      }
      break;
    }
    case 'WORD_SEARCH': {
      if (spec.kind !== 'WORD_SEARCH') throw new Error('ACTIVITY_KIND_MISMATCH');
      const ids = spec.words.map((word) => word.id);
      if (!unique(ids)) throw new Error('ACTIVITY_DUPLICATE_ID');
      if (
        spec.words.some(
          (word) => !fitsGrid(config.grid, word.start, word.direction, word.value.length),
        )
      ) {
        throw new Error('ACTIVITY_ENTRY_OUTSIDE_GRID');
      }
      if (
        !sameSet(
          config.targets.map((target) => target.id),
          ids,
        )
      ) {
        throw new Error('ACTIVITY_TARGETS_MISMATCH');
      }
      break;
    }
    case 'MATCHING': {
      if (spec.kind !== 'MATCHING') throw new Error('ACTIVITY_KIND_MISMATCH');
      const keys = Object.keys(spec.correctPairs);
      const values = Object.values(spec.correctPairs);
      if (
        !sameSet(config.left, keys) ||
        !unique(config.right) ||
        values.some((value) => !config.right.includes(value)) ||
        !unique(values)
      ) {
        throw new Error('ACTIVITY_PAIRS_MISMATCH');
      }
      break;
    }
    case 'ORDERING': {
      if (spec.kind !== 'ORDERING') throw new Error('ACTIVITY_KIND_MISMATCH');
      if (!sameSet(config.items, spec.correctOrderIds) || !unique(config.items)) {
        throw new Error('ACTIVITY_ORDER_MISMATCH');
      }
      break;
    }
    case 'FILL_IN_THE_BLANKS': {
      if (spec.kind !== 'FILL_IN_THE_BLANKS') throw new Error('ACTIVITY_KIND_MISMATCH');
      const ids = spec.blanks.map((blank) => blank.id);
      if (!sameSet(config.blankIds, ids) || !unique(config.blankIds)) {
        throw new Error('ACTIVITY_BLANKS_MISMATCH');
      }
      break;
    }
    case 'OPEN':
      break;
  }
}

export const activityDefinitionSchema = z
  .object({ config: activityConfigSchema, answerSpec: activityAnswerSpecSchema })
  .superRefine((value, ctx) => {
    try {
      assertConfigSpecMatch(value.config, value.answerSpec);
    } catch (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: (error as Error).message,
        path: ['answerSpec'],
      });
    }
  });

export type ActivityDefinitionInput = z.infer<typeof activityDefinitionSchema>;

/** Optional client clock; the server never accepts a start in the future. */
export const startedAtSchema = z
  .string()
  .datetime({ offset: true })
  .refine((value) => Date.parse(value) <= Date.now(), 'تاريخ البدء لا يمكن أن يكون في المستقبل');

export const activitySubmitSchema = z
  .object({
    answer: activityAnswerSchema,
    mode: z.enum(['QUIZ', 'PRACTICE', 'LIVE']).default('PRACTICE'),
    liveSessionId: z.string().uuid().optional(),
    launchId: z.string().uuid().optional(),
    startedAt: startedAtSchema.optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/, 'مفتاح محاولة غير صالح')
      .optional(),
    groupKey: z
      .string()
      .trim()
      .min(1)
      .max(ACTIVITY_LIMITS.maxGroupKeyLength)
      .regex(/^[A-Za-z0-9._:-]+$/, 'مجموعة غير صالحة')
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.mode === 'LIVE') {
      if (!value.liveSessionId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'بيانات تنفيذ نشاط البث المباشر غير مكتملة',
          path: ['liveSessionId'],
        });
      }
      if (!value.launchId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'بيانات تنفيذ نشاط البث المباشر غير مكتملة',
          path: ['launchId'],
        });
      }
      return;
    }
    if (value.liveSessionId !== undefined || value.launchId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'معرفات البث المباشر مسموحة لأنشطة البث المباشر فقط',
        path: [value.launchId !== undefined ? 'launchId' : 'liveSessionId'],
      });
    }
  });

export type ActivitySubmitInput = z.infer<typeof activitySubmitSchema>;
