// Nova Voice on the chat page: tap the microphone and talk. What you say goes through the normal chat (same conversation, memory and
// tools); Nova's reply is spoken sentence by sentence while the next one is made. Talk over Nova and it stops at once. Tap again, say
// "goodbye Nova" or "stop listening", or leave the page, and the microphone is off. Nothing is sent until you have actually spoken.
// One controller owns every state: off, listening, hearing, thinking, speaking.
(() => {
  const send = document.getElementById('send'); if (!send || window.vd0Guest) return;
  const RATE = 16000, PRE = 0.35, END_SIL = 0.8, MAX_SEC = 60, START_MS = 160, BARGE_MS = 260, SAY_MAX = 600;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'tool nova-mic'; btn.id = 'novaMic';
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
  send.parentNode.insertBefore(btn, send);
  const css = document.createElement('style');
  css.textContent = '.nova-mic[data-state="listening"],.nova-mic[data-state="hearing"],.nova-mic[data-state="thinking"],.nova-mic[data-state="speaking"]{box-shadow:0 0 0 2px var(--cyan,#22d3ee) inset;color:var(--cyan,#22d3ee)}';
  css.textContent += '.nova-mic[data-state="standby"]{box-shadow:0 0 0 1px var(--cyan,#22d3ee) inset;color:var(--cyan,#22d3ee);opacity:.7}';
  document.head.appendChild(css);
  const LABEL = { off: 'Talk to Nova', standby: 'Say "Hey Nova". Tap to turn off', listening: 'Listening. Tap to stop', hearing: 'Hearing you', thinking: 'Nova is thinking', speaking: 'Nova is speaking. Talk to interrupt' };
  const input = document.getElementById('input'), err = (t) => { const e = document.getElementById('err'); if (e) e.textContent = t || ''; };
  const holder = input ? input.placeholder : '';

  // the start screen's orb floats over the page while voice is on: it swells with the sound (you, or Nova speaking) and sits still while
  // Nova thinks. Same liquid shader as public/login.html; no WebGL shows the CSS gradient. Tapping it turns voice off.
  const orb = document.createElement('div'); orb.className = 'nova-orb'; orb.setAttribute('role', 'button'); orb.setAttribute('aria-label', 'Nova voice is on. Tap to stop');
  orb.innerHTML = '<canvas></canvas>'; document.body.appendChild(orb);
  css.textContent += '.nova-orb{position:fixed;left:0;top:0;width:64px;height:64px;border-radius:50%;overflow:hidden;z-index:60;cursor:grab;touch-action:none;-webkit-tap-highlight-color:transparent;' +
    'background:linear-gradient(#fcffff 25%,#B9A6FF 55%,#9275FF);box-shadow:0 0 18px 4px rgba(170,150,255,.55),0 0 44px 10px rgba(146,117,255,.3);opacity:0;pointer-events:none;transform:scale(.6);transition:opacity .25s ease,transform .25s ease}' +
    '.nova-orb.drag{cursor:grabbing}' +
    '.nova-orb.on{opacity:1;pointer-events:auto;transform:scale(var(--lv,1))}.nova-orb.on.live{transition:opacity .25s ease}.nova-orb canvas{display:block;width:100%;height:100%}';
  let level = 0, shown = 0, orbRaf = 0, analyser = null, abuf = null, drawOrb = null, orbT = 0, orbLast = 0;
  (function () { // the shader, set up once; drawn only while the orb shows
    const c = orb.querySelector('canvas'), gl = c.getContext('webgl', { antialias: true, alpha: true }); if (!gl) return;
    const frag = ['precision mediump float;', 'uniform vec2 u_resolution; uniform float u_time; uniform vec3 u_color;',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123); }',
      'float noise(vec2 p){ vec2 i=floor(p), f=fract(p), u=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }',
      'float fbm(vec2 p){ float v=0.0, a=0.6; for(int i=0;i<3;i++){ v+=a*noise(p); p*=2.0; a*=0.5; } return v; }',
      'void main(){ vec2 uv = gl_FragCoord.xy / u_resolution.xy; float t = u_time * 0.22;',
      '  vec2 drift = vec2(sin(t) + 0.6*sin(t*1.7+1.3), cos(t*0.8) + 0.6*cos(t*1.3+2.1)); vec2 p = vec2(uv.x*1.8, uv.y) + drift*0.7;',
      '  vec2 q = vec2(fbm(p+drift), fbm(p+vec2(3.2,1.5)-drift)); float f = fbm(p + 1.2*q);',
      '  float shade = clamp(clamp(1.0-uv.y,0.0,1.0) + (f-0.5)*0.8*smoothstep(0.0,0.3,uv.y), 0.0, 1.0); vec3 white = vec3(0.99,1.0,1.0);',
      '  vec3 col = mix(white, mix(white,u_color,0.5), smoothstep(0.28,0.52,shade)); col = mix(col, u_color, smoothstep(0.58,0.88,shade));',
      '  float edge = smoothstep(0.5, 0.49, distance(uv, vec2(0.5))); gl_FragColor = vec4(col*edge, edge); }'].join('\n');
    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 a_pos; void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }')); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return; gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'a_pos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const px = Math.round(64 * Math.min(window.devicePixelRatio || 1, 2)); c.width = c.height = px; gl.viewport(0, 0, px, px);
    gl.uniform2f(gl.getUniformLocation(pr, 'u_resolution'), px, px); gl.uniform3f(gl.getUniformLocation(pr, 'u_color'), 0x92 / 255, 0x75 / 255, 1);
    const time = gl.getUniformLocation(pr, 'u_time');
    drawOrb = (t) => { gl.uniform1f(time, t); gl.drawArrays(gl.TRIANGLES, 0, 6); };
  })();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function orbLoop(now) {
    const dt = Math.min(now - (orbLast || now), 50) / 1000; orbLast = now;
    // the sound now: Nova's voice from the player, otherwise your microphone level; nothing while Nova thinks
    let lv = 0;
    if (state === 'speaking' && analyser) { analyser.getFloatTimeDomainData(abuf); let s = 0; for (let i = 0; i < abuf.length; i++) s += abuf[i] * abuf[i]; lv = Math.sqrt(s / abuf.length) * 4; }
    else if (state === 'listening' || state === 'hearing') lv = Math.max(0, level - floor * 1.5) * 6;
    lv = Math.min(1, lv);
    shown += (lv - shown) * (lv > shown ? 0.35 : 0.12); // rises quickly, settles softly: no flicker
    if (!still) orb.style.setProperty('--lv', (1 + shown * 0.14).toFixed(3));
    orbT += dt * (state === 'thinking' ? 0.5 : 1 + shown * 3); // the liquid stirs with the sound and slows while Nova thinks
    if (drawOrb) drawOrb(still ? 0 : orbT);
    orbRaf = requestAnimationFrame(orbLoop);
  }
  // it can be dragged anywhere above the message box; where you leave it is remembered. A tap (no drag) turns voice off.
  const SIZE = 64, POS = 'novaOrbPos';
  const box = (() => { let el = input || send; while (el && send && !el.contains(send)) el = el.parentElement; return el && el !== document.body ? el : send; })(); // the whole message box
  const boxTop = () => { const t = box ? box.getBoundingClientRect().top : innerHeight; return t > 0 ? t : innerHeight; };
  function orbMove(x, y) { // x, y: the orb's top-left, kept on screen and above the box
    x = Math.max(8, Math.min(innerWidth - SIZE - 8, x)); y = Math.max(8, Math.min(boxTop() - SIZE - 16, y));
    orb.style.left = x + 'px'; orb.style.top = y + 'px'; return [x, y];
  }
  function orbPlace() {
    let p = null; try { p = JSON.parse(localStorage.getItem(POS)); } catch {}
    if (p && isFinite(p.fx) && isFinite(p.fy)) orbMove(p.fx * innerWidth, p.fy * innerHeight);
    else orbMove((innerWidth - SIZE) / 2, boxTop() - SIZE - 28); // first time: just above the box, in the middle
  }
  addEventListener('resize', () => { if (orbRaf) orbPlace(); });
  let grab = null, dragged = false;
  orb.addEventListener('pointerdown', (e) => { const b = orb.getBoundingClientRect(); grab = { dx: e.clientX - b.left, dy: e.clientY - b.top, x0: e.clientX, y0: e.clientY }; dragged = false; orb.setPointerCapture(e.pointerId); });
  orb.addEventListener('pointermove', (e) => {
    if (!grab) return;
    if (!dragged && Math.hypot(e.clientX - grab.x0, e.clientY - grab.y0) < 6) return;
    dragged = true; orb.classList.add('drag');
    orbMove(e.clientX - grab.dx, e.clientY - grab.dy); // follows the finger directly: no lag
  });
  const drop = () => { if (!grab) return; grab = null; orb.classList.remove('drag');
    if (dragged) { const b = orb.getBoundingClientRect(); try { localStorage.setItem(POS, JSON.stringify({ fx: b.left / innerWidth, fy: b.top / innerHeight })); } catch {} } };
  orb.addEventListener('pointerup', drop); orb.addEventListener('pointercancel', drop);
  function orbShow(on) {
    if (on) orbPlace();
    orb.classList.toggle('on', on);
    if (on && !orbRaf) { orbLast = 0; orbRaf = requestAnimationFrame(orbLoop); setTimeout(() => orb.classList.add('live'), 260); }
    if (!on) { orb.classList.remove('live'); cancelAnimationFrame(orbRaf); orbRaf = 0; shown = 0; orb.style.removeProperty('--lv'); }
  }
  orb.addEventListener('click', () => { if (dragged) { dragged = false; return; } stop(); });

  let state = 'off', ctx = null, stream = null, node = null, src = null;
  let floor = 0.01, loud = 0, quiet = 0, rec = null, pre = [], turn = 0, playing = null, queue = [];
  const set = (s) => { state = s; orbShow(s !== 'off' && s !== 'standby'); btn.dataset.state = s; btn.setAttribute('aria-label', LABEL[s]); btn.title = LABEL[s]; if (input) input.placeholder = s === 'off' ? holder : LABEL[s] + '…'; };
  set('off');

  async function start() {
    err('');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch { err('Allow the microphone to talk to Nova, or type instead.'); return; }
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    if (!analyser) { analyser = ctx.createAnalyser(); analyser.fftSize = 512; abuf = new Float32Array(analyser.fftSize); analyser.connect(ctx.destination); }
    src = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(2048, 1, 1);
    node.onaudioprocess = (e) => frame(e.inputBuffer.getChannelData(0));
    src.connect(node); node.connect(ctx.destination); // the processor only runs when connected; it writes silence
    floor = 0.01; loud = quiet = 0; rec = null; pre = []; idleAt = Date.now();
    set('listening');
  }
  // "Hey Nova": Porcupine listens on the device (nothing is uploaded) whenever voice is off after a spoken goodbye or 30 s of quiet.
  // It turns on by itself once the server has a Picovoice key and keyword; without them nothing changes. Tapping the mic ends it all.
  const PV = 'https://cdn.jsdelivr.net/npm/@picovoice/porcupine-web@4.0.1/+esm', WVP = 'https://cdn.jsdelivr.net/npm/@picovoice/web-voice-processor@4.0.10/+esm',
    PARAMS = 'https://cdn.jsdelivr.net/gh/Picovoice/porcupine@v4.0/lib/common/porcupine_params.pv', IDLE = 30000;
  let wake = null, wakeCfg, idleAt = 0;
  async function wakeOn() {
    if (wake) return true;
    try {
      if (wakeCfg === undefined) { const r = await fetch('/api/core/voice/wake'); const j = await r.json().catch(() => ({})); wakeCfg = r.ok && j.key ? j : null; }
      if (!wakeCfg) return false;
      const [{ PorcupineWorker }, { WebVoiceProcessor }] = await Promise.all([import(PV), import(WVP)]);
      const w = await PorcupineWorker.create(wakeCfg.key, [{ base64: wakeCfg.keyword, label: 'hey nova' }], () => { if (state === 'standby') { wakeOff(); start(); } }, { publicPath: PARAMS });
      await WebVoiceProcessor.subscribe(w); wake = { w, WebVoiceProcessor };
      return true;
    } catch (e) { console.warn('Hey Nova is not available:', e && e.message); wakeCfg = null; return false; }
  }
  async function wakeOff() { const x = wake; wake = null; if (!x) return; try { await x.WebVoiceProcessor.unsubscribe(x.w); await x.w.release(); } catch {} }
  async function standby() { stop(); if (await wakeOn()) set('standby'); }

  function stop() {
    turn++; hush();
    try { node && node.disconnect(); src && src.disconnect(); } catch {}
    if (stream) stream.getTracks().forEach((t) => t.stop());
    node = src = stream = null; rec = null; set('off');
  }

  // every ~128 ms of microphone sound: track the room's noise, find the start and end of speech, and notice talking over Nova
  function frame(f) {
    const copy = new Float32Array(f), ms = (f.length / ctx.sampleRate) * 1000;
    let sum = 0; for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    const rms = Math.sqrt(sum / f.length); level = rms;
    if (!rec) { floor = rms < floor ? floor * 0.9 + rms * 0.1 : floor * 0.995 + rms * 0.005; pre.push(copy); while (pre.length * f.length > PRE * ctx.sampleRate) pre.shift(); }
    const talking = rms > Math.max(state === 'speaking' ? 0.05 : 0.018, floor * (state === 'speaking' ? 5 : 3));
    if (state === 'thinking') { idleAt = Date.now(); return; } // Nova is answering: what you say now is not recorded
    if (state === 'speaking') idleAt = Date.now();
    else if (state === 'listening' && !rec && Date.now() - idleAt > IDLE && wakeCfg !== null) { idleAt = Infinity; standby(); return; } // quiet for 30 s: back to "Hey Nova"
    if (!rec) {
      loud = talking ? loud + ms : 0;
      if (loud >= (state === 'speaking' ? BARGE_MS : START_MS)) {
        if (state === 'speaking') { turn++; hush(); } // talked over: stop now, and no late sentence of the old reply plays
        rec = [...pre]; quiet = 0; set('hearing');
      }
      return;
    }
    rec.push(copy); idleAt = Date.now();
    quiet = talking ? 0 : quiet + ms;
    const secs = rec.length * f.length / ctx.sampleRate;
    if (quiet >= END_SIL * 1000 || secs >= MAX_SEC) { const r = rec; rec = null; loud = 0; heard(r); }
  }

  async function heard(chunks) {
    const my = ++turn; set('thinking');
    let text = '';
    try {
      const r = await fetch('/api/core/voice/hear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio: wav(chunks, ctx.sampleRate) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Couldn\'t hear that.');
      text = String(j.text || '').trim();
    } catch (e) { err(e.message); if (state !== 'off') set('listening'); return; }
    if (my !== turn || state === 'off') return;
    if (!text || text.split(/\s+/).length < 1) { set('listening'); return; }
    if (/\b(good ?bye|bye),? nova\b|\bstop listening\b/i.test(text)) { standby(); return; } // "Hey Nova" brings it back
    window.novaVoiceTurn = true;
    try { await window.send(text); } finally { window.novaVoiceTurn = false; }
    if (my !== turn || state === 'off') return;
    const reply = typeof window.novaLastReply === 'function' ? window.novaLastReply() : '';
    if (!reply) { set('listening'); return; }
    speak(reply, my);
  }

  // the reply in sentences: the first is asked for at once, the next while one plays
  function speak(text, my) {
    let t = String(text).replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim();
    const long = t.length > SAY_MAX;
    if (long) { t = t.slice(0, SAY_MAX); const cut = Math.max(t.lastIndexOf('. '), t.lastIndexOf('? '), t.lastIndexOf('! ')); t = (cut > 80 ? t.slice(0, cut + 1) : t) + ' The rest is on screen.'; }
    const parts = (t.match(/[^.!?]+[.!?]+["')\]]?|\S[^.!?]*$/g) || [t]).map((s) => s.trim()).filter(Boolean);
    const lines = []; for (const p of parts) { if (lines.length && (lines[lines.length - 1].length < 40 || p.length < 12)) lines[lines.length - 1] += ' ' + p; else lines.push(p); }
    queue = lines.map((line) => ({ line, audio: null }));
    set('speaking');
    const fetchOne = (q) => q.audio || (q.audio = fetch('/api/core/voice/say', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: q.line }) })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Nova\'s voice failed.'); return ctx.decodeAudioData(await r.arrayBuffer()); }));
    (async () => {
      for (let i = 0; i < queue.length; i++) {
        if (my !== turn) return;
        let buf; try { buf = await fetchOne(queue[i]); if (queue[i + 1]) fetchOne(queue[i + 1]).catch(() => {}); } catch (e) { err(e.message); break; }
        if (my !== turn) return;
        await new Promise((done) => { const s = ctx.createBufferSource(); s.buffer = buf; s.connect(analyser || ctx.destination); s.onended = done; playing = s; s.start(); });
        playing = null;
      }
      if (my === turn && state !== 'off') set('listening');
    })();
  }
  function hush() { queue = []; if (playing) { try { playing.onended = null; playing.stop(); } catch {} playing = null; } if (state === 'speaking') set('listening'); }

  // 16 kHz mono 16-bit WAV, base64
  function wav(chunks, rate) {
    const n = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
    const step = rate / RATE, len = Math.floor(n / step), buf = new ArrayBuffer(44 + len * 2), v = new DataView(buf);
    const w = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * 2, true);
    for (let i = 0; i < len; i++) { const s = Math.max(-1, Math.min(1, all[Math.floor(i * step)])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    let bin = ''; const bytes = new Uint8Array(buf); for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  btn.addEventListener('click', () => { if (state === 'off') start(); else { wakeOff(); stop(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state !== 'off') { wakeOff(); stop(); } }); // no listening in the background
  window.novaVoice = { get state() { return state; }, stop };
})();
