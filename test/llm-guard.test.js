import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRewrite, numbersIn } from '../src/llm.js';

test('faithful rephrase passes, incl. number-word and CJK forms', () => {
  assert.ok(validateRewrite('Du, guess a number from 1 to 5.', 'Du, pick a number between one and five, friend.', 'Du'));
  assert.ok(validateRewrite('That is 3 coins, Du.', 'Du, that will be 三 coins.', 'Du'));
  assert.ok(validateRewrite('No tab for you yet.', "Not yet — no tab for you.", null));
});

test('changed, dropped, or invented numbers are rejected', () => {
  assert.equal(validateRewrite('The secret was 3.', 'The secret was 4.', null), null);
  assert.equal(validateRewrite('The secret was 3.', 'The secret was three... plus 10 bonus coins!', null), null);
  assert.equal(validateRewrite('You have 2 tries left.', 'You have tries left.', null), null);
  // Full-width / word-form smuggling of a new number is still caught.
  assert.equal(validateRewrite('Welcome in.', 'Welcome in, table ５ is yours.', null), null);
  assert.equal(validateRewrite('Welcome in.', 'Welcome in, seven is lucky tonight.', null), null);
});

test('name dropped or negation flipped is rejected', () => {
  assert.equal(validateRewrite('Du, your usual?', 'Your usual, friend?', 'Du'), null);
  assert.equal(validateRewrite("You can't open a tab yet.", 'You can open a tab now!', null), null);
});

test('markdown, URLs, and monologues are rejected; empty too', () => {
  assert.equal(validateRewrite('Welcome.', '**Welcome** to the bar.', null), null);
  assert.equal(validateRewrite('Welcome.', 'Welcome! See https://example.com', null), null);
  assert.equal(validateRewrite('Welcome.', 'Welcome. ' + 'blah '.repeat(80), null), null);
  assert.equal(validateRewrite('Welcome.', '   ', null), null);
  assert.equal(validateRewrite('Welcome.', null, null), null);
});

test('numbersIn normalises digit, word, full-width, and CJK forms', () => {
  assert.deepEqual(numbersIn('1 to 5'), [1, 5]);
  assert.deepEqual(numbersIn('one to five'), [1, 5]);
  assert.deepEqual(numbersIn('一到五'), [1, 5]);
  assert.deepEqual(numbersIn('table ５'), [5]);
  assert.deepEqual(numbersIn('no numbers here'), []);
});
