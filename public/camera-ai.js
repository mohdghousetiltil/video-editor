// The camera's on-device AI: MediaPipe face landmarks and hand gestures run in this browser, never on the server.
// It draws the live picture into a canvas (zoomed and cropped to keep the face centred when auto-framing is on), draws a
// light face mesh and hint pills over it, reports an open palm held for a second, and keeps a timeline of sound, movement
// and talking while recording so the quiet start and end of a take can be trimmed.
// The model files are this app's own static files (cached for a year): /vendor/mediapipe/<version>/ and /models/mediapipe/.
// Without WebAssembly, the camera or the models, it reports that it is off and the camera works as before.
(() => {
  const VER = '1.5.0', BASE = '/vendor/mediapipe/' + VER;
  const FACE_MODEL = '/models/mediapipe/face_landmarker-f16-v1.task', HAND_MODEL = '/models/mediapipe/gesture_recognizer-f16-v1.task';
  const HOLD = 1000, GAP = 250, REARM = 400; // an open palm held 1 s counts once; it must be put down before the next one
  const phone = matchMedia('(pointer: coarse)').matches;
  let lib = null, models = null, cpuOnly = false; // the loaded models are shared by every camera opened on this page
  const glOk = () => { // a test context, given back at once (a browser allows only a few)
    try { const c = document.createElement('canvas'), g = c.getContext('webgl2') || c.getContext('webgl'); if (!g) return false; const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return true; } catch { return false; }
  };
  const supported = () => typeof WebAssembly === 'object' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && !!document.createElement('canvas').getContext;
  // why the AI could not start, in plain words for the camera screen
  function why(e) {
    const m = String((e && (e.message || e)) || '');
    if (/no WebAssembly/.test(m)) return 'this browser has WebAssembly switched off (Edge\'s "enhanced security", a work policy, or Lockdown Mode on an iPhone can do that)';
    if (/fetch|import|404|network|Failed to load|dynamically imported/i.test(m)) return 'the AI files could not be downloaded. Check the connection and press Retry';
    if (/memory|Aborted|OOM/i.test(m)) return 'this device ran out of memory for it. Close other tabs and press Retry';
    return 'it failed on this device (' + m.slice(0, 120) + ')';
  }
  const free = (L) => { if (L.worker) return; try { L.face.close(); } catch {} try { L.hand.close(); } catch {} };
  // the models run in a background worker (camera-ai-worker.js), so loading them never freezes the picture; a browser that
  // cannot start it runs them on the page as before
  let worker = null, noWorker = false, wseq = 0; const waiting = new Map();
  const endWorker = (err) => { for (const w of waiting.values()) w.no(err || new Error('the camera AI stopped')); waiting.clear(); if (worker) { try { worker.terminate(); } catch {} worker = null; } };
  function ask(msg, transfer) { return new Promise((ok, no) => { if (!worker) return no(new Error('the camera AI stopped')); const id = ++wseq; waiting.set(id, { ok, no }); worker.postMessage({ ...msg, id }, transfer || []); }); }
  function workerLoad(cpu) {
    if (typeof Worker !== 'function' || typeof createImageBitmap !== 'function') return Promise.reject(new Error('no background worker here'));
    if (!worker) {
      worker = new Worker('/camera-ai-worker.js');
      worker.onmessage = (e) => { const m = e.data || {}, w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); if (m.ok) w.ok(m); else w.no(new Error(m.error)); };
      worker.onerror = (e) => { e.preventDefault && e.preventDefault(); endWorker(new Error(e.message || 'the camera AI worker failed')); };
    }
    const abs = (u) => location.origin + u;
    return ask({ cmd: 'init', base: abs(BASE), face: abs(FACE_MODEL), hand: abs(HAND_MODEL), cpu }).then((m) => ({ worker: true, cpu: m.cpu, mesh: m.mesh }));
  }

  // cpu: skip the graphics chip (it failed while running on this device)
  async function load({ cpu = false } = {}) {
    if (cpu && !cpuOnly) { cpuOnly = true; const old = lib; lib = null; models = null; if (old) old.then(free, () => {}); }
    if (lib) return lib;
    lib = (async () => {
      if (!supported()) throw new Error('no WebAssembly here');
      if (!noWorker) {
        try { return (models = await workerLoad(cpuOnly)); }
        catch (e) { if (/memory|Aborted|OOM/i.test(String(e && e.message))) throw e; console.warn('camera AI: the background worker did not start, running on the page:', e); noWorker = true; endWorker(); }
      }
      const mp = await import(BASE + '/vision_bundle.mjs');
      const files = await mp.FilesetResolver.forVisionTasks(BASE + '/wasm');
      const make = async (Task, model, extra) => {
        for (const delegate of !cpuOnly && glOk() ? ['GPU', 'CPU'] : ['CPU']) { // the graphics chip first, the processor if that fails
          try { return Object.assign(await Task.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', ...extra }), { delegate }); }
          catch (e) { console.warn('camera AI: ' + delegate + ' did not start:', e); if (delegate === 'CPU') throw e; }
        }
      };
      // one after the other: both share the 14 MB engine file, which then downloads once (side by side it downloaded twice)
      const face = await make(mp.FaceLandmarker, FACE_MODEL, { numFaces: 1, minFaceDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      const hand = await make(mp.GestureRecognizer, HAND_MODEL, { numHands: 2, minHandDetectionConfidence: 0.5 });
      return (models = { mp, face, hand, cpu: face.delegate === 'CPU' && hand.delegate === 'CPU' });
    })();
    try { return await lib; } catch (e) { lib = null; models = null; console.error('camera AI did not start:', e); throw e; }
  }
  // Retry: forget a failed or stopped load and start from the beginning (the processor stays if the chip failed)
  function reset() { const old = lib; lib = null; models = null; endWorker(); if (old) old.then(free, () => {}); }

  // which part of the frame to show: a box with the frame's shape, around the face, never past the edges
  function framing(face, W, H) {
    if (!face) return { x: 0, y: 0, w: W, h: H };
    const fh = (face.y2 - face.y1) * H, z = Math.max(1, Math.min(1.8, (0.34 * H) / Math.max(1, fh)));
    const w = W / z, h = H / z, cx = ((face.x1 + face.x2) / 2) * W, cy = ((face.y1 + face.y2) / 2) * H + h * 0.06; // a little headroom
    return { x: Math.max(0, Math.min(W - w, cx - w / 2)), y: Math.max(0, Math.min(H - h, cy - h / 2)), w, h };
  }
  // Before anything is paid: will this take swap? Free, from the timeline the camera AI kept while recording (the part that
  // is sent, [a, b]). Each problem says why and how to fix it; any problem blocks Send until the take is recorded again.
  const SWAP_RULES = { minSecs: 3, faceShare: 0.8, minSize: 0.14, darkLuma: 55, brightLuma: 215, turned: 0.3, turnedShare: 0.4 };
  function swapReady(line, [a, b] = [0, Infinity], R = SWAP_RULES) {
    const part = (line || []).filter((x) => x.t >= a && x.t <= b && x.face != null), problems = [];
    if (b - a < R.minSecs) problems.push({ why: 'The take is shorter than ' + R.minSecs + ' seconds.', fix: 'Record at least ' + R.minSecs + ' seconds.' });
    if (!part.length) return { measured: false, ok: !problems.length, problems };
    const med = (v) => { const s = v.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
    const faces = part.filter((x) => x.face), share = faces.length / part.length;
    if (share < R.faceShare) problems.push({ why: 'Your face is in view for only ' + Math.round(share * 100) + '% of the take.', fix: 'Keep your whole face in the frame the entire time, with nothing in front of it.' });
    if (faces.length && med(faces.map((x) => x.size)) < R.minSize) problems.push({ why: 'Your face is too small in the frame.', fix: 'Move closer: your face should fill about a fifth of the screen\'s height.' });
    const light = med(part.map((x) => x.luma));
    if (light < R.darkLuma) problems.push({ why: 'The take is too dark.', fix: 'Face a window or a lamp, so the light falls on your face.' });
    else if (light > R.brightLuma) problems.push({ why: 'The take is too bright.', fix: 'Move out of direct sun or away from the bright light behind the camera.' });
    const turned = faces.filter((x) => x.yaw != null && x.yaw > R.turned).length / Math.max(1, faces.length);
    if (faces.length && turned > R.turnedShare) problems.push({ why: 'You are turned away from the camera for much of the take.', fix: 'Face the camera, looking near the lens.' });
    return { measured: true, ok: !problems.length, problems, share: +share.toFixed(2) };
  }
  // the quiet start and end of a take: [start, end] in seconds, or null when nothing should be cut
  function trimRange(line, dur, { stopAt = null } = {}) {
    if (!line.length || !(dur > 0)) return null;
    const pct = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)] || 0; };
    const rms = line.filter((x) => x.rms != null).map((x) => x.rms), mov = line.map((x) => x.motion), mouth = line.map((x) => x.mouth || 0);
    const loudAt = rms.length ? Math.max(0.015, pct(rms, 0.2) * 3) : Infinity, moveAt = Math.max(3, pct(mov, 0.2) * 2.5), talkAt = Math.max(0.012, pct(mouth, 0.2) * 3);
    const active = (x) => (x.rms != null && x.rms > loudAt) || x.motion > moveAt || (x.mouth || 0) > talkAt;
    const end0 = stopAt != null ? Math.max(0, Math.min(dur, stopAt)) : dur; // stopped with a palm: the raised hand is cut off
    const on = line.filter((x) => x.t <= end0 && active(x));
    if (!on.length) return end0 < dur - 0.5 ? [0, end0] : null;
    let a = Math.max(0, on[0].t - 0.4), b = Math.min(end0, on[on.length - 1].t + 0.6);
    if (b - a < 1.5) { const m = (a + b) / 2; a = Math.max(0, m - 0.75); b = Math.min(dur, a + 1.5); }
    return a + (dur - b) >= 0.8 ? [+a.toFixed(2), +b.toFixed(2)] : null;
  }

  function create({ video, stage, onPalm = () => {}, onState = () => {} }) {
    const out = document.createElement('canvas'), hud = document.createElement('canvas'), pills = document.createElement('div'), track = document.createElement('div');
    out.className = 'ai-out'; hud.className = 'ai-hud'; pills.className = 'ai-pills'; track.className = 'ai-track';
    out.hidden = hud.hidden = true; pills.setAttribute('aria-live', 'polite');
    stage.append(out, hud, track, pills);
    const ox = out.getContext('2d'), hx = hud.getContext('2d');
    const probe = document.createElement('canvas'); probe.width = 32; probe.height = 18; // light and movement, from a tiny copy
    const px = probe.getContext('2d', { willReadFrequently: true });
    const S = { on: false, ready: false, frame: true, gestures: true, mirror: true, crop: null, aim: null, face: null, hands: [], seen: [], luma: 128, prev: null,
      motion: 0, mouth: 0, mouthPrev: null, palm: { from: 0, last: 0, fired: false, gone: 0 }, recording: false, line: [], t0: 0, audio: null, lastT: 0, raf: 0, fails: { face: 0, hand: 0 } };

    const size = () => { // the output keeps the camera's shape; 1080p at most, 720p on a phone
      const W = video.videoWidth, H = video.videoHeight; if (!W || !H) return false;
      const k = Math.min(1, (phone ? 720 : 1080) / Math.min(W, H)), w = Math.round(W * k / 2) * 2, h = Math.round(H * k / 2) * 2;
      if (out.width !== w || out.height !== h) { out.width = w; out.height = h; }
      return true;
    };
    function draw() {
      if (!size()) return;
      const W = video.videoWidth, H = video.videoHeight;
      const aim = S.frame && S.face && performance.now() - S.face.at < 1000 ? framing(S.face, W, H) : { x: 0, y: 0, w: W, h: H };
      const c = S.crop || aim, k = 0.08; // eased, so the frame glides instead of jumping
      S.crop = { x: c.x + (aim.x - c.x) * k, y: c.y + (aim.y - c.y) * k, w: c.w + (aim.w - c.w) * k, h: c.h + (aim.h - c.h) * k };
      if (!S.frame) return; // no framing: the camera's own video is shown as it is (smooth, never held up by tracking)
      ox.filter = S.filter || 'none'; // the camera's filter, also in the recording made from this canvas
      ox.drawImage(video, S.crop.x, S.crop.y, S.crop.w, S.crop.h, 0, 0, out.width, out.height);
      ox.filter = 'none';
    }
    function sample(now) { // brightness and movement 10 times a second
      if (now - (S.sampled || 0) < 100) return; S.sampled = now;
      try {
        px.drawImage(video, 0, 0, 32, 18);
        const d = px.getImageData(0, 0, 32, 18).data, g = new Uint8Array(576); let sum = 0, diff = 0;
        for (let i = 0; i < 576; i++) { g[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000; sum += g[i]; if (S.prev) diff += Math.abs(g[i] - S.prev[i]); }
        S.luma = sum / 576; S.motion = S.prev ? diff / 576 : 0; S.prev = g;
      } catch { return; }
      if (S.recording) {
        let rms = null;
        if (S.audio && S.audio.ctx.state === 'running') { const a = S.audio.buf; S.audio.an.getFloatTimeDomainData(a); let q = 0; for (let i = 0; i < a.length; i++) q += a[i] * a[i]; rms = Math.sqrt(q / a.length); }
        // the face as the swap will see it: there or not, how big (share of the frame's height), how far turned, and the light
        const fc = S.face && now - S.face.at < 400 ? S.face : null, fp = fc && fc.pts;
        const yaw = fp ? Math.abs((fp[1].x - (fp[234].x + fp[454].x) / 2) / Math.max(1e-3, Math.abs(fp[454].x - fp[234].x))) : null;
        S.line.push({ t: (now - S.t0) / 1000, rms, motion: S.motion, mouth: S.mouth, face: fc ? 1 : 0, size: fc ? +(fc.y2 - fc.y1).toFixed(3) : 0, yaw: yaw == null ? null : +yaw.toFixed(3), luma: Math.round(S.luma || 0) });
      }
    }
    const small = document.createElement('canvas'), sx = small.getContext('2d');
    function detect(now) {
      const L = models; if (!L || S.switching) return;
      if (L.worker && S.asking) return; // one frame at a time: a slow phone simply checks less often
      const t = Math.max(now, S.lastT + 1); S.lastT = t;
      const which = (S.tick = (S.tick || 0) + 1) % 2 || !S.gestures ? 'face' : 'hand';
      if (L.worker) {
        const W = video.videoWidth, H = video.videoHeight; if (!W || !H) return;
        const k = Math.min(1, 480 / Math.min(W, H)), w = Math.round(W * k), h = Math.round(H * k); // the points are fractions of the frame: a small copy is enough
        if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
        try { sx.drawImage(video, 0, 0, w, h); } catch { return; }
        S.asking = true;
        createImageBitmap(small).then((frame) => ask({ cmd: which, t, frame }, [frame])).then((m) => {
          S.asking = false; if (models !== L) return;
          try { use(which, m.r, performance.now()); S.fails[which] = 0; } catch (e) { failed(which, e, L); }
        }, (e) => { S.asking = false; if (models === L) failed(which, e, L); });
        return;
      }
      try { use(which, which === 'face' ? L.face.detectForVideo(video, t) : L.hand.recognizeForVideo(video, t), now); S.fails[which] = 0; }
      catch (e) { failed(which, e, L); }
    }
    function use(which, r, now) {
        if (which === 'face') { // face and hands take turns, about 15 times a second each
          const f = r.faceLandmarks && r.faceLandmarks[0];
          S.seen.push(!!f); if (S.seen.length > 30) S.seen.shift();
          if (f) {
            let x1 = 1, y1 = 1, x2 = 0, y2 = 0; for (const p of f) { if (p.x < x1) x1 = p.x; if (p.x > x2) x2 = p.x; if (p.y < y1) y1 = p.y; if (p.y > y2) y2 = p.y; }
            const open = Math.abs(f[14].y - f[13].y) / Math.max(1e-3, y2 - y1);
            S.mouth = S.mouthPrev == null ? 0 : Math.abs(open - S.mouthPrev); S.mouthPrev = open; // the lips moving: talking
            S.face = { pts: f, x1, y1, x2, y2, at: now };
          } else S.mouth = 0;
        } else {
          if (S.handAt) S.handDt = S.handDt ? S.handDt * 0.8 + (now - S.handAt) * 0.2 : now - S.handAt; S.handAt = now; // how often hands are seen
          S.hands = (r.landmarks || []).map((pts, i) => ({ pts, g: ((r.gestures || [])[i] || [])[0] }));
          palm(now, S.hands.some((h) => h.g && h.g.categoryName === 'Open_Palm' && h.g.score > 0.6));
        }
    }
    function failed(which, e, L) { // a model that keeps failing (each counted on its own): the processor instead of the graphics chip, then off; the camera goes on
        if (++S.fails[which] <= 10) return;
        console.error('camera AI stopped (' + which + '):', e); S.fails = { face: 0, hand: 0 };
        if (!L.cpu) {
          S.switching = true; onState({ note: 'Camera AI: switching to the processor…' });
          load({ cpu: true }).then(() => { S.switching = false; onState({ ai: true }); }).catch((x) => { S.switching = false; off(x); });
        } else off(e);
    }
    function palm(now, up) {
      const P = S.palm, gap = Math.max(GAP, 2.5 * (S.handDt || 0)); // a slow phone checks less often: the hold still counts
      if (up) {
        if (P.fired) { P.gone = 0; return; }
        if (!P.from || now - P.last > gap) P.from = now;
        P.last = now;
        if (now - P.from >= HOLD) { P.fired = true; P.from = 0; if (S.gestures) onPalm({ heldFrom: (now - HOLD - S.t0) / 1000 }); }
      } else {
        if (P.fired) { P.gone = P.gone || now; if (now - P.gone >= Math.max(REARM, gap)) { P.fired = false; P.gone = 0; } }
        if (now - P.last > gap) P.from = 0;
      }
    }
    // display position of a point of the camera frame (0..1), through the crop, on the canvas shown with object-fit: contain
    function mapper() {
      const r = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (hud.width !== w || hud.height !== h) { hud.width = w; hud.height = h; }
      const s = Math.min(w / out.width, h / out.height), dw = out.width * s, dh = out.height * s, dx = (w - dw) / 2, dy = (h - dh) / 2;
      const W = video.videoWidth, H = video.videoHeight, c = S.crop;
      return { dpr, f: (p) => [dx + ((p.x * W - c.x) / c.w) * dw, dy + ((p.y * H - c.y) / c.h) * dh], inFrame: (p) => [(p.x * W - c.x) / c.w, (p.y * H - c.y) / c.h] };
    }
    const MESH = () => { const m = models && (models.mesh || (models.mp && [models.mp.FaceLandmarker.FACE_LANDMARKS_TESSELATION, models.mp.FaceLandmarker.FACE_LANDMARKS_CONTOURS])); return m ? [[m[0], 'rgba(255,255,255,.10)', 0.6], [m[1], 'rgba(66,214,208,.7)', 1.2]] : []; };
    function off(e) { stop(); S.ready = false; onState({ ai: false, why: why(e), detail: String((e && e.message) || e).slice(0, 300) }); }
    function overlay(now) {
      if (!S.crop || !out.width) return;
      const m = mapper(); hx.clearRect(0, 0, hud.width, hud.height);
      const fresh = S.face && now - S.face.at < 400;
      if (fresh && S.mesh !== false) for (const [lines, colour, lw] of MESH()) { // the mesh is only drawn: hiding it leaves the tracking as it is
        hx.strokeStyle = colour; hx.lineWidth = lw * m.dpr; hx.beginPath();
        for (const { start, end } of lines) { const a = m.f(S.face.pts[start]), b = m.f(S.face.pts[end]); hx.moveTo(a[0], a[1]); hx.lineTo(b[0], b[1]); }
        hx.stroke();
      }
      if (now - (S.hinted || 0) > 250) { S.hinted = now; hints(m, fresh); }
    }
    function hints(m, fresh) {
      const out2 = [], seen = S.seen.length ? S.seen.filter(Boolean).length / S.seen.length : 0;
      track.textContent = 'Tracking ' + Math.round(seen * 100) + '%';
      if (!fresh) out2.push(['bad', 'No face found']);
      else {
        const f = S.face.pts, a = m.inFrame({ x: (S.face.x1 + S.face.x2) / 2, y: (S.face.y1 + S.face.y2) / 2 });
        out2.push(Math.abs(a[0] - 0.5) < 0.12 && Math.abs(a[1] - 0.45) < 0.16 ? ['ok', 'Face centred'] : ['bad', 'Move to the centre']);
        const yaw = (f[1].x - (f[234].x + f[454].x) / 2) / Math.max(1e-3, Math.abs(f[454].x - f[234].x)), pitch = (f[1].y - f[10].y) / Math.max(1e-3, f[152].y - f[10].y);
        out2.push(Math.abs(yaw) < 0.16 && pitch > 0.42 && pitch < 0.7 ? ['ok', 'Looking at the lens'] : ['bad', 'Look at the lens']);
      }
      if (S.hands.some((h) => h.pts.some((p) => { const q = m.inFrame(p); return q[0] < 0.02 || q[0] > 0.98 || q[1] < 0.02 || q[1] > 0.98; }))) out2.push(['bad', 'Keep hands in frame']);
      out2.push(S.luma < 55 ? ['bad', 'Too dark: add light'] : S.luma > 210 ? ['bad', 'Too bright'] : ['ok', 'Good light']);
      const P = S.palm, hold = S.gestures && P.from && !P.fired ? Math.min(1, (performance.now() - P.from) / HOLD) : 0;
      if (hold) out2.unshift(['hold', 'Hold your palm up', hold]);
      const html = out2.map(([k, t, p]) => `<span class="ai-pill ${k}">${k === 'hold' ? `<i style="width:${Math.round(p * 100)}%"></i>` : ''}<b>${t}</b></span>`).join('');
      if (html !== S.pillHtml) { pills.innerHTML = html; S.pillHtml = html; }
    }
    function loop() {
      if (!S.on) return;
      const now = performance.now();
      if (video.readyState >= 2) { draw(); sample(now); if (S.ready) { detect(now); overlay(now); } }
      S.raf = video.requestVideoFrameCallback ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
    }
    function start() {
      if (S.on) return; S.on = true; S.crop = null; S.prev = null; S.seen = []; S.face = null; S.hands = [];
      out.hidden = !S.frame; hud.hidden = !S.ready; video.classList.toggle('ai-under', S.frame); // the picture is the canvas only when it frames the face
      loop();
    }
    function stop() {
      S.on = false; if (S.raf && video.cancelVideoFrameCallback) try { video.cancelVideoFrameCallback(S.raf); } catch {} cancelAnimationFrame(S.raf);
      out.hidden = hud.hidden = true; pills.innerHTML = ''; S.pillHtml = ''; track.textContent = ''; video.classList.remove('ai-under');
    }
    const ready = load().then(() => { S.ready = true; hud.hidden = !S.on; onState({ ai: true }); return true; })
      .catch((e) => { onState({ ai: false, why: why(e), detail: String((e && e.message) || e).slice(0, 300) }); return false; });
    onState({ loading: true });
    return {
      ready, out, start, stop,
      get on() { return S.on; }, get ai() { return S.ready; },
      setFrame(v) { S.frame = !!v; }, setFilter(v) { S.filter = String(v || ''); }, setMesh(v) { S.mesh = !!v; }, setGestures(v) { S.gestures = !!v; S.hands = []; S.palm = { from: 0, last: 0, fired: false, gone: 0 }; }, setMirror(v) { out.classList.toggle('mirror', !!v); hud.classList.toggle('mirror', !!v); },
      // the stream to record: the framed canvas (with the camera's sound) when auto-framing, else the camera itself
      recordStream(stream) {
        if (!S.on || !S.ready || !S.frame || !out.captureStream) return stream; // the canvas carries the framing; without it the camera's filter is drawn by the camera itself
        const v = out.captureStream(30).getVideoTracks()[0];
        return new MediaStream([v, ...stream.getAudioTracks()]);
      },
      startTimeline(stream) {
        S.recording = true; S.line = []; S.t0 = performance.now();
        try {
          if (!S.audio && stream.getAudioTracks().length) {
            const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC(), an = ctx.createAnalyser(); an.fftSize = 1024;
            ctx.createMediaStreamSource(stream).connect(an); S.audio = { ctx, an, buf: new Float32Array(an.fftSize) };
          }
          if (S.audio && S.audio.ctx.state === 'suspended') S.audio.ctx.resume().catch(() => {});
        } catch { S.audio = null; }
      },
      stopTimeline() { S.recording = false; const line = S.line; S.line = []; return line; },
      closeAudio() { if (S.audio) { S.audio.ctx.close().catch(() => {}); S.audio = null; } },
      destroy() { stop(); out.remove(); hud.remove(); pills.remove(); track.remove(); if (S.audio) S.audio.ctx.close().catch(() => {}); S.audio = null; },
    };
  }
  // warm(): loads and prepares the models ahead of time (Core calls it when the app starts), so the camera opens with the AI ready
  const warm = () => load().then(() => true, () => false);
  window.CameraAI = { create, supported, trimRange, swapReady, SWAP_RULES, framing, warm, reset, why };
})();
