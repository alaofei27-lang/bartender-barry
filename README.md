# Bartender Barry — Voice-First Party NPC

A phone-call game NPC who hosts a drinking-table party game: he remembers your
name and past embarrassments across calls, hands out party quests, and tracks
affection (high = he covers for you, low = professionally cool and brief). Built for the Twilio Voice AI
Hackathon **Voice-First NPC** track (Devpost, deadline 2027-01-26 09:00 Beijing time).

## How it uses Twilio
- **Conversation Relay** handles STT/TTS/interruption; we only run the NPC brain.
- `POST /twiml` returns `<Connect><ConversationRelay url="wss://DOMAIN/ws" welcomeGreeting="…"/></Connect>`.
- `WS /ws` receives `setup` / `prompt` (voicePrompt, last) / `dtmf` / `interrupt`
  JSON and replies `{type:"text", token, last:true}` for TTS.
- Cross-call memory (`src/memory.js`): caller numbers are stored only as
  HMAC-SHA256 hashes keyed by `MEMORY_HMAC_KEY` (plain phone-number hashes
  are enumerable; set the key in production and back it up — losing it
  orphans stored profiles), one profile per self-reported name per number; Barry greets
  a familiar number without leaking the name, and only recalls embarrassments
  after the caller confirms their name (shared-phone guard). Numbers are
  normalised before hashing (+1…, 1… and 001… are one caller; a bare local
  number is never merged with a country-coded one), and pre-normalisation
  profile keys are migrated on save and erased on forget-me.
- Optional LLM voice via any OpenAI-compatible endpoint (env vars): the state
  machine owns the facts, the LLM only rephrases under a 2.5s timeout, and a
  rewrite guardrail (`validateRewrite`) rejects any rephrase that changes a
  number, drops the caller's name, or flips a negation — any failure falls
  back to the rule-based line, so the demo works with zero keys.
- Status, honestly: the real-phone end-to-end call is not yet verified. It
  waits on the Twilio $25 promo code (applications reopen after 2027-01-04,
  apply by 2027-01-22 PT) and a provisioned number; nothing here claims the
  number is live yet. Name confirmation is a shared-phone privacy guard, not
  identity authentication.
- Zero npm dependencies (Node ≥18 stdlib, incl. a minimal RFC6455 websocket).

## Run
```bash
cp .env.example .env   # set PUBLIC_DOMAIN
npm start              # :8080  /health /twiml /ws
npm test
```
Expose with a tunnel, set the Twilio number's voice webhook to
`https://YOUR_DOMAIN/twiml`, then call the number and talk to Barry.
See `DEPLOY.md` for the tunnel choice, signature validation, cost fuses and
the promo/judging timeline guards.

## Layout
- `src/npc.js` — persona prompt + memory/quest/affection state machine
- `src/memory.js` — persistent caller profiles (hashed numbers, atomic writes)
- `src/llm.js` — optional LLM rephrasing with timeout fallback
- `src/server.js` — HTTP + Conversation Relay websocket
- `test/` — NPC unit, Conversation Relay WS end-to-end, voice-UX/signature/fuse/LLM-guardrail/hardening/doc-consistency tests (103)
- `DEPLOY.md` / `DEMO_SCRIPT.md` / `SUBMISSION.md` — runbook, video script, Devpost draft

MIT License.
