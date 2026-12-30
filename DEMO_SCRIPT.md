# Demo Video Script — Bartender Barry (target ≤2:45, hard cap <3:00)

Rules guardrails: public YouTube, <3 min, show a real phone call to the live
number. No cuts inside a call segment that fake latency — judges dial the
number themselves, so the video must match reality. Record after the real
number is live (promo/number step, after 2027-01-04); until then this is the
shooting script and the call flow is rehearsed against the local mock.

## 0:00–0:08 — Hook (cross-call memory first, per Qwen's note)
- Screen: phone dialing the Barry number, speaker on.
- Barry (returning-caller greeting, no name leaked): "Well, well. A familiar
  number. Tell me your name, and we'll see if I remember you."
- Caption overlay: "He remembers you. Across calls."

## 0:08–0:20 — Call #1 (compressed flashback, labelled "Earlier that night")
- Fast-cut, no dead air (Gemini's note): 5-second transcript flash on screen
  ("Call 1: Du told Barry an embarrassing cat story") over sped-up dial tone,
  one real audio beat only — Barry: "That one's going in my little black
  book." Hang-up click.

## 0:20–0:55 — Call #2 (the payoff, unbroken real audio)
- Redial same number. Familiar-number greeting (still no name leak).
- Caller: "It's Du." → Barry recalls the exact embarrassing story from
  call #1 and teases gently; affection shown in tone.
- No voiceover (breaks the illusion): lower-third caption only —
  "Memory: hashed number + confirmed name. Say 'forget me' to erase it."

## 0:55–1:30 — Gameplay loop (one standout moment, not three)
- Barge-in + guess combined: Barry starts a long toast quest, caller
  interrupts mid-sentence with a spoken number word ("three!" — STT returns
  words, Barry understands them); Barry stops instantly and answers the
  guess. Skip-quest mechanic stays in the README, not the video.

## 1:30–2:05 — How it works (screen: repo + architecture, 3 bullets max)
- Twilio Conversation Relay = STT/TTS/interruption; we run only the brain.
- State machine owns the facts; optional LLM only rephrases under a 2.5s
  timeout, rule-based fallback always answers — demo works with zero keys.
- Zero npm dependencies; cost fuses (per-call turn cap, global daily cap,
  Twilio signature validation) keep a $25 promo budget alive through judging.

## 2:05–2:30 — Close
- Caller: "Goodbye, Barry." Barry: farewell with a callback to the story.
- End card: project name, "Call Barry: +1-XXX-XXX-XXXX", repo URL,
  "Built for the Twilio Voice AI Hackathon — Voice-First NPC track."

## Shoot checklist
- [ ] Real number live + tunnel stable (DEPLOY.md) before recording
- [ ] Fresh caller profile for call #1 (wipe memory file first), same phone
      for both calls so the number hash matches
- [ ] Quiet room, phone on speaker near mic; captions burned in (judges may
      watch muted)
- [ ] Total runtime checked <3:00; upload public on YouTube; link in Devpost
