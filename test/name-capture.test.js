// Name capture: the natural voice answers must confirm identity, and real
// names must never be silently truncated into somebody else's profile.
import { test } from 'node:test';
import assert from 'node:assert';
import { NpcSession, parseName } from '../src/npc.js';

test('bare answer to "tell me your name" confirms; filler/commands do not', () => {
  for (const [line, name] of [['Dave', 'Dave'], ['Dave Smith', 'Dave Smith'],
    ['李雷', '李雷'], ['Will', 'Will'], ['actually, José', 'José']]) {
    const s = new NpcSession(); s.reply(line);
    assert.equal(s.name, name, line);
    assert.equal(s.confirmed, true, line);
  }
  for (const line of ['hello', 'yeah', 'uh', 'done', 'water', 'soft drink',
    'thank you', 'good night', '嗯']) {
    const s = new NpcSession(); s.reply(line);
    assert.equal(s.confirmed, false, line);
    assert.equal(s.name, null, line);
  }
});

test('phone-style intros work; exclamations and third parties do not', () => {
  for (const [line, name] of [['This is Dave.', 'Dave'], ['Mary Jane here', 'Mary Jane'],
    ["name's Dave", 'Dave'], ["No, it's Dave", 'Dave'], ['Hi, this is Mei', 'Mei']]) {
    const s = new NpcSession(); s.reply(line);
    assert.equal(s.name, name, line);
  }
  for (const line of ['this is fun', "it's raining", 'this is my friend Dave',
    'I am tired']) {
    const s = new NpcSession(); s.reply(line);
    assert.equal(s.confirmed, false, line);
  }
  // Mid-story "this is embarrassing" is a story, not an identity switch.
  const s = new NpcSession(); s.reply('my name is Du'); s.reply('done');
  s.reply('I spilled soup on my boss, this is embarrassing');
  assert.equal(s.name, 'Du');
  assert.equal(s.embarrassments.length, 1);
});

test('hyphen/apostrophe/accent names are kept whole, never truncated', () => {
  assert.equal(parseName('my name is Mary-Jane'), 'Mary-Jane');
  assert.equal(parseName('my name is José'), 'José');
  assert.equal(parseName('my name is José'), 'José'); // NFD in, NFC out
  assert.equal(parseName('call me O’Brien'), "O'Brien"); // curly -> straight
  assert.equal(parseName('my name is Jean-Baptiste'), 'Jean-Baptiste');
  assert.equal(parseName('this is Mary–Jane speaking'), 'Mary-Jane');
  // Mary-Jane must not land in Mary's profile on a shared number.
  const saved = { profiles: { mary: { name: 'Mary', affection: 90, questIndex: 0, embarrassments: ['mary story'], calls: 3 } }, lastName: 'Mary' };
  const s = new NpcSession('+1', saved);
  const out = s.reply('my name is Mary-Jane');
  assert.doesNotMatch(out, /mary story/);
  assert.equal(s.calls, 1);
});

test('long names are kept whole; over-limit tokens are rejected, not cut', () => {
  assert.equal(parseName('I am AlexanderTheGreat'), 'AlexanderTheGreat');
  const s = new NpcSession();
  s.reply(`my name is ${'A'.repeat(31)}`);
  assert.equal(s.confirmed, false);
  assert.equal(s.name, null);
});

test('two-word names need a real second token, not sentence leftovers', () => {
  assert.equal(parseName('my name is Mary Jane'), 'Mary Jane');
  assert.equal(parseName('call me Dave from now on please'), 'Dave');
  assert.equal(parseName('call me Dave please'), 'Dave');
});

test('bare words mid-call are conversation, not an identity switch', () => {
  const s = new NpcSession(); s.reply('my name is Du');
  const out = s.reply('Dave');
  assert.equal(s.name, 'Du');
  assert.doesNotMatch(out, /does not rewrite/);
  assert.equal(s.quest.id, 'toast');
});
