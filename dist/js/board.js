import { fmtPrice, fmtUsd, fmtPct, fmtInt, DASH } from './format.js';
import { countTo } from './fx.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const BRAND = 'brand/logo-256.png';
const PLACEHOLDER = '· · · · ·';

/* ---------- logos: candidate chain -> letter tile ---------- */
export function makeLogo(cands, letter) {
  const box = el('div', 'logo');
  box.appendChild(el('div', 'tile', (letter || '?').slice(0, 1)));
  const img = new Image(); img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
  box.appendChild(img);
  box._img = img; box._key = '';
  setLogo(box, cands, letter);
  return box;
}
export function setLogo(box, cands, letter) {
  box.firstChild.textContent = (letter || '?').slice(0, 1);
  const key = (cands || []).join('|');
  if (box._key === key) return;
  box._key = key;
  const img = box._img; let i = 0;
  img.classList.remove('on');
  const next = () => { if (i < cands.length) img.src = cands[i++]; else { img.removeAttribute('src'); img.classList.remove('on'); } };
  img.onload = () => img.classList.add('on');
  img.onerror = () => { img.classList.remove('on'); next(); };
  if (cands && cands.length) next();
}

/* ---------- cells ---------- */
function setCell(cell, value, fmt, klass) {
  const inner = cell.firstChild;
  countTo(inner, value, fmt);
  if (klass !== undefined) { cell.classList.toggle('up', klass === 'up'); cell.classList.toggle('down', klass === 'down'); }
}
const dirOf = (n) => (n == null ? '' : n >= 0 ? 'up' : 'down');

function buildRow(rank) {
  const a = el('a', 'brow'); a.setAttribute('role', 'row');
  a.appendChild(el('span', 'rank', String(rank)));
  const tok = el('div', 'tok');
  const nm = el('div', 'nm'); nm.append(el('div', 'sym'), el('div', 'full'));
  tok.append(makeLogo([], '?'), nm); a.appendChild(tok);
  for (const [c, l] of [['price', 'price'], ['chg', '24h'], ['vol', 'volume'], ['liq', 'liquidity']]) {
    const n = el('span', 'num'); n.dataset.c = c; n.dataset.l = l; n.appendChild(el('span', 'cell', DASH)); a.appendChild(n);
  }
  return a;
}
function fillIdentity(row, d) {
  const sym = $('.sym', row); sym.textContent = d.symbol;
  const old = $('.warn', row); if (old) old.remove();
  if (d.warn) { const w = el('span', 'warn', '⚠ unverified'); w.title = 'Contains an address-shaped string that is not the stated contract'; sym.appendChild(w); }
  $('.full', row).textContent = d.name || '';
  setLogo($('.logo', row), d.img || [], d.symbol);
}
function fillData(row, d) {
  const q = (c) => $(`[data-c="${c}"]`, row);
  setCell(q('price'), d.price, fmtPrice);
  setCell(q('chg'), d.change, fmtPct, dirOf(d.change));
  setCell(q('vol'), d.volume, fmtUsd);
  setCell(q('liq'), d.liquidity, fmtUsd);
  row.classList.toggle('errored', !!d.err);
  row.title = d.err ? 'Source returned nothing for this token' : '';
  if (d.url) { row.href = d.url; row.target = '_blank'; row.rel = 'noopener noreferrer'; }
  else { row.removeAttribute('href'); row.removeAttribute('target'); row.removeAttribute('rel'); }
}

/* ---------- trending rows ---------- */
const rowEls = new Map();
let skeletonOn = false;

export function showSkeleton(n = 10) {
  const host = $('#rows'); host.textContent = '';
  for (let i = 0; i < n; i++) {
    const r = el('div', 'brow skeleton'); r.setAttribute('role', 'row'); r.setAttribute('aria-hidden', 'true');
    r.append(el('span', 'skel w60'));
    const t = el('div', 'tok'); const l = el('div', 'logo'); const nm = el('div', 'nm'); nm.style.flex = '1';
    const s1 = el('span', 'skel w60'); const s2 = el('span', 'skel w80'); s2.style.marginTop = '6px'; nm.append(s1, s2); t.append(l, nm); r.append(t);
    for (let k = 0; k < 4; k++) r.append(el('span', 'skel r w80'));
    host.appendChild(r);
  }
  skeletonOn = true;
}

