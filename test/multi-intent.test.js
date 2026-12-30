// Multi-intent turns: one spoken breath carrying several intents used to
// execute exactly one (fixed branch priority) and silently drop the rest —
// "forget me, goodbye" deleted but never hung up, "done, goodbye" lost the
// completion, "water please, done" lost the done, "skip, done" and
// "done, skip" both resolved as skip. Compatible intents now each apply
// once (adopt -> soft -> resolution -> forget -> goodbye terminal), skip vs
// done resolves to the later decisive clause, and forget requires identity
// confirmed before the turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NpcSession } from '../src/npc.js';

const fresh = () => { const s = new NpcSession('x', null); s.reply('Dave'); return s; };

test('forget + goodbye deletes AND ends the call', () => {
  const s = fresh();
  const out = s.reply('forget me, goodbye');
  assert.equal(s.forgotten, true); assert.equal(s.ended, true);
  assert.equal(s.profile(), null);
  assert.match(out, /torn your page/); assert.match(out, /Last call/);
  const cn = new NpcSession('x', null); cn.reply('我是小明');
  cn.reply('删掉我的档案，再见');
  assert.equal(cn.forgotten, true); assert.equal(cn.ended, true);
});

test('done / water + goodbye apply before the terminal goodbye', () => {
  const s = fresh();
  s.reply('done, goodbye');
  assert.equal(s.ended, true); assert.equal(s.quest.id, 'story');
  assert.equal(s.profile().affection, 65); // completion not lost
  const s2 = fresh();
  s2.reply('water please, goodbye');
  assert.equal(s2.ended, true); assert.equal(s2.profile().drinkLimit, 'soft');
  const cn = new NpcSession('x', null); cn.reply('我是小明');
  cn.reply('做完了，再见');
  assert.equal(cn.ended, true); assert.equal(cn.profile().affection, 65);
});

test('name adoption composes with soft / done in the same breath', () => {
  const s = new NpcSession('x', null);
  s.reply('I am Dave, water please');
  assert.equal(s.name, 'Dave'); assert.equal(s.drinkLimit, 'soft');
  const s2 = new NpcSession('x', null);
  s2.reply('I am Dave, done');
  assert.equal(s2.quest.id, 'story'); assert.equal(s2.affection, 65);
});

test('soft + done both apply; skip vs done = later decisive clause', () => {
  const s = fresh();
  s.reply('water please, done');
  assert.equal(s.drinkLimit, 'soft'); assert.equal(s.quest.id, 'story');
  assert.equal(s.affection, 70);
  const a = fresh(); a.reply('skip, done');
  assert.equal(a.affection, 65); // done said last: completion, no skip penalty
  const b = fresh(); b.reply('done, skip');
  assert.equal(b.affection, 53); // skip said last
  const cn = new NpcSession('x', null); cn.reply('我是小明');
  cn.reply('我想喝水，做完了');
  assert.equal(cn.drinkLimit, 'soft'); assert.equal(cn.quest.id, 'story');
});

test('forget needs identity confirmed BEFORE the turn', () => {
  const s = new NpcSession('x', null);
  const out = s.reply('I am Dave, forget me, goodbye');
  assert.equal(s.forgotten, false); assert.equal(s.ended, true);
  assert.match(out, /say "forget me" once more/);
  const s2 = new NpcSession('x', null);
  const out2 = s2.reply('forget me, goodbye');
  assert.equal(s2.forgotten, false); assert.equal(s2.ended, true);
  assert.match(out2, /only tear out a page for a confirmed name/);
});

test('guess composes with goodbye; retraction and story guard intact', () => {
  const s = fresh();
  s.reply('done');
  s.reply('a story about a cat and a ladder and rain');
  assert.equal(s.quest.id, 'guess');
  const secret = s.secret;
  const wrong = secret === 3 ? 'four' : 'three';
  const out = s.reply(`${wrong}, goodbye`);
  assert.equal(s.ended, true); assert.equal(s.guessMisses, 1);
  assert.match(out, /guesses left/); assert.match(out, /Last call/);
  const s2 = fresh();
  s2.reply('goodbye, no, skip'); // only goodbye vetoed, skip still applies
  assert.equal(s2.ended, false); assert.equal(s2.quest.id, 'story');
  const s3 = fresh(); s3.reply('done');
  s3.reply('I had to skip class and say goodbye to my dignity that day');
  assert.equal(s3.ended, false); // narrative captured as story, not commands
  assert.equal(s3.embarrassments.length, 1);
});
