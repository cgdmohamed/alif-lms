/** Event names on the existing /ws hub. Payloads never contain answer specs. */
export const LIVE_ACTIVITY_EVENT = {
    LAUNCHED: 'live:activity:launched',
    CLOSED: 'live:activity:closed',
    SUMMARY: 'live:activity:summary',
};
export function isLiveActivityEventType(type) {
    return Object.values(LIVE_ACTIVITY_EVENT).includes(type);
}
//# sourceMappingURL=live.js.map