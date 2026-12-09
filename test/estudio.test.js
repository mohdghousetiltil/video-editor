// Explainer Studio: manifest rules, the engine's pure helpers, the layout check, and (when Chrome and FFmpeg are present) real renders.
// No network and no AI call anywhere; renders go to a temp folder.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const engine = require("../lib/estudio/engine");
const manifest = require("../lib/estudio/manifest");
const check = require("../lib/estudio/check");
const samples = require("../lib/estudio/samples");
const render = require("../lib/estudio/render");
const geo = require("../lib/estudio/geo");

const ff = spawnSync("ffmpeg", ["-version"]).status === 0;
const canRender = ff && render.available();

test("engine source has nothing that changes between runs", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "lib", "estudio", "engine.js"), "utf8").replace(/\/\/.*$/gm, "");
  for (const bad of ["Math.random", "Date.now", "new Date", "performance.now", "requestAnimationFrame", "setTimeout", "fetch(", "innerHTML"]) assert.ok(!src.includes(bad), bad + " must not appear in the engine");
});

test("numbers read like a person would say them", () => {
  assert.equal(engine.fmt(94000, { prefix: "₹", locale: "in" }), "₹94,000");
  assert.equal(engine.fmt(312000, { prefix: "₹", locale: "in" }), "₹3.1 L");
  assert.equal(engine.fmt(25000000, { prefix: "₹", locale: "in" }), "₹2.5 Cr");
  assert.equal(engine.fmt(1500000), "1.5M");
  assert.equal(engine.fmt(48200), "48,200");
  assert.equal(engine.fmt(12.4, { prefix: "$" }), "$12.4");
  assert.equal(engine.fmt(2, { prefix: "$", hint: 1 }), "$2.0");
  assert.equal(engine.fmt(0.5, { suffix: "%" }), "0.5%");
  assert.equal(engine.fmt(1234567, { locale: "in" }), "12.3 L");
});

test("seeded random numbers repeat; layouts exist for all three shapes", () => {
  const a = engine.prng(5), b = engine.prng(5), c = engine.prng(6);
  const xs = [a(), a(), a()], ys = [b(), b(), b()];
  assert.deepEqual(xs, ys); assert.notDeepEqual(xs, [c(), c(), c()]);
  for (const [asp, w, h] of [["16:9", 1920, 1080], ["9:16", 1080, 1920], ["1:1", 1080, 1080]]) {
    const L = engine.layoutOf(asp);
    assert.equal(L.W, w); assert.equal(L.H, h); assert.ok(L.safe.w > 0 && L.safe.h > 300 && L.safe.x1 <= w && L.safe.y1 <= h);
  }
  assert.deepEqual(engine.niceMax(48200, 4), { step: 20000, max: 60000 });
});

test("manifest: the sample is valid; bad input is explained, never thrown", () => {
  const r = manifest.normalise(samples.sample("9:16", "paper"));
  assert.ok(r.ok, r.errors.join("; ")); assert.equal(r.manifest.aspect, "9:16"); assert.equal(r.manifest.fps, 30);
  for (const s of r.manifest.scenes) assert.equal(Math.round(s.dur * 30), s.dur * 30, "durations are whole frames");
  for (const junk of [null, undefined, 5, "x", [], {}, { scenes: "no" }, { scenes: [null] }, { scenes: [{ type: "nope" }] }]) assert.equal(manifest.normalise(junk).ok, false);
  const bad = manifest.normalise({ scenes: [{ type: "chart", data: { title: "T", items: [{ label: "a", value: -1 }, { label: "b", value: "x" }] } }] });
  assert.ok(!bad.ok && bad.errors.some((e) => /zero or more/.test(e)));
  const many = manifest.normalise({ scenes: Array.from({ length: 61 }, () => ({ type: "timeline", data: { title: "T", events: [{ date: "a", label: "b" }, { date: "c", label: "d" }] } })) });
  assert.ok(many.errors.some((e) => /At most 60/.test(e)));
});

test("manifest: text is cleaned (it is drawn, never inserted as HTML) and capped", () => {
  const r = manifest.normalise({ scenes: [{ type: "chart", data: { title: "<img src=x onerror=alert(1)>Hello\u0000", kicker: "k".repeat(500), items: [{ label: "<b>a</b>", value: 1 }, { label: "b", value: 2 }] } }] });
  const d = r.manifest.scenes[0].data;
  assert.ok(!/[<>\u0000]/.test(JSON.stringify(d)), JSON.stringify(d)); assert.ok(d.kicker.length <= 40);
});

