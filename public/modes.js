// The video modes as a looping ring of circles under the text field. The picked one is always in the middle:
// 4 5 6 (1) 2 3  ->  5 6 1 (2) 3 4. The page's own mode buttons stay in the page, hidden, and the ring presses them,
// so every mode opens exactly as before. If a page shows no text field, its old slider is shown instead.
(function () {
  const MODES = [['film', 'AI film', 'Film', 'One finished story film'], ['guide3d', '3D guide', '3D', 'Plan it in 3D first'], ['clips', '2.5D clips', '2.5D', 'Short AI clips'],
    ['map', 'Map film', 'Map', 'Map documentary'], ['archive', 'Archive film', 'Archive', 'Old paper or footage'], ['estudio', 'Explainer Studio', 'Explain', 'Charts and maps, free']];
  const N = MODES.length, FIELDS = ['g3Idea', 'xpIdeaText', 'stBrief', 'inkTopic', 'stIdeaText', 'brief'];
  const LEFT = 3; // how many sit left of the middle; the rest sit right
  const $ = (id) => document.getElementById(id), mod = (a, n) => ((a % n) + n) % n;
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const css = document.createElement('style');
  css.textContent = `
  body.ring-on #lookBar,body.ring-on .xp-lookwrap{display:none !important}
  .mring{margin:12px 0 14px;text-align:center;-webkit-user-select:none;user-select:none}
  .mring-track{position:relative;height:100px;margin:0 -16px;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent);mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent);touch-action:pan-y;cursor:grab}
  .mring-track.drag{cursor:grabbing}
  html body .mring button.mring-b{all:unset;box-sizing:border-box;position:absolute !important;left:50%;top:0;width:72px;height:100px;margin-left:-36px;cursor:inherit;-webkit-tap-highlight-color:transparent;will-change:transform,opacity}
  .mring-c{position:absolute;left:11px;top:13px;width:50px;height:50px;border-radius:50%;overflow:hidden;background:#1E2637;box-shadow:0 0 0 1px var(--line2,#3D4A6B)}
  .mring-c svg{display:block;width:100%;height:100%}
  .mring-n{position:absolute;left:0;right:0;top:79px;font:600 13px/1.4 var(--font-ui,inherit);color:var(--mute,#A3AEC3);white-space:nowrap}
  .mring-b[aria-checked=true] .mring-c{box-shadow:0 0 0 2px var(--panel,#1E2637),0 0 0 4px var(--acc,#42D6D0)}
  .mring-b[aria-checked=true] .mring-n{color:var(--acc,#42D6D0)}
  html body .mring button.mring-b:focus,html body .mring button.mring-b:focus-visible{outline:0 !important;box-shadow:none !important}
  .mring.keys .mring-b:focus-visible .mring-c{box-shadow:0 0 0 2px var(--panel,#1E2637),0 0 0 5px var(--acc,#42D6D0)}
  .mring.keys .mring-b:focus-visible .mring-n{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:4px}`;
  document.head.append(css);

  const el = document.createElement('div'); el.className = 'mring';
  el.innerHTML = '<div class="mring-track" role="radiogroup" aria-label="Video mode">' + MODES.map(([k, name, short, sub]) =>
    `<button type="button" class="mring-b" role="radio" data-mode="${k}" aria-checked="false" aria-label="${name}. ${sub}"><span class="mring-c"><svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${(window.VD0_MODE_ART || {})[k] || ''}</svg></span><span class="mring-n" aria-hidden="true">${short}</span></button>`).join('') + '</div>';
  const track = el.firstElementChild, btns = [...track.children];
  let rot = 0, cur = -1, raf = 0, timer = 0, busyUntil = 0; // rot: which mode is in the middle (a fraction while it moves)

  const S = [1.26, .95, .86, .8, .8], O = [1, .95, .85, .8, 0]; // size and strength by distance from the middle
  const gap = () => Math.max(72, Math.min(116, track.clientWidth * .205)); // room between two modes, from the width of the screen
  const at = (t, d) => { const i = Math.min(t.length - 2, Math.floor(d)); return t[i] + (t[i + 1] - t[i]) * (d - i); };
  function paint() {
    const w = gap();
    btns.forEach((b, i) => {
      const off = mod(i - rot + LEFT + .5, N) - LEFT - .5, d = Math.abs(off);
      const edge = Math.min(1, Math.min(off + LEFT + .5, N - LEFT - .5 - off) * 2); // fades out on one side, in on the other
      b.style.transform = `translateX(${(off * w + Math.sign(off) * Math.min(1, d) * 6).toFixed(1)}px)`;
      b.style.opacity = (at(O, d) * edge).toFixed(3);
      b.style.zIndex = 10 - Math.round(d);
      b.firstElementChild.style.transform = `scale(${at(S, d).toFixed(3)})`;
    });
  }
  function mark(i) {
    btns.forEach((b, j) => { b.setAttribute('aria-checked', String(i === j)); b.tabIndex = i === j ? 0 : -1; });
  }
  function turnTo(i, done) { // always the short way round
    cancelAnimationFrame(raf);
    const from = rot, by = mod(i - rot + N / 2, N) - N / 2, D = calm() || !track.clientWidth ? 0 : 320, t0 = performance.now();
    mark(i);
    const step = (now) => { const u = D ? Math.min(1, (now - t0) / D) : 1; rot = from + by * (1 - Math.pow(1 - u, 3)); paint(); if (u < 1) raf = requestAnimationFrame(step); else { rot = i; paint(); if (done) done(); } };
    if (D) raf = requestAnimationFrame(step); else step(t0);
  }
  const real = (k) => document.querySelector(`.xp-looks [data-look="${k}"]`);
  const chosen = () => { const on = document.querySelector('.xp-looks [data-look][aria-checked=true]'); return on ? MODES.findIndex((m) => m[0] === on.dataset.look) : -1; };
  // swap what is on the page with a soft cross-fade; the ring is put back in the same step, so it never blinks
  let fade = null;
  function press(k) {
    let ran = false; const run = () => { if (ran) return; ran = true; real(k)?.click(); sync(); };
    if (!document.startViewTransition || calm() || document.hidden) return run();
    try { if (fade) fade.skipTransition(); } catch (e) { /* already over */ }
    const f = fade = document.startViewTransition(run); setTimeout(run, 120); /* the mode changes even if the browser is slow to draw the fade */ f.ready.catch(() => {}); f.finished.catch(() => {}).then(() => { if (fade === f) fade = null; });
  }
  const keeper = () => { try { const h = window.parent !== window && window.parent.__shell; return h && h.mode ? h : null; } catch (e) { return null; } };
  const away = () => { const h = keeper(); return !!h && h.active() !== window; }; // this page is not the one on screen
  // for host.html, which keeps the pages behind the modes loaded
  window.__ring = {
    ready: () => cur >= 0,
    set(k, y) { const i = MODES.findIndex((m) => m[0] === k); clearTimeout(timer); cancelAnimationFrame(raf); if (i !== chosen()) real(k)?.click(); rot = i; mark(i); busyUntil = 0; sync(); window.scrollTo({ top: y || 0, behavior: 'instant' }); },
    keys: () => el.classList.contains('keys') && track.contains(document.activeElement),
    focus(yes) { el.classList.toggle('keys', !!yes); if (yes) btns.find((b) => b.tabIndex === 0)?.focus({ preventScroll: true }); },
  };
  function pick(i, wait = 0) {
    clearTimeout(timer); busyUntil = Infinity; // your pick stands until it has been handed to the page, however slow the moment
    turnTo(i);
    const h = keeper(), k = MODES[i][0];
    if (h && !h.owns(k, window)) { busyUntil = Date.now() + 9000 + wait; timer = setTimeout(() => h.mode(k, new Promise((r) => setTimeout(r, calm() ? 0 : 250))), wait); return; }
    if (h) h.stay(); // a change to another page that was still on its way is called off
    timer = setTimeout(() => {
      busyUntil = Date.now() + 1200;
      if (i !== chosen()) { try { if (el.classList.contains('keys') && track.contains(document.activeElement)) sessionStorage.setItem('ringFocus', '1'); } catch (e) { /* no storage */ } press(k); }
      setTimeout(sync, 1300); // the page refused (it was busy): go back to the real one
    }, (calm() ? 0 : 330) + wait);
  }

  // swipe: the ring follows the finger and the nearest mode is picked on release
  let g = null, swiped = 0;
  track.addEventListener('pointerdown', (e) => { if (e.button) return; g = { x: e.clientX, rot, on: false, id: e.pointerId }; });
  track.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return; const dx = e.clientX - g.x;
    if (!g.on) { if (Math.abs(dx) < 7) return; g.on = true; clearTimeout(timer); cancelAnimationFrame(raf); busyUntil = Infinity; g.rot = rot; g.x = e.clientX; track.classList.add('drag'); try { track.setPointerCapture(e.pointerId); } catch (x) { /* gone */ } return; }
    rot = g.rot - dx / gap(); paint();
  });
  const drop = () => { if (!g) return; const on = g.on; g = null; track.classList.remove('drag'); if (on) { swiped = Date.now(); pick(mod(Math.round(rot), N)); } };
  track.addEventListener('pointerup', drop); track.addEventListener('pointercancel', drop); track.addEventListener('lostpointercapture', drop);
  track.addEventListener('click', (e) => { const b = e.target.closest('.mring-b'); if (b && Date.now() - swiped > 250) pick(btns.indexOf(b)); });
  // scroll: a sideways swipe on a trackpad, or Shift + mouse wheel, turns the ring; the nearest mode is picked once it stops
  let wt = 0;
  track.addEventListener('wheel', (e) => {
    const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0; if (!dx || g) return;
    e.preventDefault(); clearTimeout(timer); clearTimeout(wt); cancelAnimationFrame(raf); busyUntil = Infinity;
    const px = e.deltaMode === 1 ? dx * 16 : e.deltaMode === 2 ? dx * track.clientWidth : dx;
    rot += Math.max(-.6, Math.min(.6, px / gap())); paint();
    wt = setTimeout(() => { swiped = Date.now(); pick(mod(Math.round(rot), N)); }, 140);
  }, { passive: false });
  track.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!by) return; e.preventDefault();
    const i = mod(btns.findIndex((b) => b.tabIndex === 0) + by, N); pick(i, 600); btns[i].focus({ preventScroll: true }); // waits a moment, so you can step past a mode
  });

  document.addEventListener('keydown', () => el.classList.add('keys'), true);
  document.addEventListener('pointerdown', () => el.classList.remove('keys'), true);

  // the mode you are on is kept on this device, so the app opens on it next time (shell.html reads it). Not for a page loaded
  // out of sight, and not while a page is still switching itself from its first mode to the one that was asked for.
  let kept = '';
  function remember(k) {
    if (k === kept || away()) return;
    try {
      if (k === 'film' && sessionStorage.getItem('storyMode') === 'guide') return;
      if (localStorage.getItem('storyLookPick')) return;
      localStorage.setItem('vd0StoryMode', k); kept = k;
    } catch (e) { /* no storage */ }
  }
  addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.shell === 'shown') { kept = ''; soon(); } });

  function sync() {
    if (!innerWidth) return; // out of sight: nothing to measure
    const id = FIELDS.find((f) => $(f) && $(f).offsetParent), host = id && ($(id).closest('.xp-idea,.g3-ideabox') || $(id));
    const i = chosen();
    if (host && i >= 0) { if (host.nextElementSibling !== el) host.after(el); if (!document.body.classList.contains('ring-on')) document.body.classList.add('ring-on'); }
    else if (i >= 0 && !id) { if (document.body.classList.contains('ring-on')) document.body.classList.remove('ring-on'); }
    if (i < 0) return;
    remember(MODES[i][0]);
    if (cur < 0) { rot = i; mark(i); paint(); cur = i; try { if (sessionStorage.getItem('ringFocus')) { sessionStorage.removeItem('ringFocus'); el.classList.add('keys'); btns[i].focus({ preventScroll: true }); } } catch (e) { /* no storage */ } }
    else if (Date.now() > busyUntil || i === btns.findIndex((b) => b.tabIndex === 0)) { if (Date.now() > busyUntil && mod(Math.round(rot), N) !== i) { if (away()) { rot = i; mark(i); } else turnTo(i); } cur = i; }
    paint();
  }
  let queued = 0; const soon = () => { if (queued) return; queued = 1; const run = () => { if (queued) { queued = 0; sync(); } }; requestAnimationFrame(run); setTimeout(run, 60); }; // the timer covers a tab in the background, which draws no frames
  new MutationObserver((ms) => { if (ms.some((m) => !el.contains(m.target))) soon(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-checked', 'hidden', 'class'] });
  if (window.ResizeObserver) new ResizeObserver(paint).observe(track);
  sync();
})();
