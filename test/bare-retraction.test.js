// Bare retractions (Doubao + Kimi critique, 2026-12-30): the panic word
// after a command used to be ignored — "forget me, no" DELETED the
// profile, "goodbye, no" hung up, 删掉我的档案，等一下 deleted. Exact-clause
// retractions now cancel only what fired before them; a leading retraction
// never blocks the command after it, and re-arming still works.
import { test } from 'node:test';
import assert from 'node:assert';
import { NpcSession } from '../src/npc.js';

function fresh() { const s = new NpcSession(); s.reply('my name is Du'); return s; }
function freshCn() { const s = new NpcSession(); s.reply('我叫小杜'); return s; }

test('bare no/wait/stop after forget-me saves the profile', () => {
  for (const line of ['forget me, no', 'forget me, no no no', 'forget me, wait',
    'forget me, hold on', 'forget me, stop', "forget me, don't",
    'delete my profile, nope', 'forget me, I take that back']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.forgotten, false, line);
    assert.equal(s.affection, 55, line);
  }
  for (const line of ['删掉我的档案，等一下', '忘掉我，等等', '删除我的记录，先别', '忘掉我，不用了']) {
    const s = freshCn(); s.reply(line);
    assert.equal(s.forgotten, false, line);
  }
});

test('bare retraction cancels goodbye / skip / done / soft order', () => {
  const s = fresh(); s.reply('goodbye, no'); assert.equal(s.ended, false);
  const cn = freshCn(); cn.reply('再见，等一下'); assert.equal(cn.ended, false);
  const s2 = fresh(); s2.reply('skip, no');
  assert.equal(s2.quest.id, 'toast'); assert.equal(s2.affection, 55);
  const cn2 = freshCn(); cn2.reply('跳过，等等');
  assert.equal(cn2.quest.id, 'toast'); assert.equal(cn2.affection, 55);
  const s3 = fresh(); s3.reply('done, wait'); assert.equal(s3.quest.id, 'toast');
  const s4 = fresh(); s4.reply('water please, no');
  assert.equal(s4.drinkLimit, null); assert.equal(s4.affection, 55);
});

test('trailing retraction without a comma still cancels', () => {
  // Transcripts do not guarantee punctuation at the panic moment.
  for (const line of ['forget me no', 'forget me wait', 'forget me hold on']) {
    const s = fresh(); s.reply(line);
    assert.equal(s.forgotten, false, line);
  }
  const s = fresh(); s.reply('goodbye wait'); assert.equal(s.ended, false);
  const cn = freshCn(); cn.reply('删掉我的档案等一下'); assert.equal(cn.forgotten, false);
  const cn2 = freshCn(); cn2.reply('再见等一下'); assert.equal(cn2.ended, false);
});

test('leading retraction never blocks; re-arming still fires', () => {
  const s = fresh(); s.reply('wait, forget me'); assert.equal(s.forgotten, true);
  const s2 = fresh(); s2.reply('no, goodbye'); assert.equal(s2.ended, true);
  const s3 = fresh(); s3.reply('forget me, no, forget me');
  assert.equal(s3.forgotten, true);
  const s4 = fresh(); s4.reply('goodbye, no, skip');
  assert.equal(s4.ended, false); assert.equal(s4.quest.id, 'story'); // only goodbye vetoed
  const s5 = fresh(); s5.reply('no, water please'); assert.equal(s5.drinkLimit, 'soft');
});

test('near-misses do not retract', () => {
  const s = fresh(); s.reply('no water for me, soft drink please');
  assert.equal(s.drinkLimit, 'soft'); // leading no is part of the order clause
  const s2 = fresh(); s2.reply('water please no sugar');
  assert.equal(s2.drinkLimit, 'soft'); // trailing token is sugar, not a retraction
  const cn = freshCn(); cn.reply('跳过，算了');
  assert.equal(cn.quest.id, 'story'); // 算了 stays ambiguous, never a bare retraction
});