test("scene cache key: same drawing = same key; any visible change = new key", () => {
  const m = manifest.normalise(samples.sample()).manifest, s = m.scenes[0];
  const h = manifest.sceneHash(m, s);
  assert.equal(h, manifest.sceneHash(m, { ...s, id: "renamed", narration: "words that are not drawn" }), "id and narration are not part of the picture");
  assert.equal(h, manifest.sceneHash({ ...m, title: "other", scenes: [] }, s));
  assert.notEqual(h, manifest.sceneHash(m, { ...s, dur: s.dur + 1 }));
  assert.notEqual(h, manifest.sceneHash(m, { ...s, data: { ...s.data, title: s.data.title + "!" } }));
  assert.notEqual(h, manifest.sceneHash({ ...m, aspect: "1:1" }, s));
  assert.notEqual(h, manifest.sceneHash({ ...m, theme: "paper" }, s));
  assert.notEqual(h, manifest.sceneHash({ ...m, seed: 99 }, s));
  assert.equal(manifest.stable({ b: 1, a: [2, { d: 1, c: 2 }] }), manifest.stable({ a: [2, { c: 2, d: 1 }], b: 1 }));
});

test("maps: distances are computed, the view holds every place, land is thinned to what the picture can show", () => {
  const km = engine.haversine({ lat: 13.08, lon: 80.27 }, { lat: 28.61, lon: 77.21 });
  assert.ok(km > 1700 && km < 1800, "Chennai to Delhi is about 1,750 km, got " + km);
  const places = [{ lat: 13.08, lon: 80.27 }, { lat: 28.61, lon: 77.21 }];
  for (const asp of ["16:9", "9:16", "1:1"]) {
    const L = engine.layoutOf(asp), v = engine.mapView(places, L);
    for (const p of places) { const [x, y] = v.proj(p.lon, p.lat); assert.ok(x > L.safe.x0 && x < L.safe.x1 && y > v.region.y0 && y < v.region.y1, `${asp}: place inside the region`); }
    assert.ok(v.bounds.lon0 < 77 && v.bounds.lon1 > 80.3 && v.bounds.lat0 < 13 && v.bounds.lat1 > 28.7);
  }
  const india = geo.forScene({ places }, "16:9"), world = geo.forScene({ places: [{ lat: 51.5, lon: -0.1 }, { lat: 35.6, lon: 139.7 }] }, "16:9");
  const pts = (g) => g.reduce((a, p) => a + p.reduce((b, r) => b + r.length, 0), 0);
  assert.ok(india.length > 20 && pts(india) > 1000 && pts(india) < 40000);
  assert.ok(pts(world) < 40000, "a world view is thinned: " + pts(world));
  assert.deepEqual(geo.forScene({ places }, "16:9"), india, "same view, same land");
  assert.equal(geo.simplify([[0, 0], [1, 0.001], [2, 0], [3, 0.001], [4, 0], [5, 0.001], [6, 0], [7, 0.001], [8, 0]], 0.1).length, 2);
});

test("manifest: map and architecture scenes are checked", () => {
  const ok = (type, data) => manifest.normalise({ scenes: [{ type, data: { title: "T", ...data } }] });
  assert.ok(ok("map", { places: [{ name: "A", lat: 10, lon: 20 }, { name: "B", lat: -5, lon: 170 }] }).ok);
  assert.ok(!ok("map", { places: [{ name: "A", lat: 95, lon: 20 }, { name: "B", lat: 0, lon: 0 }] }).ok, "latitude out of range");
  assert.ok(!ok("map", { places: [{ name: "A", lat: 1, lon: 1 }] }).ok, "needs two places");
  const nodes = [{ id: "a", label: "A", kind: "client" }, { id: "b", label: "B", kind: "database" }];
  assert.ok(ok("arch", { nodes, links: [{ from: "a", to: "b" }] }).ok);
  assert.ok(!ok("arch", { nodes, links: [{ from: "a", to: "zzz" }] }).ok, "unknown node in a link");
  assert.ok(!ok("arch", { nodes: [nodes[0], nodes[0]], links: [{ from: "a", to: "a" }] }).ok, "duplicate id and self link");
  assert.equal(ok("arch", { nodes: [{ id: "a", label: "A", kind: "<script>" }, nodes[1]], links: [{ from: "a", to: "b" }] }).manifest.scenes[0].data.nodes[0].kind, "service", "unknown kind falls back");
  for (const t of ["midnight", "paper", "blueprint", "signal"]) assert.ok(manifest.THEMES.includes(t));
});

test("layout check finds cut-off, overlapping, tiny and caption-area text", () => {
  const box = (text, x0, y0, x1, y1, o = {}) => ({ text, x0, y0, x1, y1, alpha: 1, size: 40, role: "text", ...o });
  const L = engine.layoutOf("16:9");
  const none = check.analyse([{ t: 1, reg: [box("fine", 200, 200, 500, 260), box("also fine", 200, 400, 500, 460)] }], "16:9");
  assert.deepEqual(none, []);
  const cut = check.analyse([{ t: 1, reg: [box("edge", 1800, 200, 1990, 260)] }], "16:9");
  assert.equal(cut[0].code, "text-out-of-frame"); assert.equal(cut[0].severity, "fail");
  const over = check.analyse([{ t: 1, reg: [box("one", 200, 200, 600, 260), box("two", 220, 205, 620, 265)] }], "16:9");
  assert.ok(over.some((i) => i.code === "text-overlap" && i.severity === "fail"));
  assert.ok(check.analyse([{ t: 1, reg: [box("tiny", 200, 200, 300, 220, { size: 14 })] }], "16:9").some((i) => i.code === "text-small"));
  assert.ok(check.analyse([{ t: 1, reg: [box("low", 200, L.safe.y1 + 30, 400, L.safe.y1 + 70)] }], "16:9").some((i) => i.code === "text-in-caption-area"));
  assert.equal(check.analyse([{ t: 1, reg: [box("fading", 1800, 200, 1990, 260, { alpha: 0.2 })] }], "16:9").length, 0, "faint text is ignored");
  assert.ok(check.frozen(["a", "a", "a"]) && !check.frozen(["a", "b", "a"]));
});

