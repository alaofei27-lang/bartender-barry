// Server hardening: bad disk state or poisoned profiles must never crash
// the process or silence a caller (reproduced 2026-12-29: malformed entry
// threw in save() inside the WS handler; questIndex -7 threw in reply()).
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProfileStore, callerKey } from '../src/memory.js';
import { NpcSession } from '../src/npc.js';
import { createServer } from '../src/server.js';

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-hard-')), 'profiles.json');
const FROM = '+14155550123';

test('malformed entry under the real caller key is dropped, save works', () => {
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({ [callerKey(FROM)]: { profiles: null, lastName: 'Dave' } }));
  const store = new ProfileStore(file);
  assert.equal(store.lookup(FROM), null);
  assert.equal(store.save(FROM, { name: 'Dave', affection: 50 }), true);
  assert.equal(store.lookup(FROM).profiles.dave.affection, 50);
});

test('top-level array / scalar JSON does not silently swallow saves', () => {
  for (const raw of ['[]', '"x"', '42', 'null']) {
    const file = tmpFile();
    fs.writeFileSync(file, raw);
    const store = new ProfileStore(file);
    assert.equal(store.save(FROM, { name: 'Dave' }), true);
    assert.equal(new ProfileStore(file).lookup(FROM).profiles.dave.name, 'Dave');
  }
});

test('corrupt JSON is backed up with a timestamp, not overwritten', () => {
  const file = tmpFile();
  fs.writeFileSync(file, '{corrupt');
  const store = new ProfileStore(file);
  store.save(FROM, { name: 'Dave' });
  const backups = fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(path.dirname(file), backups[0]), 'utf8'), '{corrupt');
});

test('flush failure never throws and keeps in-memory state', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'barry-hard-'));
  const store = new ProfileStore(dir); // file path is a directory: writes fail
  assert.equal(store.save(FROM, { name: 'Dave' }), false);
  assert.equal(store.lookup(FROM).profiles.dave.name, 'Dave');
  assert.equal(store.deleteProfile(FROM, 'Dave'), true);
});

test('prototype-chain names cannot pollute or fake a profile', () => {
  const store = new ProfileStore(tmpFile());
  assert.equal(store.save(FROM, { name: '__proto__' }), false);
  assert.equal(store.save(FROM, { name: 'constructor' }), false);
  assert.equal({}.polluted, undefined);
  const sess = new NpcSession(FROM, { profiles: {}, lastName: null });
  assert.match(sess.reply('my name is Constructor'), /Constructor/);
  assert.equal(sess.calls, 1); // treated as a new caller, not Object.prototype
});

test('poisoned profile values are sanitised on adopt, reply never throws', () => {
  const saved = { profiles: { dave: { name: 'Dave', affection: 'lots', questIndex: -7, embarrassments: 'oops', calls: 'many', drinkLimit: 'vodka' } }, lastName: 'Dave' };
  const sess = new NpcSession(FROM, saved);
  const out = sess.reply('my name is Dave');
  assert.match(out, /Dave/);
  assert.equal(sess.affection, 50);
  assert.equal(sess.questIndex, 0);
  assert.deepEqual(sess.embarrassments, []);
  assert.equal(sess.calls, 1);
  assert.equal(sess.drinkLimit, null);
  assert.match(sess.reply('done'), /Affection/);
});

test('/twiml rejects an oversized body with 413 and stays up', async () => {
  const srv = createServer(new ProfileStore(tmpFile()));
  await new Promise((r) => srv.listen(0, r));
  const port = srv.address().port;
  try {
    const big = await fetch(`http://127.0.0.1:${port}/twiml`, { method: 'POST', body: 'x'.repeat(20_000) });
    assert.equal(big.status, 413);
    const ok = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(ok.status, 200);
  } finally { srv.close(); }
});
