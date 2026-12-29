import { day, shift, minute, clock, group, start, units } from './time.js';
import { totals, habits, agenda } from './rules.js';
export const unit = k => units[k] || '次';
export const safeTitle = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 42 && !/[<>\r\n&\u0000-\u001f]|https?:|\d{9}|密码|账号|验证码/.test(s);
export const label = r => r.title || r.topic || r.key;
export const planText = r => [Number.isInteger(r.at) ? clock(r.at) : '', label(r), r.target ? r.target + unit(r.key) : ''].filter(Boolean).join(' ');
export function score(rows, d, weights = {}) {
    const t = totals(rows, d), a = [], plans = rows.filter(x => x.d === d && x.kind === 'plan' && x.pa24 && !['回复', '面试邀请'].includes(x.key));
    const keyed = new Map();
    for (const r of plans) {
        if (r.state === '取消' && !r.locked)
            continue;
        if (r.target && r.key !== '事项') {
            const k = r.key, prev = keyed.get(k) || { k, n: 0 };
            prev.n += Math.max(r.target, r.floor || 0);
            prev.adjusted ||= r.adjusted;
            keyed.set(k, prev);
        }
        else
            a.push({ k: r.title, n: 1, v: r.state === '完成' ? 1 : undefined, adjusted: r.adjusted });
    }
    for (const [k, n] of Object.entries(t.targets))
        if (!keyed.has(k) && !['回复', '面试邀请'].includes(k))
            keyed.set(k, { k, n });
    for (const p of keyed.values()) {
        // A reported milestone does not establish a numeric quantity.
        a.push({ ...p, v: t.values[p.k] });
    }
    const valid = a.filter(p => p.n > 0 && Number.isFinite(p.v));
    const weight = k => Number.isFinite(weights[k]) && weights[k] > 0 ? weights[k] : 1;
    const value = valid.length ? Math.round(100 * valid.reduce((s, p) => s + Math.min(1, p.v / p.n) * weight(p.k), 0) / valid.reduce((s, p) => s + weight(p.k), 0)) : null;
    const basis = a.map(p => p.k + ' ' + (p.v ?? '未报') + '/' + p.n + (p.adjusted ? '（调整过）' : '')).join('，');
    const line = !a.length ? '没有可评分的计划' : value === null ? '进度待核实，暂不评分' : value + '分（' + valid.length + '/' + a.length + '项有数据）';
    return { value, line, basis, valid, weak: valid.filter(p => p.v < p.n).sort((x, y) => x.v / x.n - y.v / y.n)[0] };
}
export function weekly24(rows, d) {
    const mon = shift(d, -((new Date(start(d) + 28800000).getUTCDay() + 6) % 7));
    const range = Array.from({ length: 7 }, (_, i) => shift(mon, i)).filter(x => x <= d);
    const scores = range.map(x => score(rows, x).value).filter(x => x != null);
    const facts = rows.filter(x => range.includes(x.d) && x.kind === 'plan' && x.state === '完成');
    const values = days => days.map(x => totals(rows, x).values);
    const lines = ['本周明确完成 ' + facts.length + ' 项计划。' + (scores.length ? '有记录的 ' + scores.length + ' 天均分 ' + Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) + '。' : '暂不评分。')];
    for (const k of ['初聊', '投递', '回复', '面试邀请', '学习', '运动分钟', '运动']) {
        const sums = days => values(days).map(v => v[k]).filter(Number.isFinite);
        const cur = sums(range), old = sums(range.map(x => shift(x, -7))), sum = a => a.reduce((x, y) => x + y, 0);
        if (cur.length)
            lines.push(k + sum(cur) + unit(k) + (cur.length === range.length && old.length === range.length && cur.length >= 3 ? '，比上周同期' + (sum(cur) >= sum(old) ? '多' : '少') + Math.abs(sum(cur) - sum(old)) + unit(k) : '（趋势样本不足）'));
    }
    lines.push('下周可以先把最难启动的一件事缩到五分钟。');
    return lines.join('\n');
}
export function habitReport(life, now) {
    const rows = life.rows(now), prefs = habits(rows, now);
    if (prefs.paused)
        return '习惯学习已暂停。';
    const since = Math.max(start(shift(day(now), -42)), Number(life.setting('pa24_forget', 0)), rows.findLast(r => r.kind === 'control' && ['defaults', 'reset', 'resume'].includes(r.key))?.available || 0);
    const groups = new Map(), add = (name, d, at) => {
        if (!Number.isInteger(at))
            return;
        if (!groups.has(name))
            groups.set(name, new Map());
        const g = groups.get(name);
        g.set(d, Math.min(g.get(d) ?? 1440, at));
    };
    for (const r of rows.filter(r => r.available > since && r.d <= day(now))) {
        if (r.key === 'wake')
            add(group(r.d) + '主动报醒', r.d, r.at ?? minute(r.occurred));
        if (r.kind === 'plan' && r.started > since)
            add(r.key + '开始', r.d, minute(r.started));
        if (r.kind === 'plan' && r.doneAt > since)
            add('报完成', r.d, minute(r.doneAt));
    }
    for (const r of life.db.prepare("SELECT updated FROM life_settings WHERE key LIKE 'wake17:%:phoneUsed' AND updated>?").all(since))
        add(group(day(r.updated)) + '手机晨间信号触发早报', day(r.updated), minute(r.updated));
    const out = [];
    for (const [name, g] of groups)
        if (g.size >= 5) {
            const times = [...g.values()].sort((a, b) => a - b);
            out.push(name + '有 ' + times.length + ' 天记录，中位时间 ' + clock(times[Math.floor(times.length / 2)]) + '。');
        }
    const moved = life.db.prepare("SELECT json_extract(body,'$.key') k,count(distinct business) n FROM changes WHERE available>? AND json_extract(body,'$.postponed')=1 GROUP BY k HAVING n>=5").all(since);
    for (const r of moved)
        out.push(r.k + '有 ' + r.n + ' 天调整到更晚，可以试试先做一小步。');
    const jobs = life.db.prepare("SELECT attempt FROM xm14_jobs WHERE attempt>? AND attempt<? AND receipt='confirmed' AND kind IN ('coach','care','check_in')").all(since, now - 1800000);
    if (jobs.length >= 5)
        out.push(jobs.length + ' 次关怀中，' + jobs.filter(j => life.db.prepare('SELECT 1 FROM pa24_turn WHERE at BETWEEN ? AND ?').get(j.attempt, j.attempt + 1800000)).length + ' 次半小时内有生活对话，不能据此判断已读。');
    return out.slice(0, 5).join('\n') || '最近还没有够五个有效日的同类记录，先不猜你的习惯。';
}
export function explain24(life, now) {
    const last = life.db.prepare("SELECT kind,attempt FROM xm14_jobs WHERE receipt='confirmed' AND attempt<=? ORDER BY attempt DESC LIMIT 1").get(now);
    if (!last)
        return '还没有可核实的发送回执。';
    const slot = agenda(life.rows(last.attempt), last.attempt).find(x => x.slot === last.kind);
    return clock(minute(last.attempt)) + ' 这条' + (last.kind === 'coach' ? '按你确认的任务时间安排。' : last.kind === 'morning' ? '在晨间窗口内通过了活动或兜底检查。' : slot ? '按' + slot.reason + '安排。' : '在授权窗口内通过了关怀检查。') + '回执只能说明发送结果。';
}
