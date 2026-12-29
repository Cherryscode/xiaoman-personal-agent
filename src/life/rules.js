import { day, minute, start, shift, group, groups, jobs, labels, times, clock, units } from './time.js';
import { recap } from './bedtime.cjs';
import { weekly } from './week.js';
export function totals(rows, d) {
    const a = rows.filter(r => r.d === d), values = {}, targets = {};
    for (const e of a)
        if (e.kind === 'goal')
            targets[e.key] = e.n;
    for (const e of a.filter(r => r.kind === 'fact').sort((x, y) => x.occurred - y.occurred || x.order - y.order))
        values[e.key] = (e.mode === 'set' ? 0 : (values[e.key] ?? 0)) + e.n;
    return { values, targets };
}
export function summary(rows, d) {
    const { values: v, targets: t } = totals(rows, d);
    return [...new Set([...Object.keys(v), ...Object.keys(t)])].map(k => {
        const amount = v[k] ?? '未报';
        return k + ' ' + amount + (t[k] ? '/' + t[k] : '') + units[k] + (t[k] && v[k] != null ? ' (' + Math.round(100 * v[k] / t[k]) + '%)' : '');
    }).join(' · ') || '还没有确认的成果';
}
const median = a => { a.sort((x, y) => x - y); return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2; };
const limit = (x, a, b) => Math.min(b, Math.max(a, x));
const applies = (scope, g) => scope === g || scope === '每天' || scope === '周末' && g !== '工作日';
const monday = d => shift(d, -((new Date(start(d) + 28800000).getUTCDay() + 6) % 7));
const last = (a, keys) => a.findLast(r => keys.includes(r.key));
const nearest = t => jobs.reduce((a, b) => Math.abs(a - t) <= Math.abs(b - t) ? a : b);
export function habits(rows, now) {
    const known = rows.filter(r => r.available <= now);
    const controls = known.filter(r => r.kind === 'control');
    const cutoff = last(controls, ['reset', 'defaults'])?.version ?? 0;
    const factory = last(controls, ['defaults'])?.version ?? 0;
    const pause = last(controls, ['pause', 'resume']);
    const paused = pause?.key === 'pause';
    const pausedAt = t => last(controls.filter(c => c.available <= t), ['pause', 'resume'])?.key === 'pause';
    const end = monday(day(paused ? pause.available : now));
    const samples = known.filter(e => e.version > cutoff && !pausedAt(e.available) &&
        (e.kind === 'feedback' || (e.kind === 'fact' && e.key === '投递' && e.actualAt != null && e.n > 0)) && e.d < end);
    const prefs = known.filter(e => e.kind === 'fixed' && e.version > factory);
    const out = { paused, end };
    for (const g of groups) {
        const list = samples.filter(e => group(e.d) === g);
        let morning = times[g], job = 870, review = 1350, bed = 1425, suggest = null, wakes = [], votes = 0, why = '初始作息', evidence = [];
        // Rebuild only weeks affected by a sample. A delayed observation never changes an earlier weekly decision.
        const weeks = new Set([end]);
        for (const r of list)
            for (let i = 1; i <= 6; i++) {
                const w = shift(monday(r.d), i * 7);
                if (w <= end && r.available < start(w))
                    weeks.add(w);
            }
        for (const w of [...weeks].sort()) {
            if (pausedAt(start(w) - 1))
                continue;
            const recent = list.filter(e => e.d >= shift(w, -42) && e.d < w && e.available < start(w));
            const days = arr => [...new Map(arr.map(e => [e.d, e])).values()];
            const fits = s => days(recent.filter(e => e.slot === s && e.key === 'rating' && e.at != null));
            const wake = days(recent.filter(e => e.key === 'wake'));
            wakes = wake.map(e => e.d);
            const wakeup = fits('morning');
            const src = wakeup.length >= 3 ? wakeup : wake;
            // A direction-only correction uses three new days in the just-ended week, only once per sample.
            const directions = s => {
                const f = days(recent.filter(e => e.d >= shift(w, -7) && e.slot === s && e.key === 'rating'));
                const early = f.filter(e => e.rating.startsWith('太早'));
                const late = f.filter(e => e.rating.startsWith('太晚'));
                return early.length >= 3 && late.length === 0 ? { delta: 10, days: early } : late.length >= 3 && early.length === 0 ? { delta: -10, days: late } : null;
            };
            const delta = directions('morning');
            if (delta) {
                morning = limit(morning + delta.delta, 360, 675);
                why = '明确早晚反馈';
                evidence = delta.days.map(e => e.d);
            }
            else if (src.length >= 3) {
                const target = 5 * Math.round((median(src.map(e => e.at)) + (src === wake ? 20 : 0)) / 5);
                morning = limit(target, Math.max(360, morning - 15), Math.min(675, morning + 15));
                why = src === wake ? '起床中位数加20分钟' : '明确合适时间中位数';
                evidence = src.map(e => e.d);
            }
            for (const s of ['review', 'bed']) {
                const f = fits(s);
                const change = directions(s);
                if (change) {
                    if (s === 'review')
                        review = limit(review + change.delta, 1320, 1380);
                    else
                        bed = limit(bed + Math.min(change.delta, 0), 1320, 1425);
                }
                else if (f.length >= 3) {
                    const t = Math.round(median(f.map(e => e.at)) / 5) * 5;
                    if (s === 'review')
                        review = limit(t, review - 15, review + 15);
                    else
                        bed = limit(t, Math.max(bed - 15, 1320), bed);
                }
            }
            const applied = recent.filter(e => e.key === 'applied' || e.kind === 'fact');
            const byDay = days([...applied, ...fits('job')]);
            const counts = jobs.map(at => ({ at, n: byDay.filter(e => nearest(e.actualAt ?? e.at) === at).length })).sort((a, b) => b.n - a.n);
            votes = counts[0].n;
            suggest = votes >= 3 && votes > counts[1].n && counts[0].at !== 870 ? counts[0].at : null;
        }
        const fixed = {};
        for (const e of prefs)
            if (applies(e.scope, g))
                fixed[e.slot] = e.at;
        if (fixed.job != null)
            suggest = null;
        out[g] = { morning, job, review, bed, ...fixed, fixed, why, wakes, evidence, votes, suggest };
    }
    return out;
}
export function explain(h) {
    return ['🌱 习惯学习' + (h.paused ? '已暂停' : '开启') + ' · 周一 ' + h.end + ' 更新口径',
        ...groups.map(g => {
            const v = h[g];
            return g + ' ' + Object.keys(labels).map(k => clock(v[k]) + (v.fixed[k] != null ? '定' : '')).join(' / ') +
                '\n早报依据 ' + (v.fixed.morning != null ? '本人固定' : v.why) + '，近六周起床 ' + v.wakes.length + ' 天' +
                (v.evidence.length ? '，上次依据 ' + v.evidence.length + ' 天，最近 ' + v.evidence.sort().at(-1) : '') +
                (v.suggest != null ? '\n求职 ' + v.votes + ' 天支持 ' + clock(v.suggest) + '，可发“接受' + g + '求职建议”' : '');
        }), '顺序为早安、求职、复盘、睡前。定代表手动固定。重置个人习惯可恢复默认。'].join('\n');
}
export function breaks(rows, d) {
    const list = [];
    for (const r of rows.filter(e => e.kind === 'temp' && e.d === d)) {
        if (['break', 'nap'].includes(r.key))
            list.push({ from: r.from ?? minute(r.occurred), end: r.at });
        if (r.key === 'awake')
            for (const b of list)
                if (b.from <= r.at && r.at < b.end)
                    b.end = r.at;
    }
    return list;
}
export function muted(rows, now) {
    const d = day(now), ctrl = last(rows.filter(r => r.kind === 'control'), ['mute', 'unmute']);
    return ctrl?.key === 'mute' || rows.some(e => e.kind === 'temp' && e.d === d &&
        (e.key === 'night' || e.key === 'rest' || (e.version > (ctrl?.version ?? 0) && (e.key === 'quiet' || e.key === 'quietNight' && minute(now) >= 1080)))) ||
        breaks(rows, d).some(b => b.from <= minute(now) && minute(now) < b.end);
}
export function agenda(rows, now, { d = day(now), coverage = null } = {}) {
    rows = rows.filter(e => e.available <= now);
    const h = habits(rows, now), g = group(d), p = h[g];
    const today = rows.filter(r => r.d === d);
    const tmp = today.filter(e => e.kind === 'temp');
    const get = k => tmp.findLast(e => e.key === k);
    const on = last(rows.filter(r => r.kind === 'control'), ['mute', 'unmute']);
    const c = on?.key === 'unmute' ? on.version : 0;
    const rest = get('rest'), noStudy = last(tmp, ['noStudy', 'studyOn'])?.key === 'noStudy';
    const { values: v, targets: t } = totals(rows, d);
    const setGoals = ['投递', '初聊'].filter(k => t[k] != null);
    const goal = setGoals.length > 0 && setGoals.every(k => v[k] >= t[k]);
    const complete = coverage?.valid === true && coverage.complete === true && coverage.offline === false && coverage.checked <= now && now - coverage.checked <= 1800000;
    const confirmed = today.filter(e => e.kind === 'fact').length;
    const review = recap({ now, confirmed, coverage: complete ? 'complete' : 'partial', coveredUntil: coverage?.valid === true ? coverage.coveredUntil : undefined })
        .replace('今天的设备记录还没核对全，暂时算不出完整时长。', coverage?.offline ? '手机最近离线，今天的使用时长还待确认。' : '今天的设备记录还待确认，暂时算不出完整时长。');
    const question = review.match(/(?:今天最想记住哪件事呀|要不要告诉我一件今天做完的小事)？$/u)?.[0] || '';
    const detail = confirmed ? summary(rows, d) + '。' : '';
    const call = last(tmp, ['call', 'sleep']);
    const next = rows.find(e => e.kind === 'plan' && e.d === shift(d, 1) && e.state === '待办');
    const focus = rows.find(e => e.kind === 'plan' && e.d === d && e.state === '待办');
    const plan = [];
    for (const slot of Object.keys(labels)) {
        let at = p[slot], reason = p.fixed[slot] != null ? '本人固定' : slot === 'morning' ? p.why : '初始时段';
        let skip = '';
        if (slot === 'morning' && call) {
            at = call.key === 'sleep' ? Math.max(at, call.at + 15) : call.at;
            reason = '临时起床安排';
        }
        const delay = tmp.findLast(e => e.key === 'delay' && e.slot === slot);
        if (delay) {
            at = Math.max(at, delay.d === day(delay.received) ? minute(delay.received) : 0) + delay.n;
            reason = '本人要求稍后';
        }
        const blocks = tmp.filter(e => e.key === 'busy').map(e => [e.from, e.at]);
        // Explicit appointments are never moved. Only the life slot yields to them.
        for (const r of today)
            if (r.kind === 'plan' && r.state === '待办' && r.at != null)
                blocks.push([r.at - 15, r.at + 30]);
        for (const [a, b] of blocks.sort((x, y) => x[0] - y[0]))
            if (a <= at && at < b) {
                at = slot === 'job' ? (jobs.find(t => t >= b + 15) ?? b + 15) : b + 15;
                reason = '避开临时安排';
            }
        const originalAt = at;
        for (const b of breaks(rows, d)) {
            if (b.from <= at && at < b.end + 15 || d === day(now) && at < b.from && minute(now) >= b.from && minute(now) < b.end + 15 && b.from < ({ morning: Math.min(at + 60, 690), job: 1230, review: 1395, bed: 1440 })[slot]) {
                at = Math.max(at, b.end + 15);
                reason = '午休后留15分钟';
            }
        }
        if (slot === 'morning' && originalAt + 60 <= at && reason === '午休后留15分钟')
            skip = '午休期间已过期';
        const dueAt = start(d) + at * 60000;
        const controlAt = last(rows.filter(r => r.kind === 'control' && r.available <= dueAt), ['mute', 'unmute']);
        const mutedAtDue = controlAt?.key === 'mute' || tmp.some(e => e.available <= dueAt && e.version > (controlAt?.version ?? 0) && (e.key === 'quiet' || e.key === 'quietNight' && at >= 1080));
        if (on?.key === 'mute' || get('quiet')?.version > c || get('quietNight')?.version > c && at >= 1080 || now >= dueAt && mutedAtDue)
            skip = '免打扰或暂停';
        else if (get('night') && (slot === 'bed' || at >= minute(get('night').occurred)))
            skip = '已经晚安';
        else if (rest && ['morning', 'job', 'review'].includes(slot))
            skip = '今天休息';
        else if (slot === 'job' && (goal || get('jobDone')))
            skip = '求职目标已完成';
        else if (slot === 'review' && get('reviewDone'))
            skip = '已经复盘';
        if (at > 1440)
            at = 1440;
        const until = { morning: Math.min(originalAt + 60, 690), job: 1230, review: 1395, bed: 1440 }[slot];
        if (at >= until && !skip)
            skip = '调整后已过期';
        const text = {
            morning: '🌤️ 早安。' + (focus ? '今天有一项待办，先看看计划。' : '先给自己留点时间吃早饭。') + (noStudy ? ' 今天不安排学习。' : ''),
            job: '💼 ' + (v.投递 == null ? '今天还没有投递记录。' : '已记录投递 ' + v.投递 + (t.投递 ? '/' + t.投递 : '') + ' 份。') +
                '先挑一个符合预期的岗位。' + (noStudy || t.学习 && v.学习 >= t.学习 ? '' : '有余力再用五分钟讲讲项目。'),
            review: review.replace(question, '') + detail +
                (next ? '明天有待办' + (next.at != null ? '，' + clock(next.at) : '') + '。' : '') +
                (p.suggest != null ? '已有 ' + p.votes + ' 天支持 ' + clock(p.suggest) + '，可发“接受' + g + '求职建议”。' : '') +
                (g === '周日' ? '\n' + weekly(rows, now) + '\n' : '') + question,
            bed: '🌛 今天到这里吧。把手机放到够不着的地方，给眼睛放个假。'
        }[slot];
        if (skip && skip !== '调整后已过期')
            reason = skip;
        plan.push({ slot, at, until, reason, skip, text, basis: d + ' ' + g + (slot === 'morning' && p.evidence.length && !skip && reason === p.why ? '，依据 ' + p.evidence.length + ' 日，最近 ' + [...p.evidence].sort().at(-1) : ''), confidence: reason === '初始时段' || reason === '初始作息' ? '默认' : reason.includes('中位数') || reason === '明确早晚反馈' ? '统计' : '明确' });
    }
    return plan;
}
export function preview(rows, now, d = day(now)) {
    const controls = rows.filter(r => r.kind === 'control' && r.available <= now);
    const mode = last(controls, ['mute', 'unmute'])?.key === 'mute' ? '已暂停' : '仅预览';
    return '🗓️ ' + d + ' ' + mode + '，不会发送\n' + agenda(rows, now, { d }).map(r => labels[r.slot] + ' ' + clock(Math.min(1440, r.at)) + ' ' + (r.skip ? '跳过 · ' + r.skip : r.reason + (start(d) + r.until * 60000 <= now ? ' · 已过期' : ''))).join('\n');
}
