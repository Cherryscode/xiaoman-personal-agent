import { cents, money, normalize, sensitive } from './parse.js';
import { sum } from './stats.js';
const names = { wechat: '微信零钱', fund: '零钱通', bank: '银行卡', alipay: '支付宝', cash: '现金', other: '其他账户' };
const limit = 99999999999;
function requireValid(value) { if (!value)
    throw Error('invalid financial fact'); }
// Exact decimal scaling, never parse a currency amount as a floating point number.
export function amount(s, unit = '元') {
    if (s == null || s === '')
        return null;
    const scale = new Map([['元', 2], ['分', 0], ['万元', 6]]).get(unit);
    requireValid(scale != null && typeof s === 'string' && /^(?:\d{1,11}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{1,6})?$/.test(s));
    const [whole, frac = ''] = s.replaceAll(',', '').split('.');
    requireValid(frac.length <= scale);
    const n = Number(whole + frac.padEnd(scale, '0'));
    requireValid(Number.isSafeInteger(n) && n <= limit);
    return n;
}
export function derived(x) {
    return x.kind === 'balance' && ['subtotal', 'total'].includes(x.role) && x.source === 'derived';
}
const wallet = x => ['wechat', 'fund'].includes(x.account);
const institution = x => wallet(x) ? '微信' : names[x.account];
const label = x => x.role === 'global' ? '全部资产总额' : x.role === 'unknown' ? '范围待核对的总额' :
    x.role === 'sub' ? institution(x) + '总额' : names[x.account] + x.part;
