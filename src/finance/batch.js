import { derived, amount } from './assets.js';
export const missing = batch => batch.flatMap((x, i) => x.failed ? [i] : []);
export const refill = /^(?:补发|重发)(?:第)?([一二三四五六1-6])张(?:图)?$/;
export function request(batch) {
    const holes = missing(batch);
    return '这组缺第' + holes.map(i => i + 1).join('、') + '张，请按顺序只补发缺图，再说“汇总余额”或“记账”。补齐前不能确认。';
}
export function discard(item) {
    item.bytes?.fill(0);
    delete item.bytes;
}
export function mark(batch, i, failed) {
    discard(batch[i]);
    batch[i] = { failed };
}
// Remap the model's request-local image indices back to stable, group-local slots.
// Only retain successful structured results in this session if another slot fails.
export function merge(batch, data, indices) {
    if (!Array.isArray(data?.items) || data.items.length > 12 || !data.items.every(x => x && typeof x === 'object'))
        throw Error('invalid financial fact');
    const list = data.items.filter(x => !derived(x));
    if (list.some(x => !Number.isInteger(x.image) || x.image < 1 || x.image > indices.length))
        throw Error('invalid financial fact');
    const pieces = indices.map((slot, k) => {
        const items = list.filter(x => x.image === k + 1).map(x => ({ ...x, image: slot + 1 }));
        let problem = !items.length ? '未读全' : '';
        if (!['assets', 'transactions'].includes(data.intent))
            problem = '用途不确定';
        for (const x of items)
            if (x.kind !== 'credit') {
                try {
                    if (x.source === 'uncertain' || amount(x.amount, x.unit) == null)
                        problem = '金额识别不确定';
                    if (data.intent === 'assets' && (x.status !== 'settled' || x.kind !== 'balance' ||
                        !['wechat', 'fund', 'bank', 'cash', 'alipay', 'other'].includes(x.account) ||
                        !['component', 'detail', 'subtotal', 'total'].includes(x.role)))
                        problem = '账户、状态或层级不确定';
                }
                catch {
                    problem = '金额识别不确定';
                }
            }
        return { slot, items, problem };
    });
    for (const { slot, items, problem } of pieces) {
        if (problem)
            mark(batch, slot, problem);
        else {
            discard(batch[slot]);
            batch[slot] = { result: { intent: data.intent, items } };
        }
    }
    if (missing(batch).length)
        return { error: missing(batch).map(i => '图' + (i + 1) + batch[i].failed).join('、') + '，金额或交易信息不确定。' + request(batch) };
    if (batch.some(x => !x.result || x.result.intent !== data.intent))
        return { mixed: true };
    return { data: { intent: data.intent, items: batch.flatMap(x => x.result.items) } };
}
// One optional second reading for uncertain hierarchy on *this* request.
// It may clarify the scope of an unchanged printed amount, never edit or erase a number.
export async function clarify(data, submitted, model, options, date) {
    if (data?.intent !== 'assets' || !Array.isArray(data.items) || !options.check())
        return data;
    const ambiguous = data.items.filter(x => x?.kind === 'balance' && x.role === 'total' &&
        x.source === 'printed' && (!x.scope || x.scope === 'unknown') && x.status === 'settled');
    if (!ambiguous.length || ambiguous.some(x => !Number.isInteger(x.image) || !submitted[x.image - 1]))
        return data;
    const ids = [...new Set(ambiguous.map(x => x.image))];
    try {
        const answer = await model({ date, images: ids.map(id => submitted[id - 1]), context: {},
            text: '复核图示资产范围，按本次图片从1编号。只抄明确可见总额及明细，银行总资产只属本机构，禁止计算。范围无法判断就标 unknown。' }, options);
        if (!options.check() || answer?.intent !== 'assets' || !Array.isArray(answer.items))
            return data;
        const items = data.items.map(x => {
            if (!ambiguous.includes(x))
                return x;
            const match = answer.items.filter(y => y?.image === ids.indexOf(x.image) + 1 && y.kind === 'balance' &&
                y.source === 'printed' && y.status === 'settled' && y.account === x.account &&
                ['total', 'subtotal'].includes(y.role) && ['portfolio', 'institution'].includes(y.scope) &&
                amount(y.amount, y.unit) === amount(x.amount, x.unit));
            return match.length === 1 ? { ...x, scope: match[0].scope } : x;
        });
        return { ...data, items };
    }
    catch {
        return data;
    }
}
