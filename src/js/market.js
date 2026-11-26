import { num } from './format.js';
import { scanAddresses, pairUrl, safeHttps, isSolanaAddress } from './gate.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET json with timeout and exponential backoff (500ms, 1s, 2s + jitter). */
export async function getJSON(url, { tries = 3, base = 500, timeout = 10000 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch(url, { signal: ac.signal, headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error('http ' + r.status);
      return await r.json();
    } catch (e) { err = e; }
    finally { clearTimeout(to); }
    if (i < tries - 1) await sleep(base * 2 ** i + Math.random() * 200);
  }
  throw err;
}

function bestPair(pairs, chain = 'solana') {
  const list = (Array.isArray(pairs) ? pairs : []).filter((p) => p && (!chain || p.chainId === chain));
  list.sort((a, b) => (num(b.volume && b.volume.h24) || 0) - (num(a.volume && a.volume.h24) || 0));
  return list[0] || null;
}

function rowFromPair(address, pair, reg, icon) {
  const sym = scanAddresses(pair.baseToken && pair.baseToken.symbol, reg);
  const nm = scanAddresses(pair.baseToken && pair.baseToken.name, reg);
  const imgs = [safeHttps(pair.info && pair.info.imageUrl), safeHttps(icon)].filter(Boolean);
  return {
    address,
    symbol: sym.text || '?', name: nm.text || '',
    warn: sym.flagged || nm.flagged,
    img: imgs,
    price: num(pair.priceUsd),
    change: num(pair.priceChange && pair.priceChange.h24),
    volume: num(pair.volume && pair.volume.h24),
    liquidity: num(pair.liquidity && pair.liquidity.usd),
    url: pairUrl(pair),
    err: false
  };
}

/** Top-N Solana boosts by totalAmount, then one detail call per token. */
export async function fetchTrending(reg, prev = new Map()) {
  const m = reg.market;
  const boosts = await getJSON(m.boosts);
  const byAddr = new Map();
  for (const b of Array.isArray(boosts) ? boosts : []) {
    if (!b || b.chainId !== 'solana' || !isSolanaAddress(b.tokenAddress)) continue;
    const cur = byAddr.get(b.tokenAddress);
    const amt = num(b.totalAmount) || 0;
    if (!cur || amt > cur.amt) byAddr.set(b.tokenAddress, { addr: b.tokenAddress, amt, icon: b.icon });
  }
  const top = [...byAddr.values()].sort((a, b) => b.amt - a.amt).slice(0, m.top || 10);
  const rows = await Promise.all(top.map(async (t) => {
    try {
      const pairs = await getJSON(m.tokens + t.addr, { tries: 2 });
      const pair = bestPair(pairs);
      if (!pair) throw new Error('no pair');
      return rowFromPair(t.addr, pair, reg, t.icon);
    } catch {
      const old = prev.get(t.addr); // last good data for this token survives
      return old ? { ...old, stale: true } : { address: t.addr, symbol: t.addr.slice(0, 4), name: '', img: [safeHttps(t.icon)].filter(Boolean), price: null, change: null, volume: null, liquidity: null, url: null, err: true };
    }
  }));
  return rows;
}

/** Own token: DexScreener and pump.fun run in parallel; neither waits for the other. */
export function fetchOwn(reg, ca, onDex, onPump) {
  const m = reg.market;
  const dex = getJSON(m.own + ca, { tries: 3 }).then((j) => {
    const pair = bestPair(j && j.pairs);
    if (!pair) throw new Error('no pair');
    const r = rowFromPair(ca, pair, reg, null);
    onDex(r);
  }).catch((e) => onDex(null, e));
  const pump = getJSON(m.pump + ca, { tries: 2 }).then((j) => {
    onPump({
      image: safeHttps(j && j.image_uri),
      symbol: j && j.symbol ? scanAddresses(j.symbol, reg).text : null,
      name: j && j.name ? scanAddresses(j.name, reg).text : null
    });
  }).catch((e) => onPump(null, e));
  return Promise.allSettled([dex, pump]);
}

/** Optional on-chain presence check through the register's RPC. */
export async function accountExists(rpc, ca) {
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 10000);
  try {
    const r = await fetch(rpc, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [ca, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }] }) });
    const j = await r.json();
    if (j.error) return 'error';
    return j.result && j.result.value ? 'found' : 'missing';
  } catch { return 'error'; } finally { clearTimeout(to); }
}
