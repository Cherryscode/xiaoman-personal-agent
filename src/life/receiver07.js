// Isolated simulator only. No filesystem, clocks, sockets or transport credentials.
import { valid07, bothIdle } from './device07.js';
export function receiver07() {
    const latest = new Map();
    return {
        accept(device, data, verified, now) {
            if (verified !== true || !['phone', 'pc'].includes(device))
                return false;
            const prev = latest.get(device);
            if (!valid07(data, now) || prev && (prev.seq >= data.seq || prev.at >= data.at))
                return false;
            const same = prev && valid07(data, now, prev) && prev.expires > data.at && prev.seq + 1 === data.seq && data.since === prev.since && data.state === prev.state && prev.usable;
            const usable = data.state === 'idle' && data.confidence >= .9 && data.interruptible && !data.focus && !data.broken;
            latest.set(device, { ...data, usable, observedSince: usable && same ? prev.observedSince : data.at });
            return true;
        },
        continuous(now, from) {
            const pair = {};
            for (const key of ['pc', 'phone']) {
                const v = latest.get(key);
                if (!v || !v.usable || v.observedSince > from)
                    return false;
                const { observedSince, usable, ...raw } = v;
                pair[key] = raw;
            }
            return bothIdle(pair, now, from);
        }
    };
}
