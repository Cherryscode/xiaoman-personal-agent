import { day, shift, start, DAY, money, labels } from './parse.js';
const signs = { expense: -1, income: 1, refund: 1, transfer: 0, borrow: 1, lend: -1, repay: -1, collect: 1 };
export function sum(rows) {
    let n = 0;
    for (const r of rows) {
        n += r.n;
        if (!Number.isSafeInteger(n))
            throw Error('overflow');
    }
    return n;
}
export const group = (rows, k) => rows.filter(x => x.kind === k);
export function balance(rows) {
    let n = null;
    for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
        if (['open', 'adjust'].includes(r.kind))
            n = r.n;
        else if (n != null)
            n += signs[r.kind] * r.n;
        if (n != null && !Number.isSafeInteger(n))
            throw Error('overflow');
    }
    return n;
}
export const line = r => 'F#' + r.id + ' ' + r.date.slice(5) + (r.time ? ' ' + r.time : '') + ' ' + labels[r.kind] + ' ' + r.category + ' ' + money(r.n) + (r.note && r.note !== labels[r.kind] ? ' ' + r.note : '') + (r.ref ? ' → F#' + r.ref : '') + (r.once ? '（一次性）' : '');
const pct = (n, t) => t ? String((BigInt(n) * 1000n / BigInt(t)) / 10n) + '.' + String(BigInt(n) * 1000n / BigInt(t) % 10n) + '%' : '—';
export function summary(rows, settings, d) {
    const month = d.slice(0, 7), week = shift(d, -((new Date(start(d) + 28800000).getUTCDay() + 6) % 7));
    const expenses = group(rows, 'expense'), returns = group(rows, 'refund');
    const total = (a, b = d, list = expenses) => sum(list.filter(r => r.date >= a && r.date <= b));
    const m = month + '-01', spent = total(m), income = total(m, d, group(rows, 'income')), refund = total(m, d, returns);
    const bal = balance(rows), free = bal == null ? null : bal - (settings.reserve ?? 0);
    const days = settings.arrival ? (start(settings.arrival) - start(d)) / DAY : null;
    const categories = new Map();
    for (const r of expenses.filter(x => x.date >= m && x.date <= d))
        categories.set(r.category, (categories.get(r.category) ?? 0) + r.n);
    function period(n) {
        const first = shift(d, 1 - n);
        const rs = expenses.filter(r => r.date >= first && r.date <= d);
        const covered = new Set(rs.map(x => x.date));
        for (let i = 0; i < n; i++)
            if (settings['closed:' + shift(d, -i)])
                covered.add(shift(d, -i));
        const k = covered.size, gross = sum(rs), ordinary = sum(rs.filter(x => !x.once));
        return { n, k, gross, ordinary, avg: k ? Math.round(gross / k) : null, normal: k ? Math.round(ordinary / k) : null,
            reliable: k === n && gross > 0 && !settings.gaps };
    }
    const seven = period(7), thirty = period(30);
    const basis = thirty.reliable ? thirty : seven.reliable ? seven : null;
    function runway(amount = free) {
        if (amount == null || !basis)
            return null;
        const available = BigInt(Math.max(0, amount)) * BigInt(basis.n);
        return { all: Number(available / BigInt(basis.gross)), normal: basis.ordinary ? Number(available / BigInt(basis.ordinary)) : null,
            risk: days > 0 && available < BigInt(days) * BigInt(basis.gross) };
    }
    return { bal, free, days, spent, income, refund, categories, seven, thirty, basis, runway, today: total(d), week: total(week), lastWeek: total(shift(week, -7), shift(week, -1)), weekStart: week, expenses, returns };
}
export function report(rows, s, d, type, price = null) {
    const x = summary(rows, s, d), { bal, free, days, spent, refund, categories, seven, thirty, basis } = x;
    const after = price == null ? free : free == null ? null : free - price;
    const run = x.runway(after);
    const info = '余额 ' + money(bal) + (s.reserve != null ? ' · 预留 ' + money(s.reserve) : ' · 应急资金未设');
    const byCat = [...categories].sort((a, b) => b[1] - a[1]).map(([k, n]) => k + ' ' + money(n) + '（' + pct(n, spent) + '）' + (s['budget:' + k] != null ? ' 预算剩 ' + money(s['budget:' + k] - n) : ''));
    const listing = (rs) => rs.length ? rs.slice(-10).reverse().map(line).join('\n') : '暂无相关记录。';
    const monthly = '本月已记支出 ' + money(spent) + '，收入 ' + money(x.income) + '，退款 ' + money(refund) + '。';
    const avg = p => '近' + p.n + '日覆盖 ' + p.k + '/' + p.n + ' 天，已记录日均 ' + (p.k ? money(p.avg) : '未知');
    const left = s.monthly == null ? '未设置月预算。' : '月预算余量 ' + money(s.monthly - spent) + '。';
    const limits = days == null ? '下次到账日未设。' : days <= 0 ? '预计到账日已到，请核对实际到账。' : '距到账 ' + days + ' 天' + (after != null ? '，平均每天可花 ' + money(Math.max(0, Math.floor(after / days))) : '') + '。';
    const prediction = [avg(seven), avg(thirty), s.gaps ? '标记有漏记，暂不预测。' : bal == null ? '余额未设置，暂不预测。' : after < 0 ? '可用资金不足，先照顾好必要开支。' : !run ? '覆盖不足或日均为零，暂不预测。' :
            '按近' + basis.n + '个有记录的连续自然日粗估可用 ' + run.all + ' 天' + (basis.ordinary !== basis.gross ? '，排除标记的一次性支出后 ' + (run.normal == null ? '无法估算' : run.normal + ' 天') : '') + '。' + (run.risk ? '照这个速度，可能撑不到下次到账。' : ''),
        '未记日不当零消费，预测仅供参考。'].join('\n');
    switch (type) {
        case 'balance': return info;
        case 'today': return '今天已记支出 ' + money(x.today) + '。' + (s.daily != null ? '日预算剩 ' + money(s.daily - x.today) + '。' : '');
        case 'week': return '本周一至今已记支出 ' + money(x.week) + '。';
        case 'month': return monthly + '\n' + left + '\n' + (byCat.join('\n') || '暂无消费明细。');
        case 'category': return '本月按支出原额分类，退款另列。\n' + (byCat.join('\n') || '暂无消费记录。');
        case 'recent': return listing([...x.expenses].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id));
        case 'income': return '本月已记收入 ' + money(x.income) + '。\n' + listing(group(rows, 'income'));
        case 'refund': return '本月已记退款 ' + money(refund) + '。\n' + listing(x.returns);
        case 'loan': return '待还 ' + money(sum(group(rows, 'borrow')) - sum(group(rows, 'repay'))) + '，待收 ' + money(sum(group(rows, 'lend')) - sum(group(rows, 'collect'))) + '。\n' + listing(rows.filter(r => r.category === '借贷往来'));
        case 'ledger': return listing(rows);
        case 'remaining': return info + '\n' + left + '扣除预留后的可用余额 ' + money(free) + '。' + limits;
        case 'average': return info + '\n' + limits + '\n' + prediction;
        case 'buy': return '仅试算，未扣款。' + (bal == null ? '还没设置余额。' : '买后余额 ' + money(bal - price) + '。') + (s.monthly != null ? '月预算将余 ' + money(s.monthly - spent - price) + '。' : '') +
            (after != null && after < 0 ? '这笔会超出可用资金，先缓缓吧。' : s.monthly != null && spent + price > s.monthly ? '将超过月预算。' : '') + '\n' + limits + '\n' + prediction;
        case 'forecast': return monthly + '\n' + info + '\n' + left + limits + '\n' + prediction;
        default: return '📒 小满财务 · 内存演示\n' + info + '\n今天已记 ' + money(x.today) + '，本周 ' + money(x.week) + '。\n' + monthly +
            '\n生活费 ' + money(s.allowance) + ' · 到账日 ' + (s.arrival ?? '未设') + '\n日预算 ' + money(s.daily) + ' · 月预算 ' + money(s.monthly) + '\n财务主动建议' + (s.advice ? '偏好开（本版不主动发送）' : '关闭') + ' · 调侃' + (s.tease === false ? '关' : '开') + '。';
    }
}
// Called only as part of an existing daily review. Never creates its own message.
export function review(rows, s, d) {
    if (s.advice !== true)
        return null;
    const x = summary(rows, s, d);
    const rising = ['零食饮料', '娱乐游戏', '会员订阅'].some(k => {
        const spent = i => sum(x.expenses.filter(r => r.date === shift(d, -i) && r.category === k));
        return spent(2) > 0 && spent(2) < spent(1) && spent(1) < spent(0);
    });
    const candidates = [
        ['cash', x.runway()?.risk || x.free != null && x.free < 0, '这几天先把必要开支留好，别给自己太大压力。'],
        ['month', s.monthly != null && x.spent > s.monthly, '这个月的开销超过了你定的预算，找时间一起看看吧。'],
        ['category', [...x.categories].some(([k, n]) => s['budget:' + k] != null && n > s['budget:' + k]), '有一类开销超过你定的预算了，方便时一起看看吧。'],
        ['streak', s.daily != null && [0, 1, 2].every(i => sum(x.expenses.filter(r => r.date === shift(d, -i))) > s.daily), '最近几天开销都比计划多一点，要不要一起调整预算？'],
        ['day', s.daily != null && x.today > s.daily, '今天花得比计划多一点，明天再慢慢调整。'],
        ['trend', !s.gaps && rising, '有一类可选开销连着几天在增加，想起来时看看就好。'],
        ['better', x.thirty.reliable && x.weekStart === shift(d, -6) && x.week < x.lastWeek, '这周比上周花得少，节奏不错呀。']
    ];
    for (const [key, yes, text] of candidates)
        if (yes && (!s['hint:' + key] || s['hint:' + key] <= shift(d, -7)))
            return { key, text };
    return null;
}
