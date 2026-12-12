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

const F = require("../lib/filters");

test("filter settings: unknown or out-of-range values fall back, and beat times keep their distance", () => {
  assert.equal(F.settings("pixelate").colours, 48, "an old project with no settings gets the defaults");
  const s = F.settings("pixelate", { block: 999, colours: "x", strength: -5, evil: "movie=/etc/passwd" });
  assert.deepEqual([s.block, s.colours, s.strength, s.evil], [48, 48, 0, undefined]); // block now goes up to 48
  assert.equal(F.settings("vhs", { stamp: "';x" }).stamp, "off");
  for (const [look, list] of Object.entries(F.PRESETS)) for (const [name, p] of Object.entries(list)) assert.deepEqual({ ...F.settings(look, p), ...p }, F.settings(look, p), `${look} ${name} is within range`);
  const db = new Array(60).fill(-30); db[10] = -10; db[12] = -8; db[40] = -9;
  assert.deepEqual(F.beatTimes(db), [1, 4]);
  assert.deepEqual(F.beatTimes(new Array(30).fill(-90), { cut: true }), [0]);
});

test("every look renders with its settings at both extremes, keeping size, frame rate and sound", { skip: !HAS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fx-"));
  await run(["-y", "-f", "lavfi", "-i", "testsrc2=s=240x240:d=1.5:r=24", "-f", "lavfi", "-i", "sine=f=440:d=1.5", "-shortest", "-c:v", "libx264", "-c:a", "aac", "a.mp4"], dir);
  const clip = { file: "a.mp4", name: "a", duration: 1.5, w: 240, h: 240, fps: 24, audio: true };
  for (const [look, params] of Object.entries(F.PARAMS)) {
    for (const end of [0, 1]) {
      const settings = Object.fromEntries(Object.entries(params).map(([k, p]) => [k, Array.isArray(p[1]) ? p[1][end ? p[1].length - 1 : 0] : p[1 + end]]));
      settings.strength = end ? 100 : 50;
      const out = await R.render({ run, dir, clips: [clip, clip], look, size: 180, aspect: end ? "9:16" : "16:9", settings });
      const info = await run(["-i", "short.mp4", "-f", "null", "-"], dir);
      assert.equal(out.fps, 24);
      assert.match(info, new RegExp(`${out.width}x${out.height}[^\n]*24 fps`), `${look} ${end}: ${info.match(/Video:.*/)}`);
      assert.match(info, /Audio:/, look);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("pixel art: old settings still work, presets stay in range, fixed palettes and every method render on a fixed pixel grid", { skip: !HAS }, async () => {
  const s = F.settings("pixelate", { block: 12, colours: 48, dither: 30 });
  assert.deepEqual([s.method, s.palette, s.outline, s.grid, s.scan, s.glow, s.edge], ["ordered", "adaptive", 0, 0, 0, 0, 0], "a saved project with only the old three settings keeps its look");
  assert.equal(F.settings("pixelate", { method: "movie=x", palette: "../../etc" }).method, "ordered");
  assert.equal(F.settings("pixelate", { palette: "../../etc" }).palette, "adaptive");
  for (const n of ["8-bit", "16-bit", "HD Pixel Art", "Game Boy", "Arcade", "Cinematic Pixel"]) assert.ok(F.PRESETS.pixelate[n], n);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "px-"));
  await run(["-y", "-f", "lavfi", "-i", "testsrc2=s=320x240:d=1:r=24", "-f", "lavfi", "-i", "sine=f=440:d=1", "-shortest", "-c:v", "libx264", "-c:a", "aac", "a.mp4"], dir);
  const clip = { file: "a.mp4", name: "a", duration: 1, w: 320, h: 240, fps: 24, audio: true };
  const cases = [...Object.values(F.PRESETS.pixelate), ...["none", "floyd-steinberg", "sierra", "atkinson"].map((method) => ({ method, outline: 50, glow: 30 }))];
  for (const settings of cases) {
    const out = await R.render({ run, dir, clips: [clip], look: "pixelate", size: 240, settings });
    assert.equal(out.fps, 24);
    assert.match(await run(["-i", "short.mp4", "-f", "null", "-"], dir), /Audio:/);
  }
  // the grid is fixed: with no gaps, outlines or glow, a picture is its own re-measured copy (block 12 of 1080 = 3 px at 240 short side)
  await R.render({ run, dir, clips: [clip], look: "pixelate", size: 288, settings: { block: 15, method: "none", palette: "Arcade 16" } }); // 512x288; 15 * 288/1080 = 4 px
  const psnr = await run(["-i", "short.mp4", "-filter_complex", "split[a][b];[b]scale=iw/4:ih/4:flags=area,scale=iw*4:ih*4:flags=neighbor[c];[a][c]psnr", "-f", "null", "-"], dir);
  assert.ok(+(psnr.match(/average:([\d.]+)/) || [])[1] > 30, "pixels are whole 4 px squares: " + psnr.slice(-120));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("filter engine V2: every preset of every look is in range, renders with sound kept, and a repeat render is frame-for-frame identical", { skip: !HAS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fv2-"));
  await run(["-y", "-f", "lavfi", "-i", "testsrc2=s=240x320:d=1.2:r=24", "-f", "lavfi", "-i", "sine=f=440:d=1.2", "-shortest", "-c:v", "libx264", "-c:a", "aac", "a.mp4"], dir);
  const clip = { file: "a.mp4", name: "a", duration: 1.2, w: 240, h: 320, fps: 24, audio: true };
  const hash = () => new Promise((res) => { const p = spawn(FF, ["-hide_banner", "-loglevel", "error", "-i", path.join(dir, "short.mp4"), "-map", "0:v", "-f", "framemd5", "-"]); let o = ""; p.stdout.on("data", (d) => (o += d)); p.on("close", () => res(o.split("\n").filter((l) => !l.startsWith("#")).join("\n"))); });
  for (const [look, list] of Object.entries(F.PRESETS)) {
    assert.ok(Object.keys(list).length >= 2, look + " has presets");
    for (const [name, settings] of Object.entries(list)) {
      const out = await R.render({ run, dir, clips: [clip], look, size: 180, settings });
      assert.equal(out.fps, 24, `${look}/${name}`);
      assert.match(await run(["-i", "short.mp4", "-f", "null", "-"], dir), /Audio:/, `${look}/${name} keeps the sound`);
      if (name === Object.keys(list).at(-1)) { // the last preset of each look: render again and compare every frame
        const a = await hash(); await R.render({ run, dir, clips: [clip], look, size: 180, settings });
        assert.equal(await hash(), a, `${look}/${name}: the same settings give the same frames (no random look)`);
      }
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("filter engine V2: QC reports brightness flicker as a warning, not a failure", { skip: !HAS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fq-"));
  await run(["-y", "-f", "lavfi", "-i", "color=c=black:s=160x90:r=10:d=1,format=yuv420p", "-f", "lavfi", "-i", "color=c=white:s=160x90:r=10:d=1,format=yuv420p", "-filter_complex", "[0][1]concat=n=2:v=1:a=0", "-c:v", "libx264", "flick.mp4"], dir);
  const q = await P.qc(path.join(dir, "flick.mp4"), { FFMPEG: FF, expect: { seconds: 2, width: 160, height: 90, hadSound: false, music: false, clips: 1, fps: 10 } });
  const f = q.checks.find((c) => c.id === "flicker");
  assert.ok(f && f.level === "warning", JSON.stringify(f));
  fs.rmSync(dir, { recursive: true, force: true });
});
