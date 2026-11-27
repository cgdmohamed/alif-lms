/**
 * Answer normalization is deliberately opt-in. Distinct Arabic letters are not
 * treated as equivalent unless an activity explicitly enables a preset.
 */
export interface TextNormalizationOptions {
  normalizeWhitespace: boolean;
  stripDiacritics: boolean;
  foldAlef: boolean;
  foldYa: boolean;
  foldTaMarbuta: boolean;
  caseFoldLatin: boolean;
}

export const STRICT_TEXT_NORMALIZATION: Readonly<TextNormalizationOptions> = Object.freeze({
  normalizeWhitespace: true,
  stripDiacritics: false,
  foldAlef: false,
  foldYa: false,
  foldTaMarbuta: false,
  caseFoldLatin: false,
});

/** Optional preset for activities that explicitly want common Arabic spelling tolerance. */
export const ACADEMIC_ARABIC_NORMALIZATION: Readonly<TextNormalizationOptions> = Object.freeze({
  normalizeWhitespace: true,
  stripDiacritics: true,
  foldAlef: true,
  foldYa: true,
  foldTaMarbuta: true,
  caseFoldLatin: true,
});

export const NORMALIZATION_PRESETS = {
  STRICT: STRICT_TEXT_NORMALIZATION,
  ACADEMIC_ARABIC: ACADEMIC_ARABIC_NORMALIZATION,
} as const;

export type NormalizationPreset = keyof typeof NORMALIZATION_PRESETS;

export function normalizeText(
  input: string,
  options: TextNormalizationOptions = STRICT_TEXT_NORMALIZATION,
): string {
  let value = input;
  if (options.normalizeWhitespace) value = value.replace(/\s+/gu, ' ');
  if (options.stripDiacritics) value = value.replace(/[\u064B-\u0652\u0670\u0640]/gu, '');
  if (options.foldAlef) value = value.replace(/[إآأٱ]/gu, 'ا');
  if (options.foldYa) value = value.replace(/ى/gu, 'ي');
  if (options.foldTaMarbuta) value = value.replace(/ة/gu, 'ه');
  if (options.caseFoldLatin) value = value.toLocaleLowerCase('en');
  return value.trim();
}
