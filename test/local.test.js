import test from 'node:test';
import assert from 'node:assert/strict';
import { amount, prepare } from '../src/finance/assets.js';
import { merge, missing } from '../src/finance/batch.js';
import { Book } from '../src/finance/book.js';
import { balance } from '../src/finance/stats.js';
import { Memory } from '../src/memory/memory.js';
import { start } from '../src/life/time.js';
import { Life } from '../src/life/store.js';
import { score, habitReport, explain24 } from '../src/life/growth24.js';
import { prepare24 } from '../src/life/push24.js';
import { decide } from '../src/life/bedtime.cjs';
import { classify } from '../src/life/leisure.cjs';
import { feeds, parseFeed, news } from '../src/life/news24.js';
import { flash, url } from '../src/life/flash24.js';

const date = '2027-01-05';
const now = start(date) + 3600000;
const bank = { image: 1, kind: 'balance', source: 'printed', status: 'settled', account: 'bank',
  role: 'total', scope: 'institution', amount: '50.00' };
const detail = { ...bank, role: 'detail', part: '活期', scope: undefined };

test('十进制字符串转换成整数分，精度越界拒绝', () => {
  assert.equal(amount('0.10') + amount('0.20'), 30);
  assert.equal(amount('0.001001', '万元'), 1001);
  assert.throws(() => amount('0.001'));
  assert.throws(() => amount(0.1));
});

test('余额按层级去重，排除信用额度和推算总额', () => {
  const result = prepare([bank, detail, { ...bank, source: 'derived', amount: '999' },
    { image: 2, kind: 'credit', amount: '1000' }], date, []);
  assert.equal(result.items[0].n, 5000);
  assert.equal(result.credit, true);
});

test('印刷总额和明细相冲突时，指出差额并停止', () => {
  const result = prepare([bank, { ...detail, amount: '48' }], date, []);
  assert.match(result.error, /相差2元/);
  assert.equal(result.items, undefined);
});

test('第二张缺失只补第二张，保留第一张结果并擦除缓冲区', () => {
  const bytes = Buffer.from('synthetic');
  const batch = [{ bytes }, {}];
  const first = merge(batch, { intent: 'assets', items: [bank] }, [0, 1]);
  assert.match(first.error, /缺第2张/);
  assert.ok(bytes.every(b => b === 0));
  assert.deepEqual(missing(batch), [1]);
  const second = merge(batch, { intent: 'assets', items: [
    { ...bank, account: 'wechat', role: 'component', scope: undefined, amount: '7.21' }
  ] }, [1]);
  assert.deepEqual(second.data.items.map(x => x.image), [1, 2]);
  assert.equal(prepare(second.data.items, date, []).items[0].n, 5721);
});

test('内存账本按事件去重，购买计划不扣款', t => {
  const book = new Book();
  t.after(() => book.close());
  assert.equal(balance(book.rows()), null);
  book.handle('初始余额100元', { key: 'open', now });
  book.handle('午餐12.34元', { key: 'meal', now });
  assert.equal(book.handle('午餐12.34元', { key: 'meal', now }).duplicate, true);
  book.handle('我想买一个30元的鼠标', { key: 'wish', now });
  assert.equal(balance(book.rows()), 8766);
  assert.equal(book.rows().length, 2);
});

test('显式记忆可检索，同事件写入一次，闲聊和密钥不保存', t => {
  const mem = new Memory();
  t.after(() => mem.close());
  const send = (text, event) => mem.handle({ text, event, time: now, source: { chat: 'demo', sender: 'demo' } });
  send('今天天气真好', '1');
  send('帮我记住，密码是测试占位符', '2');
  assert.equal(mem.records().length, 0);
  for (let i = 0; i < 2; i++) send('帮我记住，蓝色笔记本放在书架上', '3');
  assert.equal(mem.records().length, 1);
  assert.equal(mem.search('蓝色笔记本').length, 1);
});

