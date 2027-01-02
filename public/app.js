// Shared shell: sidebar (desktop), tab bar (mobile), page heading, server status, toasts.
document.documentElement.dataset.uiTheme = 'normal'; // one look only: the neon theme is gone
// The three fonts (Urbanist, Outfit, Jost): pages link them; this adds the link where a page has none
const loadNormalFont = () => { if (document.documentElement.dataset.uiTheme !== 'normal' || document.getElementById('jost-font')) return; const l = document.createElement('link'); l.id = 'jost-font'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Jost:wght@400;500;600;700&family=Outfit:wght@400;500;600;700&family=Urbanist:wght@400;500;600;700&display=swap'; document.head.append(l); };
loadNormalFont();
(function () {
  if (window.__shellRedirect) return; // this page is being replaced by the shell right now
  // The app's version, shown in every page footer. Raise it with each release and add a line to
  // CHANGELOG.md; v1.0 is kept for the first public release.
  const VERSION = '0.0.014631';
  const svg = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    clip: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9.5 5 2.5-5 2.5z"/>'),
    single: svg('<rect x="3" y="10" width="18" height="11" rx="2"/><path d="M3 10 4 6.2 20 3.5 20.7 7.2 3 10M8.5 5.5 11 8.8M13.8 4.6l2.5 3.3"/><path d="m10.3 13.2 4.4 2.3-4.4 2.3z"/>'), // Single clip: a clapperboard with play
    story: svg('<rect x="2" y="6" width="9" height="12" rx="1.5"/><rect x="13" y="6" width="9" height="12" rx="1.5"/>'),
    ugc: svg('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>'),
    motion: svg('<path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2"/><circle cx="12" cy="12" r="3"/>'),
    shorts: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="m10 8.5 5.5 3.5-5.5 3.5z"/>'), // Clipper: a square frame with play
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    history: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>'),
    brain: svg('<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V6a2 2 0 0 0-3-2Z"/><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>'),
    core: svg('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9Z"/><path d="M12 3v18M4 7.5l8 4.5 8-4.5"/>'), // CORE: the outlined cube
    agent: svg('<circle cx="5.5" cy="17" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="18.5" cy="15.5" r="2"/><path d="M6.5 15.2 11 7.8M13 7.8l4.5 5.9M7.5 16.8l9-1.1"/>'), // Nova: a constellation, three linked stars (one mind, many parts)
    pen: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
    people: svg('<circle cx="9" cy="8" r="3"/><path d="M3 19c.6-3 3-4.6 6-4.6s5.4 1.6 6 4.6"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.6c1.8.6 2.7 2 3 4.4"/>'),
  };
  // App feel on phones: no pinch zoom (iOS ignores user-scalable=no; double-tap zoom is off via touch-action in CSS), and the nav,
  // icons and buttons never open the copy / share callout on a long press.
  ['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.sb,.tabbar,.radial,.btn,button,.chip,svg,.look-card,.pagehead')) e.preventDefault(); });
  // starting a text selection inside the page heading (a long press) is refused as well
  document.addEventListener('selectstart', (e) => { const n = e.target && (e.target.nodeType === 3 ? e.target.parentElement : e.target); if (n && n.closest && n.closest('.pagehead')) e.preventDefault(); }, true);
  document.addEventListener('dragstart', (e) => { if (e.target.closest && e.target.closest('.sb,.tabbar,.radial,svg')) e.preventDefault(); });

  // Off screen: the browser tab is hidden. Background status checks (queue, spend, server) pause then.
  // out of sight: the app is in the background, or this page is one the shell keeps loaded behind the page on screen
  // (it pulls fresh data when it is shown again: the "shown" message below)
  const offScreen = () => { if (document.hidden) return true; try { const sh = window.parent !== window && window.parent.__shell; return !!(sh && sh.active && sh.active() !== window); } catch { return false; } };

  // pages that live inside another page (a mode of it): they are not in the menu, and their parent shows as the current page
  const FOLD = { '/ugc': '/ugc-studio', '/estudio': '/story' }, FOLD_OF = (p) => FOLD[p] || p;
  const items = [
    ['/scripts', 'Nova', ICON.agent, 'Researches what is viral, writes your story (chat)'],
    ['/story', 'Story mode', ICON.story, 'Scenes, narration, stitch'],
    ['/ugc-studio', 'UGC Studio', ICON.ugc, 'Product, persona, one finished clip'],
    ['/influencers', 'Persona', ICON.people, 'Your AI persona library'],
    ['/single', 'Single clip', ICON.single, 'One prompt, one video'],
    ['/motion', 'Poses & motion', ICON.motion, 'Poses for TikTok, copy motion'],
    ['/estudio', 'Explainer Studio', ICON.story, 'Charts, maps, diagrams drawn in code, free'],
    ['/shorts', 'Clipper', ICON.shorts, 'Long video → ready-to-post clips'],
    ['/intelligence', 'CORE', ICON.core, 'What the app has learnt'],
    ['/history', 'History', ICON.history, 'Everything you made, search, retry'],
    ['/settings', 'Settings', ICON.gear, 'Models, Muse by Meta, spend cap'],
  ];
  // clean URLs (/shorts) and old ones (/shorts.html, /index.html) both count as the same page
  const here = location.pathname.replace(/\.html$/, '').replace(/^\/index$/, '/') || '/';
  const navHere = FOLD_OF(here);

  const side = document.createElement('aside');
  side.className = 'sb';
  side.innerHTML =
    '<a class="sb-brand" href="/scripts"><span class="sb-logo">'+ICON.clip+'</span><span>VD<em>0</em></span></a>' +
    '<div class="sb-nav">' +
    items.filter((i) => !FOLD[i[0]]).map((i) => `<a href="${i[0]}" class="${i[0] === navHere ? 'on' : ''}" title="${i[1]}: ${i[3]}"${i[0] === navHere ? ' aria-current="page"' : ''}><span class="ic">${i[2]}</span><span class="tx"><b>${i[1]}</b><small>${i[3]}</small></span></a>`).join('') +
    '</div><a class="sb-queue" id="sbQueue" href="/history?status=running" hidden><span class="dot ok"></span><span id="sbQueueTxt"></span></a>' +
    '<div class="sb-foot"><span class="dot" id="sbDot"></span><span id="sbTxt">LINKING…</span><button type="button" class="sb-help" id="sbHelp" aria-label="Help">?</button></div>';
  document.body.prepend(side);

  // Mobile tab bar: 4 main tabs (Nova, Story | + | UGC, Persona) + a centre "more" orb that fans the remaining
  // pages out on an arc (Single clip lives there for now). The order of PRIMARY is the order on the bar.
  const PRIMARY = ['/scripts', '/story', '/ugc-studio', '/influencers']; // Nova, Story, UGC, Persona
  const prim = PRIMARY.map((p) => items.find((i) => i[0] === p));
  const more = items.filter((i) => !PRIMARY.includes(i[0]) && !FOLD[i[0]]);
  const inMore = more.find((i) => i[0] === navHere);
  const goTo = (p) => p; // Story opens on the AI film look
  const tab = (i) => `<a href="${goTo(i[0])}" class="${i[0] === navHere ? 'on' : ''}"${i[0] === navHere ? ' aria-current="page"' : ''}><span>${i[2]}</span>${i[1].split(' ')[0]}</a>`;
  const tabs = document.createElement('nav');
  tabs.className = 'tabbar';
  tabs.setAttribute('aria-label', 'Pages');
  tabs.innerHTML = tab(prim[0]) + tab(prim[1]) +
    `<button type="button" class="tb-more${inMore ? ' on' : ''}" aria-label="More pages" aria-expanded="false" aria-controls="radial">` +
    `<span class="tb-orb">${svg('<path d="M12 5v14M5 12h14"/>')}</span><small>${inMore ? inMore[1].split(' ')[0] : 'More'}</small></button>` +
    tab(prim[2]) + tab(prim[3]);
  document.body.append(tabs);

  const scrim = document.createElement('div');
  scrim.className = 'radial-scrim';
  const radial = document.createElement('div');
  radial.className = 'radial';
  radial.id = 'radial';
  radial.setAttribute('role', 'menu');
  radial.setAttribute('aria-label', 'More pages');
  // the pages fan out on a full circle in the middle of the screen (roomy on any phone), around a centre close button
  // as wide as the screen allows (a label is about 96 px wide, so the ring stops 54 px short of each side), never smaller than before
  // The names sit below the icons. The ring has to hold an icon plus its name wherever the dial is spun to (the worst place is straight down:
  // radius + 60), so the ring is R + 60 and R is as large as the screen allows, never below 104.
  const n = more.length, RING = 60;
  let R = 118; // set by layout() below each time the menu opens
  radial.innerHTML = `<span class="radial-ring" aria-hidden="true"></span>` +
    `<button type="button" class="radial-x" aria-label="Close menu">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</button>` + more.map((i, k) => {
    const a = (-90 + (360 * k) / n) * Math.PI / 180;
    return `<a role="menuitem" href="${i[0]}" draggable="false" class="${i[0] === navHere ? 'on' : ''}" style="--x:${(Math.cos(a) * R).toFixed(1)}px;--y:${(Math.sin(a) * R).toFixed(1)}px;--d:${k * 40}ms">` +
      `<span class="ro">${i[2]}</span><b>${i[1]}</b></a>`;
  }).join('');
  radial.style.setProperty('--r', R + 'px');
  document.body.append(scrim, radial);
  // Location readout in the open menu (bottom-left, over the tab bar): "LOCATION: city, region · country", from /api/geo,
  // which on the live site is Cloudflare's own data about this request. Asked once per tab; shown only while the menu is open.
  {
    const geo = document.createElement('div');
    geo.className = 'radial-geo';
    geo.setAttribute('aria-live', 'polite');
    // the place is always shown in full on its one line: if it is too long for the space left of the + button, its text shrinks to fit
    const fit = () => {
      const gl = geo.querySelector('.gl'); if (!gl || !gl.clientWidth) return;
      gl.style.fontSize = ''; gl.style.whiteSpace = '';
      let s = parseFloat(getComputedStyle(gl).fontSize);
      while (gl.scrollWidth > gl.clientWidth + 0.5 && s > 4.5) { s -= 0.25; gl.style.fontSize = s + 'px'; }
      // still too long even small (a very long place on a narrow phone): never cut it, let it take one more line instead
      if (gl.scrollWidth > gl.clientWidth + 0.5) { gl.style.fontSize = ''; gl.style.whiteSpace = 'normal'; }
    };
    const paint = (txt) => { geo.innerHTML = `<span class="gl-k">Location:</span> <span class="gl" data-t="${txt.replace(/"/g, '&quot;')}">${txt.replace(/</g, '&lt;')}</span>`; fit(); };
    addEventListener('resize', fit);
    paint('Scanning…');
    document.body.append(geo);
    const show = (g) => {
      if (!g || (!g.country && !g.region && !g.city)) return paint(g && g.local ? 'Local' : 'Unknown');
      let country = g.country;
      try { country = new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' }).of(g.country) || g.country; } catch {}
      paint([g.city || g.region, country].filter(Boolean).join(' · ')); // city · country fits the one line (region only without a city)
    };
    let cached = null;
    try { cached = JSON.parse(sessionStorage.getItem('geo') || 'null'); } catch {}
    if (cached) show(cached);
    else fetch('/api/geo').then((r) => r.ok ? r.json() : null).then((g) => { try { sessionStorage.setItem('geo', JSON.stringify(g)); } catch {} show(g); }).catch(() => show(null));
  }
  // radio player (controls under the dial and in the sidebar)
  // the radio player is switched off for now: put this line back to bring it back
  // { const m = document.createElement('script'); m.src = '/music.js'; m.defer = true; document.head.appendChild(m); }

  // drag anywhere on the dial to spin it: the pages orbit the centre (labels stay upright), the dashed ring turns
  // with them, and a flick keeps it coasting for a moment. A tap without movement still opens the page.
  {
    const items = [...radial.querySelectorAll('a')], ring = radial.querySelector('.radial-ring');
    let rot = 0, drag = null, vel = 0, coast = 0, moved = false;
    const place = () => {
      items.forEach((el, k) => {
        const a = (-90 + (360 * k) / n + rot) * Math.PI / 180;
        el.style.setProperty('--x', (Math.cos(a) * R).toFixed(1) + 'px');
        el.style.setProperty('--y', (Math.sin(a) * R).toFixed(1) + 'px');
      });
      ring.style.setProperty('--rot', rot.toFixed(1) + 'deg');
    };
    // The dial is centred on the free area of the screen: left to right in the middle, top to bottom halfway between the top edge (below the
    // notch) and the top of the tab bar, so there is the same gap above and below. It gets as big as that area allows (an icon plus its name
    // needs RING px outside the radius), never smaller than 80.
    radial.layout = () => {
      const vv = window.visualViewport, W = document.documentElement.clientWidth || (vv && vv.width) || innerWidth, H = (vv && vv.height) || innerHeight; // clientWidth: without the scrollbar, which is what left:50% measures
      const tb = tabs.getBoundingClientRect(), bottom = tb.height > 0 && tb.top > 0 ? Math.min(tb.top, H) : H - 70;
      const sat = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0;
      const freeH = Math.max(200, bottom - sat), cx = W / 2, cy = sat + freeH / 2;
      R = Math.round(Math.max(110, Math.min(n > 5 ? 158 : 150, Math.min(W, 520) / 2 - 6 - RING, freeH / 2 - 6 - RING)));
      radial.style.left = cx + 'px'; radial.style.top = cy + 'px';
      const d = 2 * (R + RING);
      ring.style.cssText = `left:${-d / 2}px;top:calc(${-d / 2}px + 3mm);width:${d}px;height:${d}px`; // the background circle sits 3 mm below the buttons' centre
      place();
    };
    radial.layout();
    addEventListener('resize', () => { if (document.body.classList.contains('radial-open')) radial.layout(); });
    if (window.visualViewport) visualViewport.addEventListener('resize', () => { if (document.body.classList.contains('radial-open')) radial.layout(); });
    const angle = (e) => { const r = radial.getBoundingClientRect(); return Math.atan2(e.clientY - r.top, e.clientX - r.left) * 180 / Math.PI; };
    radial.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('.radial-x')) return;
      cancelAnimationFrame(coast);
      drag = { id: e.pointerId, last: angle(e), x: e.clientX, y: e.clientY, t: performance.now() }; vel = 0; moved = false;
    });
    radial.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!moved) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
        moved = true; radial.classList.add('spin');
        try { radial.setPointerCapture(e.pointerId); } catch {}
      }
      const a = angle(e), now = performance.now();
      let d = a - drag.last; if (d > 180) d -= 360; if (d < -180) d += 360;
      rot += d; vel = d / Math.max(8, now - drag.t); drag.last = a; drag.t = now;
      place();
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      if (!moved) return;
      // coast: the spin slows down on its own
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      let v = reduce ? 0 : Math.max(-0.6, Math.min(0.6, vel)), prev = performance.now();
      const step = (now) => {
        const dt = Math.min(40, now - prev); prev = now; rot += v * dt; v *= Math.pow(0.9, dt / 16); place();
        if (Math.abs(v) > 0.01) coast = requestAnimationFrame(step); else radial.classList.remove('spin');
      };
      coast = requestAnimationFrame(step);
    };
    radial.addEventListener('pointerup', end);
    radial.addEventListener('pointercancel', end);
    // a drag is not a tap: don't open the page the finger happened to lift on
    radial.addEventListener('click', (e) => { if (moved && e.target.closest('a')) { e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
  }

  const moreBtn = tabs.querySelector('.tb-more');
  const setOpen = (open, refocus, kb) => {
    if (open && radial.layout) radial.layout(); // centred on the free area, sized to the screen as it is right now
    document.body.classList.toggle('radial-open', open);
    moreBtn.setAttribute('aria-expanded', String(open));
    if (open && kb) setTimeout(() => radial.querySelector('a')?.focus({ preventScroll: true }), 60); // keyboard only: no focus box on a tap
    else if (refocus) moreBtn.focus();
  };
  const isOpen = () => document.body.classList.contains('radial-open');
  moreBtn.onclick = (e) => setOpen(!isOpen(), false, e.detail === 0);
  // Outside the dial: a tap on the left or right of the screen changes the music station (previous / next) while music
  // plays, and does nothing when it is off. A tap straight above or below the dial closes the menu (so does the More button).
  scrim.onclick = (e) => {
    const dx = e.clientX - radial.getBoundingClientRect().left;
    if (Math.abs(dx) <= 60) return setOpen(false);
    const r = window.studioRadio;
    if (!r || !r.on) return;
    dx < 0 ? r.prev() : r.next();
    const c = dx < 0 ? 'flash-l' : 'flash-r';
    scrim.classList.remove('flash-l', 'flash-r'); void scrim.offsetWidth; scrim.classList.add(c);
    setTimeout(() => scrim.classList.remove(c), 400);
  };
  radial.querySelector('.radial-x').onclick = () => setOpen(false, true);
  document.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false, true); }
    if (/^Arrow/.test(e.key)) { // move between items
      const as = [...radial.querySelectorAll('a')], k = as.indexOf(document.activeElement);
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      as[(k + step + as.length) % as.length].focus(); e.preventDefault();
    }
  });
  addEventListener('resize', () => isOpen() && setOpen(false));
  addEventListener('pageshow', () => setOpen(false)); // back button shouldn't restore an open menu
  // pages stay loaded in the app shell: a page left with More open must not show it open when you come back. It closes as
  // you pick a page from it (or any link), and again, without its animation, when the shell shows this page once more
  const shut = () => { if (!isOpen()) return; document.body.classList.add('radial-snap'); setOpen(false); setTimeout(() => document.body.classList.remove('radial-snap'), 60); };
  radial.addEventListener('click', (e) => { if (e.target.closest('a[href]')) setTimeout(shut, 0); });
  addEventListener('message', (e) => { if (e.origin === location.origin && e.data && (e.data.shell === 'shown' || e.data.shell === 'hidden')) shut(); });
  addEventListener('pagehide', shut);

  // Browsers without speculation rules (Safari, Firefox): start fetching a page as soon as a nav link is
  // touched or hovered, so the tap itself finds it ready.
  if (!(HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules'))) {
    const done = new Set([here]);
    const warm = (e) => {
      const a = e.target.closest && e.target.closest('.sb a, .tabbar a, .radial a');
      if (!a || done.has(a.pathname)) return;
      done.add(a.pathname);
      fetch(a.href, { credentials: 'same-origin', priority: 'high' }).catch(() => {});
    };
    addEventListener('pointerdown', warm, { passive: true, capture: true });
    addEventListener('mouseover', warm, { passive: true });
    moreBtn.addEventListener('click', () => more.forEach((i) => warm({ target: radial.querySelector(`a[href="${i[0]}"]`) })));
  }

  const wrap = document.querySelector('.wrap');
  const title = document.body.dataset.title;
  if (wrap && title) {
    const h = document.createElement('div');
    h.className = 'pagehead';
    h.innerHTML = `<h1 data-text="${title}">${title}</h1><p>${document.body.dataset.sub || ''}</p>`;
    h.dataset.sys = (here.replace(/\W/g, '') || 'core').toUpperCase().slice(0, 8) + '.0x' + ((title.length * 2654435761) >>> 0).toString(16).slice(0, 4).toUpperCase();
    wrap.prepend(h);
  }
  // ---------- Spend tracker: this month's AI spend (OpenRouter's own figure) + where it went (local log) ----------
  const asCredits = () => { try { return localStorage.getItem('units') !== 'usd'; } catch { return true; } }; // credits by default (A$1 = 100 credits); Australian dollars when switched in the credits dialog
  // costs arrive in US dollars as billed; shown as credits (1 credit = A$0.01) or A$, at the rate the server reads twice a day (/api/fx)
  const FX = () => { try { const r = +localStorage.getItem('fx-aud'); return r > 0.8 && r < 3 ? r : 1.54; } catch { return 1.54; } };
  try { if (!window.__fxAsked) { window.__fxAsked = 1; fetch('/api/fx').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.rate) localStorage.setItem('fx-aud', String(j.rate)); }).catch(() => {}); } } catch {}
  const creditNum = (usd) => { const c = usd * 100 * FX(); return !isFinite(c) ? '—' : c > 0 && c < 0.01 ? '<0.01' : c >= 1000 ? Math.round(c).toLocaleString('en-US') : c >= 100 ? String(Math.round(c)) : c >= 10 ? String(+c.toFixed(1)) : String(+c.toFixed(2)); }; // $1 = 100 credits
  const money = (n, d) => { if (n == null) return '—'; if (asCredits()) return creditNum(n) + ' cr'; const a = n * FX(); return a > 0 && a < 0.001 ? '<A$0.001' : 'A$' + a.toFixed(d ?? (Math.abs(a) < 1 ? 3 : 2)); };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sbSpend = document.createElement('button');
  sbSpend.type = 'button'; sbSpend.className = 'spend';
  sbSpend.innerHTML = '<span class="spend-k">Credits left</span><b class="spend-v">…</b><span class="spend-bar"><i></i></span><small class="spend-s"></small>';
  side.querySelector('.sb-foot').before(sbSpend);
  const chipHost = () => document.querySelector('.pagehead');
  const chip = document.createElement('button'); // phones: the sidebar is hidden, so a chip sits in the page head
  chip.type = 'button'; chip.className = 'spend-chip';
  chip.innerHTML = '<svg class=ic aria-hidden=true><use href=#i-zap></use></svg><b>…</b><span class="cr-u">credits</span>';
  const dlg = document.createElement('dialog');
  dlg.className = 'spend-dlg';
  dlg.setAttribute('aria-label', 'AI spend');
  document.body.append(dlg);
  // (the credits pill is no longer placed in the page head; the sidebar card and the details dialog stay)
  let spend = null;
  // Guest ("Continue without passcode"): their own daily allowance instead of the owner's money, no Settings, and a
  // clear way to sign in. The server keeps guests to their own space and limit whatever the page shows.
  const signIn = () => { (window.top || window).location.href = '/auth/logout'; };
  fetch('/auth/me').then((r) => (r.ok ? r.json() : null)).then((me) => {
    if (!me || me.role !== 'guest') return;
    document.documentElement.classList.add('is-guest');
    sbSpend.querySelector('.spend-k').textContent = 'Guest';
    sbSpend.querySelector('.spend-v').textContent = 'Looking around';
    sbSpend.querySelector('.spend-bar').hidden = true;
    sbSpend.querySelector('.spend-s').textContent = 'tap to sign in';
    sbSpend.title = 'You are a guest: you can look around. Tap to sign in and create.';
    sbSpend.onclick = signIn;
    const bar = document.createElement('div');
    bar.className = 'guest-bar';
    bar.innerHTML = `<span class="gb-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="3"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/></svg></span><span class="gb-txt" role="status">Sign in to create</span><span class="gb-old"><b>Guest</b> · looking around</span><button type="button" class="btn" data-guest-ok>Sign in</button>`;
    bar.querySelector('button').onclick = signIn;
    const host = document.querySelector('.pagehead');
    if (document.documentElement.dataset.uiTheme === 'normal') {
      // floats just above whatever is docked at the bottom: the nav bar, and on Core the message box
      document.body.append(bar);
      const place = () => {
        let top = innerHeight;
        document.querySelectorAll('.tabbar, .compose').forEach((e) => {
          const r = e.getBoundingClientRect();
          if (r.height && r.bottom > innerHeight - 140 && r.top > innerHeight * .4) top = Math.min(top, r.top);
        });
        bar.style.setProperty('--gb-bottom', Math.round(innerHeight - top) + 'px');
        // as wide as what it sits on: Core's message box, or else the page's content; centred on it
        const box = document.querySelector('.compose .cbox'), w = box && box.getBoundingClientRect().width ? box : document.querySelector('.wrap');
        if (w) {
          const r = w.getBoundingClientRect(), c = w === box ? null : getComputedStyle(w), l = r.left + (c ? parseFloat(c.paddingLeft) || 0 : 0), rt = r.right - (c ? parseFloat(c.paddingRight) || 0 : 0);
          if (rt - l > 200) { bar.style.setProperty('--gb-w', Math.round(Math.min(rt - l, 760)) + 'px'); bar.style.setProperty('--gb-x', Math.round((l + rt) / 2) + 'px'); }
        }
      };
      place(); addEventListener('resize', place); setInterval(place, 500);
    } else if (host) host.after(bar); else document.body.prepend(bar);
  }).catch(() => {});
  const paintSpend = (j) => {
    spend = j;
    // this month across every provider (OpenRouter's own figure + fal.ai), the same number the cap checks
    const or = j.openrouter, total = j.capUsed != null ? j.capUsed : or && or.month != null ? or.month : j.local.total;
    // credits available = what can still be spent: the monthly cap left, but never more than the money actually on the accounts
    const capLeft0 = j.cap > 0 ? Math.max(0, j.cap - total) : Infinity;
    const accounts = (or && or.balance != null ? or.balance : 0) + (j.fal && j.fal.balance != null ? j.fal.balance : 0);
    const haveAcc = (or && or.balance != null) || (j.fal && j.fal.balance != null);
    const avail = Math.min(capLeft0, haveAcc ? accounts : Infinity);
    const known = isFinite(avail), shown = known ? avail : total;
    const level = !known ? '' : avail <= 0.05 ? 'empty' : avail < 1 ? 'low' : '';
    const numTxt = asCredits() ? creditNum(shown) : money(shown, 2);
    sbSpend.querySelector('.spend-k').textContent = known ? (asCredits() ? 'Credits left' : 'Money left') : 'This month';
    sbSpend.querySelector('.spend-v').textContent = numTxt;
    chip.querySelector('b').textContent = numTxt;
    chip.querySelector('.cr-u').textContent = asCredits() ? (known ? 'credits' : 'used') : (known ? 'left' : 'used');
    chip.classList.toggle('low', level === 'low'); chip.classList.toggle('empty', level === 'empty');
    chip.dataset.state = level === 'empty' ? 'Empty' : level === 'low' ? 'Low' : '';
    chip.setAttribute('aria-label', (known ? numTxt + (asCredits() ? ' credits left' : ' left') : 'Spent this month ' + numTxt) + (level === 'empty' ? ', none left' : level === 'low' ? ', running low' : '') + '. Tap for details');
    // the bar shows the monthly cap from Settings when there is one, else the API key's own limit
    const cap = j.cap > 0 ? j.cap : 0;
    const lim = cap || (or && or.keyLimit), used = cap ? total : lim ? lim - (or.keyRemaining ?? lim) : 0;
    const falBal = j.fal && j.fal.balance != null ? ' · fal ' + money(j.fal.balance, 2) : '';
    const bar = sbSpend.querySelector('.spend-bar');
    bar.hidden = !lim;
    if (lim) { const p = Math.min(100, (used / lim) * 100); bar.firstChild.style.width = p + '%'; bar.classList.toggle('hot', p > 85); }
    // one meaning per number, same labels as the dialog: cap left (the app's own monthly cap), else OpenRouter credit left
    sbSpend.querySelector('.spend-s').textContent = money(total, 2) + ' used this month' + (cap ? ' · cap ' + money(cap, 0) : '') + (level ? ' · ' + (level === 'empty' ? 'none left' : 'low') : '');
    sbSpend.title = 'This month, everything ' + money(total, 2) + (or && or.month != null ? ' · AI credits ' + money(or.month, 2) : '') + (or && or.balance != null ? ' · AI credits left ' + money(or.balance, 2) : '') +
      (j.fal && j.fal.balance != null ? ' · Persona credits left ' + money(j.fal.balance, 2) : '') + (cap ? ' · app cap ' + money(cap, 0) : '');
  };
  const loadSpend = (month) => fetch('/api/spend' + (month ? '?month=' + month : ''))
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((j) => { if (!month || j.current) paintSpend(j); return j; })
    .catch(() => null);
  const openSpend = async (month) => {
    if (!dlg.open) dlg.showModal();
    const j = month || !spend ? await loadSpend(month) : spend;
    if (!j) { dlg.innerHTML = '<p>Couldn\'t load spending. Is the server running?</p><button class="btn" data-x>Close</button>'; return; }
    const or = j.openrouter || {}, L = j.local;
    const monthName = new Date(j.month + '-15').toLocaleString([], { month: 'long', year: 'numeric' });
    const maxF = Math.max(...L.byFeature.map((f) => f.cost), 0.0001), maxD = Math.max(...L.byDay.map((d) => d.cost), 0.0001);
    const lim = or.keyLimit, used = lim ? lim - (or.keyRemaining ?? lim) : 0;
    dlg.innerHTML =
      `<div class="sd-unit"><span data-keep>${asCredits() ? 'A$1 = 100 credits (A$10 = 1,000 credits). A short clip is about 50 to 80 credits.' : 'Showing Australian dollars.'}</span><button class="btn" type="button" data-unit>${asCredits() ? 'Show A$' : 'Show credits'}</button></div>` +
      `<div class="sd-head"><h2>AI spend · ${esc(monthName)}</h2><button class="btn sd-x" data-x aria-label="Close"><svg class=ic aria-hidden=true><use href=#i-x></use></svg></button></div>` +
      (j.months.length > 1 ? `<label class="sd-month">Month<select>${j.months.map((m) => `<option ${m === j.month ? 'selected' : ''}>${m}</option>`).join('')}</select></label>` : '') +
      (j.current && j.openrouter ? `<div class="sd-tiles">
        <div><span>AI credits this month</span><b>${money(or.month, 2)}</b></div>
        <div><span>This week</span><b>${money(or.week, 2)}</b></div>
        <div><span>Today</span><b>${money(or.day, 2)}</b></div>
        <div><span>AI credits left</span><b>${money(or.balance, 2)}</b></div></div>` +
        (j.fal ? `<div class="sd-tiles sd-fal">
        <div><span>Persona credits this month</span><b>${money(j.fal.month != null ? j.fal.month : (L.byProvider || {}).fal || 0, 2)}</b></div>
        <div><span>Persona credits left</span><b>${money(j.fal.balance, 2)}</b></div>
        <div><span>Everything since the 9th</span><b>${money(j.capUsed, 2)}</b></div></div>
        <p class="sd-note">Persona credits are read live from the bank. ${j.fal.month != null ? 'Its month total is the bank\'s own figure.' : 'Its month total is this app\'s log.'}</p>` : '') +
        (j.cap > 0 ? `<div class="sd-lim"><div class="sd-lim-t"><span>App monthly cap (everything)</span><span>${money(j.capUsed, 2)} of ${money(j.cap, 2)} used · ${money(Math.max(0, j.cap - (j.capUsed || 0)), 2)} cap left · <a href="/settings">change</a></span></div><div class="spend-bar${(j.capUsed || 0) / j.cap > .85 ? ' hot' : ''}"><i style="width:${Math.min(100, ((j.capUsed || 0) / j.cap) * 100)}%"></i></div></div>`
          : '<p class="sd-note">No monthly cap set. <a href="/settings">Set one in Settings</a> so paid calls stop at a limit you choose.</p>') +
        (lim ? `<div class="sd-lim"><div class="sd-lim-t"><span>AI credits key limit</span><span>${money(used, 2)} of ${money(lim, 2)} used · ${money(or.keyRemaining, 2)} left on key</span></div><div class="spend-bar${used / lim > .85 ? ' hot' : ''}"><i style="width:${Math.min(100, (used / lim) * 100)}%"></i></div></div>` : '') +
        `<p class="sd-note">The month total and credits left are read live from the bank (calendar month, UTC) and include everything spent, also outside this app. They are the numbers that count.</p>` : '') +
      (j.current && j.limits && (j.limits.dailyCap > 0 || j.limits.weeklyCap > 0) ? (() => { const Lm = j.limits, row = (label, used, cap, tail) => cap > 0 ? `<div class="sd-lim"><div class="sd-lim-t"><span>${label}</span><span>${money(used, 2)} of ${money(cap, 2)} · ${money(Math.max(0, cap - used), 2)} left${tail}</span></div><div class="spend-bar${used / cap > .85 ? ' hot' : ''}"><i style="width:${Math.min(100, (used / cap) * 100)}%"></i></div></div>` : ''; return row('Video limit today', Lm.today + Lm.pending, Lm.dailyCap, ' · <a href="/settings">change</a>') + row('Video limit this week', Lm.week + Lm.pending, Lm.weeklyCap, ''); })() : '') +
      `<h3>App log (estimate) <small>${money(L.total)} recorded by this app</small></h3>` +
      (L.byProvider && Object.keys(L.byProvider).length > 1 ? `<p class="sd-note">By kind: ${Object.entries(L.byProvider).map(([k, v]) => `${k === 'fal' ? 'Persona credits' : k === 'byteplus' ? 'Persona credits (extra video)' : 'AI credits'} ${money(v)}`).join(' · ')}</p>` : '') +
      (j.current && or.month != null && Math.abs(or.month - ((L.byProvider || {}).openrouter ?? L.total)) >= 0.01 ? `<p class="sd-note">${money(Math.abs(or.month - L.total), 2)} ${or.month > L.total ? 'not in the app log: spent elsewhere, or before the log started' : 'more in the app log than the bank reports: voice costs are estimates and the bank can lag a few minutes'}.</p>` : '') +
      (L.byFeature.length ? `<div class="sd-rows">${L.byFeature.map((f) => `<div class="sd-row"><span>${esc(f.feature)} <small>${f.count}×</small></span><span class="sd-track"><i style="width:${(f.cost / maxF) * 100}%"></i></span><b>${money(f.cost)}</b></div>`).join('')}</div>`
        : '<p class="sd-note">Nothing logged yet this month. Costs are recorded from now on as you make videos.</p>') +
      (L.byDay.length ? `<h3>By day</h3><div class="sd-days">${L.byDay.map((d) => `<i title="${d.day}: ${money(d.cost)}" style="height:${Math.max(4, (d.cost / maxD) * 100)}%"></i>`).join('')}</div>
        <div class="sd-days-l"><span>${L.byDay[0].day.slice(5)}</span><span>${L.byDay[L.byDay.length - 1].day.slice(5)}</span></div>` : '') +
      `<p class="sd-note">The app's log covers only what this app spent since the tracker was added; the voice cost is an estimate (the voice service doesn't report it).</p>`;
    dlg.querySelector('select')?.addEventListener('change', (e) => openSpend(e.target.value));
  };
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-x]')) dlg.close();
    if (e.target.closest('[data-unit]')) { try { localStorage.setItem('units', asCredits() ? 'usd' : 'cr'); } catch {} location.reload(); }
  });
  sbSpend.onclick = chip.onclick = () => openSpend();
  loadSpend();
  setInterval(() => { if (!offScreen()) loadSpend(); }, 60000);
  addEventListener('spend-changed', () => setTimeout(loadSpend, 1500)); // pages can nudge it after a paid action

  // ---------- Easter eggs (Settings → "Little easter-egg glitches" switches them and the ambient glitch effects; off when the OS asks for reduced motion, except
  // netrunner mode itself and its screen break, which then plays a calm short version) ----------
  //  · every few minutes a page title or heading glitches for a split second (never buttons)
  //  · ↑ ↑ ↓ ↓ ← → ← → B A  → OVERDRIVE
  //  · click the logo (or, on a phone, tap the page title) 5 times fast → the nav gets hacked for a moment
  //  · type "glitch" anywhere outside a text box → the screen tears
  //  · phones: hold the centre orb 1.5 s without moving → OVERDRIVE; shake hard → tear (Android)
  //  · touch: 2-finger tap, 3-finger tap, hold the title, pull down 3 times, turn sideways and back (see below)
  //  · after midnight the server light says NETRUNNER ONLINE
  //  · netrunner mode, phones: the first tap on + breaks the screen (breach.js), once per app launch
  (() => {
    // The switch takes effect at once: html.fx-off stops the CSS effects and every JS egg checks eggsOn() as it fires.
    // The storage event reaches the other pages the app keeps alive.
    const root = document.documentElement;
    const eggsOn = () => !root.classList.contains('fx-off');
    // Off every time the app is opened: turning them on (a long press on the Nova orb, or the Settings box) lasts for this
    // app session only (sessionStorage, shared by every page the app keeps open), never saved for the next open or on the server
    try { localStorage.removeItem('eggsOn'); } catch {} // the old saved-forever choice
    const applyEggs = () => { let on = false; try { on = sessionStorage.getItem('eggsOn') === '1'; } catch {} root.classList.toggle('fx-off', !on); };
    applyEggs();
    window.applyEggs = applyEggs;
    window.setEggs = (on) => { try { sessionStorage.setItem('eggsOn', on ? '1' : '0'); } catch {} applyEggs(); try { for (const f of window.top.document.querySelectorAll('iframe')) f.contentWindow.applyEggs && f.contentWindow.applyEggs(); window.top.applyEggs && window.top.applyEggs(); } catch {} };
    addEventListener('storage', (e) => { if (e.key === 'eggsOn' || e.key === null) applyEggs(); });
    // night owls: after midnight the status light (desktop) says NETRUNNER ONLINE and the phone orb glows magenta
    const night = new Date().getHours() < 4;
    if (night) { window.__eggNight = true; document.body.classList.add('eg-night'); }
    // netrunner mode's screen break: the first tap on + plays it instead of opening the menu; every tap after that opens
    // the menu as usual. "Played" is kept for the session and forgotten when the app is closed.
    // (Called after the hold gesture is wired up, so a hold stays a hold.)
    const armBreach = () => {
      if (!night) return;
      const KEY = 'egBreach';
      const played = () => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return !!window.__egBreached; } };
      if (!played()) { const s = document.createElement('script'); s.src = '/breach.js'; document.head.appendChild(s); }
      moreBtn.addEventListener('click', (e) => {
        const show = window.studioBreach; // not loaded (yet, or offline): + simply works as always
        if (!eggsOn() || !show || isOpen() || played()) return;
        const orb = moreBtn.querySelector('.tb-orb').getBoundingClientRect();
        if (!orb.width) return;
        const started = show.play({ x: orb.left + orb.width / 2, y: orb.top + orb.height / 2 }, {
          focus: e.detail === 0 ? moreBtn : null,
          done: () => toast('SYSTEM RESTORED // nice try, netrunner', 'ok'),
        });
        if (!started) return;
        window.__egBreached = true; try { sessionStorage.setItem(KEY, '1'); } catch {}
        e.preventDefault(); e.stopImmediatePropagation();
      }, true);
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { armBreach(); return; }
    const glitch = (el) => { if (!el || !eggsOn()) return; el.classList.remove('eg-glitch'); void el.offsetWidth; el.classList.add('eg-glitch'); setTimeout(() => el.classList.remove('eg-glitch'), 420); };
    const tear = (n = 5) => {
      if (!eggsOn()) return;
      for (let i = 0; i < n; i++) setTimeout(() => {
        const t = document.createElement('div');
        t.className = 'eg-tear';
        t.style.cssText = `--y:${Math.random() * 92}vh;--h:${6 + Math.random() * 46}px;--x:${(Math.random() < .5 ? -1 : 1) * (20 + Math.random() * 60)}px`;
        document.body.append(t); setTimeout(() => t.remove(), 260);
      }, i * 70);
    };
    // while glitches are on, the Nova orb glitches too: one short glitch every 8 to 16 s (nothing when they are off)
    const orbTick = () => { setTimeout(() => { const o = document.querySelector('.nova-orb'); if (o && !document.hidden && !o.classList.contains('drag')) glitch(o); orbTick(); }, 8000 + Math.random() * 8000); };
    if (document.querySelector('script[src="/nova-voice.js"]')) orbTick();
    const tick = () => {
      if (!document.hidden) {
        // headings only: nothing you are about to tap ever jumps
        const pool = [...document.querySelectorAll('.pagehead h1, .sb-brand, .panel h2')].filter((e) => e.offsetParent);
        glitch(pool[Math.floor(Math.random() * pool.length)]);
      }
      setTimeout(tick, 120000 + Math.random() * 120000);
    };
    setTimeout(tick, 60000 + Math.random() * 60000);
    const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} }; // Android only; iPhones ignore it
    const overdrive = () => {
      if (!eggsOn()) return;
      document.body.classList.add('eg-overdrive'); tear(6); buzz([40, 30, 120]);
      toast('OVERDRIVE ENGAGED // all limiters off (not really)', 'ok');
      setTimeout(() => document.body.classList.remove('eg-overdrive'), 2500);
    };
    // nav labels (sidebar on desktop, tab bar on phones) scramble into hex/katakana for a moment
    const hack = () => {
      if (!eggsOn()) return;
      const nodes = [...side.querySelectorAll('.sb-nav .tx b')]
        .concat([...tabs.querySelectorAll('a, .tb-more small')].map((el) => [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()) || el.querySelector('small')).filter(Boolean));
      const orig = nodes.map((n) => n.textContent);
      const junk = (len) => Array.from({ length: len }, () => '0123456789ABCDEF#$%&ｱｲｳｴｵ'[Math.floor(Math.random() * 25)]).join('');
      let n = 0;
      const iv = setInterval(() => {
        nodes.forEach((x, i) => { x.textContent = junk(Math.max(4, orig[i].length)); x.parentElement?.classList.add('eg-scramble'); });
        if (++n > 12) { clearInterval(iv); nodes.forEach((x, i) => { x.textContent = orig[i]; x.parentElement?.classList.remove('eg-scramble'); }); }
      }, 70);
      tear(3); buzz([20, 40, 20]); toast('SIGNAL INTRUSION DETECTED // 0xDEADBEEF // just kidding', 'err');
    };

    // ---- keyboard: Konami code, typing "glitch" ----
    const KON = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
    let k = 0, typed = '';
    addEventListener('keydown', (e) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      k = key === KON[k] ? k + 1 : key === KON[0] ? 1 : 0;
      if (k === KON.length) { k = 0; overdrive(); }
      if (/^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable || key.length !== 1) return;
      typed = (typed + key).slice(-6);
      if (typed === 'glitch') { tear(9); glitch(document.querySelector('.pagehead h1')); typed = ''; }
    });

    // ---- mouse / touch: 5 fast taps on the logo (desktop) or the page title (phones) hacks the nav ----
    const fastTaps = (el, n, fn) => {
      let ts = [];
      el && el.addEventListener('click', (e) => {
        if (!eggsOn()) return;
        const now = Date.now(); ts = ts.filter((t) => now - t < 1600); ts.push(now);
        if (ts.length >= n) { ts = []; e.preventDefault(); fn(); }
      });
    };
    fastTaps(side.querySelector('.sb-logo'), 5, hack);
    fastTaps(document.querySelector('.pagehead h1'), 5, hack);

    // ---- touch: hold the centre "More" orb for 1.5 s → overdrive (the tap that follows doesn't open the menu) ----
    let holdT = null, held = false;
    const orb = tabs.querySelector('.tb-more');
    // a finger that moves (scrolling, sliding off) cancels the hold, so a scroll never fires it
    let hx = 0, hy = 0;
    orb.addEventListener('pointerdown', (e) => { held = false; hx = e.clientX; hy = e.clientY; clearTimeout(holdT); holdT = setTimeout(() => { if (!eggsOn()) return; held = true; overdrive(); }, 1500); });
    orb.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - hx, e.clientY - hy) > 10) clearTimeout(holdT); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => orb.addEventListener(ev, () => clearTimeout(holdT)));
    orb.addEventListener('click', (e) => { if (held) { held = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    orb.addEventListener('contextmenu', (e) => e.preventDefault()); // no long-press menu on Android
    armBreach();

    // ---- shake the phone → the screen tears (Android; iPhones only send motion after a permission prompt) ----
    if ('DeviceMotionEvent' in window && typeof DeviceMotionEvent.requestPermission !== 'function') {
      let last = 0, hits = [];
      addEventListener('devicemotion', (e) => {
        const a = e.accelerationIncludingGravity; if (!a) return;
        const f = Math.abs(a.x || 0) + Math.abs(a.y || 0) + Math.abs(a.z || 0), now = Date.now();
        if (f > 45) { hits = hits.filter((t) => now - t < 900); hits.push(now); }
        if (hits.length >= 4 && now - last > 8000) { last = now; hits = []; tear(4); buzz(60); glitch(document.querySelector('.pagehead h1')); }
      });
    }

    // ---- touch screens, extra for the iPhone home-screen app ----
    //  · two-finger tap → RGB split flash   · three-finger tap → the nav gets hacked
    //  · hold the page title 1 s → hologram title   · pull down hard at the top 3 times → SYSTEM REBOOT sweep
    //  · turn the phone sideways and back within 2 s → barrel roll
    if (matchMedia('(pointer: coarse)').matches) {
      const rgb = () => { if (!eggsOn()) return; document.body.classList.remove('eg-rgb'); void document.body.offsetWidth; document.body.classList.add('eg-rgb'); setTimeout(() => document.body.classList.remove('eg-rgb'), 650); };
      let multi = null;
      addEventListener('touchstart', (e) => { if (e.touches.length >= 2) multi = { n: e.touches.length, t: Date.now(), moved: false }; }, { passive: true });
      addEventListener('touchmove', () => { if (multi) multi.moved = true; }, { passive: true });
      addEventListener('touchend', (e) => {
        if (!multi || e.touches.length) return;
        const m = multi; multi = null;
        if (m.moved || Date.now() - m.t > 350) return;
        if (m.n === 2) rgb(); else if (m.n >= 3) hack();
      }, { passive: true });
      // hold the title
      const h1 = document.querySelector('.pagehead h1');
      if (h1) {
        let ht;
        h1.addEventListener('touchstart', () => { ht = setTimeout(() => { if (!eggsOn()) return; h1.classList.add('eg-holo'); buzz(30); setTimeout(() => h1.classList.remove('eg-holo'), 6000); }, 1000); }, { passive: true });
        ['touchend', 'touchmove', 'touchcancel'].forEach((ev) => h1.addEventListener(ev, () => clearTimeout(ht), { passive: true }));
      }
      // pull down hard at the very top (the iPhone bounce) three times
      let py = null, pulls = [];
      addEventListener('touchstart', (e) => { py = scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
      addEventListener('touchend', (e) => {
        if (py == null) return;
        const dy = (e.changedTouches[0]?.clientY || 0) - py; py = null;
        if (dy < 140) return;
        const now = Date.now(); pulls = pulls.filter((t) => now - t < 4000); pulls.push(now);
        if (pulls.length >= 3 && eggsOn()) { pulls = []; document.body.classList.add('eg-reboot'); tear(4); setTimeout(() => document.body.classList.remove('eg-reboot'), 1300); }
      }, { passive: true });
      // sideways and back
      let turned = 0;
      const so = screen.orientation;
      const onTurn = () => {
        const land = so ? /landscape/.test(so.type) : Math.abs(window.orientation || 0) === 90;
        if (land) turned = Date.now();
        else if (eggsOn() && turned && Date.now() - turned < 2000) { turned = 0; document.body.classList.add('eg-roll'); setTimeout(() => document.body.classList.remove('eg-roll'), 1100); }
      };
      so && so.addEventListener ? so.addEventListener('change', onTurn) : addEventListener('orientationchange', onTurn);
    }

  })();

  // ---------- Help (sidebar ? and footer), footer, render queue ----------
  const S = window.studio;
  // ---------- "tell me when my video is ready": on by default, no button. The first time a video is started, the browser's own
  // permission question appears; once allowed, the server sends a notification whenever a film, Short or clip is ready (even with the app in the background) ----------
  if (['/story', '/shorts', '/influencers', '/single', '/ugc', '/ugc-studio', '/motion'].includes(here) && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    let tried = false;
    const enable = async () => {
      if (tried || Notification.permission === 'denied') return; tried = true;
      try {
        const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
        if (ios && !standalone) return;
        const reg = await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready;
        if (Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') return;
        const have = await reg.pushManager.getSubscription();
        const k = await (await fetch('/api/push/key')).json(), pad = '='.repeat((4 - k.key.length % 4) % 4), raw = atob((k.key + pad).replace(/-/g, '+').replace(/_/g, '/'));
        const sub = have || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
        await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      } catch {}
    };
    // a permission question needs a tap: the first tap on a button that starts making something
    document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button.primary, #gen, #regen, [data-make]'); if (b) enable(); }, true);
    // already allowed earlier: make sure this device is still subscribed
    if (Notification.permission === 'granted') enable();
  }
  if (S) {
    document.getElementById('sbHelp').onclick = () => S.openInfo('help');
    // theme bar under the title on the pages that make videos
    // the Look picker only where it shapes the video: inside the form on Single clip and Story
    if (S.mountThemeBar && ['/single', '/story'].includes(here)) {
      const host = document.getElementById('lookHost');
      host ? S.mountThemeBar(host, { inline: true }) : S.mountThemeBar(wrap && wrap.querySelector('.pagehead'));
      S.loadThemes();
    }
    if (wrap && here === '/settings') { // the links, note and version live at the bottom of Settings only
      const ft = document.createElement('footer');
      ft.className = 'site-foot';
      ft.innerHTML = '<a href="/guide">How it works</a><span aria-hidden="true">·</span>' + ['help', 'about', 'privacy', 'refunds'].map((k) => `<button type="button" data-k="${k}">${S.INFO[k][0]}</button>`).join('<span aria-hidden="true">·</span>') +
        '<span class="sf-note">Single-user studio · paid from the VD0 credit bank</span>' +
        `<span class="sf-ver">VD0 v${VERSION}</span>`;
      ft.addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b) S.openInfo(b.dataset.k); });
      wrap.append(ft);
    }
  }
  const qa = document.getElementById('sbQueue'), qt = document.getElementById('sbQueueTxt');
  const loadQueue = () => fetch('/api/queue').then((r) => r.json()).then((q) => {
    const run = (q.items || []).length, wait = q.waiting || 0;
    qa.hidden = !run && !wait && !q.active;
    qt.textContent = `${run || q.active} running · ${wait} waiting`;
    qa.title = (q.items || []).map((i) => `${i.kind}: ${i.title || i.id}`).join('\n') || 'Render queue';
  }).catch(() => {});
  loadQueue();
  setInterval(() => { if (!offScreen()) loadQueue(); }, 10000);
  addEventListener('spend-changed', loadQueue);

  const dot = document.getElementById('sbDot'), txt = document.getElementById('sbTxt');
  const ping = () =>
    fetch('/api/influencers')
      .then((r) => { if (!r.ok) throw 0; dot.className = 'dot ok'; txt.textContent = window.__eggNight && !document.documentElement.classList.contains('fx-off') ? 'NETRUNNER ONLINE' : 'SERVER ONLINE'; })
      .catch(() => { dot.className = 'dot bad'; txt.textContent = 'SERVER OFFLINE'; });
  ping();
  setInterval(() => { if (!offScreen()) ping(); }, 15000);
  // back on screen after another tab: bring the status up to date at once
  addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.shell === 'shown') { loadQueue(); loadSpend(); ping(); } });

  // Messages go to one quiet line under the page title (no pop-up notifications at the bottom of the screen)
  // A message (an error above all) floats at the top of the screen, just under the notch, over the page and clear of the
  // tab bar, the chat box and the camera's shutter row: it used to sit at the end of the page, at the bottom of the screen
  // or out of sight below it. Over an open window (the camera, a sheet) it goes into that window, so it is never hidden
  // behind it. Tap it to close it; it goes by itself after a while.
  const status = document.createElement('p');
  status.className = 'page-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.addEventListener('click', () => { status.textContent = ''; });
  document.body.append(status);
  let statusT = null;
  window.toast = (msg, type) => {
    const over = [...document.querySelectorAll('dialog[open]')].pop();
    const home = over || document.body;
    if (status.parentNode !== home) home.append(status);
    status.textContent = msg;
    status.className = 'page-status' + (type === 'err' ? ' bad' : ''); // not .err: the page's own .err box style would take it over
    clearTimeout(statusT);
    statusT = setTimeout(() => { status.textContent = ''; }, type === 'err' ? 12000 : 6000);
  };

  // ---------- Share: the video file itself (posts straight into TikTok / Instagram / WhatsApp / YouTube on a
  // phone) plus the caption; falls back to sharing a link, then to copying caption + link on desktops. ----------
  // The file is fetched ahead of time: iPhone Safari only opens the share sheet if share() runs right after the
  // tap, so there is no time to download the video once the button is pressed.
  const files = new Map(); // url -> Promise (while downloading) | File | null
  const canShareFiles = () => !!(navigator.share && navigator.canShare);
  const prep = (url, name, type = "video/mp4", max = 300 * 1048576) => {
    if (!canShareFiles() || !url || files.has(url)) return;
    const p = fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => (b && b.size && b.size < max ? new File([b], name, { type }) : null))
      .catch(() => null)
      .then((f) => { files.set(url, f); return f; });
    files.set(url, p);
  };
  const copy = (t) => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).catch(() => {});

  async function shareVideo({ url, name, title, text, thumb }) {
    const link = new URL(url, location.href).href;
    text = (text || "").trim();
    const f = files.get(url), t = thumb && files.get(thumb);
    if (f instanceof File && navigator.canShare({ files: [f] })) {
      if (text) copy(text); // some apps (Instagram, TikTok) drop shared text, so it's also on the clipboard to paste
      // the thumbnail rides along as a second file when the phone allows mixed files; apps that take only one
      // file (TikTok, Reels) still get the video
      const both = t instanceof File && navigator.canShare({ files: [f, t] }) ? [f, t] : [f];
      try {
        await navigator.share({ files: both, title: title || undefined, text: text || undefined });
        if (text) toast("Caption is copied too: paste it if the app didn't add it", "ok");
        return;
      } catch (e) { if (e.name === "AbortError") return; }
    } else if (f && typeof f.then === "function") {
      toast("Getting the video ready to share, tap Share again in a moment");
      return;
    }
    if (navigator.share) {
      try { await navigator.share({ title: title || undefined, text: text || undefined, url: link }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    await copy((text ? text + "\n\n" : "") + link);
    toast(text ? "Caption and video link copied" : "Video link copied", "ok");
  }

  // Adds a caption box (written by AI from the prompt unless `text` is given) and a Share button to `el`.
  // getText: read the caption from somewhere else instead (Shorts has its own title/description fields).
  // the server makes a thumbnail for any finished video: /api/video/<id>/thumb.jpg, /api/final/<id>/thumb.jpg
  const thumbFor = (url) => (/^\/api\/(video|final)\/[\w-]+$/.test(url.split("?")[0]) ? url.split("?")[0] + "/thumb.jpg" : null);
  window.mountShare = (el, { url, name = "video.mp4", title = "", prompt = "", text = "", getText, thumb } = {}) => {
    if (!el || !url) return;
    thumb = thumb || thumbFor(url);
    prep(url, name);
    prep(thumb, name.replace(/\.mp4$/i, "") + "-thumbnail.jpg", "image/jpeg", 20 * 1048576);
    const box = document.createElement("div");
    box.className = "sharebox";
    box.innerHTML = (getText ? "" : '<label>Caption<textarea class="share-cap" rows="3" placeholder="Caption for your post"></textarea></label>') +
      '<button class="btn primary share-go" type="button"><svg class=ic aria-hidden=true><use href=#i-share></use></svg> Share video</button>';
    el.append(box);
    const cap = box.querySelector(".share-cap");
    if (cap) {
      const key = "cap:" + url;
      let saved = null;
      try { saved = localStorage.getItem(key); } catch {}
      cap.value = text || saved || "";
      cap.oninput = () => { try { localStorage.setItem(key, cap.value); } catch {} };
      if (!cap.value && prompt) {
        cap.placeholder = "Writing a caption…";
        fetch("/api/caption", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt }) })
          .then((r) => r.json())
          .then((j) => { if (j.caption && !cap.value) { cap.value = j.caption; cap.oninput(); } })
          .catch(() => {})
          .finally(() => (cap.placeholder = "Caption for your post"));
      }
    }
    box.querySelector(".share-go").onclick = () => shareVideo({ url, name, title, thumb, text: getText ? getText() : cap.value });
  };
})();