export function showErrorRows(n = 10) {
  const host = $('#rows'); host.textContent = ''; rowEls.clear();
  for (let i = 0; i < n; i++) {
    const r = buildRow(i + 2); r.classList.add('errored');
    fillIdentity(r, { symbol: DASH, name: 'source unreachable', img: [] });
    host.appendChild(r);
  }
  skeletonOn = true; // placeholders are replaced wholesale on the next data render
}

export function renderTrending(rows) {
  const host = $('#rows');
  if (skeletonOn) { host.textContent = ''; skeletonOn = false; }
  const seen = new Set();
  let fresh = 0;
  rows.forEach((d, i) => {
    seen.add(d.address);
    let r = rowEls.get(d.address);
    if (!r) {
      r = buildRow(i + 2); rowEls.set(d.address, r);
      r.classList.add('enter'); r.style.setProperty('--i', String(fresh++));
      r.addEventListener('animationend', () => r.classList.remove('enter'), { once: true });
    }
    $('.rank', r).textContent = String(i + 2);
    fillIdentity(r, d); fillData(r, d);
    host.appendChild(r); // appendChild keeps order and moves existing nodes
  });
  for (const [k, r] of rowEls) if (!seen.has(k)) { r.remove(); rowEls.delete(k); }
  applyFilter();
}

let filterQ = '';
export function setFilter(q) { filterQ = (q || '').trim().toLowerCase(); applyFilter(); }
function applyFilter() {
  for (const r of rowEls.values()) {
    const t = ($('.sym', r).textContent + ' ' + $('.full', r).textContent).toLowerCase();
    r.hidden = !!filterQ && !t.includes(filterQ);
  }
}

/* ---------- own token row (#1) ---------- */
let ownRow = null;
export function renderOwn(reg, own) {
  const slot = $('#own-slot');
  if (!ownRow) { ownRow = buildRow(1); ownRow.classList.add('own'); slot.appendChild(ownRow); }
  const r = ownRow;
  const stated = reg.ca.state === 'stated';
  r.dataset.mode = stated ? 'stated' : 'pending';
  r.classList.toggle('pending', !stated);
  r.setAttribute('aria-disabled', stated ? 'false' : 'true');
  let badge = $('.ownbadge', r);
  if (!badge) { badge = el('span', 'ownbadge', 'YOU'); $('.sym', r).after(badge); }
  if (!stated) {
    // brand logo (not a letter tile), placeholder data, inert
    const sym = $('.sym', r); sym.textContent = 'ShipIt';
    $('.full', r).textContent = 'contract pending';
    const box = $('.logo', r); box.classList.add('brandlogo');
    setLogo(box, [BRAND], 'S'); box._img.classList.add('on');
    for (const c of ['price', 'chg', 'vol', 'liq']) { const cell = $(`[data-c="${c}"]`, r); cell.classList.remove('up', 'down'); const inner = cell.firstChild; if (inner._stop) inner._stop(); inner._v = undefined; inner.textContent = PLACEHOLDER; }
    r.removeAttribute('href'); r.removeAttribute('target'); r.removeAttribute('rel'); r.title = '';
    r.classList.remove('errored');
    return;
  }
  $('.logo', r).classList.remove('brandlogo');
  const dex = own.dex, pump = own.pump;
  const symbol = (pump && pump.symbol) || (dex && dex.symbol) || reg.ca.value.slice(0, 4);
  const name = (pump && pump.name) || (dex && dex.name) || '';
  const cands = [pump && pump.image, ...(dex ? dex.img : []), BRAND].filter(Boolean);
  fillIdentity(r, { symbol, name, warn: dex && dex.warn, img: cands });
  // fillIdentity wiped the badge position; restore after the symbol node text
  if (!$('.ownbadge', r)) $('.sym', r).after(el('span', 'ownbadge', 'YOU'));
  if (dex) { fillData(r, { ...dex, err: false }); }
  else if (own.dexFail) { fillData(r, { price: null, change: null, volume: null, liquidity: null, url: null, err: true }); }
  else { for (const c of ['price', 'chg', 'vol', 'liq']) { const inner = $(`[data-c="${c}"]`, r).firstChild; if (inner._v === undefined) { inner.textContent = ''; inner.className = 'skel r w80'; inner.style.display = 'block'; } } return; }
  for (const c of ['price', 'chg', 'vol', 'liq']) { const inner = $(`[data-c="${c}"]`, r).firstChild; inner.className = 'cell'; inner.style.display = ''; }
}

