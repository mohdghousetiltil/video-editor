const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const ink = require("../lib/formats/ink");
const font = require("../lib/formats/ink-font");

const ffmpegOk = spawnSync("ffmpeg", ["-version"]).status === 0;
const rm = (d) => { for (let i = 0; i < 5; i++) { try { fs.rmSync(d, { recursive: true, force: true }); return; } catch { /* a file still open: try again */ } } };

test("the planner's answer is cleaned into a known scene with safe words", () => {
  const p = ink.cleanPlan({ template: "bogus", title: "<b>x</b> a very long title that goes on and on", accent: "pink", ending: "ONE|TWO|THREE|FOUR" });
  assert.equal(p.template, "comfort");
  assert.ok(p.title.length <= 24 && !/[<>]/.test(p.title));
  assert.equal(p.accent, "orange");
  assert.deepEqual(p.ending, ["ONE", "TWO", "THREE"]);
  assert.deepEqual(ink.cleanPlan({ template: "wall", mindsets: ["a", "b"] }).mindsets, ["A", "B"]);
  assert.equal(ink.cleanPlan(null).template, "comfort");
  assert.match(ink.planPrompt("x").system, /comfort.*wall.*climb/s);
});

test("the stroke font draws every character the planner may use", () => {
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789%.,!?:'-/+") assert.ok(font.PARTS[ch], ch);
  assert.match(font.text("A1%", 100, 100, 10, "#fff"), /^<path d="M/);
});

test("two-bone limbs reach a target when they can and stop at full stretch when they cannot", () => {
  const near = ink.ik(0, 0, 100, 0, 80, 80, 1), far = ink.ik(0, 0, 500, 0, 80, 80, 1);
  assert.ok(Math.abs(near.end[0] - 100) < 0.01);
  assert.ok(Math.hypot(far.end[0], far.end[1]) <= 160);
  assert.ok(Math.abs(Math.hypot(near.mid[0], near.mid[1]) - 80) < 0.01, "the upper bone keeps its length");
});

test("every scene is 22 s, has sound cues inside the film, and draws a valid frame at any time", () => {
  for (const tpl of ink.TEMPLATES) {
    const sc = ink.scene(ink.cleanPlan({ template: tpl }));
    assert.equal(sc.duration, 22);
    assert.ok(sc.events.every((e) => e.t >= 0 && e.t < sc.duration), tpl + " cue out of range");
    for (const t of [0, 5, 11, 15, 21.9]) { const f = sc.frame(t); assert.ok(f.includes("<rect") && !/NaN|undefined/.test(f), `${tpl} at ${t}`); }
  }
});

test("the sound track is a WAV as long as the film", () => {
  const sc = ink.scene(ink.cleanPlan({ template: "wall" })), wav = ink.synth(sc.events, sc.duration);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.length, 44 + Math.round(22 * 44100) * 2);
});

test("a still renders at 1080 x 1920 and the climb has a slip cue", async () => {
  const sharp = require("sharp"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "ink-"));
  try {
    const f = path.join(dir, "a.png");
    await ink.still(ink.cleanPlan({ template: "climb" }), 5, f);
    const m = await sharp(f).metadata();
    assert.deepEqual([m.width, m.height], [1080, 1920]);
    const sc = ink.scene(ink.cleanPlan({ template: "climb" }));
    assert.ok(sc.events.some((e) => e.type === "slip"));
  } finally { rm(dir); }
});

test("a short film encodes to H.264 with an audio track", { skip: !ffmpegOk && "ffmpeg is not installed" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ink-"));
  try {
    const r = await ink.render({ plan: ink.cleanPlan({ template: "comfort" }), dir, maxSeconds: 1 });
    assert.equal(r.frames, 30);
    const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height", "-of", "csv=p=0", path.join(dir, "final.mp4")]).stdout.toString();
    assert.match(probe, /h264,1080,1920/);
    assert.match(probe, /aac/);
  } finally { rm(dir); }
});
