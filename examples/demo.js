import assert from 'node:assert/strict';
import { Life } from '../src/life/store.js';
import { dialogue } from '../src/life/dialog24.js';
import { start } from '../src/life/time.js';
import { coach24, allowed24 } from '../src/life/push24.js';

const owner = 'demo';
const life = new Life(owner);
const midnight = start('2027-01-05');
let now = midnight + 11 * 3600000;

// Deterministic fixtures stand in for a model and the host's delivery receipt.
const fact = { type: 'fact', title: '检索实验', key: '学习', n: 45 };
const run = { type: 'plan', title: '跑步', key: '运动分钟', n: 20, at: '15:00' };
const replies = [
  { op: 'draft', items: [fact, run] },
  { op: 'draft', items: [{ ...run, at: '16:00' }] },
  { op: 'confirm' }
];
const model = async (kind) => {
  if (kind === 'audit') return { valid: true };
  if (kind === 'verify') return { approve: true };
  assert.equal(kind, 'understand');
  return structuredClone(replies.shift());
};
const talk = dialogue(model, () => now);
async function turn(key, text) {
  now += 1000;
  const reply = await talk(life, owner, { key, time: now, text }, () => true);
  if (reply !== false) {
    console.log('\n我 › ' + text + '\n小满 › ' + reply);
    talk.delivered(owner, key, 'confirmed');
  }
  return reply;
}

try {
  console.log('小满 · 离线回放 ｜ 合成输入、模拟模型和回执，业务逻辑实际运行');
  await turn('a', '上午做了45分钟检索实验，下午三点提醒我跑步20分钟。');
  await turn('b', '跑步改到四点吧。');
  assert.equal(life.rows(now).length, 0);
  await turn('c', '就按这个来。');
  assert.equal(await turn('c', '就按这个来。'), false);
  assert.deepEqual(life.rows(now).map(r => [r.kind, r.n ?? r.target]), [['fact', 45], ['plan', 20]]);
  console.log('\n重放同一条确认 → 仍为 1 条成果、1 条计划');
  const t = midnight + 16 * 3600000;
  assert.equal(coach24(life, t - 3600000, owner), undefined);
  const candidate = coach24(life, t, owner);
  const task = { id: 'preview', pool: 'task', kind: 'coach', operation: 'xm-life14:' + candidate.key };
  const check = playerProtected => allowed24(life, owner, t, {
    ownPrivate: true, person: owner, recent: now, refused: false, playerProtected, activity: []
  }, task);
  assert.equal(check(true), false);
  assert.equal(check(undefined), false);
  assert.equal(check(false), true);
  console.log('16:00 · 播放器受保护或状态未知 → 跳过');
  console.log('16:00 · 另一种情境，允许打扰 → 候选文案 ' + candidate.text);
  console.log('模拟结束，未发送消息。');
} finally {
  life.close();
}
