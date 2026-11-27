import type { ActivityKind } from './kinds.js';
import type { ActivityAnswerSpec, ActivityConfig } from './answer-formats.js';
/**
 * Minimal valid definition for each kind. Both apps start from these values so
 * authoring forms stay generic and never invent incompatible config/spec pairs.
 */
export declare function emptyActivityDefinition(kind: ActivityKind): {
    config: ActivityConfig;
    answerSpec: ActivityAnswerSpec;
};
