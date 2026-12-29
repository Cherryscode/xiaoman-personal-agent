// No production reader. This pure validator accepts only a trusted adapter's minimal signal.
const fields = ['v', 'at', 'state', 'since', 'interruptible', 'expires', 'confidence', 'focus', 'broken', 'seq'];
export function valid07(x, now, previous) {
    if (!x || Object.keys(x).length !== fields.length || !fields.every(k => Object.hasOwn(x, k)) || x.v !== 7 ||
        !['idle', 'active', 'work', 'study', 'meeting', 'interview', 'protected', 'entertainment', 'rest', 'unknown'].includes(x.state) ||
        !['interruptible', 'focus', 'broken'].every(k => typeof x[k] === 'boolean') ||
        ![x.since, x.at, x.seq, x.expires, now].every(Number.isSafeInteger) || x.seq < 1 || x.since <= 0 || x.since > x.at || x.at > now ||
        x.expires <= now || x.expires - x.at > 90000 || !Number.isFinite(x.confidence) || x.confidence < 0 || x.confidence > 1 ||
        previous && (x.seq <= previous.seq || x.at <= previous.at || x.since < previous.at && (x.state !== previous.state || x.since !== previous.since || x.at >= previous.expires || x.seq !== previous.seq + 1)))
        return false;
    return true;
}
export function bothIdle(input, now, from) {
    return ['phone', 'pc'].every(k => {
        const x = input?.[k];
        return valid07(x, now) && x.state === 'idle' && x.confidence >= .9 && !x.focus && !x.broken && x.interruptible && x.since <= from && x.at >= from && now - from >= 1800000;
    });
}
