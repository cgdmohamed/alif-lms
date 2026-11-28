import type {
  CrosswordClue,
  CrosswordEntry,
  GridDirection,
  WordSearchTarget,
  WordSearchWord,
} from '@alif/activities';
import { seededRandom, shuffled } from './random';

export interface GridWord {
  id: string;
  word: string;
  clue?: string;
}

const DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu;

/** Grid cells hold one character, so decorations and spaces are dropped up front. */
export function gridLetters(value: string): string[] {
  return Array.from(value.replace(DIACRITICS, '').replace(/\s/gu, ''));
}

const STEPS: Record<GridDirection, [number, number]> = {
  ACROSS: [0, 1],
  DOWN: [1, 0],
  DIAGONAL_DOWN: [1, 1],
  DIAGONAL_UP: [-1, 1],
};

const FILLER_LETTERS = Array.from('أبتثجحخدذرزسشصضطظعغفقكلمنهوي');

const emptyGrid = (size: number): string[][] =>
  Array.from({ length: size }, () => Array.from({ length: size }, () => ''));

function endsInside(size: number, start: { row: number; col: number }, step: [number, number], length: number) {
  const row = start.row + step[0] * (length - 1);
  const col = start.col + step[1] * (length - 1);
  return row >= 0 && row < size && col >= 0 && col < size;
}

function scorePlacement(
  grid: string[][],
  letters: string[],
  start: { row: number; col: number },
  step: [number, number],
): { matches: number; conflicts: number } {
  let matches = 0;
  let conflicts = 0;
  letters.forEach((letter, index) => {
    const current = grid[start.row + step[0] * index][start.col + step[1] * index];
    if (current === letter) matches += 1;
    else if (current) conflicts += 1;
  });
  return { matches, conflicts };
}

function writePlacement(
  grid: string[][],
  letters: string[],
  start: { row: number; col: number },
  step: [number, number],
): void {
  letters.forEach((letter, index) => {
    grid[start.row + step[0] * index][start.col + step[1] * index] = letter;
  });
}

function candidates(grid: string[][], length: number, step: [number, number]) {
  const result: Array<{ row: number; col: number }> = [];
  for (let row = 0; row < grid.length; row += 1) {
    for (let col = 0; col < grid[0].length; col += 1) {
      if (endsInside(grid.length, { row, col }, step, length)) result.push({ row, col });
    }
  }
  return result;
}

/** Crosswords are built from teacher words/clues; positions are never authored by hand. */
export function generateCrossword(words: GridWord[], salt = ''): {
  grid: string[][];
  clues: CrosswordClue[];
  entries: CrosswordEntry[];
} {
  const clean = words
    .map((word) => ({ ...word, letters: gridLetters(word.word) }))
    .filter((word) => word.letters.length > 0)
    .slice(0, 50)
    .sort((left, right) => right.letters.length - left.letters.length);
  if (clean.length === 0) return { grid: emptyGrid(2), clues: [], entries: [] };

  const longest = Math.max(...clean.map((word) => word.letters.length));
  for (let size = Math.max(7, longest + 2); size <= 30; size += 1) {
    const grid = emptyGrid(size);
    const placements: Array<{
      id: string;
      letters: string[];
      start: { row: number; col: number };
      direction: GridDirection;
    }> = [];
    let complete = true;

    for (const word of clean) {
      const options: Array<{
        start: { row: number; col: number };
        direction: GridDirection;
        matches: number;
      }> = [];
      const random = seededRandom(`${salt}:${word.letters.join('')}`);
      if (placements.length === 0) {
        options.push({
          start: {
            row: Math.floor((size - 1) / 2),
            col: Math.max(0, Math.floor((size - word.letters.length) / 2)),
          },
          direction: 'ACROSS',
          matches: 0,
        });
      } else {
        for (const direction of ['ACROSS', 'DOWN'] as GridDirection[]) {
          const step = STEPS[direction];
          for (const start of candidates(grid, word.letters.length, step)) {
            const score = scorePlacement(grid, word.letters, start, step);
            if (score.conflicts === 0) options.push({ start, direction, matches: score.matches });
          }
        }
        const varied = shuffled(options, random);
        options.splice(0, options.length, ...varied.sort((left, right) => right.matches - left.matches));
      }

      const chosen = options.find((option) => option.matches > 0) ?? options[0];
      if (!chosen) {
        complete = false;
        break;
      }
      writePlacement(grid, word.letters, chosen.start, STEPS[chosen.direction]);
      placements.push({ id: word.id, letters: word.letters, start: chosen.start, direction: chosen.direction });
    }

    if (complete) {
      return {
        grid,
        clues: clean.map((word) => ({
          id: word.id,
          clue: word.clue?.trim() ?? '',
          length: word.letters.length,
        })),
        entries: placements.map((placement) => ({
          id: placement.id,
          answer: placement.letters.join(''),
          start: placement.start,
          direction: placement.direction,
        })),
      };
    }
  }
  return { grid: emptyGrid(2), clues: [], entries: [] };
}

/** Word-search placement is automatic; teachers only choose words, size and directions. */
export function generateWordSearch(
  words: GridWord[],
  requestedSize: number,
  directions: GridDirection[],
  salt = '',
): { grid: string[][]; targets: WordSearchTarget[]; words: WordSearchWord[] } {
  const size = Math.max(6, Math.min(30, Math.round(requestedSize) || 12));
  const allowed = directions.length ? directions : (['ACROSS', 'DOWN'] as GridDirection[]);
  const clean = words
    .map((word) => ({ ...word, letters: gridLetters(word.word) }))
    .filter((word) => word.letters.length > 0)
    .slice(0, 50)
    .sort((left, right) => right.letters.length - left.letters.length);
  const seedSource = `${salt}:${clean.map((word) => word.letters.join('')).join('|')}:${size}:${allowed.join(',')}`;

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const random = seededRandom(`${seedSource}:${attempt}`);
    const grid = emptyGrid(size);
    const placed: WordSearchWord[] = [];
    let complete = true;

    for (const word of clean) {
      const options: Array<{
        start: { row: number; col: number };
        direction: GridDirection;
        order: number;
      }> = [];
      for (const direction of allowed) {
        const step = STEPS[direction];
        for (const start of candidates(grid, word.letters.length, step)) {
          if (scorePlacement(grid, word.letters, start, step).conflicts === 0) {
            options.push({ start, direction, order: random() });
          }
        }
      }
      const chosen = shuffled(options, random).sort((left, right) => left.order - right.order)[0];
      if (!chosen) {
        complete = false;
        break;
      }
      writePlacement(grid, word.letters, chosen.start, STEPS[chosen.direction]);
      placed.push({
        id: word.id,
        value: word.letters.join(''),
        start: chosen.start,
        direction: chosen.direction,
      });
    }

    if (complete) {
      const fillRandom = seededRandom(`${seedSource}:fill:${attempt}`);
      for (const row of grid) {
        for (let col = 0; col < row.length; col += 1) {
          if (!row[col]) row[col] = FILLER_LETTERS[Math.floor(fillRandom() * FILLER_LETTERS.length)];
        }
      }
      return {
        grid,
        targets: clean.map((word) => ({ id: word.id, label: word.word.trim() })),
        words: placed,
      };
    }
  }

  const random = seededRandom(`${seedSource}:fallback`);
  const grid = emptyGrid(size);
  for (const row of grid) {
    for (let col = 0; col < row.length; col += 1) {
      row[col] = FILLER_LETTERS[Math.floor(random() * FILLER_LETTERS.length)];
    }
  }
  return { grid, targets: [], words: [] };
}
