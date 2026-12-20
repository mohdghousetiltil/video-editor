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
  const blank = () => ({ opts: { seconds: 65, shotsPerClip: 2, captions: 'phrase', height: 1920, fps: 30, research: true, sound: 'quiet', direction: 'balanced', look: 'clips', archiveStyle: 'archive', mapVoice: 'george', bookStyle: 'stick', bookAspect: '16:9' }, idea: '', draft: null, scriptOk: false, plan: null, data: [], approved: false, frames: {}, map: null });
  // 2.5D has its own page under the Story tab (/story?format=2.5d): the same page file, with its own draft and stories
  const PAGE = new URLSearchParams(location.search).get('format') === '2.5d';
  let X = blank(), page = null, info = null, busy = false;
  // ideas made by the text model when the dice is tapped (five at a time, kept for the next taps); the ones already shown are not asked for again
  let ideas = [], shown = [], qLabel = null, planOpen = false, gfxOpen = false, planSeen = false;
  const DICE_KEY = 'vd0_dice_'; // what the dice handed out before, per look, kept on this device
  let shownFor = null; // which look the queued ideas and the shown list belong to: switching look starts a fresh queue (ideas made for one look never show in another)
  const switchTo = (look) => { if (shownFor !== look) { shownFor = look; ideas = []; shown = loadShown(look); } };
  const loadShown = (look) => { try { return JSON.parse(localStorage.getItem(DICE_KEY + look) || '[]').filter((x) => typeof x === 'string').slice(-150); } catch { return []; } };

  const api = async (path, body, method = 'POST') => {
    // The server restarts for about a minute after each update, and the gateway answers 502 meanwhile. The dice is a cheap, safe request,
    // so it waits and tries again by itself instead of showing the gateway's page.
    const down = (r, j) => !r.ok && (r.status === 503 || r.status === 504 || /not responding|reach the backend/i.test(j.error || ''));
    let r, j;
    for (let n = 0; ; n++) {
      try { r = await fetch('/api/explainer' + path, body === undefined && method === 'POST' ? undefined : { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); j = await r.json().catch(() => ({})); }
      catch (e) { if (path === '/idea' && n < 4) { await new Promise((ok) => setTimeout(ok, 2500)); continue; } throw new Error('No connection. Check your internet and try again.'); }
      if (path === '/idea' && down(r, j) && n < 4) { note('The server is restarting, trying again…'); await new Promise((ok) => setTimeout(ok, 2500)); continue; }
      break;
    }
    if (!r.ok) throw new Error(down(r, j) ? 'The server is restarting after an update. Tap the dice again in a few seconds.' : (j.error || 'Request failed (' + r.status + ')'));
    if (method === 'POST') window.dispatchEvent(new Event('spend-changed'));
    return j;
  };
  const note = (msg, bad) => { const el = $('xpMsg'); if (el) { el.innerHTML = msg ? (bad ? icon('circle-x') + ' ' : '') + esc(msg) : ''; el.className = bad ? 'err' : 'meta'; } };
  async function during(btn, label, fn) {
    if (busy) return;
    busy = true; const was = btn.innerHTML; btn.disabled = true; btn.innerHTML = String(label).replace(/…$/, '') + '<span class="wdots" aria-hidden="true"></span>'; note('');
    try { await fn(); } catch (e) { note(e.message, true); }
    busy = false; if (btn.isConnected) { btn.disabled = false; btn.innerHTML = was; }
  }

  // ---------------- the page and its settings ----------------
  function setUp() {
    if (!PAGE) { addEventListener('DOMContentLoaded', classicLooks); return; }
    const panel = document.createElement('div');
    panel.id = 'xp'; panel.className = 'xp';
    document.querySelector('.story-look').after(panel);
    document.body.classList.add('fmt-explainer');
    document.body.dataset.sub = 'Paste a story, get one finished video.';
    $('script').placeholder = 'Your story idea, a topic, or your own full script…';
    // the idea box below replaces the plain script box on this page, and Quality moves down under the other settings
    const css = document.createElement('style');
    css.textContent = 'body.fmt-explainer #script{display:none}body.fmt-explainer .panel>.quick:has(#preset){display:none}body.fmt-explainer .xp-idea{position:relative;display:block}.xp-idea label{display:flex;flex-direction:column;gap:3px;width:100%}.xp-idea label small{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#FFB454}#xpIdeaText,#stBrief{width:100%;box-sizing:border-box;padding:10px 56px 10px 12px;font-size:15px;line-height:1.4;resize:none;height:96px;border-radius:0}body.fmt-explainer #xpDice{border:0;background:transparent;box-shadow:none;position:absolute;right:2px;bottom:2px;width:34px;height:34px;min-height:0;box-sizing:border-box;border-radius:0;display:grid;place-items:center}body.fmt-explainer #xpDice .ic{width:22px;height:22px}';
    css.textContent += '.xp-note{display:inline-flex;align-items:center;gap:4px;margin-left:10px;padding:2px 8px;min-height:0;border:1px solid var(--line2);background:transparent;color:var(--mute);cursor:pointer;vertical-align:middle}.xp-note .ic{width:16px;height:16px}.xp-note.warn{border-color:#FFB454;color:#FFB454}.xp-note b{font-size:12px}.xp-modal{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(2,4,12,.72);padding:16px}.xp-modal-in{position:relative;max-width:420px;width:100%;max-height:80vh;overflow:auto;padding:18px 18px 12px;border:1px solid var(--line2);border-top:2px solid var(--acc);background:#1E2637}.xp-modal-in h3{margin:0 28px 10px 0;font-size:15px;letter-spacing:.08em;text-transform:uppercase}.xp-modal-in h4{margin:12px 0 4px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#FFB454}.xp-modal-in p{margin:6px 0;font-size:14px;line-height:1.45}.xp-modal-in .ic{width:14px;height:14px;vertical-align:-2px}.xp-modal-x{position:absolute;top:8px;right:8px;width:32px;height:32px;display:grid;place-items:center;border:0;background:transparent;color:var(--text);cursor:pointer}';
    css.textContent += '.xp-chip{display:inline-block;margin-left:8px;padding:2px 8px;border:1px solid var(--line2);font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--mute);font-weight:600}.xp-chip.warn{border-color:#FFB454;color:#FFB454}.xp-sugg{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}.xp-sugg>span{flex:1 0 100%}.xp-sugg .btn{display:flex;align-items:center;gap:8px;flex:1;justify-content:center;min-height:42px;font-size:13px;letter-spacing:.06em;padding:6px 12px;white-space:nowrap;border-color:rgba(66,214,208,.35)}.xp-sugg .btn:active{transform:scale(.98)}.xp-sugg .btn .ic{width:16px;height:16px}.xp-addg{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;min-height:38px;border-style:dashed;font-size:12px;color:var(--mute)}.xp-addg .ic{width:16px;height:16px}.xp-mark{display:grid;grid-template-columns:1fr 1fr;gap:8px}.xp-mark select{grid-column:1/-1}.xp-mark .btn{min-height:40px;font-size:12px;display:flex;align-items:center;justify-content:center;gap:6px}.xp-mark .btn[data-drop]{grid-column:auto;color:var(--mute)}.xp-mark .btn[data-place]{grid-column:1/2}';
    css.textContent += '.xp-bud.bud{margin:10px 0;padding:0;border:0}.xp-bud label span:empty{display:none}.xp-bud label{display:flex;justify-content:flex-start;margin:0;text-transform:none;letter-spacing:0}.xp-bud-track{position:relative}.xp-bud-track input{position:relative;z-index:1}.xp-dot{position:absolute;top:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#FFB454;box-shadow:0 0 0 2px #0b0e1d,0 0 8px #FFB454;pointer-events:none;z-index:0}.xp-bud-r{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:var(--mute);margin-top:6px}.xp-bud-r .btn{white-space:nowrap;padding:4px 10px;font-size:11px;min-height:0;color:#FFB454;border-color:rgba(255,180,84,.5)}.xp-acts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.xp-acts .btn{display:flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:8px 10px;font-size:12px;letter-spacing:.06em;width:100%}.xp-acts .btn .ic{width:16px;height:16px}.xp-acts .btn:only-of-type{grid-column:1/-1}.xp-appr{grid-column:1/-1;display:flex;flex-direction:row;align-items:center;justify-content:flex-start;position:relative;gap:8px;min-height:40px;padding:0 12px;border:1px solid var(--line2);background:var(--panel);cursor:pointer;font-size:13px;color:var(--mute)}.xp-appr input{position:absolute;opacity:0;pointer-events:none}.xp-appr .ic{width:18px;height:18px;opacity:.5}.xp-appr.on{border-color:var(--acc);color:var(--text);background:rgba(66,214,208,.08)}.xp-appr.on .ic{color:var(--acc);opacity:1}';
    css.textContent += '.xp-arows{display:grid;gap:10px;margin:10px 0}.xp-arow{display:grid;grid-template-columns:96px minmax(0,1fr);gap:10px;padding:8px;border:1px solid var(--line2)}.xp-arow.sugg{border-color:rgba(255,180,84,.5)}.xp-athumb{display:block;width:96px}.xp-athumb img,.xp-athumb video{display:block;width:96px;height:72px;object-fit:contain;background:#161C2A}.xp-arow p{margin:0 0 4px;overflow-wrap:anywhere}.xp-arow .lockrow{white-space:nowrap}.xp-amodel{display:flex;flex-direction:column;gap:3px;margin:8px 0}.xp-amodel select{width:100%}';
    document.head.append(css);
    qLabel = $('preset') && $('preset').closest('label');
    $('aspect').value = '9:16'; // a saved story brings its own
  }

  // Stickman has two ways to make a film: story pictures (the script becomes illustrations), or Ink Motion (a stickman scene drawn in code, free)
  let bookMode = 'studio', ink = null, inkTimer = null; // 'studio' (the unified Studio), or the two classic ways: 'pictures' and 'ink'
  const subHTML = () => isBook() && bookMode !== 'studio' ? `<div class="modebar xp-sub"><button type="button" class="on" data-sub="studio">← Back to the Studio</button></div>` : '';
  const wireSub = (box) => box.querySelectorAll('[data-sub]').forEach((b) => b.onclick = (ev) => { ev.preventDefault(); if (busy || bookMode === b.dataset.sub) return; bookMode = b.dataset.sub; draw(); });
  const inkApi = (path, body) => fetch('/api/ink' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
    .then((r) => r.json().catch(() => ({})).then((j) => { if (!r.ok) throw new Error(j.error || 'Something went wrong'); return j; }));
  function drawInk(box) {
    clearTimeout(inkTimer);
    const sc = ink?.v || { template: 'comfort', accent: 'orange', title: 'COZY ICE', mindsets: ['BURST', 'STEADY'], ending: ['COMFORT ISN’T SAFE.', 'MOVE WHILE YOU CAN.'] };
    const accents = ink?.accents || [sc.accent];
    box.innerHTML = `${looksHTML()}${subHTML()}
      <div class="xp-idea"><label><small>Topic · what the film is about</small><textarea id="inkTopic" rows="2" maxlength="200" aria-label="Topic" placeholder="e.g. Staying in your comfort zone until it is too late"></textarea></label></div>
      <div class="actions"><button type="button" class="btn" id="inkSuggest">${icon('pen')} Pick scene and words</button></div>
      <div class="meta" id="inkNote">One short text request, about 1 cr. Or fill the scene yourself.</div>
      <div class="quick">
        <label>Scene<select id="inkTemplate"><option value="comfort">Comfort zone (melting ice)</option><option value="wall">Two mindsets, one wall</option><option value="climb">Ladder with a slip</option></select></label>
        <label>Colour<select id="inkAccent">${accents.map((a) => `<option value="${a}">${cap1(a)}</option>`).join('')}</select></label>
        <label>Title<input type="text" id="inkTitle" maxlength="24"></label>
        <label class="ink-wall">Left mindset<input type="text" id="inkM0" maxlength="14"></label>
        <label class="ink-wall">Right mindset<input type="text" id="inkM1" maxlength="14"></label>
        <label>Ending, line 1<input type="text" id="inkE0" maxlength="22"></label>
        <label>Ending, line 2<input type="text" id="inkE1" maxlength="22"></label>
      </div>
      <div class="actions"><button type="button" class="btn primary" id="inkMake">Make the film (free)</button><button type="button" class="btn" id="inkToStudio">Open this in the Studio</button></div>
      <div class="meta">22 seconds, 1080 x 1920, with sound effects made on the server. Rendering takes a few minutes.</div>
      <div class="err" id="inkErr" role="alert"></div><div id="inkOut"></div>`;
    wireLooks(box); wireSub(box);
    const g = (id) => $(id), err = (m) => { g('inkErr').textContent = m || ''; };
    const put = (p) => { g('inkTemplate').value = p.template; g('inkAccent').value = p.accent; g('inkTitle').value = p.title; g('inkM0').value = p.mindsets[0]; g('inkM1').value = p.mindsets[1]; g('inkE0').value = p.ending[0] || ''; g('inkE1').value = p.ending[1] || ''; wall(); };
    const wall = () => box.querySelectorAll('.ink-wall').forEach((l) => { l.hidden = g('inkTemplate').value !== 'wall'; });
    const read = () => ({ template: g('inkTemplate').value, accent: g('inkAccent').value, title: g('inkTitle').value, mindsets: [g('inkM0').value, g('inkM1').value], ending: [g('inkE0').value, g('inkE1').value].filter(Boolean) });
    const save = () => { ink = { ...(ink || {}), v: read(), topic: g('inkTopic').value }; };
    g('inkTopic').value = ink?.topic || ''; put(sc);
    box.querySelectorAll('#inkTemplate,#inkAccent,.quick input,#inkTopic').forEach((el) => el.addEventListener('input', save)); g('inkTemplate').onchange = () => { wall(); save(); };
    if (!ink?.accents) inkApi('').then((j) => { ink = { ...(ink || {}), accents: j.accents }; if (bookMode === 'ink' && isBook() && !$('inkMake').disabled) { const v = read(); drawInk(box); put(v); } }).catch((e) => err(e.message));
    g('inkSuggest').onclick = () => { err(''); const b = g('inkSuggest'); b.disabled = true; inkApi('/plan', { topic: g('inkTopic').value }).then((j) => { put(j.plan); save(); }).catch((e) => err(e.message)).then(() => { b.disabled = false; }); };
    const poll = (id) => inkApi('/' + id).then((st) => {
      if (st.status === 'done') { g('inkOut').innerHTML = `<video class="out" controls playsinline style="width:100%;max-width:320px" src="/api/ink/${id}/final.mp4" poster="/api/ink/${id}/thumb.jpg"></video><div class="actions"><a class="btn" href="/api/ink/${id}/final.mp4?download=1" download>Download</a></div>`; g('inkMake').disabled = false; return; }
      if (st.status === 'failed') { err(st.error || 'The film failed.'); g('inkOut').innerHTML = ''; g('inkMake').disabled = false; return; }
      g('inkOut').innerHTML = `<div class="prog"><i style="width:${Math.max(2, Math.round((st.progress || 0) * 100))}%"></i></div><div class="meta">${esc(st.step || 'Working')}…</div>`;
      inkTimer = setTimeout(() => poll(id), 2500);
    }).catch(() => { inkTimer = setTimeout(() => poll(id), 5000); });
    g('inkToStudio').onclick = (ev) => during(ev.currentTarget, 'Opening…', async () => { await importToStudio({ kind: 'ink', plan: read() }); });
    g('inkMake').onclick = () => { err(''); g('inkMake').disabled = true; g('inkOut').innerHTML = '<div class="meta">Starting…</div>'; inkApi('/render', { plan: read() }).then((j) => poll(j.id)).catch((e) => { err(e.message); g('inkMake').disabled = false; g('inkOut').innerHTML = ''; }); };
  }

  // ---------- the Studio: one project, two levels of control. Quick Create and the Full Story Studio edit the same manifest ----------
  // The film is made by /api/stickman (lib/studio): stickman scenes are drawn by code, so a film is free. Only the optional narrator costs money,
  // and only after its price was accepted. Nothing here buys a picture or a video.
  let sinfo = null, sTimer = null, sThumbs = new Map(), sBusy = false;
  const sApi = async (path, body, method) => {
    const r = await fetch('/api/stickman' + path, body === undefined && !method ? undefined : { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed (' + r.status + ')'), { status: r.status, body: j });
    return j;
  };
  const SC = () => (X.studio ||= { mode: 'quick', manifest: null, aspect: '16:9', seconds: 60, brief: '', template: '', tpl: { title: '', accent: 'orange', mindsets: ['BURST', 'STEADY'], ending: ['', ''] }, voice: '', captions: 'burn', music: '', projectId: null, film: null });
  const CAMS = ['static', 'push', 'pull', 'pan', 'zoom', 'vertical', 'track', 'parallax'];
  const sSecs = (m) => Math.round(m.scenes.reduce((a, x) => a + x.duration, 0));
  const sSave = async () => { const st = SC(); if (!st.manifest) return; try { const j = await sApi('/project', { manifest: st.manifest, id: st.projectId, mode: st.mode }); st.projectId = j.id; keep(); } catch (e) { /* a save that fails is shown the next time something else is asked */ } };
  async function sValidate() {
    const st = SC(); if (!st.manifest) return;
    const j = await sApi('/validate', { manifest: st.manifest, voice: st.voice });
    st.pics = j.pictures; st.errors = j.errors; st.warnings = j.warnings; st.voiceEst = j.voice; st.estimate = j.estimate; st.blockers = j.blockers;
    if (j.ok) st.manifest = j.manifest;
    return j;
  }
  function sThumb(img, i) {
    const st = SC(), sc = st.manifest.scenes[i], key = JSON.stringify([st.manifest.aspect, sc.render_configuration, sc.camera, sc.duration, sc.transition_in, sc.transition_out, sc.captions, sc.narration_text, st.manifest.characters]);
    if (sThumbs.has(key)) { img.src = sThumbs.get(key); return; }
    sApi('/preview', { manifest: st.manifest, scene: i }).then((j) => { sThumbs.set(key, j.image); if (img.isConnected) img.src = j.image; }).catch((e) => { img.alt = e.message; img.title = e.message; });
  }
  // an old project becomes a Studio project (nothing old is changed; pictures already paid for are reused)
  async function importToStudio(body) {
    const j = await sApi('/import', body), st = SC();
    st.manifest = j.manifest; st.aspect = j.manifest.aspect; st.template = ''; st.film = null; st.projectId = null; st.mode = 'full'; st.warnings = j.warnings || [];
    bookMode = 'studio'; await sValidate().catch(() => {}); await sSave(); keep(); draw();
    note(j.imported && j.imported.pictures ? j.imported.pictures + ' picture(s) you already paid for will be reused.' : 'Opened in the Studio.');
  }
  // the music follows the story's feeling: its words and title pick one of the moods the server offers (free, no request)
  function autoMood() {
    const st = SC(), moods = (sinfo && sinfo.moods) || [], text = ((st.brief || '') + ' ' + ((st.manifest && st.manifest.title) || '') + ' ' + (st.manifest ? st.manifest.scenes.map((x) => x.narration_text || '').join(' ') : '')).toLowerCase();
    const rules = [['suspense', /(mystery|fear|dark|danger|secret|horror|threat|trap|slip|fall)/], ['epic', /(victory|triumph|battle|climb|summit|win|champion|goal|fight|pull)/], ['funny', /(funny|joke|silly|laugh|comedy|prank)/], ['upbeat', /(hope|dream|happy|joy|grow|learn|success|celebrat|money|launch)/], ['chill', /(calm|morning|simple|habit|routine|relax|everyday|comfort)/], ['cinematic', /./]];
    for (const [m, re] of rules) if (re.test(text) && moods.includes(m)) return m;
    return moods.includes('cinematic') ? 'cinematic' : moods[0] || '';
  }
  function drawStudio(box) {
    clearTimeout(sTimer);
    if (qLabel) qLabel.hidden = true; // the page's own Quality select is not used here; film quality is part of the film
    const st = SC(), m = st.manifest, full = st.mode === 'full', info = sinfo || { templates: ['comfort', 'wall', 'climb'], accents: ['orange'], aspects: ['16:9', '9:16', '1:1'], voices: [], moods: [], gemini: true };
    const TN = { comfort: 'Comfort zone', wall: 'Two mindsets', climb: 'Ladder and slip', weight: 'The weight' };
    const K = 'fill="#0b0e1d"', L = 'stroke="#e8f1ff" stroke-width="2.5" stroke-linecap="round" fill="none"', G = 'stroke="#ffd54a" stroke-width="2.5" stroke-linecap="round" fill="none"';
    const man = (x, y, c = L) => `<circle cx="${x}" cy="${y}" r="5" ${c}/><path d="M${x} ${y + 5}v16M${x} ${y + 10}l-7 7M${x} ${y + 10}l7 7M${x} ${y + 21}l-6 11M${x} ${y + 21}l6 11" ${c}/>`;
    const TART = {
      comfort: `<rect width="160" height="90" ${K}/><ellipse cx="80" cy="50" rx="46" ry="30" ${G} stroke-dasharray="4 4"/>${man(80, 34)}<path d="M20 82h120" ${L} opacity=".4"/><path d="M134 40l12 0M142 34l6 6-6 6" ${G}/>`,
      wall: `<rect width="160" height="90" ${K}/><path d="M80 10v70" ${G}/>${man(46, 36)}${man(114, 36, G)}<path d="M20 82h120" ${L} opacity=".4"/>`,
      weight: `<rect width="160" height="90" ${K}/><path d="M96 4h22l-44 78h-22z" fill="#ff3b4a" opacity=".35"/><path d="M0 78l30-24 26 18 30-30 40 36z" fill="#2a2f55"/><rect x="14" y="52" width="26" height="26" rx="3" fill="#3b3d46"/><path d="M40 70Q52 74 60 62" ${L} stroke="#c8a77a"/>${man(66, 44, G)}<path d="M128 80V40" ${G}/><path d="M128 40h14v9h-14z" fill="#e8f1ff"/><path d="M0 82h160" ${L} opacity=".4"/>`,
      climb: `<rect width="160" height="90" ${K}/><path d="M104 8v76M128 8v76M104 22h24M104 40h24M104 58h24M104 76h24" ${L}/>${man(72, 40, G)}<path d="M20 82h120" ${L} opacity=".4"/>`,
    }, TSUB = { comfort: 'Leave the circle', wall: 'Two mindsets, one wall', climb: 'Climb, slip, climb again', weight: 'One pull, three ways to feel it' };
    const sceneRow = (sc, i) => {
      const r = sc.renderer_type.replace('_', ' ');
      return `<div class="xp-scene" data-i="${i}"><img class="xp-sthumb" alt="" width="160" height="90"><div class="xp-sbody"><p><b>${i + 1}</b> · ${r}${sc.renderer_type === 'procedural_stickman' ? ' · free' : ''} · ${sc.duration.toFixed(1)} s${sc.explanation_card ? ' · card' : ''}</p>
        ${full ? `<label>Text${m.narration.enabled ? ' the narrator says' : ' shown on screen'}<textarea data-f="text" rows="2" maxlength="700">${esc(sc.narration_text)}</textarea></label>
        <div class="quick"><label>Seconds<input data-f="dur" type="number" min="1.5" max="40" step="0.5" value="${sc.duration}"></label>
          <label>Camera<select data-f="cam">${CAMS.map((c) => `<option ${c === sc.camera.move ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label>Transition in<select data-f="tin">${['cut', 'fade'].map((c) => `<option ${c === sc.transition_in ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label>Transition out<select data-f="tout">${['cut', 'fade'].map((c) => `<option ${c === sc.transition_out ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label>Captions<select data-f="cap"><option value="1" ${sc.captions.on ? 'selected' : ''}>On</option><option value="0" ${sc.captions.on ? '' : 'selected'}>Off</option></select></label>
          <label>Drawn by<select disabled><option>${r}${sc.renderer_type === 'procedural_stickman' ? ' (free)' : ''}</option></select></label></div>
        <div class="actions"><button type="button" class="btn" data-a="dup">${icon('repeat')} Duplicate</button><button type="button" class="btn" data-a="del" ${m.scenes.length < 2 ? 'disabled' : ''}>${icon('trash')} Remove</button></div>`
        : `<p class="meta">${esc(sc.narration_text || sc.visual_description || '')}</p>`}</div></div>`;
    };
    if (!st.voiceSet && !st.voice && info.voices.length) st.voice = info.voices[0].id; // a narrator is chosen for you; pick Off for a silent film
    if (st.music === '' && !st.musicSet) st.music = 'auto';
    const film = st.film, making = film && film.status === 'running', done = film && film.status === 'done';
    const voiceOn = m && m.narration.enabled;
    box.innerHTML = `${looksHTML()}${subHTML()}
      <div class="xp-idea"><label><textarea id="stBrief" rows="6" style="height:170px" maxlength="24000" aria-label="Idea or script" placeholder="A topic, a story, or your own script. The Director plans stickman scenes from it.">${esc(st.brief)}</textarea></label><div id="xpMsg" class="meta" role="status"></div><button type="button" id="xpDice" aria-label="New idea" title="A new idea (a small paid text request every five taps)">${window.dice.markup()}</button></div>
      <div class="actions"><button type="button" class="btn primary" id="stWrite" title="Turns your idea into a full script you can edit">${icon('pen')} Write</button></div>
      <div class="quick"><label>Shape<select id="stAspect">${info.aspects.map((a) => `<option ${a === st.aspect ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        <label>Seconds<input id="stSecs" type="number" min="20" max="240" value="${st.seconds}"></label>
        <label class="wide">Narrator<select id="stVoice"><option value="">Off · silent, with sound effects</option>${info.voices.map((v) => `<option value="${esc(v.id)}" ${v.id === st.voice ? 'selected' : ''}>${esc(v.name)} (paid)</option>`).join('')}</select></label>
        <label class="wide">Music<select id="stMusic"><option value="auto" ${st.music === 'auto' ? 'selected' : ''}>Auto · matches the story's theme</option><option value="" ${st.music === '' ? 'selected' : ''}>None</option>${info.moods.map((v) => `<option ${v === st.music ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label></div></details>
      <div class="actions"><button type="button" class="btn primary" id="stPlan" ${m || st.brief.trim().split(/\s+/).length >= 25 ? '' : 'hidden'}>${icon('sparkles')} Plan the film</button></div>
      <p class="meta">${info.gemini ? 'The Director is Google Gemini, free tier, never OpenRouter.' : 'The Director needs GEMINI_API_KEY in .env. A ready-made animation below does not need it.'}</p>
      ${st.template ? `<div class="quick xp-tplfields"><label>Title<input id="tTitle" type="text" maxlength="24" value="${esc(st.tpl.title)}"></label><label>Colour<select id="tAccent">${info.accents.map((a) => `<option ${a === st.tpl.accent ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        ${st.template === 'wall' ? `<label>Left mindset<input id="tM0" type="text" maxlength="14" value="${esc(st.tpl.mindsets[0])}"></label><label>Right mindset<input id="tM1" type="text" maxlength="14" value="${esc(st.tpl.mindsets[1])}"></label>` : ''}
        <label>Ending, line 1<input id="tE0" type="text" maxlength="22" value="${esc(st.tpl.ending[0])}"></label><label>Ending, line 2<input id="tE1" type="text" maxlength="22" value="${esc(st.tpl.ending[1])}"></label></div>
        <p class="meta">Changing the wording rebuilds this animation's scenes from the template.</p><div class="actions"><button type="button" class="btn" id="tApply">Apply the wording</button></div>` : ''}
      <div id="stErr" class="err" role="alert">${esc(st.error || '')}</div>
      ${m ? `<div class="inline-confirm xp-confirm" role="group" aria-label="The film">
        <h3>${esc(m.title || 'Stickman film')}</h3>
        <dl class="cf-rows"><dt>Length</dt><dd>${Math.floor(sSecs(m) / 60)}:${String(sSecs(m) % 60).padStart(2, '0')}</dd><dt>Scenes</dt><dd>${m.scenes.length} · ${m.aspect}</dd><dt>Pictures</dt><dd>${st.pics && st.pics.total ? st.pics.total + ' · ' + st.pics.cached + ' already drawn · ' + st.pics.toBuy + ' to buy' + (st.pics.toBuy ? ' · about ' + S.money(st.pics.cost, 2) : '') : '0 · this film is free'}</dd><dt>Narrator</dt><dd>${voiceOn ? (st.voiceEst ? 'about ' + S.money(st.voiceEst.cost, 3) + ' · ' + st.voiceEst.chars + ' characters' : 'on') : 'off'}</dd></dl>
        ${(st.warnings || []).map((w) => `<p class="meta">${icon('alert')} ${esc(w)}</p>`).join('')}${(st.errors || []).map((w) => `<p class="err">${icon('alert')} ${esc(w)}</p>`).join('')}
        ${(st.blockers || []).length ? `<p class="err">${icon('alert')} Scene ${st.blockers[0].scene} cannot be made yet: ${esc(st.blockers[0].why)}.</p>` : ''}
        <div class="xp-scenes">${m.scenes.map(sceneRow).join('')}</div>
        ${making ? `<div class="xp-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.max(2, Math.round((film.progress || 0) * 100))}%"></i></div><p class="meta">${esc(film.step || 'Starting')}… You can leave this page; the film is also saved to History.</p>` : ''}
        ${done ? `<video class="xp-film" src="/api/stickman/${film.id}/final.mp4" poster="/api/stickman/${film.id}/thumb.jpg" controls playsinline preload="metadata" style="aspect-ratio:${m.aspect.replace(':', '/')};max-width:${m.aspect === '9:16' ? '320px' : '100%'}"></video>
          ${film.qc ? `<p class="meta">${icon(film.qc.status === 'passed' ? 'circle-check' : 'alert')} Film check · ${esc(film.qc.status)} · ${film.qc.score}/100${[...(film.qc.critical || []), ...(film.qc.warnings || [])].slice(0, 3).map((x) => '<br>' + esc(x.problem)).join('')}</p>` : ''}
          ${(film.scenes || []).length ? `<p class="meta">${film.scenes.filter((x) => x.cached).length} of ${film.scenes.length} scenes were already drawn and were not drawn again.</p>` : ''}` : ''}
        ${film && film.status === 'failed' ? `<p class="err">${icon('alert')} ${esc(film.error)}</p>` : ''}
        ${film && film.ask ? `<p class="meta">${esc(film.ask)}</p>` : ''}
        <div class="cf-act">${done ? `<a class="btn primary" href="/api/stickman/${film.id}/final.mp4?download=1" download>${icon('save')} Download</a>${full ? '' : `<button type="button" class="btn" data-mode="full">Edit the scenes</button>`}` : ''}
          ${making ? '' : `<button type="button" class="btn ${done ? '' : 'primary'}" id="stMake">${icon('clapper')} ${film && film.ask ? 'Accept' : voiceOn ? 'Make the film' : 'Make the film (free)'}</button>`}</div>
      </div>` : ''}`;
    wireLooks(box); wireSub(box); foldOptions(box); // the same Options bar as the other looks
    box.querySelectorAll('#stMake').forEach((b) => { if (film && film.ask) b.title = film.ask; });
    box.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { st.mode = b.dataset.mode; keep(); sSave(); draw(); });
    const bind = (id, fn) => { const el = $(id); if (el) el.onchange = el.oninput = fn; };
    bind('stBrief', (e) => { st.brief = e.target.value; keep(); });
    $('xpDice').onclick = async (e) => {
      const d = e.currentTarget; if (d.disabled) return;
      window.dice.start(d); const rolled = Date.now();
      try {
        switchTo('book');
        if (!ideas.length) { d.disabled = true; note('Thinking of new ideas…'); const j = await api('/idea', { avoid: shown.slice(-40), look: 'book', text: $('stBrief').value }); ideas = Array.isArray(j.ideas) ? j.ideas : []; if (!ideas.length) throw new Error('No new ideas came back. Tap the dice again.'); note(''); }
        const t = ideas.shift(); shown = [...shown, t].slice(-150); try { localStorage.setItem(DICE_KEY + 'book', JSON.stringify(shown)); } catch {} st.brief = t; $('stBrief').value = t; keep();
      } catch (err) { note(err.message, true); } finally { d.disabled = false; setTimeout(() => window.dice.stop(d), Math.max(0, 700 - (Date.now() - rolled))); }
    };
    bind('stAspect', (e) => { st.aspect = e.target.value; keep(); if (st.manifest && st.template) rebuildTemplate(); else if (st.manifest) { st.manifest.aspect = st.aspect; st.film = null; sValidate().then(draw); } });
    bind('stSecs', (e) => { st.seconds = Math.max(20, Math.min(240, +e.target.value || 60)); keep(); });
    bind('stVoice', async (e) => { st.voice = e.target.value; st.voiceSet = true; if (st.manifest) { st.manifest.narration.enabled = !!st.voice; st.manifest.audio.mode = st.voice ? 'both' : 'effects'; st.film = null; await sValidate(); sSave(); draw(); } keep(); });
    bind('stMusic', (e) => { st.music = e.target.value; st.musicSet = true; keep(); });
    if ($('stOpen')) $('stOpen').onchange = async (e) => { if (!e.target.value) return; try { const j = await sApi('/project/' + e.target.value, undefined, 'GET'); st.manifest = j.manifest; st.projectId = j.id; st.mode = j.mode || st.mode; st.aspect = j.manifest.aspect; st.voice = j.manifest.narration.enabled ? st.voice : ''; st.film = null; st.template = ''; await sValidate(); keep(); draw(); } catch (err) { st.error = err.message; draw(); } };
    async function setManifest(mf, extra = {}) { st.manifest = mf; st.film = null; st.error = ''; Object.assign(st, extra); await sValidate().catch(() => {}); await sSave(); keep(); draw(); }
    async function rebuildTemplate() {
      st.tpl = { title: ($('tTitle') || {}).value ?? st.tpl.title, accent: ($('tAccent') || {}).value ?? st.tpl.accent, mindsets: [($('tM0') || {}).value ?? st.tpl.mindsets[0], ($('tM1') || {}).value ?? st.tpl.mindsets[1]], ending: [($('tE0') || {}).value ?? st.tpl.ending[0], ($('tE1') || {}).value ?? st.tpl.ending[1]].filter((x) => x !== undefined) };
      const j = await sApi('/template', { template: st.template, aspect: st.aspect, title: st.tpl.title, accent: st.tpl.accent, mindsets: st.tpl.mindsets, ending: st.tpl.ending.filter(Boolean) });
      if (!st.tpl.title) st.tpl.title = j.manifest.title;
      if (!st.tpl.ending.filter(Boolean).length) { const banners = []; j.manifest.scenes.forEach((s) => (s.render_configuration.environment ? s.render_configuration.environment.items : []).forEach((it) => { if (it.type === 'banner' && it.text !== j.manifest.title) banners.push(it.text); })); st.tpl.ending = banners.slice(-2).reverse(); }
      await setManifest(j.manifest);
    }
    box.querySelectorAll('[data-tpl]').forEach((b) => b.onclick = () => during(b, 'Building…', async () => { st.template = b.dataset.tpl; st.tpl = { title: '', accent: st.tpl.accent || 'orange', mindsets: ['BURST', 'STEADY'], ending: [] }; await rebuildTemplate(); }));
    if ($('tApply')) $('tApply').onclick = (ev) => during(ev.currentTarget, 'Building…', rebuildTemplate);
    const grow = () => { const t = $('stBrief'); if (!t) return; t.style.height = '170px'; t.style.height = Math.max(170, Math.min(t.scrollHeight + 4, 460)) + 'px'; }; // a written script gets room, like the other looks
    $('stBrief').addEventListener('input', grow); grow();
    const ready = () => { const b = $('stPlan'); if (b) b.hidden = !(m || st.brief.trim().split(/\s+/).length >= 25); };
    $('stBrief').addEventListener('input', ready);
    window.vdEta && (vdEta.tag($('stWrite'), 'write', () => +st.seconds || 120), vdEta.tag($('xpDice'), 'dice'));
    $('stWrite').onclick = (ev) => during(ev.currentTarget, 'Writing…', async () => {
      const idea = st.brief.trim(); if (!idea) throw new Error('Enter a story or pick a topic first.');
      const j = await api('/script', { idea, seconds: Math.max(20, Math.min(240, +st.seconds || 120)), look: 'book', story: false, research: true }); // written to the chosen length
      st.brief = j.script; $('stBrief').value = j.script; grow(); keep(); sSave(); ready(); if (j.notes && j.notes.length) note(j.notes.join(' '));
    });
    $('stPlan').onclick = (ev) => during(ev.currentTarget, 'Planning…', async () => {
      if (st.brief.trim().length < 20) throw new Error('Write a longer idea or script first (at least a sentence).');
      const j = await sApi('/plan', { brief: st.brief, aspect: st.aspect, seconds: st.seconds, narration: !!st.voice, approach: 'procedural' });
      st.template = ''; const mf = j.manifest; if (st.voice) { mf.narration.enabled = true; mf.audio.mode = 'both'; }
      await setManifest(mf, { warnings: j.warnings });
    });
    // the scenes: previews for all of them, and (in the Full Story Studio) edits that apply to the same manifest
    box.querySelectorAll('.xp-scene').forEach((row) => {
      const i = +row.dataset.i; sThumb(row.querySelector('img'), i);
      const edit = (fn) => async (e) => { fn(st.manifest.scenes[i], e.target); st.film = null; sThumbs.clear(); try { await sValidate(); } catch (err) { st.error = err.message; } await sSave(); keep(); draw(); };
      const f = (n) => row.querySelector(`[data-f=${n}]`);
      if (f('text')) f('text').onchange = edit((s, t) => { s.narration_text = t.value; });
      if (f('dur')) f('dur').onchange = edit((s, t) => { s.duration = Math.max(1.5, Math.min(40, +t.value || s.duration)); });
      if (f('cam')) f('cam').onchange = edit((s, t) => { s.camera.move = t.value; });
      if (f('tin')) f('tin').onchange = edit((s, t) => { s.transition_in = t.value; });
      if (f('tout')) f('tout').onchange = edit((s, t) => { s.transition_out = t.value; });
      if (f('cap')) f('cap').onchange = edit((s, t) => { s.captions.on = t.value === '1'; });
      const a = (n) => row.querySelector(`[data-a=${n}]`);
      if (a('dup')) a('dup').onclick = edit(() => { const c = JSON.parse(JSON.stringify(st.manifest.scenes[i])); c.scene_id = c.scene_id + '-copy' + (st.manifest.scenes.length + 1); st.manifest.scenes.splice(i + 1, 0, c); });
      if (a('del')) a('del').onclick = edit(() => { st.manifest.scenes.splice(i, 1); });
    });
    const poll = (id) => sApi('/' + id, undefined, 'GET').then((j) => { st.film = { ...(st.film || {}), ...j, id }; if (j.status === 'running') { const bar = document.querySelector('#stFilmPanel .xp-prog i'), msg = document.querySelector('#stFilmPanel .xp-prog + .meta'); if (bar) bar.style.width = Math.max(2, Math.round((j.progress || 0) * 100)) + '%'; if (msg) msg.textContent = (j.step || 'Working') + '… You can leave this page; the film is also saved to History.'; sTimer = setTimeout(() => poll(id), 2000); } else { keep(); draw(); } }).catch(() => { sTimer = setTimeout(() => poll(id), 5000); });
    if ($('stMake')) $('stMake').onclick = (ev) => during(ev.currentTarget, 'Starting…', async () => {
      const accept = !!(st.film && st.film.ask), pics = accept && st.film.pics ? st.film.pics : 0;
      try {
        const j = await sApi('/render', { manifest: st.manifest, audio: { voice: st.voice, music: st.music === 'auto' ? autoMood() : st.music, captions: st.captions, accept, pictures: pics }, reuse: st.film && st.film.id });
        st.film = { id: j.id, status: 'running', progress: 0, step: 'Starting' }; keep(); draw(); poll(j.id);
      } catch (e) {
        if (e.status === 402 && e.body && (e.body.estimate || e.body.pictures)) { st.film = { ask: e.message, pics: e.body.pictures ? e.body.pictures.toBuy : 0 }; draw(); return; }
        throw e;
      }
    });
    // the film is its own panel under the idea, not a frame inside it
    { const out = box.querySelector(':scope > .xp-confirm'); let fp = document.getElementById('stFilmPanel');
      if (out) { if (!fp) { fp = document.createElement('div'); fp.id = 'stFilmPanel'; fp.className = 'panel'; (box.closest('#scriptPanel') || box.parentElement).after(fp); } fp.replaceChildren(out); }
      else if (fp) fp.remove(); }
    if (making) poll(film.id);
    if (!sinfo) sApi('', undefined, 'GET').then((j) => { sinfo = j; if (bookMode === 'studio' && isBook() && !m) draw(); }).catch(() => {});
    if (!st.projects) sApi('/projects', undefined, 'GET').then((j) => { st.projects = j.projects; if (j.projects.length && bookMode === 'studio' && isBook()) draw(); }).catch(() => { st.projects = []; });
  }
  function draw() {
    const box = $('xp'); if (!box) return;
    if (!(isBook() && bookMode === 'studio')) { const fp = document.getElementById('stFilmPanel'); if (fp) fp.remove(); }
    if (isBook() && bookMode === 'ink') return drawInk(box);
    if (isBook() && bookMode === 'studio') return drawStudio(box);
    const o = X.opts, voices = [...$('ttsVoice').options].map((v) => v.value);
    const map = isFilm();
    box.innerHTML = `${looksHTML()}${subHTML()}
      <div class="xp-idea"><label><textarea id="xpIdeaText" rows="6" maxlength="24000" style="height:170px" aria-label="Story idea or script" placeholder="A topic, a question, or your own full script… Write turns it into the script, right here."></textarea></label><div id="xpMsg" class="meta" role="status"></div><button type="button" id="xpDice" aria-label="New idea" title="A new idea (a small paid text request every five taps)">${window.dice.markup()}</button></div>
      <div class="actions"><button type="button" class="btn primary" id="xpWrite">${icon('pen')} Write</button></div>
      <div class="quick">
        ${o.look === 'archive' ? `<label>Style<select id="xpArcStyle"><option value="archive">Archive</option><option value="doc">Documentary</option><option value="vox">Vox map style</option></select></label>` : ''}
        <label>Seconds<input id="xpSecs" type="number" min="20" max="${isBook() ? 240 : map ? 90 : 120}" value="${o.seconds}"></label>
        ${isBook() ? `<label>Style<select id="xpBookStyle">${Object.entries(bookInfo?.styles || { stick: { label: 'Stickman' } }).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label><label>Picture shape<select id="xpBookAspect"><option value="16:9">Wide 16:9</option><option value="9:16">Tall 9:16</option></select></label><label>Explanation cards<select id="xpBookCards"><option value="1">On</option><option value="0">Off</option></select></label><label>Story mode<select id="xpBookStory"><option value="0">Off</option><option value="1">On</option></select></label>` : ''}
        ${map ? `<label>Narrator<select id="xpMapVoice">${(mapInfo?.voices || ['george']).map((v) => `<option value="${v}">${cap1(v)}</option>`).join('')}</select></label>` : ''}
        <label class="xp-clipsonly">Narrator<select id="xpVoice">${voices.map((v) => `<option ${v === $('ttsVoice').value ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label>Shots per clip<select id="xpCut"><option value="2">2 shots</option><option value="1">1 shot</option><option value="3">3 shots</option></select></label>
        <label>Visual direction<select id="xpDir">${Object.entries(info?.directions || { balanced: 'Balanced' }).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Sound<select id="xpSound">${Object.entries(info?.sounds || { quiet: 'Quiet' }).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
        <label>Captions<select id="xpCaps"><option value="phrase">Phrases</option><option value="short">1–2 words</option><option value="off">Off</option></select></label>
        <label>Frame rate<select id="xpFps"><option value="30">30 fps</option><option value="24">24 fps</option></select></label>
        <label>Quality and export<select id="xpQual"></select></label>
      </div>
      ${isMap() ? '<div id="xpMapOpts" class="xp-mapopts"></div>' : ''}
      <div class="quick" id="xpQ"><span hidden><select id="xpSize"><option value="1920">1080p</option><option value="1280">720p</option></select></span></div>
      <div id="xpScript"></div>
      <div id="xpPlan"></div><div id="xpGfx"></div>`;
    $('xpCut').value = String(o.shotsPerClip); $('xpSound').value = o.sound; $('xpDir').value = o.direction; $('xpCaps').value = o.captions; $('xpSize').value = String(o.height); $('xpFps').value = String(o.fps);
    wireLooks(box); wireSub(box);
    if ($('xpMapOpts')) drawMapOpts();
    if ($('xpMapVoice')) { $('xpMapVoice').value = o.mapVoice || 'george'; $('xpMapVoice').onchange = (e) => { o.mapVoice = e.target.value; keep(); isBook() ? drawBook() : drawMap(); }; }
    if ($('xpArcStyle')) { $('xpArcStyle').value = o.archiveStyle || 'archive'; $('xpArcStyle').onchange = (e) => { o.archiveStyle = e.target.value; if (X.map && !X.map.id) X.map = null; X.scriptOk = false; ideas = []; keep(); draw(); }; }
    if ($('xpBookStyle')) { $('xpBookStyle').value = o.bookStyle || 'stick'; $('xpBookStyle').onchange = (e) => { o.bookStyle = e.target.value; if (X.map && !X.map.id) { X.map = null; X.scriptOk = false; } keep(); draw(); }; }
    if ($('xpBookStory')) { $('xpBookStory').value = o.bookStory ? '1' : '0'; $('xpBookStory').onchange = (e) => { o.bookStory = e.target.value === '1'; if (X.map && !X.map.id) { X.map = null; X.scriptOk = false; } keep(); draw(); }; }
    if ($('xpBookCards')) { $('xpBookCards').value = o.bookCards === false ? '0' : '1'; $('xpBookCards').onchange = (e) => { o.bookCards = e.target.value === '1'; if (X.map && !X.map.id) { X.map = null; X.scriptOk = false; } keep(); draw(); }; }
    if ($('xpBookAspect')) { $('xpBookAspect').value = o.bookAspect || '16:9'; $('xpBookAspect').onchange = (e) => { o.bookAspect = e.target.value; if (X.map && !X.map.id) { X.map = null; X.scriptOk = false; } keep(); draw(); }; }
    if (qLabel) { qLabel.hidden = true; $('xpQ').append(qLabel); } // the original Quality select stays (the page reads it) but one list below sets it and the export size
    {
      const names = { auto: 'Auto (Recommended)', budget: 'Budget', talk: 'Low cost talking', balanced: 'Balanced', best: 'Best', custom: 'The look’s own models' };
      const have = [...$('preset').options].map((x) => x.value).filter((v) => names[v]);
      $('xpQual').innerHTML = have.map((v) => `<optgroup label="${esc(names[v])}"><option value="${v}|1920">${esc(names[v])} · 1080p</option><option value="${v}|1280">${esc(names[v])} · 720p</option></optgroup>`).join('');
      const sync = () => { $('xpQual').value = `${$('preset').value}|${o.height}`; };
      $('xpQual').onchange = (e) => { const [q, h] = e.target.value.split('|'); $('preset').value = q; $('preset').dispatchEvent(new Event('change')); $('xpSize').value = h; $('xpSize').dispatchEvent(new Event('change')); };
      sync();
    }
    const put = (t) => { $('xpIdeaText').value = t; $('script').value = t; $('script').dispatchEvent(new Event('input')); };
    $('xpIdeaText').value = $('script').value;
    $('xpIdeaText').oninput = (e) => { $('script').value = e.target.value; $('script').dispatchEvent(new Event('input')); };
    $('xpDice').onclick = async (e) => {
      const b = e.currentTarget; if (b.disabled) return;
      window.dice.start(b); const rolled = Date.now(); // the dice rolls while it thinks, and at least one full roll on every tap
      try {
        switchTo(o.look);
        // the idea box's own words go with the request, so the dice stays on that subject; ideas already handed out are remembered between visits
        if (!ideas.length) { b.disabled = true; note('Thinking of new ideas…'); const j = await api('/idea', { avoid: shown.slice(-40), look: o.look, archiveStyle: o.archiveStyle, text: $('xpIdeaText').value, seconds: o.seconds }); ideas = Array.isArray(j.ideas) ? j.ideas : []; if (!ideas.length) throw new Error('No new ideas came back. Tap the dice again.'); note(''); }
        const t = ideas.shift(); shown = [...shown, t].slice(-150); try { localStorage.setItem(DICE_KEY + o.look, JSON.stringify(shown)); } catch {} put(t);
      } catch (err) { note(err.message, true); } finally { b.disabled = false; setTimeout(() => window.dice.stop(b), Math.max(0, 700 - (Date.now() - rolled))); }
    };
    const bind = (id, key, read) => { $(id).onchange = (e) => { o[key] = read(e.target); keep(); }; };
    bind('xpSecs', 'seconds', (t) => Math.max(20, Math.min(isBook() ? 240 : isMap() || isArchive() || isDoc() ? 90 : 120, +t.value || 65)));
    bind('xpCut', 'shotsPerClip', (t) => +t.value); bind('xpSound', 'sound', (t) => t.value); bind('xpDir', 'direction', (t) => t.value); bind('xpCaps', 'captions', (t) => t.value); bind('xpSize', 'height', (t) => +t.value); bind('xpFps', 'fps', (t) => +t.value);
    $('xpVoice').onchange = (e) => { $('ttsVoice').value = e.target.value; $('ttsVoice').dispatchEvent(new Event('change')); };
    window.vdEta && (vdEta.tag($('xpWrite'), 'write', () => +(($('xpSecs') || {}).value) || 60), vdEta.tag($('xpDice'), 'dice'));
    $('xpWrite').onclick = (e) => during(e.currentTarget, 'Writing…', write);
    drawScript(); drawPlan();
  }

  let typeIn = false;
  async function write() {
    const idea = ($('xpIdeaText') ? $('xpIdeaText').value : $('script').value).trim();
    if (!idea) throw new Error('Enter a story or pick a topic first.');
    const j = await api('/script', { idea, ...X.opts, research: true, story: isBook() && X.opts.bookStory === true }); // the web search always finds the sources; the user can still tick a claim as checked
    X = { ...blank(), opts: { ...X.opts, sound: j.sound || X.opts.sound }, idea, draft: j };
    typeIn = true; // the new script is written out on screen, like someone typing it
    keep(); draw();
  }

  // ---------------- the Map documentary look: same idea and sourced script, then one map film, no video models ----------------
  const isMap = () => X.opts.look === 'map', isBook = () => X.opts.look === 'book', isArchive = () => X.opts.look === 'archive' && X.opts.archiveStyle !== 'doc', isDoc = () => X.opts.look === 'archive' && X.opts.archiveStyle === 'doc', isVox = () => X.opts.look === 'archive' && X.opts.archiveStyle === 'vox', isFilm = () => isMap() || isBook() || isArchive() || isDoc();
  const filmApi = () => (isBook() ? '/api/illus' : isDoc() ? '/api/documentary' : isArchive() ? '/api/archive' : '/api/mapdoc');
  const mapApi = async (path, body) => {
    const r = await fetch(filmApi() + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed (' + r.status + ')'), { status: r.status });
    if (body) window.dispatchEvent(new Event('spend-changed'));
    return j;
  };
  const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  let bookInfo = null, mapInfo = null, archiveInfo = null, docInfo = null, mapTimer = null, mapState = null; // what the server says about the film being drawn
  // The dice: an inline die whose pips change while it tumbles (hop, spin, landing squash), and lands on a new face.
  // Only transform and opacity move; with reduced motion it does not tumble, it just dims while it thinks.
  window.dice = window.dice || (() => {
    const POS = [[8, 8], [16, 8], [8, 12], [12, 12], [16, 12], [8, 16], [16, 16]];
    const FACES = [[3], [0, 6], [0, 3, 6], [0, 1, 5, 6], [0, 1, 3, 5, 6], [0, 1, 2, 4, 5, 6]];
    const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const show = (btn, f) => { btn.querySelectorAll('.die circle').forEach((c, i) => { c.style.opacity = FACES[f].includes(i) ? 1 : 0; }); btn.dataset.face = f; };
    const pick = (btn) => { let f; do { f = Math.floor(Math.random() * 6); } while (f === +btn.dataset.face); return f; };
    return {
      markup: () => `<svg class="ic die" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/>${POS.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="1.5" fill="currentColor" style="opacity:${FACES[4].includes(i) ? 1 : 0}"/>`).join('')}</svg>`,
      start(btn) { clearInterval(btn.__dt); btn.classList.remove('landed'); btn.classList.add('rolling'); if (!calm()) btn.__dt = setInterval(() => show(btn, pick(btn)), 90); },
      stop(btn) { clearInterval(btn.__dt); show(btn, pick(btn)); btn.classList.remove('rolling'); if (!calm()) { btn.classList.add('landed'); setTimeout(() => btn.classList.remove('landed'), 320); } },
    };
  })();
  // each look shows a small drawing of the film it makes
  const ART = {
    guide3d: '<defs><linearGradient id="g-g3d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c38b"/><stop offset=".6" stop-color="#c9855a"/><stop offset="1" stop-color="#5a3a2c"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-g3d)"/><circle cx="120" cy="24" r="10" fill="#fff1c9" opacity=".95"/><path d="M0 62C30 40 60 56 92 44S140 52 160 58V90H0Z" fill="#a8643f"/><path d="M0 76C40 60 80 78 124 64S150 70 160 70V90H0Z" fill="#6b3f2b"/><g transform="translate(58 50)" fill="#1a0f0b"><path d="M0 12 8 4 24 4 30 0 34 6 30 8 28 14 26 22 24 14 14 14 12 22 10 14 4 22Z"/><circle cx="16" cy="-3" r="3"/></g><path d="M14 20h18M14 27h26" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round"/><path d="M120 56l4-4 4 4-4 4z" fill="#00e5ff" opacity=".9"/>',
    clips: '<defs><linearGradient id="g-clips" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16103a"/><stop offset="1" stop-color="#0b0e1d"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-clips)"/><circle cx="122" cy="27" r="13" fill="#ffd54a"/><circle cx="122" cy="27" r="19" fill="#ffd54a" opacity=".12"/><path d="M0 60 30 34 58 54 90 26 126 56 160 40V90H0Z" fill="#3a2f86"/><path d="M0 70 28 52 62 68 100 46 160 66V90H0Z" fill="#2a2266"/><path d="M0 80 40 66 84 78 126 62 160 74V90H0Z" fill="#0b0e1d"/><path d="M10 22h16M18 30h22M134 70h18M126 78h28" stroke="#00e5ff" stroke-width="1.6" stroke-linecap="round" opacity=".7"/><g transform="translate(24 52)"><circle cx="0" cy="-12" r="5" fill="#05070f"/><path d="M-8 18c0-16 3-23 8-23s8 7 8 23Z" fill="#05070f"/></g>',
    film: '<defs><linearGradient id="g-film" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a0f33"/><stop offset="1" stop-color="#0b0e1d"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-film)"/><rect x="0" y="10" width="160" height="70" fill="#1b1750"/><circle cx="108" cy="32" r="12" fill="#ff2d95" opacity=".85"/><path d="M0 62 36 44 70 58 110 40 160 56V80H0Z" fill="#2a2266"/><rect y="0" width="160" height="10" fill="#05070f"/><rect y="80" width="160" height="10" fill="#05070f"/><g fill="#1b1750"><rect x="8" y="3" width="8" height="4"/><rect x="28" y="3" width="8" height="4"/><rect x="48" y="3" width="8" height="4"/><rect x="68" y="3" width="8" height="4"/><rect x="88" y="3" width="8" height="4"/><rect x="108" y="3" width="8" height="4"/><rect x="128" y="3" width="8" height="4"/><rect x="8" y="83" width="8" height="4"/><rect x="28" y="83" width="8" height="4"/><rect x="48" y="83" width="8" height="4"/><rect x="68" y="83" width="8" height="4"/><rect x="88" y="83" width="8" height="4"/><rect x="108" y="83" width="8" height="4"/><rect x="128" y="83" width="8" height="4"/></g><circle cx="50" cy="46" r="15" fill="#00e5ff" opacity=".16"/><path d="M45 38v16l14-8z" fill="#00e5ff"/>',
    map: '<defs><linearGradient id="g-map" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0e1c33"/><stop offset="1" stop-color="#0b0e1d"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-map)"/><path d="M0 22.5H160M0 45H160M0 67.5H160M40 0V90M80 0V90M120 0V90" stroke="#ffffff" stroke-opacity=".05"/><path d="M6 30 22 18 44 22 52 38 40 54 18 58Z" fill="#12315a" stroke="#00e5ff" stroke-opacity=".7" stroke-width="1.5"/><path d="M80 14 112 10 128 26 120 44 94 48 84 32Z" fill="#12315a" stroke="#00e5ff" stroke-opacity=".7" stroke-width="1.5"/><path d="M96 58 126 54 150 66 140 82 108 80Z" fill="#12315a" stroke="#00e5ff" stroke-opacity=".7" stroke-width="1.5"/><path d="M34 40C56 20 70 64 100 34S124 60 132 68" fill="none" stroke="#ffd54a" stroke-width="2.4" stroke-dasharray="5 4" stroke-linecap="round"/><circle cx="34" cy="40" r="4" fill="#00e5ff"/><g transform="translate(132 62)"><path d="M0 14C-9 2-9-8 0-8S9 2 0 14Z" fill="#ff2d95"/><circle cx="0" cy="-2" r="3" fill="#0b0e1d"/></g>',
    book: '<defs><linearGradient id="g-book" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#12162e"/><stop offset="1" stop-color="#0b0e1d"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-book)"/><rect x="10" y="10" width="140" height="70" fill="#f1ede2" opacity=".07" stroke="#f1ede2" stroke-opacity=".5" stroke-width="1.6"/><g fill="none" stroke="#f1ede2" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><circle cx="58" cy="30" r="8"/><path d="M58 38v18M58 44l-11 8M58 44l12 6M58 56l-9 15M58 56l10 15"/></g><path d="M96 70h40M104 60h24" stroke="#ffd54a" stroke-width="3" stroke-linecap="round"/><path d="M104 36c6-8 14-8 20 0M110 44c4-4 10-4 14 0" fill="none" stroke="#00e5ff" stroke-width="2.4" stroke-linecap="round"/><path d="M20 75h120" stroke="#f1ede2" stroke-opacity=".3" stroke-width="2"/>',
    archive: '<defs><linearGradient id="g-arc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b241d"/><stop offset="1" stop-color="#14100d"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-arc)"/><g transform="rotate(-4 80 45)"><rect x="46" y="8" width="68" height="76" fill="#d9bd8a" stroke="#5a4630" stroke-width="1.5"/><rect x="51" y="13" width="58" height="66" fill="none" stroke="#3a2c20" stroke-width="1"/><path d="M57 28h34M57 36h22" stroke="#3a2c20" stroke-width="4" stroke-linecap="round"/><ellipse cx="80" cy="55" rx="20" ry="7" fill="none" stroke="#3a2c20"/><ellipse cx="80" cy="55" rx="11" ry="3.5" fill="none" stroke="#3a2c20"/><rect x="58" y="64" width="30" height="8" fill="#b8861f"/><rect x="92" y="18" width="14" height="8" fill="none" stroke="#b1362b" stroke-width="1.4"/></g><circle cx="110" cy="14" r="3" fill="#3b6fb0"/>',
    estudio: '<defs><linearGradient id="g-est" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1a30"/><stop offset="1" stop-color="#0b0e1d"/></linearGradient></defs><rect width="160" height="90" fill="url(#g-est)"/><path d="M0 22.5H160M0 45H160M0 67.5H160M40 0V90M80 0V90M120 0V90" stroke="#ffffff" stroke-opacity=".05"/><path d="M16 74H146" stroke="#f1ede2" stroke-opacity=".4" stroke-width="2"/><rect x="24" y="52" width="16" height="22" fill="#00e5ff" opacity=".85"/><rect x="48" y="38" width="16" height="36" fill="#00e5ff" opacity=".85"/><rect x="72" y="46" width="16" height="28" fill="#00e5ff" opacity=".85"/><rect x="96" y="26" width="16" height="48" fill="#ffd54a"/><path d="M20 44 46 30 72 36 104 16 142 24" fill="none" stroke="#ff2d95" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="104" cy="16" r="3.5" fill="#ff2d95"/><circle cx="142" cy="24" r="3.5" fill="#ff2d95"/>',
  };
  // Normal theme: softer, scenic drawings (same keys); Neon keeps the HUD drawings above
  const ART_NORMAL = window.VD0_ART_NORMAL || {};

  const isNormalUi = () => { try { return localStorage.getItem('uiTheme') !== 'neon'; } catch { return true; } }; // read straight from storage: this file can run before app.js sets the page's theme
  const artFor = (k) => (isNormalUi() && ART_NORMAL[k]) || ART[k];
  // the theme was switched in Settings: redraw the pictures on the cards that are already on screen
  window.addEventListener('ui-theme-changed', () => document.querySelectorAll('.xp-looks button[data-look]').forEach((b) => { const t = b.querySelector('.xp-thumb'); if (t) t.innerHTML = artFor(b.dataset.look); }));
  // two looks show at a time; sliding moves one card, taking one out and bringing the next in
  const looksHTML = (cur = X.opts.look || 'clips') => `<div class="xp-lookwrap"><div class="xp-looks" role="radiogroup" aria-label="Look">${[['film', 'AI film', 'Story mode'], ['guide3d', '3D guide', '3D animation first'], ['clips', '2.5D clips', 'AI video'], ['map', 'Map film', 'Documentary'], ['archive', 'Archive film', 'Paper or footage'], ['estudio', 'Explainer Studio', 'Charts and maps · free']].map(([k, name, sub]) =>
    `<button type="button" role="radio" aria-checked="${cur === k}" data-look="${k}"><svg class="xp-thumb" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${artFor(k)}</svg><i class="xp-tick">${icon('circle-check')}</i><b>${name}</b><small>${sub}</small></button>`).join('')}</div></div>`;
  const setLook = (k) => { X.opts.look = k; ideas = []; X.map = null; X.scriptOk = false; if (isMap() || isArchive() || isDoc()) X.opts.seconds = Math.min(90, X.opts.seconds); if (isBook() && X.opts.seconds < 90) X.opts.seconds = 120; bookMode = 'studio'; };
  // the chosen look shows, with the one before it
  // the picker is rebuilt on every redraw: keep its scroll place (centre the chosen card only when the look changed), so it never jumps
  let lookLeft = null, lookFor = null;
  // the row slides from where it was to the chosen look (a new page starts from where the last page's row was)
  const slideLooks = (strip, from, to) => {
    const snap = strip.style.scrollSnapType, beh = strip.style.scrollBehavior; strip.style.scrollSnapType = 'none'; strip.style.scrollBehavior = 'auto';
    // wait for the page to finish fading in, then glide (slow in, slow out) so the move is seen instead of looking like a jump
    const D = 650; let t0 = 0;
    const ease = (u) => (u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
    const step = (now) => { if (!t0) t0 = now; const u = Math.min(1, (now - t0) / D); strip.scrollLeft = from + (to - from) * ease(u); if (u < 1 && strip.isConnected) requestAnimationFrame(step); else { strip.scrollLeft = to; strip.style.scrollSnapType = snap; strip.style.scrollBehavior = beh; } };
    setTimeout(() => requestAnimationFrame(step), 180);
  };
  // this page was already loaded and is being shown again: its row starts where the page you left had it, then slides to its own chosen card
  function resumeLooks() {
    let from = null; try { const v = sessionStorage.getItem('vd0LookLeft'); sessionStorage.removeItem('vd0LookLeft'); if (v != null) from = +v; } catch (e) { /* no storage */ }
    const strip = document.querySelector('.xp-looks'), on = strip && strip.querySelector('[aria-checked=true]'); if (!strip || !on || from == null) return;
    const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const to = Math.min(strip.scrollWidth - strip.clientWidth, Math.max(0, on.offsetLeft - strip.firstElementChild.offsetLeft - (parseFloat(getComputedStyle(strip).getPropertyValue('--peek')) || 0)));
    lookLeft = to; lookFor = on.dataset.look;
    if (calm || Math.abs(from - to) <= 2) { strip.scrollLeft = to; return; }
    strip.scrollLeft = from; slideLooks(strip, from, to);
  }
  const showChosen = (box) => {
    const strip = box.querySelector('.xp-looks'), on = strip && strip.querySelector('[aria-checked=true]'); if (!strip) return;
    const cur = on ? on.dataset.look : null;
    const to = on ? Math.min(strip.scrollWidth - strip.clientWidth, Math.max(0, on.offsetLeft - strip.firstElementChild.offsetLeft - (parseFloat(getComputedStyle(strip).getPropertyValue("--peek")) || 0))) : 0;
    let from = lookLeft; if (from == null) { try { const v = sessionStorage.getItem('vd0LookLeft'); sessionStorage.removeItem('vd0LookLeft'); if (v != null) from = +v; } catch (e) { /* no storage */ } }
    const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (lookLeft != null && lookFor === cur) strip.scrollLeft = lookLeft;
    else if (from != null && Math.abs(from - to) > 2 && !calm) { strip.scrollLeft = from; lookLeft = to; slideLooks(strip, from, to); }
    else { strip.scrollLeft = to; lookLeft = to; }
    lookFor = cur;
    strip.addEventListener('scroll', () => { lookLeft = strip.scrollLeft; }, { passive: true });
  };
  // another look is another page: swap to it inside the shell (already loaded, no reload, no blank screen); a plain page load only when there is no shell
  function goTo(url) { try { const l = document.querySelector('.xp-looks'); if (l) sessionStorage.setItem('vd0LookLeft', String(l.scrollLeft)); } catch (e) { /* no storage */ } try { const sh = window.parent !== window && window.parent.__shell; if (sh && sh.go && sh.go(url)) return; } catch (e) { /* no shell */ } location.href = url; }
  // a small bounce, on the first open of the day only: the row slides a little to the left and springs back, showing there are more looks to the right
  let nudged = false, nudging = false;
  const today = () => new Date().toDateString();
  const nudgedToday = () => { try { return localStorage.getItem('vd0LookNudge') === today(); } catch (e) { return false; } };
  // the shell loads pages ahead of time, out of sight: a page nobody is looking at must not use up today's bounce
  const onScreen = () => { try { const f = window.frameElement; if (!f) return true; const c = f.ownerDocument.defaultView.getComputedStyle(f); return c.display !== 'none' && c.visibility !== 'hidden' && +c.opacity > 0.5 && !f.ownerDocument.getElementById('intro'); } catch (e) { return true; } };
  function nudgeLooks() {
    if (nudged || nudging || nudgedToday() || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    nudging = true; let tries = 0;
    const run = (l) => {
      nudged = true;
      try { localStorage.setItem('vd0LookNudge', today()); } catch (e) { /* no storage */ }
      const snap = l.style.scrollSnapType, beh = l.style.scrollBehavior; l.style.scrollSnapType = 'none'; l.style.scrollBehavior = 'auto';
      const t0 = performance.now(), base = l.scrollLeft, D = 1100, far = Math.min(54, l.scrollWidth - l.clientWidth);
      const at = (u) => u < .3 ? far * (1 - Math.pow(1 - u / .3, 3)) : far * Math.exp(-5 * (u - .3)) * Math.cos(10 * (u - .3)); // out, then a damped spring back
      const step = (now) => { const u = Math.min(1, (now - t0) / D); l.scrollLeft = Math.max(0, Math.min(l.scrollWidth - l.clientWidth, base + (base > 4 ? -at(u) : at(u)))); if (u < 1) requestAnimationFrame(step); else { l.scrollLeft = base; l.style.scrollSnapType = snap; l.style.scrollBehavior = beh; } };
      requestAnimationFrame(step);
    };
    // the row is redrawn a few times while the page starts, and a page opened in the background has no size yet: look again until it is really on screen
    const tick = () => { const l = document.querySelector('.xp-looks'); if (nudgedToday()) return; else if (l && l.clientWidth > 0 && l.scrollWidth > l.clientWidth + 4 && document.visibilityState === 'visible' && onScreen()) run(l); else if (++tries < 60) setTimeout(tick, 600); };
    setTimeout(tick, 1200);
  }
  // the picker sits above the Script panel, not inside it; it is rebuilt on every redraw, so the old one is replaced
  function hoistLooks(box) {
    const wrap = box.querySelector('.xp-lookwrap'), anchor = document.getElementById('scriptPanel'); if (!wrap || !anchor) return box;
    let bar = document.getElementById('lookBar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'lookBar'; bar.style.margin = '0 0 12px'; anchor.before(bar); }
    bar.replaceChildren(wrap); return bar;
  }
  // the option rows (seconds, narrator, shots...) fold away under one "Options" bar that says what is chosen; it stays as the user left it
  let optsOpen = false;
  function foldOptions(box) {
    const quick = box.querySelector(':scope > .quick'); if (!quick || quick.parentElement.classList.contains('quick-fold')) return;
    const fold = document.createElement('details'); fold.className = 'quick-fold'; fold.open = optsOpen;
    fold.innerHTML = '<summary><span>Options</span><small></small></summary>';
    quick.before(fold); fold.append(quick);
    const more = box.querySelector(':scope > #xpMapOpts'); if (more) fold.append(more);
    const sum = () => {
      const bits = [...fold.querySelectorAll('.quick label')].filter((l) => l.offsetParent !== null || !l.closest('[hidden]')).map((l) => {
        const c = l.querySelector('select, input'); if (!c || c.closest('[hidden]') || l.classList.contains('xp-clipsonly') && l.offsetParent === null) return '';
        const v = c.tagName === 'SELECT' ? (c.selectedOptions[0]?.textContent || '').split(':')[0].replace(/\s*\(.*\)/, '') : (c.type === 'number' ? c.value + ' s' : c.value);
        return v.trim();
      }).filter(Boolean);
      fold.querySelector('small').textContent = bits.slice(0, 4).join(' · ');
    };
    fold.addEventListener('toggle', () => { optsOpen = fold.open; });
    fold.addEventListener('change', sum); fold.addEventListener('input', sum);
    sum(); setTimeout(sum, 300);
  }

  function wireLooks(box) {
    foldOptions(box);
    nudgeLooks();
    box = hoistLooks(box);
    showChosen(box);
    box.querySelectorAll('[data-look]').forEach((b) => b.onclick = () => {
      if (busy) return;
      if (b.dataset.look === 'guide3d') { try { sessionStorage.setItem('storyMode', 'guide'); } catch (e) { /* no storage */ } keep(); goTo('/story'); return; } // the 3D guide is Story's second mode
      if (b.dataset.look === 'film') { try { sessionStorage.setItem('storyMode', 'story'); } catch (e) { /* no storage */ } keep(); goTo('/story'); return; } // AI film is the Story page's own form
      if (b.dataset.look === 'estudio') { keep(); goTo('/estudio'); return; }
      if ((X.opts.look || 'clips') === b.dataset.look) return;
      setLook(b.dataset.look); keep(); draw();
    });
    document.body.classList.toggle('fmt-map', isFilm());
  }
  // the Story page shows the same picker with AI film chosen; another look opens that look on the 2.5D page
  function classicLooks() {
    const host = document.querySelector('#scriptPanel .st-box'); if (!host) return;
    let box = document.createElement('div'); box.innerHTML = looksHTML('film'); host.prepend(box);
    box = hoistLooks(box);
    showChosen(box);
    nudgeLooks();
    box.querySelectorAll('[data-look]').forEach((b) => b.onclick = () => {
      if (b.dataset.look === 'film' || b.dataset.look === 'guide3d') return; // both are this page (story-guide.js switches between them)
      if (b.dataset.look === 'estudio') { goTo('/estudio'); return; }
      store.set('storyLookPick', b.dataset.look); goTo('/story?format=2.5d');
    });
  }
  async function planBook() {
    const j = await mapApi('/plan', { title: X.draft.title, script: $('xpText').value, style: X.opts.bookStyle, aspect: X.opts.bookAspect, cards: X.opts.bookCards !== false, story: X.opts.bookStory === true });
    X.scriptOk = true; X.map = { plan: j.plan, estimate: j.estimate, id: null };
    keep(); drawScript(); drawPlan();
    $('xpPlan')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function drawBook() {
    const box = $('xpPlan'), m = X.map; if (!box) return;
    clearTimeout(mapTimer);
    if (!m) { box.innerHTML = ''; return; }
    const st = mapState?.status;
    const making = m.id && st !== 'done' && st !== 'failed' && st !== 'pictures';
    const done = m.id && st === 'done';
    const choosing = m.id && st === 'pictures' && m.rows;
    const e = m.estimate, mins = Math.floor(e.seconds / 60), secs = e.seconds % 60;
    const kept = st === 'failed' && mapState.kept;
    const label = esc(bookInfo?.styles?.[m.plan.style]?.label || '');
    const head = `<h3>${esc(m.plan.title)}</h3>`;
    const scenePlan = `<details class="proc xp-proc"><summary>${icon('image')} Scene plan · ${m.plan.images} pictures</summary>${m.plan.scenes.map((s) => `<div class="xp-shot"><p><b>${s.n}. ${s.same ? 'Same picture' : 'New picture'}</b> · ${esc(s.shot)} · ${esc(s.move)}${s.action ? ' · can move' : ''}${s.card ? ' · card' : ''}</p><p class="meta">${esc(s.text)}${s.prompt ? '<br>' + esc(s.prompt) : ''}${s.card ? `<br>Card (${esc(s.card.type)}): ${esc([s.card.value, s.card.head, ...s.card.lines].filter(Boolean).join(' · '))}` : ''}</p></div>`).join('')}</details>`;
    if (choosing) { drawAnim(box, m, head, scenePlan); return; }
    box.innerHTML = `<div class="inline-confirm xp-confirm" role="group" aria-label="Stickman story">${head}
      ${done || making ? '' : `<div class="cf-hero"><span class="cf-hl">Estimated total</span><b class="cf-total">${S.money(e.total, 2)}</b></div>`}
      ${done ? `<video class="xp-film" src="/api/illus/${m.id}/final.mp4" poster="/api/illus/${m.id}/thumb.jpg" controls playsinline preload="metadata" style="aspect-ratio:${m.plan.aspect === '9:16' ? '9/16;max-width:320px' : '16/9;max-width:100%'}"></video>` : ''}
      ${making ? `<div class="xp-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((mapState?.progress || 0) * 100)}"><i style="width:${Math.max(2, Math.round((mapState?.progress || 0) * 100))}%"></i></div><p class="meta" id="xpStep">${esc(mapState?.step || 'Starting')}… You can leave this page; the film is also saved to History.</p>` : ''}
      ${done || making ? '' : `<dl class="cf-rows"><dt>Length</dt><dd>${mins}:${String(secs).padStart(2, '0')}</dd><dt>Scenes</dt><dd>${m.plan.scenes.length}${X.opts.bookCards !== false ? ` · ${m.plan.scenes.filter((x) => x.card).length} cards` : ''}</dd><dt>Pictures</dt><dd>${e.pictures}${e.sheet ? ' + 1 character sheet' : ''} · about ${S.money(e.imageCost, 2)}</dd><dt>Voice</dt><dd>${esc(cap1(X.opts.mapVoice || 'george'))}, ElevenLabs · about ${S.money(e.voiceCost, 2)}</dd><dt>Picture</dt><dd>${m.plan.aspect}, ${label}</dd></dl>`}
      ${st === 'failed' ? `<p class="err">${icon('alert')} ${esc(mapState.error)}</p>` : ''}
      <div class="cf-act">${done ? `<a class="btn primary" href="/api/illus/${m.id}/final.mp4?download=1" download>${icon('save')} Download</a><a class="btn" href="/api/illus/${m.id}/timeline.json" download>${icon('image')} Timeline</a><button type="button" class="btn" id="xpToStudio">Open in the Studio</button>`
        : making ? '' : `<button type="button" class="btn primary" id="xpMake">${icon('clapper')} ${kept ? 'Finish the film' : 'Make the film'}</button>${kept ? '' : `<button type="button" class="btn" id="xpPics">${icon('sparkles')} Draw pictures, then animate some scenes</button>`}`}</div>
      ${!done && !making && !kept ? `<p class="meta">Animating is optional: draw the pictures first, then choose which scenes become short video clips. Each clip's price is shown before anything is bought.</p>` : ''}
      ${done && mapState?.report ? storyReport(mapState.report) : ''}
      ${done ? '<p class="meta">Check every name, date and number against your sources before you publish.</p>' : ''}</div>${scenePlan}`;
    if ($('xpToStudio')) $('xpToStudio').onclick = (ev) => during(ev.currentTarget, 'Opening…', async () => { await importToStudio({ kind: 'illus', id: m.id }); });
    if ($('xpMake')) $('xpMake').onclick = (ev) => during(ev.currentTarget, 'Starting…', async () => {
      const j = await mapApi('/render', { ...(m.id && kept ? { id: m.id } : { plan: m.plan }), voice: X.opts.mapVoice || 'george', cards: X.opts.bookCards !== false });
      m.id = j.id; mapState = { status: 'running', progress: 0, step: 'Starting' }; keep(); drawBook(); pollMap();
    });
    if ($('xpPics')) $('xpPics').onclick = (ev) => during(ev.currentTarget, 'Starting…', async () => {
      const j = await mapApi('/pictures', { plan: m.plan, voice: X.opts.mapVoice || 'george' });
      m.id = j.id; m.rows = null; m.anim = null; mapState = { status: 'running', progress: 0, step: 'Starting' }; keep(); drawBook(); pollMap();
    });
    if (making) mapTimer = setTimeout(pollMap, 2500);
  }

  // the free story check: pass or note for each measure of the finished timeline
  const storyReport = (r) => `<details class="proc xp-proc" ${r.pass ? '' : 'open'}><summary>${icon(r.pass ? 'circle-check' : 'alert')} Story check · ${r.items.filter((x) => x.ok).length} of ${r.items.length} pass</summary>${r.items.map((x) => `<p class="meta">${x.ok ? 'Pass' : 'Check'} · <b>${esc(x.name)}</b>: ${esc(x.value)} (${esc(x.target)})${x.note ? ' ' + esc(x.note) : ''}</p>`).join('')}</details>`;

  // ---- choosing which scenes move: the pictures are drawn, the voice is made; a clip is bought only for a ticked scene ----
  let vmInfo = null, animBusy = false;
  const animModels = (aspect) => (vmInfo?.list || []).filter((x) => (x.frames || []).includes('first_frame') && x.tier !== 'hero' && !x.note && (x.asp || []).includes(aspect)).sort((a, b) => S.rate(a, animRes(a), false) - S.rate(b, animRes(b), false)); // a model with a note (talking heads) is not for drawings
  const animRes = (x) => (x.res.includes('720p') ? '720p' : x.res[0]);
  const animDur = (x, secs) => x.durs.find((d) => d >= Math.ceil(secs)) || x.durs[x.durs.length - 1];
  const animPrice = (x, secs) => S.rate(x, animRes(x), false) * animDur(x, secs);
  function drawAnim(box, m, head, scenePlan) {
    const list = animModels(m.plan.aspect);
    const a = (m.anim ||= { model: (list.find((x) => x.id === 'x-ai/grok-imagine-video-1.5-lite') || list[0])?.id, picks: Object.fromEntries(m.plan.scenes.filter((s) => s.action).slice(0, 4).map((s) => [s.n, true])), jobs: {} });
    const model = vmInfo?.map?.[a.model];
    const rowOf = (n) => m.rows.find((r) => r.scene === n);
    const picked = Object.keys(a.picks).filter((n) => a.picks[n] && !a.jobs[n]);
    const total = model ? picked.reduce((t, n) => t + animPrice(model, rowOf(+n)?.duration || 3), 0) : 0;
    const jobs = Object.entries(a.jobs), working = jobs.filter(([, j]) => j.status === 'pending').length, ready = jobs.filter(([, j]) => j.status === 'completed').length;
    const chip = (j) => !j ? '' : j.status === 'completed' ? '<span class="xp-tag">ready</span>' : j.status === 'failed' ? `<span class="xp-tag warn" title="${esc(j.error || '')}">failed</span>` : '<span class="xp-tag">animating…</span>';
    box.innerHTML = `<div class="inline-confirm xp-confirm" role="group" aria-label="Choose scenes to animate">${head}
      <p class="meta">Pictures and voice are ready. Tick the scenes that should move. The others stay still with a slow camera move.</p>
      <label class="xp-amodel">Video model<select id="xpAModel" ${animBusy || jobs.length ? 'disabled' : ''}>${list.map((x) => `<option value="${esc(x.id)}" ${x.id === a.model ? 'selected' : ''}>${esc(x.name)} · ${S.money(S.rate(x, animRes(x), false), 3)}/s</option>`).join('')}</select></label>
      <div class="xp-arows">${m.rows.map((r) => { const j = a.jobs[r.scene], s = m.plan.scenes.find((x) => x.n === r.scene);
        return `<div class="xp-arow ${s?.action ? 'sugg' : ''}"><label class="xp-athumb">${j?.status === 'completed' ? `<video src="/api/video/${esc(j.id)}" muted loop autoplay playsinline></video>` : `<img src="/api/illus/${m.id}/pic/${r.image}" alt="" loading="lazy">`}</label>
          <div><p><b>${r.scene}</b> · ${r.duration.toFixed(1)} s ${chip(j)}</p><p class="meta">${esc(r.text)}${s?.action ? `<br>Suggested: ${esc(s.motion)}` : ''}</p>
          <label class="lockrow"><input type="checkbox" data-anim="${r.scene}" ${a.picks[r.scene] || j ? 'checked' : ''} ${j || animBusy ? 'disabled' : ''}> Animate${model && !j ? ` · ${S.money(animPrice(model, r.duration), 2)}` : ''}</label></div></div>`; }).join('')}</div>
      ${model ? '' : `<p class="err">${icon('alert')} No video model that can start from a picture is available.</p>`}
      <div class="cf-act">${picked.length && model ? `<button type="button" class="btn primary" id="xpAnimGo" ${animBusy ? 'disabled' : ''}>${icon('sparkles')} Animate ${picked.length} scene${picked.length > 1 ? 's' : ''} · ${S.money(total, 2)}</button>` : ''}
        ${!working ? `<button type="button" class="btn ${picked.length ? '' : 'primary'}" id="xpFilm">${icon('clapper')} Make the film${ready ? ` with ${ready} animated` : ' with still pictures'}</button>` : ''}</div>
      ${working ? `<p class="meta">Animating ${working} scene${working > 1 ? 's' : ''}… keep this page open until they are ready.</p>` : ''}
      <p id="xpAMsg" class="meta"></p></div>${scenePlan}`;
    $('xpAModel')?.addEventListener('change', (ev) => { a.model = ev.target.value; keep(); drawBook(); });
    box.querySelectorAll('[data-anim]').forEach((c) => c.onchange = () => { a.picks[c.dataset.anim] = c.checked; keep(); drawBook(); });
    $('xpAnimGo')?.addEventListener('click', animRun);
    $('xpFilm')?.addEventListener('click', (ev) => during(ev.currentTarget, 'Starting…', async () => {
      const clips = Object.fromEntries(Object.entries(a.jobs).filter(([, j]) => j.status === 'completed').map(([n, j]) => [n, j.id]));
      await mapApi('/render', { id: m.id, voice: X.opts.mapVoice || 'george', cards: X.opts.bookCards !== false, clips });
      mapState = { status: 'running', progress: 0, step: 'Starting' }; keep(); drawBook(); pollMap();
    }));
  }
  const toData = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
  async function animRun() {
    const m = X.map, a = m?.anim, model = vmInfo?.map?.[a?.model]; if (!a || !model || animBusy) return;
    animBusy = true; drawBook();
    try {
      for (const n of Object.keys(a.picks).filter((k) => a.picks[k] && !a.jobs[k])) {
        const row = m.rows.find((r) => String(r.scene) === n), sc = m.plan.scenes.find((s) => String(s.n) === n);
        try {
          const blob = await (await fetch(`/api/illus/${m.id}/pic/${row.image}`)).blob();
          const r = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
            model: a.model, prompt: `${sc.motion || 'Gentle natural movement of the main subject.'} Keep the drawing exactly as in the first frame: same characters, same flat illustrated style, same background and framing. No new objects, no text.`,
            duration: animDur(model, row.duration), resolution: animRes(model), aspect_ratio: m.plan.aspect, frame_image: await toData(blob), frame_note: 'Started from the illustration.', title: `Illustrated · scene ${n}`,
            no_theme: true, compose: false, camera: 'locked', generate_audio: false }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.error || 'Request failed (' + r.status + ')');
          a.jobs[n] = { id: j.id, status: 'pending' };
          window.dispatchEvent(new Event('spend-changed'));
        } catch (err) { a.jobs[n] = { status: 'failed', error: err.message }; if (/cap|limit/i.test(err.message)) break; }
        keep(); drawBook();
      }
      await animWait();
    } finally { animBusy = false; keep(); if (X.map === m) drawBook(); }
  }
  async function animWait() {
    const m = X.map, a = m?.anim; if (!a) return;
    while (X.map === m && Object.values(a.jobs).some((j) => j.status === 'pending')) {
      await new Promise((r) => setTimeout(r, 4000));
      for (const j of Object.values(a.jobs).filter((x) => x.status === 'pending')) {
        try {
          const s = await (await fetch('/api/jobs/' + j.id)).json();
          if (s.status === 'completed') j.status = 'completed';
          else if (['failed', 'cancelled', 'expired', 'error'].includes(s.status)) { j.status = 'failed'; j.error = s.error || s.status; }
        } catch {}
      }
      keep(); drawBook();
    }
    window.dispatchEvent(new Event('spend-changed'));
  }
  async function loadRows() {
    const m = X.map; if (!m?.id || m.rows) return;
    try { m.rows = (await mapApi('/' + m.id + '/scenes')).scenes; keep(); } catch {}
  }
  // ---- map choice and characters (both free: a lookup, and cut-out drawings) ----
  const replan = () => { if (X.map && !X.map.id) { X.map = null; X.scriptOk = false; keep(); draw(); } };
  function drawMapOpts() {
    const box = $('xpMapOpts'); if (!box) return;
    const o = X.opts, area = o.mapArea || {};
    box.innerHTML = `<div class="xp-mapbox"><label>Map<select id="xpMapPick"><option value="">Let the story decide</option>${(mapInfo?.maps || []).map((m) => `<option value="${m.key}">${esc(m.name)}</option>`).join('')}<option value="_text">Type countries or a region…</option></select></label>
      <label id="xpMapTextL" ${area.text !== undefined ? '' : 'hidden'}>Countries or region<input id="xpMapText" maxlength="80" placeholder="Egypt and Iran" value="${esc(area.text || '')}"></label>
      <p class="meta">The film opens on this map, colours your countries, then zooms in on each place. Free.</p></div>
`;
    const pick = $('xpMapPick'); pick.value = area.preset || (area.text !== undefined ? '_text' : '');
    pick.onchange = () => { o.mapArea = pick.value === '_text' ? { text: '' } : pick.value ? { preset: pick.value } : null; keep(); replan(); drawMapOpts(); };
    if ($('xpMapText')) $('xpMapText').onchange = (e) => { o.mapArea = { text: e.target.value.trim() }; keep(); replan(); };
  }
  const mapBody = () => isVox() ? { style: 'vox' } : isArchive() || isDoc() ? {} : ({ map: X.opts.mapArea?.preset ? { preset: X.opts.mapArea.preset } : X.opts.mapArea?.text ? X.opts.mapArea.text : null});
  async function planMap() {
    const j = await mapApi('/plan', { title: X.draft.title, script: $('xpText').value, ...mapBody() });
    X.scriptOk = true; X.map = { plan: j.plan, cost: j.cost, id: null, footage: j.footage, voice: j.voice, pictures: j.pictures, pictureEach: j.pictureEach };
    keep(); drawScript(); drawPlan();
    $('xpPlan')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  // The credits slider on Documentary and Vox films: how many of the paid pieces (footage clips, pictures) to buy; the rest are drawn free.
  function creditPick(m) {
    if (isDoc() && m.footage && m.footage.clips > 1) { const n = m.footage.clips, each = m.footage.cost / n; return { n, min: 1, k: Math.max(1, Math.min(n, m.clips ?? n)), each, base: Math.max(0, (m.cost || 0) - m.footage.cost), unit: 'footage clip', rest: 'The other shots become title plates.' }; }
    if (isVox() && m.pictures > 1) { const n = m.pictures; return { n, min: 0, k: Math.max(0, Math.min(n, m.picks ?? n)), each: m.pictureEach || 0.04, base: m.cost || 0, unit: 'picture', rest: 'Scenes without a picture are drawn free.' }; }
    return null;
  }
  const creditTotal = (m) => { const c = creditPick(m); return c ? c.base + c.k * c.each : m.cost + (isVox() ? (m.pictures || 0) * (m.pictureEach || 0.04) : 0); };
  function drawMap() {
    const box = $('xpPlan'), m = X.map; if (!box) return;
    clearTimeout(mapTimer);
    if (!m) { box.innerHTML = ''; return; }
    const making = m.id && mapState?.status !== 'done' && mapState?.status !== 'failed';
    const done = m.id && mapState?.status === 'done';
    const infoNow = isDoc() ? docInfo : isArchive() ? archiveInfo : mapInfo, cannot = infoNow && !infoNow.available;
    box.innerHTML = `<div class="inline-confirm xp-confirm" role="group" aria-label="${isDoc() ? 'Documentary' : isArchive() ? 'Archive film' : 'Map film'}"><h3>${esc(m.plan.title)}</h3>
      ${done || making ? '' : `<div class="cf-hero"><span class="cf-hl">Estimated total</span><b class="cf-total" id="xpTotM">${S.money(creditTotal(m), 2)}</b></div>`}
      ${done || making || !creditPick(m) ? '' : (() => { const c = creditPick(m); return `<div class="cf-slide"><label for="xpCred"><span>Credits to spend</span><output id="xpCredV">${S.money(c.base + c.k * c.each, 2)}</output></label><input type="range" id="xpCred" min="${c.min}" max="${c.n}" step="1" value="${c.k}" aria-label="Credits to spend" style="--p:${((c.k - c.min) / Math.max(1, c.n - c.min)) * 100}%"><div class="cf-ends"><span>${S.money(c.base + c.min * c.each, 2)} · fewest</span><span>${S.money(c.base + c.n * c.each, 2)} · most</span></div><p class="meta" id="xpCredN">${c.k} of ${c.n} ${c.unit}s are made. ${esc(c.rest)}</p></div>`; })()}
      ${done ? `<video class="xp-film" src="${filmApi()}/${m.id}/final.mp4" poster="${filmApi()}/${m.id}/thumb.jpg" controls playsinline preload="metadata"></video>` : ''}
      ${making ? `<div class="xp-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round((mapState?.progress || 0) * 100)}"><i style="width:${Math.max(2, Math.round((mapState?.progress || 0) * 100))}%"></i></div><p class="meta" id="xpStep">${esc(mapState?.step || 'Starting')}… You can leave this page; the film is also saved to History.</p>` : ''}
      ${done || making ? '' : `<dl class="cf-rows"><dt>Scenes</dt><dd>${m.plan.beats.length}</dd><dt>Picture</dt><dd>${isDoc() ? '16:9' : isVox() ? '9:16, desk and map scenes' : '9:16, drawn free'}</dd>${isVox() ? `<dt>Pictures</dt><dd>${m.pictures || 0} made for the story, about ${S.money((m.pictures || 0) * (m.pictureEach || 0.04), 2)}</dd><dt>Maps</dt><dd>${m.plan.beats.filter((b) => b.map).length} scenes</dd>` : ''}${isDoc() ? `<dt>Footage</dt><dd>${m.footage ? m.footage.clips + ' short clips, about ' + S.money(m.footage.cost, 2) : ''}</dd><dt>Cards</dt><dd>${m.plan.beats.filter((b) => b.kind === 'card').length} paper cards, drawn free</dd><dt>Voice</dt><dd>${esc(cap1(X.opts.mapVoice || 'george'))}, ElevenLabs${m.voice != null ? ', about ' + S.money(m.voice, 2) : ''}</dd><dt>Music</dt><dd>${esc(cap1(m.plan.mood || 'mystery'))} theme, free</dd>` : ''}${isArchive() ? `<dt>Look</dt><dd>${esc(cap1(m.plan.world))} desk, paper plates</dd><dt>Drawings</dt><dd>${m.plan.beats.filter((b) => b.diagram).length} diagrams, ${m.plan.beats.filter((b) => b.stamp).length} stamps, ${m.plan.beats.filter((b) => b.date).length} dates</dd><dt>Voice</dt><dd>${esc(cap1(X.opts.mapVoice || 'george'))}, ElevenLabs</dd><dt>Music</dt><dd>${esc(cap1(m.plan.mood || 'mystery'))} theme and paper sounds, free</dd>` : ''}${isArchive() || isDoc() ? '' : `${m.plan.map ? `<dt>Map</dt><dd>${esc(m.plan.map.name)}</dd>` : ''}<dt>Zoom-ins</dt><dd>${m.plan.beats.filter((b) => b.zoom !== 'none').length} of ${m.plan.beats.length} scenes</dd><dt>City close-ups</dt><dd>${m.plan.beats.filter((b) => b.scene).length ? m.plan.beats.filter((b) => b.scene).length + ' of ' + m.plan.beats.length + ' scenes, plan and target drawn on' : 'none for this story'}</dd><dt>Characters</dt><dd>${m.plan.beats.reduce((n, b) => n + (b.figures?.length || 0), 0)} avatars, chosen for you, free</dd><dt>Voice</dt><dd>${esc(cap1(X.opts.mapVoice || 'george'))}, ElevenLabs</dd><dt>Music</dt><dd>${esc(cap1(m.plan.mood || 'epic'))} theme, chosen for the story, free</dd>`}</dl>`}
      ${mapState?.status === 'failed' ? `<p class="err">${icon('alert')} ${esc(mapState.error)}</p>` : ''}
      ${cannot ? `<p class="err">${icon('alert')} This server cannot draw map films yet (Python is missing).</p>` : ''}
      <div class="cf-act">${done ? `<a class="btn primary" href="${filmApi()}/${m.id}/final.mp4?download=1" download>${icon('save')} Download</a><a class="btn" href="${filmApi()}/${m.id}/contact.jpg" target="_blank" rel="noopener">${icon('image')} Check frames</a>`
        : making ? '' : `${mapState?.status === 'failed' && m.failedId ? `<button type="button" class="btn primary" id="xpRetry">${icon('refresh')} Try again, no new charge</button>` : ''}<button type="button" class="btn${mapState?.status === 'failed' && m.failedId ? '' : ' primary'}" id="xpMake" ${cannot ? 'disabled' : ''}>${icon('clapper')} Make the film</button>`}</div>
      ${done ? `<p class="meta">${isDoc() ? 'The footage is generated as a reconstruction, not real footage, and the cards are illustrations. Check every name, date and number against the sources before you publish, and say it is a reconstruction.' : isArchive() ? 'Drawings are illustrations, not documents. Check every name, date and number against the sources before you publish.' : 'Coastlines are simplified. Check every name, date and place before you publish.'}</p>` : ''}</div>
      <details class="proc xp-proc"><summary>${icon('image')} Scene plan</summary>${isDoc() ? m.plan.beats.map((b, i) => `<div class="xp-shot"><p><b>${i + 1}. ${esc(b.title)}</b> · ${b.kind === 'footage' ? 'footage' : esc(b.card ? b.card.type + ' card' : 'title plate')}</p><p class="meta">${esc(b.text)}</p></div>`).join('') : isArchive() ? m.plan.beats.map((b, i) => `<div class="xp-shot"><p><b>${i + 1}. ${esc(b.title)}</b>${b.date ? ' · ' + esc(b.date.text) : ''}${b.diagram ? ' · ' + esc(b.diagram) : ''}${b.stamp ? ' · stamp ' + esc(b.stamp.text) : ''}${b.label ? ' · ' + esc(b.label.text) : ''} · ${esc(b.camera)}, ${esc(b.transition)}</p><p class="meta">${esc(b.text)}</p></div>`).join('') : m.plan.beats.map((b, i) => `<div class="xp-shot"><p><b>${i + 1}. ${esc(b.title)}</b> · ${esc(b.places.map((x) => x.name).join(', '))}${b.zoom === 'none' ? '' : ' · zoom ' + b.zoom}${b.scene ? ' · close-up: ' + esc(b.scene.place) + (b.scene.target ? ', target ' + esc(b.scene.target.text) : '') : ''}${b.terrain?.length ? ' · ' + esc(b.terrain.map((t) => t.name || t.kind).join(', ')) : ''}${b.figures?.length ? ' · ' + esc(b.figures.map((p) => p.label || p.art).join(', ')) : ''}</p><p class="meta">${esc(b.text)}</p></div>`).join('')}</details>`;
    if ($('xpCred')) $('xpCred').oninput = (e) => {
      const c = creditPick(m), k = +e.target.value; if (isDoc()) m.clips = k; else m.picks = k;
      const tot = c.base + k * c.each;
      e.target.style.setProperty('--p', `${((k - c.min) / Math.max(1, c.n - c.min)) * 100}%`);
      $('xpCredV').textContent = S.money(tot, 2); if ($('xpTotM')) $('xpTotM').textContent = S.money(tot, 2);
      $('xpCredN').textContent = `${k} of ${c.n} ${c.unit}${c.n === 1 ? '' : 's'} are made. ${c.rest}`;
    };
    if ($('xpRetry')) $('xpRetry').onclick = (e) => during(e.currentTarget, 'Starting…', async () => {
      const j = await mapApi('/' + m.failedId + '/retry', {}); // draws the same film again from the voice and pictures it already has
      m.id = j.id; m.failedId = null; mapState = { status: 'running', progress: 0, step: 'Starting' }; keep(); drawMap();
    });
    if ($('xpMake')) $('xpMake').onclick = (e) => during(e.currentTarget, 'Starting…', async () => {
      const j = await mapApi('/render', { plan: m.plan, voice: X.opts.mapVoice || 'george', ...mapBody(), ...(isDoc() && m.clips != null ? { footageClips: m.clips } : {}), ...(isVox() && m.picks != null ? { pictureCap: m.picks, pictures: m.picks > 0 } : {}) });
      m.id = j.id; mapState = { status: 'running', progress: 0, step: 'Starting' }; keep(); drawMap();
    });
    if (making) mapTimer = setTimeout(pollMap, 2500);
  }
  async function pollMap() {
    const m = X.map; if (!m?.id || !isFilm()) return;
    try { mapState = await mapApi('/' + m.id); } catch (e) {
      if (e.status === 404) mapState = { status: 'failed', error: e.message };
      else { mapTimer = setTimeout(pollMap, 5000); return; } // a dropped connection: ask again
    }
    if (mapState.status === 'pictures') await loadRows();
    if (mapState.status === 'failed' && !mapState.kept) { m.failedId = /^[a-f0-9]{12}$/.test(m.id || '') && mapState.error && !/no longer being made/i.test(mapState.error) ? m.id : null; m.id = null; keep(); } // the id is kept so the film can be drawn again from its voice and pictures
    if (mapState.status === 'done' || mapState.status === 'failed') window.dispatchEvent(new Event('spend-changed'));
    isBook() ? drawBook() : drawMap();
  }

  // ---------------- 4-5: review the script and its sources, then approve ----------------
  const wordsOf = (t) => t.trim().split(/\s+/).filter(Boolean).length;
  function drawScript() {
    const box = $('xpScript'), d = X.draft; if (!box) return;
    if (!d) { box.innerHTML = ''; return; }
    const labels = info?.statusLabels || {};
    box.innerHTML = `<div class="dreview"><div class="dr-h"><b>Script: ${esc(d.title)}</b>${noticeBtn('script', 'About this script', d.notes)}</div>
      <div class="dr-s"><span>${esc(d.category)}</span><span id="xpCount"></span></div>
      <textarea id="xpText" aria-label="Narration script" rows="9" hidden>${esc(d.script)}</textarea>
      <details><summary>Sources · ${d.sources.filter((s) => s.status === 'verified' || s.status === 'found').length} of ${d.sources.length} found by web search</summary>
      ${d.sources.map((s, i) => `<div class="xp-src"><p><b>${esc(s.claim)}</b>${s.certain ? '' : ' <span class="xp-tag warn">uncertain</span>'}</p>
        <div class="xp-row">${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">Open source</a>` : `<input data-url="${i}" placeholder="paste the page you checked (https://…)" aria-label="Source URL">`}
        <label class="lockrow"><input type="checkbox" data-ok="${i}" ${s.status === 'verified' ? 'checked' : ''}> I checked this</label></div></div>`).join('')}
      </details>
      <div class="actions"><button type="button" class="btn primary" id="xpApprove">${icon('circle-check')} ${X.scriptOk ? 'Re-Plan' : isFilm() ? 'Approve and Plan' : 'Approve'}</button></div></div>`;
    const one = $('xpIdeaText'); // the Idea box is the script box
    if (one && !typeIn) one.value = d.script;
    const count = () => { const n = wordsOf((one || $('xpText')).value), s = X.opts.seconds, lo = Math.round(s * 2.3), hi = Math.round(s * 2.62), c = $('xpCount');
      // say what the number means: inside the aim, or how far over / under it is (it is flagged in amber when outside)
      c.textContent = n > hi ? `${n} words · ${n - hi} over the ${lo}–${hi} aim` : n < lo ? `${n} words · ${lo - n} under the ${lo}–${hi} aim` : `${n} words · on target (${lo}–${hi})`;
      c.classList.toggle('low', n > hi || n < lo); };
    count();
    const edited = () => { d.script = (one || $('xpText')).value; $('xpText').value = d.script; if (one) { $('script').value = d.script; $('script').dispatchEvent(new Event('input')); } if (X.scriptOk) { X.scriptOk = false; X.plan = null; X.map = null; X.approved = false; drawPlan(); } count(); };
    $('xpText').oninput = edited; if (one) { one.oninput = edited; one.onchange = () => keep(); } else $('xpText').onchange = () => keep();
    if (typeIn) {
      typeIn = false;
      const ta = one || $('xpText'), ok = $('xpApprove'), full = d.script;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && full) {
        let i = 0, stop = false; const per = Math.max(1, Math.ceil(full.length / 420));
        ta.value = ''; ta.readOnly = true; ta.classList.add('typing'); if (ok) ok.disabled = true;
        ta.addEventListener('pointerdown', () => { stop = true; }, { once: true });
        const step = () => {
          if (!ta.isConnected) return; // the page was redrawn: stop
          i = stop ? full.length : Math.min(full.length, i + per);
          ta.value = full.slice(0, i) + (i < full.length ? '▍' : ''); ta.scrollTop = ta.scrollHeight; count();
          if (i < full.length) return setTimeout(step, 16);
          ta.readOnly = false; ta.classList.remove('typing'); ta.scrollTop = 0; if (ok) ok.disabled = false; $('xpText').value = full; if (one) { $('script').value = full; $('script').dispatchEvent(new Event('input')); }
        };
        step();
      }
    }
    box.querySelectorAll('[data-url]').forEach((el) => el.onchange = () => { const s = d.sources[+el.dataset.url]; if (/^https?:\/\//.test(el.value.trim())) { s.url = el.value.trim(); keep(); drawScript(); } else if (el.value) note('A source URL starts with http:// or https://', true); });
    box.querySelectorAll('[data-ok]').forEach((el) => el.onchange = () => { const s = d.sources[+el.dataset.ok]; s.status = el.checked ? 'verified' : (s.url && d.researched ? 'found' : 'needs-checking'); keep(); drawScript(); });
    $('xpApprove').onclick = (e) => during(e.currentTarget, 'Planning…', async () => {
      if (isMap() || isArchive() || isDoc()) return planMap();
      if (isBook()) return planBook();
      const j = await api('/plan', { title: d.title, category: d.category, script: $('xpText').value, tts_model: $('ttsModel').value, ...X.opts });
      X.scriptOk = true; X.plan = j.plan; X.scenes = j.scenes; X.data = j.data; X.approved = false; X.frames = {};
      try { const g = await api('/suggest', { plan: X.plan, sound: X.opts.sound }); if (g.added) X.plan = g.plan; } catch {} // graphics are filled in automatically (free)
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
  // Notices from the planner. Most only say what was already corrected on its own; those are kept out of the way. One small icon
  // opens them in a pop-up, with a count for anything that still needs a decision.
  const AUTO = /left out|jumped too far|same side|repeated the composition|camera move\(s\)|had no reason|shots were added/;
  const sets = {};
  function noticeBtn(key, title, notes) {
    const list = (notes || []).filter(Boolean), auto = list.filter((n) => AUTO.test(n)), need = list.filter((n) => !AUTO.test(n));
    sets[key] = { title, auto, need };
    if (!list.length) return '';
    return `<button type="button" class="xp-note ${need.length ? 'warn' : ''}" data-notes="${key}" aria-label="${need.length ? need.length + ' to check' : list.length + ' fixed automatically'}" title="${need.length ? 'Needs a look' : 'Fixed automatically'}">${icon('alert')}${need.length ? `<b>${need.length}</b>` : ''}</button>`;
  }
  function openNotes(key) {
    const n = sets[key]; if (!n) return;
    document.getElementById('xpModal')?.remove();
    const m = document.createElement('div');
    m.id = 'xpModal'; m.className = 'xp-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', n.title);
    m.innerHTML = `<div class="xp-modal-in"><button type="button" class="xp-modal-x" aria-label="Close">${icon('x')}</button><h3>${esc(n.title)}</h3>
      ${n.need.length ? `<h4>Needs a look</h4>${n.need.map((t) => `<p>${icon('alert')} ${esc(t)}</p>`).join('')}` : '<p class="meta">Nothing needs your attention.</p>'}
      ${n.auto.length ? `<h4>Fixed automatically</h4>${n.auto.map((t) => `<p class="meta">${icon('circle-check')} ${esc(t)}</p>`).join('')}` : ''}</div>`;
    const close = () => { m.remove(); document.removeEventListener('keydown', esc2); };
    const esc2 = (e) => { if (e.key === 'Escape') close(); };
    m.onclick = (e) => { if (e.target === m || e.target.closest('.xp-modal-x')) close(); };
    document.addEventListener('keydown', esc2);
    document.body.append(m);
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-notes]'); if (b) openNotes(b.dataset.notes); });

  // What the film can cost: the page's own price list says what each budget buys, and the Director's pick is the cheapest budget that
  // pays for the whole film at 720p. The slider sets the Director's spending cap for this film.
  function budgetInfo() {
    try {
      const list = typeof scenes !== 'undefined' && scenes.length ? scenes : X.scenes; // the page's scenes, once it has them
      if (typeof costPlan !== 'function' || !list || !list.length) return null;
      const c = costPlan({ scenes: list.map((x) => ({ seconds: x.seconds, narration: x.narration, lines: x.lines, takeId: x.takeId })) });
      if (!c || !(c.max > c.min)) return null;
      const pics = frameCost(list), min = +(c.min + pics).toFixed(2), max = +(c.max + pics).toFixed(2);
      const rec = Math.min(max, Math.max(min, Math.ceil((c.extra + pics + (c.ref || c.low) * c.secs) * 100) / 100));
      // the Director's pick holds from the cheapest budget that buys it until the next better model or resolution becomes affordable
      const same = (o, q) => o && q && o.id === q.id && o.res === q.res, o0 = c.buy(rec - pics);
      let end = rec; while (end < max && same(o0, c.buy(end + 0.01 - pics))) end = Math.min(max, +(end + 0.01).toFixed(2));
      return { c, pics, min, max, rec, end };
    } catch { return null; }
  }
  function budgetHTML(b) {
    const v = Math.min(b.max, Math.max(b.min, X.opts.credit || b.rec));
    return `<div class="cf-slide"><label for="xpBud"><span>Credits to spend</span><output id="xpBudV"></output></label>
      <input type="range" id="xpBud" min="${b.min}" max="${b.max}" step="0.01" value="${v.toFixed(2)}" aria-label="Credits to spend" title="The Director's best-price pick: ${S.money(b.rec, 2)}">
      <div class="cf-ends"><span>${S.money(b.min, 2)} · cheapest</span><span>${S.money(b.max, 2)} · best quality</span></div></div>`;
  }
  function wireBudget(b) {
    const r = $('xpBud'); if (!r) return;
    const show = () => {
      const v = +r.value, o = b.c.buy(v - b.pics), cap = Math.max(0.1, v - b.pics - b.c.extra);
      $('xpBudV').textContent = S.money(v, 2); if ($('xpTot')) $('xpTot').textContent = S.money(v, 2); if ($('xpUseP')) $('xpUseP').textContent = S.money(v, 2);
      r.style.setProperty('--p', `${((r.value - r.min) / Math.max(1e-9, r.max - r.min)) * 100}%`);
      $('xpBuy').textContent = o ? `${o.name}, ${o.res}` : 'Too low: the cheapest model does not fit';
      const t = $('autoBudget'); if (t) t.value = cap.toFixed(2); // the field the Director reads
    };
    r.oninput = show; r.onchange = () => { X.opts.credit = +r.value; keep(); };
    show(); setTimeout(() => { if (r.isConnected) show(); }, 1500); // after the page has loaded the Settings default
  }
  function drawPlan() {
    const box = $('xpPlan'), p = X.plan; if (!box) return;
    if (isFilm()) { if ($('xpGfx')) $('xpGfx').innerHTML = ''; return isBook() ? drawBook() : drawMap(); }
    if (!p) { box.innerHTML = ''; drawGraphics(); return; }
    const missing = entries().filter(([, x]) => !x.reference);
    const framings = info?.framings || {}, moves = info?.moves || [];
    const bud = budgetInfo();
    if (!bud && !drawPlan.again) { drawPlan.again = true; setTimeout(() => { drawPlan.again = false; if (budgetInfo() && $('xpPlan')) drawPlan(); }, 1500); }
    // the same card as the story page's price confirmation: the total first, one slider, the facts, then the buttons
    const v0 = bud ? Math.min(bud.max, Math.max(bud.min, X.opts.credit || bud.rec)) : 0;
    box.innerHTML = `<div class="inline-confirm xp-confirm" role="group" aria-label="Production plan"><h3>Production plan ${noticeBtn('plan', 'About this plan', p.notes)}</h3>
      ${bud ? `<div class="cf-hero"><span class="cf-hl">Estimated total</span><b class="cf-total" id="xpTot">${S.money(v0, 2)}</b></div>` : ''}
      ${bud ? budgetHTML(bud) : ''}
      <dl class="cf-rows"><dt>Length</dt><dd>${p.seconds} s in ${p.takes.length} clips</dd><dt>Shots</dt><dd>${p.shots.length}</dd><dt>Locations</dt><dd>${p.worlds.length}</dd><dt>Music</dt><dd>${esc(p.music)}</dd>${bud ? '<dt>Video</dt><dd id="xpBuy"></dd>' : ''}</dl>
      <div class="cf-act"><button type="button" class="btn primary" id="xpUse">${icon('clapper')} Approve${bud ? ` · <span id="xpUseP">${S.money(v0, 2)}</span>` : ''}</button>${missing.length ? `<button type="button" class="btn" id="xpAll">${icon('image')} Draw ${missing.length} pictures</button>` : ''}</div></div>
      <details id="xpPlanBody" class="proc xp-proc" ${planOpen ? 'open' : ''} ${planSeen || entries().some(([, x]) => x.reference) || X.approved ? '' : 'hidden'}><summary>${icon('image')} Characters, locations and shot plan</summary>
      <div class="xp-cards">${entries().map(([kind, x], i) => `<div class="xp-card">
        ${x.reference ? `<a href="/api/cast/${x.reference}" target="_blank" rel="noopener"><img src="/api/cast/${x.reference}" alt="${esc(x.name)} reference"></a>` : '<div class="xp-noimg">no reference yet</div>'}
        <small class="meta">${KIND[kind]}${x.saved ? ' · saved character' : ''}</small><b>${esc(x.name)}</b>
        <details><summary>Edit identity</summary>${MAIN[kind].map((f) => `<label>${f}<input data-e="${i}" data-field="${f}" value="${esc(x[f])}"></label>`).join('')}
        ${x.reference ? `<label>Change in the picture<input data-change="${i}" placeholder="e.g. a longer blue coat"></label>` : ''}</details>
        <div class="xp-acts">
        ${x.reference ? `<label class="xp-appr ${x.approved ? 'on' : ''}">${icon('circle-check')}<input type="checkbox" data-appr="${i}" ${x.approved ? 'checked' : ''}><span>${x.approved ? 'Approved' : 'Approve this picture'}</span></label>` : ''}
        <button type="button" class="btn" data-ref="${i}">${icon(x.reference ? 'rotate' : 'image')} ${x.reference ? 'Redraw' : 'Draw'}</button>
        ${kind === 'character' && x.approved ? `<button type="button" class="btn" data-save="${i}">${icon('save')} Save</button>` : ''}</div></div>`).join('')}</div>
      <details><summary>Shot plan</summary>${p.takes.map((t, n) => `<div class="xp-take"><p class="meta">Clip ${n + 1} · ${t.seconds} s</p>${t.shots.map((s) => `<div class="xp-shot"><p><b>${esc(s.id.replace('sh', 'Shot '))}</b> ${s.start}–${s.end} s · ${esc(s.title)}</p>
        ${s.narration ? `<p>“${esc(s.narration)}”</p>` : '<p class="meta">silent shot</p>'}
        <div class="xp-row"><label>Framing<select data-shot="${s.id}" data-k="framing">${Object.entries(framings).map(([k, l]) => `<option value="${k}" ${k === s.framing ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label>Camera<select data-shot="${s.id}" data-k="move">${moves.map((m) => `<option ${m === s.move ? 'selected' : ''}>${m}</option>`).join('')}</select></label></div>
        <p class="meta">${s.move !== 'static' && s.why ? 'Why: ' + esc(s.why) + '<br>' : ''}${s.acting ? 'Intention: ' + esc(s.acting.intent) + '<br>' : ''}${s.timeline.map((x) => `${x.from}–${x.to} s ${esc(x.what)}`).join('<br>')}${s.look ? '<br>Look at: ' + esc(s.look) : ''}${s.gesture ? '<br>Gesture: ' + esc(s.gesture.kind + (s.gesture.target ? ' → ' + s.gesture.target : '')) : ''}${s.moves?.length ? '<br>Background: ' + esc(s.moves.join('; ')) : ''}${s.fx ? `<br>${icon('volume')} ${esc(s.fx.name)} at ${s.fx.at} s: ${esc(s.fx.event)}${s.fx.use === false ? ' <b>· left out</b>: ' + esc(s.fx.why) : ''}` : ''}</p></div>`).join('')}</div>`).join('')}</details>
      </details>
`;
    const at = (i) => entries()[+i];
    if (bud) wireBudget(bud);
    if ($('xpPlanBody')) $('xpPlanBody').ontoggle = (e) => { planOpen = e.target.open; }; // collapsed to start with; stays as you leave it while you edit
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
    $('xpUse').onclick = (e) => { planSeen = true; const body = $('xpPlanBody'); if (body) body.hidden = false; return during(e.currentTarget, 'Preparing the scenes…', use); };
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
    box.innerHTML = `<div class="dreview"><div class="dr-h"><b>Graphics · ${marks.length}</b>${waiting ? `<span class="xp-chip warn">${waiting} to place</span>` : ''}<span class="xp-chip">Auto</span></div>
      <p class="meta">Drawn when the film is stitched, so changing them costs no new video. ${waiting ? `<b>${waiting} still need${waiting > 1 ? '' : 's'} a place on the picture</b> and ${waiting > 1 ? 'stay' : 'stays'} out of the film until placed.` : ''}</p>
      <div class="xp-sugg"><span class="meta">Suggest graphics with AI · up to ${S.money(0.01)} a tap</span><button type="button" class="btn" data-ai="cheap" title="The everyday text model">${icon('zap')}<span>Cheap</span></button><button type="button" class="btn" data-ai="best" title="The planner's model">${icon('brain')}<span>Best</span></button></div>
      <details id="xpGfxBody" ${gfxOpen ? 'open' : ''}><summary>Edit graphics</summary>${rows.filter((x) => x.s.narration).map((x) => `<div class="xp-take"><p class="meta">Clip ${x.n + 1} · “${esc(x.s.narration)}”</p>
        ${(x.s.marks || []).map((m) => `<div class="xp-row xp-mark"><select data-m="${m.id}" data-f="type" aria-label="Graphic type">${Object.entries(types).map(([k, v]) => `<option value="${k}" ${k === m.type ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>
          <input data-m="${m.id}" data-f="on" value="${esc(m.on)}" placeholder="appears on the word…" aria-label="Appears on the word">${input(m)}
          ${!needs(m) && info.graphics[m.type]?.spot ? `<button type="button" class="btn" data-place="${m.id}">${m.x != null ? icon('circle-check') + ' Moved' : 'Move panel (optional)'}</button>` : ''}
          ${needs(m) ? `<button type="button" class="btn" data-place="${m.id}">${isPlaced(m) ? icon('circle-check') + ' Placed' : 'Place' + (m.target ? ' on ' + esc(m.target) : '')}</button>` : ''}
          <button type="button" class="btn" data-drop="${m.id}" aria-label="Remove graphic">${icon('circle-x')}</button></div>
          ${placing?.id === m.id ? `<div class="xp-place"><p class="meta">Tap ${!needs(m) ? 'where the middle of the panel should go' : needs(m) === 2 ? 'the two places (start, then end)' : 'the thing to point at'}.</p><div class="xp-pic">${placing.video ? `<video src="${placing.url}" muted playsinline preload="auto"></video>` : `<img src="${placing.url}" alt="First frame of the clip">`}${placing.points.map((p) => `<span style="left:${p[0] * 100}%;top:${p[1] * 100}%"></span>`).join('')}</div>${placing.video ? '<input type="range" id="xpScrub" min="0" max="1000" aria-label="Moment in the clip">' : ''}</div>` : ''}`).join('')}
        ${(x.s.marks || []).length < 3 ? `<button type="button" class="btn xp-addg" data-add="${x.s.id}">${icon('target')} Add a graphic</button>` : ''}</div>`).join('')}</details>
      ${ready ? `<div class="actions"><button type="button" class="btn primary" id="xpRestitch">${icon('film')} Stitch again with these graphics (no new video)</button></div>` : ''}</div>`;
    if ($('xpGfxBody')) $('xpGfxBody').ontoggle = (e) => { gfxOpen = e.target.open; }; // collapsed to start with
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
    box.querySelectorAll('[data-ai]').forEach((b) => b.onclick = () => during(b, 'Thinking…', async () => {
      const j = await api('/graphics', { plan: X.plan, sound: X.opts.sound, direction: X.opts.direction, tier: b.dataset.ai });
      X.plan = j.plan; keep(); drawPlan(); note(j.added ? `${j.added} graphic(s) suggested by the ${b.dataset.ai} model.` : 'That model found nothing in the narration that needs a graphic.');
    }));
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

  const state = () => (X.draft ? { opts: X.opts, idea: X.idea, draft: X.draft, scriptOk: X.scriptOk, plan: X.plan, data: X.data, approved: X.approved, frames: X.frames, map: X.map } : null);
  function load(saved) { if (!PAGE) return; X = saved ? { ...blank(), ...saved, opts: { ...blank().opts, ...saved.opts } } : { ...blank(), opts: X.opts }; if (X.opts.look === 'book') X.opts.look = 'clips'; draw(); }
  const reset = () => { if (PAGE) store.set('storyExplainer', ''); }; // "Start a new story"
  // a standard plan replaces whatever this format had loaded
  function applied(j) { if (!j.explainer) { X.approved = false; } }

  function init(p) {
    page = p; setUp();
    if (!PAGE) return;
    try { const kept = JSON.parse(store.get('storyExplainer') || 'null'); if (kept) { X = { ...blank(), ...kept, opts: { ...blank().opts, ...kept.opts } }; if (X.opts.look === 'book') X.opts.look = 'clips'; } } catch {}
    { const pick = store.get('storyLookPick'); store.set('storyLookPick', ''); if (pick && pick !== (X.opts.look || 'clips') && ART[pick] && pick !== 'film') { setLook(pick); keep(); } }
    $('ttsModel').addEventListener('change', draw);
    // arriving from the Story page's picker while this page is already loaded: take the look it picked (no reload)
    addEventListener('message', (e) => { if (e.origin !== location.origin || !e.data || e.data.shell !== 'shown') return; resumeLooks(); const pick = store.get('storyLookPick'); if (!pick) return; store.set('storyLookPick', ''); if (pick !== (X.opts.look || 'clips') && ART[pick] && pick !== 'film' && !busy) { setLook(pick); keep(); draw(); } });
    draw();
    api('', undefined, 'GET').then((j) => { info = j; draw(); }).catch((e) => note(e.message, true));
    S.models().then((v) => { vmInfo = v; if (X.map && isBook()) drawBook(); });
    Promise.all([fetch('/api/mapdoc').then((r) => r.json()).catch(() => null), fetch('/api/illus').then((r) => r.json()).catch(() => null), fetch('/api/archive').then((r) => r.json()).catch(() => null), fetch('/api/documentary').then((r) => r.json()).catch(() => null)]).then(([a, b, c, d]) => { mapInfo = a; bookInfo = b; archiveInfo = c; docInfo = d; draw(); if (X.map?.id) pollMap(); if (X.map?.anim && Object.values(X.map.anim.jobs || {}).some((j) => j.status === 'pending')) animWait(); });
  }
  window.explainer = { page: PAGE, init, active, selected: () => PAGE, frame, frameCost, generateBody, stitchBody, showResult, state, load, applied, reset };
})();
