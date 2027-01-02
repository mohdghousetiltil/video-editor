// The camera AI's models (MediaPipe face landmarks and hand gestures) run here, in a background worker, not on the page:
// their loading, set-up and first runs never freeze the camera picture. camera-ai.js sends small frames and gets the
// points back; if this worker cannot start on a browser, camera-ai.js runs the models on the page as before.
let face = null, hand = null;
const free = () => { try { face && face.close(); } catch {} try { hand && hand.close(); } catch {} face = hand = null; };
const gpuOk = () => { try { return typeof OffscreenCanvas === 'function' && !!new OffscreenCanvas(1, 1).getContext('webgl2'); } catch { return false; } };
const pts = (list) => list.map((p) => ({ x: p.x, y: p.y }));
self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.cmd === 'init') {
    try {
      free();
      const mp = await import(m.base + '/vision_bundle.mjs');
      const files = await mp.FilesetResolver.forVisionTasks(m.base + '/wasm');
      const make = async (Task, model, extra) => {
        for (const delegate of !m.cpu && gpuOk() ? ['GPU', 'CPU'] : ['CPU']) { // the graphics chip first, the processor if that fails
          try { return Object.assign(await Task.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', ...extra }), { delegate }); }
          catch (err) { if (delegate === 'CPU') throw err; }
        }
      };
      // one after the other: both share the 14 MB engine file, which then downloads once
      face = await make(mp.FaceLandmarker, m.face, { numFaces: 1, minFaceDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
      hand = await make(mp.GestureRecognizer, m.hand, { numHands: 2, minHandDetectionConfidence: 0.5 });
      // a first run now, on a blank picture: the graphics chip prepares itself on the first frame, so the camera's first frames are quick
      try { const c = new OffscreenCanvas(64, 64); c.getContext('2d').fillRect(0, 0, 64, 64); const b = c.transferToImageBitmap(); face.detectForVideo(b, 1); hand.recognizeForVideo(b, 2); b.close(); } catch {}
      const L = mp.FaceLandmarker, edges = (x) => (x || []).map((p) => ({ start: p.start, end: p.end }));
      self.postMessage({ id: m.id, ok: true, cpu: face.delegate === 'CPU' && hand.delegate === 'CPU', mesh: [edges(L.FACE_LANDMARKS_TESSELATION), edges(L.FACE_LANDMARKS_CONTOURS)] });
    } catch (err) { free(); self.postMessage({ id: m.id, ok: false, error: String((err && err.message) || err) }); }
    return;
  }
  if (m.cmd === 'face' || m.cmd === 'hand') {
    const b = m.frame;
    try {
      if (!face || !hand) throw new Error('the camera AI is not loaded');
      let r;
      if (m.cmd === 'face') { const x = face.detectForVideo(b, m.t); r = { faceLandmarks: x.faceLandmarks && x.faceLandmarks[0] ? [pts(x.faceLandmarks[0])] : [] }; }
      else { const x = hand.recognizeForVideo(b, m.t); r = { landmarks: (x.landmarks || []).map(pts), gestures: (x.gestures || []).map((g) => g.map((c) => ({ categoryName: c.categoryName, score: c.score }))) }; }
      self.postMessage({ id: m.id, ok: true, r });
    } catch (err) { self.postMessage({ id: m.id, ok: false, error: String((err && err.message) || err) }); }
    finally { try { b.close(); } catch {} }
  }
};
