import test from 'node:test';
import assert from 'node:assert/strict';
import { receiver07 } from '../src/life/receiver07.js';
const from = 2000000000000, step = 30000;
const row = i => ({ v: 7, seq: i + 1, state: 'idle', at: from + i * step, since: from - 1800000, expires: from + i * step + 90000, interruptible: true, broken: false, confidence: .98, focus: false });
for (const issue of ['normal', 'unpaired', 'gap', 'reset', 'focus', 'expired', 'unknown', 'replay', 'low', 'blocked', 'extra', 'day_only'])
    test(issue, () => {
        const r = receiver07();
        for (let i = 0; i <= 60; i++) {
            const a = row(i);
            assert.ok(r.accept('pc', a, true, a.at));
            if (i === 30) {
                if (issue === 'gap')
                    continue;
                if (issue === 'reset')
                    a.broken = true;
                if (issue === 'focus')
                    a.focus = true;
                if (issue === 'unknown')
                    a.state = 'unknown';
                if (issue === 'replay')
                    a.seq--;
                if (issue === 'low')
                    a.confidence = .4;
                if (issue === 'blocked')
                    a.interruptible = false;
                if (issue === 'extra')
                    a.url = 'invalid';
            }
            r.accept('phone', issue === 'day_only' ? { total_ms: 1800000 } : a, issue !== 'unpaired', a.at);
            if (i < 60)
                assert.equal(r.continuous(a.at, from), false);
        }
        assert.equal(r.continuous(from + 60 * step + (issue === 'expired' ? 90000 : 0), from), issue === 'normal');
    });
