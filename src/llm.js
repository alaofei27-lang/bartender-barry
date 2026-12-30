// Optional LLM voice: the state machine always runs first and owns the facts
// (name, affection, quest, memories). The LLM only rephrases its canonical
// reply in Barry's voice, under a hard timeout so a slow model can never
// leave the caller in silence; any failure falls back to the canonical line.
//
// Guardrail (Doubao + Gemini critique, 2026-12-29): a rewrite is spoken only
// if it provably keeps the canonical facts. Numbers are compared after
// normalising English/Chinese number words and full-width digits, so
// "three" == 3 == 三 (no bypass, no false kill); the caller's name must
// survive; a canonical negation must stay negated; markdown/URLs and
// runaway length are rejected. Anything else -> canonical line, untouched.
import { PERSONA_PROMPT } from './npc.js';

const NUM_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6,
  '七': 7, '八': 8, '九': 9, '十': 10, '百': 100, '千': 1000,
};

// Multiset of numbers in a line, normalised across digit/word/CJK forms.
// Compound CJK numerals (e.g. 十五) count as their parts — equality of the
// multiset is what matters, and both sides go through the same lens.
export function numbersIn(text) {
  const s = String(text || '')
    .replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10))
    .toLowerCase();
  const out = [];
  for (const m of s.matchAll(/\d+(?:\.\d+)?/g)) out.push(Number(m[0]));
  for (const m of s.matchAll(/[a-z]+/g)) if (m[0] in NUM_WORDS) out.push(NUM_WORDS[m[0]]);
  for (const ch of s) if (ch in NUM_WORDS && ch.charCodeAt(0) > 0x2fff) out.push(NUM_WORDS[ch]);
  return out.sort((a, b) => a - b);
}

const NEGATION = /\b(not|no|never|n't|cannot|can't|won't|don't|doesn't|isn't|aren't)\b|不|没|别|勿/i;

export function validateRewrite(canonical, rewrite, name) {
  if (typeof rewrite !== 'string') return null;
  const r = rewrite.trim();
  if (!r) return null;
  // Spoken line, not a document: no markdown, links, code, or list markup.
  if (/https?:\/\/|www\.|```|\*\*|__|^#{1,6}\s|^\s*[-*]\s/m.test(r)) return null;
  // Length: at most ~2 short spoken sentences, never a monologue.
  if (r.length > 320 || r.length > canonical.length * 2 + 80) return null;
  // Facts: exactly the canonical numbers — none dropped, none invented.
  const want = numbersIn(canonical), got = numbersIn(r);
  if (want.length !== got.length || want.some((n, i) => n !== got[i])) return null;
  // The caller's name, when the canonical line uses it, must survive.
  if (name && canonical.toLowerCase().includes(String(name).toLowerCase())
      && !r.toLowerCase().includes(String(name).toLowerCase())) return null;
  // A negated fact must stay negated (no "you can't" -> "you can").
  if (NEGATION.test(canonical) && !NEGATION.test(r)) return null;
  return r;
}

export async function llmRewrite(session, input, canonical, timeoutMs = 2500) {
  const key = process.env.LLM_API_KEY, base = process.env.LLM_BASE_URL, model = process.env.LLM_MODEL;
  if (!key || !base || !model) return null;
  try {
    const r = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, max_tokens: 160, messages: [
        { role: 'system', content: `${PERSONA_PROMPT}\nRewrite the bartender line below in your own voice. Keep every fact, name, number and quest instruction exactly; invent no new memories; max 2 short spoken sentences.\nState: name=${session.name} affection=${session.affection} quest=${session.quest.id}` },
        { role: 'user', content: `Caller said: ${input}\nBartender line: ${canonical}` }] }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    // Never speak an unvalidated rewrite: guardrail or canonical fallback.
    return validateRewrite(canonical, j.choices?.[0]?.message?.content, session.name);
  } catch { return null; }
}
