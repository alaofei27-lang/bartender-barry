// Relay protocol guards: setup is latched once per socket (a repeat setup
// farmed affection and revived ended sessions), pre-setup input runs no
// gameplay, DTMF digits are single keypad characters (free text in the
// digit field used to adopt identities / complete quests / delete
// profiles), and the WS upgrade requires exact /ws + a well-formed key.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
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

async function withServer(fn) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-proto-')), 'profiles.json');
  const store = new ProfileStore(file);
  const srv = createServer(store);
  await new Promise(r => srv.listen(0, r));
  try { await fn(srv.address().port, store); } finally { srv.close(); }
}

const affectionOf = (store, from) => Object.values(store.lookup(from).profiles)[0].affection;

test('repeat setup cannot farm affection or revive an ended session', async () => {
  await withServer(async (port, store) => {
    const from = '+14155550199';
    const c = await connect(port);
    c.send({ type: 'setup', from });
    c.send({ type: 'prompt', voicePrompt: 'my name is Du', last: true });
    assert.match((await c.next()).token, /Du/);
    c.send({ type: 'prompt', voicePrompt: 'done', last: true });
    assert.match((await c.next()).token, /Affection up to 65/);
    // The farm: re-setup, re-adopt, done again used to pay +10 a cycle.
    c.send({ type: 'setup', from });
    c.send({ type: 'prompt', voicePrompt: 'my name is Du', last: true });
    assert.match((await c.next()).token, /does not rewrite pages mid-call/);
    assert.equal(affectionOf(store, from), 65);
    // Goodbye, then re-setup with a different number: still last call.
    c.send({ type: 'prompt', voicePrompt: 'goodbye', last: true });
    assert.match((await c.next()).token, /Last call/);
    assert.equal((await c.next()).type, 'end'); // relay end frame follows goodbye
    c.send({ type: 'setup', from: '+14155550200' });
    c.send({ type: 'prompt', voicePrompt: 'done', last: true });
    assert.match((await c.next()).token, /closed the bar/);
    assert.equal((await c.next()).type, 'end');
    assert.equal(affectionOf(store, from), 65);
    assert.equal(store.lookup('+14155550200'), null);
    c.close();
  });
});

test('pre-setup prompt/dtmf run no gameplay and charge nothing', async () => {
  await withServer(async (port, store) => {
    const from = '+14155550199';
    const c = await connect(port);
    c.send({ type: 'prompt', voicePrompt: 'my name is Du', last: true });
    c.send({ type: 'dtmf', digit: '1' });
    c.send({ type: 'setup', from });
    c.send({ type: 'prompt', voicePrompt: 'hello', last: true });
    // First reply on the socket must be the hello answer asking the name:
    // the pre-setup introduction was ignored, not queued or adopted.
    assert.match((await c.next()).token, /Tell me your name|remind Barry your name/);
    assert.equal(store.lookup(from), null);
    c.close();
  });
});

test('DTMF digit is a single keypad character, never voice intent', async () => {
  await withServer(async (port, store) => {
    const from = '+14155550200';
    const c = await connect(port);
    c.send({ type: 'setup', from });
    // Text in the digit field used to adopt, complete and delete.
    c.send({ type: 'dtmf', digit: 'my name is Eve' });
    c.send({ type: 'dtmf', digit: 'done' });
    c.send({ type: 'dtmf', digit: 1 }); // non-string: no coercion
    c.send({ type: 'dtmf', digit: '12' }); // multi-char
    c.send({ type: 'prompt', voicePrompt: 'hello', last: true });
    assert.match((await c.next()).token, /Tell me your name/); // none of the above replied or adopted
    assert.equal(store.lookup(from), null);
    // Adopt for real, then text-digit "forget me" must not delete.
    c.send({ type: 'prompt', voicePrompt: 'my name is Eve', last: true });
    assert.match((await c.next()).token, /Eve/);
    c.send({ type: 'dtmf', digit: 'forget me' });
    c.send({ type: 'dtmf', digit: '1' }); // valid keypad digit still answers
    assert.match((await c.next()).token, /.+/);
    assert.ok(store.lookup(from), 'profile must survive text-digit forget me');
    c.close();
  });
});

function rawUpgrade(port, requestPath, key) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.write(`GET ${requestPath} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
        + (key ? `Sec-WebSocket-Key: ${key}\r\n` : '') + '\r\n');
    });
    let data = '';
    s.on('data', (d) => { data += d; });
    s.on('close', () => resolve(data));
    s.on('error', () => resolve(data));
    setTimeout(() => { s.destroy(); resolve(data); }, 600);
  });
}

test('upgrade requires exact /ws pathname and a well-formed key', async () => {
  await withServer(async (port) => {
    const goodKey = Buffer.alloc(16, 7).toString('base64');
    assert.doesNotMatch(await rawUpgrade(port, '/ws', null), /101/); // missing key
    assert.doesNotMatch(await rawUpgrade(port, '/ws', 'aGVsbG8='), /101/); // 5-byte key
    assert.doesNotMatch(await rawUpgrade(port, '/wsXYZ', goodKey), /101/); // prefix path
    assert.match(await rawUpgrade(port, '/ws?x=1', goodKey), /101/); // query allowed
  });
});
