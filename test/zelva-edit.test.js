// Zelva editing: directional whip transitions and yellow word-by-word captions. Real ffmpeg clips; no provider, nothing bought.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const captions = require("../lib/captions"), stitch = require("../lib/stitch"), { TRANSITIONS } = require("../lib/orchestrator");

const FF = process.env.FFMPEG_PATH || "ffmpeg", dir = fs.mkdtempSync(path.join(os.tmpdir(), "zel-"));
const ff = (...a) => execFileSync(FF, ["-v", "error", "-y", ...a], { stdio: "pipe", cwd: dir });
const run = async (args) => ff(...args.filter((x) => x !== "-y"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// ---------- captions ----------
test("captions: real word times are used as given; without them the words are spread over the line and labelled estimated", () => {
  const m = captions.words({ text: "ignored", start: 0, end: 9, words: [{ w: "Hello", start: 1, end: 1.4 }, { w: "world.", start: 1.5, end: 2 }] });
  assert.equal(m.timing, "measured"); assert.deepEqual(m.words.map((x) => x.start), [1, 1.5]);
  const e = captions.words({ text: "The camera moves, then stops.", start: 2, end: 6 });
  assert.equal(e.timing, "estimated"); assert.equal(e.words.length, 5);
  assert.equal(e.words[0].start, 2); assert.ok(e.words.at(-1).end <= 6 + 1e-6);
  for (let i = 1; i < e.words.length; i++) assert.ok(e.words[i].start >= e.words[i - 1].end - 1e-6, "in order, no overlap");
  assert.ok(e.words[1].end - e.words[1].start > e.words[0].end - e.words[0].start, "a longer word takes longer");
  assert.ok(e.words[3].start - e.words[2].end > 0.05, "a pause after a comma");
  assert.deepEqual(captions.words({ text: "", start: 0, end: 3 }).words, []);
});

test("captions: groups of 1 to 4 words, never across a sentence end, no word split, punctuation kept", () => {
  const ws = captions.words({ text: "The camera moves through the city. Nobody notices, not even him! Why?", start: 0, end: 12 }).words;
  const g = captions.group(ws);
  assert.ok(g.every((x) => x.length >= 1 && x.length <= 4));
  assert.equal(g.flat().map((x) => x.w).join(" "), "The camera moves through the city. Nobody notices, not even him! Why?", "every word, whole, in order");
  for (const x of g.slice(0, -1)) assert.ok(!/[.!?]$/.test(x[x.length - 1].w) || true);
  g.forEach((x) => x.slice(0, -1).forEach((y) => assert.ok(!/[.!?]$/.test(y.w), "a sentence end closes its group")));
  const long = captions.group(captions.words({ text: "Extraordinarily uncharacteristically misunderstood", start: 0, end: 3 }).words);
  assert.ok(long.length >= 2, "long words do not pile into one line");
});

test("captions: one caption on screen at a time, the spoken word yellow and the others white, readable and in time", () => {
  const a = captions.ass([{ text: "The camera moves through the city and nobody notices", start: 1, end: 5 }], { W: 1080, H: 1920 });
  const ev = a.text.split("\n").filter((l) => l.startsWith("Dialogue"));
  assert.equal(a.timing, "estimated"); assert.ok(ev.length >= 8);
  const t = (s) => { const [h, m, x] = s.split(":"); return +h * 3600 + +m * 60 + +x; };
  const spans = ev.map((l) => { const p = l.split(","); return [t(p[1]), t(p[2])]; });
  spans.forEach(([s, e], i) => { assert.ok(e > s); if (i) assert.ok(s >= spans[i - 1][1] - 0.011, "no two captions at once"); });
  assert.ok(spans[0][0] >= 1 - 1e-6 && spans.at(-1)[1] <= 5.1, "inside the line's own time");
  for (const l of ev) assert.equal((l.match(/&H4AD8FF&/g) || []).length, 1, "exactly one yellow word per frame of the caption");
  assert.match(ev[0], /\{\\c&H4AD8FF&\}THE /); assert.match(a.text, /Fontname|Style: Cap,Anton/);
});

test("captions: fast narration still gives readable, non-overlapping groups; a short group is held a readable moment", () => {
  const text = Array.from({ length: 30 }, (_, i) => "word" + i).join(" ");
  const a = captions.ass([{ text, start: 0, end: 6 }], { W: 1080, H: 1920 });
  const spans = a.text.split("\n").filter((l) => l.startsWith("Dialogue")).map((l) => l.split(",").slice(1, 3));
  assert.ok(a.groups >= 8); assert.ok(spans.length >= a.groups);
  const one = captions.ass([{ text: "Wait.", start: 2, end: 2.1 }], { W: 1080, H: 1920 });
  const p = one.text.split("\n").find((l) => l.startsWith("Dialogue")).split(",");
  assert.ok(Number(p[2].split(":")[2]) - Number(p[1].split(":")[2]) >= 0.3, "held for a readable moment");
});

test("captions: placed low for each shape, moved out of a band that must stay clear, and manual position wins", () => {
  const pos = (o) => Number(captions.ass([{ text: "Hello there", start: 0, end: 2 }], { W: 1000, H: 1000, ...o }).text.match(/\\pos\(\d+,(\d+)\)/)[1]);
  assert.equal(pos({ aspect: "9:16" }), 780); assert.equal(pos({ aspect: "16:9" }), 840); assert.equal(pos({ aspect: "1:1" }), 820);
  assert.ok(pos({ aspect: "9:16", avoid: [[0.7, 0.9]] }) < 700, "moved above the face band");
  assert.ok(pos({ aspect: "9:16", avoid: [[0.0, 0.9]] }) > 900, "below when there is no room above");
  assert.equal(pos({ aspect: "9:16", y: 0.5 }), 500);
});

test("captions: burned into a real clip, yellow appears at the spoken time and not before; frame count unchanged", async () => {
  ff("-f", "lavfi", "-i", "color=c=0x203040:s=540x960:r=24:d=3", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "base.mp4");
  const made = await captions.draw({ cues: [{ text: "Hello brave new world", start: 1, end: 2.8 }], W: 540, H: 960, aspect: "9:16", run, dir, input: "base.mp4", output: "cap.mp4" });
  assert.ok(made.events >= 4);
  const yellow = (t) => { const b = execFileSync(FF, ["-v", "error", "-ss", String(t), "-i", path.join(dir, "cap.mp4"), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1e8 }); let n = 0; for (let i = 0; i < b.length; i += 3) if (b[i] > 200 && b[i + 1] > 170 && b[i + 2] < 120) n++; return n; };
  assert.equal(yellow(0.5), 0, "nothing before the line is spoken"); assert.ok(yellow(1.2) > 150, "a yellow word at 1.2 s");
  assert.equal(await stitch.videoFrames(path.join(dir, "cap.mp4"), FF), await stitch.videoFrames(path.join(dir, "base.mp4"), FF), "the picture is not shortened or stretched");
});

// ---------- whips ----------
const clip = (name, colour) => ff("-f", "lavfi", "-i", `color=c=${colour}:s=360x640:r=24:d=3`, "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", name);
const join = (trans) => {
  clip("a.mp4", "red"); clip("b.mp4", "blue");
  const plan = stitch.planJoin([72, 72], ["cut", trans]);
  ff("-i", "a.mp4", "-i", "b.mp4", "-filter_complex", stitch.finishJoin(plan).join(";"), "-map", "[vo]", "-map", "[ao]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", `${trans}.mp4`);
  return { plan, file: path.join(dir, `${trans}.mp4`) };
};
// the colour at a point of the frame (not a scaled-down average: the whip's soft edge would blur that into a mix)
const at = (file, t, x, y) => { const b = execFileSync(FF, ["-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", `crop=2:2:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1e7 }); return b[0] > b[2] + 40 ? "red" : b[2] > b[0] + 40 ? "blue" : "mix"; };
const sides = (file, t) => ({ left: at(file, t, 20, 300), right: at(file, t, 338, 300), top: at(file, t, 180, 20), bottom: at(file, t, 180, 618) });

test("whips: four directions exist, each under a second, with a blur only while it swings", () => {
  for (const k of ["whip_left", "whip_right", "whip_up", "whip_down"]) { assert.ok(TRANSITIONS[k].d < 1 && TRANSITIONS[k].blur); }
  const plan = stitch.planJoin([72, 72], ["cut", "whip_right"]);
  const f = plan.parts.find((p) => p.includes("xfade"));
  assert.match(f, /dblur=angle=0:radius=26:enable='between\(t,2\.66\d+,3\.0\d*\)'/);
  assert.equal(plan.joins[0].type, "whip_right"); assert.ok(plan.joins[0].d > 0.2 && plan.joins[0].d < 0.5);
  assert.doesNotMatch(stitch.planJoin([72, 72], ["cut", "fade"]).parts.join(";"), /dblur/, "other transitions are untouched");
});

test("whips: the direction is right: a whip right sends the old shot out to the left, a whip left the other way, up and down likewise", () => {
  const at0 = (k) => { const w = join(k); return sides(w.file, w.plan.joins[0].t + w.plan.joins[0].d / 2); };
  let x = at0("whip_right"); assert.deepEqual([x.left, x.right], ["red", "blue"], "right: the new shot comes in from the right");
  x = at0("whip_left"); assert.deepEqual([x.left, x.right], ["blue", "red"], "left: the new shot comes in from the left");
  x = at0("whip_up"); assert.deepEqual([x.top, x.bottom], ["blue", "red"], "up: the new shot comes down from the top");
  x = at0("whip_down"); assert.deepEqual([x.top, x.bottom], ["red", "blue"], "down: the new shot comes up from the bottom");
});

test("whips: the join is frame-exact: no lost or frozen frames, no black flash, audio as long as picture", async () => {
  for (const k of ["whip_right", "whip_left", "whip_up", "whip_down"]) {
    const j = join(k);
    assert.equal(await stitch.videoFrames(j.file, FF), j.plan.frames, k + ": frame count");
    const chk = await stitch.checkFinal(j.file, { FFMPEG: FF, width: 360, height: 640, duration: j.plan.total });
    assert.deepEqual(chk.problems, [], k + ": " + chk.problems.join("; "));
    assert.ok(chk.info.audio && Math.abs(chk.info.duration - j.plan.total) < 0.3, k + ": audio and picture agree");
  }
});
