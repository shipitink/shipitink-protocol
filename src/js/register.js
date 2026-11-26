import { isSolanaAddress, safeHttps } from './gate.js';

const STATES = ['stated', 'absent', 'unconfirmed'];

/** Normalise one record: unknown state -> unconfirmed; stated without payload -> unconfirmed. */
function norm(rec, payloadKey, validate) {
  const r = Object.assign({}, rec || {});
  if (!STATES.includes(r.state)) r.state = 'unconfirmed';
  if (r.state === 'stated') {
    const v = r[payloadKey];
    if (!v || (validate && !validate(v))) r.state = 'unconfirmed';
  }
  if (r.state !== 'stated') r[payloadKey] = null;
  return r;
}

export function normalise(raw) {
  const reg = Object.assign({}, raw);
  reg.ca = norm(raw.ca, 'value', isSolanaAddress);
  reg.x = norm(raw.x, 'url', safeHttps);
  reg.github = norm(raw.github, 'url', safeHttps);
  reg.domain = norm(raw.domain, 'value');
  reg.chain = Object.assign({ state: 'absent' }, raw.chain);
  reg.market = Object.assign({ state: 'absent' }, raw.market);
  return reg;
}

/** Store the URL, derive the handle. Never invent a handle. */
export function handleOf(url) {
  try {
    const u = new URL(url);
    const seg = u.pathname.split('/').filter(Boolean)[0];
    return seg ? '@' + seg : null;
  } catch { return null; }
}

export function readInline() {
  const el = document.getElementById('register');
  try { return normalise(JSON.parse(el.textContent)); } catch { return normalise({}); }
}

/** Runtime override: register.json is re-read so a stated record goes live without a rebuild. */
export async function readRemote() {
  try {
    const r = await fetch('register.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    return normalise(await r.json());
  } catch { return null; }
}