test('评分只取已报告目标，限制单项满分，不因对方未回复扣分', () => {
  const p = { d: date, pa24: true, kind: 'plan', key: '学习', target: 60 };
  const f = { d: date, kind: 'fact', key: '学习', n: 45 };
  assert.equal(score([], date).value, null);
  assert.equal(score([p], date).value, null);
  assert.equal(score([p, f, { ...p, key: '回复' }, { ...p, key: '运动分钟' }], date).value, 75);
  assert.equal(score([p, { ...f, n: 100 }], date).value, 100);
});

test('无历史样本不推断习惯或回执，新闻异常不阻断早报', async t => {
  const life = new Life();
  t.after(() => life.close());
  assert.match(habitReport(life, now), /先不猜/);
  assert.match(explain24(life, now), /还没有/);
  const brief = await prepare24(life, { kind: 'morning', text: '' }, now, {}, {}, () => true,
    { news: async () => { throw Error('simulated'); } });
  assert.match(brief, /星期二/);
  assert.doesNotMatch(brief, /天气|完成度|📰/);
});

test('夜间保护、额度、信号有效期分别检查', () => {
  const g = { enabled: true, ownPrivate: true, authorized: true, sourceHealthy: true, schedulerReady: true,
    paused: false, quiet: false, goodnight: false, nap: false, focus: false, playerProtected: false,
    conflict: false, alreadyTried: false, totalUsed: 0, careUsed: 0, lastPushAt: null };
  const evaluate = (opts, age = 100) => decide(now, { at: now - age, eligible: true }, { ...g, ...opts });
  assert.equal(evaluate({}).action, 'candidate');
  assert.equal(evaluate({}, 90000).reason, 'evidence');
  for (const opts of [{ totalUsed: 7 }, { careUsed: 1 }, { playerProtected: true }, { goodnight: true },
    { quiet: true }, { paused: true }, { alreadyTried: true }]) assert.equal(evaluate(opts).action, 'skip');
});

test('严格娱乐判断中有声音不能证明播放，学习内容排除', () => {
  const p = { device: 'pc', site: 'bilibili', videoPage: true, foreground: true, active: true,
    excluded: false, audible: true, title: '搞笑合集' };
  assert.equal(classify(p), null);
  assert.equal(classify({ ...p, playing: true }), 'fun');
  assert.equal(classify({ ...p, playing: true, title: '搞笑合集剪辑教程' }), null);
});

test('合成 RSS 过滤过期、外部实体和非允许来源，默认无传输', async () => {
  const rss = '<item><title>AI 模拟开源发布</title><link>https://openai.com/index/example/</link><pubDate>' +
    new Date(now).toUTCString() + '</pubDate></item>';
  const parse = (s, t = now) => parseFeed(s, feeds[2], t);
  assert.equal(parse(rss).length, 1);
  assert.equal(parse('<!DOCTYPE rss>' + rss).length, 0);
  assert.equal(parse(rss.replace('openai.com', 'example.invalid')).length, 0);
  assert.equal(parse(rss, now + 86400001).length, 0);
  assert.deepEqual(await news(now), []);
});

test('模型适配器要求显式传输与指定路由，指标不含输入内容', async () => {
  const auth = { routeKind: () => 'account', authorize: async () => ({ kind: 'account', endpoint: url, headers: {} }) };
  await assert.rejects(flash(auth)('understand', {}), /route/);
  const metrics = [];
  const model = flash(auth, x => metrics.push(x), async (to, init) => {
    assert.equal(to, url);
    assert.equal(JSON.parse(init.body).model, 'deepseek-flash');
    assert.equal(init.redirect, 'error');
    return { ok: true, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"op":"chat"}' }] }) };
  });
  assert.deepEqual(await model('understand', { text: '合成输入' }), { op: 'chat' });
  assert.equal(metrics.length, 1);
  assert.equal(JSON.stringify(metrics).includes('合成输入'), false);
});