test("renders: every scene type draws in all three shapes with no layout failures, and frames are repeatable", { skip: !canRender && "needs Chrome and FFmpeg", timeout: 180000 }, async () => {
  for (const aspect of ["16:9", "9:16", "1:1"]) {
    const n = manifest.normalise(samples.sample(aspect));
    assert.ok(n.ok, n.errors.join("; "));
    const reqs = n.manifest.scenes.flatMap((s, i) => [{ scene: i, t: s.dur * 0.4 }, { scene: i, t: s.dur * 0.95 }]);
    const a = await render.stills(n.manifest, reqs);
    const b = await render.stills(n.manifest, reqs.slice().reverse());
    b.reverse(); // drawn in another order, in a fresh browser: the pictures must still be identical
    a.forEach((x, k) => assert.ok(x.png.equals(b[k].png), `${aspect} scene ${reqs[k].scene} t=${reqs[k].t} differs between runs`));
    const [W, H] = engine.SIZES[aspect];
    assert.equal(a[0].png.readUInt32BE(16), W); assert.equal(a[0].png.readUInt32BE(20), H);
    assert.ok(new Set(a.map((x) => crypto.createHash("md5").update(x.png).digest("hex"))).size === a.length, "no two frames are the same picture");
    const bad = check.analyse(a.map((x, k) => ({ t: reqs[k].t, reg: x.reg })), aspect).filter((i) => i.severity === "fail");
    assert.deepEqual(bad, [], aspect + ": " + bad.map((i) => i.msg).join(" | "));
  }
});

test("renders a film to 1080p MP4, caches scenes by content, and can be cancelled", { skip: !canRender && "needs Chrome and FFmpeg", timeout: 240000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "estudio-test-"));
  try {
    const small = (title) => ({ title: "T", aspect: "16:9", seed: 3, scenes: [
      { id: "a", type: "chart", dur: 2, data: { kind: "bar", title, items: [{ label: "One", value: 3 }, { label: "Two", value: 9 }] } },
      { id: "b", type: "money", dur: 2, data: { mode: "versus", title: "Compare", prefix: "$", items: [{ label: "A", value: 40 }, { label: "B", value: 100 }] } }] });
    const m1 = manifest.normalise(small("First")).manifest;
    const seen = [];
    const r1 = await render.renderFilm(m1, { outDir: path.join(dir, "o1"), cacheDir: path.join(dir, "cache"), workers: 2, onProgress: (p) => seen.push(p.done) });
    assert.equal(r1.frames, 120); assert.equal(r1.fail, 0, JSON.stringify(r1.issues));
    assert.ok(seen.length >= 120 && seen[seen.length - 1] === 120, "progress reaches the end");
    const probe = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=width,height,r_frame_rate,nb_read_frames,pix_fmt,codec_name", "-of", "json", r1.file]);
    const v = JSON.parse(probe.stdout).streams[0];
    assert.deepEqual([v.width, v.height, v.r_frame_rate, v.nb_read_frames, v.pix_fmt, v.codec_name], [1920, 1080, "30/1", "120", "yuv420p", "h264"]);
    assert.deepEqual(r1.scenes.map((s) => s.cached), [false, false]);
    // change one scene: only that one is drawn again
    const m2 = manifest.normalise(small("Second")).manifest;
    const r2 = await render.renderFilm(m2, { outDir: path.join(dir, "o2"), cacheDir: path.join(dir, "cache"), workers: 2 });
    assert.deepEqual(r2.scenes.map((s) => s.cached), [false, true]);
    // nothing changed: nothing is drawn
    const r3 = await render.renderFilm(m2, { outDir: path.join(dir, "o3"), cacheDir: path.join(dir, "cache") });
    assert.deepEqual(r3.scenes.map((s) => s.cached), [true, true]); assert.ok(r3.ms < r1.ms);
    // cancel part-way
    const ac = new AbortController();
    const m3 = manifest.normalise(small("Third")).manifest;
    await assert.rejects(render.renderFilm(m3, { outDir: path.join(dir, "o4"), cacheDir: path.join(dir, "cache"), signal: ac.signal, onProgress: (p) => { if (p.done >= 5) ac.abort(); } }), /cancelled/);
    assert.ok(!fs.readdirSync(path.join(dir, "cache")).some((f) => f.endsWith(".part.mp4")), "no half-written clip is kept");
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
});
