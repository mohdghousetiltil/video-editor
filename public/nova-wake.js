// "Hey Nova" on the device, with a wake-word model trained with openWakeWord (ONNX). Nothing is uploaded: the microphone sound
// stays in this page and only a score comes out. It is used by nova-voice.js in standby (after "goodbye Nova" or 30 s of
// quiet) and only when all three model files are on the site:
//   /wake/melspectrogram.onnx   and   /wake/embedding_model.onnx   (openWakeWord's shared feature models)
//   /wake/hey_nova.onnx         (the trained "Hey Nova" model)
// Without them it reports "not ready" and nothing changes. The steps match openWakeWord's own streaming code: 16 kHz audio
// in 80 ms chunks -> mel spectrogram (scaled /10 + 2) -> one 96-number embedding per chunk from the last 76 mel frames ->
// the wake model reads the last 16 embeddings and gives a score from 0 to 1.
(function () {
  'use strict';
  const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
  const FILES = { mel: '/wake/melspectrogram.onnx', emb: '/wake/embedding_model.onnx', word: '/wake/hey_nova.onnx' };
  const RATE = 16000, CHUNK = 1280, CONTEXT = 480, MEL_WIN = 76, EMB_WIN = 16, THRESHOLD = 0.5, QUIET_AFTER = 2000;
  let ready, sessions = null;

  const loadScript = (src) => new Promise((ok, bad) => { if (window.ort) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('could not load ' + src)); document.head.appendChild(s); });
  // all three files there? (asked once per page)
  function isReady() {
    if (!ready) ready = Promise.all(Object.values(FILES).map((f) => fetch(f, { method: 'HEAD', cache: 'no-store' }).then((r) => r.ok && !/text\/html/.test(r.headers.get('content-type') || '')).catch(() => false))).then((all) => all.every(Boolean));
    return ready;
  }
  async function load() {
    if (sessions) return sessions;
    await loadScript(ORT + 'ort.min.js');
    window.ort.env.wasm.wasmPaths = ORT;
    window.ort.env.wasm.numThreads = 1;
    const make = (f) => window.ort.InferenceSession.create(f, { executionProviders: ['wasm'] });
    const [mel, emb, word] = await Promise.all([make(FILES.mel), make(FILES.emb), make(FILES.word)]);
    sessions = { mel, emb, word };
    return sessions;
  }

  // the detector itself, without the microphone, so it can be driven with any 16 kHz sound (tests feed it directly)
  function detector(s, onWake) {
    const T = window.ort.Tensor, raw = [], mel = [], emb = [];
    for (let i = 0; i < MEL_WIN; i++) mel.push(new Float32Array(32).fill(1)); // openWakeWord starts its mel buffer with ones
    let pending = new Float32Array(0), busy = false, quietUntil = 0;
    const run = async (sess, data, dims) => { const out = await sess.run({ [sess.inputNames[0]]: new T('float32', data, dims) }); return out[sess.outputNames[0]]; };
    async function chunk(c) { // c: 1280 samples, -1..1
      for (const v of c) raw.push(v * 32767); // the models were trained on 16-bit sample values
      if (raw.length > CHUNK + CONTEXT) raw.splice(0, raw.length - CHUNK - CONTEXT);
      const m = await run(s.mel, Float32Array.from(raw), [1, raw.length]);
      const frames = m.dims[m.dims.length - 2];
      for (let f = 0; f < frames; f++) { const row = new Float32Array(32); for (let k = 0; k < 32; k++) row[k] = m.data[f * 32 + k] / 10 + 2; mel.push(row); }
      if (mel.length > 970) mel.splice(0, mel.length - 970);
      const win = new Float32Array(MEL_WIN * 32); mel.slice(-MEL_WIN).forEach((row, i) => win.set(row, i * 32));
      const e = await run(s.emb, win, [1, MEL_WIN, 32, 1]);
      emb.push(Float32Array.from(e.data.slice(0, 96)));
      if (emb.length > EMB_WIN) emb.shift();
      if (emb.length < EMB_WIN) return 0;
      const all = new Float32Array(EMB_WIN * 96); emb.forEach((x, i) => all.set(x, i * 96));
      const score = (await run(s.word, all, [1, EMB_WIN, 96])).data[0];
      if (score >= THRESHOLD && Date.now() >= quietUntil) { quietUntil = Date.now() + QUIET_AFTER; onWake(score); }
      return score;
    }
    // any length of sound in; whole chunks are scored in order, one at a time (a slow device skips nothing, it just lags)
    async function feed(samples) {
      const next = new Float32Array(pending.length + samples.length); next.set(pending); next.set(samples, pending.length); pending = next;
      if (busy) return; busy = true;
      try { while (pending.length >= CHUNK) { const c = pending.slice(0, CHUNK); pending = pending.slice(CHUNK); await chunk(c); } } finally { busy = false; }
    }
    return { feed, chunk };
  }

  // listen on the microphone until stop(); onWake runs once per "Hey Nova"
  async function listen(onWake) {
    const s = await load();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: RATE }); // the browser resamples the microphone to 16 kHz
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream), node = ctx.createScriptProcessor(2048, 1, 1), d = detector(s, onWake);
    node.onaudioprocess = (e) => { d.feed(Float32Array.from(e.inputBuffer.getChannelData(0))); };
    src.connect(node); node.connect(ctx.destination); // it writes silence; it only runs while connected
    let stopped = false;
    return {
      stop: async () => { if (stopped) return; stopped = true; try { node.disconnect(); src.disconnect(); } catch {} stream.getTracks().forEach((t) => t.stop()); try { await ctx.close(); } catch {} },
    };
  }

  window.NovaWake = { isReady, load, listen, detector, FILES, THRESHOLD };
})();
