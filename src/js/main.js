import { readInline, readRemote, handleOf } from './register.js';
import { fetchTrending, fetchOwn, accountExists } from './market.js';
import * as board from './board.js';
import * as fx from './fx.js';

const $ = (s) => document.querySelector(s);
let reg = readInline();
let lastRows = new Map();
let good = false, fails = 0, timer = 0, inflight = false, lastCA = null;
const own = { dex: null, pump: null, dexFail: false };
let trending = [];

/* ---------- link rule: store url, derive handle, no href unless stated ---------- */
function applyLink(a, rec, label) {
  if (rec.state === 'stated' && rec.url) {
    a.href = rec.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.removeAttribute('aria-disabled'); a.setAttribute('aria-label', label);
  } else {
    a.removeAttribute('href'); a.removeAttribute('target'); a.removeAttribute('rel');
    a.setAttribute('aria-disabled', 'true'); a.setAttribute('aria-label', label + ' (not available yet)');
  }
}

/* ---------- register -> DOM ---------- */
function applyRegister() {
  applyLink($('#soc-x'), reg.x, 'ShipIt on X');
  applyLink($('#soc-gh'), reg.github, 'ShipIt on GitHub');
  applyLink($('#foot-x'), reg.x, 'ShipIt on X');
  $('#foot-x-handle').textContent = (reg.x.state === 'stated' && handleOf(reg.x.url)) || '—';

  const stated = reg.ca.state === 'stated';
  const bar = $('#ca-bar'), btn = $('#ca-btn');
  bar.dataset.state = reg.ca.state;
  btn.disabled = !stated;
  $('#ca-text').textContent = stated ? reg.ca.value : 'contract address pending';
  btn.setAttribute('aria-label', stated ? 'Copy contract address' : 'Contract address not announced yet');
  $('#foot-ca').textContent = stated ? 'CA · ' + reg.ca.value : 'CA · pending';

  $('#net-ca-state').textContent = stated ? 'stated' : reg.ca.state === 'unconfirmed' ? 'unconfirmed' : 'awaiting';
  $('#net-ca-note').textContent = stated ? reg.ca.value : 'no address announced yet';
  $('#rpc-host').textContent = reg.chain.rpc ? new URL(reg.chain.rpc).host : '—';
  $('#net-chain').textContent = reg.chain.name ? reg.chain.name + ' ' + (reg.chain.cluster || '') : '—';

  const ca = stated ? reg.ca.value : null;
  if (ca !== lastCA) {
    lastCA = ca;
    own.dex = null; own.pump = null; own.dexFail = false;
    $('#net-onchain').textContent = '—';
    if (ca && reg.chain.rpc) accountExists(reg.chain.rpc, ca).then((s) => { if (lastCA === ca) $('#net-onchain').textContent = s === 'found' ? 'account found' : s === 'missing' ? 'no account yet' : 'rpc unreachable'; });
  }
  paintOwn(); paintTrending();
}

/* ---------- copy with feedback ---------- */
async function copyCA() {
  if (reg.ca.state !== 'stated') return; // read the current record at click time
  const text = reg.ca.value;
  try { await Promise.race([navigator.clipboard.writeText(text), new Promise((_, no) => setTimeout(no, 500))]); }
  catch {
    const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* no-op */ } t.remove();
  }
  const bar = $('#ca-bar'), tag = $('#ca-tag');
  bar.classList.add('copied'); tag.textContent = 'COPIED';
  clearTimeout(copyCA._t);
  copyCA._t = setTimeout(() => { bar.classList.remove('copied'); tag.textContent = 'CA'; }, 1600);
}

/* ---------- painting ---------- */
function ownAddr() { return reg.ca.state === 'stated' ? reg.ca.value : null; }
function paintOwn() { board.renderOwn(reg, own); paintTicker(); }
function visibleTrending() { const ca = ownAddr(); return ca ? trending.filter((d) => d.address !== ca) : trending; } // dedup
function paintTrending() {
  if (!good) return;
  const rows = visibleTrending();
  board.renderTrending(rows); board.renderCards(rows); board.renderStats(rows); paintTicker();
}
function paintTicker() {
  const items = [];
  if (ownAddr() && own.dex) items.push({ ...own.dex, symbol: (own.pump && own.pump.symbol) || own.dex.symbol, img: [own.pump && own.pump.image, ...own.dex.img].filter(Boolean) });
  if (good) items.push(...visibleTrending().filter((d) => !d.err));
  board.renderTicker(items);
}

function setStatus(state) {
  $('#pill').dataset.state = state; $('#pill-text').textContent = state;
  document.body.dataset.market = state;
  const err = $('#board-err');
  if (state === 'offline') { err.hidden = false; err.textContent = 'market source unreachable, retrying with backoff'; }
  else if (state === 'stale') { err.hidden = false; err.textContent = 'refresh failed, showing the last good snapshot'; }
  else err.hidden = true;
}

/* ---------- own token: DexScreener + pump.fun in parallel, never blocking each other ---------- */
function refreshOwn() {
  const ca = ownAddr(); if (!ca) return;
  fetchOwn(reg, ca,
    (row) => { if (ca !== ownAddr()) return; if (row) { own.dex = row; own.dexFail = false; } else if (!own.dex) own.dexFail = true; paintOwn(); },
    (meta) => { if (ca !== ownAddr()) return; if (meta) own.pump = meta; paintOwn(); });
}

/* ---------- poll loop ---------- */
async function cycle() {
  if (inflight || document.hidden) return;
  inflight = true; clearTimeout(timer);
  if (!good) setStatus('syncing');
  try {
    const remote = await readRemote();
    if (remote) { const changed = JSON.stringify(remote) !== JSON.stringify(reg); reg = remote; if (changed) applyRegister(); }
    refreshOwn();
    trending = await fetchTrending(reg, lastRows);
    lastRows = new Map(trending.map((d) => [d.address, d]));
    good = true; fails = 0; setStatus('live'); paintTrending();
  } catch {
    fails++;
    if (good) setStatus('stale');
    else { setStatus('offline'); board.showErrorRows(); }
  } finally {
    inflight = false;
    if (!document.hidden) timer = setTimeout(cycle, Math.min((reg.market.pollMs || 60000) * 2 ** fails, 480000));
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(timer); else cycle(); // fetch immediately on visible
});

/* ---------- boot ---------- */
document.documentElement.classList.add('js');
$('#ca-btn').addEventListener('click', copyCA);
$('#filter').addEventListener('input', (e) => board.setFilter(e.target.value));
$('#filter-form').addEventListener('reset', () => board.setFilter(''));
$('#filter-form').addEventListener('submit', (e) => e.preventDefault());

board.showSkeleton(10);
applyRegister();
fx.initReveal(); fx.initProgress(); fx.initSpotlight(); fx.initParallax(); fx.initFloor();
cycle();

// test/inspection surface: read-only view of the live record
window.__shipit = { record: () => JSON.parse(JSON.stringify(reg)), refresh: () => cycle(), own: () => ({ dex: !!own.dex, pump: !!own.pump }) };
