// Self-corrections within one turn: the last decisive clause wins
// (Gemini + Doubao critique, 2026-12-30). Before the fix the first clause
// fired and the correction was ignored — "forget me, no wait, do not
// forget me" deleted the profile. Reported speech to a third party and
// clause-scoped soft-drink negation are locked here too.
import { test } from 'node:test';
import assert from 'node:assert';
import { NpcSession } from '../src/npc.js';

function fresh() { const s = new NpcSession(); s.reply('my name is Du'); return s; }
function freshCn() { const s = new NpcSession(); s.reply('我叫小杜'); return s; }

test('a correction after forget-me saves the profile; re-arming deletes', () => {
  for (const line of ['forget me, no wait, do not forget me',
    'forget me, never mind', 'delete my profile, actually never mind']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.forgotten, false, line);
    assert.equal(s.affection, 55, line);
  }
  const cn = freshCn(); cn.reply('忘掉我，等一下，不要删');
  assert.equal(cn.forgotten, false);
  const s = fresh(); s.reply('do not forget me, forget me');
  assert.equal(s.forgotten, true); // last clause wins both ways
});

test('reported forget-me to a third party never deletes', () => {
  for (const line of ['I told my ex to forget me and stormed out of the party',
    'I said forget me to my ex and left the bar crying',
    'she yelled forget me and slammed the door']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.forgotten, false, line);
  }
  const cn = freshCn(); cn.reply('我跟我前任说忘掉我，然后哭着离开了酒吧');
  assert.equal(cn.forgotten, false);
});

test('goodbye / skip / done corrections cancel the command', () => {
  const s = fresh(); s.reply('goodbye, no wait, do not hang up');
  assert.equal(s.ended, false);
  const s2 = fresh(); s2.reply('goodbye, never mind');
  assert.equal(s2.ended, false);
  const cn = freshCn(); cn.reply('再见，不对，别挂');
  assert.equal(cn.ended, false);
  const s3 = fresh(); s3.reply('skip this quest, actually no, do not skip');
  assert.equal(s3.quest.id, 'toast');
  assert.equal(s3.affection, 55); // no -2 for a retracted skip
  const s4 = fresh(); s4.reply('I am done, no wait I am not done');
  assert.equal(s4.quest.id, 'toast');
  const s5 = fresh(); s5.reply('never mind, goodbye');
  assert.equal(s5.ended, true); // retraction only cancels what came before
});

test('soft-drink negation is clause-scoped and ordered', () => {
  for (const line of ['I do not want water, I want a soft drink please',
    'no water for me, soft drink please']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.drinkLimit, 'soft', line);
  }
  const cn = freshCn(); cn.reply('不要水，给我饮料');
  assert.equal(cn.drinkLimit, 'soft');
  for (const line of ['water please, I do not want water', 'water please, never mind']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.drinkLimit, null, line);
    assert.equal(s.affection, 55, line); // no +5 for a retracted order
  }
});

test('Chinese soft requests must name a soft object', () => {
  for (const line of ['给我讲个笑话吧', '来一杯啤酒', '要一杯威士忌']) {
    const s = freshCn(); s.reply(line);
    assert.equal(s.drinkLimit, null, line);
  }
  for (const line of ['给我一杯水', '我想喝饮料', '来一杯汽水']) {
    const s = freshCn(); s.reply(line);
    assert.equal(s.drinkLimit, 'soft', line);
  }
});
