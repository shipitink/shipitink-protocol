export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Damped spring (semi-implicit Euler, 4 sub-steps). onUpdate receives the position. */
export function spring(from, to, onUpdate, { k = 170, c = 20, m = 1 } = {}) {
  if (reduced()) { onUpdate(to); return () => {}; }
  let x = from, v = 0, last = performance.now(), raf = 0, dead = false;
  const step = (now) => {
    if (dead) return;
    const dt = Math.min(0.032, (now - last) / 1000); last = now;
    for (let i = 0; i < 4; i++) { const a = (-k * (x - to) - c * v) / m; v += a * dt / 4; x += v * dt / 4; }
    if (Math.abs(x - to) < 0.0008 && Math.abs(v) < 0.0008) { onUpdate(to); return; }
    onUpdate(x); raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => { dead = true; cancelAnimationFrame(raf); };
}

/** Scroll-reveal with staggered spring entrance. */
export function initReveal() {
  const els = [...document.querySelectorAll('[data-reveal]')];
  if (reduced() || !('IntersectionObserver' in window)) return;
  const set = (el, p) => { el.style.opacity = clamp(p, 0, 1); el.style.transform = `translate3d(0,${(1 - p) * 30}px,0)`; };
  els.forEach((el) => set(el, 0));
  const pending = new Set();
  let timer = 0;
  const flush = () => {
    timer = 0;
    [...pending].forEach((el, i) => {
      pending.delete(el);
      setTimeout(() => spring(0, 1, (p) => { set(el, p); if (p === 1) { el.style.transform = ''; el.style.opacity = ''; } }), i * 75);
    });
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); pending.add(e.target); } });
    if (pending.size && !timer) timer = setTimeout(flush, 16);
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
  els.forEach((el) => io.observe(el));
}

export function initProgress() {
  const bar = document.querySelector('.progress');
  const upd = () => {
    const h = document.documentElement;
    const max = h.scrollHeight - h.clientHeight;
    bar.style.setProperty('--p', max > 0 ? clamp(scrollY / max, 0, 1).toFixed(4) : 0);
  };
  addEventListener('scroll', upd, { passive: true }); addEventListener('resize', upd); upd();
}

export function initSpotlight() {
  document.addEventListener('pointermove', (e) => {
    const t = e.target.closest && e.target.closest('.spot, .brow, .card');
    if (!t) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', (e.clientX - r.left) + 'px');
    t.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }, { passive: true });
}

/** Hero parallax: pointer + scroll, smoothed by a spring-like lerp. */
export function initParallax() {
  const art = document.getElementById('hero-art');
  if (!art || reduced()) return;
  const layers = [...art.querySelectorAll('[data-depth]')];
  let tx = 0, ty = 0, cx = 0, cy = 0, sy = 0, vis = true, raf = 0;
  art.addEventListener('pointermove', (e) => {
    const r = art.getBoundingClientRect();
    tx = ((e.clientX - r.left) / r.width - 0.5) * 2; ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
  });
  art.addEventListener('pointerleave', () => { tx = 0; ty = 0; });
  new IntersectionObserver(([e]) => { vis = e.isIntersecting; if (vis && !raf) raf = requestAnimationFrame(tick); }).observe(art);
  const tick = () => {
    raf = 0; if (!vis) return;
    cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08;
    const r = art.getBoundingClientRect();
    sy = clamp(-r.top / (r.height + innerHeight), -1, 1);
    for (const l of layers) {
      const d = parseFloat(l.dataset.depth);
      l.style.transform = `translate3d(${(cx * 18 * d).toFixed(2)}px,${(cy * 14 * d + sy * 40 * d).toFixed(2)}px,0)`;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

/** Perspective grid floor drawn with the accent token; paused off-screen / hidden. */
export function initFloor() {
  const cv = document.getElementById('floor');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim();
  let w = 0, h = 0, dpr = 1, t = 0, vis = true, raf = 0;
  const size = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    const r = cv.getBoundingClientRect(); w = r.width; h = r.height;
    cv.width = Math.max(1, w * dpr); cv.height = Math.max(1, h * dpr);
  };
  new ResizeObserver(() => { size(); draw(); }).observe(cv); size();
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const hz = h * 0.58, vx = w * 0.5;
    ctx.strokeStyle = accent; ctx.lineWidth = 1;
    // verticals converging on the vanishing point
    for (let i = -14; i <= 14; i++) {
      const bx = vx + i * w * 0.14;
      ctx.globalAlpha = 0.07 + 0.2 * (1 - Math.abs(i) / 15);
      ctx.beginPath(); ctx.moveTo(vx + i * 6, hz); ctx.lineTo(bx, h); ctx.stroke();
    }
    // horizontals sliding toward the viewer
    for (let k = 0; k < 12; k++) {
      const p = ((k + t) % 12) / 12, y = hz + (h - hz) * p * p;
      ctx.globalAlpha = 0.05 + 0.3 * p;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  const tick = () => { raf = 0; if (!vis || document.hidden) return; t += 0.012; draw(); raf = requestAnimationFrame(tick); };
  draw();
  if (reduced()) return;
  new IntersectionObserver(([e]) => { vis = e.isIntersecting; if (vis && !raf) raf = requestAnimationFrame(tick); }).observe(cv);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && vis && !raf) raf = requestAnimationFrame(tick); });
  raf = requestAnimationFrame(tick);
}

/** Count a number toward `to`; flash on change. fmt turns a number into text. */
export function countTo(el, to, fmt, { flash = true } = {}) {
  const prev = el._v;
  if (to == null) { el._v = null; el.textContent = fmt(null); return; }
  if (prev === to) return;
  const from = prev == null ? 0 : prev;
  el._v = to;
  if (el._stop) el._stop();
  if (prev != null && flash) {
    const cls = to > prev ? 'flash-up' : 'flash-down';
    el.classList.remove('flash-up', 'flash-down'); void el.offsetWidth; el.classList.add(cls);
  }
  if (reduced() || document.hidden) { el.textContent = fmt(to); return; }
  const t0 = performance.now(), dur = 800;
  let raf = 0, dead = false;
  el._stop = () => { dead = true; cancelAnimationFrame(raf); };
  const step = (now) => {
    if (dead) return;
    const p = clamp((now - t0) / dur, 0, 1), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (p < 1) raf = requestAnimationFrame(step); else el.textContent = fmt(to);
  };
  raf = requestAnimationFrame(step);
}
