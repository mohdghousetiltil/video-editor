// The 2.5D Story Explainer, its own page under the Story tab: the script with its sources, the production plan with
// its reference pictures, and the report under the finished film. Generating, remaking and stitching are the page's own;
// this file only adds what this format sends with them. Every paid step is a button of its own.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const S = window.studio;
  const FRAME_COST = 0.02, REF_COST = 0.01;
  const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"></use></svg>`;
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  // the draft is also kept in this browser, so a reload before any scene exists loses nothing paid for
  const keep = () => { store.set('storyExplainer', JSON.stringify(state())); page.save(); };
  const blank = () => ({ opts: { seconds: 65, shotsPerClip: 2, captions: 'phrase', height: 1920, fps: 30, research: false, sound: 'quiet', direction: 'balanced' }, idea: '', draft: null, scriptOk: false, plan: null, data: [], approved: false, frames: {} });
  // 2.5D has its own page under the Story tab (/story?format=2.5d): the same page file, with its own draft and stories
  const PAGE = new URLSearchParams(location.search).get('format') === '2.5d';
  let X = blank(), page = null, info = null, busy = false;
  let idea = -1; // the story idea on show
  const roll = () => { const n = info?.topics?.length || 0; if (n) idea = idea < 0 ? Math.floor(Math.random() * n) : (idea + 1 + Math.floor(Math.random() * Math.max(1, n - 1))) % n; };

  const api = async (path, body, method = 'POST') => {
    const r = await fetch('/api/explainer' + path, body === undefined && method === 'POST' ? undefined : { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Request failed (' + r.status + ')');
    if (method === 'POST') window.dispatchEvent(new Event('spend-changed'));
    return j;
  };
  const note = (msg, bad) => { const el = $('xpMsg'); if (el) { el.innerHTML = msg ? (bad ? icon('circle-x') + ' ' : '') + esc(msg) : ''; el.className = bad ? 'err' : 'meta'; } };
  async function during(btn, label, fn) {
    if (busy) return;
    busy = true; const was = btn.innerHTML; btn.disabled = true; btn.textContent = label; note('');
    try { await fn(); } catch (e) { note(e.message, true); }
    busy = false; if (btn.isConnected) { btn.disabled = false; btn.innerHTML = was; }
  }

  // ---------------- the page and its settings ----------------
  // the magic sparkles beside the title: lit = the 2.5D page, unlit = story films. A link, so the shell keeps both pages as they are.
  function star() {
    const head = document.querySelector('.pagehead');
    if (!head) return;
    const a = document.createElement('a');
    a.className = 'xp-star' + (PAGE ? ' on' : '');
    a.href = PAGE ? '/story' : '/story?format=2.5d';
    a.title = PAGE ? '2.5D is on. Tap for story films.' : 'Turn on 2.5D';
    a.setAttribute('aria-label', a.title);
    a.innerHTML = icon('sparkles');
    head.append(a);
  }
  function setUp() {
    addEventListener('DOMContentLoaded', star); // the page title is drawn by app.js, which runs after this
    if (!PAGE) return;
    const panel = document.createElement('div');
    panel.id = 'xp'; panel.className = 'xp';
    document.querySelector('.story-look').after(panel);
    document.body.classList.add('fmt-explainer');
    document.body.dataset.sub = 'Narrated 2.5D explainer shorts.';
    $('script').placeholder = 'Your story idea, a topic, or your own full script…';
    $('aspect').value = '9:16'; // a saved story brings its own
  }

  function draw() {
    const box = $('xp'); if (!box) return;
    const o = X.opts, voices = [...$('ttsVoice').options].map((v) => v.value);
    box.innerHTML = `
      <div class="xp-idea" ${info?.topics?.length ? '' : 'hidden'}><button type="button" id="xpIdea" title="Use this idea"></button><button type="button" id="xpDice" aria-label="Another idea" title="Another idea">${icon('dice')}</button></div>
      <div class="quick">
        <label>Seconds<input id="xpSecs" type="number" min="20" max="120" value="${o.seconds}"></label>
        <label>Narrator<select id="xpVoice">${voices.map((v) => `<option ${v === $('ttsVoice').value ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label>Shots per clip<select id="xpCut"><option value="2">2 shots</option><option value="1">1 shot</option><option value="3">3 shots</option></select></label>
        <label>Visual direction<select id="xpDir">${Object.entries(info?.directions || { balanced: 'Balanced' }).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Sound<select id="xpSound">${Object.entries(info?.sounds || { quiet: 'Quiet' }).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Captions<select id="xpCaps"><option value="phrase">Phrases</option><option value="short">1–2 words</option><option value="off">Off</option></select></label>
        <label>Export<select id="xpSize"><option value="1920">1080p</option><option value="1280">720p</option></select></label>
        <label>Frame rate<select id="xpFps"><option value="30">30 fps</option><option value="24">24 fps</option></select></label>
      </div>
      <label class="lockrow"><input type="checkbox" id="xpWeb" ${o.research ? 'checked' : ''}> <span><b>Web sources</b> <span class="meta">(+ a few cents)</span></span></label>
      <div class="actions"><button type="button" class="btn primary" id="xpWrite">${icon('pen')} ${X.draft ? 'Write a new script' : 'Write the script'}</button></div>
      <div id="xpMsg" class="meta" role="status"></div>
      <div id="xpScript"></div><div id="xpPlan"></div><div id="xpGfx"></div>`;
    $('xpCut').value = String(o.shotsPerClip); $('xpSound').value = o.sound; $('xpDir').value = o.direction; $('xpCaps').value = o.captions; $('xpSize').value = String(o.height); $('xpFps').value = String(o.fps);
    const showIdea = () => { if (idea < 0) roll(); $('xpIdea').innerHTML = idea < 0 ? '' : `<small>Idea · tap to use</small>${esc(info.topics[idea].title)}`; };
    showIdea();
    $('xpDice').onclick = () => { roll(); showIdea(); };
    $('xpIdea').onclick = () => { $('script').value = info.topics[idea].title; $('script').dispatchEvent(new Event('input')); };
    const bind = (id, key, read) => { $(id).onchange = (e) => { o[key] = read(e.target); keep(); }; };
    bind('xpSecs', 'seconds', (t) => Math.max(20, Math.min(120, +t.value || 65)));
    bind('xpCut', 'shotsPerClip', (t) => +t.value); bind('xpSound', 'sound', (t) => t.value); bind('xpDir', 'direction', (t) => t.value); bind('xpCaps', 'captions', (t) => t.value); bind('xpSize', 'height', (t) => +t.value); bind('xpFps', 'fps', (t) => +t.value);
    bind('xpWeb', 'research', (t) => t.checked);
    $('xpVoice').onchange = (e) => { $('ttsVoice').value = e.target.value; $('ttsVoice').dispatchEvent(new Event('change')); };
    $('xpWrite').onclick = (e) => during(e.currentTarget, 'Writing…', write);
    drawScript(); drawPlan();
  }

  async function write() {
    const idea = $('script').value.trim();
    if (!idea) throw new Error('Enter a story or pick a topic first.');
    const j = await api('/script', { idea, ...X.opts });
    X = { ...blank(), opts: { ...X.opts, sound: j.sound || X.opts.sound }, idea, draft: j };
    keep(); draw();
  }

  // ---------------- 4-5: review the script and its sources, then approve ----------------
  const wordsOf = (t) => t.trim().split(/\s+/).filter(Boolean).length;
  function drawScript() {
    const box = $('xpScript'), d = X.draft; if (!box) return;
    if (!d) { box.innerHTML = ''; return; }
    const labels = info?.statusLabels || {};
    box.innerHTML = `<div class="dreview"><div class="dr-h"><b>Script: ${esc(d.title)}</b></div>
      <div class="dr-s"><span>${esc(d.category)}</span><span id="xpCount"></span></div>
      <textarea id="xpText" aria-label="Narration script" rows="9">${esc(d.script)}</textarea>
      ${(d.notes || []).map((n) => `<p class="meta">${icon('alert')} ${esc(n)}</p>`).join('')}
      <details ${d.sources.some((s) => s.status !== 'verified') ? 'open' : ''}><summary>Sources · ${d.sources.filter((s) => s.status === 'verified').length} of ${d.sources.length} verified by you</summary>
      ${d.sources.map((s, i) => `<div class="xp-src"><p><b>${esc(s.claim)}</b>${s.certain ? '' : ' <span class="xp-tag warn">uncertain</span>'}</p>
        <p class="meta">${esc(labels[s.status] || s.status)}${s.title ? ' · ' + esc(s.title) : ''}${s.support ? '<br>' + esc(s.support) : ''}</p>
        <div class="xp-row">${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Open source</a>` : `<input data-url="${i}" placeholder="paste the page you checked (https://…)" aria-label="Source URL">`}
        <label class="lockrow"><input type="checkbox" data-ok="${i}" ${s.status === 'verified' ? 'checked' : ''}> I checked this</label></div></div>`).join('')}
      </details>
      <div class="actions"><button type="button" class="btn primary" id="xpApprove">${icon('circle-check')} ${X.scriptOk ? 'Plan the production again' : 'Approve script and plan it'}</button></div></div>`;
    const count = () => { const n = wordsOf($('xpText').value), s = X.opts.seconds; $('xpCount').textContent = `${n} words · aim ${Math.round(s * 2.3)}–${Math.round(s * 2.62)}`; };
    count();
    $('xpText').oninput = () => { d.script = $('xpText').value; if (X.scriptOk) { X.scriptOk = false; X.plan = null; X.approved = false; drawPlan(); } count(); };
    $('xpText').onchange = () => keep();
    box.querySelectorAll('[data-url]').forEach((el) => el.onchange = () => { const s = d.sources[+el.dataset.url]; if (/^https?:\/\//.test(el.value.trim())) { s.url = el.value.trim(); keep(); drawScript(); } else if (el.value) note('A source URL starts with http:// or https://', true); });
    box.querySelectorAll('[data-ok]').forEach((el) => el.onchange = () => { const s = d.sources[+el.dataset.ok]; s.status = el.checked ? 'verified' : (s.url && d.researched ? 'found' : 'needs-checking'); keep(); drawScript(); });
    $('xpApprove').onclick = (e) => during(e.currentTarget, 'Planning the production…', async () => {
      const j = await api('/plan', { title: d.title, category: d.category, script: $('xpText').value, tts_model: $('ttsModel').value, ...X.opts });
      X.scriptOk = true; X.plan = j.plan; X.scenes = j.scenes; X.data = j.data; X.approved = false; X.frames = {};
      keep(); drawScript(); drawPlan();
    });
  }

  // ---------------- 6-7: the production plan, its references, approval ----------------
  const entries = () => (X.plan ? [...X.plan.cast.map((c) => ['character', c]), ...X.plan.worlds.map((w) => ['world', w]), ...(X.plan.hero ? [['hero', X.plan.hero]] : [])] : []);
  const KIND = { character: 'Character', world: 'Location', hero: 'Hero object' };
  const MAIN = { character: ['head', 'hair', 'body', 'clothes', 'colours', 'face', 'accessories', 'continuity'], world: ['look', 'materials', 'light', 'colours', 'continuity'], hero: ['shape', 'material', 'scale', 'details', 'condition', 'colour'] };
  async function drawRef(kind, item, change) {
    const j = await api('/ref', { kind, item, change });
    item.reference = j.id; item.approved = false; X.frames = {};
    keep(); drawPlan();
  }
  function drawPlan() {
    const box = $('xpPlan'), p = X.plan; if (!box) return;
    if (!p) { box.innerHTML = ''; drawGraphics(); return; }
    const missing = entries().filter(([, x]) => !x.reference);
    const framings = info?.framings || {}, moves = info?.moves || [];
    box.innerHTML = `<div class="dreview"><div class="dr-h"><b>Production plan</b></div>
      <div class="dr-s"><span>${p.seconds} s</span><span>${p.shots.length} shots</span><span>${p.takes.length} clips to generate</span><span>${p.worlds.length} locations</span><span>music ${esc(p.music)}</span></div>
      ${(p.notes || []).map((n) => `<p class="meta">${icon('alert')} ${esc(n)}</p>`).join('')}
      <div class="xp-cards">${entries().map(([kind, x], i) => `<div class="xp-card">
        ${x.reference ? `<a href="/api/cast/${x.reference}" target="_blank" rel="noopener"><img src="/api/cast/${x.reference}" alt="${esc(x.name)} reference"></a>` : '<div class="xp-noimg">no reference yet</div>'}
        <small class="meta">${KIND[kind]}${x.saved ? ' · saved character' : ''}</small><b>${esc(x.name)}</b>
        <details><summary>Edit identity</summary>${MAIN[kind].map((f) => `<label>${f}<input data-e="${i}" data-field="${f}" value="${esc(x[f])}"></label>`).join('')}
        ${x.reference ? `<label>Change in the picture<input data-change="${i}" placeholder="e.g. a longer blue coat"></label>` : ''}</details>
        <div class="xp-row"><button type="button" class="btn" data-ref="${i}">${x.reference ? 'Redraw' : 'Draw'}</button>
        ${x.reference ? `<label class="lockrow"><input type="checkbox" data-appr="${i}" ${x.approved ? 'checked' : ''}> Approved</label>` : ''}
        ${kind === 'character' && x.approved ? `<button type="button" class="btn" data-save="${i}">Save for reuse</button>` : ''}</div></div>`).join('')}</div>
      ${missing.length ? `<div class="actions"><button type="button" class="btn" id="xpAll">${icon('image')} Draw all ${missing.length} references (about ${S.money(missing.length * REF_COST)})</button></div>` : ''}
      <details><summary>Shot plan</summary>${p.takes.map((t, n) => `<div class="xp-take"><p class="meta">Clip ${n + 1} · ${t.seconds} s</p>${t.shots.map((s) => `<div class="xp-shot"><p><b>${esc(s.id.replace('sh', 'Shot '))}</b> ${s.start}–${s.end} s · ${esc(s.title)}</p>
        ${s.narration ? `<p>“${esc(s.narration)}”</p>` : '<p class="meta">silent shot</p>'}
        <div class="xp-row"><label>Framing<select data-shot="${s.id}" data-k="framing">${Object.entries(framings).map(([k, l]) => `<option value="${k}" ${k === s.framing ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label>Camera<select data-shot="${s.id}" data-k="move">${moves.map((m) => `<option ${m === s.move ? 'selected' : ''}>${m}</option>`).join('')}</select></label></div>
        <p class="meta">${s.move !== 'static' && s.why ? 'Why: ' + esc(s.why) + '<br>' : ''}${s.acting ? 'Intention: ' + esc(s.acting.intent) + '<br>' : ''}${s.timeline.map((x) => `${x.from}–${x.to} s ${esc(x.what)}`).join('<br>')}${s.look ? '<br>Look at: ' + esc(s.look) : ''}${s.gesture ? '<br>Gesture: ' + esc(s.gesture.kind + (s.gesture.target ? ' → ' + s.gesture.target : '')) : ''}${s.moves?.length ? '<br>Background: ' + esc(s.moves.join('; ')) : ''}${s.fx ? `<br>${icon('volume')} ${esc(s.fx.name)} at ${s.fx.at} s: ${esc(s.fx.event)}${s.fx.use === false ? ' <b>· left out</b>: ' + esc(s.fx.why) : ''}` : ''}</p></div>`).join('')}</div>`).join('')}</details>
      <div class="actions"><button type="button" class="btn primary" id="xpUse">${icon('clapper')} Approve plan and make the scenes</button></div></div>`;
    const at = (i) => entries()[+i];
    box.querySelectorAll('[data-e]').forEach((el) => el.onchange = () => { const [, x] = at(el.dataset.e); x[el.dataset.field] = el.value; x.approved = false; X.frames = {}; keep(); });
    box.querySelectorAll('[data-ref]').forEach((b) => b.onclick = () => during(b, 'Drawing…', async () => {
      const [kind, x] = at(b.dataset.ref), change = box.querySelector(`[data-change="${b.dataset.ref}"]`)?.value;
      if (!(await S.confirmSpend({ title: `Draw ${x.name}?`, total: REF_COST, rows: [['Reference picture', 'one image']] }))) return;
      await drawRef(kind, x, change);
    }));
    box.querySelectorAll('[data-appr]').forEach((el) => el.onchange = () => { at(el.dataset.appr)[1].approved = el.checked; keep(); drawPlan(); });
    box.querySelectorAll('[data-save]').forEach((b) => b.onclick = () => during(b, 'Saving…', async () => { const [, x] = at(b.dataset.save); const j = await api('/characters', { character: x }, 'PUT'); info.characters = j.characters; note(x.name + ' is saved and offered to new episodes.'); }));
    if ($('xpAll')) $('xpAll').onclick = (e) => during(e.currentTarget, 'Drawing…', async () => {
      if (!(await S.confirmSpend({ title: `Draw ${missing.length} reference pictures?`, total: missing.length * REF_COST, rows: [['Pictures', String(missing.length)]] }))) return;
      for (const [i, [kind, x]] of missing.entries()) { note(`Drawing ${i + 1} of ${missing.length}: ${x.name}`); await drawRef(kind, x); }
    });
    box.querySelectorAll('[data-shot]').forEach((el) => el.onchange = () => { const s = p.takes.flatMap((t) => t.shots).find((y) => y.id === el.dataset.shot); s[el.dataset.k] = el.value; if (el.dataset.k === 'move' && el.value !== 'static' && !s.why) s.why = 'chosen by you'; X.approved = false; X.frames = {}; keep(); });
    $('xpUse').onclick = (e) => during(e.currentTarget, 'Preparing the scenes…', use);
    drawGraphics();
  }

  // ---------------- graphics: arrows, rings, labels and titles drawn at stitch time (free to change) ----------------
  // A graphic that points at something is drawn only where you put it: the planner has never seen the picture.
  let placing = null; // { id, points: [], url }
  const allShots = () => (X.plan ? X.plan.takes.flatMap((t, n) => t.shots.map((s, k) => ({ s, t, n, k }))) : []);
  const needs = (m) => info?.graphics?.[m.type]?.points || 0;
  const isPlaced = (m) => !needs(m) || (m.x != null && m.y != null && (needs(m) === 1 || (m.x2 != null && m.y2 != null)));
  const clipOf = (takeId) => { const i = page.scenes().findIndex((s) => s.takeId === takeId), j = i < 0 ? null : page.jobs()[i]; return j && j.id && j.done && !j.failed ? j.id : null; };
  // roughly when in its clip a graphic appears, to open the video there
  const clipTime = (x, m) => { const before = x.t.shots.slice(0, x.k).reduce((a, s) => a + s.seconds, 0), at = x.s.narration.toLowerCase().indexOf(String(m.on).toLowerCase()); return before + x.s.seconds * Math.max(0, at) / Math.max(1, x.s.narration.length); };
  function drawGraphics() {
    const box = $('xpGfx'); if (!box) return;
    if (!X.plan || !info?.graphics) { box.innerHTML = ''; return; }
    const rows = allShots(), marks = rows.flatMap((x) => x.s.marks || []), waiting = marks.filter((m) => !isPlaced(m)).length;
    const ready = page.scenes().length && page.scenes().every((s) => !s.takeId || clipOf(s.takeId));
    const types = info.graphics;
    const listed = (m) => m.type === 'steps' || !!info.graphics[m.type]?.diagram;
    const input = (m) => (listed(m) ? `<input data-m="${m.id}" data-f="items" value="${esc((m.items || []).join(', '))}" placeholder="${m.type === 'orbit' ? 'middle, circles it, circles that' : m.type === 'gears' ? 'part, part, part' : m.type === 'timeline' ? 'first, next, last' : 'step, step, step'}" aria-label="Items">${m.type === 'steps' ? '' : `<input data-m="${m.id}" data-f="label" value="${esc(m.label)}" placeholder="heading (optional)" aria-label="Heading">`}`
      : `${m.type === 'count' ? `<input data-m="${m.id}" data-f="value" inputmode="numeric" value="${esc(m.value ?? '')}" placeholder="number" aria-label="Number">` : ''}<input data-m="${m.id}" data-f="label" value="${esc(m.label)}" placeholder="${m.type === 'compare' ? 'one|two' : 'short label'}" aria-label="Label">`);
    box.innerHTML = `<div class="dreview"><div class="dr-h"><b>Graphics · ${marks.length}</b></div>
      <p class="meta">Drawn when the film is stitched, so changing them costs no new video. ${waiting ? `<b>${waiting} still need${waiting > 1 ? '' : 's'} a place on the picture</b> and ${waiting > 1 ? 'stay' : 'stays'} out of the film until placed.` : ''}</p>
      ${marks.length ? '' : '<div class="actions"><button type="button" class="btn" id="xpSuggest">Suggest from the narration (free)</button></div>'}
      <details ${waiting ? 'open' : ''}><summary>Edit graphics</summary>${rows.filter((x) => x.s.narration).map((x) => `<div class="xp-take"><p class="meta">Clip ${x.n + 1} · “${esc(x.s.narration)}”</p>
        ${(x.s.marks || []).map((m) => `<div class="xp-row xp-mark"><select data-m="${m.id}" data-f="type" aria-label="Graphic type">${Object.entries(types).map(([k, v]) => `<option value="${k}" ${k === m.type ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>
          <input data-m="${m.id}" data-f="on" value="${esc(m.on)}" placeholder="appears on the word…" aria-label="Appears on the word">${input(m)}
          ${!needs(m) && info.graphics[m.type]?.spot ? `<button type="button" class="btn" data-place="${m.id}">${m.x != null ? icon('circle-check') + ' Moved' : 'Move panel (optional)'}</button>` : ''}
          ${needs(m) ? `<button type="button" class="btn" data-place="${m.id}">${isPlaced(m) ? icon('circle-check') + ' Placed' : 'Place' + (m.target ? ' on ' + esc(m.target) : '')}</button>` : ''}
          <button type="button" class="btn" data-drop="${m.id}" aria-label="Remove graphic">${icon('circle-x')}</button></div>
          ${placing?.id === m.id ? `<div class="xp-place"><p class="meta">Tap ${!needs(m) ? 'where the middle of the panel should go' : needs(m) === 2 ? 'the two places (start, then end)' : 'the thing to point at'}.</p><div class="xp-pic">${placing.video ? `<video src="${placing.url}" muted playsinline preload="auto"></video>` : `<img src="${placing.url}" alt="First frame of the clip">`}${placing.points.map((p) => `<span style="left:${p[0] * 100}%;top:${p[1] * 100}%"></span>`).join('')}</div>${placing.video ? '<input type="range" id="xpScrub" min="0" max="1000" aria-label="Moment in the clip">' : ''}</div>` : ''}`).join('')}
        ${(x.s.marks || []).length < 3 ? `<button type="button" class="btn" data-add="${x.s.id}">+ Graphic</button>` : ''}</div>`).join('')}</details>
      ${ready ? `<div class="actions"><button type="button" class="btn primary" id="xpRestitch">${icon('film')} Stitch again with these graphics (no new video)</button></div>` : ''}</div>`;
    const find = (id) => { for (const x of allShots()) { const m = (x.s.marks || []).find((y) => y.id === id); if (m) return { x, m }; } return null; };
    const redo = () => { keep(); drawGraphics(); };
    box.querySelectorAll('[data-m]').forEach((el) => el.onchange = () => {
      const { m } = find(el.dataset.m), f = el.dataset.f;
      if (f === 'items') m.items = el.value.split(',').map((v) => v.trim()).filter(Boolean).slice(0, m.type === 'gears' || m.type === 'orbit' ? 3 : 4);
      else if (f === 'value') m.value = Number(el.value.replace(/,/g, '')) || 0;
      else m[f] = el.value.trim();
      if (f === 'type') { if (m.type === 'count') m.value = m.value || 0; if (m.type === 'steps' || info.graphics[m.type]?.diagram) m.items = m.items?.length >= 2 ? m.items : m.type === 'orbit' ? ['Sun', 'Earth'] : m.type === 'gears' ? ['Gear', 'Gear'] : ['First', 'Then']; }
      redo();
    });
    box.querySelectorAll('[data-drop]').forEach((b) => b.onclick = () => { const { x, m } = find(b.dataset.drop); x.s.marks = x.s.marks.filter((y) => y !== m); placing = null; redo(); });
    box.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => {
      const x = allShots().find((y) => y.s.id === b.dataset.add), word = x.s.narration.split(' ').sort((a, c) => c.length - a.length)[0].replace(/[^\p{L}\p{N}]+/gu, '');
      x.s.marks = [...(x.s.marks || []), { id: 'u' + Date.now().toString(36), type: 'label', on: word, label: word, target: '', x: null, y: null, x2: null, y2: null, at: 0 }];
      redo();
    });
    box.querySelectorAll('[data-place]').forEach((b) => b.onclick = () => {
      const { x, m } = find(b.dataset.place);
      if (placing?.id === m.id) { placing = null; return drawGraphics(); }
      const job = clipOf(x.t.id), still = X.frames[x.t.id]?.url;
      if (!job && !still) return note('Generate this clip first, then place the graphic on it.', true);
      placing = { id: m.id, points: [], video: !!job, url: job ? '/api/video/' + job : still, at: job ? clipTime(x, m) : 0 };
      drawGraphics();
    });
    const pic = box.querySelector('.xp-pic');
    if (pic) {
      const v = pic.querySelector('video'), scrub = $('xpScrub');
      if (v) {
        v.addEventListener('loadedmetadata', () => { v.currentTime = Math.min(placing.at, Math.max(0, v.duration - 0.1)); scrub.value = Math.round((v.currentTime / v.duration) * 1000) || 0; });
        scrub.oninput = () => { if (v.duration) { placing.at = (scrub.value / 1000) * Math.max(0, v.duration - 0.05); v.currentTime = placing.at; } };
      }
      pic.onclick = (e) => {
        const r = pic.getBoundingClientRect(), { m } = find(placing.id);
        placing.points.push([+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4)]);
        if (placing.points.length < needs(m)) { const dot = document.createElement('span'); dot.style.left = placing.points[0][0] * 100 + '%'; dot.style.top = placing.points[0][1] * 100 + '%'; return pic.append(dot); }
        [m.x, m.y] = placing.points[0]; [m.x2, m.y2] = placing.points[1] || [null, null];
        m.at = +(placing.at || 0).toFixed(2); placing = null; redo();
        $('xpGfx').querySelector(`[data-place="${m.id}"]`)?.scrollIntoView({ block: 'center' }); // the editor closed: stay by the graphic
      };
    }
    if ($('xpSuggest')) $('xpSuggest').onclick = (e) => during(e.currentTarget, 'Looking…', async () => {
      const j = await api('/suggest', { plan: X.plan, sound: X.opts.sound });
      X.plan = j.plan; keep(); drawPlan(); note(j.added ? `${j.added} graphic(s) suggested.` : 'The narration names nothing to suggest. Add your own with + Graphic.');
    });
    if ($('xpRestitch')) $('xpRestitch').onclick = () => { placing = null; drawGraphics(); page.restitch(); $('outPanel')?.scrollIntoView({ behavior: 'smooth' }); };
  }

  async function use() {
    const loose = entries().filter(([, x]) => !x.reference || !x.approved);
    if (loose.length && !window.confirm(`${loose.length} reference picture(s) are not drawn or not approved (${loose.map(([, x]) => x.name).join(', ')}). Looks may drift between shots. Continue anyway?`)) return;
    const j = await api('/scenes', { plan: X.plan, sound: X.opts.sound });
    X.plan = j.plan; X.scenes = j.scenes; X.data = j.data; X.approved = true; X.frames = {};
    await page.apply({ explainer: true, title: X.draft.title, bible: '', len: Math.round(X.plan.seconds), sound: { music: X.plan.music, ambience: 'none' }, scenes: j.scenes, characters: [], notes: [] });
    note('The scenes are below. Press Generate: each clip first gets its picture from your references, then is animated.');
  }

  // ---------------- what the page asks while generating and stitching ----------------
  const take = (id) => X.plan?.takes.find((t) => t.id === id);
  const active = () => !!(X.approved && X.plan && page && page.scenes().some((s) => s.takeId));
  const frameCost = (list) => list.filter((s) => s && s.takeId && !X.frames[s.takeId]).length * FRAME_COST;
  async function frame(s) {
    if (X.frames[s.takeId]) return X.frames[s.takeId];
    const j = await api('/frame', { plan: X.plan, take: s.takeId });
    X.frames[s.takeId] = { id: j.id, url: j.url }; keep();
    return X.frames[s.takeId];
  }
  function generateBody(body, s) {
    const i = X.plan.takes.findIndex((t) => t.id === s.takeId), t = X.plan.takes[i], first = t.shots[0];
    let at = 0;
    const timed = t.shots.flatMap((x) => { const base = at; at += x.seconds; return x.timeline.map((y) => ({ from: base + y.from, to: base + y.to, what: y.what })); });
    const model = ['tracking', 'dolly'].includes(first.move);
    const out = { ...body, format: 'explainer', format_data: X.data[i], no_theme: true, bible: '', narrated: true, generate_audio: X.opts.sound === 'clips', speech: false, speech_line: undefined, frame_from_job: null, camera: model ? 'look' : 'locked',
      still_id: X.frames[s.takeId]?.id, last_still_id: undefined, frame_image: undefined,
      shot: { shot: s.shot, scene: s.scene, lines: [], energy: 'natural', timed, camera: first.move, direction: first.direction, why: first.why, ambient: first.ambient, from: first.positions } };
    delete out.character;
    return out;
  }
  // the page's own sound controls count only where the user moved them off "Director's pick"
  const chosen = () => ({ music: $('sndMusic').value === 'auto' ? null : $('sndMusic').value, ambience: $('sndAmb').value === 'auto' ? null : $('sndAmb').value, sfx: $('sndFx').checked ? null : false });
  const stitchBody = (body) => ({ ...body, look: 'clean', dialogue: undefined, keepSound: false, edit: undefined,
    explainer: { sound: X.opts.sound, music: X.plan?.music, chosen: chosen(), worlds: (X.plan?.worlds || []).map((w) => ({ id: w.id, text: [w.name, w.look].join(' ') })),
      cast: (X.plan?.cast || []).map((c) => ({ id: c.id, name: c.name, approved: !!c.approved })), takes: page.scenes().map((s) => ({ shots: take(s.takeId)?.shots || [{ seconds: s.seconds, narration: s.narration }] })), height: X.opts.height, fps: X.opts.fps, captions: X.opts.captions,
      title: X.draft?.title, category: X.draft?.category, sources: X.draft?.sources || [] } });

  // ---------------- 9-11: the report under the finished film ----------------
  async function showResult(box, result, remake) {
    if (!result || !box) return;
    const r = result.report, unverified = (X.draft?.sources || []).filter((s) => s.status !== 'verified').length;
    const el = document.createElement('div'); el.className = 'dreview';
    el.innerHTML = `<div class="dr-h">${icon('clapper')} <b>2.5D production report</b></div>
      <p class="meta">${esc(result.delivery.note)}</p>
      ${unverified ? `<p class="err">${icon('alert')} ${unverified} factual claim(s) are not verified by you. Check them before publishing.</p>` : ''}
      <div class="xp-row">${result.sheets.map((u) => `<a href="${u}" target="_blank" rel="noopener">${u.includes('contact') ? 'Contact sheet (1 per second)' : 'Phone-size sheet'}</a>`).join('')}<a href="${result.record}" target="_blank" rel="noopener">Timeline and sources (JSON)</a></div>
      ${r.issues.length ? r.issues.map((x) => `<div class="dr-i"><div><b>${x.from.toFixed(1)}–${x.to.toFixed(1)} s · clip ${x.clip} · ${esc(x.shot)}</b> · ${esc(x.severity)}<br>${esc(x.problem)}<br><small>Change: ${esc(x.change)}<br>Keep: ${esc(x.keep)}</small></div><button type="button" class="btn" data-redo="${x.clip - 1}">Remake clip ${x.clip}</button></div>`).join('') : '<p>The free checks found nothing to correct.</p>'}
      ${(r.warnings || []).length ? `<details open><summary>Warnings · ${r.warnings.length}</summary>${r.warnings.map((w) => `<p class="meta">${w.from.toFixed(1)}–${w.to.toFixed(1)} s · ${esc(w.area)}: ${esc(w.text)} ${esc(w.change)}</p>`).join('')}</details>` : ''}
      ${(result.graphics || []).some((g) => g.status === 'needs placing') ? `<div class="actions"><button type="button" class="btn primary" data-gfx>Place ${result.graphics.filter((g) => g.status === 'needs placing').length} graphic(s)</button></div>` : ''}
      ${result.sound ? `<p class="meta">${icon('volume')} ${esc(result.sound.label)} · music: ${esc(result.sound.music)} · ambience: ${esc(result.sound.ambience)} · ${(result.sounds || []).length} sound effect(s)${result.sound.leftOut.length ? ', ' + result.sound.leftOut.length + ' left out' : ''}</p>` : ''}
      <details><summary>Check these yourself</summary><ul>${r.manual.map((m) => `<li>${esc(m)}</li>`).join('')}</ul><p class="meta">${esc(r.note)}</p></details>
      ${(result.sounds || []).length ? `<details><summary>Sound events · ${result.sounds.length}</summary>${result.sounds.map((s) => `<p class="meta">${s.t.toFixed(2)} s (frame ${s.frame}) · ${esc(s.fx)}: ${esc(s.event)}</p>`).join('')}</details>` : ''}
      <p class="meta" data-learn></p>`;
    box.append(el);
    el.querySelectorAll('[data-redo]').forEach((b) => b.onclick = () => remake(+b.dataset.redo));
    drawGraphics(); // the clips exist now: graphics can be placed on them
    const go = el.querySelector('[data-gfx]'); if (go) go.onclick = () => { const d = $('xpGfx')?.querySelector('details'); if (d) d.open = true; $('xpGfx')?.scrollIntoView({ behavior: 'smooth' }); };
    try { const s = await api('/report', undefined, 'GET'); el.querySelector('[data-learn]').textContent = s.shots ? `Intelligence, this format only: ${s.shots} clips recorded, ${s.rated} rated by you, ${s.remakes} remakes, $${s.cost.toFixed(2)} in video.` : ''; } catch {}
  }

  const state = () => (X.draft ? { opts: X.opts, idea: X.idea, draft: X.draft, scriptOk: X.scriptOk, plan: X.plan, data: X.data, approved: X.approved, frames: X.frames } : null);
  function load(saved) { if (!PAGE) return; X = saved ? { ...blank(), ...saved, opts: { ...blank().opts, ...saved.opts } } : { ...blank(), opts: X.opts }; draw(); }
  const reset = () => { if (PAGE) store.set('storyExplainer', ''); }; // "Start a new story"
  // a standard plan replaces whatever this format had loaded
  function applied(j) { if (!j.explainer) { X.approved = false; } }

  function init(p) {
    page = p; setUp();
    if (!PAGE) return;
    try { const kept = JSON.parse(store.get('storyExplainer') || 'null'); if (kept) X = { ...blank(), ...kept, opts: { ...blank().opts, ...kept.opts } }; } catch {}
    $('ttsModel').addEventListener('change', draw);
    draw();
    api('', undefined, 'GET').then((j) => { info = j; draw(); }).catch((e) => note(e.message, true));
  }
  window.explainer = { page: PAGE, init, active, selected: () => PAGE, frame, frameCost, generateBody, stitchBody, showResult, state, load, applied, reset };
})();
