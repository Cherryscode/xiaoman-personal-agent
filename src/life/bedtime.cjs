'use strict';
// Pure decision on validated packets. No IM, scheduler, database or network access here.
const minute = 60000, ttl = 90000;
const valid = x => Number.isSafeInteger(x) && x >= 0;
const local = t => new Date(t + 480 * minute).toISOString();
const day = t => local(t).slice(0, 10);
const clock = t => local(t).slice(11, 16);
const stamp = t => valid(t) && t >= 1600000000000 && t < 4102444800000;
// Accept only the exact, tiny Android packet. Duplicate keys and partial writes fail closed.
function parse(raw) {
    if (!Buffer.isBuffer(raw) || raw.length > 80)
        return null;
    const s = raw.toString('utf8');
    const m = /^\{"at":([1-9][0-9]{12}),"eligible":(true|false)\}$/.exec(s);
    if (!m || m[0] !== s || !stamp(+m[1]))
        return null;
    return { at: +m[1], eligible: m[2] === 'true' };
}
function decide(now, signal, g) {
    const skip = reason => ({ action: 'skip', reason });
    if (!stamp(now) || clock(now) >= '06:00')
        return skip('window');
    if (signal?.eligible !== true || !stamp(signal.at) || signal.at > now ||
        now - signal.at >= ttl || day(signal.at) !== day(now))
        return skip('evidence');
    if (!g || ['enabled', 'ownPrivate', 'authorized', 'sourceHealthy', 'schedulerReady'].some(k => g[k] !== true) ||
        ['paused', 'quiet', 'goodnight', 'nap', 'focus', 'playerProtected', 'conflict', 'alreadyTried'].some(k => g[k] !== false))
        return skip('gates');
    if (!valid(g.totalUsed) || g.totalUsed >= 7 || !valid(g.careUsed) || g.careUsed >= 1)
        return skip('budget');
    if (g.lastPushAt !== null && (!stamp(g.lastPushAt) || now - g.lastPushAt < 30 * minute))
        return skip('cooldown');
    return { action: 'candidate', key: 'pocket-night-' + day(now), category: 'care',
        observedAt: signal.at, expiresAt: signal.at + ttl,
        text: clock(now) < '01:00' ? '欸，还在看吗？把最后一个视频留给明天，今晚先休息吧。🌙' :
            '都这么晚啦，眼睛也该下班了。要不要现在锁屏，把手机放远一点？🌙' };
}
// Refresh evidence and all production guards just before reserving the durable IM send.
function recheck(candidate, now, signal, gates) {
    const fresh = decide(now, signal, gates);
    return candidate?.action === 'candidate' && fresh.action === 'candidate' &&
        candidate.key === fresh.key && candidate.observedAt === fresh.observedAt &&
        now < candidate.expiresAt ? fresh : { action: 'skip', reason: 'changed' };
}
// Only use verified counts and coverage metadata, never raw activity or titles.
function recap({ now, confirmed, coverage, coveredUntil } = {}) {
    if (!stamp(now))
        return null;
    const result = !valid(confirmed) ? '今天的成果记录暂时没读到。' :
        confirmed === 0 ? '今天还没记下你完成的事。' : '今天已经记下 ' + confirmed + ' 项成果啦。';
    let devices = '';
    if (coverage !== 'complete') {
        devices = coverage === 'partial' && stamp(coveredUntil) && day(coveredUntil) === day(now) && coveredUntil <= now
            ? '活动记录只更新到 ' + clock(coveredUntil) + '，后面的时间还没算进去。'
            : '今天的设备记录还没核对全，暂时算不出完整时长。';
    }
    return '🌙 ' + result + devices + (confirmed === 0 ? '要不要告诉我一件今天做完的小事？' : '今天最想记住哪件事呀？');
}
module.exports = { parse, decide, recheck, recap };
