import type { ActivityAnswer, ActivityConfig } from '@alif/activities';

/** Completeness, not correctness; never consults the private answer spec. */
export function isCompleteAnswer(answer: number | ActivityAnswer | undefined, config?: ActivityConfig | null, optionCount = 0): boolean {
  if (typeof answer === 'number') return !config && Number.isInteger(answer) && answer >= 0 && answer < optionCount;
  if (!answer || !config || answer.kind !== config.kind) return false;
  const text = (value: string | undefined) => Boolean(value?.trim());
  const index = (value: number | null, length: number) => value !== null && Number.isInteger(value) && value >= 0 && value < length;
  switch (config.kind) {
    case 'SINGLE_CHOICE': return answer.kind === 'SINGLE_CHOICE' && index(answer.choiceIndex, config.options.length);
    case 'MULTIPLE_CHOICE': return answer.kind === 'MULTIPLE_CHOICE' && answer.choiceIndexes.length > 0 && answer.choiceIndexes.every(i => index(i, config.options.length));
    case 'TRUE_FALSE': return answer.kind === 'TRUE_FALSE' && answer.value !== null;
    case 'CROSSWORD': return answer.kind === 'CROSSWORD' && config.clues.every(c => Array.from(answer.entries[c.id]?.trim() ?? '').filter(letter => letter.trim()).length === c.length);
    case 'WORD_SEARCH': return answer.kind === 'WORD_SEARCH' && answer.paths.length === config.targets.length;
    case 'MATCHING': return answer.kind === 'MATCHING' && config.left.every(item => config.right.includes(answer.pairs[item] ?? ''));
    case 'ORDERING': return answer.kind === 'ORDERING' && answer.orderedIds.length === config.items.length && new Set(answer.orderedIds).size === config.items.length && answer.orderedIds.every(item => config.items.includes(item));
    case 'FILL_IN_THE_BLANKS': return answer.kind === 'FILL_IN_THE_BLANKS' && config.blankIds.every(id => text(answer.blanks[id]));
    case 'POLL': return answer.kind === 'POLL' && index(answer.optionIndex, config.options.length);
    case 'OPEN': return answer.kind === 'OPEN' && text(answer.text);
  }
}
