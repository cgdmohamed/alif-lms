import type { ActivityKind } from './kinds.js';
export type ActivityEditorShape = 'options' | 'trueFalse' | 'crossword' | 'wordSearch' | 'matching' | 'ordering' | 'blanks' | 'poll' | 'open';
/**
 * Data-only descriptors shared by the server validator and both UI builders.
 * Runtime Zod schemas remain server-owned so clients need no new dependency.
 */
export declare const ACTIVITY_SCHEMA_DESCRIPTORS: Record<ActivityKind, {
    editor: ActivityEditorShape;
    hasCorrectAnswer: boolean;
    requiresGrid: boolean;
    requiresOptions: boolean;
    answerKey: string;
}>;
