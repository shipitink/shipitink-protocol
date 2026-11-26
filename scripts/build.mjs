// Build: src/ -> dist/ . Output directory is always dist/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src'), DIST = path.join(root, 'dist'), BRAND = path.join(root, 'brand');
const LOGO_SRC = path.join(BRAND, 'LOGO SHIP IT PNG...png'); // RGBA, transparent background (asset audit in tokens.css)
const fail = (m) => { console.error('BUILD FAIL: ' + m); process.exit(1); };

const token = (name) => {
  const css = fs.readFileSync(path.join(SRC, 'tokens.css'), 'utf8');
  const m = css.match(new RegExp('--' + name + ':\s*(#[0-9a-fA-F]{6})'));
  if (!m) fail('token missing: ' + name);
  return m[1];
};

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'brand'), { recursive: true });
fs.mkdirSync(path.join(DIST, 'js'), { recursive: true });

/* ---- logo: premultiplied resize (source holds pure-black transparent pixels) ---- */
const { data, info } = await sharp(LOGO_SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const pm = Buffer.from(data);
for (let i = 0; i < pm.length; i += 4) { const a = pm[i + 3] / 255; pm[i] = Math.round(pm[i] * a); pm[i + 1] = Math.round(pm[i + 1] * a); pm[i + 2] = Math.round(pm[i + 2] * a); }
const resizePM = (size) => sharp(pm, { raw: { width: info.width, height: info.height, channels: 4, premultiplied: true } })
  .resize(size, size, { kernel: 'lanczos3', fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
for (const s of [512, 256, 64]) await resizePM(s).png({ compressionLevel: 9 }).toFile(path.join(DIST, 'brand', `logo-${s}.png`));

/* ---- favicon: SVG 32x32 traced from the real pixel grid of the logo ---- */
const fav = await resizePM(32).raw().toBuffer({ resolveWithObject: true });
const fill = token('color-logo');
const levels = new Map(); // quantised alpha -> path data
for (let y = 0; y < 32; y++) {
  let x = 0;
  while (x < 32) {
    const a = fav.data[(y * 32 + x) * 4 + 3], q = Math.round(a / 16) * 16;
    if (q < 16) { x++; continue; }
    let x2 = x + 1;
    while (x2 < 32 && Math.round(fav.data[(y * 32 + x2) * 4 + 3] / 16) * 16 === q) x2++;
    levels.set(q, (levels.get(q) || '') + `M${x} ${y}h${x2 - x}v1h-${x2 - x}z`);
    x = x2;
  }
}
const groups = [...levels.entries()].sort((a, b) => b[0] - a[0]).map(([q, d]) => `<path fill-opacity="${Math.min(1, q / 255).toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}" d="${d}"/>`).join('');
fs.writeFileSync(path.join(DIST, 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" shape-rendering="crispEdges"><g fill="${fill}">${groups}</g></svg>\n`);

/* ---- copy sources; inject the register and theme colour ---- */
const copy = (rel) => fs.copyFileSync(path.join(SRC, rel), path.join(DIST, rel));
['tokens.css', 'styles.css', 'register.json'].forEach(copy);
for (const f of fs.readdirSync(path.join(SRC, 'js'))) copy('js/' + f);
const registerJson = JSON.stringify(JSON.parse(fs.readFileSync(path.join(SRC, 'register.json'), 'utf8'))).replace(/</g, '\u003c');
let html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8')
  .replace('/*REGISTER*/', registerJson)
  .replace('/*THEME*/', token('color-bg'));
fs.writeFileSync(path.join(DIST, 'index.html'), html);

/* ---- gates owned by the build: logo is in dist/ and index.html points at it ---- */
const refs = [...html.matchAll(/(?:src|href)="(brand\/[^"]+)"/g)].map((m) => m[1]);
if (!refs.includes('brand/logo-512.png')) fail('index.html does not reference brand/logo-512.png');
for (const r of new Set(refs)) if (!fs.existsSync(path.join(DIST, r))) fail('referenced file missing in dist: ' + r);
if (!fs.existsSync(path.join(DIST, 'favicon.svg'))) fail('favicon missing');
console.log('logo files in dist/brand:', fs.readdirSync(path.join(DIST, 'brand')).join(', '));
console.log('index.html brand refs:', [...new Set(refs)].join(', '));
console.log('favicon.svg bytes:', fs.statSync(path.join(DIST, 'favicon.svg')).size, '| alpha levels:', levels.size);
console.log('BUILD OK -> dist/');
