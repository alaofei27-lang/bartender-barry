// Done lookalikes: a clause merely containing done/finished/完成了/好了
// used to complete the quest and pay affection — 太好了 (great!), 他完成了
// (he finished), 任务完成了吗 (is it done?), "finished my homework".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NpcSession } from '../src/npc.js';

const fresh = () => { const s = new NpcSession(); s.reply('I am Dave'); return s; };
const stays = (line) => {
  const s = fresh(); const aff = s.affection; s.reply(line);
  assert.equal(s.quest.id, 'toast', line);
  assert.equal(s.affection, aff, line);
};
const completes = (line) => {
  const s = fresh(); s.reply(line);
  assert.equal(s.quest.id, 'story', line);
};

test('Chinese exclamations / calming / hypotheticals are not completion', () => {
  for (const line of ['太好了', '太好了！', '那就好了', '这样就好了', '好了好了', '好啦好啦']) stays(line);
});

test('Chinese almost / future completion is not completion', () => {
  for (const line of ['快好了', '快完成了', '差点完成了', '马上完成了', '等会儿就做完了']) stays(line);
});

test('Chinese third-person and question completion is not the caller finishing', () => {
  for (const line of ['他完成了', '她完成了作业', '你完成了', '任务完成了吗', '完成了吗', '好了没', '我好了吗', '完成了作业', '我完成了作业']) stays(line);
});

test('English idioms, questions, conditionals and third person are not completion', () => {
  for (const line of ['done deal', 'we are done for', 'are we done', 'is it done',
    'when I am done', 'if I am done I will tell you', 'he is done', 'she finished',
    'they are done', 'my friend is done']) stays(line);
});

test('finished with an unrelated object is not quest completion', () => {
  for (const line of ['finished my homework', 'I am finished with my drink', 'finished my homework yesterday']) stays(line);
});

test('genuine completions still complete, clause-scoped guards included', () => {
  for (const line of ['done', "I'm done", 'I did it', 'task complete', 'finished',
    'finished it', 'finished the toast', 'done with this quest', 'all done here',
    '做完了', '搞定了', '我敬完了', '我好了', '好了', '完成了', '任务完成啦',
    '做完了任务', '我们完成了', '太好了，我做完了']) completes(line);
});
