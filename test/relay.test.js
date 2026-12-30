// End-to-end Conversation Relay simulation over a real websocket:
// setup -> prompt (partial ignored, final answered) -> dtmf -> interrupt ->
// reconnect from same number and confirm cross-call memory survived.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';
import { ProfileStore } from '../src/memory.js';

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const queue = []; const waiters = [];
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (waiters.length) waiters.shift()(msg); else queue.push(msg);
    };
    ws.onerror = reject;
    ws.onopen = () => resolve({
      send: (obj) => ws.send(JSON.stringify(obj)),
      next: () => queue.length ? Promise.resolve(queue.shift())
        : new Promise((r, rej) => { waiters.push(r); setTimeout(() => rej(new Error('ws reply timeout')), 3000); }),
      close: () => ws.close(),
    });
  });
}

test('conversation relay ws: full call + reconnect memory', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-ws-')), 'profiles.json');
  const srv = createServer(new ProfileStore(file));
  await new Promise(r => srv.listen(0, r));
  const port = srv.address().port;
  const from = '+14155550199';
  try {
    const c1 = await connect(port);
    c1.send({ type: 'setup', sessionId: 's1', callSid: 'CA1', from, to: '+14155550000' });
    // Partial transcript must not trigger a reply; final prompt does.
    c1.send({ type: 'prompt', voicePrompt: 'my name is', last: false });
    c1.send({ type: 'prompt', voicePrompt: 'my name is Du', last: true });
    const r1 = await c1.next();
    assert.equal(r1.type, 'text'); assert.equal(r1.last, true);
    assert.match(r1.token, /Du/);
    // DTMF path also answers.
    c1.send({ type: 'dtmf', digit: '1' });
    assert.match((await c1.next()).token, /.+/);
    // Interrupt (barge-in) is a notification only: no reply, socket stays usable.
    c1.send({ type: 'interrupt', utteranceUntilInterrupt: 'wait' });
    c1.send({ type: 'prompt', voicePrompt: 'done', last: true });
    assert.match((await c1.next()).token, /Affection|quest|toast/i);
    c1.close();
    await new Promise(r => setTimeout(r, 50));

    // Reconnect same number: profile persisted on disk, name recall works.
    const c2 = await connect(port);
    c2.send({ type: 'setup', sessionId: 's2', callSid: 'CA2', from, to: '+14155550000' });
    c2.send({ type: 'prompt', voicePrompt: 'my name is Du', last: true });
    assert.match((await c2.next()).token, /Du/);
    c2.close();
    assert.ok(!fs.readFileSync(file, 'utf8').includes('4155550199'), 'raw number must not persist');
  } finally { srv.close(); }
});

test('twiml webhook personalises returning caller without leaking name', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-twiml-')), 'profiles.json');
  const store = new ProfileStore(file);
  const srv = createServer(store);
  await new Promise(r => srv.listen(0, r));
  const port = srv.address().port;
  try {
    const post = (from) => fetch(`http://127.0.0.1:${port}/twiml`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ From: from }).toString(),
    }).then(r => r.text());
    assert.match(await post('+14155550199'), /Tell me your name/);
    store.save('+14155550199', { name: 'Du', affection: 5, calls: 1, embarrassments: [], questIndex: 0, lastName: 'Du' });
    const back = await post('+14155550199');
    assert.match(back, /familiar number/);
    assert.doesNotMatch(back, /Du/);
  } finally { srv.close(); }
});
