// Address gates. Shapes are matched against the register; nothing is rejected just for looking like 0x hex.
export const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SCAN = /\b(?:0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})\b/g;

export function isSolanaAddress(v) { return typeof v === 'string' && B58.test(v); }

/** Addresses the register vouches for (stated records only). */
export function statedAddresses(reg) {
  const out = new Set();
  if (reg && reg.ca && reg.ca.state === 'stated' && reg.ca.value) out.add(reg.ca.value);
  return out;
}

export function shorten(a) { return a.length > 12 ? a.slice(0, 4) + '…' + a.slice(-4) : a; }

/**
 * Scan external text. Returns { text, flagged }.
 * - the stated CA is exempt (left intact),
 * - any other address-shaped string (base58 or 0x hex) is shortened and flagged as unverified.
 */
export function scanAddresses(text, reg) {
  const known = statedAddresses(reg);
  let flagged = false;
  const s = String(text == null ? '' : text).replace(SCAN, (m) => {
    if (known.has(m)) return m;
    flagged = true;
    return shorten(m);
  });
  return { text: s, flagged };
}

/** DexScreener pair pages are addressed by pair address; only build a link when it is address-shaped. */
export function pairUrl(pair) {
  if (pair && isSolanaAddress(pair.pairAddress)) return 'https://dexscreener.com/solana/' + pair.pairAddress;
  return null;
}

export function safeHttps(u) {
  try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; }
}
