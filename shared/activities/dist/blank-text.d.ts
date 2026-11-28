import type { ActivityConfig } from './answer-formats.js';
type BlankConfig = Extract<ActivityConfig, {
    kind: 'FILL_IN_THE_BLANKS';
}>;
/**
 * Renders the teacher's passage with numbered slots. The numbered slots line up
 * with the blank inputs rendered in order by every learner player, so the same
 * helper can be used by web previews and native players without sharing UI code.
 */
export declare function blankPassage(config: BlankConfig): string;
export {};
