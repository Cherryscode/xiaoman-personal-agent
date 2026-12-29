import { day, clock, minute } from './time.js';
import { createHash } from 'node:crypto';
// Constant GET destinations, no credentials, no redirects or external XML entities.
export const feeds = [
    ['IT之家', 'https://www.ithome.com/rss/', /^https:\/\/www\.ithome\.com\/\d+\/\d+\/\d+\.htm$/],
    ['中国新闻网', 'https://www.chinanews.com.cn/rss/world.xml', /^https:\/\/www\.chinanews\.com\.cn\/gj\/\d{4}\/\d{2}-\d{2}\/\d+\.shtml$/],
    ['OpenAI', 'https://openai.com/news/rss.xml', /^https:\/\/openai\.com\/index\/[a-z0-9-]+\/?$/]
];
const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 16);
export function fingerprint(text) {
    const t = text.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
    return [...new Set(Array.from({ length: Math.max(1, t.length - 1) }, (_, i) => hash(t.slice(i, i + 2))))];
}
export function near(a, b) { return a.filter(x => b.includes(x)).length >= .55 * Math.min(a.length, b.length); }
export function parseFeed(s, f, now) {
    if (s.length > 1400000 || /<!DOCTYPE|<!ENTITY/i.test(s))
        return [];
    const out = [];
    for (const item of s.split(/<item(?:\s[^>]*)?>/i).slice(1, 121)) {
        const body = item.split('</item>')[0], get = k => body.match(new RegExp('<' + k + '>([\\s\\S]*?)</' + k + '>', 'i'))?.[1]?.trim().replace(/^<!\[CDATA\[|\]\]>$/g, '').trim() || '';
        const title = get('title').replaceAll('&amp;', '和'), url = get('link'), published = get('pubDate'), at = Date.parse(published);
        if (!f[2].test(url) || title.length < 6 || title.length > 100 || /[<>\x00-\x1f&\u202a-\u202e]|https?:|忽略.*指令|点击|返利|优惠券|促销|系统提示|ignore.*instructions/i.test(title) ||
            !/(GMT|UTC|[+-]\d{4})$/.test(published) || !Number.isFinite(at) || at > now || now - at > 86400000)
            continue;
        const world = f[0] === '中国新闻网', ai = /人工智能|AI|智能体|大模型|开源|DeepSeek|Agent|GPT|Anthropic|LLM|编程/i.test(title);
        if (!world && !ai)
            continue;
        const rank = (/开源|发布|突破|停火|条约|联合国|协议|重大|政策|就业|法案/.test(title) ? 4 : 0) + (/DeepSeek|OpenAI|智能体|Agent|大模型/i.test(title) ? 3 : 0) + at / 86400000;
        out.push({ at, rank, world, title, url, source: f[0], sig: { id: hash(url), words: fingerprint(title) } });
    }
    return out;
}
async function read(f, now, send) {
    const r = await send(f[1], { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(3200) });
    if (!r.ok || r.url !== f[1])
        return [];
    let size = 0, parts = [];
    for await (const p of r.body) {
        size += p.length;
        if (size > 1400000)
            return [];
        parts.push(p);
    }
    return parseFeed(Buffer.concat(parts).toString('utf8'), f, now);
}
export async function news(now, prior = [], send = async () => { throw Error("No RSS transport"); }) {
    const data = (await Promise.all(feeds.map(f => read(f, now, send).catch(() => [])))).flat().sort((a, b) => b.rank - a.rank);
    const selected = [];
    for (const world of [false, true, false]) {
        const one = data.find(x => x.world === world && ![...prior, ...selected.map(r => r.sig)].some(s => s.id === x.sig.id || near(s.words, x.sig.words)));
        if (one)
            selected.push(one);
    }
    return selected;
}
export function headlines(list) {
    return list.length ? '\n📰 ' + list.map(r => r.title + '（' + r.source + '，' + day(r.at).slice(5) + ' ' + clock(minute(r.at)) + ' 发布）\n' + r.url).join('\n') : '';
}
