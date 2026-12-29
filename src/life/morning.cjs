'use strict';
// Auxiliary evidence only. The calling scheduler owns all policy, quotas, and sends.
const minute = 60000, ttl = 150000;
const timestamp = t => Number.isSafeInteger(t) && t >= 1600000000000 && t < 4102444800000;
const today = t => Math.floor((t + 480 * minute) / (1440 * minute));
const local = t => Math.floor(t / minute + 480) % 1440;
const windowOpen = t => timestamp(t) && local(t) >= 460 && local(t) < 630;
function parse(bytes) {
    if (!Buffer.isBuffer(bytes) || bytes.length > 64)
        return null;
    const raw = bytes.toString('utf8');
    const m = /^\{"at":([1-9][0-9]{12}),"eligible":(true|false)\}$/.exec(raw);
    if (!m || m[0] !== raw || !timestamp(+m[1]))
        return null;
    return { at: +m[1], eligible: m[2] === 'true' };
}
// prior is ONLY the state returned by the last observation, kept in memory per owner.
function evaluate(now, signal, gates, prior = null) {
    const skip = reason => ({ action: 'ignore', reason, state: null });
    if (!windowOpen(now))
        return skip('window');
    if (!gates || ['enabled', 'sourceHealthy', 'ownPrivate', 'authorized', 'scheduleReady'].some(k => gates[k] !== true) ||
        ['paused', 'quiet', 'goodnight', 'focus', 'nap', 'playerProtected', 'conflict', 'alreadyHandled'].some(k => gates[k] !== false))
        return skip('protected');
    if (!Number.isSafeInteger(gates.totalUsed) || gates.totalUsed < 0 || gates.totalUsed >= 7 ||
        !Number.isSafeInteger(gates.dailyUsed) || gates.dailyUsed < 0 || gates.dailyUsed >= 4)
        return skip('budget');
    const base = gates.baseAt;
    if (!windowOpen(base) || today(base) !== today(now))
        return skip('schedule');
    if (!signal || signal.eligible !== true || !windowOpen(signal.at) || today(signal.at) !== today(now) ||
        local(signal.at) < 463 || signal.at > now || now - signal.at >= ttl)
        return skip('missing_or_expired');
    if (prior && timestamp(prior.at) && today(prior.at) === today(now) && signal.at < prior.at)
        return skip('out_of_order');
    const continuous = prior && prior.base === base && timestamp(prior.at) && windowOpen(prior.first) &&
        today(prior.first) === today(now) && prior.first <= now && prior.at <= prior.checked &&
        signal.at >= prior.at && signal.at - prior.at < ttl && now - prior.checked >= 0 &&
        Number.isSafeInteger(prior.checked) && prior.checked >= prior.first && now - prior.checked < ttl;
    const first = continuous ? prior.first : now;
    const state = { base, first, at: signal.at, checked: now };
    // The phone has already required three continuous unlocked minutes.
    const due = base;
    if (now < due)
        return { action: 'wait', state, due };
    return { action: 'evidence', state, validUntil: Math.min(signal.at + ttl, base + (630 - local(base)) * minute - base % minute) };
}
// Never use a cached candidate on its own. Always return to the host's one morning slot.
function recheck(result, now, signal, gates) {
    if (result?.action !== 'evidence' || !result.state || !(now < result.validUntil))
        return false;
    const check = evaluate(now, signal, gates, result.state);
    return check.action === 'evidence' && check.state.first === result.state.first;
}
module.exports = { parse, evaluate, recheck };
