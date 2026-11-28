/**
 * Minimal valid definition for each kind. Both apps start from these values so
 * authoring forms stay generic and never invent incompatible config/spec pairs.
 */
export function emptyActivityDefinition(kind) {
    const base = { skillCodes: [], participantMode: 'INDIVIDUAL' };
    const grid = [
        ['a', 'b'],
        ['', ''],
    ];
    const options = ['الخيار ١', 'الخيار ٢'];
    switch (kind) {
        case 'SINGLE_CHOICE':
            return {
                config: { kind, ...base, options },
                answerSpec: { kind, options, correctIndex: 0 },
            };
        case 'MULTIPLE_CHOICE':
            return {
                config: { kind, ...base, options },
                answerSpec: { kind, options, correctIndexes: [0] },
            };
        case 'TRUE_FALSE':
            return {
                config: { kind, ...base },
                answerSpec: { kind, correctValue: true },
            };
        case 'CROSSWORD':
            return {
                config: { kind, ...base, grid, clues: [{ id: 'e1', clue: '', length: 2 }] },
                answerSpec: {
                    kind,
                    entries: [{ id: 'e1', answer: 'ab', start: { row: 0, col: 0 }, direction: 'ACROSS' }],
                },
            };
        case 'WORD_SEARCH':
            return {
                config: { kind, ...base, grid, targets: [{ id: 'w1', label: 'ab' }] },
                answerSpec: {
                    kind,
                    words: [{ id: 'w1', value: 'ab', start: { row: 0, col: 0 }, direction: 'ACROSS' }],
                },
            };
        case 'MATCHING': {
            const left = ['أ', 'ب'];
            const right = ['١', '٢'];
            return {
                config: { kind, ...base, left, right },
                answerSpec: { kind, correctPairs: { أ: right[0], ب: right[1] } },
            };
        }
        case 'ORDERING': {
            const items = ['الأول', 'الثاني'];
            return {
                config: { kind, ...base, items },
                // The public list is the display order, never the answer key.
                answerSpec: { kind, correctOrderIds: [...items].reverse() },
            };
        }
        case 'FILL_IN_THE_BLANKS':
            return {
                config: { kind, ...base, blankIds: ['b1'] },
                answerSpec: { kind, blanks: [{ id: 'b1', acceptedAnswers: ['إجابة'] }] },
            };
        case 'POLL':
            return {
                config: { kind, ...base, options },
                answerSpec: { kind, options },
            };
        case 'OPEN':
            return {
                config: { kind, ...base },
                answerSpec: { kind, guidance: '' },
            };
    }
}
//# sourceMappingURL=defaults.js.map