// Round guards: the guess quest cannot be brute-forced by counting 1-5
// (three misses ends the round), and the same caller number in different
// formats (+1..., 1..., 001...) maps to one profile key, with legacy
// pre-normalisation keys migrated on save and erased on forget-me.
import { test } from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NpcSession } from '../src/npc.js';
import { ProfileStore, callerKey, normaliseCaller } from '../src/memory.js';

const toGuess = () => {
  const s = new NpcSession('+14155550199');
  s.reply('my name is Alice');
  s.reply('done');
  s.reply('I once fell asleep hugging a cat');
  assert.equal(s.quest.id, 'guess');
  return s;
};

test('guess quest: counting 1-5 no longer guarantees a win', () => {
  const s = toGuess();
  s.secret = 5;
  const before = s.affection;
  assert.match(s.reply('1'), /2 guesses left/);
  assert.match(s.reply('2'), /1 guess left/);
  const out = s.reply('3');
  assert.match(out, /Three misses/);
  assert.match(out, /number was Five/, 'answer revealed, not paid as a win');
  assert.equal(s.quest.id, 'toast', 'round ends and quest advances');
  assert.equal(s.affection, before - 15, 'three misses at -5, no +15 win bonus');
});

test('guess quest: out-of-range guesses do not count as misses', () => {
  const s = toGuess();
  s.secret = 4;
  s.reply('9');
  s.reply('fifteen');
  assert.equal(s.guessMisses, 0);
  assert.match(s.reply('4'), /read my mind/);
});

test('guess quest: misses reset on a fresh round however it is reached', () => {
  const s = toGuess();
  s.secret = 5;
  s.reply('1'); s.reply('2');
  assert.equal(s.guessMisses, 2);
  s.reply('skip'); // guess -> toast
  s.reply('done'); // toast -> story
  s.reply('I once waved at a stranger who was not waving at me'); // story -> guess
  assert.equal(s.quest.id, 'guess');
  assert.equal(s.guessMisses, 0, 'abandoned-round misses do not carry over');
});

test('caller number formats normalise to one key', () => {
  const k = callerKey('+14155550132', 'test-key');
  assert.equal(callerKey('14155550132', 'test-key'), k);
  assert.equal(callerKey('+1 415-555-0132', 'test-key'), k);
  assert.equal(callerKey('0014155550132', 'test-key'), k);
  assert.equal(callerKey('01114155550132', 'test-key'), k);
  // No country code is a different (unknown-country) number, never merged.
  assert.notEqual(callerKey('4155550132', 'test-key'), k);
  assert.equal(normaliseCaller('anonymous'), null);
  assert.equal(callerKey('anonymous', 'test-key'), null);
});

const legacyKey = (material) =>
  crypto.createHash('sha256').update(material).digest('hex').slice(0, 32);

test('legacy alias profile is found, migrated on save, erased on forget-me', () => {
  delete process.env.MEMORY_HMAC_KEY; // legacyKey() below is the plain-hash form
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'barry-legacy-')), 'profiles.json');
  const profile = { name: 'Alice', affection: 70, questIndex: 1, drinkLimit: null, embarrassments: ['cat story'], calls: 2 };
  // Written by the old code for caller "+14155550132": hashed "+digits".
  fs.writeFileSync(file, JSON.stringify({
    [legacyKey('+14155550132')]: { profiles: { alice: profile }, lastName: 'Alice' },
  }));
  const store = new ProfileStore(file);
  assert.equal(store.lookup('0014155550132')?.lastName, 'Alice', 'alias found from another format');
  store.save('+14155550132', { ...profile, affection: 75 });
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(data), [callerKey('+14155550132')], 'exactly one key after migration');
  assert.equal(data[callerKey('+14155550132')].profiles.alice.affection, 75);

  // Forget-me must clear alias copies too, or the profile resurrects.
  fs.writeFileSync(file, JSON.stringify({
    [callerKey('+14155550132')]: { profiles: { alice: profile }, lastName: 'Alice' },
    [legacyKey('0014155550132')]: { profiles: { alice: profile }, lastName: 'Alice' },
  }));
  const store2 = new ProfileStore(file);
  assert.equal(store2.deleteProfile('+14155550132', 'Alice'), true);
  assert.equal(store2.lookup('+14155550132'), null);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {}, 'no alias copy left behind');
});
