import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NpcSession } from '../src/npc.js';

const confirmed = (questIndex = 0) => {
  const s = new NpcSession('+14155550132', {
    profiles: { dave: { name: 'Dave', affection: 80, questIndex, embarrassments: ['old'], calls: 3 } },
    lastName: 'Dave',
  });
  s.reply('Dave');
  return s;
};

test('natural deletion phrasings forget, not only the magic phrase', () => {
  for (const phrase of [
    'please forget about me', 'erase my memories', 'forget everything about me',
    'wipe my memory', 'forget my name', 'please delete me',
    'remove me from your book', 'delete my story', '把我删掉', '清除我的记忆',
  ]) {
    const s = confirmed();
    s.reply(phrase);
    assert.equal(s.forgotten, true, phrase);
    assert.equal(s.profile(), null, phrase);
  }
});

test('deletion lookalikes do not erase the profile', () => {
  for (const phrase of [
    "don't forget about me", 'she said forget about me and left',
    'delete me from the group chat', 'remove me from the team list',
    'I forgot my name at the party once', 'never delete me',
  ]) {
    const s = confirmed();
    s.reply(phrase);
    assert.equal(s.forgotten, false, phrase);
  }
});

test('natural skip phrasings advance the quest', () => {
  for (const phrase of [
    'next one please', 'next round', 'another quest please',
    'give me a different quest', "let's move on",
  ]) {
    const s = confirmed();
    const before = s.questIndex;
    s.reply(phrase);
    assert.equal(s.questIndex, before + 1, phrase);
  }
});

test('skip lookalikes and story narration do not skip', () => {
  const s = confirmed();
  s.reply('the next one is going to be hard');
  assert.equal(s.questIndex, 0);
  // During the story quest, long narration mentioning moving on is the
  // story, not a skip command.
  const story = confirmed(1);
  story.reply('and then we had to move on to the next bar because I spilled everything');
  assert.equal(story.questIndex, 2); // story captured, advanced once
  assert.equal(story.embarrassments.length, 2);
  // But a short anchored skip during the story quest is a command.
  const skipStory = confirmed(1);
  skipStory.reply('another quest please');
  assert.equal(skipStory.questIndex, 2);
  assert.equal(skipStory.embarrassments.length, 1); // nothing stored
});
