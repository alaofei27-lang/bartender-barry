// Persistent caller memory: one JSON file, keyed by a hash of the caller
// number (raw numbers are never stored). A number may be shared, so each
// number holds one profile per self-reported name; the NPC only recalls a
// profile after the caller confirms that name on this call.
//
// Hardening (2026-12-29): this store sits inside the WebSocket handler, so
// nothing here may throw — a malformed entry used to crash the whole server
// mid-call, and a poisoned profile silenced the caller. Load sanitises every
// entry, a corrupt file is backed up (timestamped) before reset instead of
// silently overwritten, and flush failures keep the in-memory state and log
// (the next save rewrites the whole file, so transient disk errors self-heal).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Normalise to bare international digits: "+1 415-555-0132", "14155550132"
// and "0014155550132" are the same caller and must hash to the same key —
// before this they produced three different keys, so a returning caller in
// another format was greeted as a stranger. A number with no country code
// ("4155550132") is NOT merged with "+1..." — it could belong to any country.
export function normaliseCaller(caller) {
  let digits = String(caller || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2); // international call prefix
  else if (digits.startsWith('011')) digits = digits.slice(3); // NANP exit code
  return digits.length >= 7 ? digits : null; // anonymous/short: no persistence
}

function hashKey(material, hmacKey) {
  // Phone numbers are low-entropy: a plain hash is enumerable. With
  // MEMORY_HMAC_KEY set (required in production, see DEPLOY.md) the key is
  // HMAC-SHA256, so a leaked profiles.json cannot be reversed by brute force.
  // Losing/rotating that key orphans every stored profile — back it up.
  if (hmacKey) return crypto.createHmac('sha256', hmacKey).update(material).digest('hex').slice(0, 32);
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 32);
}

export function callerKey(caller, hmacKey = process.env.MEMORY_HMAC_KEY) {
  const digits = normaliseCaller(caller);
  return digits ? hashKey(digits, hmacKey) : null;
}

// Keys written before normalisation hashed the raw "+digits" / "00digits"
// material. lookup/save/delete still recognise those aliases so existing
// profiles are found, migrated on save, and fully erased on forget-me —
// a deleted profile must not resurrect from a legacy alias.
function legacyKeys(caller, hmacKey = process.env.MEMORY_HMAC_KEY) {
  const digits = normaliseCaller(caller);
  if (!digits) return [];
  const current = hashKey(digits, hmacKey);
  return [`+${digits}`, `00${digits}`, `011${digits}`]
    .map((m) => hashKey(m, hmacKey))
    .filter((k) => k !== current);
}

const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// Profile maps are keyed by caller-chosen names: never let a name reach the
// prototype chain ("Constructor" passes the NPC name regex).
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const safeProfileKey = (name) => {
  const k = String(name || '').toLowerCase();
  return k && !UNSAFE_KEYS.has(k) ? k : null;
};

// Keep only entries shaped { profiles: {name: profile}, lastName } with plain
// objects throughout; anything else is dropped, never trusted into the NPC.
function sanitiseData(raw) {
  if (!isPlainObject(raw)) return {};
  const out = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (!isPlainObject(entry) || !isPlainObject(entry.profiles)) continue;
    const profiles = {};
    for (const [name, profile] of Object.entries(entry.profiles)) {
      // Keys are stored lowercase (adopt/delete look up lowercase): a
      // hand-edited "Dave" key used to be invisible to both, so it could
      // neither be recalled nor erased. First key wins on a case clash.
      const k = safeProfileKey(name);
      if (k && isPlainObject(profile) && !Object.hasOwn(profiles, k)) profiles[k] = profile;
    }
    // lastName must name a surviving profile: a poisoned non-string (or a
    // name with no profile) is dropped, never trusted into deleteProfile.
    const last = typeof entry.lastName === 'string' ? entry.lastName : null;
    out[key] = { profiles,
      lastName: last && Object.hasOwn(profiles, last.toLowerCase()) ? last : null };
  }
  return out;
}

