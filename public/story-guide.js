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
  body.guide-mode .wrap>*:not(#lookBar):not(#g3Panel){display:none !important}
  #g3Panel h2{margin:0 0 4px} #g3Panel h3{margin:18px 0 6px;font-size:15px}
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
  #g3Panel textarea{width:100%;min-height:74px;box-sizing:border-box}
  .g3-out video{width:100%;border-radius:12px;margin-top:10px;background:#000}
  .g3-note{margin:8px 0 0}
  @media (max-width:600px){.g3-grid,.g3-models{grid-template-columns:1fr}}`;
  document.head.appendChild(css);

  const panel = document.createElement('section');
  panel.id = 'g3Panel'; panel.className = 'panel'; panel.hidden = true;
  wrap.prepend(panel);

  let cfg = null, scene3d = null, loading = null;
  const guide = {}, stills = {}, busy = {}; // guide[id] = data URL of the 3D frame; stills[id] = { image, approved }
  let model = 'wan', seconds = 5, film = null, playing = false, t0 = 0, curFrame = 0, raf = 0;

  const api = async (path, body) => {
    const r = await fetch('/api/guide3d' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ')');
    return j;
  };

  // the "3D guide" card sits in the mode row (Story mode / 2.5D clips / ...), right after AI film; the row is rebuilt on redraws, so it is put back when missing
  const ART = '<defs><linearGradient id="g-g3d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c38b"/><stop offset=".6" stop-color="#c9855a"/><stop offset="1" stop-color="#5a3a2c"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-g3d)"/><circle cx="120" cy="24" r="10" fill="#fff1c9" opacity=".95"/><path d="M0 62C30 40 60 56 92 44S140 52 160 58V90H0Z" fill="#a8643f"/><path d="M0 76C40 60 80 78 124 64S150 70 160 70V90H0Z" fill="#6b3f2b"/><g transform="translate(58 50)" fill="#1a0f0b"><path d="M0 12 8 4 24 4 30 0 34 6 30 8 28 14 26 22 24 14 14 14 12 22 10 14 4 22Z"/><circle cx="16" cy="-3" r="3"/></g><path d="M14 20h18M14 27h26" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round"/><path d="M120 56l4-4 4 4-4 4z" fill="#00e5ff" opacity=".9"/>';
  const onGuide = () => document.body.classList.contains('guide-mode');
  function ensureTile() {
    const strip = document.querySelector('#lookBar .xp-looks'); if (!strip) return;
    let tile = strip.querySelector('[data-look="guide3d"]');
    if (!tile) {
      tile = document.createElement('button'); tile.type = 'button'; tile.setAttribute('role', 'radio'); tile.dataset.look = 'guide3d';
      tile.innerHTML = '<svg class="xp-thumb" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + ART + '</svg><i class="xp-tick"><svg class="ic" aria-hidden="true"><use href="#i-circle-check"></use></svg></i><b>3D guide</b><small>3D animation first</small>';
      const film = strip.querySelector('[data-look="film"]');
      if (film) film.after(tile); else strip.append(tile);
    }
    tile.setAttribute('aria-checked', String(onGuide()));
    const film = strip.querySelector('[data-look="film"]'); if (film) film.setAttribute('aria-checked', String(!onGuide()));
    const bar = document.getElementById('lookBar'); if (bar && panel.previousElementSibling !== bar) bar.after(panel);
  }
  function setMode(guideOn) {
    document.body.classList.toggle('guide-mode', guideOn);
    panel.hidden = !guideOn;
    ensureTile();
    if (guideOn) start(); else stop();
    try { sessionStorage.setItem('storyMode', guideOn ? 'guide' : 'story'); } catch (e) {}
  }
  // clicks on the row: the guide card opens the guide; any other card leaves it (AI film = back to the Story form, the rest go to their own page as before)
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('#lookBar [data-look]'); if (!b) return;
    if (b.dataset.look === 'guide3d') { e.preventDefault(); e.stopPropagation(); if (!onGuide()) setMode(true); return; }
    if (onGuide()) { setMode(false); if (b.dataset.look === 'film') { e.stopPropagation(); } }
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
      seconds = cfg.defaultSeconds;
      draw();
    }
    await loadScene();
  }

  function draw() {
    const sc = cfg.scenes[0];
    panel.innerHTML = `
      <h2>3D guide</h2>
      <p class="meta">A 3D animation sets the camera moves and the gallop. Pictures are made from four of its frames, you approve them, then the film is made from the pictures.</p>
      <h3>1 · The 3D guide <span class="meta">free, drawn in this page</span></h3>
      <div class="g3-stage"><canvas id="g3Canvas" width="1280" height="720" aria-label="3D guide animation: ${esc(sc.name)}"></canvas></div>
      <div class="g3-bar"><button class="btn" type="button" id="g3Play">Play</button><input type="range" id="g3Seek" min="0" max="239" value="10" aria-label="Frame"><span class="meta" id="g3Time">0.4 s</span></div>
      <p class="meta g3-note" id="g3Fail" hidden></p>
      <h3>2 · Pictures <span class="meta">about ${money(cfg.stillCost)} each</span></h3>
      <label>Who is in it <span class="meta">the same words are used for every picture, so the horse and rider stay the same</span>
        <textarea id="g3Subject" maxlength="500">${esc(sc.subject)}</textarea></label>
      <div class="actions" style="margin-top:8px"><button class="btn primary" type="button" id="g3All">Make all pictures</button><span class="meta" id="g3AllNote"></span></div>
      <div class="g3-grid" id="g3Grid"></div>
      <div class="err" id="g3Err" style="display:none"></div>
      <h3>3 · The film</h3>
      <div class="g3-models" id="g3Models" role="radiogroup" aria-label="Video model">${cfg.models.map((m) => `<label><input type="radio" name="g3m" value="${m.id}" ${m.id === model ? 'checked' : ''}> <b>${esc(m.name)} · ${esc(m.resolution)}${m.cheapest ? ' · cheapest' : ''}</b><span class="meta">${esc(m.note)}</span><span class="meta">about ${money(m.perSecond)} a second · needs ${m.needs.length} approved picture${m.needs.length > 1 ? 's' : ''}</span></label>`).join('')}</div>
      <div class="actions" style="margin-top:10px"><label style="display:flex;gap:8px;align-items:center">Length <select id="g3Secs">${cfg.seconds.map((s) => `<option value="${s}" ${s === seconds ? 'selected' : ''}>${s} s</option>`).join('')}</select></label>
        <button class="btn primary" type="button" id="g3Film">Make the film</button><span class="meta" id="g3FilmNote"></span></div>
      <div class="g3-out" id="g3Out" aria-live="polite"></div>`;
    $('#g3Play').onclick = () => (playing ? pause() : play());
    $('#g3Seek').oninput = (e) => { pause(); show(+e.target.value); };
    $('#g3All').onclick = makeAll;
    $('#g3Film').onclick = makeFilm;
    $('#g3Secs').onchange = (e) => { seconds = +e.target.value; refresh(); };
    $('#g3Models').onchange = (e) => { if (e.target.name === 'g3m') { model = e.target.value; refresh(); } };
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
        for (const sh of mod.SHOTS) { scene3d.renderFrame(sh.frame); guide[sh.id] = canvas.toDataURL('image/jpeg', 0.9); sh.url = guide[sh.id]; }
        window.__g3Shots = mod.SHOTS;
        grid(); show(10); refresh();
      } catch (e) { fail('The 3D guide needs WebGL, and this browser could not start it (' + e.message + ').'); }
      loading = null;
    })();
    return loading;
  }

  const shots = () => (window.__g3Shots || []).map((s) => ({ ...s, label: (cfg.scenes[0].shots.find((x) => x.id === s.id) || {}).label || s.label }));
  function show(i) { if (!scene3d) return; curFrame = Math.max(0, Math.min(scene3d.FRAMES - 1, i)); scene3d.renderFrame(curFrame); const s = $('#g3Seek'); if (s) s.value = curFrame; const t = $('#g3Time'); if (t) t.textContent = (curFrame / scene3d.FPS).toFixed(1) + ' s'; }
  function play() { if (!scene3d) return; playing = true; $('#g3Play').textContent = 'Pause'; const from = curFrame >= scene3d.FRAMES - 1 ? 0 : curFrame; t0 = performance.now() - (from / scene3d.FPS) * 1000; const tick = () => { if (!playing) return; const f = Math.floor(((performance.now() - t0) / 1000) * scene3d.FPS); if (f >= scene3d.FRAMES) { show(scene3d.FRAMES - 1); pause(); return; } show(f); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }
  function pause() { playing = false; cancelAnimationFrame(raf); const b = $('#g3Play'); if (b) b.textContent = 'Play'; }
  function stop() { pause(); }

  function grid() {
    const g = $('#g3Grid'); if (!g) return;
    g.innerHTML = shots().map((s) => {
      const st = stills[s.id];
      return `<div class="g3-card" data-id="${s.id}"><b>${esc(s.label)}</b>
        <div class="pics"><figure>${guide[s.id] ? `<img src="${guide[s.id]}" alt="3D guide frame">` : '<div class="empty">Loading…</div>'}<figcaption>3D guide frame</figcaption></figure>
        <figure>${st ? `<img src="${st.image}" alt="Cinematic picture">` : '<div class="empty">Not made yet</div>'}<figcaption>Cinematic picture</figcaption></figure></div>
        <div class="row">${st ? `<label class="ok"><input type="checkbox" data-ok ${st.approved ? 'checked' : ''}> Looks right: use it</label>` : '<span class="meta">One horse, one rider</span>'}
        <button class="btn" type="button" data-make ${busy[s.id] || !guide[s.id] ? 'disabled' : ''}>${busy[s.id] ? 'Making…' : st ? 'Redo · ' + money(cfg.stillCost) : 'Make · ' + money(cfg.stillCost)}</button></div></div>`;
    }).join('');
    g.querySelectorAll('.g3-card').forEach((c) => {
      const id = c.dataset.id;
      c.querySelector('[data-make]').onclick = () => makeStills([id]);
      const ok = c.querySelector('[data-ok]'); if (ok) ok.onchange = () => { stills[id].approved = ok.checked; refresh(); };
    });
  }

  const subject = () => ($('#g3Subject') || {}).value || '';
  const err = (m) => { const e = $('#g3Err'); if (!e) return; e.style.display = m ? 'block' : 'none'; e.textContent = m || ''; };

  async function makeStills(ids) {
    err('');
    const todo = ids.filter((id) => guide[id] && !busy[id]);
    if (!todo.length) return;
    const ok = await S.confirmSpend({ title: `Make ${todo.length} cinematic picture${todo.length > 1 ? 's' : ''}?`, total: todo.length * cfg.stillCost, rows: [['Pictures', `${todo.length} × about ${money(cfg.stillCost)}`]], note: 'Each picture is made from its own 3D frame. You look at it and approve it before any video is made.' });
    if (!ok) return;
    todo.forEach((id) => { busy[id] = true; }); grid(); refresh();
    for (const id of todo) {
      try {
        const r = await api('/still', { scene: cfg.scenes[0].id, shot: id, frame: guide[id], subject: subject() });
        stills[id] = { image: r.image, approved: false };
      } catch (e) { err(e.message); }
      busy[id] = false; grid(); refresh();
    }
  }
  const makeAll = () => makeStills(shots().map((s) => s.id));

  const need = () => (cfg.models.find((m) => m.id === model) || { needs: [] }).needs;
  function refresh() {
    if (!cfg || !$('#g3Film')) return;
    const m = cfg.models.find((x) => x.id === model), missing = need().filter((id) => !(stills[id] && stills[id].approved));
    const total = m.perSecond * seconds;
    $('#g3FilmNote').textContent = missing.length ? `Approve the pictures for: ${missing.map((id) => (shots().find((s) => s.id === id) || {}).label || id).join(', ')}` : `about ${money(total)} for ${seconds} s`;
    $('#g3Film').disabled = !!missing.length || !!busy.film;
    const todo = shots().filter((s) => !stills[s.id]).length;
    $('#g3AllNote').textContent = todo ? `${todo} left · about ${money(todo * cfg.stillCost)}` : 'All made';
    $('#g3All').disabled = !todo;
  }

  async function makeFilm() {
    err('');
    const m = cfg.models.find((x) => x.id === model), total = m.perSecond * seconds;
    const ok = await S.confirmSpend({ title: `Make the ${seconds} s film with ${m.name}?`, total, rows: [['Film', `${seconds} s at ${m.resolution}, about ${money(m.perSecond)} a second`]], note: 'Made only from the pictures you approved. The price is an estimate; a failed film is not charged.' });
    if (!ok) return;
    busy.film = true; refresh();
    const out = $('#g3Out'); out.innerHTML = '<p class="meta">Starting…</p>';
    try {
      const sel = {}; need().forEach((id) => { sel[id] = stills[id].image; });
      const r = await api('/video', { model, scene: cfg.scenes[0].id, seconds, subject: subject(), stills: sel });
      film = r.id;
      for (;;) {
        await new Promise((s) => setTimeout(s, 4000));
        const j = await api('/' + film);
        if (j.status === 'failed') throw new Error(j.error || 'The film failed.');
        if (j.status === 'done') { out.innerHTML = `<video controls playsinline src="/api/guide3d/${film}/final.mp4"></video><p class="meta g3-note"><a href="/api/guide3d/${film}/final.mp4?download" download>Download</a>${j.cost ? ' · cost ' + money(j.cost) : ''} · it is also in your Videos list</p>`; break; }
        out.innerHTML = `<p class="meta">${esc(j.step || 'Working')}…</p>`;
      }
    } catch (e) { out.innerHTML = ''; err(e.message); }
    busy.film = false; refresh();
  }

  try { if (sessionStorage.getItem('storyMode') === 'guide') { const t = setInterval(() => { if (document.querySelector('#lookBar .xp-looks') || ++n > 40) { clearInterval(t); setMode(true); } }, 150); let n = 0; } } catch (e) {}
})();