/* ---------- ticker ---------- */
export function renderTicker(items) {
  const track = $('#ticker-track'); track.textContent = '';
  if (!items.length) return;
  const build = () => {
    const f = document.createDocumentFragment();
    for (const d of items) {
      const t = el('span', 'tk');
      t.append(makeLogo(d.img || [], d.symbol), el('b', null, d.symbol), el('span', null, fmtPrice(d.price)), el('span', dirOf(d.change), fmtPct(d.change)));
      f.appendChild(t);
    }
    return f;
  };
  track.append(build(), build());
  track.style.setProperty('--dur', Math.max(24, items.length * 5) + 's');
}

/* ---------- movers cards ---------- */
const cardEls = new Map();
export function renderCards(rows) {
  const host = $('#cards');
  const top = rows.filter((d) => d.change != null).sort((a, b) => b.change - a.change).slice(0, 6);
  const seen = new Set();
  top.forEach((d) => {
    seen.add(d.address);
    let c = cardEls.get(d.address);
    if (!c) {
      c = el('a', 'card spot'); const row = el('div', 'row');
      const nm = el('div'); nm.append(el('div', 'sym'), el('div', 'repo'));
      row.append(makeLogo([], '?'), nm); c.appendChild(row);
      for (const [k, l] of [['price', 'price'], ['chg', '24h'], ['vol', 'volume']]) { const kv = el('div', 'kv'); kv.append(el('span', 'muted', l), el('span', 'mono')); kv.lastChild.dataset.k = k; kv.lastChild.appendChild(el('span', 'cell', DASH)); c.appendChild(kv); }
      cardEls.set(d.address, c);
    }
    $('.sym', c).textContent = '$' + d.symbol; $('.repo', c).textContent = d.name;
    setLogo($('.logo', c), d.img || [], d.symbol);
    countTo($('[data-k="price"]', c).firstChild, d.price, fmtPrice);
    const chg = $('[data-k="chg"]', c); chg.classList.toggle('up', d.change >= 0); chg.classList.toggle('down', d.change < 0);
    countTo(chg.firstChild, d.change, fmtPct);
    countTo($('[data-k="vol"]', c).firstChild, d.volume, fmtUsd);
    if (d.url) { c.href = d.url; c.target = '_blank'; c.rel = 'noopener noreferrer'; } else c.removeAttribute('href');
    host.appendChild(c);
  });
  for (const [k, c] of cardEls) if (!seen.has(k)) { c.remove(); cardEls.delete(k); }
}

/* ---------- stats ---------- */
export function renderStats(rows) {
  const ok = rows.filter((d) => !d.err);
  const set = (k, v, f) => countTo($(`[data-stat="${k}"]`), v, f);
  set('count', ok.length || null, fmtInt);
  set('volume', ok.length ? ok.reduce((s, d) => s + (d.volume || 0), 0) : null, fmtUsd);
  const ch = ok.map((d) => d.change).filter((n) => n != null);
  set('move', ch.length ? ch.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)) : null, fmtPct);
  const lq = ok.map((d) => d.liquidity).filter((n) => n != null);
  set('depth', lq.length ? Math.max(...lq) : null, fmtUsd);
}
