// Bartender Barry — voice-first NPC state machine (memory / quests / affection)
// Cross-call memory is double-bound: a returning number alone proves nothing
// (shared/forwarded phones), so Barry asks for the name first and only then
// recalls that person's embarrassments and affection.
export const PERSONA_PROMPT = `You are Bartender Barry, the Toastmaster of Chaos: a voice-first game NPC who hosts a drinking-table party game over a phone call.
Rules: reply in the caller's language (English or Chinese), max 2 short spoken sentences, never mention being an AI model.
You remember the player's name, drink limit and past embarrassments; use them as friendly callbacks, never as mockery.
You hand out one party quest at a time (toast a neighbour, tell a 10-second story, guess a number 1-5).
Affection 0-100: high affection = you cover for the player and hand them easy quests; low = you turn professionally cool and brief, never hostile. Never encourage unsafe drinking; always offer a soft-drink option.`;

// Word boundaries matter: /hi/ matches "this", which used to leak the quest
// to unconfirmed callers and hijack ordinary sentences as greetings.
const GREETING = /\b(hello|hi|hey)\b|你好|喂/;
// "I am going/not/actually/a ..." is a sentence, not a name. Anything captured
// here would otherwise be persisted as the player's name across calls.
const NON_NAMES = new Set(('done finished happy sorry here ready good fine ok okay going gonna not just so very ' +
  'really back still also now then actually a an the calling looking trying about to for with ' +
  // "this is fun / it's raining / I am tired" are exclamations, not intros;
  // "this is my friend Dave" must not capture "my" as the caller either.
  'fun great awesome cool amazing bad nice raining time over me my his her their your ' +
  'tired hungry thirsty drunk sober busy late early lost confused sure').split(' '));
// Bare answers to "tell me your name" are names only if they are not filler
// or a command word: "Dave" confirms, "yeah"/"water"/"done" never do.
// Real names that look like words (Will, May) stay allowed.
const BARE_NON_NAMES = new Set([...NON_NAMES,
  ...('hello hi hey yeah yes no uh um hmm thanks thank please water soft drink skip pass ' +
    'goodbye bye forget next quest story toast guess hang up night').split(' '),
  '嗯', '啊', '哦', '好', '行', '对']);
// A second name token is taken only when it cannot be the rest of the
// sentence: "Mary Jane" yes, "Dave from now on" / "Dave speaking" no.
const SECOND_NON_NAMES = new Set(('speaking calling here from and please today now then ' +
  'the a an to for with').split(' '));
