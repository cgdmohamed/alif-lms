export function emptyAnswer(kind) {
    switch (kind) {
        case 'SINGLE_CHOICE':
            return { kind, choiceIndex: null };
        case 'POLL':
            return { kind, optionIndex: null };
        case 'MULTIPLE_CHOICE':
            return { kind, choiceIndexes: [] };
        case 'TRUE_FALSE':
            return { kind, value: null };
        case 'CROSSWORD':
            return { kind, entries: {} };
        case 'WORD_SEARCH':
            return { kind, selectedWordIds: [] };
        case 'MATCHING':
            return { kind, pairs: {} };
        case 'ORDERING':
            return { kind, orderedIds: [] };
        case 'FILL_IN_THE_BLANKS':
            return { kind, blanks: {} };
        case 'OPEN':
            return { kind, text: '' };
    }
}
//# sourceMappingURL=answer-formats.js.map