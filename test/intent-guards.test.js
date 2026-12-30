// Intent-parsing guards: STT sentences must not be misread as greetings,
// names, guesses or completions, and affection must not be farmable.
import { test } from 'node:test';
import assert from 'node:assert';
import { NpcSession, parseGuess } from '../src/npc.js';

function atGuess() {
  const s = new NpcSession();
  s.reply('my name is Du'); s.reply('done');
  s.reply('I once fell asleep hugging a cat');
  assert.equal(s.quest.id, 'guess');
  return s;
}

test('greeting regex does not match "this": no quest leak before name', () => {
  const s = new NpcSession();
  const out = s.reply('this game is fun');
  assert.match(out, /tell me your name/);
  assert.doesNotMatch(out, /Quest:/);
  assert.equal(s.confirmed, false);
});

test('greeting+command combos stay locked until name confirmed', () => {
  for (const line of ['hello done', 'hi, skip this', 'hello, soft drink please']) {
    const s = new NpcSession();
    const out = s.reply(line);
    assert.doesNotMatch(out, /Quest:/, line);
    assert.equal(s.questIndex, 0, line);
    assert.equal(s.affection, 50, line);
  }
});

test('sentences are not names; real introductions still work', () => {
  for (const line of ['I am going to tell you a story', "I'm not sure what to do",
    "I'm actually calling about the party", 'I am a friend of Mei', '我是来交任务的',
    '别叫我小明']) {
    const s = new NpcSession();
    s.reply(line);
    assert.equal(s.confirmed, false, line);
    assert.equal(s.name, null, line);
  }
  const a = new NpcSession(); a.reply('call me Du'); assert.equal(a.name, 'Du');
  const b = new NpcSession(); b.reply('叫我阿明'); assert.equal(b.name, '阿明');
  const c = new NpcSession(); c.reply('hi，我叫小明'); assert.equal(c.name, '小明');
});

test('guess quest: incidental digits are not guesses, bare numbers are', () => {
  const s = atGuess();
  const before = s.affection;
  assert.doesNotMatch(s.reply('I have 2 friends here'), /Nope|mind/);
  assert.equal(s.affection, before); // no penalty for not guessing
  assert.equal(parseGuess('我猜两个').value, 2);
  assert.equal(parseGuess('is it three?').value, 3);
  assert.equal(parseGuess('我有两个朋友'), null);
  const s2 = atGuess();
  assert.match(s2.reply('我猜' + '一两三四五'[s2.secret - 1]), /read my mind/);
});

test('out-of-range guess is answered, not penalised', () => {
  const s = atGuess();
  const before = s.affection;
  assert.match(s.reply('fifteen'), /between one and five/);
  assert.match(s.reply('二十'), /between one and five/);
  assert.equal(s.affection, before);
  assert.equal(s.quest.id, 'guess');
});

test('affection pays once per quest per call: done/done/skip cannot farm', () => {
  const s = new NpcSession(); s.reply('my name is Du');
  for (let i = 0; i < 6; i++) { s.reply('done'); s.reply('done'); s.reply('skip'); }
  // toast +10 and story +10 once each, six skips -2 each, starting 55.
  assert.equal(s.affection, 55 + 10 + 10 - 12);
  const s2 = new NpcSession(); s2.reply('my name is Du');
  s2.reply('done');
  s2.reply('skip'); // story -> guess
  s2.reply('skip'); // guess -> toast again
  assert.match(s2.reply('done'), /already paid/);
});

test('negated commands do not fire: 别跳过 / not done / 还没做完', () => {
  const s = new NpcSession(); s.reply('my name is Du');
  s.reply('别跳过这个任务');
  assert.equal(s.quest.id, 'toast');
  s.reply('I am not done yet');
  assert.equal(s.quest.id, 'toast');
  const s2 = new NpcSession(); s2.reply('我叫小杜');
  s2.reply('还没做完呢');
  assert.equal(s2.quest.id, 'toast');
});
