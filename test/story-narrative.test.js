// Story-quest narrative guard: stories mention skip/goodbye/done/water —
// those mentions are the story, not commands (2026-12-30).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NpcSession } from '../src/npc.js';

const atStory = () => {
  const s = new NpcSession('friend', null);
  s.reply('my name is Dave'); s.reply('done'); // toast -> story
  assert.equal(s.quest.id, 'story');
  return s;
};

test('narrative mentions of skip/next-quest are stored as the story, no -2', () => {
  for (const story of [
    'I had to skip class and hid in a cupboard for two hours',
    'the next quest in my game made me cry in front of everyone',
    'We said goodbye then I hid in the cupboard until closing',
  ]) {
    const s = atStory(); const before = s.affection;
    s.reply(story);
    assert.equal(s.embarrassments.length, 1, story);
    assert.equal(s.ended, false, story);
    assert.ok(s.affection > before, story);
  }
});

test('Chinese story with goodbye mid-sentence does not end the call', () => {
  const s = atStory();
  s.reply('我上次跟朋友说再见的时候把伞落在他车里了，淋了一身雨');
  assert.equal(s.ended, false);
  assert.equal(s.embarrassments.length, 1);
});

test('story containing "done" is stored, not treated as bare completion', () => {
  const s = atStory();
  s.reply('I told everyone I was done and then fell off the stage');
  assert.equal(s.embarrassments.length, 1);
});

test('reported forget-me never deletes the profile', () => {
  for (const line of [
    'my ex told me to forget me and slammed the door in my face',
    "she told me 'forget me' and left",
    'did you just say forget me?',
  ]) {
    const s = atStory();
    s.reply(line);
    assert.equal(s.forgotten, false, line);
  }
  const s = atStory(); s.reply('forget me');
  assert.equal(s.forgotten, true); // genuine request still fires
});

test('genuine commands still work during the story quest', () => {
  let s = atStory(); s.reply('skip');
  assert.equal(s.quest.id, 'guess'); assert.equal(s.embarrassments.length, 0);
  s = atStory(); s.reply('please skip this one, I really do not want to tell a story tonight at all');
  assert.equal(s.quest.id, 'guess'); assert.equal(s.embarrassments.length, 0);
  s = atStory(); s.reply('bye Barry, thanks for tonight');
  assert.equal(s.ended, true);
  s = atStory(); s.reply('再见了，今晚很开心');
  assert.equal(s.ended, true);
  s = atStory(); s.reply('换一个任务吧');
  assert.equal(s.quest.id, 'guess');
  s = atStory(); s.reply("I'm done, I don't want to tell this story anymore");
  assert.equal(s.embarrassments.length, 0); assert.notEqual(s.quest.id, 'story');
});

test('soft-drink orders still work; wanting water in a story is a story', () => {
  let s = atStory(); s.reply('can I get some water please');
  assert.equal(s.drinkLimit, 'soft'); assert.equal(s.quest.id, 'story');
  s = atStory(); s.reply('Water, can I get some?');
  assert.equal(s.drinkLimit, 'soft'); assert.equal(s.quest.id, 'story');
  s = atStory(); s.reply('I wanted water but the waiter brought me soup instead and I drank it');
  assert.equal(s.embarrassments.length, 1); assert.equal(s.drinkLimit, null);
});
