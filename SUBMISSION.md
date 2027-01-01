# Devpost Submission Draft — Bartender Barry

Track: Voice-First NPC. Deadline 2027-01-26 09:00 Beijing time.
Fill the bracketed fields once the number/repo/video are live. Do not submit
until the real-phone end-to-end test passes (stop-loss rule).

## Project name
Bartender Barry — the NPC who remembers you

## Tagline (≤140 chars)
A voice NPC that remembers you across calls — without letting the LLM
invent your tab.

## Inspiration
Party games live or die on the host. We wanted a voice-first NPC with the
one trait text chatbots fake and phone NPCs almost never have: memory that
survives hanging up. Barry hosts a drinking-table party game over a real
phone call, and the joke lands because he genuinely remembers you next time.

## What it does
- You call a real Twilio number and talk to Barry, a bartender NPC.
- First call: he asks your name, hands out party quests (tell an
  embarrassing story, guess-the-number by voice), and tracks affection.
- He files your story in his "little black book". Hang up, call back: he
  greets a familiar number without leaking your name (shared-phone guard),
  and only after you confirm your name does he recall your story and tease
  you about it.
- Affection changes his tone: high affection covers for you; low affection
  turns professionally cool and brief. Skipping quests costs affection.
- Barge-in works: interrupt him mid-sentence and he stops and listens.

## How we built it
- Twilio Conversation Relay handles STT, TTS and interruption; our server
  is only the NPC brain (TwiML webhook + WebSocket).
- A deterministic state machine owns all facts (name, quests, affection,
  memory). An optional LLM may only rephrase Barry's lines under a 2.5s
  hard timeout, and a rewrite guardrail (`validateRewrite`) rejects any
  rephrase that changes a number (digit, English word, Chinese numeral and
  full-width forms normalised before comparison), drops the caller's name,
  or flips a negation; any failure falls back to the rule-based line, so
  the demo works with zero API keys and the LLM cannot invent game state.
- Cross-call memory, stated precisely: what is stored per profile is name,
  affection, quest index, drink limit, up to 5 embarrassment stories and a
  call count — keyed by an HMAC-SHA256 hash of the caller number (keyed by
  `MEMORY_HMAC_KEY`, because a plain phone-number hash is enumerable; raw
  numbers are never written to disk, and we claim pseudonymous, not
  anonymous). One profile per self-reported name per number, atomic writes,
  anonymous/short numbers never persisted. Saying "forget me" after
  confirming your name deletes that name's profile on the spot; other
  profiles on a shared number are untouched, and an unconfirmed caller
  cannot delete anyone's profile. Name confirmation is a shared-phone
  privacy guard, not identity authentication. Numbers are normalised before
  hashing so +1…, 1… and 001… reach the same profile. The guess quest allows
  three misses before Barry reveals the number, so counting 1–5 cannot
  brute-force a win.
- Zero npm dependencies (Node ≥18 stdlib, including a minimal RFC6455
  WebSocket implementation). 107 automated tests, including a full simulated
  Conversation Relay call and reconnect-memory test.

## Challenges we ran into
- STT returns spoken numbers as words ("three", not "3") — Barry parses
  number words in English and Chinese.
- JavaScript `\b` does not bound CJK text, so Chinese completion phrases
  silently never matched until we caught it with a test.
- Keeping a small promo budget alive through judging: an 80-turn cap per
  call, a 1500-turn global daily fuse (`DAILY_TURN_CAP`), and optional
  Twilio signature validation on the `/twiml` webhook (fail-closed when
  required but unconfigured) so strangers can't burn the number.
- Honest status: the real-phone end-to-end call is not yet verified — it
  waits on the $25 promo code (applications reopen after 2027-01-04, apply
  by 2027-01-22 PT) and a provisioned number. The simulated Conversation
  Relay tests above are not a substitute for that call, and this draft is
  not submitted until it passes.

## Accomplishments we're proud of
- Real cross-call memory with a privacy guard: familiar-number greeting
  leaks nothing until the caller confirms their name.
- The state-machine-first design: the LLM can make Barry funnier, never
  wronger.
- A complete, tested voice game in a zero-dependency codebase.

## What we learned
Voice UX is mostly failure handling: interrupts, partial transcripts,
spoken-number parsing, and graceful endings matter more than clever lines.

## What's next
- More quest types and a multi-caller party mode (friends call in turn,
  Barry keeps score and grudges).
- Richer affection arcs and seasonal quests.

## Try it
- Call Barry: [+1-XXX-XXX-XXXX] (live through judging, until 2027-02-16 PT)
- 60-second judge script: (1) call, say "my name is <your name>", do the
  quest, hang up; (2) call again from the same phone — Barry greets a
  familiar number without saying your name; say your name and he recalls
  your story and affection; (3) say "forget me" to erase your profile,
  then call a third time and you're a stranger again.
- Code: https://github.com/alaofei27-lang/bartender-barry
- Video: [YouTube URL, <3 min]

## Built with
Twilio Conversation Relay, Node.js (stdlib only), WebSockets, optional
OpenAI-compatible LLM for line rephrasing.
