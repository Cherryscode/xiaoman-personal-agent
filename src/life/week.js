import { day, shift, minute, clock, units } from './time.js';
import { totals } from './rules.js';
export function weekly(rows, now) {
    const d = day(now), n = (new Date(d).getUTCDay() + 6) % 7;
    const dates = Array.from({ length: n + 1 }, (_, i) => shift(d, i - n));
    const lines = ['📅 ' + dates[0] + ' 至 ' + d + ' ' + clock(minute(now)) + ' · 仅已报成果'];
    const values = dates.map(x => totals(rows, x).values), prev = dates.slice(0, -1).map(x => totals(rows, shift(x, -7)).values);
    let gain = '';
    for (const k of ['投递', '学习', '算法', '运动', '运动分钟']) {
        const entries = values.map(x => x[k]).filter(x => x != null);
        const sum = entries.reduce((a, b) => a + b, 0);
        let line = k + ' ' + (entries.length ? sum + units[k] + '（' + entries.length + '/' + dates.length + '天有记录）' : '未报');
        if (n && prev.every((x, i) => x[k] != null && values[i][k] != null)) {
            const diff = prev.reduce((v, x, i) => v + values[i][k] - x[k], 0);
            line += ' · 完整日已报量较上周同期 ' + (diff > 0 ? '+' : '') + diff + units[k];
            if (diff > 0 && !gain)
                gain = k + '的已报量有增加，值得肯定。';
        }
        lines.push(line);
    }
    lines.push(gain || '今天未结束，缺少同口径记录的项目不算趋势。', '下周建议挑一个 Agent 岗位，针对要求改一处简历。目标未更改。');
    return lines.join('\n');
}
export function phoneLine(x, now) {
    if (!x || x.today !== day(now) || !Number.isInteger(x.n) || x.n !== ((new Date(x.today).getUTCDay() + 6) % 7 || 7) ||
        ![x.covered, x.priorCovered].every(k => Number.isInteger(k) && k >= 0 && k <= x.n))
        return '📱 手机 B 站双周摘要暂不可用。';
    const ok = v => Number.isInteger(v) && v >= 0 && v <= 86400 * x.n;
    const text = '📱 手机 B 站 · 截至昨日的 ' + x.n + ' 个完整日，覆盖 ' + x.covered + '/' + x.n + '，上周同期 ' + x.priorCovered + '/' + x.n + '。';
    const fmt = n => Math.floor(n / 3600) + '小时' + Math.floor(n % 3600 / 60) + '分' + n % 60 + '秒';
    if (!ok(x.seconds) || x.covered !== x.n)
        return text + ' 覆盖或规则不足，暂不比较。';
    const base = text + ' 已记录基线 ' + fmt(x.seconds) + '。';
    if (!x.fresh || !ok(x.prior) || x.priorCovered !== x.n)
        return base + ' 历史、覆盖或新鲜度不足，暂不比较。';
    return base + ' 同期 ' + fmt(x.prior) + '，' + (x.seconds === x.prior ? '持平' : (x.seconds > x.prior ? '增加' : '减少') + fmt(Math.abs(x.seconds - x.prior))) + '。仅比较已记录量。';
}
