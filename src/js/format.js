export const DASH = '—';
const SUB = ['₀','₁','₂','₃','₄','₅','₆','₇','₈','₉'];
const ok = (n) => typeof n === 'number' && isFinite(n);

export function fmtPrice(n) {
  if (!ok(n)) return DASH;
  if (n >= 1000) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (n >= 1) return '$' + n.toFixed(n >= 100 ? 2 : 3);
  if (n >= 0.01) return '$' + n.toFixed(4);
  if (n === 0) return '$0';
  // tiny: $0.0₄1234 style
  const s = n.toFixed(20).replace(/0+$/, '');
  const frac = s.split('.')[1] || '';
  const z = frac.match(/^0*/)[0].length;
  const sig = frac.slice(z, z + 4);
  if (z < 3) return '$' + n.toFixed(z + 4);
  return '$0.0' + String(z).split('').map((d) => SUB[+d]).join('') + sig;
}
export function fmtUsd(n) {
  if (!ok(n)) return DASH;
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n.toFixed(0);
}
export function fmtPct(n) {
  if (!ok(n)) return DASH;
  return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2) + '%';
}
export function fmtInt(n) { return ok(n) ? String(Math.round(n)) : DASH; }
export function num(v) { const n = typeof v === 'string' ? parseFloat(v) : v; return ok(n) ? n : null; }
