// Story mode, second mode: "3D guide". A free 3D animation plays in the page, four frames of it become guide pictures, an image model turns each
// into a cinematic still (about $0.07 each), you approve the stills, and a video model makes the film from them. Nothing is bought without the
// confirm card, and the film cannot be made until the stills it needs are approved (the check that stops a wrong horse reaching the video).
(function () {
  const wrap = document.querySelector('.wrap');
  if (!wrap || typeof S === 'undefined') return; // S (studio.js) is a top-level constant, not a window property
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (n) => S.money(n);

  const css = document.createElement('style');
  css.textContent = `
  body.guide-mode .wrap>*:not(.pagehead):not(#lookBar):not(#g3Panel){display:none !important}
  #g3Panel h2{margin:0 0 4px} #g3Panel h3{margin:18px 0 6px;font-size:15px}
  .g3-prog{margin-top:14px;padding:14px;border-radius:14px;border:1px solid var(--line2,#2a3358);background:rgba(10,14,30,.5)}
  .g3-prog-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px}.g3-prog-top b{font-size:14px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.g3-prog-top span{font-size:12px;color:var(--mute,#8b98ab);font-variant-numeric:tabular-nums}
  .g3-bar{height:6px;border-radius:6px;background:rgba(255,255,255,.1);margin:10px 0 14px;overflow:hidden}.g3-bar i{display:block;height:100%;border-radius:6px;background:var(--acc,#4fd1c5);transition:width .5s ease}
  .g3-steps{display:flex;align-items:center;list-style:none;margin:0;padding:0}.g3-steps li{display:flex;align-items:center;flex:1}.g3-steps li:last-child{flex:none}.g3-steps li:not(:last-child):after{content:"";flex:1;height:2px;margin:0 6px;border-radius:2px;background:rgba(255,255,255,.14)}.g3-steps li[data-s=done]:not(:last-child):after{background:var(--acc,#4fd1c5)}
  .g3-steps li i{width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:600 12px/1 inherit;font-style:normal;border:2px solid rgba(255,255,255,.2);color:var(--mute,#8b98ab);flex:none;transition:background .3s,border-color .3s}
  .g3-steps li[data-s=work] i{border-color:var(--acc,#4fd1c5);color:var(--acc,#4fd1c5);animation:g3ring 1.4s ease-out infinite}.g3-steps li[data-s=done] i{background:var(--acc,#4fd1c5);border-color:var(--acc,#4fd1c5);color:#04101a}
  @keyframes g3ring{0%{box-shadow:0 0 0 0 rgba(79,209,197,.5)}100%{box-shadow:0 0 0 10px rgba(79,209,197,0)}}
  .g3-prog .g3-msg{margin:12px 0 0;font-size:13px;color:var(--mute,#8b98ab)}
  @keyframes g3pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.5)}}
  .g3-result{margin-top:14px;padding:12px;border-radius:14px;border:1px solid var(--line2,#2a3358);background:rgba(10,14,30,.5)}.g3-result b{display:block;margin-bottom:8px}.g3-result video{margin-top:0}
  .g3-stage{box-shadow:0 18px 40px -18px rgba(0,0,0,.6);border-radius:16px}
  #g3Panel textarea:focus-visible{outline:2px solid var(--acc,#4fd1c5);outline-offset:1px}
  .g3-step{animation:g3in .35s ease-out both}.g3-step:nth-of-type(2){animation-delay:.06s}.g3-step:nth-of-type(3){animation-delay:.12s}@keyframes g3in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.g3-step,.g3-steps li i{animation:none}.g3-big,.g3-steps li i,.g3-bar i{transition:none}}
  .g3-stage{position:relative;border-radius:12px;overflow:hidden;background:#0a0d1c;aspect-ratio:16/9}
  .g3-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
  .g3-bar{display:flex;gap:10px;align-items:center;margin-top:8px}
  .g3-bar input[type=range]{flex:1;min-width:0}
  .g3-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:8px}
  .g3-card{border:1px solid var(--line2,#2a3358);border-radius:12px;padding:10px;background:rgba(10,14,30,.5)}
  .g3-card .pics{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .g3-card figure{margin:0;position:relative}
  .g3-card figcaption{font-size:11px;opacity:.7;margin-top:2px}
  .g3-card img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block;background:#0a0d1c}
  .g3-card .empty{aspect-ratio:16/9;border-radius:8px;border:1px dashed var(--line2,#2a3358);display:grid;place-items:center;font-size:12px;opacity:.6;text-align:center;padding:4px}
  .g3-card .row{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:8px;flex-wrap:wrap}
  .g3-card label.ok{display:flex;gap:6px;align-items:center;font-size:13px}
  .g3-models{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:8px}
  .g3-models label{border:1px solid var(--line2,#2a3358);border-radius:12px;padding:10px;display:block;cursor:pointer}
  .g3-models label:has(input:checked){border-color:var(--acc,#00e5ff);box-shadow:0 0 0 1px var(--acc,#00e5ff) inset}
  .g3-models b{display:block} .g3-models .meta{display:block;margin-top:2px}
  #g3Panel textarea{width:100%;min-height:92px;box-sizing:border-box;font-size:15px;line-height:1.45;resize:vertical}
  .g3-h{margin:0 0 12px}
  .g3-step{margin:0 0 20px}
  .g3-lab{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-weight:700;font-size:14px;text-transform:none;letter-spacing:0}
  .g3-lab i{font-style:normal;display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:50%;background:var(--acc,#4fd1c5);color:#04101a;font-size:12px}
  .g3-lab .meta{font-weight:400;font-size:12px}
  .g3-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.g3-chips button{all:unset;cursor:pointer;padding:6px 11px;border-radius:999px;border:1px solid var(--line2,#2a3358);font-size:12.5px;opacity:.85}.g3-chips button:hover{opacity:1;border-color:var(--acc,#4fd1c5)}.g3-chips button:focus-visible{outline:2px solid var(--acc,#4fd1c5)}
  .g3-big{all:unset;cursor:pointer;position:absolute;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;display:grid;place-items:center;background:rgba(8,12,24,.6);color:#fff;backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.3);transition:opacity .2s,transform .2s}.g3-big:hover{transform:scale(1.06)}.g3-big:focus-visible{outline:2px solid #fff}
  .g3-ctl{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:10px;padding:22px 12px 10px;background:linear-gradient(transparent,rgba(5,8,18,.78));z-index:2}.g3-ctl button{all:unset;cursor:pointer;display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:50%;color:#fff;background:rgba(255,255,255,.16)}.g3-ctl button:hover{background:rgba(255,255,255,.28)}.g3-ctl button:focus-visible{outline:2px solid #fff}.g3-ctl input[type=range]{flex:1;min-width:0}.g3-ctl span{font-size:12px;color:#fff;opacity:.9;min-width:34px;text-align:right}
  .g3-big{opacity:0;pointer-events:none;width:58px;height:58px;margin:-29px 0 0 -29px}.g3-stage[data-idle] .g3-big{opacity:1;pointer-events:auto}
  .g3-stage canvas{cursor:pointer}
  .g3-ctl input[type=range]{-webkit-appearance:none;appearance:none;height:4px;border-radius:4px;background:linear-gradient(to right,var(--acc,#4fd1c5) var(--p,0%),rgba(255,255,255,.28) var(--p,0%));outline:none;cursor:pointer}.g3-ctl input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 0 0 4px rgba(79,209,197,.35)}.g3-ctl input[type=range]::-moz-range-thumb{width:14px;height:14px;border:0;border-radius:50%;background:#fff}
  .g3-ctl span{min-width:72px}
  .g3-go{margin:4px 0 0}.g3-go .btn{width:100%;padding:15px 18px;font-size:16px}
  .g3-cameo{display:flex;gap:12px;overflow-x:auto;padding:4px 2px 6px;margin:0;scrollbar-width:none}.g3-cameo::-webkit-scrollbar{display:none}.g3-cameo button{all:unset;cursor:pointer;flex:none;width:64px;text-align:center;font-size:12px;opacity:.75}.g3-cameo img,.g3-cameo .none{display:block;width:56px;height:56px;margin:0 auto 4px;border-radius:50%;object-fit:cover;border:2px solid transparent;background:#0a0d1c;display:grid;place-items:center;box-sizing:border-box;outline:1px solid var(--line2,#2a3358)}.g3-cameo button[aria-checked=true]{opacity:1;font-weight:700}.g3-cameo button[aria-checked=true] img,.g3-cameo button[aria-checked=true] .none{border-color:var(--acc,#4fd1c5);box-shadow:0 0 0 3px rgba(79,209,197,.3)}.g3-cameo button:focus-visible{outline:2px solid var(--acc,#4fd1c5);outline-offset:2px}
  .g3-out video{width:100%;border-radius:12px;margin-top:10px;background:#000}
  .g3-note{margin:8px 0 0}
  .g3-strip{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}.g3-strip:empty{display:none}.g3-strip figure{margin:0}.g3-strip img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block}.g3-strip figcaption{font-size:11px;opacity:.7;margin-top:2px}
  /* the player bar: a glass pill over the picture; the app's own range styling is reset so the accent progress shows */
  .g3-ctl{left:10px !important;right:10px !important;bottom:10px !important;padding:4px 14px 4px 4px !important;gap:10px !important;border-radius:999px;background:rgba(8,12,24,.62) !important;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.16)}
  .g3-ctl button{width:40px !important;height:40px !important;background:var(--acc,#4fd1c5) !important;color:#04101a !important}.g3-ctl button:hover{filter:brightness(1.1)}
  .g3-ctl input[type=range]{-webkit-appearance:none !important;appearance:none !important;flex:1;min-width:0;height:6px !important;min-height:0 !important;padding:0 !important;margin:0 !important;border:0 !important;border-radius:6px !important;box-shadow:none !important;background:linear-gradient(to right,var(--acc,#4fd1c5) var(--p,0%),rgba(255,255,255,.25) var(--p,0%)) !important;outline:none;cursor:pointer}
  .g3-ctl input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;border-radius:50%;background:#fff;border:0;box-shadow:0 1px 6px rgba(0,0,0,.5)}.g3-ctl input[type=range]::-moz-range-thumb{width:16px;height:16px;border:0;border-radius:50%;background:#fff}
  .g3-ctl input[type=range]:focus-visible{outline:2px solid #fff;outline-offset:4px}
  .g3-ctl span{font-variant-numeric:tabular-nums;font-size:12px !important;min-width:68px !important}
  .g3-big{width:52px !important;height:52px !important;margin:-26px 0 0 -26px !important}
  .g3-thumbs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:8px}.g3-thumbs:empty{display:none}
  .g3-thumbs button{all:unset;cursor:pointer;display:block;min-width:0;border-radius:10px;overflow:hidden;border:2px solid transparent;opacity:.7;transition:opacity .2s,border-color .2s;position:relative}.g3-thumbs button:hover{opacity:1}.g3-thumbs button[aria-current=true]{opacity:1;border-color:var(--acc,#4fd1c5)}.g3-thumbs button:focus-visible{outline:2px solid var(--acc,#4fd1c5);outline-offset:2px}
  .g3-thumbs img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#0a0d1c}.g3-thumbs span{display:block;padding:3px 5px;font-size:10.5px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:rgba(8,12,24,.8);color:#fff}
  /* story-style player: label and play in the top corners, four shot segments along the bottom */
  .g3-top{position:absolute;left:10px;right:10px;top:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;z-index:2;pointer-events:none}
  .g3-shotname{pointer-events:none;font-size:12px;font-weight:600;color:#fff;background:rgba(8,12,24,.6);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border-radius:999px;padding:6px 12px;min-height:0 !important;min-width:0 !important;max-width:70%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .g3-top button{pointer-events:auto;width:44px !important;height:44px !important;border-radius:50%;background:rgba(8,12,24,.6) !important;color:#fff !important;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.2);margin:-6px -6px 0 0}.g3-top button:hover{background:rgba(8,12,24,.8) !important}
  #g3Stage .g3-ctl{left:10px !important;right:10px !important;bottom:6px !important;padding:0 !important;gap:5px !important;background:none !important;border:0 !important;border-radius:0 !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important}
  #g3Stage #g3Segs button{all:unset !important;flex:1 !important;height:30px !important;width:auto !important;min-width:0 !important;display:flex !important;align-items:center !important;cursor:pointer;position:relative !important;background:none !important;border:0 !important;filter:none !important}
  #g3Stage #g3Segs button i{display:block;height:4px;border-radius:2px;width:0;background:#fff;position:relative;z-index:1;transition:none}
  #g3Segs button:before{content:"";position:absolute;left:0;right:0;height:4px;border-radius:2px;background:rgba(255,255,255,.38)}
  #g3Segs button[aria-current=true]:before{background:rgba(255,255,255,.55)}#g3Segs button:focus-visible{outline:2px solid #fff;outline-offset:-2px;border-radius:4px}
  .g3-big,.g3-top{display:none !important}
  /* the mode row: the chosen card sits on the left with a sliver of the card before it showing, and every card (the last ones too) can be scrolled to there, from either side */
  #lookBar .xp-looks{scroll-padding-left:var(--peek) !important;scroll-behavior:smooth;scroll-snap-type:x proximity}
  #lookBar .xp-looks::after{content:"";grid-column:span 2;pointer-events:none}#g3Canvas{cursor:pointer}
  @media (max-width:600px){.g3-grid,.g3-models{grid-template-columns:1fr}}`;
  document.head.appendChild(css);

  const panel = document.createElement('section');
  panel.id = 'g3Panel'; panel.className = 'panel'; panel.hidden = true;
  wrap.prepend(panel);

  let cfg = null, scene3d = null, loading = null;
  const guide = {}, stills = {}, busy = {}; // guide[id] = data URL of the 3D frame; stills[id] = { image, approved }
  let model = 'muse', seconds = 5, film = null, playing = false, t0 = 0, curFrame = 0, raf = 0;

  const api = async (path, body) => {
    const r = await fetch('/api/guide3d' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ')');
    return j;
  };

  // the "3D guide" card sits in the mode row (Story mode / 2.5D clips / ...), right after AI film; the row is rebuilt on redraws, so it is put back when missing
  const ART = '<defs><linearGradient id="g-g3d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c38b"/><stop offset=".6" stop-color="#c9855a"/><stop offset="1" stop-color="#5a3a2c"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-g3d)"/><circle cx="120" cy="24" r="10" fill="#fff1c9" opacity=".95"/><path d="M0 62C30 40 60 56 92 44S140 52 160 58V90H0Z" fill="#a8643f"/><path d="M0 76C40 60 80 78 124 64S150 70 160 70V90H0Z" fill="#6b3f2b"/><g transform="translate(58 50)" fill="#1a0f0b"><path d="M0 12 8 4 24 4 30 0 34 6 30 8 28 14 26 22 24 14 14 14 12 22 10 14 4 22Z"/><circle cx="16" cy="-3" r="3"/></g><path d="M14 20h18M14 27h26" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round"/><path d="M120 56l4-4 4 4-4 4z" fill="#00e5ff" opacity=".9"/>';
  let was = null;
  const onGuide = () => document.body.classList.contains('guide-mode');
  function ensureTile() {
    const strip = document.querySelector('#lookBar .xp-looks'); if (!strip) return;
    let tile = strip.querySelector('[data-look="guide3d"]');
    if (!tile) {
      tile = document.createElement('button'); tile.type = 'button'; tile.setAttribute('role', 'radio'); tile.dataset.look = 'guide3d';
      tile.innerHTML = '<svg class="xp-thumb" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + ART + '</svg><i class="xp-tick"><svg class="ic" aria-hidden="true"><use href="#i-circle-check"></use></svg></i><b>3D guide</b><small>3D animation first</small>';
      const film = strip.querySelector('[data-look="film"]');
      if (film) film.after(tile); else strip.prepend(tile);
    }
    tile.setAttribute('aria-checked', String(onGuide()));
    if (onGuide()) { // the guide is the chosen card: remember the one that was chosen so leaving puts it back
      strip.querySelectorAll('[data-look]:not([data-look="guide3d"])').forEach((x) => { if (x.getAttribute('aria-checked') === 'true') { was = x.dataset.look; x.setAttribute('aria-checked', 'false'); } });
    } else if (was) { const x = strip.querySelector('[data-look="' + was + '"]'); if (x) x.setAttribute('aria-checked', 'true'); was = null; }
    const bar = document.getElementById('lookBar'); if (bar && panel.previousElementSibling !== bar) bar.after(panel);
  }
  // like the other cards: the row glides so the chosen card is the first one in view
  function glide(key, tries = 0) {
    const strip = document.querySelector('#lookBar .xp-looks'), on = strip && strip.querySelector('[data-look="' + key + '"]'); if (!on) return;
    if (!strip.clientWidth && tries < 20) return void setTimeout(() => glide(key, tries + 1), 50); // not laid out yet
    const peek = parseFloat(getComputedStyle(strip).getPropertyValue('--peek')) || 0;
    const to = Math.min(strip.scrollWidth - strip.clientWidth, Math.max(0, on.offsetLeft - strip.firstElementChild.offsetLeft - peek)), from = strip.scrollLeft;
    cancelAnimationFrame(strip.__g3raf);
    if (Math.abs(to - from) < 2 || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { strip.scrollLeft = to; return; }
    const snap = strip.style.scrollSnapType, beh = strip.style.scrollBehavior; strip.style.scrollSnapType = 'none'; strip.style.scrollBehavior = 'auto';
    const t0 = performance.now(), D = 450, ease = (u) => (u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
    const step = (now) => { const u = Math.min(1, (now - t0) / D); strip.scrollLeft = from + (to - from) * ease(u); if (u < 1) strip.__g3raf = requestAnimationFrame(step); else { strip.scrollLeft = to; strip.style.scrollSnapType = snap; strip.style.scrollBehavior = beh; } };
    strip.__g3raf = requestAnimationFrame(step);
  }
  // however the row got scrolled (a page change, a stale position), the chosen card ends up on the left unless you are scrolling it yourself
  let touched = false;
  function alignChosen(force) {
    const strip = document.querySelector('#lookBar .xp-looks'); if (!strip || (touched && !force) || !strip.clientWidth) return;
    const on = strip.querySelector('[aria-checked=true]'); if (!on) return;
    const to = Math.min(strip.scrollWidth - strip.clientWidth, Math.max(0, on.offsetLeft - strip.firstElementChild.offsetLeft - (parseFloat(getComputedStyle(strip).getPropertyValue('--peek')) || 0)));
    if (Math.abs(strip.scrollLeft - to) > 2) glide(on.dataset.look);
  }
  const alignSoon = (force) => [150, 700, 1600].forEach((ms) => setTimeout(() => alignChosen(force), ms));
  [600, 1500, 3000].forEach((ms) => setTimeout(() => alignChosen(), ms));
  // a tapped card, or this page shown again inside the shell (its size goes from nothing to full): put the chosen card back on the left
  document.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('#lookBar .xp-looks')) touched = true; }, true);
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#lookBar .xp-looks button')) { touched = false; alignSoon(true); } }, true);
  window.addEventListener('resize', () => alignSoon(false));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) alignSoon(false); });
  function setMode(guideOn) {
    document.body.classList.toggle('guide-mode', guideOn);
    panel.hidden = !guideOn;
    ensureTile();
    if (guideOn) glide('guide3d');
    if (guideOn) start(); else stop();
    try { sessionStorage.setItem('storyMode', guideOn ? 'guide' : 'story'); } catch (e) {}
  }
  // clicks on the row: the guide card opens the guide; any other card leaves it (AI film = back to the Story form, the rest go to their own page as before)
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#lookBar [data-look]'); if (!b) return;
    if (b.dataset.look === 'guide3d') { e.preventDefault(); e.stopPropagation(); if (!onGuide()) setMode(true); return; }
    if (onGuide()) {
      const base = was; // the card that was chosen before the guide: film on the Story page, another look on the 2.5D page
      setMode(false);
      if (b.dataset.look === 'film' && (!base || base === 'film')) { // already the Story page: no navigation, just show the card
        e.stopPropagation();
        const strip = document.querySelector('#lookBar .xp-looks'); if (strip) { strip.querySelectorAll('[data-look]').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.look === 'film'))); }
        setTimeout(() => glide('film'), 30);
      }
    }
  }, true);
  let tileTimer = 0;
  new MutationObserver(() => { clearTimeout(tileTimer); tileTimer = setTimeout(ensureTile, 60); }).observe(wrap, { childList: true, subtree: true });
  ensureTile();

  async function start() {
    if (!cfg) {
      panel.innerHTML = '<p class="meta">Loading…</p>';
      try { cfg = await api(''); } catch (e) {
        panel.innerHTML = '<p class="err" style="display:block">' + esc(e.message) + '</p><p class="meta">If the server was just updated, restart it, then try again.</p><button class="btn" type="button" id="g3Retry">Try again</button>';
        $('#g3Retry').onclick = start; return;
      }
      cfg.models = cfg.models.filter((m) => m.id === 'muse'); seconds = cfg.defaultSeconds || 10;
      draw();
    }
    await loadScene();
  }

  const PLAY = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>';
  function draw() {
    const sc = cfg.scenes[0];
    panel.innerHTML = `
      <h2 class="g3-h">3D guide</h2>
      <section class="g3-step"><div class="g3-lab"><i>1</i>Your idea <span class="meta">optional</span></div>
        <textarea id="g3Idea" rows="3" maxlength="300" placeholder="Mood, time of day, story. e.g. a stormy dusk, the rider races to reach the village. Say '5 sec' for a shorter film (default 10 sec)."></textarea></section>
      <section class="g3-step"><div class="g3-lab"><i>2</i>The 3D render <span class="meta">the camera and the gallop</span></div>
        <div class="g3-stage" id="g3Stage"><canvas id="g3Canvas" width="1280" height="720" aria-label="3D guide animation: ${esc(sc.name)}"></canvas><button type="button" class="g3-big" id="g3Big" aria-label="Play the 3D render"><svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></button>
          <div class="g3-top"><span class="g3-shotname" id="g3Time">Low side tracking</span><button type="button" id="g3Play" aria-label="Play">${PLAY}</button></div>
          <div class="g3-ctl" id="g3Segs" role="group" aria-label="Camera shots"></div></div>
        <p class="meta g3-note" id="g3Fail" hidden></p></section>
      <section class="g3-step" id="g3CameoBox" hidden><div class="g3-lab"><i>3</i>Cameo <span class="meta">your influencer is the rider</span></div><div class="g3-cameo" id="g3Cameo" role="radiogroup" aria-label="Cameo"></div></section>
      <div class="actions g3-go"><button class="btn primary" type="button" id="g3Auto">Approve and make the film</button></div>
      <div class="g3-auto" id="g3AutoLog" aria-live="polite"></div>
      <div class="g3-strip" id="g3Strip"></div>
      <div class="err" id="g3Err" style="display:none"></div>
      <div class="g3-out" id="g3Out" aria-live="polite"></div>`;
    $('#g3Big').onclick = () => (playing ? pause() : play());
    $('#g3Canvas').onclick = () => (playing ? pause() : play());
    $('#g3Play').onclick = () => (playing ? pause() : play());
    $('#g3Auto').onclick = autoAll;
    loadCameos();
    grid(); refresh();
  }

  async function loadScene() {
    if (scene3d || loading) return loading;
    const fail = (msg) => { const f = $('#g3Fail'); if (f) { f.hidden = false; f.textContent = msg; } };
    loading = (async () => {
      try {
        const mod = await import('/guide3d/dunes.js');
        const canvas = $('#g3Canvas');
        scene3d = mod.createDunesScene(canvas, 1280, 720);
        for (const sh of mod.SHOTS) { scene3d.renderFrame(sh.frame); guide[sh.id] = canvas.toDataURL('image/jpeg', 0.95); sh.url = guide[sh.id]; }
        window.__g3Shots = mod.SHOTS;
        grid(); show(10); refresh();
      } catch (e) { fail('The 3D guide needs WebGL, and this browser could not start it (' + e.message + ').'); }
      loading = null;
    })();
    return loading;
  }

  const shots = () => (window.__g3Shots || []).map((s) => ({ ...s, label: (cfg.scenes[0].shots.find((x) => x.id === s.id) || {}).label || s.label }));
  const clock = (sec) => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
  const shotAt = (f) => (f < 40 ? 0 : f < 100 ? 1 : f < 180 ? 2 : 3);
  // four story-style segments, one per camera shot: tap one to jump there, the fill shows where you are
  function segs() {
    const box = $('#g3Segs'); if (!box) return; const list = shots(); if (!list.length) return;
    if (box.children.length !== list.length) {
      box.innerHTML = list.map((x) => '<button type="button" data-f="' + x.frame + '" aria-label="' + esc(x.label) + '"><i></i></button>').join('');
      box.onclick = (e) => { const b = e.target.closest('button'); if (b) { pause(); show(+b.dataset.f); } };
    }
    const n = scene3d ? scene3d.FRAMES : 240;
    [...box.children].forEach((b, i) => {
      const a = list[i].frame, z = i + 1 < list.length ? list[i + 1].frame : n;
      b.firstChild.style.width = (Math.max(0, Math.min(1, (curFrame - a) / (z - a))) * 100) + '%';
      b.setAttribute('aria-current', String(curFrame >= a && curFrame < z));
    });
    const cur = list.filter((x) => curFrame >= x.frame).pop() || list[0];
    const nm = $('#g3Time'); if (nm) nm.textContent = cur.label;
  }
  function show(i) {
    if (!scene3d) return; curFrame = Math.max(0, Math.min(scene3d.FRAMES - 1, i)); scene3d.renderFrame(curFrame);
    segs();
    const st = $('#g3Stage'); if (st) { if (!playing && (curFrame < 12 || curFrame >= scene3d.FRAMES - 2)) st.setAttribute('data-idle', ''); else st.removeAttribute('data-idle'); }
  }
  function play() { if (!scene3d) return; playing = true; { const pb = $('#g3Play'); pb.innerHTML = PAUSE; pb.setAttribute('aria-label', 'Pause'); } const st = $('#g3Stage'); if (st) st.setAttribute('data-playing', ''); const from = curFrame >= scene3d.FRAMES - 1 ? 0 : curFrame; t0 = performance.now() - (from / scene3d.FPS) * 1000; const tick = () => { if (!playing) return; const f = Math.floor(((performance.now() - t0) / 1000) * scene3d.FPS); if (f >= scene3d.FRAMES) { show(scene3d.FRAMES - 1); pause(); return; } show(f); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }
  function pause() { playing = false; cancelAnimationFrame(raf); const st = $('#g3Stage'); if (st) st.removeAttribute('data-playing'); const b = $('#g3Play'); if (b) { b.innerHTML = PLAY; b.setAttribute('aria-label', 'Play'); } }
  function stop() { pause(); }

  // Cameo: pick one of the saved influencers as the rider. Their face pictures go with every still, and the check compares the result to them.
  let infs = [], cameo = null; // cameo = { id, name, desc, images: [data URLs] }
  const toData = (url) => fetch(url).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((bm) => {
    const k = Math.min(1, 1280 / Math.max(bm.width, bm.height)), c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.92);
  });
  function drawCameos() {
    const box = $('#g3CameoBox'), row = $('#g3Cameo'); if (!box || !row) return;
    box.hidden = !infs.length; if (!infs.length) return;
    row.innerHTML = '<button type="button" role="radio" data-id="" aria-checked="' + (!cameo) + '"><span class="none">—</span>Default rider</button>' + infs.map((p) => '<button type="button" role="radio" data-id="' + esc(p.id) + '" aria-checked="' + (!!cameo && cameo.id === p.id) + '"><img src="' + esc(p.image) + '" alt="">' + esc(p.name) + '</button>').join('');
    row.querySelectorAll('button').forEach((b) => b.onclick = () => pickCameo(b.dataset.id));
  }
  async function pickCameo(id) {
    if (!id) { cameo = null; drawCameos(); return; }
    const p = infs.find((x) => x.id === id); if (!p) return;
    const urls = [p.image, p.views && p.views.front, p.views && p.views.half, p.views && p.views.left].filter(Boolean).filter((u, i, a) => a.indexOf(u) === i).slice(0, 3);
    const row = $('#g3Cameo'); if (row) row.style.opacity = '.5';
    try { cameo = { id: p.id, name: p.name, desc: p.desc || '', images: await Promise.all(urls.map(toData)) }; } catch (e) { cameo = null; err('Could not load that influencer\'s pictures.'); }
    if (row) row.style.opacity = ''; drawCameos();
  }
  async function loadCameos() { try { const j = await (await fetch('/api/influencers')).json(); infs = (j.influencers || []).filter((p) => p.image); } catch (e) { infs = []; } drawCameos(); }
  const cameoBody = () => (cameo ? { name: cameo.name, desc: cameo.desc, images: cameo.images } : undefined);
  const idea = () => (($('#g3Idea') || {}).value || '').trim();
  const subject = () => cfg.scenes[0].subject;
  const err = (m) => { const e = $('#g3Err'); if (!e) return; e.style.display = m ? 'block' : 'none'; e.textContent = m || ''; };
  const need = () => (cfg.models.find((m) => m.id === model) || { needs: [] }).needs;
  // the pictures show here as they are made
  function grid() {
    const g = $('#g3Strip'); if (!g) return;
    g.innerHTML = shots().filter((s) => stills[s.id]).map((s) => `<figure><img src="${stills[s.id].image}" alt="${esc(s.label)}"><figcaption>${esc(s.label)}${stills[s.id].approved ? ' ✓' : ''}</figcaption></figure>`).join('');
  }
  // the idea can ask for a length ("5 sec"); with no ask the film is the default 10 s
  const askedSeconds = () => { const m = idea().match(/\b(\d{1,2})\s*(?:-\s*)?(?:sec(?:ond)?s?|s)\b/i); if (!m) return cfg.defaultSeconds || 10; const n = +m[1], lo = cfg.seconds[0], hi = cfg.seconds[cfg.seconds.length - 1]; return Math.max(lo, Math.min(hi, n)); };
  const autoEstimate = () => {
    const m = cfg.models.find((x) => x.id === model), pics = need().length * (cfg.stillCost + (cfg.checkCost || 0)), film = m.perSecond * seconds, redo = need().length * cfg.stillCost;
    return { total: pics + film, max: pics + film + redo, redo, m };
  };
  function refresh() {
    if (!cfg || !$('#g3Auto')) return;
    $('#g3Auto').disabled = !!busy.film || !!busy.auto;
  }
  // approve the animation: four detailed pictures (each checked, redone once if it fails), then the film. One confirm card covers the lot.
  async function autoAll() {
    err(''); seconds = askedSeconds();
    const a = autoEstimate(), log = $('#g3AutoLog'), prog = {}, say = (t) => {
      const ids2 = need(), L = (id) => (shots().find((x) => x.id === id) || {}).label || id;
      const all = ids2.concat('film'), done = all.filter((k) => prog[k] === 'done').length, cur = all.findIndex((k) => prog[k] === 'work'), pct = Math.round((done + (cur >= 0 ? .5 : 0)) / all.length * 100);
      const head = cur < 0 ? 'Getting ready' : all[cur] === 'film' ? 'Making your film' : 'Picture ' + (cur + 1) + ' of ' + ids2.length + ' · ' + L(all[cur]);
      log.innerHTML = '<div class="g3-prog" role="status" aria-live="polite"><div class="g3-prog-top"><b>' + esc(head) + '</b><span>' + pct + '%</span></div><div class="g3-bar"><i style="width:' + pct + '%"></i></div><ol class="g3-steps" aria-hidden="true">' + all.map((k, n) => '<li data-s="' + (prog[k] || 'wait') + '"><i>' + (prog[k] === 'done' ? '\u2713' : (k === 'film' ? '\u25B6' : n + 1)) + '</i></li>').join('') + '</ol><p class="g3-msg">' + esc(t) + '</p></div>';
    };
    const ids = need();
    const ok = await S.confirmSpend({ title: 'Make the film?', total: a.total, rows: [['Pictures', `${ids.length} detailed pictures, each checked (about ${money(cfg.stillCost)} each)`], ['Film', `${seconds} s at ${a.m.resolution}`]], note: `A picture that shows two horses or a bad shape is redone once, at most ${money(a.redo)} more.` });
    if (!ok) return;
    busy.auto = true; refresh(); const goBtn = $('#g3Auto'), goTxt = goBtn.textContent; goBtn.textContent = 'Working…';
    try {
      for (const id of ids) {
        const label = (shots().find((s) => s.id === id) || {}).label;
        let fix = '', good = false, last = null;
        for (let tryN = 0; tryN < 2 && !good; tryN++) {
          prog[id] = 'work'; say(label + (tryN ? ': making it again…' : ': making a detailed picture…'));
          const r = await api('/still', { scene: cfg.scenes[0].id, shot: id, frame: guide[id], subject: subject(), fix, idea: idea(), cameo: cameoBody() });
          last = r.image; stills[id] = { image: r.image, approved: false }; grid();
          say(label + ': checking it…');
          const c = await api('/check', { image: r.image, face: cameo ? cameo.images[0] : undefined });
          good = !!c.ok; fix = c.problems || 'exactly one horse and one rider, normal anatomy';
        }
        if (!good) throw new Error(label + ' still looks wrong after two tries, so no film was made. Press the button to try again.');
        stills[id].approved = true; prog[id] = 'done'; grid();
      }
      prog.film = 'work'; say('Sending the pictures to the film model…');
      await runFilm(log);
      log.innerHTML = '';
    } catch (e) { err(e.message); log.innerHTML = ''; }
    busy.auto = false; goBtn.textContent = goTxt; refresh();
  }


  async function runFilm() {
    err('');
    busy.film = true; refresh();
    const out = $('#g3Out'); out.innerHTML = '<p class="meta">Starting…</p>';
    try {
      const sel = {}; need().forEach((id) => { sel[id] = stills[id].image; });
      const r = await api('/video', { model, scene: cfg.scenes[0].id, seconds, subject: subject(), stills: sel, idea: idea(), cameo: cameo ? { name: cameo.name, desc: cameo.desc } : undefined });
      film = r.id;
      for (;;) {
        await new Promise((s) => setTimeout(s, 4000));
        const j = await api('/' + film);
        if (j.status === 'failed') throw new Error(j.error || 'The film failed.');
        if (j.status === 'done') { out.innerHTML = `<div class="g3-result"><b>Your film is ready</b><video controls playsinline src="/api/guide3d/${film}/final.mp4"></video><p class="meta g3-note"><a href="/api/guide3d/${film}/final.mp4?download" download>Download</a>${j.cost ? ' · cost ' + money(j.cost) : ''} · it is also in your Videos list</p></div>`; break; }
        out.innerHTML = `<p class="meta">${esc(j.step || 'Working')}…</p>`;
      }
    } catch (e) { out.innerHTML = ''; err(e.message); }
    busy.film = false; refresh();
  }

  try { if (sessionStorage.getItem('storyMode') === 'guide' && !/[?&]format=/.test(location.search)) { const t = setInterval(() => { if (document.querySelector('#lookBar .xp-looks') || ++n > 40) { clearInterval(t); setMode(true); } }, 150); let n = 0; } } catch (e) {}
})();
