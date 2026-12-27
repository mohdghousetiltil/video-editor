// Nova Voice on the chat page: the orb (always on the Nova screen) is the only control. Tap it to talk; tap again to stop. Red is off,
// purple is on. Flick it and it glides. What you say goes through the normal chat (same conversation, memory and tools); Nova's reply
// is spoken sentence by sentence while the next one is made. Talk over Nova and it stops at once. Nothing is sent until you have spoken.
// One controller owns every state: off, listening, hearing, thinking, speaking.
(() => {
  const send = document.getElementById('send'); if (!send || window.vd0Guest) return;
  const RATE = 16000, PRE = 0.35, END_SIL = 0.8, MAX_SEC = 60, START_MS = 160, BARGE_MS = 260, SAY_MAX = 600;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'tool nova-mic'; btn.id = 'novaMic';
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
  // no microphone button in the box any more: the orb is the control (btn stays detached, for its labels)
  const css = document.createElement('style');
  css.textContent = '.nova-mic[data-state="listening"],.nova-mic[data-state="hearing"],.nova-mic[data-state="thinking"],.nova-mic[data-state="speaking"]{box-shadow:0 0 0 2px var(--cyan,#22d3ee) inset;color:var(--cyan,#22d3ee)}';
  css.textContent += '.nova-mic[data-state="standby"]{box-shadow:0 0 0 1px var(--cyan,#22d3ee) inset;color:var(--cyan,#22d3ee);opacity:.7}';
  document.head.appendChild(css);
  const LABEL = { off: 'Talk to Nova', standby: 'Say "Hey Nova". Tap to turn off', listening: 'Listening. Tap to stop', hearing: 'Hearing you', thinking: 'Nova is thinking', speaking: 'Nova is speaking. Talk to interrupt' };
  const input = document.getElementById('input'), err = (t) => { const e = document.getElementById('err'); if (e) e.textContent = t || ''; };
  const holder = input ? input.placeholder : '';

  // The orb is always on the Nova screen: red while voice is off, its usual purple while on. A tap turns voice on or off. While on it swells
  // with the sound (you, or Nova speaking) and sits still while Nova thinks. Drag it, or flick it and it glides, slowing to a soft stop;
  // it stays above the message box and where it stops is remembered. Off, it does not move by itself. Same liquid shader as login.html.
  const orb = document.createElement('div'); orb.className = 'nova-orb'; orb.setAttribute('role', 'button');
  orb.innerHTML = '<canvas></canvas>'; document.body.appendChild(orb);
  css.textContent += '.nova-orb{position:fixed;left:0;top:0;width:64px;height:64px;border-radius:50%;overflow:hidden;z-index:60;cursor:grab;touch-action:none;-webkit-tap-highlight-color:transparent;user-select:none;' +
    'background:linear-gradient(#fff6f6 25%,#FF9AA6 55%,#FF4D63);box-shadow:0 0 18px 4px rgba(255,110,130,.5),0 0 44px 10px rgba(255,77,99,.25);transform:scale(var(--lv,1));transition:box-shadow .3s ease,background .3s ease}' +
    '.nova-orb.on{background:linear-gradient(#fcffff 25%,#B9A6FF 55%,#9275FF);box-shadow:0 0 18px 4px rgba(170,150,255,.55),0 0 44px 10px rgba(146,117,255,.3)}' +
    '.nova-orb.drag{cursor:grabbing}.nova-orb:active{transition:box-shadow .3s ease,background .3s ease,transform .12s ease}.nova-orb canvas{display:block;width:100%;height:100%;pointer-events:none}';
  const RED = [1, 0.30, 0.39], PURPLE = [0x92 / 255, 0x75 / 255, 1];
  let level = 0, shown = 0, orbRaf = 0, analyser = null, abuf = null, drawOrb = null, orbT = 0, orbLast = 0, col = RED.slice();
  (function () { // the shader, set up once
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
    gl.uniform2f(gl.getUniformLocation(pr, 'u_resolution'), px, px);
    const time = gl.getUniformLocation(pr, 'u_time'), color = gl.getUniformLocation(pr, 'u_color');
    drawOrb = (t, k) => { gl.uniform3f(color, k[0], k[1], k[2]); gl.uniform1f(time, t); gl.drawArrays(gl.TRIANGLES, 0, 6); };
  })();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const voiceOn = () => state !== 'off' && state !== 'standby';

  // position and gliding
  const SIZE = 64, POS = 'novaOrbPos', FRICTION = 3.2; // a flick loses about 96% of its speed each second: a long, soft slide
  const box = (() => { let el = input || send; while (el && send && !el.contains(send)) el = el.parentElement; return el && el !== document.body ? el : send; })(); // the whole message box
  const boxTop = () => { const t = box ? box.getBoundingClientRect().top : innerHeight; return t > 0 ? t : innerHeight; };
  let px = 0, py = 0, vx = 0, vy = 0, gliding = false;
  const headBottom = () => { const h = document.querySelector('.pagehead'); return h ? Math.max(8, h.getBoundingClientRect().bottom + 8) : 8; }; // never over the title or its buttons
  const lim = () => { const y0 = headBottom(); return [8, innerWidth - SIZE - 8, y0, Math.max(y0, boxTop() - SIZE - 16)]; };
  function orbMove(x, y) { const [x0, x1, y0, y1] = lim(); px = Math.max(x0, Math.min(x1, x)); py = Math.max(y0, Math.min(y1, y)); orb.style.left = px + 'px'; orb.style.top = py + 'px'; }
  const save = () => { try { localStorage.setItem(POS, JSON.stringify({ fx: px / innerWidth, fy: py / innerHeight })); } catch {} };
  function orbPlace() {
    let p = null; try { p = JSON.parse(localStorage.getItem(POS)); } catch {}
    if (p && isFinite(p.fx) && isFinite(p.fy)) orbMove(p.fx * innerWidth, p.fy * innerHeight);
    else orbMove(innerWidth - SIZE - 20, boxTop() - SIZE - 28); // first time: just above the box, on the right
  }
  addEventListener('resize', () => orbPlace());

  // one frame loop, running only while something moves: voice on, a glide, or the colour changing
  function orbLoop(now) {
    const dt = Math.min(now - (orbLast || now), 50) / 1000; orbLast = now;
    if (gliding) { // momentum with friction; it bounces softly off the edges
      const [x0, x1, y0, y1] = lim(); let x = px + vx * dt, y = py + vy * dt;
      if (x < x0 || x > x1) { vx = -vx * 0.45; x = Math.max(x0, Math.min(x1, x)); }
      if (y < y0 || y > y1) { vy = -vy * 0.45; y = Math.max(y0, Math.min(y1, y)); }
      orbMove(x, y); const k = Math.exp(-FRICTION * dt); vx *= k; vy *= k;
      if (Math.hypot(vx, vy) < 12) { gliding = false; save(); }
    }
    let lv = 0;
    if (state === 'speaking' && analyser) { analyser.getFloatTimeDomainData(abuf); let s = 0; for (let i = 0; i < abuf.length; i++) s += abuf[i] * abuf[i]; lv = Math.sqrt(s / abuf.length) * 4; }
    else if (state === 'listening' || state === 'hearing') lv = Math.max(0, level - floor * 1.5) * 6;
    lv = Math.min(1, lv);
    shown += (lv - shown) * (lv > shown ? 0.35 : 0.12); // rises quickly, settles softly: no flicker
    if (!still) orb.style.setProperty('--lv', (1 + shown * 0.14).toFixed(3));
    const want = voiceOn() ? PURPLE : RED; let moving = false;
    for (let i = 0; i < 3; i++) { col[i] += (want[i] - col[i]) * Math.min(1, dt * 6); if (Math.abs(want[i] - col[i]) > 0.003) moving = true; }
    if (voiceOn()) orbT += dt * (state === 'thinking' ? 0.5 : 1 + shown * 3); // the liquid stirs with the sound; off, it is still
    if (drawOrb) drawOrb(still ? 0 : orbT, col);
    if (voiceOn() || gliding || moving || shown > 0.005) orbRaf = requestAnimationFrame(orbLoop);
    else { orbRaf = 0; orb.style.removeProperty('--lv'); }
  }
  const kick = () => { if (!orbRaf) { orbLast = 0; orbRaf = requestAnimationFrame(orbLoop); } };
  function orbState() {
    const on = voiceOn();
    orb.classList.toggle('on', on);
    orb.setAttribute('aria-label', on ? 'Nova voice is on. Tap to turn it off' : state === 'standby' ? 'Say "Hey Nova", or tap to talk' : 'Tap to talk to Nova');
    kick();
  }

  // drag, flick, tap
  let grab = null, dragged = false, trail = [];
  orb.addEventListener('pointerdown', (e) => { gliding = false; grab = { dx: e.clientX - px, dy: e.clientY - py, x0: e.clientX, y0: e.clientY }; dragged = false; trail = [[e.clientX, e.clientY, performance.now()]]; orb.setPointerCapture(e.pointerId); });
  orb.addEventListener('pointermove', (e) => {
    if (!grab) return;
    if (!dragged && Math.hypot(e.clientX - grab.x0, e.clientY - grab.y0) < 6) return;
    dragged = true; orb.classList.add('drag');
    orbMove(e.clientX - grab.dx, e.clientY - grab.dy); // follows the finger directly: no lag
    trail.push([e.clientX, e.clientY, performance.now()]); if (trail.length > 6) trail.shift();
  });
  const drop = (e) => {
    if (!grab) return; grab = null; orb.classList.remove('drag');
    if (!dragged) return;
    const t = performance.now(), recent = trail.filter((p) => t - p[2] < 100), a = recent[0], b = recent[recent.length - 1];
    if (a && b && b[2] - a[2] > 8) { vx = (b[0] - a[0]) / ((b[2] - a[2]) / 1000); vy = (b[1] - a[1]) / ((b[2] - a[2]) / 1000); } else vx = vy = 0;
    const sp = Math.hypot(vx, vy); if (sp > 3000) { vx *= 3000 / sp; vy *= 3000 / sp; }
    if (sp > 120) { gliding = true; kick(); } else save(); // a flick glides; a slow drag just stays where it is put
  };
  orb.addEventListener('pointerup', drop); orb.addEventListener('pointercancel', drop);
  orb.addEventListener('click', () => { if (dragged) { dragged = false; return; } if (voiceOn()) { wakeOff(); stop(); } else { wakeOff(); start(); } });
  orbPlace(); addEventListener('load', orbPlace); setTimeout(orbPlace, 1500); // again once the header is built, so it never starts over it

  let state = 'off', ctx = null, stream = null, node = null, src = null;
  let floor = 0.01, loud = 0, quiet = 0, rec = null, pre = [], turn = 0, playing = null, queue = [];
  const set = (s) => { state = s; orbState(); btn.dataset.state = s; btn.setAttribute('aria-label', LABEL[s]); btn.title = LABEL[s]; if (input) input.placeholder = s === 'off' ? holder : LABEL[s] + '…'; };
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
