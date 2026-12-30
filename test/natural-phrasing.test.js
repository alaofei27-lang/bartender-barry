// Natural command vocabulary (GPT + Doubao critique, 2026-12-30): the most
// natural voice phrasings were ignored — "my guess is three", "I did it",
// 做完了, "soda please", 给我一杯可乐, 下一个, 我先走了, "good night" —
// so quests stalled and the soft-drink limit never set. Mixer orders (rum
// and coke), negations, homework objects and story narrative must not fire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NpcSession, parseGuess } from '../src/npc.js';

const mk = (questIndex = 0) => {
  const s = new NpcSession(); s.reply('Dave'); s.questIndex = questIndex; return s;
};

test('natural guess phrasings parse, corrections take the last answer', () => {
  assert.deepEqual(parseGuess('my guess is three'), { value: 3 });
  assert.deepEqual(parseGuess('我猜是三'), { value: 3 });
  assert.deepEqual(parseGuess('我觉得是三'), { value: 3 });
  assert.deepEqual(parseGuess('第3个'), { value: 3 });
  assert.deepEqual(parseGuess('maybe three'), { value: 3 });
  assert.deepEqual(parseGuess('不是三，是二'), { value: 2 });
  assert.deepEqual(parseGuess('three, no wait, two'), { value: 2 });
});

test('guess lookalikes stay non-guesses', () => {
  assert.equal(parseGuess('不是三'), null); // rejection, not a guess of 3
  assert.equal(parseGuess('I have 2 friends'), null);
  assert.equal(parseGuess('three players, two left'), null);
});

test('natural done phrasings advance the quest', () => {
  for (const d of ['I did it', 'task complete', '做完了', '搞定了', '我敬完了', '做完了任务']) {
    const s = mk(0); s.reply(d);
    assert.equal(s.questIndex, 1, d);
  }
});

test('done lookalikes do not complete the quest', () => {
  for (const d of ["I didn't do it", 'I did it yesterday', '做完了作业', '还没做完']) {
    const s = mk(0); s.reply(d);
    assert.equal(s.questIndex, 0, d);
  }
});

test('natural soft-drink orders set the limit, mixers and negations do not', () => {
  for (const d of ['soda please', 'can I get a cola', 'juice please',
    '给我一杯可乐', '来杯橙汁', 'no whisky, just water please']) {
    const s = mk(0); s.reply(d);
    assert.equal(s.drinkLimit, 'soft', d);
  }
  for (const d of ['rum and coke please', 'whisky and soda', '给我一杯可乐兑威士忌',
    '不要可乐', '我不喝可乐', '可乐鸡翅', '没有橙汁了']) {
    const s = mk(0); s.reply(d);
    assert.equal(s.drinkLimit, null, d);
  }
});

test('natural skip/goodbye fire, story narrative is still captured', () => {
  for (const d of ['下一个', '下一个任务', 'next please']) {
    const s = mk(0); s.reply(d);
    assert.equal(s.questIndex, 1, d);
  }
  for (const d of ['我先走了', '下次见', '晚安', 'good night', 'see you later']) {
    const s = mk(0); s.reply(d);
    assert.equal(s.ended, true, d);
  }
  const s = mk(1);
  s.reply('晚安之后我把钥匙锁在了门外，只能睡在走廊里');
  assert.equal(s.ended, false);
  assert.equal(s.questIndex, 2); // captured as the story, not a goodbye
  const s2 = mk(1);
  s2.reply('下一个故事是我把生日蛋糕坐扁了，全场都笑了');
  assert.equal(s2.questIndex, 2); // story, not a skip
});
