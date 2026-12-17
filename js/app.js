/* Brian Larson — strategy portfolio
   Views: home (Drift), case (Drift <-> Presentation), locked case, about.
   No build step. Data comes from js/data.js (window.BLP); locked cases from locked/*.js. */
(() => {
'use strict';

const D = window.BLP;
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const hdrMid = $('#hdrMid');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EDGE = { sm: 420, md: 1100, lg: 2000 };
const CASES = D.cases;
const bySlug = Object.fromEntries(CASES.map(g => [g.slug, g]));
const unlocked = {}; // slug -> decrypted case, while the tab stays open
const pad = (n, w = 3) => String(n).padStart(w, '0');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- small helpers ---------- */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}
const src = (ref, size) => `img/${ref}-${size}.webp`;
function srcset(ref, r) {
  return ['sm', 'md', 'lg'].map(s => `${src(ref, s)} ${Math.round(r >= 1 ? EDGE[s] : EDGE[s] * r)}w`).join(', ');
}
function imgEl(ref, r, { sizes = '50vw', alt = '', eager = false } = {}) {
  const im = new Image();
  im.width = 1000; im.height = Math.round(1000 / r);
  im.alt = alt; im.decoding = 'async'; im.draggable = false;
  if (!eager) im.loading = 'lazy';
  im.sizes = sizes; im.srcset = srcset(ref, r); im.src = src(ref, 'md');
  return im;
}
// Any frame: an image on disk, a decrypted image (locked cases), or a grey box for work still to find.
// a small line-drawn padlock that takes the text colour; screen readers hear "locked"
function lockIcon() {
  const w = h('span', { class: 'lockico' });
  w.innerHTML = '<svg viewBox="0 0 16 18" aria-hidden="true"><rect x="2" y="8" width="12" height="9" rx="1.5"/><path d="M5 8V5.5a3 3 0 0 1 6 0V8"/></svg><span class="sr">, locked</span>';
  return w;
}
function frameNode(f, opts = {}) {
  if (f.need) return h('div', { class: 'need', style: `aspect-ratio:${f.r}`, role: 'img', 'aria-label': `Image to come: ${f.need}` }, h('span', { text: f.need }));
  if (f.v) { // a film: plays silently on a loop once it's on screen
    const v = h('video', { muted: true, loop: true, playsinline: true, preload: 'none', poster: f.poster, 'aria-label': opts.alt || '' });
    v.muted = true; v.src = f.v; v.style.aspectRatio = f.r;
    if (f.clip) v.style.borderRadius = f.clip; // device renders keep the device's own corners
    if (!reduce) { const io = new IntersectionObserver(es => es.forEach(e => (e.isIntersecting ? v.play().catch(() => {}) : v.pause()))); io.observe(v); onCleanup(() => io.disconnect()); }
    return v;
  }
  const one = (data, ref) => {
    if (data) { const im = new Image(); im.src = data; im.alt = opts.alt || ''; im.decoding = 'async'; im.draggable = false; return im; }
    return imgEl(ref, f.r, opts);
  };
  const base = one(f.data, f.ref);
  if (f.swapData || f.swapRef) { // a paper version and a blue version: CSS shows the one that matches the site
    const alt = one(f.swapData, f.swapRef); alt.alt = ''; alt.setAttribute('aria-hidden', 'true');
    base.classList.add('sw-paper'); alt.classList.add('sw-blue');
    const wrap = h('span', { class: 'sw-pair' }, base, alt);
    return wrap;
  }
  return base;
}
const hasImg = f => !!(f.ref || f.data);
const rOf = ref => { for (const c of CASES) for (const f of c.f || []) if (f.ref === ref) return f.r; return 1.5; };
const showable = f => !f.slide && !f.press && !f.scroll && !f.phone && !f.plain; // the index shows finished work, never strategy slides
const cover = g => ((g.f || []).find(f => f.ref && showable(f)) || null);
// Same seed, same layout: every visitor sees the arrangement Brian approved.
function rng(seed) {
  let a = 2166136261;
  for (const c of seed) { a ^= c.charCodeAt(0); a = Math.imul(a, 16777619); }
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ---------- per-view cleanup, scroll ticker ---------- */
let cleanups = [];
const onCleanup = fn => cleanups.push(fn);
function listen(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  onCleanup(() => target.removeEventListener(type, fn, opts));
}
const tickers = new Set();
let ticking = false;
function requestTick() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => { ticking = false; tickers.forEach(f => f()); });
}
addEventListener('scroll', requestTick, { passive: true });
addEventListener('resize', requestTick);
function onTick(fn) { tickers.add(fn); onCleanup(() => tickers.delete(fn)); }
function onResize(fn) {
  let t, w = innerWidth;
  listen(window, 'resize', () => {
    if (innerWidth === w) return; // ignore mobile URL-bar height changes
    w = innerWidth; clearTimeout(t); t = setTimeout(fn, 160);
  });
}
const pageTop = el => el.getBoundingClientRect().top + scrollY;

// Photos drift at slightly different speeds as the page scrolls. items: [{el, cy, s, set(par)}]
function parallax(items) {
  if (reduce) return;
  const vis = new Set();
  const io = new IntersectionObserver(es => es.forEach(e => {
    const it = e.target.__px;
    if (e.isIntersecting) vis.add(it); else vis.delete(it);
  }), { rootMargin: '25% 0px' });
  items.forEach(it => { it.el.__px = it; io.observe(it.el); });
  onCleanup(() => io.disconnect());
  onTick(() => {
    const mid = scrollY + innerHeight / 2;
    vis.forEach(it => it.set((it.cy - mid) * it.s));
  });
}

/* ---------- menu (Index) ---------- */
const menu = $('#menu');
const menuBtn = $('#menuBtn');
const cursor = $('#menuCursor');
const cursorImg = $('#menuCursorImg');
let menuOpen = false, lastFocus = null, cur = null;

