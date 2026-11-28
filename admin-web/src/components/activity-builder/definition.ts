import {
  emptyActivityDefinition,
  type ActivityAnswerSpec,
  type ActivityConfig,
  type ActivityKind,
} from '@alif/activities';

export type ActivityDefinition = { config: ActivityConfig; answerSpec: ActivityAnswerSpec };

export function makeDefinition(kind: ActivityKind): ActivityDefinition {
  const definition = emptyActivityDefinition(kind);
  switch (kind) {
    case 'CROSSWORD': {
      const config = definition.config as Extract<ActivityConfig, { kind: 'CROSSWORD' }>;
      return {
        config: { ...config, grid: [['', ''], ['', '']], clues: [] },
        answerSpec: { kind, entries: [] },
      };
    }
    case 'WORD_SEARCH': {
      const config = definition.config as Extract<ActivityConfig, { kind: 'WORD_SEARCH' }>;
      return {
        config: {
          ...config,
          grid: Array.from({ length: 12 }, () => Array.from({ length: 12 }, () => '')),
          targets: [],
        },
        answerSpec: { kind, words: [] },
      };
    }
    case 'ORDERING': {
      const config = definition.config as Extract<ActivityConfig, { kind: 'ORDERING' }>;
      // The visible order is the correct order; the shared default deliberately reverses it.
      return { config, answerSpec: { kind, correctOrderIds: [...config.items] } };
    }
    case 'FILL_IN_THE_BLANKS': {
      const config = definition.config as Extract<ActivityConfig, { kind: 'FILL_IN_THE_BLANKS' }>;
      // Blanks are created from the teacher's text selection, never pre-seeded.
      return { config: { ...config, blankIds: [], text: '' }, answerSpec: { kind, blanks: [] } };
    }
    default:
      return definition;
  }
}

const filled = (values: string[]): boolean => values.every((value) => value.trim().length > 0);
const unique = (values: string[]): boolean => new Set(values).size === values.length;

/** Keeps the private answer key aligned when public options/items are edited. */
export function withConfig(definition: ActivityDefinition, config: ActivityConfig): ActivityDefinition {
  const spec = definition.answerSpec;
  if (config.kind === 'SINGLE_CHOICE' && spec.kind === 'SINGLE_CHOICE') {
    return {
      config,
      answerSpec: {
        ...spec,
        options: config.options,
        correctIndex: Math.min(spec.correctIndex, Math.max(0, config.options.length - 1)),
      },
    };
  }
  if (config.kind === 'MULTIPLE_CHOICE' && spec.kind === 'MULTIPLE_CHOICE') {
    return {
      config,
      answerSpec: {
        ...spec,
        options: config.options,
        correctIndexes: spec.correctIndexes.filter((index) => index < config.options.length),
      },
    };
  }
  if (config.kind === 'POLL') {
    return { config, answerSpec: { kind: 'POLL', options: config.options } };
  }
  if (config.kind === 'ORDERING') {
    return { config, answerSpec: { kind: 'ORDERING', correctOrderIds: [...config.items] } };
  }
  if (config.kind === 'FILL_IN_THE_BLANKS' && spec.kind === 'FILL_IN_THE_BLANKS') {
    return {
      config,
      answerSpec: {
        kind: 'FILL_IN_THE_BLANKS',
        blanks: config.blankIds.map((id) => ({
          id,
          acceptedAnswers:
            spec.blanks.find((blank) => blank.id === id)?.acceptedAnswers ?? ['إجابة'],
        })),
      },
    };
  }
  if (config.kind === 'MATCHING' && spec.kind === 'MATCHING') {
    const pairs: Record<string, string> = {};
    for (const left of config.left) pairs[left] = spec.correctPairs[left] ?? config.right[0] ?? '';
    return { config, answerSpec: { kind: 'MATCHING', correctPairs: pairs } };
  }
  return { config, answerSpec: spec };
}

/** Client-side mirror of the server's definition checks, shown before saving. */
export function validateDefinition(definition: ActivityDefinition): string[] {
  const { config, answerSpec } = definition;
  const errors: string[] = [];
  if (config.kind !== answerSpec.kind) return ['نوع النشاط وإعدادات الإجابة غير متطابقين'];

  switch (config.kind) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_CHOICE':
    case 'POLL': {
      if (config.options.length < 2 || !filled(config.options) || !unique(config.options)) {
        errors.push('أدخل خيارين على الأقل، واجعل كل خيار فريداً وغير فارغ');
      }
      if (answerSpec.kind === 'SINGLE_CHOICE' && config.options.length > 0 && answerSpec.correctIndex >= config.options.length) {
        errors.push('اختر الإجابة الصحيحة');
      }
      if (answerSpec.kind === 'MULTIPLE_CHOICE' && answerSpec.correctIndexes.length === 0) {
        errors.push('اختر إجابة صحيحة واحدة على الأقل');
      }
      break;
    }
    case 'TRUE_FALSE':
      break;
    case 'CROSSWORD': {
      if (answerSpec.kind !== 'CROSSWORD') break;
      if (answerSpec.entries.length === 0) errors.push('أدخل كلمة واحدة على الأقل');
      if (answerSpec.entries.some((entry) => !entry.answer.trim())) {
        errors.push('أكمل الكلمات قبل حفظ الشبكة');
      }
      if (config.grid.length < 2 || config.grid[0].length < 2) errors.push('لم يتم توليد الشبكة بعد');
      break;
    }
    case 'WORD_SEARCH': {
      if (answerSpec.kind !== 'WORD_SEARCH') break;
      if (answerSpec.words.length === 0) errors.push('أدخل كلمة واحدة على الأقل');
      if (config.grid.length < 2 || config.grid[0].length < 2) errors.push('لم يتم توليد الشبكة بعد');
      break;
    }
    case 'MATCHING': {
      if (answerSpec.kind !== 'MATCHING') break;
      const pairs = Object.entries(answerSpec.correctPairs);
      if (pairs.length < 2 || !filled(config.left) || !filled(config.right) || !unique(config.left) || !unique(config.right)) {
        errors.push('أدخل زوجين على الأقل، واجعل كل عنصر فريداً وغير فارغ');
      }
      if (pairs.some(([, right]) => !right.trim())) errors.push('أكمل أطراف الأزواج');
      break;
    }
    case 'ORDERING': {
      if (config.items.length < 2 || !filled(config.items) || !unique(config.items)) {
        errors.push('أدخل عنصرين على الأقل بترتيبهم الصحيح');
      }
      break;
    }
    case 'FILL_IN_THE_BLANKS': {
      if (answerSpec.kind !== 'FILL_IN_THE_BLANKS') break;
      if (answerSpec.blanks.length === 0) errors.push('حوّل كلمة واحدة على الأقل إلى فراغ');
      if (answerSpec.blanks.some((blank) => blank.acceptedAnswers.length === 0 || !filled(blank.acceptedAnswers))) {
        errors.push('اكتب إجابة مقبولة لكل فراغ');
      }
      break;
    }
    case 'OPEN':
      break;
  }
  return errors;
}