// Hinglish mode: a hidden gesture. Tap More (the circle opens), then touch and hold the More button, which shows an X while the
// circle is open, for 2 seconds (the same on iPhone and Android). The same gesture turns the mode off again. There is no button for
// it anywhere. The screen says "Diving in. Location: South Asia" when it switches on and "Public server reinstated" when it
// switches off. See studio.js for what the mode does.
// While the button is held, nothing on the page can be selected (a phone starts a text selection on a long press and picks up
// the text near the finger): the lock goes on the moment the finger lands and comes off a moment after it lifts.
(function () {
  let timer = 0, sx = 0, sy = 0, holding = false, releaseT = 0, fired = false;
  const root = document.documentElement;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  const release = () => { clearTimeout(releaseT); releaseT = setTimeout(() => { holding = false; root.classList.remove('hold-gesture'); }, 500); };
  function toggle(btn) {
    let on = false;
    try { on = localStorage.getItem('hinglish') !== '1'; localStorage.setItem('hinglish', on ? '1' : '0'); } catch { return; }
    fired = true;
    try { navigator.vibrate && navigator.vibrate(40); } catch {}
    // a short neon flash in the middle of the screen, then the page reloads in the new mode
    const orb = btn.querySelector('.tb-orb') || btn;
    orb.classList.add('eg-glitch'); setTimeout(() => orb.classList.remove('eg-glitch'), 500);
    const d = document.createElement('div');
    d.textContent = on ? 'DIVING IN. LOCATION: SOUTH ASIA' : 'PUBLIC SERVER REINSTATED';
    d.style.cssText = 'position:fixed;left:0;right:0;top:0;bottom:0;display:flex;align-items:center;justify-content:center;z-index:2147483000;text-align:center;font:700 17px/1.5 var(--font-hud,Orbitron,sans-serif);letter-spacing:.14em;padding:0 22px;box-sizing:border-box;color:#42D6D0;background:rgba(22,28,42,.82);text-shadow:0 0 12px #42D6D0,0 0 28px #9275FF;pointer-events:none;animation:eg-flash .3s steps(2) 3';
    if (!document.getElementById('eg-flash-kf')) { const k = document.createElement('style'); k.id = 'eg-flash-kf'; k.textContent = '@keyframes eg-flash{0%{opacity:.35;transform:translateX(-4px)}50%{opacity:1;transform:translateX(3px)}100%{opacity:1;transform:none}}'; document.head.appendChild(k); }
    document.documentElement.appendChild(d);
    setTimeout(() => location.reload(), 1700);
  }
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest && e.target.closest('.tb-more');
    // only the More button while the circle is open (it shows an X then)
    if (!btn || e.button || !document.body.classList.contains('radial-open')) return;
    holding = true; clearTimeout(releaseT); root.classList.add('hold-gesture');
    try { getSelection().removeAllRanges(); } catch {}
    sx = e.clientX; sy = e.clientY; cancel();
    timer = setTimeout(() => { timer = 0; toggle(btn); }, 2000);
  }, true);
  // letting go or sliding the finger away cancels the hold (a finger that starts scrolling is cancelled by the browser itself)
  document.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 12) cancel(); }, true);
  ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => { cancel(); if (holding) release(); }, true));
  // after a completed hold, the tap that follows the release must not also close the circle
  document.addEventListener('click', (e) => { if (fired && e.target.closest && e.target.closest('.tb-more')) { e.stopImmediatePropagation(); e.preventDefault(); fired = false; } }, true);
  // if a selection still starts while the button is held, it is cleared at once
  document.addEventListener('selectionchange', () => { if (holding) { try { getSelection().removeAllRanges(); } catch {} } });
})();

// "1 · Script": the step number gets its own small colour (.step-no, theme-normal.css); the words are left as they are
(() => {
  const paint = () => document.querySelectorAll('h2').forEach((h) => {
    const t = h.firstChild, m = t && t.nodeType === 3 && /^\s*\d+(?=\s*·)/.exec(t.data); if (!m) return;
    const w = document.createElement('span'), s = document.createElement('span'); s.className = 'step-no'; s.textContent = m[0].trim(); t.replaceWith(w); w.append(s, t.data.slice(m[0].length)); // one piece, so a heading laid out in a row keeps its spacing
  });
  let due = 0; const soon = () => { if (!due) due = setTimeout(() => { due = 0; paint(); }, 80); };
  const start = () => { paint(); new MutationObserver(soon).observe(document.body, { childList: true, subtree: true }); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();
})();
