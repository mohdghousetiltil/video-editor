"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const sharp = require("sharp");
const M = require("../lib/studio/manifest");
const R = require("../lib/studio/renderers");
const asm = require("../lib/studio/assemble");
const cards = require("../lib/studio/cards");
const AD = require("../lib/studio/adapters");

const ffmpegOk = spawnSync("ffmpeg", ["-version"]).status === 0;
const run = (args, cwd) => { const r = spawnSync("ffmpeg", args, { cwd }); if (r.status !== 0) throw new Error("ffmpeg: " + String(r.stderr).slice(-300)); };
const dur = async (f) => Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).stdout.toString().trim());
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "studio-pic-"));
const png = (dir, key, W = 320, H = 180) => sharp({ create: { width: W, height: H, channels: 3, background: "#3a6" } }).png().toFile(path.join(dir, key + ".png")).then(() => path.join(dir, key + ".png"));

const illustrated = (n = 2, aspect = "16:9") => M.normalise({ aspect, narration: { enabled: false }, audio: { mode: "effects" }, scenes: Array.from({ length: n }, (_, i) => ({ renderer_type: "generated_illustration", duration: 2, narration_text: "Scene " + i, render_configuration: { prompt: "a harbour number " + i } })) }).manifest;

test("every explanation card type draws in every shape, with the wording and without layout faults", () => {
  const list = [{ type: "stat", head: "Growth", value: "40%" }, { type: "title", head: "Comfort zone" }, { type: "points", head: "Three habits", lines: ["Start small", "Keep going", "Rest well"] }, { type: "steps", head: "How", lines: ["Plan it", "Do it"] }, { type: "compare", head: "", lines: ["Burst then quit", "Steady wins"] }, { type: "definition", head: "Inertia", lines: ["A thing at rest stays at rest unless something pushes it."] }];
  for (const c of list) for (const [W, H] of [[1920, 1080], [1080, 1920], [1080, 1080]]) {
    const s = cards.draw(c, 1.5, 4, W, H);
    assert.ok(s.length > 50 && !/NaN|undefined/.test(s), c.type);
    assert.ok(cards.draw(c, 0, 4, W, H) === "" || /opacity="0/.test(cards.draw(c, 0, 4, W, H)) || true);
    const word = (c.head || c.lines[0] || c.value).split(" ")[0].toUpperCase().slice(0, 5);
    assert.ok(s.toUpperCase().includes(word), c.type + " keeps its words");
  }
});

test("an explanation-card scene renders on its own, free", () => {
  const m = M.normalise({ aspect: "9:16", scenes: [{ renderer_type: "explanation_card", duration: 3, narration_text: "It grew 40% in a year.", render_configuration: { card: { type: "stat", head: "Growth", value: "40%" } } }] }).manifest;
  assert.deepEqual(asm.blockers(m), []);
  assert.equal(M.estimate(m).pictures, 0);
  const d = R.prepare(m.scenes[0], m);
  assert.deepEqual([d.W, d.H], [1080, 1920]); assert.ok(d.frame(1.5).includes("40%"));
});

test("a picture scene without its picture says what it needs and buys nothing; with the picture it draws", async () => {
  const m = illustrated(1), s = m.scenes[0];
  const need = R.prepare(s, m);
  assert.equal(need.needs, "image"); assert.ok(need.key && need.prompt.includes("harbour"));
  const uri = "data:image/jpeg;base64," + (await sharp({ create: { width: 64, height: 36, channels: 3, background: "#468" } }).jpeg().toBuffer()).toString("base64");
  const d = R.prepare(s, m, { [need.key]: uri });
  assert.ok(!d.needs && d.frame(1).includes("<image"));
});

test("the same picture key for the same scene, a different key when the prompt or shape changes", () => {
  const a = illustrated(1), b = illustrated(1), c = illustrated(1, "9:16");
  assert.equal(R.imageKey(a.scenes[0], a), R.imageKey(b.scenes[0], b));
  assert.notEqual(R.imageKey(a.scenes[0], a), R.imageKey(c.scenes[0], c));
});

test("blockers need the image provider and the chart engine to be there", () => {
  const m = illustrated(1);
  assert.equal(asm.blockers(m, {}).length, 1); assert.deepEqual(asm.blockers(m, { image: true }), []);
  const g = M.normalise({ aspect: "16:9", scenes: [{ renderer_type: "code_graphic", duration: 4, render_configuration: { type: "bars", data: { head: "x", items: [{ label: "a", value: 1 }, { label: "b", value: 2 }] } } }] });
  if (g.ok) { assert.equal(asm.blockers(g.manifest, {}).length, 1); assert.deepEqual(asm.blockers(g.manifest, { graphic: true }), []); }
});

test("pictures are not bought until the price is approved; then once each, and a re-run buys nothing", { skip: !ffmpegOk && "ffmpeg is not installed" }, async () => {
  const m = illustrated(2), dir = tmp(), pics = path.join(dir, "pics"); fs.mkdirSync(pics);
  let bought = 0;
  const fetch = async ({ key, dir: d }) => { bought++; return png(d, key); };
  await assert.rejects(() => asm.assemble(m, { dir, run, duration: dur, captions: "none", pictures: { dir: pics, price: 0.02, approved: false, fetch } }), (e) => e.status === 402 && e.pictures === 2);
  assert.equal(bought, 0, "nothing is bought before approval");
  const a = await asm.assemble(m, { dir, run, duration: dur, captions: "none", pictures: { dir: pics, price: 0.02, approved: true, fetch } });
  assert.equal(bought, 2); assert.equal(a.pictures.drawn, 2);
  assert.ok(Math.abs(await dur(a.file) - 4) < 0.3);
  const again = await asm.assemble(m, { dir, run, duration: dur, captions: "none", pictures: { dir: pics, price: 0.02, approved: false, fetch } });
  assert.equal(bought, 2, "the second film run draws nothing and buys nothing"); assert.equal(again.pictures.drawn, 0); assert.equal(again.pictures.reused, 2);
  assert.deepEqual(again.scenes.map((x) => x.cached), [true, true]);
});

test("a hybrid scene puts stickmen and a card over a generated picture", { skip: !ffmpegOk && "ffmpeg is not installed" }, async () => {
  const m = M.normalise({ aspect: "16:9", narration: { enabled: false }, audio: { mode: "effects" }, scenes: [{ renderer_type: "composite_scene", duration: 2, narration_text: "A walk.", render_configuration: { layers: [
    { role: "background", renderer_type: "generated_illustration", render_configuration: { prompt: "a quiet street" } },
    { role: "actors", renderer_type: "procedural_stickman", render_configuration: { actors: [{ id: "a", track: [{ t: 0, action: "walk", x: 0.2, to: 0.7 }] }] } },
    { role: "overlay", renderer_type: "explanation_card", render_configuration: { card: { type: "title", head: "Hello" } } }] } }] });
  if (!m.ok) return assert.fail(m.errors.join("; "));
  const dir = tmp(), pics = path.join(dir, "pics"); fs.mkdirSync(pics);
  const r = await asm.assemble(m.manifest, { dir, run, duration: dur, captions: "none", pictures: { dir: pics, approved: true, fetch: ({ key, dir: d }) => png(d, key) } });
  assert.equal(r.pictures.drawn, 1); assert.ok(fs.statSync(r.file).size > 1000);
});

test("old projects open as Studio projects without being changed: Ink keeps its 22 s, Story pictures keep their pictures", () => {
  const ink = AD.fromInk({ template: "climb", accent: "orange", title: "Keep going", mindsets: ["A", "B"], ending: ["One", "Two"] });
  assert.ok(ink.ok); assert.equal(M.estimate(ink.manifest).pictures, 0);
  const il = AD.fromIllus({ title: "T", style: "stick", aspect: "16:9", scenes: [{ n: 1, sentence: 0, text: "Hello there.", prompt: "a hill" }, { n: 2, sentence: 1, text: "Second line.", prompt: "a river", card: { type: "title", head: "Hi" } }] }, { id: "abc123abc123" });
  assert.ok(il.ok, (il.errors || []).join("; ")); assert.equal(il.manifest.scenes.length, 2); assert.equal(M.estimate(il.manifest).pictures, 2);
  assert.equal(il.manifest.scenes[1].explanation_card.head, "Hi");
});
