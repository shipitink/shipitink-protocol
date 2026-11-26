// Gate runner. Builds, then proves both CA branches, motion, failure handling and measurements in a real browser.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
import { serve } from './serve.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '';
const EDGE = process.env.CHROME_PATH || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
let pass = 0, failN = 0; const fails = [];
const gate = (name, ok, info = '') => { if (ok) pass++; else { failN++; fails.push(name); } console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? '  [' + info + ']' : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function finish() {
  console.log(`\nGATES: ${pass + failN} total, ${pass} passed, ${failN} failed`);
  if (fails.length) console.log('FAILED: ' + fails.join(' | '));
  process.exit(failN ? 1 : 0);
}

/* ---------- 1. build ---------- */
execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { stdio: 'inherit' });
const dist = path.join(root, 'dist'), srcDir = path.join(root, 'src');
const read = (f) => fs.readFileSync(f, 'utf8');
const walk = (d, o = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', 'dist', '.git'].includes(e.name)) continue; const p = path.join(d, e.name); e.isDirectory() ? walk(p, o) : o.push(p); } return o; };

/* ---------- 2. static gates ---------- */
const html = read(path.join(dist, 'index.html'));
gate('dist/index.html exists', fs.existsSync(path.join(dist, 'index.html')));
const logoRefs = [...html.matchAll(/(?:src|href)="(brand\/[^"]+)"/g)].map((m) => m[1]);
gate('index.html references brand/logo-512.png relatively', logoRefs.includes('brand/logo-512.png'));
gate('every brand/ reference exists in dist/', logoRefs.every((r) => fs.existsSync(path.join(dist, r))), [...new Set(logoRefs)].join(','));
const fav = read(path.join(dist, 'favicon.svg'));
const runs = (fav.match(/h\d+v1h-\d+z/g) || []).length;
gate('favicon.svg is 32x32 and traced from pixel runs', /viewBox="0 0 32 32"/.test(fav) && /width="32"/.test(fav) && runs > 100, runs + ' runs');
gate('favicon linked in index.html', /rel="icon"[^>]*favicon\.svg/.test(html));
const lits = [];
for (const f of walk(srcDir)) { if (f.endsWith('tokens.css')) continue; const m = read(f).match(/#[0-9a-fA-F]{3,8}\b/g); if (m) lits.push(path.basename(f) + ':' + m.join(',')); }
gate('colour literals live in tokens.css only', lits.length === 0, lits.join(' '));
gate('no ch units in CSS', !/\d\s*ch\b/.test(read(path.join(srcDir, 'styles.css')) + read(path.join(srcDir, 'tokens.css'))));
{
  const css = read(path.join(srcDir, 'styles.css'));
  const kf = [...css.matchAll(/@keyframes (\w+)/g)].map((m) => m[1]);
  const unused = kf.filter((k) => !new RegExp('animation:[^;}]*\\b' + k + '\\b').test(css));
  gate('every @keyframes is applied to an element', kf.length > 0 && unused.length === 0, kf.length + ' keyframes' + (unused.length ? ', unused: ' + unused.join(',') : ''));
  gate('reduced-motion block disables all animations and transitions', /prefers-reduced-motion:reduce\)\{\s*\*,\*::before,\*::after\{animation:none!important;transition:none!important/.test(css));
  gate('live-dot pulse matches reference (1.8s ease-out infinite)', /animation:livepulse 1\.8s ease-out infinite/.test(css));
}
const repoFiles = walk(root);
gate('no CLAUDE.md / .claude/ in repo', !repoFiles.some((f) => /CLAUDE\.md$/i.test(f) || /[\\/]\.claude[\\/]/.test(f)));
const SELF = path.join(root, 'scripts', 'verify.mjs');
const attrib = repoFiles.filter((f) => f !== SELF && /\.(md|js|mjs|html|css|txt)$/.test(f) && /co-authored-by|generated with|anthropic|chatgpt|openai/i.test(read(f)));
gate('no AI attribution strings in repo', attrib.length === 0, attrib.map((f) => path.relative(root, f)).join(','));
gate('LICENSE is MIT, SHIPIT 2026', /MIT License/.test(read(path.join(root, 'LICENSE'))) && /Copyright \(c\) 2026 SHIPIT/.test(read(path.join(root, 'LICENSE'))));
gate('README + whitepaper present', fs.existsSync(path.join(root, 'README.md')) && fs.existsSync(path.join(root, 'docs/whitepaper.md')));
const DATE = /\b(19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}:\d{2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b|as of|last checked|\bago\b/i;
gate('no date/time strings in shipped copy', !DATE.test(html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ')));
{
  const a = await sharp(path.join(dist, 'brand/logo-512.png')).ensureAlpha().raw().toBuffer();
  let bad = 0; for (let i = 0; i < a.length; i += 4) if (a[i + 3] > 40 && Math.max(a[i], a[i + 1], a[i + 2]) < 200) bad++;
  gate('logo-512 has no dark halo (premultiplied resize)', bad === 0, 'dark-edge px=' + bad);
  const meta = await sharp(path.join(dist, 'brand/logo-512.png')).metadata();
  gate('logo-512 keeps alpha channel', meta.hasAlpha && meta.width === 512);
}

/* ---------- 3. browser harness ---------- */
if (!EDGE) { gate('browser available', false, 'set CHROME_PATH'); finish(); }
const server = await serve(4180);
const BASE = 'http://127.0.0.1:4180/';
const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
await browser.defaultBrowserContext().overridePermissions('http://127.0.0.1:4180', ['clipboard-read', 'clipboard-write']);

const A = 'abcdefghijklmnop';
const addr = (i) => ('T' + String(i).split('').map((d) => A[+d]).join('')).padEnd(44, 'x');
const CA = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const HEX = '0x' + 'a'.repeat(40);
const UNKNOWN_B58 = 'Zq' + 'Y'.repeat(42);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function makeMock(over = {}) {
  const m = { ca: { state: 'absent', value: null }, pollMs: 60000, fail: false, pumpDelay: 0, pumpFail: false, tick: 0, reqs: [], ...over };
  m.pair = (i) => ({ chainId: 'solana', pairAddress: addr(100 + i), baseToken: { symbol: 'TK' + i, name: i === 4 ? 'Claim ' + HEX + ' now' : i === 5 ? 'Send ' + UNKNOWN_B58 : i === 6 ? 'Own ' + CA : 'Token ' + i }, priceUsd: String(0.05 + i * 0.01 + m.tick * 0.003), priceChange: { h24: i % 2 ? 4.2 + i : -3.1 - i }, volume: { h24: 1000 * (20 - i) }, liquidity: { usd: i === 3 ? null : 5000 * (i + 1) }, info: { imageUrl: i === 2 ? undefined : 'https://mock.img/ok.png' } });
  return m;
}
async function open(mock, { width = 1366, height = 800, reduced = false } = {}) {
  const page = await browser.newPage();
  await page.bringToFront();
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: width < 500, hasTouch: width < 500 });
  if (reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const u = req.url();
    const json = (b, s = 200) => req.respond({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(b) });
    mock.reqs.push(u);
    if (u.startsWith(BASE)) {
      if (u.endsWith('/register.json')) return json({ ca: mock.ca, x: { state: 'stated', url: 'https://x.com/shipitink' }, github: { state: 'absent', url: null }, chain: { state: 'stated', name: 'Solana', cluster: 'mainnet', rpc: 'https://solana-rpc.publicnode.com' }, domain: { state: 'stated', value: 'shipit.ink' }, market: { state: 'stated', boosts: 'https://api.dexscreener.com/token-boosts/top/v1', tokens: 'https://api.dexscreener.com/tokens/v1/solana/', own: 'https://api.dexscreener.com/latest/dex/tokens/', pump: 'https://frontend-api.pump.fun/coins/', pollMs: mock.pollMs, top: 10 } });
      return req.continue();
    }
    if (u.includes('fonts.g')) return req.respond({ status: 200, contentType: 'text/css', body: '' });
    if (u === 'https://mock.img/ok.png') return req.respond({ status: 200, contentType: 'image/png', body: PNG });
    if (u.startsWith('https://mock.img/')) return req.respond({ status: 404, body: 'x' });
    if (u.includes('token-boosts')) {
      if (mock.fail) return json({}, 500);
      const list = []; for (let i = 0; i < 12; i++) list.push({ chainId: 'solana', tokenAddress: addr(i), totalAmount: 200 - i * 5 });
      list.push({ chainId: 'ethereum', tokenAddress: '0x' + '1'.repeat(40), totalAmount: 999 }, { chainId: 'solana', tokenAddress: addr(0), totalAmount: 1 }, { chainId: 'solana', tokenAddress: CA, totalAmount: 198 });
      return json(list);
    }
    if (u.includes('/tokens/v1/solana/')) {
      if (mock.fail) return json({}, 500);
      const a = u.split('/').pop();
      if (a === CA) return json([{ ...mock.pair(7), baseToken: { symbol: 'DUP', name: 'Dup' }, pairAddress: addr(77) }]);
      const i = [...Array(12).keys()].find((k) => addr(k) === a); return i === undefined ? json([]) : json([mock.pair(i)]);
    }
    if (u.includes('/latest/dex/tokens/')) {
      return json({ pairs: [{ chainId: 'solana', pairAddress: addr(50), baseToken: { symbol: 'SHIP', name: 'ShipIt' }, priceUsd: '0.0123', priceChange: { h24: 12.5 }, volume: { h24: 500 }, liquidity: { usd: 9000 }, info: { imageUrl: 'https://mock.img/ok.png' } }, { chainId: 'solana', pairAddress: addr(51), baseToken: { symbol: 'SHIP', name: 'ShipIt' }, priceUsd: '0.0999', priceChange: { h24: 7.5 }, volume: { h24: 99999 }, liquidity: { usd: 19000 }, info: { imageUrl: 'https://mock.img/dex-404.png' } }] });
    }
    if (u.includes('frontend-api.pump.fun')) {
      if (mock.pumpDelay) await sleep(mock.pumpDelay);
      mock.pumpServedAt = Date.now();
      if (mock.pumpFail) return req.respond({ status: 500, body: 'x', headers: { 'access-control-allow-origin': '*' } });
      return json({ image_uri: 'https://mock.img/pump-404.png', symbol: 'SHIP', name: 'ShipIt' });
    }
    if (u.includes('solana-rpc')) return json({ jsonrpc: '2.0', id: 1, result: { value: {} } });
    return req.abort();
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  return page;
}
const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, { timeout, polling: 100 }, arg).then(() => true, () => false);
const rowsLoaded = (page, n = 10) => until(page, (n) => document.querySelectorAll('#rows .brow:not(.skeleton)').length >= n && document.body.dataset.market === 'live', n);
const trendSyms = (page) => page.$$eval('#rows .brow', (rs) => rs.map((r) => (r.querySelector('.sym').childNodes[0] || {}).textContent));
const rowInfo = (page, prefix) => page.$$eval('#rows .brow', (rs, p) => rs.map((r) => ({ sym: r.querySelector('.sym').textContent, full: r.querySelector('.full').textContent, warn: !!r.querySelector('.warn') })).find((r) => r.sym.startsWith(p)), prefix);

/* ----- Branch A: CA absent ----- */
const mA = makeMock();
const pA = await open(mA);
gate('A: market loads with CA absent (10 rows, skeleton replaced)', (await rowsLoaded(pA)) && (await pA.$$('#rows .skeleton')).length === 0);
const symsA = await trendSyms(pA);
gate('A: only solana boosts, deduped, top 10 by boost weight', symsA.length === 10 && symsA[0] === 'TK0' && symsA[1] === 'DUP' && !symsA.includes('?'), symsA.join(','));
const a = await pA.evaluate(() => {
  const bar = document.getElementById('ca-bar'), btn = document.getElementById('ca-btn'), own = document.querySelector('#own-slot .brow');
  const img = own.querySelector('.logo img');
  return { state: bar.dataset.state, recState: window.__shipit.record().ca.state, disabled: btn.disabled, mode: own.dataset.mode, brand: own.querySelector('.logo').classList.contains('brandlogo'), imgSrc: img && img.getAttribute('src'), cells: [...own.querySelectorAll('.num')].map((n) => n.textContent.trim()), href: own.getAttribute('href'), anim: getComputedStyle(own).animationName, rank: own.querySelector('.rank').textContent, xHref: document.getElementById('soc-x').getAttribute('href'), ghHref: document.getElementById('soc-gh').getAttribute('href'), ghDis: document.getElementById('soc-gh').getAttribute('aria-disabled'), footX: document.getElementById('foot-x-handle').textContent };
});
gate('A: CA slot inert and equals live record', a.state === a.recState && a.disabled === true, a.state);
gate('A: row #1 placeholder uses BRAND logo, not a letter tile', a.mode === 'pending' && a.brand && /brand\/logo-256\.png$/.test(a.imgSrc || ''), a.imgSrc);
gate('A: row #1 data is "· · · · ·" and non-clickable', a.cells.length === 4 && a.cells.every((c) => c === '· · · · ·') && a.href === null, a.cells.join('|'));
gate('A: ownPulse animation runs', a.anim === 'ownPulse', a.anim);
gate('A: row #1 pinned above trending rows', a.rank === '1');
gate('A: X icon linked from stated record, handle derived from URL', a.xHref === 'https://x.com/shipitink' && a.footX === '@shipitink', a.footX);
gate('A: GitHub icon inert (no href) while absent', a.ghHref === null && a.ghDis === 'true');
gate('A: no own-token requests while CA absent', !mA.reqs.some((u) => u.includes('/latest/dex/tokens/') || u.includes('frontend-api.pump.fun')));
const hexRow = await rowInfo(pA, 'TK4'), b58Row = await rowInfo(pA, 'TK5'), caRowA = await rowInfo(pA, 'TK6');
gate('gate-warning: 0x hex not blanket-rejected (row kept, shortened, flagged)', !!hexRow && hexRow.warn && !hexRow.full.includes(HEX) && hexRow.full.includes('0xaa…aaaa'), hexRow && hexRow.full);
gate('gate-warning: unknown base58 shortened and flagged', !!b58Row && b58Row.warn && !b58Row.full.includes(UNKNOWN_B58));
gate('gate-warning: unstated CA gets no exemption while absent', !!caRowA && caRowA.warn && !caRowA.full.includes(CA));
const tiles = await pA.evaluate(() => [...document.querySelectorAll('#rows .brow')].map((r) => ({ on: r.querySelector('.logo img').classList.contains('on'), sym: r.querySelector('.sym').textContent })));
gate('logos: image when present, letter tile when image is null', !tiles.find((t) => t.sym.startsWith('TK2')).on && tiles.find((t) => t.sym.startsWith('TK1')).on);
gate('ticker populated from the same live data', await pA.evaluate(() => document.querySelectorAll('#ticker-track .tk b').length >= 20));
gate('stats reach their count-up target', await until(pA, () => document.querySelector('[data-stat="count"]').textContent === '10'));
const m1 = await pA.evaluate(() => ({ marquee: getComputedStyle(document.getElementById('ticker-track')).animationName, dot: getComputedStyle(document.querySelector('.pill-live .dot')).animationName, mesh: getComputedStyle(document.querySelector('.mesh')).animationName }));
gate('motion: marquee, live-dot pulse, mesh animate', m1.marquee === 'marquee' && m1.dot === 'livepulse' && m1.mesh === 'mesh', JSON.stringify(m1));
await pA.mouse.move(600, 300); await pA.mouse.move(900, 400); await sleep(500);
gate('motion: hero parallax responds to pointer', await pA.evaluate(() => getComputedStyle(document.querySelector('.bot')).transform !== 'none'));
await pA.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; document.querySelector('.stats').scrollIntoView({ block: 'center' }); });
await sleep(300);
const sp = await pA.evaluate(() => { const r = document.querySelector('.stats .spot').getBoundingClientRect(); return [r.left + 20, r.top + 20]; });
await pA.mouse.move(sp[0], sp[1]);
gate('motion: spotlight tracks pointer on tiles', await until(pA, () => document.querySelector('.stats .spot').style.getPropertyValue('--mx') !== ''));
await pA.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(400);
gate('motion: scroll progress bar fills with scroll', await pA.evaluate(() => parseFloat(document.querySelector('.progress').style.getPropertyValue('--p')) > 0.9));
gate('CA bar stays pinned at top after scrolling to bottom', await pA.evaluate(() => { const r = document.getElementById('ca-bar').getBoundingClientRect(); return r.top >= 0 && r.top < 2 && r.height > 40; }));
gate('logo renders in browser (hero + header decode)', await pA.evaluate(() => [...document.querySelectorAll('img.bot, header .brand img')].every((i) => i.complete && i.naturalWidth > 0)));
mA.tick = 5; await pA.evaluate(() => window.__shipit.refresh());
gate('market cells flash on value change', await until(pA, () => !!document.querySelector('#rows .flash-up, #rows .flash-down'), null, 15000));
gate('pause while hidden: refresh issues no request', await (async () => {
  await pA.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(300); const n = mA.reqs.length; await pA.evaluate(() => window.__shipit.refresh()); await sleep(1200); return mA.reqs.length === n;
})());
gate('fetch immediately on visible', await (async () => {
  const n = mA.reqs.filter((u) => u.includes('token-boosts')).length;
  await pA.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(1200); return mA.reqs.filter((u) => u.includes('token-boosts')).length > n;
})());
// mutation harness: anchors read the live record, never a hard-coded state
const snap = (pg) => pg.evaluate(() => { const rec = window.__shipit.record().ca, bar = document.getElementById('ca-bar'), own = document.querySelector('#own-slot .brow'); return { rec, bar: bar.dataset.state, disabled: document.getElementById('ca-btn').disabled, text: document.getElementById('ca-text').textContent, mode: own.dataset.mode, cells: [...own.querySelectorAll('.num')].map((n) => n.textContent.trim()).join('') }; });
const consistent = (s) => s.bar === s.rec.state && s.disabled === (s.rec.state !== 'stated') && s.mode === (s.rec.state === 'stated' ? 'stated' : 'pending') && (s.rec.state !== 'stated' || s.text === s.rec.value);
mA.ca = { state: 'stated', value: CA }; await pA.evaluate(() => window.__shipit.refresh());
await until(pA, () => window.__shipit.record().ca.state === 'stated');
const s1 = await snap(pA);
gate('mutation absent->stated: every gate follows the live record', s1.rec.state === 'stated' && consistent(s1), s1.bar);
mA.ca = { state: 'absent', value: null }; await pA.evaluate(() => window.__shipit.refresh());
await until(pA, () => window.__shipit.record().ca.state === 'absent');
const s2 = await snap(pA);
gate('mutation stated->absent: back to inert placeholder', s2.rec.state === 'absent' && consistent(s2) && /^(· · · · ·)+$/.test(s2.cells), s2.cells);
mA.ca = { state: 'stated', value: 'not-a-solana-address' }; await pA.evaluate(() => window.__shipit.refresh());
await until(pA, () => window.__shipit.record().ca.state === 'unconfirmed');
const s3 = await snap(pA);
gate('mutation malformed CA: record becomes unconfirmed, renders inert', s3.rec.state === 'unconfirmed' && consistent(s3), s3.bar);
await pA.close();

/* ----- Branch B: CA stated ----- */
const mB = makeMock({ ca: { state: 'stated', value: CA }, pumpDelay: 2500 });
const pB = await open(mB);
const t0 = Date.now();
const dexFirst = await until(pB, () => window.__shipit.own().dex, null, 30000);
const dexAt = Date.now() - t0, paintedTs = Date.now();
gate('B: DexScreener paints before the slow pump.fun answers (never blocked)', dexFirst && (!mB.pumpServedAt || paintedTs < mB.pumpServedAt), `dex painted ${dexAt}ms after load; pump served ${mB.pumpServedAt ? mB.pumpServedAt - t0 : 'later'}ms`);
gate('B: both fetches fired for the CA', mB.reqs.some((u) => u.includes('/latest/dex/tokens/' + CA)) && mB.reqs.some((u) => u.includes('frontend-api.pump.fun/coins/' + CA)));
gate('B: market rows load (9 after dedup)', await rowsLoaded(pB, 9));
await until(pB, () => /0\.0999/.test(document.querySelector('#own-slot .brow [data-c="price"]').textContent) && /100\.0K/.test(document.querySelector('#own-slot .brow [data-c="vol"]').textContent) && /19\.0K/.test(document.querySelector('#own-slot .brow [data-c="liq"]').textContent), null, 20000);
const b = await pB.evaluate(() => {
  const own = document.querySelector('#own-slot .brow'), cs = getComputedStyle(own), q = (c) => own.querySelector(`[data-c="${c}"]`).textContent;
  return { state: document.getElementById('ca-bar').dataset.state, disabled: document.getElementById('ca-btn').disabled, text: document.getElementById('ca-text').textContent, fs: parseFloat(getComputedStyle(document.getElementById('ca-text')).fontSize), price: q('price'), chg: q('chg'), vol: q('vol'), liq: q('liq'), bl: cs.borderLeftWidth + ' ' + cs.borderLeftStyle, blc: cs.borderLeftColor, anim: cs.animationName, sym: own.querySelector('.sym').childNodes[0].textContent, href: own.getAttribute('href'), foot: document.getElementById('foot-ca').textContent };
});
gate('B: CA slot live, full address, large font', b.state === 'stated' && !b.disabled && b.text === CA && b.fs >= 17, b.text.length + ' chars @' + b.fs + 'px');
gate('B: pair selection = highest volume.h24 first', b.price === '$0.0999' && b.chg === '+7.50%' && b.vol === '$100.0K' && b.liq === '$19.0K', [b.price, b.chg, b.vol, b.liq].join(' '));
gate('B: row #1 style = 2px solid accent border-left + ownPulse', b.bl === '2px solid' && b.anim === 'ownPulse', b.bl + ' ' + b.blc + ' ' + b.anim);
gate('B: row #1 uses pump.fun symbol and links to the pair page', b.sym === 'SHIP' && /^https:\/\/dexscreener\.com\/solana\//.test(b.href || ''), b.href);
gate('B: footer shows full CA', b.foot === 'CA · ' + CA);
await until(pB, () => /brand\/logo-256/.test((document.querySelector('#own-slot .brow .logo img') || { getAttribute: () => '' }).getAttribute('src') || ''), null, 15000);
const chainSrc = await pB.evaluate(() => document.querySelector('#own-slot .brow .logo img').getAttribute('src'));
gate('B: logo chain pump.fun(404) -> DexScreener(404) -> brand/ folder', /brand\/logo-256\.png$/.test(chainSrc || ''), chainSrc);
await pB.evaluate(() => document.getElementById('ca-btn').click()); await sleep(300);
const copied = await pB.evaluate(async () => ({ clip: await navigator.clipboard.readText().catch(() => 'ERR'), tag: document.getElementById('ca-tag').textContent, cls: document.getElementById('ca-bar').classList.contains('copied') }));
gate('B: click copies the full CA with visible feedback', copied.clip === CA && copied.tag === 'COPIED' && copied.cls, copied.tag);
const symsB = await trendSyms(pB);
gate('B: own token deduped out of trending rows', !symsB.includes('DUP') && symsB.length === 9, symsB.length + ' rows');
const rowB6 = await rowInfo(pB, 'TK6'), rowB5 = await rowInfo(pB, 'TK5');
gate('gate-warning: stated CA is exempt from the scanner (intact, unflagged)', rowB6 && rowB6.full.includes(CA) && !rowB6.warn, rowB6 && rowB6.full.slice(0, 30));
gate('gate-warning: other addresses still flagged while CA stated', rowB5 && rowB5.warn && !rowB5.full.includes(UNKNOWN_B58));
gate('B: ticker leads with own token', await pB.evaluate(() => document.querySelector('#ticker-track .tk b').textContent === 'SHIP'));
gate('B: RPC check reports account state', await until(pB, () => /account found/.test(document.getElementById('net-onchain').textContent)));
gate('CA state has ZERO effect on market (same rows A vs B, own token removed)', JSON.stringify(symsA.filter((s) => s !== 'DUP')) === JSON.stringify(symsB), 'A=' + symsA.length + ' B=' + symsB.length);
await pB.close();

const mB2 = makeMock({ ca: { state: 'stated', value: CA }, pumpFail: true });
const pB2 = await open(mB2);
gate('B: pump.fun failure leaves the DexScreener row intact', await until(pB2, () => /0\.0999/.test((document.querySelector('#own-slot .brow [data-c="price"]') || {}).textContent || ''), null, 20000));
await pB2.close();

/* ----- Failure handling ----- */
const mF = makeMock({ fail: true });
const pF = await open(mF);
gate('F: source down at first load -> offline, dashes, visible error', await until(pF, () => document.body.dataset.market === 'offline' && !document.getElementById('board-err').hidden && /—/.test(document.querySelector('#rows .brow [data-c="price"]').textContent), null, 25000));
const bo = mF.reqs.filter((u) => u.includes('token-boosts')).length;
gate('F: retries with exponential backoff (3 tries)', bo >= 3, bo + ' tries');
mF.fail = false; await pF.evaluate(() => window.__shipit.refresh());
gate('F: recovers to live', await rowsLoaded(pF));
mF.fail = true; await pF.evaluate(() => window.__shipit.refresh());
const stale = await until(pF, () => document.body.dataset.market === 'stale', null, 25000);
const fRows = (await pF.$$('#rows .brow:not(.skeleton)')).length, fErr = !(await pF.$eval('#board-err', (e) => e.hidden)), fSt = await pF.evaluate(() => document.body.dataset.market);
gate('F: refresh failure keeps last good data (stale, rows kept, error shown)', stale && fRows === 10 && fErr, `stale=${stale} rows=${fRows} err=${fErr} status=${fSt}`);
await pF.close();

/* ----- Polling ----- */
const mP = makeMock({ pollMs: 1500 });
const pP = await open(mP);
await rowsLoaded(pP); await sleep(5000);
const polls = mP.reqs.filter((u) => u.includes('token-boosts')).length;
gate('poll loop re-fetches on its own interval', polls >= 3, polls + ' fetches');
await pP.close();

/* ----- Reduced motion ----- */
const mR = makeMock({ ca: { state: 'stated', value: CA } });
const pR = await open(mR, { reduced: true });
await rowsLoaded(pR, 9);
const red = await pR.evaluate(() => {
  const names = ['.brow.own', '#ticker-track', '.halo', '.mesh', '.bot', '.pill-live .dot', '.skel-line'].map((s) => { const e = document.querySelector(s); return e ? s + '=' + getComputedStyle(e).animationName : s + '=missing'; });
  return { names, reveal: [...document.querySelectorAll('[data-reveal]')].every((e) => e.style.opacity === '' || e.style.opacity === '1'), stat: document.querySelector('[data-stat="count"]').textContent, tr: getComputedStyle(document.querySelector('.btn')).transitionDuration };
});
gate('reduced-motion: every animation is none', red.names.every((n) => n.endsWith('=none') || n.endsWith('=missing')), red.names.join(' '));
gate('reduced-motion: reveals and counters land instantly, transitions off', red.reveal && /^\d+$/.test(red.stat) && red.tr === '0s', red.stat + ' ' + red.tr);
await pR.close();

/* ----- Measurements ----- */
const measured = [];
for (const w of [360, 390, 430, 1366, 1440]) {
  const mm = makeMock({ ca: { state: 'stated', value: CA } });
  const p = await open(mm, { width: w, height: w < 500 ? 800 : 900 });
  await rowsLoaded(p, 9); await sleep(1500);
  const r = await p.evaluate((w) => {
    const q = (s) => document.querySelector(s), box = (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, r: b.right }; };
    const x = box(q('#soc-x')), g = box(q('#soc-gh')), ca = box(q('#ca-bar')), caText = q('#ca-text');
    const small = [...document.querySelectorAll('a[href], button, input, .soc')].filter((e) => !e.closest('.ticker')).filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.width < 43.5 || b.height < 43.5); }).map((e) => (e.id || e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height));
    const over = [...document.querySelectorAll('body *')].filter((e) => { const b = e.getBoundingClientRect(); return b.right > w + 1 && b.width > 0 && !e.closest('.ticker, .hero-art, header nav') && getComputedStyle(e).position !== 'fixed'; }).slice(0, 5).map((e) => e.className || e.tagName);
    const lh = parseFloat(getComputedStyle(caText).lineHeight);
    return { sw: document.documentElement.scrollWidth, x, g, ca, caFs: parseFloat(getComputedStyle(caText).fontSize), caLines: Math.round(caText.getBoundingClientRect().height / lh), small, over, caLen: caText.textContent.length, caClipped: caText.scrollWidth > caText.clientWidth + 1 };
  }, w);
  measured.push({ w, ...r });
  gate(`${w}px: no horizontal page scroll`, r.sw <= w, 'scrollWidth=' + r.sw + (r.over.length ? ' over=' + r.over.join(',') : ''));
  gate(`${w}px: X + GitHub icons present, top-right, >=44x44`, r.x.w >= 44 && r.x.h >= 44 && r.g.w >= 44 && r.g.h >= 44 && r.g.r <= w + 0.5 && r.g.r > w - 40 && r.x.y < 140 && r.g.y < 140 && r.x.x > w * 0.45, `x@${Math.round(r.x.x)},${Math.round(r.x.y)} gh@${Math.round(r.g.x)},${Math.round(r.g.y)}`);
  gate(`${w}px: CA slot at top, full address, large font, unclipped`, r.ca.y >= 0 && r.ca.y < 2 && r.caLen === CA.length && r.caFs >= 17 && !r.caClipped, `${r.caFs}px, ${r.caLines} lines`);
  gate(`${w}px: all tap targets >=44x44`, r.small.length === 0, r.small.join(' '));
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `w${w}-top.png`) }); await p.screenshot({ path: path.join(SHOTS, `w${w}-full.png`), fullPage: true }); }
  await p.close();
}
console.log('\nMEASURED (px): ' + measured.map((m) => `${m.w}: scrollW ${m.sw}, CA ${m.caFs}px/${m.caLines}ln, X ${Math.round(m.x.w)}x${Math.round(m.x.h)} @${Math.round(m.x.x)},${Math.round(m.x.y)}, GH ${Math.round(m.g.w)}x${Math.round(m.g.h)} @${Math.round(m.g.x)},${Math.round(m.g.y)}`).join('\n  '));

await browser.close(); server.close();
finish();
