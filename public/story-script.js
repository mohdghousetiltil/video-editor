// One script for every Story mode, and a triple click on the script box to clear it. Loaded by the Story page
// (both its Film/3D and 2.5D forms) and by the Explain page (Explainer Studio), which is part of Story.
(function () {
  const $ = (id) => document.getElementById(id);
  const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"></use></svg>`;
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const begin = () => {
  // Film, 3D, 2.5D, Map, Archive and Explain (the Explainer Studio) all write in the same box: whatever is in it goes with you when you pick
  // another mode, on this page or another Story page (the Film/3D page, the 2.5D page and the Explain page stay loaded in the
  // shell, and hear each other through localStorage). The 3D box takes a short scene, so it shows only the start; the full text is kept for the others.
  (function shareScript() {
    const KEY = 'vd0Script', G3_MAX = 300;
    const box = () => (document.body.classList.contains('guide-mode') && $('g3Idea')) || $('xpIdeaText') || $('stIdeaText') || $('brief') || $('script');
    const read = () => { try { return JSON.parse(store.get(KEY) || 'null'); } catch { return null; } };
    let taking = false;
    const save = () => {
      const b = box(); if (!b || taking) return;
      const was = read(), t = b.value;
      if (b.id === 'g3Idea' && was && t === String(was.t).slice(0, G3_MAX)) return; // the 3D box only shows the start of the script: keep the whole of it
      if (was && was.t === t) return;
      store.set(KEY, JSON.stringify({ t, at: Date.now() }));
    };
    // every mode's box on this page gets it (the one in front and the ones behind), so any mode opens with the same script
    const put = (b, t) => {
      if (!b || b.classList.contains('typing') || b.disabled || b.readOnly) return;
      const want = b.id === 'g3Idea' ? String(t).slice(0, G3_MAX) : String(t);
      if (b.value === want) return;
      taking = true; b.value = want; b.dispatchEvent(new Event('input', { bubbles: true })); taking = false;
    };
    const take = () => {
      const got = read(); if (!got) return;
      put($('g3Idea'), got.t); put($('xpIdeaText') || $('stIdeaText') || $('brief') || $('script'), got.t);
    };
    let tim;
    document.addEventListener('input', (e) => { if (e.isTrusted && /^(g3Idea|xpIdeaText|stIdeaText|brief|script)$/.test(e.target.id)) { clearTimeout(tim); tim = setTimeout(save, 300); } }, true);
    // picking a mode: what is in the box now is the script, and the new mode's box shows it
    document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-look]') && !e.target.closest('.look-card')) { clearTimeout(tim); save(); [80, 400, 1200].forEach((ms) => setTimeout(take, ms)); } }, true);
    addEventListener('storage', (e) => { if (e.key === KEY) take(); });
    // a triple click on the script box shows a glassy Clear over it; Clear empties the script in every mode
    const css = document.createElement('style');
    css.textContent = '.vd-clear{position:absolute;inset:0;z-index:5;display:grid;place-items:center;border-radius:6px;background:rgba(22,28,42,.55);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);animation:vdClearIn .15s ease-out}.vd-clear-btn{position:relative;display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 10px;border-radius:6px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.10);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);color:#EEF2F8;font:600 12px/1 Outfit,system-ui,sans-serif;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,.12)}.vd-clear-btn .ic{width:13px;height:13px}.vd-clear-btn::after{content:"";position:absolute;inset:-10px -8px}.vd-clear-btn:active{transform:scale(.96)}.vd-clear-btn:focus-visible{outline:2px solid rgba(255,255,255,.7);outline-offset:2px}@keyframes vdClearIn{from{opacity:0}}@media (prefers-reduced-motion:reduce){.vd-clear{animation:none}}';
    document.head.append(css);
    let veil = null;
    const shut = () => { if (veil) { veil.remove(); veil = null; } };
    // three quick presses counted by hand: phones (iPhone Safari above all) do not report a third click for taps
    let taps = [];
    const tripleClear = (e) => {
      const b = e.target;
      if (!b || !/^(g3Idea|xpIdeaText|stIdeaText|brief)$/.test(b.id || '') || (e.pointerType === 'mouse' && e.button !== 0)) { taps = []; return; }
      const now = Date.now(), last = taps[taps.length - 1];
      if (last && (last.b !== b || now - last.t > 500 || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 60)) taps = [];
      taps.push({ b, t: now, x: e.clientX, y: e.clientY });
      if (taps.length >= 3) { taps = []; setTimeout(() => openClear({ target: b }), 0); }
    };
    const openClear = (e) => {
      const b = e.target; if (!b || !/^(g3Idea|xpIdeaText|stIdeaText|brief)$/.test(b.id) || !b.value || b.disabled || b.readOnly) return;
      shut();
      const host = b.closest('.xp-idea, .g3-ideabox, label') || b.parentElement;
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      veil = document.createElement('div'); veil.className = 'vd-clear';
      veil.innerHTML = '<button type="button" class="vd-clear-btn">' + icon('trash') + ' Clear</button>';
      veil.querySelector('button').onclick = (ev) => {
        ev.stopPropagation(); shut();
        b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true }));
        store.set(KEY, JSON.stringify({ t: '', at: Date.now() })); take(); b.focus();
      };
      host.append(veil); veil.querySelector('button').focus();
    };
    document.addEventListener('pointerdown', (e) => { if (!veil || !veil.contains(e.target)) tripleClear(e); }, true);
    document.addEventListener('pointerdown', (e) => { if (veil && !veil.contains(e.target)) shut(); }, true);
    document.addEventListener('keydown', (e) => { if (veil && e.key === 'Escape') shut(); });
    [1500, 3500].forEach((ms) => setTimeout(take, ms));
  })();
  };
  // ---------------- the make buttons look like "Render the 3D" ----------------
  // Every button that starts a film on the Story page (Make my video, Make the film, Render the film ...) is the glassy cyan
  // button with a cyan outline, and while it works a fill grows inside it, easing towards full over a minute or so and
  // snapping to full when it is done: the same as the Render button. The pages' own "busy" state is what starts it.
  const MAKE_BTNS = '#auto,#gen,#g3Auto,#g3Render,#make,#stMake,#xpFilm,#xpMake,#inkMake';
  const mk = document.createElement('style');
  mk.textContent = [
    'html body :is(' + MAKE_BTNS + '){display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;font-weight:700;color:#42D6D0 !important;border:1px solid rgba(66,214,208,.45) !important;box-shadow:none !important;',
    'background:linear-gradient(90deg,rgba(66,214,208,.22),rgba(66,214,208,.42)) 0 0 / var(--fill,0%) 100% no-repeat,rgba(66,214,208,.12) !important;transition:background-size .35s ease-out !important}',
    'html body :is(' + MAKE_BTNS + '):hover:not(:disabled){background:linear-gradient(90deg,rgba(66,214,208,.22),rgba(66,214,208,.42)) 0 0 / var(--fill,0%) 100% no-repeat,rgba(66,214,208,.2) !important;filter:none !important}',
    'html body :is(' + MAKE_BTNS + ')[data-live]{color:#42D6D0 !important}',
    '@media (prefers-reduced-motion:reduce){html body :is(' + MAKE_BTNS + '){transition:none !important}}',
  ].join('');
  document.head.append(mk);
  const fills = new Map();
  const fillStart = (b) => { if (fills.has(b)) return; const t0 = Date.now(); b.style.setProperty('--fill', '4%'); fills.set(b, setInterval(() => b.style.setProperty('--fill', (92 * (1 - Math.exp(-(Date.now() - t0) / 40000))).toFixed(1) + '%'), 250)); };
  const fillEnd = (b) => { clearInterval(fills.get(b)); fills.delete(b); const bad = (document.getElementById('err') || {}).textContent; b.style.setProperty('--fill', bad && bad.trim() ? '0%' : '100%'); setTimeout(() => { if (!fills.has(b)) b.style.setProperty('--fill', '0%'); }, 700); };
  let scan = 0;
  const check = () => { scan = 0; document.querySelectorAll(MAKE_BTNS).forEach((b) => { const busy = b.hasAttribute('data-live') || !!b.querySelector('.wdots'); if (busy) fillStart(b); else if (fills.has(b)) fillEnd(b); }); [...fills.keys()].forEach((b) => { if (!b.isConnected) { clearInterval(fills.get(b)); fills.delete(b); } }); };
  const watchMake = () => new MutationObserver(() => { if (!scan) scan = setTimeout(check, 60); }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-live', 'disabled'] });
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', watchMake); else watchMake();

  // every mode's box says the same, simple thing (boxes drawn again later get it too)
  const PLACEHOLDER = 'Your idea or script…';
  const label = () => ['g3Idea', 'xpIdeaText', 'stIdeaText', 'brief'].forEach((id) => { const b = $(id); if (b && b.placeholder !== PLACEHOLDER) b.placeholder = PLACEHOLDER; });
  let ph = 0;
  const watch = () => { label(); new MutationObserver(() => { if (!ph) ph = setTimeout(() => { ph = 0; label(); }, 60); }).observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', watch); else watch();
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', begin); else begin();
})();
