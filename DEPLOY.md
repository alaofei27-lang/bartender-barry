# Deployment runbook — Bartender Barry

Goal: a public `https://DOMAIN/twiml` + `wss://DOMAIN/ws` that stays up from
submission until judging ends (number must stay live to 2027-02-16 PT), on the
$25 promo credit only. No paid top-up.

## Pick a tunnel (in order of preference)

1. **ngrok free static domain** — one free static `*.ngrok-free.app` domain per
   account; URL never changes, which matters because the Twilio webhook and
   `PUBLIC_DOMAIN` are baked to it. `ngrok http --domain=<static> 8080`.
2. **Cloudflare named tunnel** — free, but needs a domain on Cloudflare DNS.
   Best if a domain already exists; quick tunnels (`trycloudflare.com`) get a
   new URL every restart — dev only, never for judging.
3. **Tailscale Funnel** — free `*.ts.net` HTTPS/WSS, no domain needed; needs a
   Tailscale account and the funnel ACL enabled.

Whichever: TLS is terminated by the tunnel, so `/twiml` is HTTPS and `/ws` is
WSS without certificates in this repo.

## Steps

```bash
cp .env.example .env        # PUBLIC_DOMAIN=<tunnel domain, no scheme>
                            # TWILIO_AUTH_TOKEN=<from console> + REQUIRE_TWILIO_SIGNATURE=1
                            # signature validation, fail-closed once live
                            # MEMORY_HMAC_KEY=<long random string, backed up>
npm test                    # must be green before exposing anything
npm start                   # :8080
# in another shell: start the tunnel to :8080
curl https://$PUBLIC_DOMAIN/health        # {"ok":true,...}
curl -X POST https://$PUBLIC_DOMAIN/twiml # ConversationRelay XML, wss URL
```

Twilio console (account owner only): buy/assign the US number with the promo
credit → Voice webhook `POST https://DOMAIN/twiml` → call the number from a
real phone → talk, interrupt Barry mid-sentence, hang up, call back and check
he asks your name before recalling anything.

## Timeline guards

- Promo code: apply as soon as the holiday pause lifts (after 2027-01-04),
  hard deadline 2027-01-22 PT. Conversation Relay is not in the free trial,
  so nothing real can be tested until the credit lands — local WS simulation
  (`npm test`) is the pre-credit test path.
- Submission deadline 2027-01-26 09:00 Beijing; keep the number, tunnel and
  server alive until 2027-02-16 PT.
- Set a Twilio usage trigger/alert in the console at a low threshold so a
  runaway call or abuse is seen the same day. Server-side guards already in
  code: 80-turn cap per call, 1500-turn global daily fuse (`DAILY_TURN_CAP`), 1MB WS frame cap, optional webhook signature
  check, caller numbers stored only as HMAC-SHA256 hashes — set a long random
  `MEMORY_HMAC_KEY` before the first real call and back it up outside the
  repo; losing/rotating it orphans every stored profile (memory resets).

## Keeping it alive

Run the server under a restart loop (`while true; do npm start; sleep 2; done`
or a process manager) and re-check `/health` after any host restart — a dead
tunnel during judging reads as a dead entry. Re-verify the webhook URL in the
Twilio console after any tunnel/domain change, and update `PUBLIC_DOMAIN` to
match, or the `wss://` URL in the TwiML will point at a dead host.
