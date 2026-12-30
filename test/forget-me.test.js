import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NpcSession } from '../src/npc.js';
import { ProfileStore, callerKey } from '../src/memory.js';

const confirmed = () => {
  const s = new NpcSession('+14155550132', {
    profiles: { dave: { name: 'Dave', affection: 80, questIndex: 0, embarrassments: ['old'], calls: 3 } },
    lastName: 'Dave',
  });
  s.reply('Dave');
  return s;
};

test('natural deletion phrasings (EN+CN) actually forget, not just "forget me"', () => {
  for (const phrase of [
    'please delete my profile', 'forget my data', 'erase my records',
    'remove my account', 'delete everything you have on me',
    "don't remember me", 'stop remembering me',
    '请删掉我的档案', '清除我的记录', '把我的记录删掉', '删除我的所有记录',
    '别记住我', '注销我的账号',
  ]) {
    const s = confirmed();
    s.reply(phrase);
    assert.equal(s.forgotten, true, phrase);
    assert.equal(s.profile(), null, phrase);
  }
});

test('deletion lookalikes never erase: negation, questions, reporting, other objects', () => {
  for (const phrase of [
    "don't delete my profile", "I don't want you to erase my records",
    'how do I delete my profile?', 'what happens if I ask you to forget my data?',
    'she said delete my profile', 'forget me not',
    'delete my message', 'delete my photo', 'forget my password',
    '不要删除我的资料', '他说删除我的资料',
  ]) {
    const s = confirmed();
    s.reply(phrase);
    assert.equal(s.forgotten, false, phrase);
    assert.ok(s.profile(), phrase);
  }
});

test('after forget-me Barry makes no remember promises and stores no story', () => {
  const s = confirmed();
  s.reply('skip'); // story quest
  s.reply('forget me');
  const story = s.reply('I once fell off a chair at a wedding party');
  assert.ok(!story.match(/remember it next time|black book/), story);
  assert.deepEqual(s.embarrassments, []);
  assert.equal(s.profile(), null);
  const bye = s.reply('goodbye');
  assert.ok(!bye.match(/remember everything/), bye);
  assert.match(bye, /keeps nothing/);
});

test('post-forget soft-drink and name lines do not claim anything is written down', () => {
  const s = confirmed();
  s.reply('forget me');
  const water = s.reply('water please');
  assert.match(water, /saves none of it|nothing is written/);
  const water2 = s.reply('water please');
  assert.match(water2, /tonight only|nothing is written/);
  const rename = s.reply('call me Eve');
  assert.ok(!rename.match(/in Barry's book/), rename);
});

test('poisoned profile name never throws on delete and deletion stays flushed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'barry-'));
  const file = path.join(dir, 'profiles.json');
  const k = callerKey('+14155550132');
  fs.writeFileSync(file, JSON.stringify({
    [k]: { profiles: { dave: { name: 'Dave' }, eve: { name: 123 } }, lastName: 'Dave' },
  }));
  const store = new ProfileStore(file);
  assert.equal(store.deleteProfile('+14155550132', 'Dave'), true);
  // lastName must not have become the poisoned 123
  let onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.notEqual(onDisk[k]?.lastName, 123);
  assert.equal(store.deleteProfile('+14155550132', 'Eve'), true);
  onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(onDisk, {});
  // restart: nothing resurrects
  assert.equal(new ProfileStore(file).lookup('+14155550132'), null);
});

test('hand-edited capitalised profile keys are recallable and erasable; bad names never save', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'barry-'));
  const file = path.join(dir, 'profiles.json');
  const k = callerKey('+14155550132');
  fs.writeFileSync(file, JSON.stringify({
    [k]: { profiles: { Dave: { name: 'Dave', affection: 90 } }, lastName: 'Dave' },
  }));
  const store = new ProfileStore(file);
  assert.ok(store.lookup('+14155550132').profiles.dave, 'key normalised to lowercase');
  assert.equal(store.deleteProfile('+14155550132', 'Dave'), true);
  assert.equal(new ProfileStore(file).lookup('+14155550132'), null);
  assert.equal(store.save('+14155550132', { name: 123 }), false);
  assert.equal(store.lookup('+14155550132'), null);
});