const line = x => '图' + x.image + ' ' + label(x) + money(x.n);
const included = x => x.role !== 'credit';
const bad = msg => ({ error: msg });
export function prepare(list, date, hashes) {
    const rows = [], groups = new Map();
    for (const x of list) {
        if (derived(x))
            continue;
        requireValid(['balance', 'credit'].includes(x.kind));
        const group = x.group || '', part = x.part || '';
        requireValid(typeof group === 'string' && group.length <= 22 && !sensitive(group) && !/\d{4}|[\r\n]|忽略|指令/.test(group));
        requireValid(typeof (x.note ?? '') === 'string' && !sensitive(x.note || ''));
        if (x.kind === 'credit' || /信用|信贷|额度|授信|花呗|借呗|可借|应还|白条/.test(group + (x.note || ''))) {
            rows.push({ role: 'credit', image: x.image });
            continue;
        }
        if (x.status !== 'settled' || !Object.hasOwn(names, x.account))
            return bad('图' + x.image + ' 的账户或可用状态不清楚，未入账。请核对后重发。');
        requireValid(x.source == null || x.source === 'printed');
        requireValid(['component', 'subtotal', 'detail', 'total'].includes(x.role));
        requireValid(!x.scope || ['institution', 'portfolio', 'account', 'unknown'].includes(x.scope));
        const n = amount(x.amount, x.unit);
        if (n == null)
            return bad('图' + x.image + ' 金额识别不确定，请核对后再发。');
        const bank = x.account === 'bank';
        const key = wallet(x) ? 'wechat' : bank ? 'bank:' + (group.replace(/银行卡|储蓄卡|银行|总资产/g, '') || 'default') : x.account;
        if (!groups.has(key))
            groups.set(key, groups.size + 1);
        // No merchant names, arbitrary labels, card numbers or free model text in the review.
        const row = { role: 'item', image: x.image || 1, n, account: x.account, group: groups.get(key),
            part: bank && ['活期', '定期', '理财', '储蓄'].includes(part) ? part : '', detail: x.role === 'detail' };
        if (x.role === 'subtotal' || x.role === 'total') {
            if (x.scope === 'portfolio' && x.source === 'printed')
                row.role = 'global';
            else if (x.scope === 'unknown' || x.scope === 'account' || x.scope === 'portfolio')
                row.role = 'unknown';
            else if (x.scope === 'institution' || x.role === 'subtotal')
                row.role = 'sub';
            else
                row.role = 'unknown';
        }
        else if (x.scope === 'portfolio' || x.scope === 'institution')
            row.role = 'unknown';
        rows.push(row);
    }
    return reconcile({ rows, date, photo: hashes[0] ?? null });
}
export function reconcile(review) {
    const { rows, date, photo } = review, active = rows.filter(included), credit = active.length !== rows.length;
    const detail = active.map(line).join('、');
    const conflict = reason => ({ review, error: detail + '。' + reason + ' 暂不入账，请告诉我需要更正的账户金额或总额范围。' });
    const totals = active.filter(x => x.role === 'global'), buckets = new Map(), parts = [];
    if (!active.length)
        return bad('这里只看到信用额度，不算可支配余额哦。');
    for (const x of active) {
        if (x.role === 'unknown')
            return conflict('图' + x.image + '的总额范围对不上，属于本家机构还是全部账户？');
        if (x.role === 'global')
            continue;
        if (x.account === 'other')
            return conflict('图' + x.image + '的账户不明确，请说明所属账户。');
        if (!buckets.has(x.group))
            buckets.set(x.group, []);
        buckets.get(x.group).push(x);
    }
    if (totals.length > 1)
        return conflict('有多个跨账户总额，无法确认范围是否重复。');
    const mismatch = (name, shown, actual) => conflict(name + '对不上，图示' + money(shown) + '，分项合计' + money(actual) + '，相差' + money(Math.abs(shown - actual)) + '。');
    const banks = active.filter(x => x.account === 'bank' && x.role !== 'global');
    if (banks.some(x => banks.some(y => x.image === y.image && x.group !== y.group)))
        return conflict('同一张图的银行总额与子账户归属不清，请说明银行卡总资产所在图片。');
    for (const group of buckets.values()) {
        const subs = group.filter(x => x.role === 'sub'), items = group.filter(x => x.role === 'item');
        const name = institution(group[0]);
        if (subs.length > 1)
            return conflict(name + '有多个小计，可能重复，请核对。');
        if (new Set(items.map(x => x.account + x.part)).size !== items.length)
            return conflict(name + '有同名账户，可能重复，请保留一份或区分子账户。');
        if (items.some(x => x.detail) && !subs.length && !totals.length)
            return conflict(name + '明细缺少对应总额，请核对归属。');
        if (items.length && subs.length && sum(items) !== subs[0].n)
            return mismatch(name + '小计', subs[0].n, sum(items));
        parts.push(...(items.length ? items : subs));
    }
    if (totals.length && parts.length && sum(parts) !== totals[0].n)
        return mismatch('全部资产总额', totals[0].n, sum(parts));
    if (!parts.length && credit)
        return conflict('总额可能含信用额度，请核对可支配部分。');
    const n = sum(parts.length ? parts : totals);
    requireValid(n <= limit);
    return { asset: true, detail, credit, review, items: [{ kind: 'open', date, n, note: '初始余额', category: '余额调整', photo }] };
}
const target = { '零钱': 'wechat', '微信零钱': 'wechat', '零钱通': 'fund', '微信零钱通': 'fund', '银行卡': 'bank', '银行卡余额': 'bank', '银行总资产': 'bank', '银行卡总资产': 'bank', '微信总额': 'wechat', '微信钱包合计': 'wechat', '支付宝': 'alipay', '现金': 'cash' };
const ordinal = s => '一二三四五六'.indexOf(s) + 1 || Number(s);
export const related = s => /零钱|第二张|第[一二三四五六1-6]张|银行卡|总额|总资产|对,?就这些|没错,?记上吧|活期|定期|算进去/.test(s);
export function correct(review, raw) {
    const s = normalize(raw), copy = structuredClone(review), rows = copy.rows.filter(included);
    const scope = /^第([一二三四五六1-6])张(?:图)?(?:是|为|算)(银行卡总资产|银行总资产|微信钱包合计|微信总额|所有账户总额|全部资产总额)$/.exec(s);
    const change = /^(?:第([一二三四五六1-6])张(?:图)?的?)?(微信零钱通|微信零钱|零钱通|零钱|银行卡总资产|银行总资产|银行卡余额|银行卡|微信总额|微信钱包合计|支付宝|现金|活期|定期|全部资产总额)(?:其实是|应该是|改成|改为|是|为)(.+)$/.exec(s);
    if (scope) {
        const list = rows.filter(x => x.image === ordinal(scope[1]));
        const totals = list.filter(x => x.role !== 'item');
        const hit = totals.length === 1 ? totals[0] : list.length === 1 ? list[0] : null;
        if (!hit)
            return bad('这张图里没法唯一定位总额，请核对后重发。');
        if (!target[scope[2]])
            hit.role = 'global';
        else {
            const bank = target[scope[2]] === 'bank';
            if (list.some(x => x !== hit && (bank ? x.account !== 'bank' : !wallet(x))))
                return bad('图中还有其他机构，请先说明各项归属。');
            if (bank && hit.account !== 'bank')
                hit.group = rows.find(x => x.image === hit.image && x.account === 'bank')?.group ?? 1 + Math.max(...rows.map(x => x.group));
            hit.role = 'sub';
            hit.account = bank ? 'bank' : 'wechat';
            if (!bank)
                hit.group = rows.find(x => x !== hit && wallet(x))?.group ?? 1 + Math.max(...rows.map(x => x.group));
            for (const x of list)
                x.group = hit.group;
        }
    }
    else if (change) {
        const [, which, name, rawAmount] = change, n = cents(rawAmount);
        if (n == null || n < 0)
            return bad('请再说一下准确金额，比如“微信零钱是50元”。');
        const hits = rows.filter(x => (!which || x.image === ordinal(which)) &&
            (name === '全部资产总额' ? x.role === 'global' : name === '定期' || name === '活期' ? x.part === name :
                (/总资产|总额|合计/.test(name) ? x.role === 'sub' : x.role === 'item') && x.account === target[name]));
        if (hits.length === 1)
            hits[0].n = n;
        else if (!hits.length && ['wechat', 'fund'].includes(target[name]) && !/总额|合计/.test(name) && !rows.some(x => x.account === target[name] && x.role === 'item') && rows.some(wallet) && !which && copy.rows.length < 12) {
            const wx = rows.find(wallet);
            copy.rows.push({ image: wx.image, role: 'item', n, account: target[name], part: '', group: wx.group, detail: false });
        }
        else
            return bad('没能唯一定位这项，请说清第几张图和账户。');
    }
    else if (/^(?:微信)?零钱通(?:也|一起)?(?:算进去|算上|加进去|计入)$/.test(s)) {
        if (!rows.some(x => x.account === 'fund' && x.role === 'item'))
            return bad('零钱通还没有独立金额，请告诉我“零钱通是几元”。');
    }
    else
        return null;
    return reconcile(copy);
}
