// Session lifecycle guards: soft-drink affection pays once ever, explicit
// intents are not captured as story-quest embarrassments, nothing mutates
// after goodbye, and DTMF obeys the same caps as voice prompts.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NpcSession } from '../src/npc.js';
import { createServer } from '../src/server.js';
import { ProfileStore } from '../src/memory.js';

const named = (name = 'Alice', saved = null) => {
  const s = new NpcSession('+14155550199', saved);
  s.reply(`my name is ${name}`);
  return s;
};
const toStory = (s) => { s.reply('done'); assert.equal(s.quest.id, 'story'); return s; };

test('soft drink pays once ever: no same-call farm, no cross-call farm', () => {
  const s = named();
  const start = s.affection;
  for (let i = 0; i < 9; i++) s.reply('water');
  assert.equal(s.affection, start + 5, 'nine waters pay exactly once');
  assert.equal(s.drinkLimit, 'soft');
  // Next call, saved profile already soft: ordering again pays nothing.
  const saved = { profiles: { alice: { name: 'Alice', affection: s.affection, questIndex: 0, drinkLimit: 'soft', embarrassments: [], calls: 1 } }, lastName: 'Alice' };
  const s2 = named('Alice', saved);
  const before = s2.affection;
  s2.reply('could I get some water please');
  assert.equal(s2.affection, before);
});

test('story quest: drink orders and rename attempts are intents, not embarrassments', () => {
  for (const line of ['I would like some water please', 'water please, Barry', '我想喝水，给我一杯饮料']) {
    const s = toStory(named('Bob'));
    s.reply(line);
    assert.deepEqual(s.embarrassments, [], `not captured: ${line}`);
    assert.equal(s.quest.id, 'story', 'quest does not advance on an order');
    assert.equal(s.drinkLimit, 'soft');
  }
  const s = toStory(named('Carol'));
  const out = s.reply('call me Dave from now on please');
  assert.equal(s.name, 'Carol', 'identity locked mid-call');
  assert.deepEqual(s.embarrassments, []);
  assert.equal(s.quest.id, 'story');
  assert.match(out, /Carol/);
});

test('story quest still captures a real story that merely mentions water', () => {
  const s = toStory(named('Bob'));
  s.reply('once I spilled water all over my boss at the company dinner');
  assert.equal(s.embarrassments.length, 1);
  assert.equal(s.quest.id, 'guess');
  assert.equal(s.drinkLimit, null, 'a spilled-water story is not a drink order');
});

test('after goodbye nothing mutates: done, water, digits, stories all inert', () => {
  const s = named();
  s.reply('goodbye');
  assert.equal(s.ended, true);
  const snapshot = JSON.stringify(s.profile());
  for (const line of ['done', 'water', '3', 'a very long embarrassing story about a cat']) {
    assert.match(s.reply(line), /Last call/);
  }
  assert.equal(JSON.stringify(s.profile()), snapshot, 'profile byte-identical after post-goodbye input');
  assert.deepEqual(s.embarrassments, []);
});

test('dtmf counts toward the daily cap like voice prompts', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-dtmf-')), 'profiles.json');
  const srv = createServer(new ProfileStore(file), { dailyTurnCap: 2 });
  await new Promise(r => srv.listen(0, r));
  const port = srv.address().port;
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const queue = []; const waiters = [];
    ws.onmessage = (e) => { const m = JSON.parse(e.data); waiters.length ? waiters.shift()(m) : queue.push(m); };
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const next = () => queue.length ? Promise.resolve(queue.shift())
      : new Promise((res, rej) => { waiters.push(res); setTimeout(() => rej(new Error('ws timeout')), 3000); });
    ws.send(JSON.stringify({ type: 'setup', from: '+14155550199' }));
    ws.send(JSON.stringify({ type: 'dtmf', digit: '1' }));
    assert.equal((await next()).type, 'text');
    ws.send(JSON.stringify({ type: 'dtmf', digit: '2' }));
    assert.equal((await next()).type, 'text');
    ws.send(JSON.stringify({ type: 'dtmf', digit: '3' }));
    const capped = await next();
    assert.match(capped.token, /out of ice/);
    const end = await next();
    assert.equal(end.type, 'end');
    assert.match(end.handoffData, /daily_cap/);
    ws.close();
  } finally { srv.close(); }
});
