// The camera AI's pure parts (public/camera-ai.js): which part of a take is trimmed, and how the frame follows the face.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path"), vm = require("vm");
const box = { window: {}, matchMedia: () => ({ matches: false }) };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "public", "camera-ai.js"), "utf8"), box);
const { trimRange, framing } = box.window.CameraAI;
// a take as the camera AI records it: 10 samples a second of sound, movement and lip movement
const take = (secs, busy) => Array.from({ length: secs * 10 }, (_, i) => { const t = i / 10, on = busy(t); return { t, rms: on ? 0.2 : 0.002, motion: on ? 12 : 1, mouth: on ? 0.05 : 0 }; });

test("trim: the quiet, still start and end are cut, with a little room either side", () => {
  const r = trimRange(take(10, (t) => t >= 3 && t < 6), 10);
  assert.ok(Math.abs(r[0] - 2.6) < 0.05 && Math.abs(r[1] - 6.5) < 0.05, JSON.stringify(r));
});
test("trim: nothing is cut when it would save little, or when nothing can be measured", () => {
  assert.equal(trimRange(take(10, (t) => t > 0.2 && t < 9.6), 10), null);
  assert.equal(trimRange([], 10), null);
  assert.equal(trimRange(take(10, () => false), 10), null, "a take with nothing happening is kept whole rather than guessed at");
});
test("trim: stopped with a palm, the raised hand at the end is cut off; very short activity keeps 1.5 s", () => {
  const r = trimRange(take(10, (t) => (t >= 2 && t < 5) || t >= 8), 10, { stopAt: 8 });
  assert.ok(r[1] <= 8 && r[1] > 5, JSON.stringify(r));
  const s = trimRange(take(10, (t) => t >= 5 && t < 5.2), 10);
  assert.ok(s[1] - s[0] >= 1.49, JSON.stringify(s));
});
test("trim: silence alone does not cut a take where the person moves or talks without a microphone", () => {
  const line = take(10, (t) => t >= 3 && t < 6).map((x) => ({ ...x, rms: null }));
  const r = trimRange(line, 10);
  assert.ok(r && r[0] > 2 && r[1] < 7);
});
test("framing: the face is zoomed in to and centred, never past the edges, and the shape is kept", () => {
  const W = 1280, H = 720, small = { x1: 0.6, x2: 0.7, y1: 0.4, y2: 0.55 };
  const f = framing(small, W, H);
  assert.ok(Math.abs(f.w / f.h - W / H) < 1e-9, "same shape as the camera");
  assert.ok(f.w < W && f.w >= W / 1.8 - 1e-6, "zoomed in, at most 1.8x");
  assert.ok(f.x >= 0 && f.y >= 0 && f.x + f.w <= W + 1e-6 && f.y + f.h <= H + 1e-6, "inside the picture");
  const big = framing({ x1: 0.2, x2: 0.8, y1: 0.05, y2: 0.95 }, W, H);
  assert.deepEqual([big.w, big.h], [W, H], "a face that already fills the frame is not zoomed");
  const edge = framing({ x1: 0.0, x2: 0.08, y1: 0.0, y2: 0.12 }, W, H);
  assert.equal(edge.x, 0); assert.equal(edge.y, 0);
  assert.deepEqual({ ...framing(null, W, H) }, { x: 0, y: 0, w: W, h: H });
});

