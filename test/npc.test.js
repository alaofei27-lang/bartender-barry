import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NpcSession } from '../src/npc.js';
import { ProfileStore, callerKey } from '../src/memory.js';
import { twiml, createServer } from '../src/server.js';

test('npc remembers name and raises affection on quest done', () => {
  const s = new NpcSession();
  assert.match(s.reply('my name is Du'), /Du/);
  const before = s.affection;
  assert.match(s.reply('done'), /Affection/);
  assert.ok(s.affection > before);
});
test('guess quest wins on secret', () => {
  const s = new NpcSession(); s.questIndex = 2; s.reply('my name is Du');
  assert.match(s.reply(String(s.secret)), /mind/);
});
test('twiml has ConversationRelay wss url', () => {
  assert.match(twiml('example.com'), /<ConversationRelay url="wss:\/\/example\.com\/ws"/);
});
test('health endpoint', async () => {
  const srv = createServer(new ProfileStore(path.join(os.tmpdir(), 'barry-health.json')));
  await new Promise(r => srv.listen(0, r));
  const port = srv.address().port;
  const j = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  assert.equal(j.ok, true); srv.close();
});

test('cross-call memory: story stored, recalled only after name confirmed', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-')), 'profiles.json');
  const store = new ProfileStore(file);
  const num = '+14155550123';
  // First call: name, toast done, then tell the embarrassing story.
  const s1 = new NpcSession(num, store.lookup(num));
  assert.match(s1.welcome(), /Tell me your name/);
  s1.reply('my name is Du');
  s1.reply('done'); // toast -> story quest
  const ack = s1.reply('I once tried to juggle bottles and dropped beer on my head');
  assert.match(ack, /black book/);
  assert.equal(store.save(num, s1.profile()), true);
  // Raw number never lands on disk; only its hash.
  assert.ok(!fs.readFileSync(file, 'utf8').includes('4155550123'));
  assert.ok(callerKey(num));

  // Second call from same number: familiar greeting, but no name/story leak
  // until the caller confirms the name (shared-phone guard).
  const store2 = new ProfileStore(file);
  const s2 = new NpcSession(num, store2.lookup(num));
  assert.match(s2.welcome(), /familiar number/);
  assert.doesNotMatch(s2.reply('hello'), /Du|juggle/);
  const recall = s2.reply('my name is Du');
  assert.match(recall, /juggle bottles/);
  assert.equal(s2.calls, 2);

  // A different person on the same phone gets a fresh profile, not Du's.
  const s3 = new NpcSession(num, store2.lookup(num));
  const fresh = s3.reply('my name is Mei');
  assert.doesNotMatch(fresh, /juggle/);
  assert.equal(s3.embarrassments.length, 0);
});

test('anonymous caller gets no persistence', () => {
  assert.equal(callerKey('anonymous'), null);
  const store = new ProfileStore(path.join(os.tmpdir(), 'barry-anon.json'));
  assert.equal(store.lookup('anonymous'), null);
  assert.equal(store.save('anonymous', { name: 'Du' }), false);
});

test('guess secret is not hardcoded and name guard rejects "I am done"', async () => {
  const { NpcSession } = await import('../src/npc.js');
  const s = new NpcSession();
  assert.match(s.reply('I am done'), /tell me your name/);
  assert.equal(s.confirmed, false);
  s.reply('my name is Ada'); s.reply('done'); // toast -> story
  s.reply('I once locked myself out wearing only a towel and a cat watched'); // story -> guess
  const ans = s.reply(String(s.secret));
  assert.match(ans, /You read my mind/);
});
test('forget me deletes only the confirmed profile on a shared number', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-forget-')), 'profiles.json');
  const store = new ProfileStore(file);
  store.save('+8613800000000', { name: 'Du', affection: 80, questIndex: 1, embarrassments: ['cat story'], calls: 2 });
  store.save('+8613800000000', { name: 'Mei', affection: 60, questIndex: 0, embarrassments: [], calls: 1 });
  // Unconfirmed caller cannot erase anything.
  const stranger = new NpcSession('+8613800000000', store.lookup('+8613800000000'));
  stranger.reply('forget me');
  assert.equal(stranger.forgotten, false);
  assert.ok(store.lookup('+8613800000000').profiles.du);
  // Confirmed owner can; the other profile on the number survives.
  const s = new NpcSession('+8613800000000', store.lookup('+8613800000000'));
  s.reply('my name is Du');
  assert.match(s.reply('forget me'), /torn your page/);
  assert.equal(s.profile(), null); // never re-saved after deletion
  assert.equal(store.deleteProfile('+8613800000000', s.name), true);
  const after = new ProfileStore(file).lookup('+8613800000000');
  assert.equal(after.profiles.du, undefined);
  assert.ok(after.profiles.mei);
  assert.equal(after.lastName, 'Mei');
});
test('callerKey: HMAC key changes the hash, same key is stable, anonymous is null', () => {
  const plain = callerKey('+8613800000000', '');
  const keyed = callerKey('+8613800000000', 'test-hmac-key');
  assert.notEqual(plain, keyed); // plain hash of a phone number is enumerable
  assert.equal(keyed, callerKey('+8613800000000', 'test-hmac-key'));
  assert.notEqual(keyed, callerKey('+8613800000000', 'other-key')); // rotating orphans profiles
  assert.equal(callerKey('anonymous', 'test-hmac-key'), null);
  assert.ok(!keyed.includes('13800000000'));
});
