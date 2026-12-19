// Core's camera: record up to a minute in 1080p (swapped in parts of up to 15 s, then joined), pick an influencer, confirm the price once, and the finished swap arrives in the chat.
// The swap itself is the existing face swap (routes/faceswap.js): upload to /api/swap/source, start with /api/swap, follow with /api/jobs/<id>.
(() => {
  const MAX = 60, PART = 15;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'tool'; btn.id = 'camBtn';
  btn.title = 'Record a video and swap in your influencer'; btn.setAttribute('aria-label', btn.title);
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3.2"/></svg>';
  $('send').before(btn); // beside the send button, not inside the + menu

  const css = document.createElement('style');
  css.textContent = `
  .cam{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#000;color:#fff;overflow:hidden}
  .cam[open]{display:flex;flex-direction:column}
  .cam video{flex:1;min-height:0;width:100%;object-fit:contain;background:#000}
  .cam video.mirror{transform:scaleX(-1)}
  .cam .top{position:absolute;left:0;right:0;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;padding:calc(10px + env(safe-area-inset-top,0px)) 14px 10px}
  .cam .pill{padding:7px 13px;border-radius:999px;background:rgba(0,0,0,.55);font-size:13px;font-variant-numeric:tabular-nums}
  .cam .pill.rec{background:#e5484d}
  .cam .ib{width:42px;height:42px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;font-size:20px;cursor:pointer}
  .cam .bot{padding:14px 16px calc(18px + env(safe-area-inset-bottom,0px));display:grid;gap:12px;background:#0b0f18}
  .cam .shut{justify-self:center;width:74px;height:74px;border-radius:50%;border:4px solid #fff;background:transparent;padding:5px;cursor:pointer}
  .cam .shut i{display:block;width:100%;height:100%;border-radius:50%;background:#e5484d;transition:border-radius .2s,transform .2s}
  .cam .shut.on i{border-radius:12px;transform:scale(.62)}
  .cam .shut:disabled{opacity:.4;cursor:default}
  .cam .who{display:flex;gap:10px;overflow-x:auto;padding-bottom:2px}
  .cam .who button{flex:none;width:76px;border:2px solid transparent;border-radius:16px;background:#171e2d;color:#cfd8e8;padding:6px 4px;font:500 12px inherit;cursor:pointer}
  .cam .who button.on{border-color:#4f8bff;color:#fff}
  .cam .who img{display:block;width:56px;height:56px;margin:0 auto 5px;border-radius:50%;object-fit:cover}
  .cam .who span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cam select{width:100%;height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:#171e2d;color:#fff;padding:0 12px}
  .cam label.ok{text-transform:none;letter-spacing:0;font-weight:400;display:flex;gap:10px;align-items:flex-start;font-size:13px;color:#aab6ca}
  .cam .acts2{display:flex;gap:10px}
  .cam .acts2 button{height:48px;border-radius:14px;border:0;cursor:pointer;font:600 15px inherit;background:#1f2a3d;color:#fff;padding:0 18px}
  .cam .acts2 button.go{flex:1;background:linear-gradient(135deg,#6ee7d8,#4f8bff);color:#07101c}
  .cam .acts2 button:disabled{opacity:.5;cursor:default}
  .cam .msg2{font-size:13px;color:#ff8f9c}.cam .msg2:empty{display:none}
  .cam [hidden]{display:none!important}
  .swapv{margin-top:10px}
  .swapv video{display:block;width:100%;max-width:300px;border-radius:16px;background:#000}
  .swapv .st{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--mute)}
  .swapv .st i{width:16px;height:16px;border-radius:50%;border:2px solid currentColor;border-top-color:transparent;animation:camSpin .8s linear infinite}
  .swapv a{display:inline-block;margin-top:8px}
  .swapv .pick{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;max-width:300px}
  .swapv .pick button{min-width:0;text-align:center;padding:11px 6px;border-radius:14px;border:1px solid var(--line);background:transparent;color:inherit;font:inherit;cursor:pointer}
  .swapv .pick button:active{border-color:#4fd1c5}
  .swapv .pick button:disabled{opacity:.5;cursor:default}
  .swapv .pick b{font-size:14px;font-weight:600}.swapv .pick small{font-size:12px;color:var(--mute)}
  @keyframes camSpin{to{transform:rotate(360deg)}}`;
  document.head.appendChild(css);

  const d = document.createElement('dialog');
  d.className = 'cam'; d.setAttribute('aria-label', 'Camera');
  d.innerHTML = `
    <div class="top"><button type="button" class="ib" data-x aria-label="Close">✕</button><span class="pill" data-info>Starting camera…</span><button type="button" class="ib" data-flip aria-label="Switch camera">⟲</button></div>
    <video data-live muted playsinline autoplay></video><video data-take playsinline loop controls hidden></video>
    <div class="bot" data-rec><button type="button" class="shut" data-shut aria-label="Record" disabled><i></i></button><div class="msg2" data-err1></div></div>
    <div class="bot" data-review hidden>
      <div class="who" data-who></div>
      <select data-voice aria-label="Voice"><option value="keep">Keep my voice</option><option value="auto">Change my voice to fit them (free)</option><option value="real">A real voice for them (a few cents more)</option></select>
      <label class="ok"><input type="checkbox" data-ok> This is me, or I have permission from everyone in the video and from the person I'm swapping in.</label>
      <div class="msg2" data-err2></div>
      <div class="acts2"><button type="button" data-again>Retake</button><button type="button" class="go" data-go>Send to Core</button></div>
    </div>`;
  document.body.appendChild(d);
  const q = (s) => d.querySelector(s), live = q('[data-live]'), take = q('[data-take]'), info = q('[data-info]'), shut = q('[data-shut]');
  let stream = null, rec = null, blob = null, facing = 'user', timer = null, infs = [], who = null, opening = 0, discard = false, took = 0;
  const label = () => 'Send to Core';
  const partsOf = (a) => a.parts || [a];
  const price = (a, part) => partsOf(a).reduce((t, x) => t + 0.05 * x.secs + (a.voice === 'real' ? 0.005 * x.secs : 0) + (part === 'face' || x.holding || x.hands || x.sunglasses || x.eyesUnsure ? 0.07 : 0), 0);

  const stopStream = () => { opening++; if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; live.srcObject = null; };
  async function startCam() {
    stopStream(); const mine = opening;
    shut.disabled = true; info.textContent = 'Starting camera…'; q('[data-err1]').textContent = '';
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: true });
      if (mine !== opening || !d.open) return s.getTracks().forEach((t) => t.stop()); // closed or flipped while the phone was asking
      stream = s; live.srcObject = s; live.classList.toggle('mirror', facing === 'user');
      const v = s.getVideoTracks()[0].getSettings(), p = Math.min(v.width || 0, v.height || 0);
      info.textContent = 'Live' + (p ? ' · ' + p + 'p' : '');
      shut.disabled = false;
    } catch (e) {
      info.textContent = 'No camera';
      q('[data-err1]').textContent = e && e.name === 'NotAllowedError' ? 'Allow the camera and microphone for this site, then open this again.' : 'The camera could not start: ' + ((e && e.message) || e);
    }
  }
  function mode(review) {
    q('[data-rec]').hidden = review; q('[data-review]').hidden = !review; live.hidden = review; take.hidden = !review; q('[data-flip]').hidden = review;
    if (!review) { if (take.src) URL.revokeObjectURL(take.src); take.removeAttribute('src'); blob = null; startCam(); }
  }
  function record() {
    const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const parts = []; discard = false;
    rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8e6 });
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => {
      clearInterval(timer); shut.classList.remove('on'); info.classList.remove('rec');
      const t = rec.mimeType; rec = null;
      if (discard || !d.open) return;
      blob = new Blob(parts, { type: t }); took = Math.min(MAX, (Date.now() - t0) / 1000);
      q('[data-go]').textContent = label();
      stopStream(); mode(true); info.textContent = 'Your take';
      take.src = URL.createObjectURL(blob); take.play().catch(() => {});
      loadWho();
    };
    rec.start(500);
    shut.classList.add('on'); info.classList.add('rec'); q('[data-flip]').hidden = true;
    const t0 = Date.now();
    const tick = () => { const s = (Date.now() - t0) / 1000; info.textContent = '● ' + s.toFixed(0) + ' / ' + MAX + ' s'; if (s >= MAX && rec && rec.state === 'recording') rec.stop(); };
    tick(); timer = setInterval(tick, 250);
  }
  async function loadWho() {
    const box = q('[data-who]'), err = q('[data-err2]'); err.textContent = '';
    try {
      const j = await (await fetch('/api/influencers')).json();
      infs = (j.influencers || []).filter((p) => p.image);
    } catch { infs = []; }
    if (!infs.some((p) => p.id === who)) who = infs.length ? infs[0].id : null;
    box.innerHTML = infs.map((p) => `<button type="button" data-id="${esc(p.id)}" class="${p.id === who ? 'on' : ''}"><img src="${esc(p.image)}" alt=""><span>${esc(p.name)}</span></button>`).join('');
    if (!infs.length) err.textContent = 'You have no influencer with a picture yet. Add one on the Influencers page first.';
  }
  const money = (n) => '$' + n.toFixed(2);
  // the video goes into the chat and Core asks what to swap; nothing is paid until that is answered
  async function make() {
    const err = q('[data-err2]'), go = q('[data-go]'), p = infs.find((x) => x.id === who);
    err.textContent = '';
    if (!p) return void (err.textContent = 'Pick an influencer first.');
    if (!q('[data-ok]').checked) return void (err.textContent = 'Tick the box above first.');
    go.disabled = true; go.textContent = 'Uploading…';
    try {
      const eng = await (await fetch('/api/swap/engines')).json();
      if (!eng.ready) throw new Error('Face swap needs FAL_KEY set on the server first.');
      const n = Math.max(1, Math.ceil((took - 0.5) / PART)), len = n > 1 ? took / n : PART, parts = [];
      for (let k = 0; k < n; k++) {
        go.textContent = n > 1 ? 'Uploading part ' + (k + 1) + ' of ' + n + '…' : 'Uploading…';
        const r = await fetch('/api/swap/source' + (n > 1 ? '?start=' + (k * len).toFixed(3) + '&len=' + len.toFixed(3) : ''), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
        const src = await r.json().catch(() => ({})); if (!r.ok) throw new Error(src.error || 'The upload failed.');
        const one = { token: src.token, secs: Math.max(1, Math.ceil(src.duration)) };
        go.textContent = 'Looking at your video…';
        try { // which frame to build the face on, sunglasses, anything in the hand; the swap still works if this fails
          const c = await fetch('/api/swap/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: src.token }) });
          if (c.ok) Object.assign(one, await c.json());
        } catch {}
        parts.push(one);
      }
      const ask = { ...parts[0], inf: p.id, name: p.name, voice: q('[data-voice]').value };
      if (n > 1) Object.assign(ask, { parts, secs: parts.reduce((t, x) => t + x.secs, 0), sunglasses: parts.some((x) => x.sunglasses), eyesUnsure: parts.some((x) => x.eyesUnsure) });
      d.close(); blob = null;
      msgs.push({ role: 'user', content: 'Swap me in this video with ' + p.name });
      msgs.push({ role: 'assistant', content: 'Got your video. Should I swap your full body with ' + p.name + ', or only your face?' + (ask.sunglasses || ask.eyesUnsure ? '\n\n' + (ask.sunglasses ? 'You have sunglasses on, so ' : 'I could not see your eyes clearly open in this video, so ') + p.name + ' will wear dark sunglasses too. Eyes made up for a video often come out shut. For real eyes, record again with your eyes open and no sunglasses.' : ''), swap: { ask } });
      save(); render(); toBottom();
    } catch (x) {
      if (!d.open) d.showModal();
      err.textContent = x.message;
    } finally { go.disabled = false; go.textContent = label(); }
  }
  let starting = false;
  async function start(m, part, said) {
    if (starting || !m.swap || !m.swap.ask) return; starting = true;
    const a = m.swap.ask; $('err').textContent = '';
    document.querySelectorAll('.swapv .pick button').forEach((b) => { b.disabled = true; });
    try {
      const S = window.studio, title = part === 'face' ? 'Put ' + a.name + "'s face on you?" : 'Put ' + a.name + ' in your video?';
      if (S && S.confirmSpend && !(await S.confirmSpend({ title, total: price(a, part), rows: [['Length', a.secs + ' s']] }))) return;
      const ids = [];
      for (const x of partsOf(a)) {
        let j = {}, ok = false;
        try {
          const r = await fetch('/api/swap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: x.token, engine: 'pixverse', consent: true, voice: a.voice, part, keyframe: x.keyframe, holding: x.holding, hands: x.hands, sunglasses: !!(x.sunglasses || x.eyesUnsure), influencer_id: a.inf, title: 'Camera: ' + a.name }) });
          j = await r.json().catch(() => ({})); ok = r.ok;
        } catch (e) { j = { error: e.message }; }
        if (!ok) throw new Error((j.error || 'The swap could not start.') + (ids.length ? ' ' + ids.length + ' of ' + partsOf(a).length + ' parts had already started; you will find them in History.' : ''));
        ids.push(j.id);
      }
      m.swap = { token: a.token };
      msgs.push({ role: 'user', content: said || (part === 'face' ? 'Only my face' : 'Full body') });
      msgs.push({ role: 'assistant', content: 'On it. I am putting ' + a.name + (part === 'face' ? "'s face on you" : ' into your video') + '. It takes a few minutes, and it will appear right here.', swap: ids.length > 1 ? { ids, title: 'Camera: ' + a.name } : { id: ids[0] } });
      if (said) { $('input').value = ''; $('input').dispatchEvent(new Event('input')); }
      save(); render(); toBottom(); follow();
    } catch (x) { $('err').textContent = x.message; }
    finally { starting = false; document.querySelectorAll('.swapv .pick button').forEach((b) => { b.disabled = false; }); }
  }
  const waiting = () => { const m = msgs[msgs.length - 1]; return m && m.swap && m.swap.ask ? m : null; };
  $('chat').addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-swap-part]'), m = waiting(); if (b && m) start(m, b.dataset.swapPart); });
  // a typed answer to the question is taken here; anything else goes to Core as usual
  const coreSend = window.send;
  window.send = function (text, genre) {
    const m = waiting(), t = String(text || '').toLowerCase();
    if (m && t.length < 80) {
      const face = /\bface\b/.test(t), body = /\b(full|body|whole|person|everything)\b/.test(t);
      if (face !== body) return start(m, face ? 'face' : 'person', String(text).trim());
    }
    return coreSend(text, genre);
  };

  // what a message with a swap shows under its text
  window.swapCard = (s) => s.ask
    ? `<div class="swapv"><video src="/api/swap/source/${esc(s.ask.token)}.mp4" controls playsinline preload="metadata"></video><div class="pick"><button type="button" data-swap-part="person"><b>Full body</b></button><button type="button" data-swap-part="face"><b>Only my face</b></button></div></div>`
    : s.token ? `<div class="swapv"><video src="/api/swap/source/${esc(s.token)}.mp4" controls playsinline preload="metadata"></video></div>`
    : s.url
    ? `<div class="swapv"><video src="${esc(s.url)}" controls playsinline preload="metadata"></video><a class="btn" href="${esc(s.url)}?download=1">Download</a></div>`
    : s.error ? `<div class="swapv"><div class="st">That didn't work: ${esc(s.error)}</div></div>`
    : '<div class="swapv"><div class="st" role="status"><i></i>Making your video…</div></div>';
  // jobs still running are followed until they end, also after a reload
  let following = false;
  async function follow() {
    if (following) return; following = true;
    for (;;) {
      const open = msgs.filter((m) => m.swap && (m.swap.id || m.swap.ids) && !m.swap.url && !m.swap.error);
      if (!open.length) break;
      for (const m of open) {
        try {
          if (m.swap.ids) {
            const all = await Promise.all(m.swap.ids.map(async (id) => { const r = await fetch('/api/jobs/' + id); return r.status === 404 ? { status: 'gone' } : r.json(); }));
            const bad = all.find((x) => ['gone', 'failed', 'cancelled'].includes(x.status));
            if (bad) m.swap.error = bad.status === 'gone' ? 'the server no longer has one of the parts. Check History.' : 'one part failed: ' + String(bad.error || bad.status).slice(0, 200) + '. The finished parts are in History.';
            else if (all.every((x) => x.status === 'completed')) {
              const r = await fetch('/api/swap/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: m.swap.ids, title: m.swap.title }) }), j = await r.json().catch(() => ({}));
              if (r.ok) m.swap.url = j.url; else m.swap.error = String(j.error || 'the parts could not be joined').slice(0, 240);
            } else continue;
            save(); render(); dispatchEvent(new Event('spend-changed')); continue;
          }
          const r = await fetch('/api/jobs/' + m.swap.id), j = await r.json();
          if (r.status === 404) m.swap.error = 'the server no longer has this job. Check History.';
          else if (j.status === 'completed') m.swap.url = j.videoUrl;
          else if (j.status === 'failed' || j.status === 'cancelled') m.swap.error = String(j.error || j.status).slice(0, 240);
          else continue;
          save(); render(); dispatchEvent(new Event('spend-changed'));
        } catch { /* a network blip: asked again on the next round */ }
      }
      await new Promise((ok) => setTimeout(ok, 4000));
    }
    following = false;
  }

  btn.onclick = () => {
    if (!navigator.mediaDevices || !window.MediaRecorder) return void ($('err').textContent = 'This browser cannot record video here.');
    d.showModal(); if (blob) { mode(true); loadWho(); } else mode(false);
  };
  d.addEventListener('close', () => { discard = true; if (rec && rec.state === 'recording') rec.stop(); clearInterval(timer); stopStream(); take.pause(); });
  q('[data-x]').onclick = () => d.close();
  q('[data-flip]').onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; startCam(); };
  shut.onclick = () => { if (rec) rec.stop(); else if (stream) record(); };
  q('[data-again]').onclick = () => mode(false);
  q('[data-go]').onclick = make;
  q('[data-voice]').onchange = () => { q('[data-go]').textContent = label(); };
  q('[data-who]').onclick = (e) => { const b = e.target.closest('[data-id]'); if (!b) return; who = b.dataset.id; d.querySelectorAll('[data-who] button').forEach((x) => x.classList.toggle('on', x === b)); };
  window.swapFollow = follow; // an earlier chat opened from history may still have a video being made
  render(); follow();
})();
