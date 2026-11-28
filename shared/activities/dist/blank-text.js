/**
 * Renders the teacher's passage with numbered slots. The numbered slots line up
 * with the blank inputs rendered in order by every learner player, so the same
 * helper can be used by web previews and native players without sharing UI code.
 */
export function blankPassage(config) {
    const text = config.text?.trim();
    if (!text)
        return '';
    let slot = 0;
    return text.replace(/\{\{([^{}]+)\}\}/g, (_marker, id) => {
        if (!config.blankIds.includes(id))
            return '';
        slot += 1;
        return `〔${slot}〕`;
    });
}
//# sourceMappingURL=blank-text.js.map