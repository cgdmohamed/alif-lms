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
export declare const STRICT_TEXT_NORMALIZATION: Readonly<TextNormalizationOptions>;
/** Optional preset for activities that explicitly want common Arabic spelling tolerance. */
export declare const ACADEMIC_ARABIC_NORMALIZATION: Readonly<TextNormalizationOptions>;
export declare const NORMALIZATION_PRESETS: {
    readonly STRICT: Readonly<TextNormalizationOptions>;
    readonly ACADEMIC_ARABIC: Readonly<TextNormalizationOptions>;
};
export type NormalizationPreset = keyof typeof NORMALIZATION_PRESETS;
export declare function normalizeText(input: string, options?: TextNormalizationOptions): string;
