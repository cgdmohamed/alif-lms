import {
  ACADEMIC_ARABIC_NORMALIZATION,
  ACTIVITY_KINDS,
  ACTIVITY_SCHEMA_DESCRIPTORS,
  blankPassage,
  emptyAnswer,
  normalizeText,
  STRICT_TEXT_NORMALIZATION,
} from '@alif/activities';
import { describe, expect, it } from 'vitest';

describe('shared activity contracts', () => {
  it('exposes all ten stable activity kinds with matching descriptors', () => {
    expect(ACTIVITY_KINDS).toHaveLength(10);
    expect(Object.keys(ACTIVITY_SCHEMA_DESCRIPTORS)).toEqual(ACTIVITY_KINDS);
    expect(ACTIVITY_SCHEMA_DESCRIPTORS.POLL.hasCorrectAnswer).toBe(false);
  });

  it('creates the correct empty answer shape for every kind', () => {
    expect(emptyAnswer('SINGLE_CHOICE')).toEqual({ kind: 'SINGLE_CHOICE', choiceIndex: null });
    expect(emptyAnswer('POLL')).toEqual({ kind: 'POLL', optionIndex: null });
    expect(emptyAnswer('OPEN')).toEqual({ kind: 'OPEN', text: '' });
    for (const kind of ACTIVITY_KINDS) {
      expect(emptyAnswer(kind).kind).toBe(kind);
    }
  });

  it('normalizes Arabic spelling only when a preset opts in', () => {
    expect(normalizeText('  اَلمدرسة  ', STRICT_TEXT_NORMALIZATION)).toBe('اَلمدرسة');
    expect(normalizeText('إلكتب', ACADEMIC_ARABIC_NORMALIZATION)).toBe('الكتب');
    expect(normalizeText('مَدرَسة', ACADEMIC_ARABIC_NORMALIZATION)).toBe('مدرسه');
    expect(normalizeText('مدرسة', STRICT_TEXT_NORMALIZATION)).toBe('مدرسة');
  });

  it('renders saved blank passages with slots aligned to blank ids', () => {
    const config = {
      kind: 'FILL_IN_THE_BLANKS' as const,
      skillCodes: [],
      participantMode: 'INDIVIDUAL' as const,
      blankIds: ['b1', 'b2'],
      text: 'الطالب {{b1}} في {{b2}} و{{unknown}}',
    };
    expect(blankPassage(config)).toBe('الطالب 〔1〕 في 〔2〕 و');
    expect(blankPassage({ ...config, text: undefined })).toBe('');
  });
});