const NAME_TOKEN = String.raw`[\p{L}\p{M}]+(?:['-][\p{L}\p{M}]+)*`;
const CJK = /[\u4e00-\u9fa5]/;
// Name capture (Kimi + Qwen critique, 2026-12-30): the old [A-Za-z CJK]{1,12}
// capture rejected the most natural voice answer (bare "Dave"), "This is
// Dave" and "Dave here", and silently truncated Mary-Jane -> Mary, José ->
// Jos, O'Brien -> O, so different people on a shared number collided into
// one profile. Now: Unicode tokens with internal hyphen/apostrophe, NFC +
// curly-apostrophe/en-dash normalisation so the same name keys the same
// profile every call, an explicit 30-char token limit that REJECTS instead
// of truncating, and bare/X-here answers only before confirmation (a bare
// word mid-call is conversation, not an identity switch).
export function parseName(input = '', { bare = false } = {}) {
  const s = String(input).normalize('NFC').replace(/’/g, "'").replace(/[–—]/g, '-');
  if (NAME_NEGATION.test(s)) return null;
  const valid = (tok) => tok && tok.length <= 30
    && !NON_NAMES.has(tok.toLowerCase()) && !CN_NON_NAME.test(tok);
  const join = (a, b) => {
    if (!valid(a)) return null;
    if (b && !CJK.test(a) && !CJK.test(b) && valid(b)
        && !SECOND_NON_NAMES.has(b.toLowerCase())) return `${a} ${b}`;
    return a;
  };
  // "this is / it's" only introduce at the start of the turn: mid-story
  // "…this is embarrassing" is a story, not an identity switch.
  const intro = s.match(new RegExp(
    String.raw`(?:my name is|name's|call me|i am|i'm|我名字叫|我叫|叫我|我是)\s*(${NAME_TOKEN})(?:\s+(${NAME_TOKEN}))?`, 'iu'))
    || s.match(new RegExp(
      String.raw`^\s*(?:hi|hello|hey|no|actually|well|sorry)?[,!. ]*(?:this is|it's|it is)\s+(${NAME_TOKEN})(?:\s+(${NAME_TOKEN}))?`, 'iu'));
  if (intro) {
    // A digit glued to the capture ("Dave2") means we would be truncating.
    const rest = s.slice(intro.index + intro[0].length);
    if (/^[\p{L}\p{N}]/u.test(rest) && !intro[2]) return null;
    return join(intro[1], intro[2]);
  }
  if (!bare) return null;
  const stripped = s.trim().replace(/[.!。！]+$/, '')
    .replace(/^(no|actually|well|sorry)[,\s]+/i, '');
  const here = stripped.match(new RegExp(
    String.raw`^(${NAME_TOKEN})(?:\s+(${NAME_TOKEN}))?\s+here$`, 'iu'));
  if (here) return join(here[1], here[2]);
  const bareMatch = stripped.match(new RegExp(
    String.raw`^(${NAME_TOKEN})(?:\s+(${NAME_TOKEN}))?$`, 'iu'));
  if (!bareMatch) return null;
  const [a, b] = [bareMatch[1], bareMatch[2]];
  if (BARE_NON_NAMES.has(a.toLowerCase()) || (b && BARE_NON_NAMES.has(b.toLowerCase()))) return null;
  if (!CJK.test(a) && a.length < 2) return null; // a lone initial is not a name
  return join(a, b);
}
// Chinese captures that are clauses, not names: 我是来交任务的 / 我不是小明 / 别叫我小明.
const CN_NON_NAME = /[的不别要想去来]/;
const NAME_NEGATION = /我不是|别叫我|不要叫我|not my name/;
// A guess is a bare number expression, not any digit that wanders through a
// sentence ("I have 2 friends" is not a guess). Fillers are stripped, then
// the whole remainder must be the number.
export function parseGuess(input = '') {
  // Self-correction: "three, no wait, two" / 不是三，是二 resolve to the
  // LAST decisive segment (same rule as the other intents). Only when a
  // correction marker is present — plain multi-clause speech keeps the
  // whole-remainder rule so "three players, two left" is not a guess.
  const raw = String(input);
  if (/\b(no wait|actually|wait no)\b|不对|不是/.test(raw.toLowerCase())) {
    const segs = raw.split(/[,，;；]|\bbut\b|不对/);
    if (segs.length > 1) {
      let last = null;
      for (const seg of segs) { const g = parseGuess(seg); if (g) last = g; }
      if (last) return last;
    }
  }
  let t = raw.toLowerCase().trim().replace(/[。？！?!.,，]/g, ' ');
  t = t.replace(/\b(my guess is|guess is|i guess|guess|is it|it is|it's|number|answer is|please|i think|maybe|probably|i'd say)\b/g, ' ');
  // 不是三 is a rejection, never a guess of three; strip it before 是.
  t = t.replace(/不是[一二两三四五1-5]/g, ' ');
  t = t.replace(/我猜|我觉得|应该是|可能是|答案是|答案|猜|是/g, ' ');
  t = t.replace(/\s+/g, '').replace(/^第/, '').replace(/(个|吧|号)+$/, '');
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  if (/^[1-5]$/.test(t)) return { value: Number(t) };
  if (words[t]) return { value: words[t] };
  const cn = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5 };
  if (cn[t]) return { value: cn[t] };
  if (/^\d+$/.test(t) || /^(six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)$/.test(t)
      || /^[一二两三四五六七八九十百]+$/.test(t)) return { outOfRange: true };
  return null;
}

// A soft-drink REQUEST, not any mention of water: "once I spilled water on
// my boss" is a story, "could I get some water" is an order. Bare "water"
// counts too (short answer at a noisy table).
// Chinese soft requests must name a soft object: bare 给我/来一杯 used to
// set the soft limit for "给我讲个笑话" and "来一杯啤酒" alike.
// Natural soft-drink vocabulary (GPT + Doubao critique, 2026-12-30): soda/
// cola/coke/juice/lemonade and 可乐/雪碧/橙汁 orders used to be ignored, so
// the drink limit never set. 可乐鸡翅 is a dish, not a drink — guarded.
// An alcohol word in the same clause makes it a mixer order (rum and coke,
// 可乐兑威士忌), handled in the soft-intent loop, not here.
const SOFT_OBJ_EN = String.raw`(?:water|soft drink|soda|cola|coke|juice|lemonade|iced tea)`;
const SOFT_OBJ_CN = String.raw`(?:水|饮料|汽水|果汁|苏打水|茶|可乐(?!鸡)|雪碧|橙汁|柠檬水|气泡水)`;
const SOFT_REQUEST = new RegExp(
  String.raw`^(${SOFT_OBJ_EN}|饮料|汽水|果汁|喝水|可乐|雪碧|橙汁)[.!。！]?$`
  + String.raw`|^${SOFT_OBJ_EN}\b[^.]*\b(can|could) i (get|have)\b`
  + String.raw`|\b(want|like|need|please|give me|get me|can i|could i|i'll have)\b[^.]*\b${SOFT_OBJ_EN}\b`
  + String.raw`|\b${SOFT_OBJ_EN}\b[^.]*\bplease\b`
  + String.raw`|(?:我想喝|想喝|给我|来一杯|要一杯|来杯|要杯|来一瓶|来瓶)(?:一杯|一瓶|杯|瓶|点|些)?${SOFT_OBJ_CN}`);
