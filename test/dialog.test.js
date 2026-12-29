import test from 'node:test';
import assert from 'node:assert/strict';
import { Life } from '../src/life/store.js';
import { dialogue } from '../src/life/dialog24.js';
import { start } from '../src/life/time.js';
import { coach24, allowed24 } from '../src/life/push24.js';

const at = start('2027-01-05') + 11 * 3600000;
const fact = { type: 'fact', title: '阅读', n: 25, key: '学习' };
const plan = { type: 'plan', title: '慢跑', n: 10, at: '16:00', key: '运动分钟' };
const draft = { op: 'draft', items: [fact, plan] };
const yes = { op: 'confirm' };

function sandbox(t, overrides = {}) {
  const life = new Life();
  t.after(() => life.close());
  let time = at;
  const calls = [];
  const data = new Map();
  const talk = dialogue(async (kind, input) => {
    calls.push({ kind, input });
    if (overrides[kind]) return overrides[kind](input);
    if (kind === 'understand') return structuredClone(data.get(input.text));
    if (kind === 'audit') return { valid: true };
    if (kind === 'verify') return { approve: true };
    throw Error(kind);
  }, () => time);
  async function post(text, response, options = {}) {
    data.set(text, response);
    const { owner = 'demo', key = text, receipt = 'confirmed', check = () => true, sent = time } = options;
    const reply = await talk(life, owner, { time: sent, key, text }, check);
    if (reply) talk.delivered(owner, key, receipt);
    return reply;
  }
  return { life, calls, post, rows: () => life.rows(time), advance: ms => { time += ms; } };
}

test('草稿只改时间时保留前一轮成果，确认前无业务记录', async t => {
  const s = sandbox(t);
  await s.post('读了25分钟，四点慢跑10分钟', draft);
  await s.post('改到五点', { op: 'draft', items: [{ ...plan, at: '17:00' }] });
  assert.equal(s.rows().length, 0);
  const second = s.calls.filter(x => x.kind === 'understand')[1].input;
  assert.equal(second.draft.length, 2);
  assert.match(second.question, /保存/);
  await s.post('就这样', yes);
  assert.deepEqual(s.rows().map(x => [x.kind, x.n ?? x.target, x.at]), [['fact', 25, undefined], ['plan', 10, 1020]]);
});

for (const [name, options] of Object.entries({
  '身份不匹配': { owner: 'other' }, '私聊验证失败': { check: () => false },
  '消息过期': { sent: at - 120001 }, '时钟超前': { sent: at + 5001 }
})) test(name + '时不调用模型', async t => {
  const s = sandbox(t);
  await s.post('明天慢跑', draft, options);
  assert.equal(s.calls.length, 0);
});

test('财务和敏感输入不进入生活理解器', async t => {
  const s = sandbox(t);
  for (const text of ['余额查询', '不要记录验证码', 'https://example.invalid/']) await s.post(text, draft);
  assert.equal(s.calls.length, 0);
});

for (const [name, options, ms, text] of [
  ['缺送达回执', { receipt: 'unknown' }, 0, '好的'],
  ['过期', {}, 600000, '好的'],
  ['模型误把否定当确认', {}, 0, '不行，别记'],
  ['模型误把反问当确认', {}, 0, '这就保存了？']
]) test(name + '时不落库', async t => {
  const s = sandbox(t);
  await s.post('拟定', draft, options);
  s.advance(ms);
  await s.post(text, yes);
  assert.equal(s.rows().length, 0);
});

test('切换话题后，孤立的肯定不能直接提交', async t => {
  const s = sandbox(t);
  await s.post('拟定', draft);
  await s.post('天气怎么样', { op: 'chat' });
  await s.post('嗯', yes);
  assert.equal(s.rows().length, 0);
});

test('二次审核拒绝时不写入', async t => {
  const s = sandbox(t, { verify: () => ({ approve: false }) });
  await s.post('拟定', draft);
  await s.post('也许', yes);
  assert.equal(s.rows().length, 0);
});

test('并发重放只能提交一次', async t => {
  const s = sandbox(t);
  await s.post('拟定', draft);
  const results = await Promise.all(Array.from({ length: 12 }, () => s.post('保存', yes)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(s.rows().length, 2);
  assert.equal(s.calls.filter(c => c.kind === 'verify').length, 1);
});

test('第二项写入失败时第一项也回滚', async t => {
  const s = sandbox(t);
  await s.post('拟定', draft);
  s.life.db.exec("CREATE TRIGGER inject BEFORE INSERT ON changes WHEN NEW.id LIKE 'P-%' BEGIN SELECT RAISE(ABORT,'simulated'); END;");
  assert.match(await s.post('保存', yes), /没有提交/);
  assert.equal(s.rows().length, 0);
});

test('未来的事实、无效工具与越界目标均不创建可提交草稿', async t => {
  const s = sandbox(t);
  for (const [i, item] of [{ ...fact, offset: 1 }, { type: 'shell' }, { ...plan, n: 1500 }].entries()) {
    await s.post('拟定' + i, { op: 'draft', items: [item] });
    await s.post('同意' + i, yes);
  }
  assert.equal(s.rows().length, 0);
});

test('同刻任务合并，冷却、播放器、专注和私聊条件独立检查', async t => {
  const s = sandbox(t);
  await s.post('下午安排', { op: 'draft', items: [plan, { ...plan, title: '热身' }] });
  await s.post('保存', yes);
  const now = at + 5 * 3600000;
  const c = coach24(s.life, now, 'demo');
  assert.match(c.text, /慢跑、热身/);
  assert.equal(coach24(s.life, now + 60000, 'demo'), undefined);
  const check = opts => allowed24(s.life, 'demo', now, { ownPrivate: true, person: 'demo', recent: at,
    refused: false, playerProtected: false, activity: [], ...opts },
    { id: 'fake', kind: 'coach', pool: 'task', operation: 'xm-life14:' + c.key });
  assert.equal(check({}), true);
  for (const opts of [{ recent: now - 899999 }, { playerProtected: true }, { playerProtected: undefined },
    { work: true }, { ownPrivate: false }, { refused: true }, { sleep: 'resting' }]) assert.equal(check(opts), false);
  s.life.setSetting('leisure15_focusUntil', now + 1);
  assert.equal(check({}), false);
});
