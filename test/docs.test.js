import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(join(root, name), 'utf8');

test('docs match shipped state: test count, HMAC, guardrail, honest status', () => {
  // Count real tests in sibling files; this file contributes exactly one.
  let total = 1;
  for (const file of readdirSync(join(root, 'test'))) {
    if (!file.endsWith('.test.js') || file === 'docs.test.js') continue;
    total += (read(join('test', file)).match(/\btest\s*\(/g) || []).length;
  }
  const readme = read('README.md');
  const submission = read('SUBMISSION.md');
  assert.ok(readme.includes(`tests (${total})`), `README must state (${total}) tests`);
  assert.ok(
    submission.includes(`${total} automated tests`),
    `SUBMISSION must state ${total} automated tests`,
  );
  for (const doc of [readme, submission]) {
    assert.ok(doc.includes('HMAC-SHA256'), 'caller keying is HMAC, not a plain hash');
    assert.ok(doc.includes('validateRewrite'), 'LLM rewrite guardrail must be documented');
    assert.ok(doc.includes('not yet verified'), 'real-phone status must stay honest');
    assert.ok(
      doc.includes('not\n  identity authentication') ||
        doc.includes('not identity authentication'),
      'name confirmation must not be sold as identity authentication',
    );
    assert.ok(!doc.includes('truncated SHA-256'), 'stale plain-hash wording');
    assert.ok(!doc.includes('15 automated tests'), 'stale test count');
  }
  assert.ok(readme.includes('2027-01-26 09:00 Beijing'), 'deadline in Beijing time');
  assert.ok(submission.includes('forget'), 'forget-me boundary documented');
  assert.ok(submission.includes('1500-turn'), 'daily fuse threshold documented');
  assert.ok(submission.includes('80-turn'), 'per-call cap documented');
});