const ALCOHOL_WORD = /\b(whisky|whiskey|vodka|gin|rum|tequila|beer|wine|bourbon|brandy|cocktail)\b|啤酒|白酒|威士忌|伏特加|红酒|葡萄酒|鸡尾酒/;
const ALCOHOL_NEGATED = /\b(no|not|don't|do not|never)\b[^.]{0,16}\b(whisky|whiskey|vodka|gin|rum|tequila|beer|wine|bourbon|brandy|cocktail)\b|(?:不要|不喝|别给我|没有)(?:啤酒|白酒|威士忌|伏特加|红酒|葡萄酒|鸡尾酒|酒)/;
// Negated intents must not fire as commands — the worst case was
// "please don't forget me" DELETING the caller's profile, and "don't hang
// up" ending the call. Negation scope is the clause, not the whole turn:
// "don't forget me, but goodbye" protects the profile AND ends the call,
// "don't hang up — I'm done" completes the quest without hanging up.
// (GPT + Gemini critique, 2026-12-29: clause scope, reported speech,
// double negation, pass-with-object.)
// A trailing bare retraction with no comma ("forget me no", "goodbye wait",
// 删掉我的档案等一下) is split into its own clause so the retraction rule
// below can cancel the command before it — transcripts do not guarantee
// punctuation at the exact moment a caller panics. Only an exact trailing
// token splits: "no water" (leading) and "water please no sugar" never do.
const TRAILING_RETRACTION = /\s+(no|nope|wait|hold on|hang on)$|(等等|等一下|等下|等一等|慢着|先别|不用了)$/;
const clausesOf = (low) => low.split(/[.!?;,，。；、—]|\bbut\b|但是|不过/)
  .map((c) => c.trim()).filter(Boolean)
  .flatMap((c) => {
    const m = c.match(TRAILING_RETRACTION);
    if (!m || m.index === 0) return [c];
    const head = c.slice(0, m.index).trim();
    return head ? [head, (m[1] || m[2]).trim()] : [c];
  });
// Self-correction: the LAST decisive clause wins (Gemini + Doubao critique,
// 2026-12-30). "forget me, no wait, do not forget me" used to DELETE the
// profile because the first clause fired and the correction was ignored;
// same for goodbye/skip/done. A bare retraction clause ("never mind",
// 撤回) cancels whatever fired before it; a later affirmative re-arms it
// ("don't forget me, forget me" deletes). 算了 is deliberately NOT a bare
// retraction — after 跳过 it can mean "let it go" and reinforce the skip.
// Bare retractions (Doubao + Kimi critique, 2026-12-30): "forget me, no"
// used to DELETE, "goodbye, no" hang up, 删掉我的档案，等一下 delete — the
// panic word after a command was ignored. Exact-clause only, and a
// retraction cancels only what fired BEFORE it: "wait, forget me" still
// deletes and "forget me, no, forget me" re-arms. Bare "actually" is
// deliberately excluded (discourse marker, both critics flagged it) and
// 算了 stays excluded (ambiguous after 跳过, see above).
const RETRACTION = /^(no wait|wait no|actually no|never ?mind|actually never ?mind|cancel that|scratch that|disregard that|ignore that|no( no)*|nope|nah|wait( wait)*|hold on|hold up|hang on|wait a (sec|second|moment)|just a (sec|second|moment)|one (sec|second|moment)|stop|don't|do not|don't do that|not that|take that back|i take that back|i didn't mean that|on second thought|撤回|不对(不对)?|等等|等一下|等下|等一等|等会儿|等我一下|先等等|先等一下|慢着|且慢|停|先别|先不要|不要|不用了|当我没说|我说错了|取消|不是|别这样)$/;
const intentFires = (low, trigger, negated) => intentState(low, trigger, negated).fires;
// Same resolution, plus WHERE the decisive clause landed: when two
// contradictory intents fire in one turn ("skip, done" vs "done, skip")
// the later decisive clause wins, matching the within-intent rule.
const intentState = (low, trigger, negated) => {
  let state = false; let at = -1;
  clausesOf(low).forEach((c, i) => {
    if (RETRACTION.test(c)) { state = false; return; }
    const m = c.match(trigger);
    if (m) { state = !negated.test(c); at = i * 10000 + m.index; }
  });
  return { fires: state, at };
};
// Deletion requests in the caller's own words, not just the magic phrase:
// "delete my profile" / "forget my data" / 请删掉我的档案 used to be ignored
// while the profile kept saving. The object is allowlisted (profile/data/
// records/account) so "delete my message/photo/password" and "forget my
// password" never erase the profile, and questions/reporting ("how do I
// delete my profile?", 他说删除我的资料) are not requests. "Don't remember
// me" / 别记住我 are deletion requests phrased as negations, handled below.
// Natural deletion phrasings (Doubao + Qwen critique, 2027-01-01): "forget
// about me" / "erase my memories" / "please delete me" were ignored while
// the profile kept saving — the worst failure for a privacy command. The
// verb forms are imperative/base only, so past-tense narration ("I forgot
// my name") never matches; "delete me" carries a lookahead so group-chat/
// list/team removal is not profile erasure; "your book" is Barry's own
// established record, so "remove me from your book" is a deletion request.
const FORGET_TRIGGER = /\bforget (about )?me\b|\b(delete|erase|remove|wipe|clear|forget)\s+(all\s+)?(my|the)\s+(profile|data|records?|account|information|info|details|history|memory|memories|name|story|stories)\b|\b(delete|erase|wipe|forget)\s+everything\s+(you have\s+)?(on|about)\s+me\b|\b(delete|erase|remove)\s+me\b(?!\s+from\s+(the|that|this)\s+(group|chat|list|team|game|party)\b)|\b(remove|delete|erase)\s+me\s+from\s+your\s+(book|records?|list)\b|\bstop remembering me\b|忘掉我|忘记我|(删除|删掉|清除|清掉|抹掉|移除|注销)(我的)?(所有|全部)?(记录|档案|资料|数据|信息|个人信息|账号|账户|记忆|名字|故事)|把我的(记录|档案|资料|数据|信息|记忆)(删掉|删除|清除|清掉|抹掉)|把我(删掉|删除|移除)|删掉我|删除我/;
// Reported speech is not a request: "my ex told me to forget me and slammed
// the door" deleted the caller's profile (GPT + Doubao critique, 2026-12-30:
// quoted imperatives too — "she told me 'forget me' and left"). Clause scope
// keeps "please forget me, I said" working: the first clause has no reporter.
const FORGET_NEGATED = /\b(don't|do not|never|won't|will not|can't|cannot|no need to|not)\b|\b(told|asked) me\b|\bsaid to me\b|\b(he|she|they|someone) (said|says)\b|\bmy \w+ (said|told|asked)\b|\bdid you (just )?say\b|\bhow (do|can) i\b|\bwhat happens\b|forget me not|\bi (told|asked) (my|him|her|them|the)\b|\bi said\b[^.!?]{0,40}\bto (my|him|her|them)\b|\b(told|asked) (him|her|them)\b|\b(yelled|shouted|screamed|whispered)\b|不要|别|不许|莫|甭|不会|不能|他说|她说|他们说|告诉我|让我|叫我|跟我说|对我说|我告诉|我跟[^，。]{0,8}说|我对[^，。]{0,8}说|怎么(删|删除)|如何(删|删除)/;
const FORGET_AS_NEGATION = /\b(don't|do not|never)\s+remember me\b|别记住我|不要记住我/;
const GOODBYE_TRIGGER = /\b(goodbye|bye|hang up|good night|see you( later| soon)?|i have to go|gotta go)\b|再见|拜拜|挂了|我先走了|先走了|下次见|晚安/;
const GOODBYE_NEGATED = /\b(don't|do not|never|won't|will not|no need to|not|said)\b|别|不要|不许|还没/;
// "pass" skips only bare or "pass on this quest" — "pass me the water" is
// handing something over, not skipping (it used to cost -2 and advance).
// 下一个 skips only bare or 下一个任务 — 下一个故事/下一个人 is narrative.
// Natural skip phrasings (2027-01-01 probe): "next one please" / "another
// quest" / "different quest" / "let's move on" were ignored. Anchored or
// quest-named forms only — "the next one is hard" (narration) and bare
// "move on" mid-sentence do not fire; the story guard still captures
// long narration unless the turn is command-shaped (see below).
const SKIP_TRIGGER = /\b(skip|skipping|next quest)\b|跳过|换一个|换个任务|下一个(?:任务)?(?=$|[，。！？\s吧啦])|^\s*next(\s+please)?\s*$|^\s*(please\s+)?next (one|round)(\s+please)?\s*$|\b(another|a different|different) (quest|round|one)\b|^\s*(let'?s|please)\s+move on(\s+please)?\s*$|\bpass on (this|that|the) (quest|round|turn)\b|\bpass\b(?!\s+(me|us|the|a|an|that|this|it|him|her|them|on)\b)/;
const SKIP_NEGATED = /\b(don't|do not|never|won't|will not|not|ain't|no)\b|别|不要|不会|没想|不/;
// Natural completion phrasings: "I did it" / "task complete" / 做完了 /
// 搞定了 / 我敬完了 used to be ignored and the quest never advanced. The
// Chinese forms must end the clause (or take 任务): 做完了作业 is about
// homework, not this quest. "I did it yesterday" is not this quest either.
// Lookalikes (Gemini + Doubao critique, 2026-12-30): any clause merely
// CONTAINING done/finished/完成了/好了 used to complete the quest —
// 太好了 (great!), 那就好了 (that would be good), 快好了/差点完成了
// (almost), 他完成了 (he finished), 任务完成了吗 (is it done?), 好了好了
// (calm down), "done deal", "finished my homework" all paid affection.
// Now 完成了/好了 must end the clause like 做完了 already did (吗/作业
// tails no longer fire), "finished" needs a quest-shaped object or none,
// and exclamation/almost/third-person/question shapes are negated per
// clause — so "太好了，我做完了" still completes on its second clause.
const DONE_TRIGGER = /\bdone\b|\bfinished\b(?=\s*$|\s+(it|that|this)\b|\s+(the|my|this|that)\s+(task|quest|mission|toast|story|round|turn)\b|\s+with\s+(it|this|that|the\s+(task|quest|mission))\b)|\bi did it\b|\b(task|quest|mission) complete(d)?\b|(?:完成了|完成啦|好了)(?=$|[，。！？\s]|任务|啦|呢|呀|吧)|(?:做完|搞定|敬完|干完|喝完|说完)了(?=$|[，。！？\s]|任务|啦|呢|呀)/;
const DONE_NEGATED = /\b(not|never|haven't|hasn't|isn't|aren't|wasn't|didn't|did not|yesterday|last night|last time)\b|\bdone (deal|for)\b|^(when|if)\b|\b(are|is|was|were) (we|it|you|he|she|they) (done|finished)\b|\b(he|she|they) (is |are |was |were )?(done|finished)\b|\b(my|the) (friend|brother|sister|partner|wife|husband|boss|neighbou?r) (is|was) (done|finished)\b|还没|没有|没完成|未完成|不好|没好|没做完|没搞定|太好了|好了好了|就好了|差点|快(好了|完成了|做完了)|马上(就)?(好了|完成了|做完了)|等会儿|等一下就|(他|她|他们|她们|你|您)(都|已经)?(完成了|好了|做完了|搞定了)/;
const SOFT_NEGATED = new RegExp(
  String.raw`\b(don't|do not|never|won't|not)\b[^.!?]{0,30}\b${SOFT_OBJ_EN}\b`
  + String.raw`|\bno\s+${SOFT_OBJ_EN}\b`
  + String.raw`|不想喝|不要给我|别给我|不想要|不要${SOFT_OBJ_CN}|不喝${SOFT_OBJ_CN}|没有${SOFT_OBJ_CN}`);

const QUESTS = [
  { id: 'toast', text: 'Quest: toast the person on your left and say one nice thing about them. Say done when finished!' },
  { id: 'story', text: 'Quest: tell me a ten-second embarrassing story. Bonus points if it involves a cat.' },
  { id: 'guess', text: 'Quest: I am thinking of a number from one to five. Guess it!' },
];

export class NpcSession {
  // saved: ProfileStore.lookup() result for this number, or null for a new caller.
  constructor(caller = 'friend', saved = null) {
    this.caller = caller;
    this.savedProfiles = saved?.profiles || {};
    this.returning = Boolean(saved?.lastName);
    this.confirmed = false; // name confirmed on THIS call
    this.name = null; this.drinkLimit = null;
    this.affection = 50; this.questIndex = 0; this.embarrassments = []; this.calls = 0;
    this.history = []; this.secret = 1 + Math.floor(Math.random() * 5); this.ended = false;
    this.guessMisses = 0; // wrong in-range guesses this round; 3 misses ends the round
    this.forgotten = false; // caller asked Barry to delete their stored profile
    this.rewarded = new Set(); // quest ids that already paid affection THIS call
  }
  // Affection pays once per quest per call: cycling done/done/skip used to
  // farm 55 -> 98 without playing. Repeats still advance, they just don't pay.
  #gain(questId, points) {
    if (this.rewarded.has(questId)) return 0;
    this.rewarded.add(questId);
    const before = this.affection;
    this.affection = Math.min(100, this.affection + points);
    return this.affection - before;
  }
  // Advance to the next quest; landing on guess always starts a fresh round
  // (new secret, misses reset) however the player got there — skip, done or
  // story — so misses from an abandoned round never carry into the next one.
  #advance() {
    this.questIndex++;
    if (this.quest.id === 'guess') { this.secret = 1 + Math.floor(Math.random() * 5); this.guessMisses = 0; }
  }
  get quest() {
    // Defensive: a poisoned questIndex (-7, NaN, "x") must never index
    // outside QUESTS — that used to throw inside reply() and silence the call.
    const i = Number.isInteger(this.questIndex) ? this.questIndex : 0;
    return QUESTS[((i % QUESTS.length) + QUESTS.length) % QUESTS.length];
  }
  welcome() {
    return this.returning
      ? "Well well, a familiar number rings Barry's bar! Tell me your name, friend, and I'll prove I remember you."
      : "Hello, this is Bartender Barry, your favourite slightly tipsy game host! Tell me your name, and Barry will remember you on your next call!";
  }
  profile() {
    if (this.forgotten || !this.name || !this.confirmed) return null;
    return { name: this.name, affection: this.affection, questIndex: this.questIndex,
      drinkLimit: this.drinkLimit, embarrassments: this.embarrassments.slice(-5), calls: this.calls };
  }
  #adopt(name) {
    // hasOwn, not truthiness: "Constructor"/"toString" pass the name regex
    // and would otherwise "find" Object.prototype members as a profile.
    const key = name.toLowerCase();
    const p = Object.hasOwn(this.savedProfiles, key) ? this.savedProfiles[key] : null;
    this.name = name; this.confirmed = true;
    if (p) {
      // Sanitise every stored field: profiles.json is operator-editable and
      // a poisoned value (affection "lots", questIndex -7, embarrassments
      // "oops") used to throw or NaN-poison the session.
      this.affection = Number.isFinite(p.affection) ? Math.min(100, Math.max(0, p.affection)) : 50;
      this.questIndex = Number.isInteger(p.questIndex) && p.questIndex >= 0 ? p.questIndex : 0;
      this.drinkLimit = p.drinkLimit === 'soft' ? 'soft' : null;
      this.embarrassments = Array.isArray(p.embarrassments)
        ? p.embarrassments.filter((e) => typeof e === 'string').slice(-5) : [];
      this.calls = (Number.isInteger(p.calls) && p.calls >= 0 ? p.calls : 0) + 1;
      const last = this.embarrassments[this.embarrassments.length - 1];
      return last
        ? `${name}! Barry never forgets. Still thinking about this one: "${last}" — let's make a better story tonight.`
        : `${name}, welcome back to my bar! Affection ${this.affection}, right where we left it.`;
    }
    this.calls = 1; this.affection = Math.min(100, this.affection + 5);
    return `Well hello, ${name}! Barry remembers names and embarrassing stories.`;
  }
  // The story itself is the quest completion — and Barry keeps it for next
  // time, unless the caller already tore their page out: then it is heard,
  // not stored, and Barry must not promise to remember it (profile() is
  // null after forget-me, so the promise was false).
  #tellStory(s) {
    if (!this.forgotten) this.embarrassments.push(s.slice(0, 120));
    this.#gain('story', 10); this.#advance();
    return this.forgotten
      ? `Heard${this.name ? ', ' + this.name : ''} — but your page is torn out, so Barry keeps none of it.`
      : `Oh, that one's going in Barry's little black book${this.name ? ', ' + this.name : ''}. I'll remember it next time you call.`;
  }
  reply(input = '') {
    const s = String(input).trim(); const low = s.toLowerCase();
    this.history.push({ role: 'user', content: s });
    let out;
    // Bare answers ("Dave", "Dave here") count only before confirmation.
    const parsedName = parseName(s, { bare: !this.confirmed });
    const nameMatch = parsedName ? [s, parsedName] : null;
    // Guess is resolved lazily (after a same-turn name adoption may load a
    // saved guess quest) and clause-wise as a fallback: "three, goodbye"
    // and "water please, three" used to parse as no guess at all, so the
    // guess was lost even when the other intent was handled.
    const guessOf = () => {
      if (this.quest.id !== 'guess') return null;
      const whole = parseGuess(s);
      if (whole) return whole;
      let found = null;
      for (const c of clausesOf(low)) { const g = parseGuess(c); if (g) found = g; }
      return found;
    };
    // Intent booleans, negation-aware per clause. "bye the way" is STT for
    // "by the way", "well done" is a compliment — neither is a command.
    // Forget follows the same last-decisive-clause rule: a correction after
    // "forget me" must be able to save the profile.
    let forgetIntent = false;
    for (const c of clausesOf(low)) {
      if (RETRACTION.test(c)) { forgetIntent = false; continue; }
      if (FORGET_AS_NEGATION.test(c)) forgetIntent = true;
      else if (FORGET_TRIGGER.test(c)) forgetIntent = !FORGET_NEGATED.test(c);
      // Bare "不要删 / don't delete" has no object for the trigger, but as a
      // correction it must still cancel an earlier "forget me".
      else if (/\b(don't|do not|never) (delete|erase|forget)\b|不要删|别删/.test(c)) forgetIntent = false;
    }
    const goodbyeState = intentState(low.replace(/\bbye the way\b/g, 'by the way'),
      GOODBYE_TRIGGER, GOODBYE_NEGATED);
    const goodbyeIntent = goodbyeState.fires;
    const skipState = intentState(low, SKIP_TRIGGER, SKIP_NEGATED);
    const skipIntent = skipState.fires;
    const doneState = intentState(low.replace(/\bwell done\b/g, 'great job'),
      DONE_TRIGGER, DONE_NEGATED);
    const doneIntent = doneState.fires;
    // Soft negation is clause-scoped and ordered like the other intents:
    // "no water for me, soft drink please" orders the soft drink (the old
    // whole-turn negation vetoed it), "water please, I don't want water"
    // cancels. Double negation resolves affirmative per clause:
    // "it's not that I don't want water".
    let softIntent = false;
    for (const c of clausesOf(low)) {
      if (RETRACTION.test(c)) { softIntent = false; continue; }
      // Mixer order: an un-negated alcohol word in the clause ("rum and
      // coke", 可乐兑威士忌) is a cocktail, not a soft-drink limit. "No
      // whisky, just water" still sets it — the alcohol is negated there.
      const mixer = ALCOHOL_WORD.test(c) && !ALCOHOL_NEGATED.test(c);
      if (!mixer && SOFT_REQUEST.test(c)
          && (!SOFT_NEGATED.test(c) || /\bnot that (i|we) (don't|do not)\b/.test(c))) {
        softIntent = true;
      } else if (SOFT_NEGATED.test(c)
          && new RegExp(String.raw`\b${SOFT_OBJ_EN}\b|${SOFT_OBJ_CN}`).test(c)) {
        softIntent = false;
      }
    }
    // Story-quest narrative guard (GPT + Doubao critique, 2026-12-30): a
    // story is supposed to mention embarrassing things, so narrative-length
    // utterances are captured as the story BEFORE skip/goodbye/done/soft/
    // name-lock can hijack them — "I had to skip class…" used to cost -2 as
    // a skip, a Chinese story with 再见 mid-sentence ended the call, and a
    // story containing "done" was never stored. Genuine commands still win
    // when command-shaped: explicit skip-this, goodbye/bye anchored at the
    // start (with a leave-taking marker when long), an anchored/fronted
    // soft-drink request, short done/skip, "I'm done (telling…)" forms.
    // Forget-me stays first for privacy (reported speech guarded above).
    const commandShaped =
      /\b(skip|pass on)\s+(this|that|it|the\s+(quest|round|story|turn))\b/.test(low)
      || (/^\s*(please\s+)?(next (one|round)|another (quest|round|one)|a different (quest|round|one)|let'?s move on)\b/.test(low) && s.length <= 30)
      || /^(please\s+)?(skip|pass|next quest|done|finished|i did it|task complete)\b/.test(low) && s.length <= 30
      || /^(goodbye|bye|hang up|good night|see you|i have to go|gotta go)\b/.test(low)
        && (s.length <= 45 || /\b(thanks|thank you|tonight|have to go|got to go|see you)\b/.test(low))
      || /^(再见|拜拜|挂了|晚安|下次见|我先走了|先走了)(?!的|时)/.test(s) && s.length <= 16
      || /^(跳过|换一个|换个任务|完成了|好了|做完了|搞定了|敬完了|干完了|下一个)/.test(s) && s.length <= 12
      || new RegExp(String.raw`^(can|could|may) i (get|have)\b[^.]*\b${SOFT_OBJ_EN}\b`).test(low)
      || new RegExp(String.raw`^${SOFT_OBJ_EN}\b[^.]*\b(can|could) i (get|have)\b`).test(low)
      || (softIntent && s.length <= 40)
      || new RegExp(String.raw`^(i would like|i'd like|i want|i need)\b[^.]*\b${SOFT_OBJ_EN}\b`).test(low)
      || /^(i'?m|i am) done\b(?!\s+for\b)/.test(low) || /\bdone telling\b/.test(low)
      || (nameMatch && s.length <= 40);
    const storyNarrative = this.confirmed && this.quest.id === 'story'
      && s.length >= 12 && !commandShaped;
    // Multi-intent turns (GPT + Doubao critique, 2026-12-30): one spoken
    // breath often carries several intents — "done, goodbye", "water
    // please, done", "I am Dave, water please", 删掉我的档案，再见. The old
    // fixed-priority branch chain executed exactly one and silently dropped
    // the rest (worst: "forget me, goodbye" deleted but never hung up, and
    // "done, goodbye" lost the completion). Now, after the resolution pass
    // above (negation/retraction per clause), compatible intents each apply
    // once: adopt -> soft -> quest resolution -> forget -> goodbye terminal
    // at the end of the turn, with one composed reply acking each. Skip vs
    // done are contradictory resolutions: the later decisive clause wins.
    // Forget requires identity confirmed BEFORE this turn — a name claimed
    // in the same breath never authorises deletion (shared-phone guard);
    // the caller is told to say it again. The story-narrative guard still
    // pre-empts resolution, so narration never resolves a quest by accident.
    const confirmedBefore = this.confirmed;
    if (this.ended) {
      // Last call already rung: a stray prompt/DTMF after goodbye must not
      // complete quests, farm affection or write to the black book.
      out = `Last call${this.name ? ', ' + this.name : ''}! Barry has closed the bar. Call again tomorrow.`;
    } else if (storyNarrative && !(forgetIntent && confirmedBefore)) {
      out = `${this.#tellStory(s)} ${this.quest.text}`;
    } else if (!confirmedBefore && !nameMatch && !goodbyeIntent) {
      // No name yet: quests/memory/affection stay locked until identity is
      // confirmed — including "hello done" style greeting+command combos.
      out = GREETING.test(low)
        ? (this.returning
          ? `Hello! A familiar number... remind Barry your name and I'll prove I remember you.`
          : `Hello! This is Bartender Barry, your slightly tipsy game host. Tell me your name, and the games begin!`)
        : `Ha! Barry heard that. But first — tell me your name, so I know whose tab this is.`;
    } else {
      const parts = []; let appendQuest = false;
      const forgetNow = forgetIntent && confirmedBefore;
      if (nameMatch && !confirmedBefore) {
        parts.push(this.#adopt(nameMatch[1])); appendQuest = true;
        if (forgetIntent) {
          parts.push(`Barry never tears out a page on the same breath as a name, ${this.name} — say "forget me" once more if you truly want it gone.`);
        }
      } else if (nameMatch && confirmedBefore && !forgetNow) {
        // Identity is locked for this call (shared-phone guard): "call me
        // Dave" mid-call neither switches profiles nor lands in the black
        // book as a story. Other intents in the turn still apply.
        parts.push(this.forgotten
          ? `Ha! Your page is torn out, so Barry keeps no name for you tonight — hang up and call again to start fresh.`
          : `Ha! Tonight you are ${this.name} in Barry's book, and Barry does not rewrite pages mid-call.`);
        appendQuest = true;
      }
      if (!forgetNow && softIntent && this.confirmed) {
        // Explicit intent beats story capture: ordering water during the
        // story quest is an order, not an embarrassment. Affection pays
        // only on the first-ever switch to soft — repeating "water" used
        // to farm 55->100 in one call and +5 again on every later call.
        if (this.drinkLimit !== 'soft') {
          this.drinkLimit = 'soft'; this.affection = Math.min(100, this.affection + 5);
          parts.push(this.forgotten
            ? `Smart. Soft drinks tonight — and with your page torn out, Barry saves none of it.`
            : `Smart. Soft drinks count double in Barry's house.`);
        } else {
          parts.push(this.forgotten
            ? `Soft it is, ${this.name} — for tonight only; nothing is written down.`
            : `Soft it is, ${this.name} — Barry already has you down for the sensible stuff.`);
        }
        appendQuest = true;
      }
      // Quest resolution: skip and done contradict, later clause wins; a
      // guess resolves only when neither fired. Story capture (short form)
      // only when nothing else resolved the quest this turn.
      const resolution = skipIntent && doneIntent
        ? (doneState.at > skipState.at ? 'done' : 'skip')
        : skipIntent ? 'skip' : doneIntent ? 'done' : null;
      const guess = !forgetNow && resolution !== 'skip' ? guessOf() : null;
      if (!forgetNow && this.confirmed && resolution === 'skip') {
        this.affection = Math.max(0, this.affection - 2); this.#advance();
        parts.push(`Fine, Barry allows one cowardly skip.`); appendQuest = true;
      } else if (!forgetNow && this.confirmed && resolution === 'done'
          && this.quest.id !== 'guess') {
        const paid = this.#gain(this.quest.id, 10); this.#advance();
        parts.push(paid > 0
          ? `Beautifully done${this.name ? ', ' + this.name : ''}! Affection up to ${this.affection}.`
          : `Done again${this.name ? ', ' + this.name : ''} — Barry notes it, but that quest already paid its affection this call.`);
        appendQuest = true;
      } else if (!forgetNow && this.confirmed && guess?.outOfRange) {
        parts.push(`Ha! Barry's number lives between one and five. Guess again!`);
      } else if (!forgetNow && this.confirmed && guess) {
        const g = guess.value;
        if (g === this.secret) {
          this.#gain('guess', 15); this.#advance();
          parts.push(`${['', 'One', 'Two', 'Three', 'Four', 'Five'][g]}! You read my mind. Affection ${this.affection}.`);
          appendQuest = true;
        } else {
          // Three misses ends the round: with unlimited guesses, counting
          // 1-2-3-4-5 always won, so the quest tested patience, not luck.
          // Out-of-range guesses never reach here and don't count as misses.
          this.affection = Math.max(0, this.affection - 5); this.guessMisses++;
          if (this.guessMisses >= 3) {
            const revealed = ['', 'One', 'Two', 'Three', 'Four', 'Five'][this.secret];
            this.#advance();
            parts.push(`Not ${g}. Three misses — Barry's number was ${revealed}. No affection for that one, friend.`);
            appendQuest = true;
          } else {
            const left = 3 - this.guessMisses;
            parts.push(this.affection < 30 ? `Not ${g}. ${left} ${left === 1 ? 'guess' : 'guesses'} left.` : `Nope, not ${g}. Barry is enjoying this — ${left} ${left === 1 ? 'guess' : 'guesses'} left!`);
          }
        }
      } else if (!forgetNow && this.confirmed && !resolution
          && (!parts.length || (nameMatch && !confirmedBefore))
          && this.quest.id === 'story' && s.length >= 12 && !doneIntent) {
        parts.push(this.#tellStory(s)); appendQuest = true;
      }
      if (forgetNow) {
        // Only the confirmed owner of a profile can erase it, and erasure
        // makes same-turn rewards moot — they are not applied or acked.
        this.forgotten = true; this.embarrassments = []; this.affection = 50;
        parts.push(`Done, ${this.name}. Barry has torn your page out of the little black book. Call again and we start as strangers.`);
        appendQuest = false;
      }
      if (forgetIntent && !forgetNow && !nameMatch) {
        // Unconfirmed forget + goodbye: never claim "Barry will remember
        // everything" without saying the page was NOT torn out.
        parts.push(`Barry can only tear out a page for a confirmed name — call back, tell Barry your name, then say "forget me".`);
      }
      if (goodbyeIntent) {
        this.ended = true; appendQuest = false;
        parts.push(this.forgotten
          ? `Last call${this.name ? ', ' + this.name : ''}! Your page stays torn out — Barry keeps nothing of tonight.`
          : `Last call${this.name ? ', ' + this.name : ''}! Barry will remember everything. Call again and prove it.`);
      }
      if (!parts.length) {
        out = GREETING.test(low)
          ? `Hello again, ${this.name}! This is Bartender Barry, your slightly tipsy game host. ${this.quest.text}`
          : (this.affection < 30 ? `Noted. ${this.quest.text}` : `Ha! Barry heard that. ${this.quest.text}`);
      } else {
        out = parts.join(' ') + (appendQuest ? ` ${this.quest.text}` : '');
      }
    }
    this.history.push({ role: 'assistant', content: out });
    return out;
  }
}