function buildMenu() {
  const list = $('#menuList');
  CASES.forEach((g, i) => {
    const c = g.menuRef ? { ref: g.menuRef, r: ((g.f || []).find(f => f.ref === g.menuRef) || {}).r || 1 } : cover(g);
    list.append(h('a', { class: 'menu__row', href: `#/g/${g.slug}`, 'data-ref': c ? c.ref : '', 'data-r': c ? c.r : '', 'data-slug': g.slug, style: `--i:${i}` },
      h('span', { class: 'menu__n', text: pad(i + 1, 2) }),
      h('b', { text: g.title }),
      h('span', { class: 'menu__cat', text: g.locked ? `${g.cat} · Locked` : g.cat })));
  });
  $('#menuMail').textContent = D.about.email;
  $('#menuMail').href = `mailto:${D.about.email}`;
  $('#menuIn').href = D.about.linkedin;

  menuBtn.addEventListener('click', () => (menuOpen ? closeMenu() : openMenu()));
  menu.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && menuOpen) closeMenu(); });

  // the photo that follows the cursor
  list.addEventListener('pointerover', e => {
    const row = e.target.closest('.menu__row');
    if (!row || e.pointerType === 'touch') return;
    if (!row.dataset.ref) { cursor.classList.remove('is-on'); return; } // locked cases show no imagery
    if (cursorImg.dataset.ref !== row.dataset.ref) {
      cursorImg.dataset.ref = row.dataset.ref;
      cursorImg.style.aspectRatio = row.dataset.r;
      cursorImg.src = src(row.dataset.ref, 'md');
    }
    cursor.classList.add('is-on');
  });
  list.addEventListener('pointerleave', () => cursor.classList.remove('is-on'));
  menu.addEventListener('pointermove', e => {
    if (!cur) cur = { x: e.clientX, y: e.clientY, tx: e.clientX, ty: e.clientY };
    cur.tx = e.clientX; cur.ty = e.clientY;
  });
}
function cursorLoop() {
  if (!menuOpen) return;
  if (cur) {
    cur.x += (cur.tx - cur.x) * 0.16; cur.y += (cur.ty - cur.y) * 0.16;
    const w = cursor.offsetWidth, hh = cursor.offsetHeight;
    const x = clamp(cur.x + 28, 8, innerWidth - w - 8);
    const y = clamp(cur.y - hh / 2, 8, innerHeight - hh - 8);
    const rot = clamp((cur.tx - cur.x) * 0.06, -7, 7);
    cursor.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${rot}deg)`;
  }
  requestAnimationFrame(cursorLoop);
}
function openMenu() {
  menuOpen = true; lastFocus = document.activeElement;
  menu.hidden = false;
  const here = parse();
  menu.querySelectorAll('.menu__row').forEach(a => {
    const on = here.name === 'gallery' ? a.dataset.slug === here.g.slug : here.name === 'about' && a.id === 'menuAll';
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  void menu.offsetWidth; // so the open transition runs
  document.body.classList.add('menu-open');
  menuBtn.textContent = 'Close'; menuBtn.setAttribute('aria-expanded', 'true');
  cursorLoop();
}
function closeMenu(instant) {
  if (!menuOpen) return;
  menuOpen = false;
  document.body.classList.remove('menu-open');
  cursor.classList.remove('is-on');
  menuBtn.textContent = 'Menu'; menuBtn.setAttribute('aria-expanded', 'false');
  setTimeout(() => { if (!menuOpen) menu.hidden = true; }, instant || reduce ? 0 : 720);
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}

/* ---------- full-screen viewer ---------- */
const lb = { el: $('#lb'), img: $('#lbImg'), count: $('#lbCount'), items: [], i: 0, open: false, back: null };
function showLb(i) {
  lb.i = (i + lb.items.length) % lb.items.length;
  const it = lb.items[lb.i];
  lb.img.alt = it.alt;
  const blue = document.documentElement.classList.contains('swap') && (it.swapData || it.swapRef);
  lb.img.srcset = ''; lb.img.src = blue ? (it.swapData || src(it.swapRef, 'lg')) : (it.data || src(it.ref, 'lg'));
  lb.count.textContent = `${pad(lb.i + 1, 2)} / ${pad(lb.items.length, 2)}`;
}
function openLightbox(items, i) {
  lb.items = items; lb.open = true; lb.back = document.activeElement;
  lb.el.hidden = false; document.body.classList.add('lb-open');
  showLb(i); $('#lbClose').focus();
}
function closeLightbox() {
  if (!lb.open) return;
  lb.open = false; lb.el.hidden = true; document.body.classList.remove('lb-open');
  lb.img.removeAttribute('src');
  if (lb.back && lb.back.focus) lb.back.focus({ preventScroll: true });
}
$('#lbClose').addEventListener('click', closeLightbox);
$('#lbPrev').addEventListener('click', () => showLb(lb.i - 1));
$('#lbNext').addEventListener('click', () => showLb(lb.i + 1));
lb.img.addEventListener('click', () => showLb(lb.i + 1));
addEventListener('keydown', e => {
  if (!lb.open) return;
  if (e.key === 'Escape') closeLightbox();
  else if (e.key === 'ArrowRight') showLb(lb.i + 1);
  else if (e.key === 'ArrowLeft') showLb(lb.i - 1);
});

/* ---------- arrow pointer ---------- */
// Follows the mouse exactly, tip on the hotspot. Black, turning orange over anything clickable or movable.
(() => {
  const el = $('#cursor');
  if (!el || !matchMedia('(pointer: fine)').matches) return;
  const TIP = 8;
  const HOT = 'a, button:not(.ball), .ph img, .ph .need, .ph__grip, .cluster';
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    document.documentElement.classList.add('has-cursor');
    el.style.transform = `translate(${e.clientX - TIP}px, ${e.clientY - TIP}px)`;
    el.classList.add('is-on');
  }, { passive: true });
  addEventListener('pointerover', e => {
    if (e.pointerType === 'mouse') el.classList.toggle('is-hot', !!(e.target.closest && e.target.closest(HOT)));
  }, { passive: true });
  document.addEventListener('mouseleave', () => el.classList.remove('is-on'));
  addEventListener('blur', () => el.classList.remove('is-on'));
})();

/* ---------- colour swap and the footer ball ---------- */
// Knocking the ball in the footer swaps the paper and the blue across the whole site.
// The choice sticks while the tab stays open.
const docEl = document.documentElement;
const themeMeta = $('meta[name="theme-color"]');
function setSwap(on, animate) {
  if (animate && !reduce) {
    docEl.classList.add('swapping');
    setTimeout(() => docEl.classList.remove('swapping'), 520);
  }
  docEl.classList.toggle('swap', on);
  if (themeMeta) themeMeta.content = on ? '#2B35F5' : '#F3F0E8';
  try { sessionStorage.setItem('blp-swap', on ? '1' : '0'); } catch (_) { /* storage can be blocked */ }
}
// every visit opens on paper with ink type and the blue dot; blue mode is never carried over
try { sessionStorage.removeItem('blp-swap'); } catch (_) { /* fine */ }
const flipSwap = () => setSwap(!docEl.classList.contains('swap'), true);

// The ball drifts around inside the footer, behind the wordmark, bouncing off its edges.
// The pointer (or a finger) works like a paddle, with the same rules as note-for-jack: one hit
// turns the ball away from the pointer along one axis and swaps the colours, and it can't be hit
// again until it has cleared the pointer and a short cooldown has passed.
// Its position is set with the `translate` property, not `transform`, so that the hover `scale`
// grows it in place. (With `transform`, a scale also multiplies the position and the ball leaps.)
function footerBall(ftr) {
  const ball = h('button', { class: 'ball', type: 'button', 'aria-label': 'Swap the site’s paper and blue' });
  ftr.append(ball);
  if (reduce) { // no drifting: it sits still and works as a plain button
    ball.classList.add('ball--still');
    listen(ball, 'click', flipSwap);
    return;
  }
  listen(ball, 'click', e => { if (e.detail === 0) flipSwap(); }); // keyboard only; the pointer swaps on contact
  const SPEED = 78;      // px per second
  const HALO = 14;       // how close the pointer has to get
  const REARM = 20;      // the ball must clear the pointer by this much before it can be hit again
  const COOLDOWN = 380;  // ms between hits
  const dir = () => (Math.random() > .5 ? 1 : -1);
  let W = 0, H = 0, sz = 0, x = 0, y = 0, placed = false;
  let vx = dir() * (1 + Math.random() * .4) * SPEED, vy = dir() * (.7 + Math.random() * .4) * SPEED;
  let px = -1, py = -1, armed = true, lastHit = 0, raf = 0, last = 0, visible = false, over = false;
  const measure = () => {
    W = ftr.clientWidth; H = ftr.clientHeight; sz = ball.offsetWidth;
    if (!placed) { x = W * (.5 + Math.random() * .4) - sz; y = H * (.08 + Math.random() * .3); placed = true; }
  };
  const tick = now => {
    raf = 0;
    if (!visible) return;
    const dt = Math.min(.05, last ? (now - last) / 1000 : 0); last = now;
    x += vx * dt; y += vy * dt;
    if (x < 0) { x = 0; vx = Math.abs(vx); }
    if (y < 0) { y = 0; vy = Math.abs(vy); }
    if (x + sz > W) { x = W - sz; vx = -Math.abs(vx); }
    if (y + sz > H) { y = H - sz; vy = -Math.abs(vy); }
    let on = false;
    if (px >= 0) {
      const b = ftr.getBoundingClientRect(), r = sz / 2;
      const dx = x + r - (px - b.left), dy = y + r - (py - b.top), dist = Math.hypot(dx, dy), hit = r + HALO;
      on = dist <= r;
      if (armed && dist < hit && dist > 0) {
        // bounce away along whichever axis the pointer came in on
        if (Math.abs(dx) >= Math.abs(dy)) vx = dx >= 0 ? Math.abs(vx) : -Math.abs(vx);
        else vy = dy >= 0 ? Math.abs(vy) : -Math.abs(vy);
        flipSwap();
        armed = false; lastHit = now;
      } else if (!armed && dist >= hit + REARM && now - lastHit >= COOLDOWN) {
        armed = true;
      }
    }
    if (on !== over) { over = on; ball.classList.toggle('is-over', on); } // grows a touch while the pointer is on it
    ball.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    raf = requestAnimationFrame(tick);
  };
  const io = new IntersectionObserver(es => {
    visible = es[0].isIntersecting;
    if (visible && !raf) { measure(); last = 0; raf = requestAnimationFrame(tick); }
  });
  io.observe(ftr);
  onResize(measure);
  listen(window, 'pointermove', e => { if (e.pointerType === 'mouse') { px = e.clientX; py = e.clientY; } }, { passive: true });
  listen(document, 'mouseleave', () => { px = py = -1; });
  let swallowUntil = 0;
  const touch = e => {
    if (!e.touches.length) return;
    px = e.touches[0].clientX; py = e.touches[0].clientY;
    if (e.type === 'touchstart') {
      const b = ftr.getBoundingClientRect(), r = sz / 2;
      if (Math.hypot(x + r - (px - b.left), y + r - (py - b.top)) < r + HALO) swallowUntil = performance.now() + 700;
    }
  };
  listen(ftr, 'click', e => { if (performance.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
  listen(window, 'touchstart', touch, { passive: true });
  listen(window, 'touchmove', touch, { passive: true });
  const untouch = () => { px = py = -1; };
  listen(window, 'touchend', untouch); listen(window, 'touchcancel', untouch);
  onCleanup(() => { visible = false; cancelAnimationFrame(raf); io.disconnect(); });
}

/* ---------- footer ---------- */
function footer() {
  const latest = CASES[0];
  const row = (a, b) => h('div', { class: 'ftr__row' }, a, b);
  const ext = (href, text) => h('a', { href, target: '_blank', rel: 'noopener', text });
  const el = h('footer', { class: 'ftr' },
    h('a', { class: 'ftr__mark wide', href: '#/', 'aria-label': 'Brian Larson, home' }, 'Brian', h('br'), 'Larson'),
    h('nav', { class: 'ftr__table', 'aria-label': 'Footer' },
      row(h('a', { href: '#/', text: 'Home' }), h('a', { href: '#/about', text: 'About' })),
      row(h('a', { href: '#/about', text: 'Speaking and writing' }), ext(D.about.linkedin, 'LinkedIn')),
      row(h('a', { href: `#/g/${latest.slug}`, text: `Latest: ${latest.title}` }), h('a', { href: `mailto:${D.about.email}`, text: D.about.email })),
      row(h('span', { text: 'Portland, Oregon' }), ext(D.about.photography, 'Photography'))),
    h('p', { class: 'ftr__copy', text: `© ${new Date().getFullYear()} Brian Larson` }));
  footerBall(el);
  return el;
}

