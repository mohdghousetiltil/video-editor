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
  document.head.appendChild(css);
  const LABEL = { off: 'Talk to Nova', listening: 'Listening. Tap to stop', hearing: 'Hearing you', thinking: 'Nova is thinking', speaking: 'Nova is speaking. Talk to interrupt' };
  const input = document.getElementById('input'), err = (t) => { const e = document.getElementById('err'); if (e) e.textContent = t || ''; };
  const holder = input ? input.placeholder : '';

  let state = 'off', ctx = null, stream = null, node = null, src = null;
  let floor = 0.01, loud = 0, quiet = 0, rec = null, pre = [], turn = 0, playing = null, queue = [];
  const set = (s) => { state = s; btn.dataset.state = s; btn.setAttribute('aria-label', LABEL[s]); btn.title = LABEL[s]; if (input) input.placeholder = s === 'off' ? holder : LABEL[s] + '…'; };
  set('off');

  async function start() {
    err('');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch { err('Allow the microphone to talk to Nova, or type instead.'); return; }
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    src = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(2048, 1, 1);
    node.onaudioprocess = (e) => frame(e.inputBuffer.getChannelData(0));
    src.connect(node); node.connect(ctx.destination); // the processor only runs when connected; it writes silence
    floor = 0.01; loud = quiet = 0; rec = null; pre = [];
    set('listening');
  }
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
    const rms = Math.sqrt(sum / f.length);
    if (!rec) { floor = rms < floor ? floor * 0.9 + rms * 0.1 : floor * 0.995 + rms * 0.005; pre.push(copy); while (pre.length * f.length > PRE * ctx.sampleRate) pre.shift(); }
    const talking = rms > Math.max(state === 'speaking' ? 0.05 : 0.018, floor * (state === 'speaking' ? 5 : 3));
    if (state === 'thinking') return; // Nova is answering: what you say now is not recorded
    if (!rec) {
      loud = talking ? loud + ms : 0;
      if (loud >= (state === 'speaking' ? BARGE_MS : START_MS)) {
        if (state === 'speaking') { turn++; hush(); } // talked over: stop now, and no late sentence of the old reply plays
        rec = [...pre]; quiet = 0; set('hearing');
      }
      return;
    }
    rec.push(copy);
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
    if (/\b(good ?bye|bye),? nova\b|\bstop listening\b/i.test(text)) { stop(); return; }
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
        await new Promise((done) => { const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.onended = done; playing = s; s.start(); });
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

  btn.addEventListener('click', () => (state === 'off' ? start() : stop()));
  document.addEventListener('visibilitychange', () => { if (document.hidden && state !== 'off') stop(); }); // no listening in the background
  window.novaVoice = { get state() { return state; }, stop };
})();
