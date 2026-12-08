const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path");
const { execFile } = require("child_process");
const G = require("../lib/grade");
const restyle = require("../lib/restyle");

const run = (args, cwd) => new Promise((res, rej) => execFile("ffmpeg", args, { cwd, maxBuffer: 1e8 }, (e, o, se) => (e ? rej(new Error(String(se).slice(-600))) : res(se))));
const hasFfmpeg = (() => { try { require("child_process").execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "grade-"));
const px = (r, g, b, n = 400) => Buffer.from(Array.from({ length: n }, () => [r, g, b]).flat());

test("no settings changes no colour, and every preset stays inside the range", () => {
  const id = G.grader(G.clean()), steps = [0, 0.1, 0.5, 0.9, 1];
  for (const r of steps) for (const g of steps) for (const b of steps) id([r, g, b]).forEach((v, k) => assert.ok(Math.abs(v - [r, g, b][k]) < 0.002));
  assert.equal(Object.keys(G.PRESETS).length, 20);
  for (const p of Object.values(G.PRESETS)) {
    assert.deepEqual(G.changed(p.params), p.params, p.label);
    const f = G.grader(G.clean(p.params));
    for (const v of steps) f([v, v, v]).forEach((x) => assert.ok(x >= 0 && x <= 1));
  }
});

test("exposure and temperature do what they say; strength 0 is the source", () => {
  const grey = [0.5, 0.5, 0.5];
  assert.ok(G.grader(G.clean({ exposure: 50 }))(grey)[0] > 0.65);
  const warm = G.grader(G.clean({ temperature: 50 }))(grey);
  assert.ok(warm[0] > warm[2] + 0.05);
  const off = G.parseCube(G.bake({ exposure: 80, saturation: -100 }, { strength: 0, size: 9 }));
  G.sampleCube(off, [0.25, 0.5, 0.75]).forEach((v, k) => assert.ok(Math.abs(v - [0.25, 0.5, 0.75][k]) < 0.002));
});

test("a bad or unsuitable LUT is refused", () => {
  assert.throws(() => G.parseCube("LUT_1D_SIZE 4"), /1D/);
  assert.throws(() => G.parseCube("LUT_3D_SIZE 2\n0 0 0"), /should have 8/);
  const eight = "0 0 0\n".repeat(8);
  assert.throws(() => G.parseCube(`LUT_3D_SIZE 2\nDOMAIN_MAX 4 4 4\n${eight}`), /domain/);
  assert.throws(() => G.parseCube("LUT_3D_SIZE 2\nhello"), /Unknown/);
  assert.equal(G.parseCube(`LUT_3D_SIZE 2\n${eight}`).size, 2);
});

test("the library keeps presets and LUTs with their licence, and copies them to the bucket", async () => {
  const root = tmp(), put = [];
  const lib = G.library({ root, storage: { kind: "s3", put: async (k) => put.push(k), get: async () => { throw new Error("not there"); } } });
  const cube = `LUT_3D_SIZE 2\n${"0 0 0\n".repeat(8)}`;
  await assert.rejects(lib.addLut({ text: cube, licence: "mine", colourSpace: "slog3" }), /Rec\.709/);
  await assert.rejects(lib.addLut({ text: cube, colourSpace: "rec709" }), /licence/);
  const l = await lib.addLut({ text: cube, licence: "CC0", colourSpace: "rec709", name: "x" });
  assert.equal((await lib.lut(l.id)).size, 2);
  const p = await lib.savePreset({ name: "Mine", params: { contrast: 10, tint: 0 }, lut: l.id });
  assert.deepEqual([p.params, p.lut, p.version], [{ contrast: 10 }, l.id, 1]);
  assert.equal((await lib.savePreset({ name: "mine", params: {} })).version, 2);
  assert.ok(put.includes(`data/grade/${l.id}.cube`) && put.includes("data/grade/library.json"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("matching is gentle within a scene and leaves a different scene alone", () => {
  const a = G.stats(px(150, 90, 60)), darker = G.stats(px(133, 79, 52)), night = G.stats(px(10, 15, 40));
  const m = G.match([a, darker, night], { strength: 100 });
  assert.ok(m[0].correction.stops < 0 && m[1].correction.stops > 0 && Math.abs(m[1].correction.stops) <= 0.5);
  assert.equal(m[2].correction, null);
  assert.notEqual(m[2].group, m[1].group);
  assert.equal(G.match([a, darker], { strength: 100, skip: [1] })[1].correction, null);
  assert.equal(G.match([a, darker], { strength: 0 })[0].correction, null);
});

test("a graded join keeps size, frame rate, sound and sync, and tags Rec.709", { skip: !hasFfmpeg }, async () => {
  const dir = tmp();
  for (const [i, c] of ["0x965a3c", "0x854f34"].entries()) await run(["-y", "-f", "lavfi", "-i", `color=c=${c}:s=320x568:r=24:d=2`, "-f", "lavfi", "-i", "sine=f=300:d=2", "-pix_fmt", "yuv420p", "-shortest", `c${i}.mp4`], dir);
  const clips = [0, 1].map((i) => ({ id: "c" + i, file: `c${i}.mp4`, name: `c${i}`, duration: 2, w: 320, h: 568, fps: 24, audio: true }));
  const spec = G.spec({ on: true, params: G.PRESETS["teal-orange"].params, match: { on: true, strength: 100 } });
  const r = await restyle.render({ run, dir, clips, look: "none", size: 320, grade: { spec } });
  assert.deepEqual([r.width, r.height, r.fps], [320, 568, 24]);
  assert.ok(r.grade.spread[0].after < r.grade.spread[0].before);
  const log = String(await run(["-i", "short.mp4", "-f", "null", "-"], dir));
  assert.match(log, /Video:.*bt709.*24 fps/);
  assert.match(log, /Audio: aac/);
  assert.ok(!fs.existsSync(path.join(dir, "grade0.cube")));
  assert.ok(fs.existsSync(path.join(dir, "c0.mp4")));
  const s = await G.scopes(run, dir, "short.mp4", 0.5);
  for (const f of Object.values(s)) assert.ok(fs.statSync(path.join(dir, f)).size > 500);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("HDR footage is refused, not graded as if it were SDR", { skip: !hasFfmpeg }, async () => {
  const dir = tmp();
  await run(["-y", "-f", "lavfi", "-i", "color=c=gray:s=320x568:r=24:d=1", "-vf", "setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc", "-c:v", "libx264", "-pix_fmt", "yuv420p10le", "h.mp4"], dir);
  await assert.rejects(G.plan({ run, dir, spec: G.spec({ on: true }), clips: [{ id: "c0", name: "h", file: "h.mp4", start: 0, duration: 1 }] }), /HDR/);
  fs.rmSync(dir, { recursive: true, force: true });
});
