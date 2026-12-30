// Negated intents must not fire as commands. Worst case before the fix:
// "please don't forget me" deleted the caller's stored profile, "don't
// hang up" ended the call, "pass me the water" skipped the quest.
// Negation scope is the clause (GPT + Gemini critique, 2026-12-29).
import { test } from 'node:test';
import assert from 'node:assert';
import { NpcSession } from '../src/npc.js';

function fresh() { const s = new NpcSession(); s.reply('my name is Du'); return s; }
function freshCn() { const s = new NpcSession(); s.reply('我叫小杜'); return s; }

test('negated forget-me never deletes the profile (EN, ZH, reported speech)', () => {
  for (const line of ["please don't forget me", 'never forget me, Barry',
    "you won't forget me, right", 'he said forget me']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.forgotten, false, line);
  }
  for (const line of ['不要忘掉我', '别忘掉我', '别删除我的档案']) {
    const s = freshCn(); s.reply(line);
    assert.equal(s.forgotten, false, line);
  }
  const s = fresh(); s.reply('forget me');
  assert.equal(s.forgotten, true); // the real command still works
});

test('negation scope is the clause, not the whole turn', () => {
  const s = fresh(); s.reply("don't forget me, but goodbye");
  assert.equal(s.forgotten, false); // profile protected
  assert.equal(s.ended, true); // ...and the call still ends
  const s2 = fresh(); s2.reply("don't hang up, I'm done");
  assert.equal(s2.ended, false);
  assert.equal(s2.quest.id, 'story'); // done still completes the toast
});

test('negated goodbye does not end the call; real goodbye does', () => {
  for (const line of ["don't hang up yet", 'this is not goodbye, I just got here',
    'bye the way, nice bar', 'I said goodbye to my cat yesterday']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.ended, false, line);
  }
  const s = freshCn(); s.reply('别挂了，我还没说完');
  assert.equal(s.ended, false);
  const s2 = fresh(); s2.reply('goodbye');
  assert.equal(s2.ended, true);
});

test('negated soft-drink requests do not set the limit; double negation does', () => {
  for (const line of ["I don't want water", 'no water please']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.drinkLimit, null, line);
    assert.equal(s.affection, 55, line); // no +5 for a refusal
  }
  const cn = freshCn(); cn.reply('我不想喝水');
  assert.equal(cn.drinkLimit, null);
  const s = fresh(); s.reply("it's not that I don't want water");
  assert.equal(s.drinkLimit, 'soft'); // double negation = affirmative
  const s2 = fresh(); s2.reply('water please');
  assert.equal(s2.drinkLimit, 'soft');
});

test('"pass" with an object is handing over, not skipping; negated skip holds', () => {
  const s = fresh(); s.reply('pass me the water please');
  assert.equal(s.quest.id, 'toast'); // no skip, no -2
  assert.equal(s.drinkLimit, 'soft'); // it was a water order all along
  const s2 = fresh(); s2.reply('pass the bottle');
  assert.equal(s2.quest.id, 'toast');
  const s3 = fresh(); s3.reply('pass');
  assert.equal(s3.quest.id, 'story'); // bare pass still skips
  const s4 = fresh(); s4.reply('pass on this quest');
  assert.equal(s4.quest.id, 'story');
  for (const line of ['I will never skip this', "I won't skip"]) {
    const sx = fresh(); sx.reply(line);
    assert.equal(sx.quest.id, 'toast', line);
  }
  const cn = freshCn(); cn.reply('我不跳过');
  assert.equal(cn.quest.id, 'toast');
});

test('negated done does not complete the quest; "well done" is a compliment', () => {
  for (const line of ['I am not finished', "it isn't done yet", 'well done, Barry']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.quest.id, 'toast', line);
  }
  const cn = freshCn(); cn.reply('不好了，我把杯子打翻了');
  assert.equal(cn.quest.id, 'toast'); // 不好了 is "oh no", not 好了
  const cn2 = freshCn(); cn2.reply('我好了');
  assert.equal(cn2.quest.id, 'story');
  const s = fresh(); s.reply('done');
  assert.equal(s.quest.id, 'story');
});