export class ProfileStore {
  constructor(file = process.env.MEMORY_FILE || path.join(process.cwd(), 'data', 'profiles.json')) {
    this.file = file;
    this.data = {};
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { return; /* first run */ }
    try {
      this.data = sanitiseData(JSON.parse(raw));
    } catch (err) {
      // Corrupt file: preserve the evidence before starting empty — the old
      // behaviour silently overwrote every stored profile on the next save.
      const backup = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      try { fs.renameSync(file, backup); } catch { /* backup best-effort */ }
      console.error(`profiles file corrupt (${err.message}); backed up to ${backup}, starting empty`);
    }
  }
  // Returns { profiles: {nameLower: profile}, lastName } or null.
  // Falls back to pre-normalisation alias keys; the current key wins when
  // both exist (save() merges and removes the aliases).
  lookup(caller) {
    const key = callerKey(caller);
    if (!key) return null;
    if (this.data[key]) return this.data[key];
    for (const alias of legacyKeys(caller)) if (this.data[alias]) return this.data[alias];
    return null;
  }
  // Atomic whole-file write; never throws. Returns false on disk failure —
  // in-memory state is kept and the next save retries the full file.
  #flush() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file); // atomic: a crash mid-write keeps the old file
      return true;
    } catch (err) {
      console.error(`profiles flush failed (kept in memory, will retry): ${err.message}`);
      return false;
    }
  }
  // "Forget me": delete one named profile under this number. Returns true if
  // something was removed. Other names on a shared number are untouched.
  deleteProfile(caller, name) {
    const key = callerKey(caller);
    const nameKey = safeProfileKey(name);
    if (!key || !nameKey) return false;
    // Erase from the current key AND every legacy alias: forget-me that
    // leaves an alias copy behind would resurrect the profile next call.
    let removed = false;
    for (const k of [key, ...legacyKeys(caller)]) {
      const entry = this.data[k];
      if (!entry || !Object.hasOwn(entry.profiles, nameKey)) continue;
      delete entry.profiles[nameKey]; removed = true;
      // Type-guarded: a poisoned profile name (123) used to become
      // lastName and the NEXT delete threw on .toLowerCase() before the
      // flush, resurrecting the deleted profile on restart. Only a real
      // string name may become lastName; deletion never throws.
      if (typeof entry.lastName === 'string'
          && entry.lastName.toLowerCase() === nameKey) {
        const names = Object.values(entry.profiles)
          .map((p) => p?.name).filter((n) => typeof n === 'string' && n);
        entry.lastName = names.length ? names[names.length - 1] : null;
      } else if (typeof entry.lastName !== 'string') entry.lastName = null;
      if (!Object.keys(entry.profiles).length) delete this.data[k];
    }
    if (removed) this.#flush();
    return removed;
  }
  save(caller, profile) {
    const key = callerKey(caller);
    if (typeof profile?.name !== 'string') return false; // never store a poisoned name/lastName
    const nameKey = safeProfileKey(profile.name);
    if (!key || !nameKey) return false;
    const entry = this.data[key] || { profiles: {}, lastName: null };
    // Migrate legacy aliases into the current key: profiles only present
    // under an alias are kept (current key wins on conflict), then the
    // alias entries are removed so the number has exactly one home.
    for (const alias of legacyKeys(caller)) {
      const old = this.data[alias];
      if (!old) continue;
      for (const [n, p] of Object.entries(old.profiles)) {
        if (!Object.hasOwn(entry.profiles, n)) entry.profiles[n] = p;
      }
      if (!entry.lastName && old.lastName) entry.lastName = old.lastName;
      delete this.data[alias];
    }
    entry.profiles[nameKey] = { ...profile, updatedAt: new Date().toISOString() };
    entry.lastName = profile.name;
    this.data[key] = entry;
    return this.#flush();
  }
}