/* ====================================================================
   HOME: Drift
   ==================================================================== */
function home() {
  const mobile = () => innerWidth < 700;

  // hero
  const last = { ref: D.hero, r: rOf(D.hero) };
  // The intro runs through the work, then lands on a single signal-blue dot between the two words.
  const frameEl = h('div', { class: 'hero__frame', role: 'button', tabindex: '0', 'aria-label': 'Swap the site’s paper and blue' }, h('div', { class: 'hero__solid' }));
  // Once the intro has landed, the dot is a switch: it flips paper and blue, the same as the footer ball, and stays put.
  const dotSwap = e => {
    if (!frameEl.parentNode || !frameEl.parentNode.classList.contains('hero--dot')) return;
    if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); }
    flipSwap();
  };
  frameEl.addEventListener('click', dotSwap);
  frameEl.addEventListener('keydown', dotSwap);
  const hero = h('section', { class: 'hero hero--pre', 'aria-label': 'Brian Larson, strategy' },
    h('div', { class: 'hero__word hero__word--l wide', text: 'Brian Larson' }),
    frameEl,
    h('div', { class: 'hero__word hero__word--r wide', text: 'Strategy' }),
    h('p', { class: 'hero__line', text: D.about.statement }),
    h('p', { class: 'hero__scroll', text: 'Scroll ↓' }));

  // Intro. A full-bleed photo holds for a beat, then the frame starts pulling back to the centre
  // straight away while the photos cut through, unhurried at first and speeding up into the
  // landing. The wordmark comes into focus as the frame clears it.
  // Plays once per browser tab; coming back to the homepage skips straight to the end.
  const INTRO = {
    photos: innerWidth < 700 ? 14 : 24, // how many photos it runs through (fewer on phones, to save data)
    hold: 450,                          // ms the first photo sits full screen before anything moves
    from: 170,                          // ms per photo at the start of the run
    to: 62,                             // ms per photo at its fastest
    land: [90, 130, 190],               // ms for the last few photos, easing off into the landing
  };
  // The blast draws on every image from the open cases (locked cases never appear).
  // Images shaped like the screen are preferred.
  const IN = {};
  function introPicks(count, landscape, lead) {
    // a hand-picked run, in order, when there is one
    if (D.introRun && D.introRun.length) return D.introRun.filter(x => x.ref !== lead);
    // every image from the open cases, grouped by case so neighbouring cuts come from different projects
    const lists = CASES.filter(g => !g.locked).map(g => g.f.filter(f => f.ref && showable(f) && f.ref !== D.hero).map(f => ({ ref: f.ref, r: f.r })));
    const skip = new Set([lead]);
    const pool = [];
    for (let i = 0, more = true; more; i++) { // interleave, so neighbouring photos come from different projects
      more = false;
      for (const l of lists) if (i < l.length) { more = true; if (!skip.has(l[i].ref)) pool.push(l[i]); }
    }
    const fits = x => (landscape ? x.r > 1.1 : x.r < .9);
    const spread = (arr, k) => (k >= arr.length ? arr : Array.from({ length: k }, (_, i) => arr[Math.round(i * (arr.length - 1) / Math.max(1, k - 1))]));
    const good = pool.filter(fits);
    if (good.length >= count) return spread(good, count);
    const rest = new Set(spread(pool.filter(x => !fits(x)), count - good.length));
    return pool.filter(x => fits(x) || rest.has(x));
  }

  let alive = true;
  onCleanup(() => { alive = false; document.body.classList.remove('intro'); });
  let seen = false;
  try { seen = sessionStorage.getItem('blp-intro') === '1'; } catch (_) { /* storage can be blocked */ }
  const saveData = navigator.connection && navigator.connection.saveData;
  const skipIntro = () => {
    document.body.classList.remove('intro');
    hero.style.removeProperty('--f');
    hero.classList.remove('hero--pre');
    hero.classList.add('hero--dot');
    if (frameEl.animate && !reduce) frameEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
  };
  if (reduce || seen || saveData || !frameEl.animate) {
    skipIntro();
  } else {
    document.body.classList.add('intro');
    hero.style.setProperty('--f', 0);
    (async () => {
      // every photo is stacked in the frame and decoded up front, so each cut is instant
      const big = innerWidth * (devicePixelRatio || 1) > 1300 ? 'lg' : 'md';
      const wide = innerWidth >= innerHeight;
      const picks = introPicks(INTRO.photos + 1, wide, null);
      const lead = (picks[0] && picks[0].ref) || last.ref;
      const seq = [{ ref: lead, size: big }, ...introPicks(INTRO.photos, wide, lead).map(x => ({ ref: x.ref, size: 'md' }))];
      const layers = seq.map(f => {
        const im = new Image();
        im.alt = ''; im.className = 'hero__layer'; im.draggable = false; im.src = src(f.ref, f.size);
        return im;
      });
      const solid = h('div', { class: 'hero__layer hero__solid' });
      layers.push(solid);
      frameEl.append(...layers);
      const ok = new Set([solid]);
      const ready = layers.map(im => im === solid ? Promise.resolve() : (im.decode ? im.decode() : new Promise((res, rej) => { im.onload = res; im.onerror = rej; })).then(() => ok.add(im), () => {}));
      const ends = [ready[0], ready[ready.length - 1]];
      await Promise.race([Promise.all(ready), wait(2400)]);
      await Promise.race([Promise.all(ends), wait(2500)]);
      if (!alive) return;
      // on a slow connection, go with whatever has arrived
      layers.filter(im => !ok.has(im)).forEach(im => { im.removeAttribute('src'); im.remove(); });
      const use = layers.filter(im => ok.has(im));
      if (!ok.has(layers[0]) || !ok.has(layers[layers.length - 1])) { use.forEach(im => im.remove()); skipIntro(); return; }

      // where the frame ends up: straight into the dot, no stop at a rectangle on the way
      frameEl.style.transition = 'none';
      hero.classList.add('hero--dot');
      const fin = frameEl.getBoundingClientRect();
      hero.classList.remove('hero--dot');
      const rad0 = parseFloat(getComputedStyle(frameEl).borderRadius) || 10;
      const size = (pp, ms, ease) => {
        const W = hero.clientWidth, H = hero.clientHeight;
        frameEl.style.transition = ms ? `width ${ms}ms ${ease}, height ${ms}ms ${ease}, border-radius ${ms}ms cubic-bezier(.45,0,.35,1)` : 'none';
        frameEl.style.width = `${W + (fin.width - W) * pp}px`;
        frameEl.style.height = `${H + (fin.height - H) * pp}px`;
        frameEl.style.borderRadius = pp ? `${fin.width / 2}px` : `${rad0}px`;
      };
      // when each photo appears, in ms from the start: the gaps shrink steadily from INTRO.from to
      // INTRO.to, then the last few (INTRO.land) open up again so it lands gently
      const M = use.length - 2;
      const land = INTRO.land.slice(-Math.min(INTRO.land.length, Math.max(0, M - 2)));
      const run = M - land.length;
      const cut = [0, INTRO.hold];
      for (let k = 1; k <= M; k++) {
        const li = k - run - 1;
        cut.push(cut[k] + (li >= 0 ? land[li] : INTRO.from * Math.pow(INTRO.to / INTRO.from, run > 1 ? (k - 1) / (run - 1) : 1)));
      }
      const landAt = cut[cut.length - 1];
      const pullAt = INTRO.hold;                     // the frame starts pulling back with the first cut
      const pullMs = landAt - pullAt + 140;          // and arrives just after the last one
      const total = pullAt + pullMs + 200;

      size(0, 0);
      let cur = use[0], idx = 0, pulled = false, landed = false;
      cur.style.opacity = 1;
      void frameEl.offsetWidth;
      hero.classList.remove('hero--pre');
      frameEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
      use[0].animate([{ transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 900, easing: 'cubic-bezier(.2,.7,.2,1)' });
      const t0 = performance.now();
      await new Promise(done => {
        const tick = now => {
          if (!alive) return done();
          const e = now - t0;
          let i = idx;
          while (i + 1 < cut.length && e >= cut[i + 1]) i++;
          if (i !== idx) {
            const next = use[i];
            if (next === solid) { // the blue melts in over the last photo rather than cutting
              next.style.transition = 'opacity 420ms ease-in-out'; next.style.opacity = 1;
            } else { cur.style.opacity = 0; next.style.opacity = 1; }
            cur = next; idx = i;
          }
          if (!pulled && e >= pullAt) {
            pulled = true;
            size(1, pullMs, 'cubic-bezier(.3,.1,.3,1)'); // moving from the first cut, easing into the landing
            // the wordmark travels in with the frame on the same clock, so all three land together,
            // with only a whisper of overshoot as they settle
            hero.style.transition = `grid-template-columns ${pullMs}ms cubic-bezier(.3,.1,.3,1.22), grid-template-rows ${pullMs}ms cubic-bezier(.3,.1,.3,1.22)`;
            hero.classList.add('hero--dot');
            hero.style.setProperty('--ft', `${pullMs}ms`);
            hero.style.setProperty('--f', 1);        // the wordmark comes into focus over the pull
          }
          if (!landed && e >= landAt) { landed = true; document.body.classList.remove('intro'); }
          if (e >= total) return done();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      if (!alive) return;
      hero.classList.add('hero--dot');
      Object.assign(frameEl.style, { transition: 'none', width: '', height: '', borderRadius: '' });
      void frameEl.offsetWidth; frameEl.style.transition = '';
      hero.style.removeProperty('--ft');
      hero.style.transition = '';
      use.forEach(im => im.remove()); // the solid underneath matches the last layer
      try { sessionStorage.setItem('blp-intro', '1'); } catch (_) { /* fine */ }
    })();
  }

  // clusters, in three runs with a line of copy between them
  const field = h('div', { class: 'field' });
  const clusters = CASES.map((g, i) => {
    // Locked cases get neutral covers, never client imagery. Open cases show their first images,
    // with grey boxes standing in for anything still to find.
    const picks = g.idx && g.idx.length ? g.idx : g.locked ? ((g.f || []).length ? g.f.slice(0, 3) : g.covers.map(r => ({ r, cover: true })))
      : [...g.f.filter(f => hasImg(f) && showable(f)), ...g.f.filter(f => f.need)].slice(0, 3);
    const photos = picks.map((p, k) => {
      const im = p.cover ? h('div', { class: 'cover', style: `aspect-ratio:${p.r}` }, k === 0 ? h('span', { text: 'Locked' }) : null) : frameNode(p, { alt: k === 0 ? `${g.title}, ${g.cat.toLowerCase()}` : '' });
      const el = h('div', { class: 'cph', style: `transition-delay:${k * 90}ms` }, im, g.locked && !p.cover && k === 0 ? h('span', { class: 'cph__lock', text: 'Locked' }) : null);
      return { el, im, r: p.r, clip: p.clip };
    });
    const label = h('span', { class: 'cluster__label' }, h('span', { class: 'cluster__title' }, g.title, g.locked ? lockIcon() : null), h('span', { class: 'cluster__cat', text: g.cat }));
    const el = h('a', { class: 'cluster', href: `#/g/${g.slug}` }, photos.map(p => p.el), label);
    return { g, el, photos, label, i };
  });
  const groups = [clusters.slice(0, 5), clusters.slice(5, 10), clusters.slice(10)].map(cs => ({ cs, el: h('div', { class: 'group' }, cs.map(c => c.el)) }));
  const lines = ['Brand, creative and digital experience. Positioning, campaigns, launches and the details that carry them.', 'Before agencies, I ran marketing on the brand side. Before that, I studied chemistry.'];
  groups.forEach((gr, i) => {
    field.append(gr.el);
    if (lines[i]) field.append(h('p', { class: 'statement wide', text: lines[i] }));
  });

  view.append(hero, field, footer());

  // place one cluster's photos inside a box of width w; returns its height
  function layoutCluster(c, w, rnd) {
    const P = c.photos, k = P.length, v = rnd();
    const hOf = (p, f) => (f * w) / p.r;
    const fit = (p, f) => (p.r < 0.9 ? f * 0.66 : f); // portraits get narrower so they don't tower
    let spec;
    if (k === 1) {
      spec = [{ x: .08, f: fit(P[0], .84), y: 0, z: 1, s: .04 }];
    } else if (k === 2) {
      const f1 = fit(P[0], .8), f2 = fit(P[1], .54);
      // two tall screens (phones) sit side by side, close together, instead of far apart on a diagonal
      if (P[0].r < 0.9 && P[1].r < 0.9) spec = [{ x: .1, f: .4, y: 0, z: 1, s: .035 }, { x: .54, f: .38, y: hOf(P[0], .4) * .16, z: 2, s: -.05 }];
      else spec = v < .5
        ? [{ x: 1 - f1, f: f1, y: 0, z: 1, s: .035 }, { x: 0, f: f2, y: hOf(P[0], f1) * .52, z: 2, s: -.07 }]
        : [{ x: 0, f: f1, y: hOf(P[1], f2) * .42, z: 1, s: .035 }, { x: 1 - f2, f: f2, y: 0, z: 2, s: -.07 }];
    } else {
      const f1 = fit(P[0], .9), f2 = fit(P[1], .5), f3 = fit(P[2], .44);
      if (v < .5) {
        const top = Math.max(hOf(P[1], f2), hOf(P[2], f3) + w * .06) * .8;
        spec = [{ x: (1 - f1) / 2, f: f1, y: top, z: 1, s: .03 }, { x: .04, f: f2, y: 0, z: 2, s: -.06 }, { x: .96 - f3, f: f3, y: w * .06, z: 3, s: .09 }];
      } else {
        const h1 = hOf(P[0], f1);
        spec = [{ x: 1 - f1, f: f1, y: 0, z: 1, s: .03 }, { x: 0, f: f2, y: h1 * .5, z: 2, s: -.06 }, { x: Math.min(.64, 1 - f3), f: f3, y: h1 * .88, z: 3, s: .09 }];
      }
    }
    // the Locked badge rides on whichever photo sits on top, so it's never covered
    const lock = c.el.querySelector('.cph__lock');
    if (lock) P[spec.reduce((a, sp, i) => (sp.z > spec[a].z ? i : a), 0)].el.append(lock);
    let bottom = 0;
    spec.forEach((sp, i) => {
      const p = P[i], pw = sp.f * w, ph = pw / p.r;
      Object.assign(p.el.style, { left: `${sp.x * w}px`, top: `${sp.y}px`, width: `${pw}px`, zIndex: sp.z });
      if (p.im.tagName === 'IMG' && p.im.srcset) p.im.sizes = `${Math.ceil(pw)}px`;
      if (p.clip) { p.el.style.borderRadius = p.clip; p.im.style.borderRadius = p.clip; } // device renders keep the device's own corners
      p.y = sp.y; p.h = ph; p.s = sp.s;
      bottom = Math.max(bottom, sp.y + ph);
    });
    c.label.style.top = `${bottom + 24}px`;
    return bottom + 24 + 46;
  }

  function layout() {
    // One cluster per band, alternating sides, each only slightly overlapping the last: room to breathe.
    const m = mobile();
    groups.forEach((gr, gi) => {
      const W = gr.el.clientWidth;
      const base = m ? W * 0.88 : W * 0.5;
      let y = m ? 0 : innerHeight * 0.12, prevH = 0;
      gr.cs.forEach((c, j) => {
        const rnd = rng(c.g.slug + ':home');
        const right = (j + gi) % 2 === 1;
        const w = Math.min(W * (m ? 0.94 : 0.62), base * (0.88 + rnd() * 0.3));
        const hgt = layoutCluster(c, w, rnd);
        const inset = W * (m ? 0.02 : 0.03 + rnd() * 0.1);
        const x = m ? (right ? W - w - inset : inset) : (right ? W - w - inset : inset);
        if (j > 0) y += m ? 96 : -prevH * (0.18 + rnd() * 0.12) + innerHeight * (0.16 + rnd() * 0.14);
        Object.assign(c.el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${hgt}px` });
        c.el.classList.toggle('cluster--r', right);
        y += hgt; prevH = hgt;
      });
      gr.el.style.height = `${y + (m ? 40 : innerHeight * 0.12)}px`;
    });
    // remember where each photo sits on the page, for the drift
    clusters.forEach(c => {
      const top = pageTop(c.el);
      c.photos.forEach(p => { p.cy = top + p.y + p.h / 2; });
    });
  }
  layout();
  onResize(layout);

  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  clusters.forEach(c => io.observe(c.el));
  onCleanup(() => io.disconnect());

  parallax(clusters.flatMap(c => c.photos.map(p => ({ el: p.el, get cy() { return p.cy; }, get s() { return mobile() ? p.s * 0.4 : p.s; }, set: v => { p.el.style.translate = `0 ${v.toFixed(1)}px`; } }))));

  onTick(() => {
    const p = clamp(scrollY / innerHeight, 0, 1);
    hero.style.setProperty('--p', p.toFixed(3));
    document.body.classList.toggle('scrolled', scrollY > innerHeight * 0.72);
  });
  onCleanup(() => document.body.classList.remove('scrolled'));
}

/* ====================================================================
   GALLERY: Drift <-> Contact Sheet
   ==================================================================== */
const saved = {}; // a visitor's rearrangements, kept while the tab stays open

const PAT_D = [
  [{ x: .05, w: .24, dy: .12 }, { x: .27, w: .36, dy: .46 }, { x: .70, w: .25, dy: 0 }],
  [{ x: .02, w: .40, dy: .04 }, { x: .41, w: .16, dy: .36 }, { x: .61, w: .36, dy: .16 }],
  [{ x: .12, w: .27, dy: 0 }, { x: .46, w: .48, dy: .22 }],
  [{ x: 0, w: .30, dy: .22 }, { x: .33, w: .27, dy: 0 }, { x: .66, w: .31, dy: .36 }],
  [{ x: .07, w: .50, dy: 0 }, { x: .54, w: .19, dy: .52 }, { x: .76, w: .21, dy: .1 }],
  [{ x: .16, w: .21, dy: .3 }, { x: .41, w: .23, dy: 0 }, { x: .69, w: .29, dy: .18 }],
];
const PAT_M = [
  [{ x: 0, w: .66, dy: 0 }, { x: .50, w: .50, dy: .64 }],
  [{ x: .26, w: .74, dy: 0 }, { x: 0, w: .44, dy: .72 }],
  [{ x: .07, w: .86, dy: 0 }],
  [{ x: 0, w: .50, dy: .12 }, { x: .46, w: .54, dy: 0 }],
];

function gallery(route) {
  if (route.g.locked && !unlocked[route.g.slug]) return lockView(route);
  const g = route.g.locked ? unlocked[route.g.slug] : route.g;
  const gi = CASES.indexOf(route.g);
  const next = CASES[(gi + 1) % CASES.length];
  const zoom = []; // every still, in page order, for the full-screen viewer

  // A tall page shown as a working prototype: a window you can scroll, which drifts down on its own until touched.
  const scroller = (fr, alt) => {
    const im = frameNode(fr, { alt, eager: true });
    const port = h('div', { class: 'proto__port', tabIndex: 0, 'aria-label': `${alt}. Scroll to explore.` }, im);
    const wrap = h('div', { class: `proto proto--${fr.phone ? 'phone' : 'browser'}` },
      fr.phone ? h('div', { class: 'proto__notch' }) : h('div', { class: 'proto__bar' }, h('i'), h('i'), h('i')), port);
    if (!reduce) {
      let on = false, held = false, last = 0, dir = 1, pos = 0;
      const stop = () => { held = true; };
      ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(t => listen(port, t, stop, { passive: true }));
      const io = new IntersectionObserver(es => es.forEach(e => { on = e.isIntersecting; }), { threshold: .35 });
      io.observe(wrap); onCleanup(() => io.disconnect());
      let raf;
      const step = t => {
        raf = requestAnimationFrame(step);
        const dt = Math.min(64, t - (last || t)); last = t;
        if (!on || held) return;
        const max = port.scrollHeight - port.clientHeight; if (max <= 0) return;
        pos += dir * dt * (fr.phone ? .05 : .08);
        if (pos >= max) { pos = max; dir = -1; } else if (pos <= 0) { pos = 0; dir = 1; }
        port.scrollTop = pos;
      };
      raf = requestAnimationFrame(step); onCleanup(() => cancelAnimationFrame(raf));
    }
    return wrap;
  };
  // one large device with its flows as steps: click a step, or let them play through in turn
  const flowFig = fr => {
    let cur = 0;
    const v = h('video', { muted: true, playsinline: true, preload: 'auto', class: 'flow__video', 'aria-label': `${g.title} prototype` });
    v.muted = true; if (fr.clip) v.style.borderRadius = fr.clip;
    const steps = fr.tabs.map((t, i) => h('button', { class: 'flow__step', type: 'button', onclick: () => show(i, true) },
      h('span', { class: 'flow__num', text: pad(i + 1, 2) }),
      h('span', { class: 'flow__txt' }, h('b', { text: t.label }), h('span', { text: t.note })),
      h('span', { class: 'flow__bar' }, h('i'))));
    const show = (i, user) => {
      cur = i;
      steps.forEach((b, k) => { b.classList.toggle('is-on', k === i); b.setAttribute('aria-pressed', k === i ? 'true' : 'false'); b.querySelector('i').style.width = '0%'; });
      v.classList.add('is-swap');
      setTimeout(() => { v.poster = fr.tabs[i].poster; v.src = fr.tabs[i].v; v.currentTime = 0; if (!reduce && (user || inView)) v.play().catch(() => {}); v.classList.remove('is-swap'); }, user ? 180 : 260);
    };
    v.addEventListener('timeupdate', () => { const b = steps[cur].querySelector('i'); if (v.duration) b.style.width = `${(v.currentTime / v.duration) * 100}%`; });
    v.addEventListener('ended', () => show((cur + 1) % fr.tabs.length, false));
    let inView = false;
    const io = new IntersectionObserver(es => es.forEach(e => { inView = e.isIntersecting; if (inView && !reduce) v.play().catch(() => {}); else v.pause(); }), { threshold: 0.35 });
    io.observe(v); onCleanup(() => io.disconnect());
    show(0, false);
    return h('figure', { class: 'cs__fig flow' }, h('div', { class: 'flow__steps' }, steps), h('div', { class: 'flow__device' }, v));
  };
  const fig = (fr, eager) => {
    if (fr.tabs) return flowFig(fr);
    const alt = fr.cap ? `${g.title}: ${fr.cap}` : g.title;
    if (fr.link) { // a film that lives elsewhere: its still, a play mark, and a link out
      const half = fr.w === 'half';
      const a = h('a', { class: 'cs__frame cs__film', href: fr.link, target: '_blank', rel: 'noopener', 'aria-label': `${fr.linkText || 'Watch the film'} (opens in a new tab)` },
        frameNode(fr, { alt, sizes: half ? '(max-width: 699px) 100vw, 50vw' : '100vw' }), h('span', { class: 'cs__play', 'aria-hidden': 'true' }));
      const vm = /vimeo\.com\/(\d+)(?:\/([0-9a-f]+))?/.exec(fr.link);
      if (vm) { // a Vimeo film: the still until it's asked for, then the player in its place (never a new tab)
        a.removeAttribute('href'); a.removeAttribute('target'); a.removeAttribute('rel');
        a.setAttribute('role', 'button'); a.tabIndex = 0;
        a.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); a.click(); } });
        a.setAttribute('aria-label', fr.linkText || 'Play the film');
        a.addEventListener('click', e => {
          e.preventDefault();
          const q = new URLSearchParams({ autoplay: 1, title: 0, byline: 0, portrait: 0, dnt: 1, color: '2B35F5' });
          if (vm[2]) q.set('h', vm[2]);
          const box = h('div', { class: 'cs__frame cs__embed', style: `aspect-ratio:${fr.ar || '16/9'}` },
            h('iframe', { src: `https://player.vimeo.com/video/${vm[1]}?${q}`, allow: 'autoplay; fullscreen; picture-in-picture', allowfullscreen: '', title: fr.linkText || g.title }));
          e.stopPropagation();
          a.replaceWith(box);
        });
      }
      return h('figure', { class: `cs__fig${half ? ' cs__fig--half' : ''}`, style: `--r:${fr.r}` }, a,
        h('figcaption', {}, h('a', { href: fr.link, target: '_blank', rel: 'noopener', class: 'cs__filmlink', text: `${fr.linkText || 'Watch the film'} ↗` })));
    }
    if (fr.scroll || fr.phone) {
      const half = fr.w === 'half';
      return h('figure', { class: `cs__fig cs__fig--proto${half ? ' cs__fig--half' : ''}` }, scroller(fr, alt), fr.cap ? h('figcaption', { text: fr.cap }) : null);
    }
    const half = fr.w === 'half' || fr.w === 'quarter';
    const long = !half && !fr.need && !fr.v && !fr.plain && fr.r < 0.5; // very tall full-width captures are cropped to their top; side-by-side screens show whole
    const node = frameNode(fr, { alt, eager, sizes: half ? '(max-width: 699px) 100vw, 50vw' : '100vw' });
    const el = h('figure', { class: `cs__fig${fr.w === 'half' ? ' cs__fig--half' : ''}${fr.w === 'quarter' ? ' cs__fig--quarter' : ''}${fr.plain ? ' cs__fig--plain' : ''}${fr.plain === 'logo' ? ' cs__fig--logo' : ''}${fr.slide || fr.press ? ' cs__fig--slide' : ''}${long ? ' cs__fig--long' : ''}${fr.need ? ' cs__fig--need' : ''}`, style: `--r:${fr.r}${fr.start ? `;grid-column-start:${fr.start}` : ''}` },
      h('div', { class: 'cs__frame' }, node), fr.cap ? h('figcaption', { text: long ? `${fr.cap}. Open to see all of it.` : fr.cap }) : null);
    if (hasImg(fr)) {
      const k = zoom.push({ ref: fr.ref, data: fr.data, swapRef: fr.swapRef, swapData: fr.swapData, r: fr.r, alt }) - 1;
      const frame = el.firstChild;
      frame.tabIndex = 0; frame.setAttribute('role', 'button'); frame.setAttribute('aria-label', `${alt}. Open full screen.`);
      listen(frame, 'click', () => openLightbox(zoom, k));
      listen(frame, 'keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLightbox(zoom, k); } });
    }
    return el;
  };
  const row = (idx, eager) => (idx.length ? h('div', { class: 'cs__media' }, idx.map(i => fig(g.f[i], eager))) : null);

  const root = h('article', { class: 'cs' },
    h('header', { class: 'cs__head' },
      h('p', { class: 'cs__meta' }, h('span', { text: g.cat || route.g.cat }), h('span', { text: g.year || route.g.year })),
      h('h1', { class: 'cs__title wide', text: g.title }),
      h('p', { class: 'cs__lede', text: g.intro }),
      g.deck ? h('p', { class: 'cs__deck', text: g.deck }) : null,
      g.note ? h('p', { class: 'cs__note', text: g.note }) : null),
    h('div', { class: 'cs__hero' }, row(g.hero, true)),
    g.stats ? h('div', { class: 'cs__stats' },
      h('ul', {}, g.stats.map(([n, l]) => h('li', {}, h('b', { class: 'wide', text: n }), h('span', { text: l })))),
      null) : null,
    g.secs.map((sec, i) => h('section', { class: 'cs__sec' },
      h('div', { class: 'cs__text' },
        h('h2', {}, h('span', { text: pad(i + 1, 2) }), sec.h),
        h('p', { text: sec.p })),
      row(sec.m, false))),
    h('footer', { class: 'cs__end' },
      g.credits || g.role ? h('p', { class: 'cs__credits' }, h('b', { text: 'Context and credits' }), g.role ? h('span', { class: 'cs__role', text: g.role }) : null, g.credits || '') : null,
      route.g.locked ? h('button', { class: 'cs__relock', type: 'button', text: 'Lock private work again', onclick: () => {
        // forget the password for this tab and show the password screen again
        Object.keys(unlocked).forEach(k => delete unlocked[k]);
        try { sessionStorage.removeItem('blp-key'); } catch (_) { /* fine */ }
        document.querySelectorAll('.menu__row[data-slug]').forEach(r => { const c = CASES.find(x => x.slug === r.dataset.slug); if (c && c.locked) { const b = r.querySelector('b'); if (b) b.textContent = c.title; } });
        scrollTo(0, 0);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } }) : null,
      h('span', { text: 'Next project' }),
      h('a', { class: 'biglink wide', href: `#/g/${next.slug}`, text: `${next.title} →` })));
  view.append(root, footer());

  // long titles shrink so a single word never breaks
  const titleEl = $('.cs__title', root);
  const fit = () => {
    if (!root.isConnected) return;
    titleEl.style.fontSize = '';
    const max = parseFloat(getComputedStyle(titleEl).fontSize), avail = titleEl.clientWidth;
    const probe = h('span', { class: 'wide', style: `position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font-size:${max}px` });
    document.body.append(probe);
    let widest = 0;
    for (const w of g.title.split(/\s+/)) { probe.textContent = w; widest = Math.max(widest, probe.getBoundingClientRect().width); }
    probe.remove();
    if (avail > 0 && widest > avail) titleEl.style.fontSize = `${Math.max(16, Math.floor(max * avail / widest * .98))}px`;
  };
  fit(); onResize(fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

  // sections ease in as they arrive
  if (!reduce && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    root.querySelectorAll('.cs__sec, .cs__stats').forEach(x => { x.classList.add('will-in'); io.observe(x); });
    onCleanup(() => io.disconnect());
  }
}

/* ====================================================================
   LOCKED CASE: password
   The case and its images are encrypted in locked/<slug>.js (AES-GCM, key from PBKDF2).
   One password opens every locked case; it's kept for the tab so each one opens straight away.
   ==================================================================== */
async function decryptCase(slug, pw) {
  const L = (window.BLP_LOCK || {})[slug];
  if (!L || !crypto.subtle) throw new Error('unavailable');
  const b = x => Uint8Array.from(atob(x), c => c.charCodeAt(0));
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b(L.s), iterations: L.n, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b(L.i) }, key, b(L.c));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function unlockAll(pw) {
  const opened = await Promise.all(D.lockedSlugs.map(sl => decryptCase(sl, pw).then(c => [sl, c], () => null)));
  const ok = opened.filter(Boolean);
  ok.forEach(([sl, c]) => { unlocked[sl] = c; });
  return ok.length > 0;
}
// once unlocked, the menu shows each locked case's real name
function renameUnlocked() {
  for (const [sl, c] of Object.entries(unlocked)) document.querySelectorAll(`.menu__row[data-slug="${sl}"] b`).forEach(x => { x.textContent = c.title; });
}
function lockView(route) {
  const g = route.g;
  const input = h('input', { id: 'pw', type: 'password', autocomplete: 'current-password', placeholder: 'Password', required: true });
  const msg = h('p', { class: 'lock__msg', 'aria-live': 'polite' });
  const btn = h('button', { class: 'lock__btn', type: 'submit', text: 'Unlock' });
  const form = h('form', { class: 'lock__form', novalidate: true }, h('label', { class: 'sr', for: 'pw', text: 'Password' }), input, btn);
  listen(form, 'submit', async e => {
    e.preventDefault();
    // our own prompt instead of the browser's validation bubble
    if (!input.value.trim()) {
      msg.textContent = 'Type the password first.';
      form.classList.remove('is-nudge'); void form.offsetWidth; form.classList.add('is-nudge');
      input.focus();
      return;
    }
    form.classList.remove('is-nudge');
    btn.disabled = true; msg.textContent = 'Checking…';
    const ok = await unlockAll(input.value);
    btn.disabled = false;
    if (!ok) { msg.textContent = 'That password didn’t work.'; input.select(); return; }
    try { sessionStorage.setItem('blp-key', input.value); } catch (_) { /* fine */ }
    renameUnlocked();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  const root = h('section', { class: 'lock' },
    h('div', { class: 'lock__tiles', 'aria-hidden': 'true' }, (() => {
      // a glimpse of the case's public index imagery, softened, instead of empty boxes
      const pics = [...(g.idx || []), ...(g.f || [])].map(f => f.ref ? src(f.ref, 'sm') : f.poster).filter(Boolean);
      return Array.from({ length: 6 }, (_, i) => h('span', {}, pics.length ? h('img', { src: pics[i % pics.length], alt: '', decoding: 'async', draggable: 'false' }) : null));
    })()),
    h('div', { class: 'lock__box' },
      h('svg', {}),
      h('p', { class: 'g__meta', text: `${g.cat} · ${g.year}` }),
      h('h1', { class: 'lock__title wide', text: 'Private work' }),
      form, msg,
      h('p', { class: 'lock__ask' }, 'No password? ', h('a', { href: `mailto:${D.about.email}?subject=Portfolio%20password`, text: 'Ask me' }))));
  // the lock icon (built as SVG so it inherits the accent colour)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'lock__icon'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>';
  root.querySelector('.lock__box svg').replaceWith(svg);
  view.append(root, footer());
  if (matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
}

/* ====================================================================
   ABOUT
   ==================================================================== */
function about() {
  const a = D.about;
  const list = (title, rows) => h('div', { class: 'about__list' }, h('h2', { class: 'about__label', text: title }),
    h('ul', {}, rows.map(([t, d, href]) => h('li', {}, href ? h('a', { href, target: '_blank', rel: 'noopener', text: t }) : h('span', { text: t }), h('span', { class: 'about__date', text: d })))));
  const root = h('section', { class: 'about' },
    h('h1', { class: 'about__statement wide', text: a.statement }),
    h('div', { class: 'about__row' },
      h('figure', { class: 'about__fig' }, a.portrait && a.portrait.ref
        ? imgEl(a.portrait.ref, a.portrait.r, { alt: a.portrait.alt || 'Brian Larson', sizes: '(max-width: 699px) 100vw, 40vw' })
        : h('div', { class: 'need', style: 'aspect-ratio:4/5', role: 'img', 'aria-label': 'Portrait to come' }, h('span', { text: 'Portrait' }))),
      h('div', { class: 'about__text' }, a.paragraphs.map(t => h('p', { text: t })))),
    h('div', { class: 'about__lists' },
      h('div', {}, list('Speaking', a.speaking), list('Writing', a.writing)),
      list('Experience', a.experience)),
    h('div', { class: 'about__photos' }, a.photos.map((t, i) => t && t.ref
      ? h('div', { class: 'about__photo' }, imgEl(t.ref, t.r, { alt: t.label || '', sizes: i === 0 ? '(max-width: 699px) 100vw, 50vw' : '(max-width: 699px) 50vw, 25vw' }))
      : h('div', { class: 'need', role: 'img', 'aria-label': `Photo to come: ${t}` }, h('span', { text: t })))),
    h('div', { class: 'about__contact' },
      h('p', { class: 'about__label', text: 'Get in touch' }),
      h('a', { class: 'biglink wide', href: `mailto:${a.email}`, text: a.email })));
  view.append(root, footer());
}

/* ---------- router ---------- */
function parse() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (p[0] === 'g' && bySlug[p[1]]) return { name: 'gallery', g: bySlug[p[1]] };
  if (p[0] === 'about') return { name: 'about' };
  return { name: 'home' };
}
const views = { home, gallery, about };
const titles = { home: 'Brian Larson — Strategy', about: 'About — Brian Larson' };
let first = true;
async function route() {
  closeLightbox();
  closeMenu(true);
  const r = parse();
  // stop the old view's listeners first, so nothing from it runs during the fade
  cleanups.forEach(f => f()); cleanups = [];
  if (!first && !reduce) { view.classList.add('is-leaving'); await wait(200); }
  // turn scroll snapping off and let the browser settle before swapping the page,
  // otherwise Chrome re-snaps the new page to where the old one was
  const flush = () => void document.documentElement.offsetHeight;
  document.documentElement.classList.remove('snap');
  flush();
  view.innerHTML = ''; hdrMid.innerHTML = '';
  const locked = r.name === 'gallery' && r.g.locked && !unlocked[r.g.slug];
  document.body.dataset.page = locked ? 'lock' : r.name;
  const shown = r.name === 'gallery' ? (unlocked[r.g.slug] || r.g) : null;
  document.title = r.name === 'gallery' ? `${locked ? 'Private work' : shown.title} — Brian Larson` : titles[r.name];
  flush(); scrollTo(0, 0);
  const res = views[r.name](r) || {};
  if (!res.keepScroll) { flush(); scrollTo(0, 0); }
  view.classList.remove('is-leaving');
  first = false;
  tickers.forEach(f => f());
}

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
buildMenu();
addEventListener('hashchange', route);
// a password entered earlier in this tab opens the locked cases straight away
(async () => {
  let pw = null;
  try { pw = sessionStorage.getItem('blp-key'); } catch (_) { /* fine */ }
  if (pw) await unlockAll(pw);
  renameUnlocked();
  route();
})();
})();
