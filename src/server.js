// Zero-dependency Twilio Conversation Relay server.
// POST /twiml  -> <Connect><ConversationRelay url="wss://DOMAIN/ws" welcomeGreeting=.../></Connect>
//                 (greeting personalised when the From number has called before,
//                  without leaking the stored name before the caller confirms it)
// WS   /ws     -> setup/prompt/dtmf/interrupt in, {type:"text",token,last} out
// GET  /health -> {"ok":true}
import http from 'node:http';
import crypto from 'node:crypto';
import { NpcSession } from './npc.js';
import { llmRewrite } from './llm.js';
import { ProfileStore } from './memory.js';

const PORT = process.env.PORT || 8080;
const DOMAIN = process.env.PUBLIC_DOMAIN || `localhost:${PORT}`;
export const WELCOME = "Hello, this is Bartender Barry, your favourite slightly tipsy game host! Tell me your name, and Barry will remember you on your next call!";
export const WELCOME_BACK = "Well well, a familiar number rings Barry's bar! Tell me your name, friend, and I'll prove I remember you.";

// Optional Twilio request-signature check for /twiml (set TWILIO_AUTH_TOKEN).
// Signature = base64(HMAC-SHA1(authToken, url + sorted key+value pairs)).
export function validTwilioSignature(authToken, url, params, signature) {
  if (!authToken || !signature) return false;
  const data = url + Object.keys(params).sort().map(k => k + params[k]).join('');
  const expected = crypto.createHmac('sha1', authToken).update(data).digest('base64');
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export function twiml(domain = DOMAIN, welcome = WELCOME) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><ConversationRelay url="wss://${domain}/ws" welcomeGreeting="${xmlEscape(welcome)}" transcriptionProvider="deepgram" speechModel="flux-general-en" /></Connect></Response>`;
}

// --- minimal RFC6455 text-frame websocket ---
function acceptKey(key) {
  return crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
}
function encodeFrame(text, opcode = 0x81) {
  const p = Buffer.isBuffer(text) ? text : Buffer.from(text); const len = p.length;
  let head;
  if (len < 126) head = Buffer.from([opcode, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, p]);
}
function decodeFrames(buf, onText, onClose, onPing = () => {}, frag = { parts: [] }) {
  let off = 0;
  while (buf.length - off >= 2) {
    const fin = buf[off] & 0x80; const op = buf[off] & 0x0f; const masked = buf[off + 1] & 0x80;
    let len = buf[off + 1] & 0x7f; let p = off + 2;
    if (len === 126) { if (buf.length < p + 2) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { if (buf.length < p + 8) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    if (len > 1_000_000) { onClose(); return Buffer.alloc(0); } // relay messages are small JSON; refuse giant frames
    const maskLen = masked ? 4 : 0;
    if (buf.length < p + maskLen + len) break;
    let payload = buf.subarray(p + maskLen, p + maskLen + len);
    if (masked) { const m = buf.subarray(p, p + 4); payload = Buffer.from(payload.map((b, i) => b ^ m[i % 4])); }
    off = p + maskLen + len;
    if (op === 8) { frag.parts = []; onClose(); return Buffer.alloc(0); }
    if (op === 9) onPing(payload); // ping -> caller replies pong, keeps long calls alive
    if (op === 1 || op === 0) { // text or continuation fragment
      frag.parts.push(payload);
      // Cap the reassembled message, not just each frame: endless fragments
      // used to accumulate without bound. Overflow clears and closes.
      if (frag.parts.reduce((n, part) => n + part.length, 0) > 1_000_000) {
        frag.parts = []; onClose(); return Buffer.alloc(0);
      }
      if (fin) { onText(Buffer.concat(frag.parts).toString()); frag.parts = []; }
    }
  }
  return buf.subarray(off);
}

export function createServer(store = new ProfileStore(), opts = {}) {
  const dailyCap = opts.dailyTurnCap ?? Number(process.env.DAILY_TURN_CAP || 1500);
  let capDay = ''; let dayTurns = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, npc: 'Bartender Barry' })); }
    if (req.url === '/twiml') {
      let body = ''; let tooBig = false;
      req.on('data', (c) => {
        body += c;
        // Twilio posts a few hundred bytes; an unbounded body is a memory
        // DoS on a public endpoint. Answer 413 first, then cut the socket.
        if (!tooBig && body.length > 16_384) {
          tooBig = true;
          res.writeHead(413); res.end('too large', () => req.destroy());
        }
      });
      req.on('end', () => {
        if (tooBig) return; // 413 already sent
        const params = Object.fromEntries(new URLSearchParams(body));
        if (process.env.REQUIRE_TWILIO_SIGNATURE === '1' && !process.env.TWILIO_AUTH_TOKEN) {
          res.writeHead(503); return res.end('signature required but not configured');
        }
        if (process.env.TWILIO_AUTH_TOKEN &&
            !validTwilioSignature(process.env.TWILIO_AUTH_TOKEN, `https://${DOMAIN}/twiml`, params, req.headers['x-twilio-signature'])) {
          res.writeHead(403); return res.end('bad signature');
        }
        const from = params.From || '';
        const welcome = store.lookup(from)?.lastName ? WELCOME_BACK : WELCOME;
        res.writeHead(200, { 'content-type': 'text/xml' }); res.end(twiml(DOMAIN, welcome));
      });
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  server.on('upgrade', (req, socket) => {
    // Exact /ws pathname (query allowed) and a well-formed handshake key:
    // "/wsXYZ" used to upgrade, and a missing key produced a bogus accept
    // for the literal string "undefined..." instead of a refusal.
    let pathname = '';
    try { pathname = new URL(req.url, 'http://localhost').pathname; } catch { /* malformed */ }
    const wsKey = req.headers['sec-websocket-key'];
    if (pathname !== '/ws' || typeof wsKey !== 'string'
        || Buffer.from(wsKey, 'base64').length !== 16) return socket.destroy();
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${acceptKey(req.headers['sec-websocket-key'])}\r\n\r\n`);
    let session = new NpcSession();
    const persist = () => {
      if (session.forgotten && session.name) { store.deleteProfile(session.caller, session.name); return; }
      const p = session.profile(); if (p) store.save(session.caller, p);
    };
    let buf = Buffer.alloc(0); const frag = { parts: [] }; let generation = 0; let relayErrors = 0; let turns = 0;
    let setupDone = false; // one setup per socket: a second setup used to reset the session mid-call
    // Even the fallback path must not throw: writing to a dead socket is a
    // no-op here, never a process crash that kills every other call.
    const send = (obj) => { try { socket.write(encodeFrame(JSON.stringify(obj))); } catch { /* socket gone */ } };
    // Idle guard: relay pings keep real calls alive; a socket silent for
    // 3 minutes is stalled/abandoned and must not hold memory forever.
    let idleTimer = setTimeout(() => socket.destroy(), 180_000);
    const pokeIdle = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => socket.destroy(), 180_000); };
    socket.on('close', () => clearTimeout(idleTimer));
    // Client vanishing without a WS close frame (network drop) emits 'end',
    // not 'close', on an upgraded socket: without this the socket and its
    // 180s idle timer lingered for every dropped call.
    socket.on('end', () => { persist(); socket.end(); });
    // Voice prompts and DTMF share both fuses: keypad spam used to bypass
    // the 80-turn and daily caps entirely. Returns 'daily' | 'turn' | null.
    const capExceeded = () => {
      const today = new Date().toISOString().slice(0, 10);
      if (today !== capDay) { capDay = today; dayTurns = 0; }
      if (++dayTurns > dailyCap) return 'daily';
      if (++turns > 80) return 'turn';
      return null;
    };
    const sendCapEnd = (cap) => {
      send({ type: 'text', token: cap === 'daily'
        ? 'Barry is out of ice for today. Call again tomorrow!'
        : 'Barry must close the bar now. Call again tomorrow!', last: true });
      send({ type: 'end', handoffData: JSON.stringify({ reason: cap === 'daily' ? 'daily_cap' : 'turn_cap' }) });
    };
    socket.on('data', (chunk) => {
      pokeIdle();
      buf = decodeFrames(Buffer.concat([buf, chunk]), async (text) => {
        let msg; try { msg = JSON.parse(text); } catch { return; }
        try {
        if (msg.type === 'setup') {
          // Latch: Conversation Relay sends setup once, first. A repeat setup
          // reset the rewarded set (affection farming in one call: done ->
          // setup -> done paid again), revived ended sessions and could
          // switch the caller number mid-call. Later setups are ignored.
          if (!setupDone) {
            setupDone = true;
            session = new NpcSession(msg.from || 'friend', store.lookup(msg.from));
          }
        } else if (msg.type === 'prompt' && msg.last !== false) {
          if (!setupDone) return; // pre-setup input is not a valid session: no gameplay, no cap charge
          const gen = ++generation;
          const cap = capExceeded(); // global daily fuse + per-call balance guard
          if (cap) { sendCapEnd(cap); return; }
          const input = msg.voicePrompt || '';
          const canonical = session.reply(input); // state machine first: facts + quest advance
          persist();
          const reply = (await llmRewrite(session, input, canonical)) || canonical;
          if (gen !== generation) return; // caller barged in / newer prompt: drop stale line
          send({ type: 'text', token: reply, last: true });
          if (session.ended) send({ type: 'end', handoffData: JSON.stringify({ reason: 'caller_goodbye' }) });
        } else if (msg.type === 'dtmf') {
          if (!setupDone) return;
          generation++;
          const cap = capExceeded(); // invalid digits still charge the caps: spam stays bounded
          if (cap) { sendCapEnd(cap); return; }
          // A DTMF digit is one keypad character, never free text: digit
          // "my name is Eve" / "done" / "forget me" used to run the full
          // voice-intent path (adopt identity, complete quests, delete the
          // profile). Anything but a single 0-9*# string is ignored.
          if (typeof msg.digit !== 'string' || !/^[0-9*#]$/.test(msg.digit)) return;
          const reply = session.reply(msg.digit);
          persist();
          send({ type: 'text', token: reply, last: true });
          if (session.ended) send({ type: 'end', handoffData: JSON.stringify({ reason: 'caller_goodbye' }) });
        } else if (msg.type === 'interrupt') {
          generation++; // barge-in: cancel any reply still being written
        } else if (msg.type === 'error') {
          // Relay keeps the call up on TTS errors; end cleanly after repeats
          // instead of leaving the caller in silence (Twilio failover guidance).
          console.error('conversation relay error:', msg.description || msg.errorCode || 'unknown');
          if (++relayErrors >= 3) send({ type: 'end', handoffData: JSON.stringify({ reason: 'relay_errors' }) });
        }
        } catch (err) {
          // Last-resort guard: any unexpected throw becomes a spoken line,
          // never silence for this caller or a crash for every other call.
          console.error('relay handler error:', err);
          send({ type: 'text', token: 'Ha! Barry dropped a glass there. Say that again, friend?', last: true });
        }
      }, () => { persist(); socket.end(); }, (payload) => { try { socket.write(encodeFrame(payload, 0x8a)); } catch { /* socket gone */ } }, frag);
    });
    socket.on('error', () => {});
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createServer().listen(PORT, () => console.log(`Barry listening on :${PORT}  twiml=/twiml ws=/ws`));
}
