'use strict';
const test = require('node:test'), a = require('node:assert/strict');
const { parse, evaluate, recheck } = require('../src/life/morning.cjs');
const M = 60000, T = Date.parse('2026-12-24T08:30:00+08:00');
const gates = { enabled: true, sourceHealthy: true, ownPrivate: true, authorized: true, scheduleReady: true,
    paused: false, quiet: false, goodnight: false, focus: false, nap: false, playerProtected: false, conflict: false, alreadyHandled: false,
    totalUsed: 1, dailyUsed: 1, baseAt: T };
const packet = (at = T, eligible = true) => ({ at, eligible });
const raw = (at = T, eligible = true) => Buffer.from(JSON.stringify(packet(at, eligible)));
const skip = r => { a.equal(r.action, 'ignore'); a.equal(r.state, null); };
const go = (now = T, s = packet(now), overrides = {}, state = null) => evaluate(now, s, { ...gates, ...overrides }, state);
test('Android payload, cancellation and invalid documents', () => {
    a.deepEqual(parse(raw()), packet());
    a.deepEqual(parse(raw(T, false)), packet(T, false));
    for (const bad of ['', '{}', 'null', raw() + '\n', raw() + 'x', JSON.stringify({ ...packet(), app: 'extra' }),
        '{"at":' + T + ',"eligible":false,"eligible":true}', JSON.stringify({ at: T, eligible: 1 }), ' '.repeat(66)])
        a.equal(parse(Buffer.from(bad)), null);
});
for (const k of Object.keys(gates)) {
    test('unknown ' + k, () => skip(go(T, packet(), { [k]: undefined })));
    if (typeof gates[k] === 'boolean')
        test('protected ' + k, () => skip(go(T, packet(), { [k]: !gates[k] })));
}
test('day and morning window', () => {
    for (const n of [-1440, -51, -50, -48, 120, 121, 1440])
        skip(go(T + n * M));
    a.equal(go(T - 47 * M).action, 'wait');
    a.equal(go().action, 'evidence');
    skip(go(T, packet(T - 86400000)));
    skip(go(T, null));
    skip(go(T, packet(T, false)));
    skip(go(T, { total_ms: 200000, reminded: true }));
});
test('strict age, future, budgets', () => {
    skip(go(T, packet(T + 1)));
    skip(go(T, packet(T - 150000)));
    a.equal(go(T, packet(T - 149999)).action, 'evidence');
    for (const x of [{ dailyUsed: 4 }, { totalUsed: 7 }, { dailyUsed: -1 }, { totalUsed: 0.5 }, { baseAt: T + 86400000 }])
        skip(go(T, packet(), x));
});
test('continuous early evidence still respects 08:30', () => {
    let r = go(T - 47 * M);
    for (let i = -46; i <= 0; i++) {
        r = go(T + i * M, packet(T + i * M), {}, r.state);
        a.equal(r.action, i < 0 ? 'wait' : 'evidence');
    }
});
test('09:23 first detection, same tick eligible, recheck on renewed sample', () => {
    const now = T + 53 * M;
    const r = go(now, packet(now - 30000));
    a.equal(r.action, 'evidence');
    a.ok(recheck(r, now + 2000, packet(now), gates));
    for (const s of [null, packet(now, false), packet(now + 1), packet(now - 45000)])
        a.equal(recheck(r, now, s, gates), false);
    a.equal(recheck(r, now, packet(now), { ...gates, alreadyHandled: true }), false);
    a.equal(recheck(r, now + 120000, packet(now + 120000), gates), false);
});
test('stale state is discarded and does not delay new valid evidence', () => {
    const now = T + 45 * M;
    const first = go(now);
    const next = go(now + 5 * M, packet(now + 5 * M), {}, first.state);
    a.equal(next.action, 'evidence');
    a.equal(next.state.first, now + 5 * M);
    skip(go(now + M, packet(now - 1), {}, first.state));
    skip(go(now + M, packet(now + M, false), {}, first.state));
    a.equal(go(now + 6 * M).action, 'evidence');
});
test('different scheduled baseline and no crossing 10:30', () => {
    const baseAt = T + 89 * M + 1234;
    const r = go(baseAt, packet(baseAt), { baseAt });
    a.equal(r.action, 'evidence');
    a.equal(r.validUntil, baseAt + 150000);
    const near = T + 120 * M - 1;
    const s = go(near, packet(near), { baseAt: near });
    a.equal(s.validUntil, near + 1);
    a.equal(recheck(s, near + 1, packet(near), { ...gates, baseAt: near }), false);
});
