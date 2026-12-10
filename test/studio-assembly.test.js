"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const M = require("../lib/studio/manifest");
const T = require("../lib/studio/templates");
const R = require("../lib/studio/renderers");
const asm = require("../lib/studio/assemble");

const ffmpegOk = spawnSync("ffmpeg", ["-version"]).status === 0;
const run = (args, cwd) => { const r = spawnSync("ffmpeg", args, { cwd }); if (r.status !== 0) throw new Error("ffmpeg: " + String(r.stderr).slice(-300)); };
const dur = async (f) => Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).stdout.toString().trim());
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "studio-asm-"));

test("the three Ink Motion templates are native scenes in every aspect, 22 s each, all free", () => {
  for (const t of T.TEMPLATES) for (const a of ["16:9", "9:16", "1:1"]) {
    const r = M.normalise(T.build(t, { title: "Hello", accent: "cyan", mindsets: ["A", "B"], ending: ["One.", "Two."] }, a));
    assert.ok(r.ok, `${t} ${a}: ${r.errors.join("; ")}`);
    assert.equal(r.manifest.aspect, a); assert.equal(Math.round(r.manifest.scenes.reduce((s, x) => s + x.duration, 0)), 22);
    assert.equal(M.estimate(r.manifest).pictures, 0); assert.deepEqual(asm.blockers(r.manifest), []);
    for (const s of r.manifest.scenes) { const d = R.prepare(s, r.manifest); assert.deepEqual([d.W, d.H], M.ASPECTS[a]); assert.ok(!/NaN|undefined/.test(d.frame(s.duration * 0.5)), `${t} ${a} ${s.scene_id}`); }
  }
});

test("a template is composed for its shape, not centred: the layout differs between landscape and portrait", () => {
  const a = M.normalise(T.build("wall", { title: "X" }, "16:9")).manifest, b = M.normalise(T.build("wall", { title: "X" }, "9:16")).manifest;
  assert.notEqual(JSON.stringify(a.scenes[0].render_configuration), JSON.stringify(b.scenes[0].render_configuration));
});

test("the template keeps its wording, colour and mindset words", () => {
  const r = M.normalise(T.build("wall", { title: "Keep going", accent: "purple", mindsets: ["Fast", "Slow"], ending: ["Show up.", "Daily."] }, "16:9")).manifest;
  const text = JSON.stringify(r);
  for (const w of ["KEEP GOING", "FAST", "SLOW", "SHOW UP.", "DAILY."]) assert.ok(text.includes(w), w);
  assert.ok(text.includes(require("../lib/formats/ink").ACCENTS.purple.toLowerCase()) || text.toLowerCase().includes(require("../lib/formats/ink").ACCENTS.purple.toLowerCase()));
});

test("scenes that need a paid or unconnected renderer stop the film with a plain message, never a swap", async () => {
  const m = M.normalise({ aspect: "16:9", scenes: [{ renderer_type: "generated_illustration", narration_text: "A harbour.", render_configuration: { prompt: "a harbour" } }] }).manifest;
  assert.equal(asm.blockers(m).length, 1);
  await assert.rejects(() => asm.assemble(m, { dir: tmp(), run, duration: dur }), /cannot be made/);
});

test("narration is refused until its price was accepted, and nothing is bought on the way", async () => {
  const base = T.build("climb", {}, "16:9"); base.narration = { enabled: true }; base.audio = { mode: "both" };
  base.scenes.forEach((s) => { s.narration_text = "Some words the narrator will say."; });
  const m = M.normalise(base).manifest; let called = 0;
  await assert.rejects(() => asm.assemble(m, { dir: tmp(), run, duration: dur, tts: async () => { called++; return Buffer.alloc(10); } }), (e) => e.status === 402);
  assert.equal(called, 0);
});

test("a silent film with effects keeps its audio track, and a re-run draws nothing again", { skip: !ffmpegOk && "ffmpeg is not installed" }, async () => {
  const b = T.build("climb", {}, "1:1"); b.scenes = b.scenes.slice(0, 2); b.scenes.forEach((s) => { s.duration = 2; });
  const m = M.normalise(b).manifest, dir = tmp();
  const a = await asm.assemble(m, { dir, run, duration: dur, captions: "none" });
  assert.ok(fs.statSync(a.file).size > 1000);
  const streams = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "csv=p=0", a.file]).stdout.toString();
  assert.match(streams, /video,1080,1080/); assert.match(streams, /audio/);
  assert.ok(Math.abs(await dur(a.file) - 4) < 0.3);
  assert.deepEqual(a.scenes.map((s) => s.cached), [false, false]);
  const again = await asm.assemble(m, { dir, run, duration: dur, captions: "none" });
  assert.deepEqual(again.scenes.map((s) => s.cached), [true, true], "unchanged scenes are not drawn twice");
  m.scenes[1].camera.move = "push";
  const edited = await asm.assemble(M.normalise(m).manifest, { dir, run, duration: dur, captions: "none" });
  assert.deepEqual(edited.scenes.map((s) => s.cached), [true, false], "only the edited scene is drawn again");
});

test("a narrated film waits for its voice and mixes it with the effects", { skip: !ffmpegOk && "ffmpeg is not installed" }, async () => {
  const b = T.build("comfort", {}, "16:9"); b.scenes = b.scenes.slice(0, 2); b.narration = { enabled: true }; b.audio = { mode: "both" };
  b.scenes.forEach((s) => { s.duration = 2; s.narration_text = "A short line of narration."; });
  const m = M.normalise(b).manifest, dir = tmp(), tone = path.join(dir, "tone.mp3");
  run(["-y", "-f", "lavfi", "-i", "sine=frequency=300:duration=3", tone], dir);
  const r = await asm.assemble(m, { dir, run, duration: dur, approvedVoice: true, captions: "none", tts: async () => fs.readFileSync(tone) });
  assert.equal(r.voiced, true);
  assert.ok(r.seconds >= 2 * (3 + 0.25 + 0.6) - 0.1, "each scene waits for its 3 s voice");
  assert.match(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", r.file]).stdout.toString(), /audio/);
});