test("the camera AI runs in a background worker, so opening the camera never freezes the picture; the page runs it only as a fallback", () => {
  const fs = require("fs"), path = require("path");
  const ai = fs.readFileSync(path.join(__dirname, "../public/camera-ai.js"), "utf8");
  const wk = fs.readFileSync(path.join(__dirname, "../public/camera-ai-worker.js"), "utf8");
  assert.match(ai, /new Worker\('\/camera-ai-worker\.js'\)/);
  assert.match(ai, /if \(!noWorker\) \{\s*try \{ return \(models = await workerLoad\(cpuOnly\)\); \}/, "worker first, the page only if it cannot start");
  assert.match(ai, /if \(L\.worker && S\.asking\) return;/, "one frame at a time");
  assert.match(ai, /480 \/ Math\.min\(W, H\)/, "a small copy of the frame is sent");
  assert.match(ai, /function reset\(\) \{[^}]*endWorker\(\);/);
  assert.match(wk, /await import\(m\.base \+ '\/vision_bundle\.mjs'\)/);
  assert.match(wk, /face\.detectForVideo\(b, 1\); hand\.recognizeForVideo\(b, 2\)/, "the first slow run happens while warming, not on the camera");
  assert.match(wk, /b\.close\(\)/, "frames are freed");
  const cam = fs.readFileSync(path.join(__dirname, "../public/core-camera.js"), "utf8");
  assert.match(cam, /earlyCam\(\); setTimeout\(warmNow, 900\);/, "touching the button starts the AI loading");
});

test("the record camera opens as a sheet (slide up for full screen, down to go back or close), on the Original look, with quiet hints", () => {
  const fs = require("fs"), path = require("path");
  const cam = fs.readFileSync(path.join(__dirname, "../public/core-camera.js"), "utf8");
  // moved, never resized: one transform that follows the finger and eases with the phone's sheet curve
  assert.match(cam, /html body dialog\.cam\{--off:0px;transform:translate3d\(0,var\(--off\),0\);transition:transform \.44s cubic-bezier\(\.32,\.72,0,1\)/);
  assert.match(cam, /html body dialog\.cam \.dock\{transform:translate3d\(0,calc\(-1 \* var\(--off\)\),0\)/, "the shutter row stays at the bottom of the screen");
  assert.doesNotMatch(cam, /height:64dvh/, "the sheet is never resized while it moves");
  assert.match(cam, /<div class="sgrab" data-grab role="button" tabindex="0" aria-label="Slide up for full screen"><\/div>/);
  assert.match(cam, /d\.showModal\(\); sheetIn\(\);/);
  assert.match(cam, /if \(aim < half \/ 2\) to\('full'\);/);
  assert.match(cam, /else if \(aim > half \+ \(H\(\) - half\) \* 0\.3 && !rec\) sheetOut\(\);/, "down on the sheet closes, never while recording");
  assert.match(cam, /q\('\[data-x\]'\)\.onclick = \(\) => sheetOut\(\);/, "the X glides it away too");
  assert.match(cam, /look !== 'none' && canLook\) \{ look = 'none'; applyLook\(false\); \}/, "the camera's own picture first");
  assert.match(cam, /\.cam \.ai-track\{display:none !important\}/); assert.match(cam, /\.cam \.ai-pill\.ok\{display:none !important\}/);
});

test("the record camera asks for its picture in the screen's shape, so an upright iPhone fills the screen with no black bars", () => {
  const fs = require("fs"), path = require("path");
  const cam = fs.readFileSync(path.join(__dirname, "../public/core-camera.js"), "utf8");
  assert.match(cam, /const upright = \(\) => \(innerHeight \|\| 1\) >= \(innerWidth \|\| 1\);/);
  assert.match(cam, /\? \{ facingMode: facing, width: \{ ideal: 1080 \}, height: \{ ideal: 1920 \}, frameRate: \{ ideal: 30 \} \}/);
  assert.doesNotMatch(cam, /aspectRatio: \{/, "never a forced shape: an iPhone cuts it out of the middle (zoomed in)");
  assert.match(cam, /const want = Math\.max\(z\.min, Math\.min\(1, typeof z\.max === 'number' \? z\.max : 1\)\);/, "a camera that opens zoomed in goes back to 1x");
  assert.match(cam, /tr\.applyConstraints\(\{ advanced: \[\{ zoom: want \}\] \}\)/);
  assert.match(cam, /d\.classList\.toggle\('fitall', \(h >= w\) === \(\(innerHeight \|\| 1\) >= \(innerWidth \|\| 1\)\)\)/, "a picture the same way round as the screen is shown whole");
  assert.match(cam, /\.cam\.fitall \.stage>video,[^{]*\{object-fit:contain\}/);
  assert.doesNotMatch(cam, /const VIDEO = \(\) => \(\{ facingMode: facing, width: \{ ideal: 1920 \}, height: \{ ideal: 1080 \}/);
});
