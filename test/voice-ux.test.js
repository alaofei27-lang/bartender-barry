// Voice-UX edge cases STT actually produces: spoken numbers, Chinese
// completion words, skipping a quest, and saying goodbye.
import { test } from 'node:test';
import assert from 'node:assert';
import { NpcSession } from '../src/npc.js';

function atGuess() {
  const s = new NpcSession();
  s.reply('my name is Du'); s.reply('done'); // toast -> story
  s.reply('I once fell asleep hugging a cat'); // story -> guess
  assert.equal(s.quest.id, 'guess');
  return s;
}
test('spoken number words count as guesses', () => {
  const s = atGuess(); const words = ['', 'one', 'two', 'three', 'four', 'five'];
  assert.match(s.reply(words[s.secret]), /read my mind/);
  const s2 = atGuess();
  assert.match(s2.reply('我猜' + '一二三四五'[s2.secret - 1]), /read my mind/);
});
test('chinese completion and skip advance the quest', () => {
  const s = new NpcSession(); s.reply('我叫小杜');
  assert.match(s.reply('完成了'), /Beautifully done/);
  assert.equal(s.quest.id, 'story');
  assert.match(s.reply('跳过'), /skip/);
  assert.equal(s.quest.id, 'guess');
});
test('goodbye ends the session, even before name confirmation', () => {
  const s = new NpcSession();
  assert.match(s.reply('goodbye'), /Last call/); assert.equal(s.ended, true);
  const s2 = new NpcSession(); s2.reply('my name is Du');
  assert.match(s2.reply('拜拜'), /Last call/); assert.equal(s2.ended, true);
});

import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createServer } from '../src/server.js';
import { ProfileStore } from '../src/memory.js';
test('ws: goodbye sends farewell text then relay end message', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-bye-')), 'p.json');
  const srv = createServer(new ProfileStore(file));
  await new Promise(r => srv.listen(0, r));
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.address().port}/ws`);
    const got = []; ws.onmessage = e => got.push(JSON.parse(e.data));
    await new Promise(r => ws.onopen = r);
    ws.send(JSON.stringify({ type: 'setup', from: '+14155550199' }));
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'my name is Du', last: true }));
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'goodbye', last: true }));
    await new Promise(r => setTimeout(r, 300));
    assert.equal(got.at(-2).type, 'text'); assert.match(got.at(-2).token, /Last call/);
    assert.equal(got.at(-1).type, 'end');
    ws.close();
  } finally { srv.close(); }
});

import crypto from 'node:crypto';
import { validTwilioSignature } from '../src/server.js';
test('twilio signature validation accepts real, rejects forged', () => {
  const url = 'https://bar.example.com/twiml';
  const params = { From: '+14155550199', To: '+14155550000', CallSid: 'CA1' };
  const sig = crypto.createHmac('sha1', 'test-token')
    .update(url + Object.keys(params).sort().map(k => k + params[k]).join('')).digest('base64');
  assert.equal(validTwilioSignature('test-token', url, params, sig), true);
  assert.equal(validTwilioSignature('test-token', url, params, 'forged'), false);
  assert.equal(validTwilioSignature('', url, params, sig), false);
});

test('ws: global daily turn fuse ends calls past the cap', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-cap-')), 'p.json');
  const srv = createServer(new ProfileStore(file), { dailyTurnCap: 1 });
  await new Promise(r => srv.listen(0, r));
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.address().port}/ws`);
    const got = []; ws.onmessage = e => got.push(JSON.parse(e.data));
    await new Promise(r => ws.onopen = r);
    ws.send(JSON.stringify({ type: 'setup', from: '+14155550199' }));
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'my name is Du', last: true }));
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'done', last: true }));
    await new Promise(r => setTimeout(r, 300));
    assert.equal(got.at(-1).type, 'end');
    assert.match(got.at(-2).token, /out of ice/);
    ws.close();
  } finally { srv.close(); }
});
