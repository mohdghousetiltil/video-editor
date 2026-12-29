// Add Persona to Video: the one card both Nova's chat and UGC Life show (no page of its own).
// The host keeps the card's state (Nova in the chat message, Life in this browser) and redraws it with AddPersona.card(state);
// clicks inside go to AddPersona.click(button, state, update), and AddPersona.follow(list, update) keeps running work up to date.
// Every step is the server's (routes/faceswap.js, /api/swap/add): what the card says is happening is what the server reports.
(function () {
  if (window.AddPersona) return;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ic = (n) => (window.studio && studio.ic ? studio.ic(n) : '');
  const usd = (x) => '$' + (Number(x) || 0).toFixed(2);
  const css = document.createElement('style');
  css.textContent = `
  .ap{margin:10px 0 2px;padding:14px;border-radius:14px;border:1px solid var(--c-line,#2a3346);background:rgba(22,28,42,.72);font-family:Jost,var(--font-body,sans-serif);color:var(--c-text,#E6ECF5);display:grid;gap:12px;text-align:left;max-width:560px}
  .ap h4,.ap label,.ap label span,.ap p,.ap-btn{text-transform:none!important;letter-spacing:normal!important}
  .ap h4{margin:0;font-family:Urbanist,var(--font-ui,sans-serif);font-size:16px;font-weight:700;letter-spacing:.01em}
  .ap p{margin:0;font-size:13.5px;line-height:1.5;color:var(--c-mute,#9AA6B8)}
  .ap video{width:100%;max-height:46vh;border-radius:10px;background:#000;display:block}
  .ap-who{display:flex;align-items:center;gap:10px;font-size:13.5px}.ap-who img{width:38px;height:38px;border-radius:50%;object-fit:cover;border:1px solid var(--c-line-strong,#3a4458)}
  .ap textarea{width:100%;min-height:84px;box-sizing:border-box;resize:vertical;padding:11px 12px;border-radius:10px;border:1px solid var(--c-line,#2a3346);background:var(--c-bg-deep,#10151f);color:var(--c-text,#E6ECF5);font:inherit;font-size:15px;line-height:1.45}
  .ap textarea:focus{outline:none;border-color:var(--c-primary,#42D6D0)}
  .ap-ex{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:-4px 0 0}.ap-ex::-webkit-scrollbar{display:none}
  .ap-ex button{flex:none;padding:6px 11px;border-radius:999px;border:1px solid var(--c-line,#2a3346);background:transparent;color:var(--c-mute,#9AA6B8);font:500 12.5px Outfit,var(--font-ui,sans-serif);cursor:pointer;white-space:nowrap}
  .ap-ex button:hover{border-color:var(--c-primary,#42D6D0);color:var(--c-text,#E6ECF5)}
  .ap-ok{display:flex;gap:9px;align-items:flex-start;font-size:13px;color:var(--c-mute,#9AA6B8);cursor:pointer}.ap-ok input{margin-top:3px;accent-color:var(--c-primary,#42D6D0)}
  .ap-go{display:grid;gap:8px}
  .ap-btn{display:flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:0 16px;border-radius:12px;border:1px solid var(--c-primary,#42D6D0);background:var(--c-primary,#42D6D0);color:var(--c-ink,#0b1220);font:600 14.5px Outfit,var(--font-ui,sans-serif);cursor:pointer;transition:transform .12s ease,opacity .15s}
  .ap-btn:active{transform:scale(.98)}.ap-btn:disabled{opacity:.5;cursor:default}
  .ap-btn.alt{background:transparent;color:var(--c-primary,#42D6D0)}
  .ap-btn svg{width:17px;height:17px}.ap-btn small{font:500 12.5px Outfit,var(--font-ui,sans-serif);opacity:.8}
  .ap-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}@media (max-width:520px){.ap-row{grid-template-columns:1fr}} /* on a phone each button gets the full width: no squeezed words */
  .ap-steps{list-style:none;margin:0;padding:0;display:grid;gap:9px}
  .ap-steps li{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--c-mute,#9AA6B8)}
  .ap-steps li i{flex:none;width:18px;height:18px;border-radius:50%;border:1.5px solid var(--c-line-strong,#3a4458);display:grid;place-items:center}
  .ap-steps li.now{color:var(--c-text,#E6ECF5)}.ap-steps li.now i{border-color:var(--c-primary,#42D6D0);border-top-color:transparent;animation:apSpin .9s linear infinite}
  .ap-steps li.done i{background:var(--c-primary,#42D6D0);border-color:var(--c-primary,#42D6D0);color:var(--c-ink,#0b1220)}.ap-steps li.done i svg{width:11px;height:11px}
  @keyframes apSpin{to{transform:rotate(1turn)}}@media (prefers-reduced-motion:reduce){.ap-steps li.now i{animation:none;border-top-color:var(--c-primary,#42D6D0)}}
  .ap-board{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;margin:0 -14px;padding:0 14px}.ap-board::-webkit-scrollbar{display:none}
  .ap-f{flex:0 0 78%;max-width:300px;scroll-snap-align:start;display:grid;gap:6px}
  .ap-f a{position:relative;display:block;border-radius:10px;overflow:hidden;border:1px solid var(--c-line,#2a3346);background:#000}
  .ap-f a img{display:block;width:100%;aspect-ratio:var(--ar,9/16);object-fit:cover}
  .ap-f a .was{position:absolute;left:6px;bottom:6px;width:30%;aspect-ratio:var(--ar,9/16);object-fit:cover;border-radius:6px;border:1.5px solid rgba(255,255,255,.85);box-shadow:0 2px 8px rgba(0,0,0,.5)}
  .ap-f a b{position:absolute;right:6px;top:6px;padding:2px 8px;border-radius:999px;background:rgba(11,18,32,.78);font:600 11.5px Outfit,var(--font-ui,sans-serif);color:#fff}
  .ap-f span{font-size:12.5px;line-height:1.4;color:var(--c-mute,#9AA6B8)}
  .ap-tl{margin:0;padding:0;list-style:none;display:grid;gap:6px;font-size:13px}.ap-tl li{display:grid;grid-template-columns:62px 1fr;gap:8px;color:var(--c-text,#E6ECF5)}.ap-tl li b{font:600 12px Outfit,var(--font-ui,sans-serif);color:var(--c-primary,#42D6D0);padding-top:1px}
  .ap details summary{cursor:pointer;font:600 13px Outfit,var(--font-ui,sans-serif);color:var(--c-primary,#42D6D0);list-style:none}.ap details summary::-webkit-details-marker{display:none}
  .ap details[open] summary{margin-bottom:8px}
  .ap-note{font-size:12.5px;padding:8px 10px;border-radius:9px;border-left:3px solid var(--c-highlight,#FFB454);background:rgba(255,180,84,.07);color:var(--c-text,#E6ECF5)}
  .ap-note.bad{border-color:var(--c-alert,#FF7185);background:rgba(255,113,133,.08)}.ap-note.ok{border-color:var(--c-ok,#4ADE80);background:rgba(74,222,128,.07)}
  .ap-err{font-size:13px;color:var(--c-alert,#FF7185)}`;
  document.head.appendChild(css);

  const api = async (path, body) => {
    const r = await fetch('/api/swap/add' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong (' + r.status + ').'), { status: r.status });
    return j;
  };
  // the examples, written around what the owner might ask (names left out on purpose: the persona is the one picked)
  const EXAMPLES = ['Walk into the room and sit beside the man', 'Stand behind the counter and talk to the person there', 'Walk alongside the person in the video', 'Sit on the empty chair and look at the camera', 'Dance beside the person in the video'];
  const STEPS = [['frames', 'Reading the whole video'], ['people', 'Finding the people in it'], ['scene', 'Understanding movement, space and light, and planning where {name} goes'], ['previews', 'Drawing the storyboard']];
  const ORDER = ['queued', 'frames', 'people', 'scene', 'previews', 'ready'];

  function steps(v) {
    const at = Math.max(1, ORDER.indexOf(v.stage));
    return `<ul class="ap-steps" role="status">${STEPS.map(([k, label], i) => {
      const n = ORDER.indexOf(k), cls = at > n ? 'done' : at === n ? 'now' : '';
      const txt = label.replace('{name}', esc(v.name)) + (k === 'previews' && at === n ? ` (${v.previewsDone || 0} of ${v.previewCount})` : '');
      return `<li class="${cls}"><i>${cls === 'done' ? ic('check') : ''}</i>${txt}</li>`;
    }).join('')}</ul>`;
  }
  function board(v) {
    return `<div class="ap-board">${v.storyboard.map((f) => `<figure class="ap-f" style="margin:0"><a href="${esc(f.preview || f.frame)}" target="_blank" rel="noopener" aria-label="Open the preview at ${f.at} seconds">
      <img src="${esc(f.preview || f.frame)}" alt="Preview at ${f.at} s" loading="lazy">${f.preview ? `<img class="was" src="${esc(f.frame)}" alt="The original frame">` : ''}<b>${Number(f.at).toFixed(1)} s</b></a>
      <span>${esc(f.persona || f.moment)}</span></figure>`).join('')}</div>`;
  }
  function planText(p) {
    const tl = (p.timeline || []).filter((s) => s.action || s.persona);
    return `${p.strategy ? `<p>${esc(p.strategy)}</p>` : ''}
      ${tl.length ? `<ul class="ap-tl">${tl.map((s) => `<li><b>${s.from.toFixed(0)}–${s.to.toFixed(0)} s</b><span>${esc([s.persona, s.action].filter(Boolean).join(': '))}</span></li>`).join('')}</ul>` : ''}
      <details><summary>What VD0 understood</summary><div style="display:grid;gap:8px">
        ${p.summary ? `<p>${esc(p.summary)}</p>` : ''}
        ${(p.people || []).length ? `<p><b style="color:var(--c-text)">People:</b> ${p.people.map((x) => esc(x.who + (x.doing ? ', ' + x.doing : ''))).join('; ')}</p>` : ''}
        ${p.scene && (p.scene.camera || p.scene.light) ? `<p><b style="color:var(--c-text)">Camera:</b> ${esc(p.scene.camera)}${p.scene.cameraNote ? ', ' + esc(p.scene.cameraNote) : ''}. <b style="color:var(--c-text)">Light:</b> ${esc(p.scene.light)}</p>` : ''}
        ${p.persona && p.persona.clothing ? `<p><b style="color:var(--c-text)">Wearing:</b> ${esc(p.persona.clothing)}</p>` : ''}
        ${(p.risks || []).length ? `<p><b style="color:var(--c-text)">Could look wrong:</b> ${esc(p.risks.join('; '))}</p>` : ''}
        ${(p.uncertain || []).length ? `<p><b style="color:var(--c-text)">Not sure about:</b> ${esc(p.uncertain.join('; '))}</p>` : ''}
      </div></details>`;
  }
  const btn = (act, icon, label, cost, alt, dis) => `<button type="button" class="ap-btn${alt ? ' alt' : ''}" data-ap-act="${act}"${dis ? ' disabled' : ''}>${ic(icon)}${label}${cost != null ? ` <small>≈ ${usd(cost)}</small>` : ''}</button>`;
  const editor = (s, v) => `<label style="display:grid;gap:6px"><h4>What would you like ${esc(s.who.name)} to do in this video?</h4>
      <textarea data-ap-text rows="3" maxlength="600" placeholder="e.g. ${esc(EXAMPLES[0])}">${esc(s.draft != null ? s.draft : (v && v.action) || s.action || '')}</textarea></label>
      <div class="ap-ex">${EXAMPLES.map((x) => `<button type="button" data-ap-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;

  // the card for one state: {key, token, who:{id,name,image}, action?, consent?, plan? (the server's view), job?, video?, err?, editing?}
  function card(s) {
    const v = s.plan, who = `<div class="ap-who">${s.who.image ? `<img src="${esc(s.who.image)}" alt="">` : ''}<span>Placing <b>${esc(s.who.name)}</b> in your video</span></div>`;
    let body = '';
    if (!v) { // 1. what should they do
      body = `${s.token ? `<video src="/api/swap/source/${esc(s.token)}.mp4" controls playsinline preload="metadata"></video>` : ''}${who}${editor(s)}
        <label class="ap-ok"><input type="checkbox" data-ap-ok${s.consent ? ' checked' : ''}><span>I may use this video, and ${esc(s.who.name)} is my persona.</span></label>
        <p>VD0 reads the whole video first, then shows you ${s.n || '2 to 4'} preview frames to approve. The video is only made after you approve it.</p>
        <div class="ap-go">${btn('plan', 'sparkles', 'Plan the scene', s.costs ? s.costs.plan : null, false, !s.token)}</div>`;
    } else if (v.stage === 'failed') {
      body = `${who}<p class="ap-err">That didn't work: ${esc(v.error || 'the plan could not be made')}.</p><div class="ap-row">${btn('retry', 'refresh', 'Try again', v.costs.plan)}${btn('edit', 'pen', 'Change it', null, true)}</div>`;
    } else if (v.stage !== 'ready') { // 2. the real steps, as the server reports them
      body = `${who}<h4>Planning your scene</h4>${steps(v)}<p>This takes about a minute. You can leave and come back.</p>`;
    } else if (s.editing) {
      body = `${who}${editor(s, v)}<div class="ap-row">${btn('replan', 'sparkles', 'Plan again', v.costs.plan)}${btn('cancel', 'x', 'Cancel', null, true)}</div>`;
    } else if (!v.plan.feasible) { // the request cannot happen in this video: the problem and a realistic version
      body = `${who}<h4>This can't happen in this video as asked</h4><p>${esc(v.plan.problem)}</p>
        ${v.plan.alternative ? `<div class="ap-note">${esc(v.plan.alternative)}</div><div class="ap-row">${btn('useAlt', 'check', 'Use this instead', v.costs.plan)}${btn('edit', 'pen', 'Change it', null, true)}</div>` : `<div class="ap-go">${btn('edit', 'pen', 'Change it', null, true)}</div>`}`;
    } else if (!v.jobId && !s.video) { // 3. the storyboard to approve
      body = `<h4>Your scene is ready for review.</h4>${board(v)}${planText(v.plan)}
        ${v.trimmed ? '<p>The video model edits up to 15 seconds, so the first 15 seconds of your video are used.</p>' : ''}
        <div class="ap-go">${btn('approve', 'film', 'Approve and make the video', v.costs.video)}
        <div class="ap-row">${btn('edit', 'pen', 'Edit instructions', null, true)}${btn('previews', 'refresh', 'New previews', v.costs.previews, true)}</div></div>`;
    } else if (s.video) { // 5. the finished video
      const c = v.check;
      body = `<video src="${esc(s.video)}" controls playsinline preload="metadata"></video>
        ${c ? c.notes.map((n) => `<div class="ap-note ${c.verdict === 'good' ? 'ok' : c.verdict === 'failed' ? 'bad' : ''}">${esc(n)}</div>`).join('') : ''}
        <p>Saved in History.</p>
        <div class="ap-go"><a class="ap-btn" href="${esc(s.video)}?download=1">${ic('download')}Download</a>
        <div class="ap-row">${btn('again', 'refresh', 'Make it again', v.costs.video, true)}${btn('edit', 'pen', 'Another version', null, true)}</div></div>`;
    } else if (s.jobErr) {
      body = `${who}<p class="ap-err">The video didn't work: ${esc(s.jobErr)}</p><div class="ap-row">${btn('again', 'refresh', 'Try again', v.costs.video)}${btn('edit', 'pen', 'Change it', null, true)}</div>`;
    } else { // 4. the video being made: only what the job reports
      body = `${who}<h4>Making your video</h4><ul class="ap-steps" role="status"><li class="done"><i>${ic('check')}</i>Storyboard approved</li><li class="now"><i></i>${s.jobStatus === 'in_progress' ? 'The video model is working on it' : 'Waiting for the video model to start'}</li><li><i></i>Checking the result</li></ul><p>It takes a few minutes and appears right here.</p>`;
    }
    return `<div class="ap" data-ap="${esc(s.key)}" style="--ar:${v && v.W ? v.W + '/' + v.H : '9/16'}">${body}${s.err ? `<p class="ap-err">${esc(s.err)}</p>` : ''}</div>`;
  }

  // a click inside a card; update(state) saves it and redraws
  async function click(b, s, update) {
    const root = b.closest('.ap'), text = root && root.querySelector('[data-ap-text]');
    if (b.dataset.apEx) { s.draft = b.dataset.apEx; update(s); return; }
    const act = b.dataset.apAct; if (!act) return;
    const said = (text ? text.value : s.draft || '').trim();
    s.err = '';
    const busy = (on) => { b.disabled = on; };
    try {
      busy(true);
      if (act === 'plan') {
        const ok = root.querySelector('[data-ap-ok]');
        if (said.length < 4) throw new Error('Say what ' + s.who.name + ' should do in the video.');
        if (!ok || !ok.checked) throw new Error('Tick the box first: the video is yours to use and ' + s.who.name + ' is your persona.');
        s.consent = true; s.action = said; s.draft = null;
        s.plan = await api('', { token: s.token, influencer_id: s.who.id, action: said, consent: true });
      } else if (act === 'retry') s.plan = await api('/' + s.plan.id + '/edit', { action: s.plan.action });
      else if (act === 'edit') { s.editing = true; s.draft = s.plan.action; }
      else if (act === 'cancel') { s.editing = false; s.draft = null; }
      else if (act === 'replan' || act === 'useAlt') {
        const action = act === 'useAlt' ? s.plan.plan.alternative : said;
        if (!action || action.length < 4) throw new Error('Say what ' + s.who.name + ' should do in the video.');
        s.plan = await api('/' + s.plan.id + '/edit', { action }); s.editing = false; s.draft = null; s.video = null; s.job = null; s.jobErr = null;
      } else if (act === 'previews') s.plan = await api('/' + s.plan.id + '/previews', {});
      else if (act === 'approve' || act === 'again') {
        s.video = null; s.jobErr = null; s.jobStatus = null;
        s.plan = await api('/' + s.plan.id + '/approve', act === 'again' ? { again: true } : {});
        s.job = s.plan.jobId;
        dispatchEvent(new Event('spend-changed'));
      }
    } catch (e) { s.err = e.message; }
    finally { busy(false); }
    update(s); follow.kick && follow.kick();
  }

  // keeps every card with running work up to date: the plan's steps, then the video job
  let timer = null;
  function follow(list, update) {
    follow.kick = () => { clearTimeout(timer); timer = setTimeout(tick, 1500); };
    async function tick() {
      let more = false;
      for (const s of list()) {
        try {
          if (s.plan && !['ready', 'failed'].includes(s.plan.stage)) {
            more = true; const v = await api('/' + s.plan.id);
            if (v.stage !== s.plan.stage || v.previewsDone !== s.plan.previewsDone) { s.plan = v; update(s); } else s.plan = v;
          } else if (s.job && !s.video && !s.jobErr) {
            more = true;
            const r = await fetch('/api/jobs/' + s.job), j = await r.json().catch(() => ({}));
            if (r.status === 404) s.jobErr = 'the server no longer has this job. Check History.';
            else if (j.status === 'completed') { s.video = j.videoUrl; try { s.plan = await api('/' + s.plan.id); } catch {} dispatchEvent(new Event('spend-changed')); }
            else if (j.status === 'failed' || j.status === 'cancelled') s.jobErr = String(j.error || j.status).slice(0, 240);
            else if (j.status !== s.jobStatus) { s.jobStatus = j.status; update(s); continue; }
            else continue;
            update(s);
          }
        } catch (e) { if (e && e.status === 404 && s.plan) { s.plan = { ...s.plan, stage: 'failed', error: 'that plan is no longer on the server. Start again with your video' }; update(s); } else more = true; } // a network blip: asked again next round
      }
      if (more) timer = setTimeout(tick, 3000);
    }
    follow.kick();
  }

  // the video into the swap's store (the same upload the face swap uses): a File, or a public link the server fetches
  async function upload(src) {
    const r = typeof src === 'string'
      ? await fetch('/api/swap/link?whole=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: src }) })
      : await fetch('/api/swap/source', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: src });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'The video could not be read.');
    return j; // {token, duration}
  }
  // the prices before a plan exists (the server's own numbers for this length)
  const costs = (secs) => api('?secs=' + encodeURIComponent(secs));

  // one listener on the host's container: clicks, the typed words (kept as they are typed, so a redraw never loses them) and the tick box
  function bind(el, find, update) {
    if (!el || el.__ap) return; el.__ap = true;
    const of = (t) => { const root = t.closest && t.closest('.ap[data-ap]'); return root ? find(root.dataset.ap) : null; };
    el.addEventListener('click', (e) => { const b = e.target.closest('button'), s = b && of(b); if (s && (b.dataset.apAct || b.dataset.apEx)) { e.stopPropagation(); click(b, s, update); } }, true);
    el.addEventListener('input', (e) => { const s = e.target.matches('[data-ap-text]') && of(e.target); if (s) s.draft = e.target.value; });
    el.addEventListener('change', (e) => { const s = e.target.matches('[data-ap-ok]') && of(e.target); if (s) s.consent = e.target.checked; });
  }

  window.AddPersona = { card, click, follow, upload, costs, bind, EXAMPLES };
})();
