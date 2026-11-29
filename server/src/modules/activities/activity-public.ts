import type { Prisma } from '@prisma/client';
import { gridEntry, gridKey } from '@alif/activities';
import { activityAnswerSpecSchema, activityConfigSchema } from './activity.schemas.js';

/** Public puzzle layout can be reconstructed for older definitions without changing stored data. */
export function toPublicActivityConfig(config: Prisma.JsonValue | null, spec: Prisma.JsonValue | null): Prisma.JsonValue {
  if (!config || typeof config !== 'object' || Array.isArray(config) || config.kind !== 'CROSSWORD') return config;

  const parsed = activityConfigSchema.safeParse(config);
  const privateSpec = activityAnswerSpecSchema.safeParse(spec);
  if (!parsed.success || parsed.data.kind !== 'CROSSWORD') return null;

  const entries = privateSpec.success && privateSpec.data.kind === 'CROSSWORD'
    ? privateSpec.data.entries : [];
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const open = new Set(entries.flatMap(entry => gridEntry(entry.start, entry.direction, entry.answer.length).map(gridKey)));
  return {
    ...parsed.data,
    grid: parsed.data.grid.map((row, r) => row.map((cell, c) =>
      (entries.length ? open.has(gridKey({ row: r, col: c })) : Boolean(cell)) ? '□' : '')),
    clues: parsed.data.clues.map(({ id, clue, length }) => {
      const entry = byId.get(id);
      return { id, clue, length, ...(entry ? { start: entry.start, direction: entry.direction } : {}) };
    }),
  } as Prisma.JsonValue;
}
