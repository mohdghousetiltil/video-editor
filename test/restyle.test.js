// Restyle (Clipper -> Link): the looks, the edit plan, the music that follows the sound, and a real render through ffmpeg
// (skipped when ffmpeg is not installed).
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), { spawn, spawnSync } = require("child_process");
const R = require("../lib/restyle"), P = require("../lib/restyle-plan"), RP = require("../lib/restyle-profiles");
const FF = process.env.FFMPEG_PATH || "ffmpeg", HAS = !spawnSync(FF, ["-version"]).error;

test("filters and AI styles are two separate lists; every filter renders and says what it does", () => {
  for (const [id, f] of Object.entries(RP.FILTERS)) { assert.ok(f.label && f.does, id); assert.ok(R.LOOKS[id], id + " is renderable"); }
  for (const [id, x] of Object.entries(RP.AI_STYLES)) { assert.ok(x.prompt && x.negative, id); assert.ok(!R.LOOKS[id], id + " must never be rendered by a filter"); }
  assert.ok(!Object.values(RP.FILTERS).some((f) => /^(Anime|Pixel Art|Minecraft)/.test(f.label)), "a filter is not named like an AI style");
  assert.equal(RP.AI.available, false);
});

test("music follows the sound: low under speech, up in gaps, fast down, slow up, no pumping in short pauses", () => {
  const db = new Float32Array(100).fill(-30);           // speech all through
  for (let i = 40; i < 60; i++) db[i] = -75;              // a 2 s gap
  db[20] = -75;                                           // a 0.1 s pause between words
  const p = R.plan(db, { level: 0.18 });
  assert.equal(p.silentSource, false);
  assert.ok(p.gains[10] < 0.2 && p.gains[10] > 0.12, "about 15-20% under speech: " + p.gains[10]);
  assert.ok(p.gains[20] < 0.2, "a short pause does not bring the music up");
  assert.ok(p.gains[58] > 0.4 && p.gains[58] <= 0.6, "rises in a real gap, never above 60%: " + p.gains[58]);
  assert.ok(p.gains[39] < 0.25, "already ducked before the gap ends and speech returns? (no: still low before the gap)");
  assert.ok(p.gains[62] < p.gains[59], "drops quickly after the gap");
  const flat = R.plan(db, { level: 0.18, duck: false });
  assert.ok(Array.from(flat.gains).every((g) => Math.abs(g - 0.18) < 1e-6), "ducking off = steady level");
});

test("sound that never changes is treated as music already there, so much less is added; silence gets a fixed comfortable level", () => {
  const steady = new Float32Array(100).fill(-20);
  const p = R.plan(steady, { level: 0.18 });
  assert.equal(p.continuous, true); assert.ok(p.level < 0.07);
  const none = R.plan(new Float32Array(100).fill(-90));
  assert.equal(none.silentSource, true);
  const quiet = R.plan(new Float32Array(100).fill(-45));
  assert.equal(quiet.silentSource, false, "quiet speech is still speech");
});

test("the envelope fades in and out and never exceeds its cap", () => {
  const b = R.envelopeBuffer(new Float32Array(50).fill(0.5), { scale: 10, seconds: 5 });
  const at = (t, buf = b) => buf.readFloatLE(Math.round(t * 2000) * 8);
  assert.ok(at(0) < 0.01 && at(0.5) < at(2.5) && at(4.99) < at(2.5));
  assert.equal(at(2.5, R.envelopeBuffer(new Float32Array(50).fill(0.5), { scale: 100, seconds: 5 })), 6, "capped");
});

test("the plan: keep my order changes nothing; intelligent trims black ends only where sound is silent and drops copies but shows them", () => {
  const thumb = (v) => Buffer.alloc(18 * 32 * 3, v).toString("base64");
  const mk = (id, dur, v, extra = {}) => ({ id, name: id, duration: dur, a: { measure: { audio: true, blackAt: [], silentAt: [], thumbs: [thumb(v), thumb(v), thumb(v)], ...extra }, speechAtEnd: false, speechAtStart: false } });
  const clips = [mk("a", 6, 100, { blackAt: [[0, 1.5]], silentAt: [[0, 1.5]] }), mk("b", 6, 100), mk("c", 8, 200)];
  const keep = P.buildPlan(clips, { mode: "order" });
  assert.deepEqual(keep.items.map((x) => x.id), ["a", "b", "c"]); assert.ok(keep.items.every((x) => x.include && x.start === 0));
  assert.ok(keep.items[1].why.join().includes("almost the same"), "order mode only says so");
  const smart = P.buildPlan(clips, { mode: "intelligent" });
  const a = smart.items.find((x) => x.id === "a"), b = smart.items.find((x) => x.id === "b");
  assert.equal(a.start, 1.5); assert.equal(b.include, false); assert.ok(smart.skipped === 1);
  // black over a stretch that has sound is NOT trimmed
  const loud = P.buildPlan([mk("a", 6, 100, { blackAt: [[0, 1.5]], silentAt: [] })], { mode: "intelligent" });
  assert.equal(loud.items[0].start, 0);
  // speech at a join: a short crossfade, nothing cut through
  const sp = [mk("a", 6, 100), mk("b", 6, 200)]; sp[0].a.speechAtEnd = true;
  const j = P.buildPlan(sp, { mode: "order" }).items[1].join;
  assert.equal(j.type, "fade"); assert.ok(j.duration <= 0.25);
});

const run = (args, cwd) => new Promise((res, rej) => { const p = spawn(FF, ["-hide_banner", "-nostats", ...args], { cwd }); let e = ""; p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c === 0 ? res(e) : rej(new Error(e.slice(-400))))); });

test("a real render: two clips, one look, original sound kept, one music track, and the checks pass", { skip: !HAS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-"));
  await run(["-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:d=3:r=25", "-f", "lavfi", "-i", "sine=f=440:d=3,volume=0.5", "-shortest", "-c:v", "libx264", "-c:a", "aac", "a.mp4"], dir);
  await run(["-y", "-f", "lavfi", "-i", "mandelbrot=s=180x320:r=25", "-t", "2", "-c:v", "libx264", "b.mp4"], dir);
  await run(["-y", "-f", "lavfi", "-i", "sine=f=200:d=10", "-c:a", "aac", "music.m4a"], dir);
  const clips = [{ file: "a.mp4", name: "a", duration: 3, w: 320, h: 180, audio: true }, { file: "b.mp4", name: "b", duration: 2, w: 180, h: 320, audio: false }];
  const out = await R.render({ run, dir, clips, look: "poster", size: 180, music: { file: path.join(dir, "music.m4a"), name: "t" }, level: 0.18 });
  assert.equal(out.clips, 2); assert.ok(Math.abs(out.seconds - 4.5) < 0.6, "length " + out.seconds);
  const q = await P.qc(path.join(dir, "short.mp4"), { FFMPEG: FF, expect: { seconds: out.seconds, width: out.width, height: out.height, hadSound: true, music: true, clips: 2 } });
  assert.notEqual(q.worst, "fail", JSON.stringify(q.checks.filter((c) => c.level === "fail")));
  assert.equal(out.keepOriginal, true); assert.deepEqual(out.matched, []);
  fs.rmSync(dir, { recursive: true, force: true });
});
