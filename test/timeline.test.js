// The shared timeline (lib/timeline.js): a UGC ad rendered on the server writes the timeline a phone renders from, and
// that timeline is the cut the server really made: the same length in frames, every shot where the server put it.
// Real ffmpeg on made-up clips; nothing paid.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const TL = require("../lib/timeline");
const post = require("../lib/ugc/post");

let hasFF = true; try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { hasFF = false; }
const run = (args, cwd) => new Promise((ok, no) => {
  let e = ""; const p = spawn("ffmpeg", ["-hide_banner", "-nostats", ...args], { cwd });
  p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c === 0 ? ok(e) : no(new Error(e.slice(-400)))));
});
const info = (f) => new Promise((ok) => { let e = ""; const p = spawn("ffmpeg", ["-hide_banner", "-i", f]); p.stderr.on("data", (d) => (e += d)); p.on("close", () => ok(e)); });
const duration = async (f) => { const m = (await info(f)).match(/Duration: (\d+):(\d+):([\d.]+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; };
const hasAudio = async (f) => /Audio:/.test(await info(f));
const frames = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", f]).toString().trim());

test("a rendered ad writes its timeline, and the timeline is the cut the server made", { skip: !hasFF && "ffmpeg not installed", timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tl-"));
  const clip = async (name, secs, hz) => { await run(["-y", "-f", "lavfi", "-i", `testsrc2=s=360x640:r=24:d=${secs}`, "-f", "lavfi", "-i", `sine=f=${hz}:d=${secs}`, "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", name], dir); return path.join(dir, name); };
  const photo = path.join(dir, "product.jpg");
  await run(["-y", "-f", "lavfi", "-i", "testsrc=s=400x400", "-frames:v", "1", photo], dir);
  const shots = [
    { id: "a", name: "Hook", file: await clip("a.mp4", 2.5, 440), duration: 2.5, speech: "none", transition: "cut" },
    { id: "b", name: "Use", file: await clip("b.mp4", 3, 550), duration: 3, speech: "none", transition: "cut", insert: true, card: "New" },
    { id: "c", name: "Product", source: "photo", file: photo, duration: 2, speech: "none", transition: "cut", title: "Try it" },
  ];
  const opts = post.settings({ preset: "custom", width: 360, height: 640, grade: { on: false }, music: { mood: "chill" } });
  const out = await post.render({ run, duration, hasAudio, dir: path.join(dir, "out"), shots, opts, productImage: photo, graphics: null });
  const tl = out.timeline;
  assert.deepEqual(TL.check(tl), [], "the timeline is complete");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "out", "timeline.json"), "utf8")), JSON.parse(JSON.stringify(tl)), "written next to the ad");
  assert.equal(tl.width, 360); assert.equal(tl.height, 640); assert.equal(tl.fps, out.fps);
  assert.equal(tl.frames, frames(out.file), "the same number of frames as the finished ad");
  out.shots.forEach((s, i) => assert.equal(tl.clips[i].at, Math.round(s.start * tl.fps), `${s.name} starts on the same frame`));
  assert.equal(tl.clips[2].kind, "photo"); assert.equal(tl.clips[2].motion, "push"); assert.equal(tl.clips[1].punch, true, "every other filmed shot gets the push-in");
  assert.equal(tl.black.length, 2, "a black beat at both hard cuts");
  assert.ok(tl.text.some((t) => t.style === "Title" && t.text === "Try it"));
  assert.equal(tl.cards.length, 1); assert.equal(tl.cards[0].src, photo);
  assert.ok(tl.music && fs.existsSync(tl.music.src) && tl.music.volume > 0, "the music bed is kept for the phone");
  for (const f of TL.sources(tl)) assert.ok(fs.existsSync(f), "every source exists: " + f);
});

test("check() finds gaps, a wrong total and words past the end; at() says what is on screen", () => {
  const tl = { v: 1, width: 100, height: 200, fps: 25, frames: 50, seconds: 2, joins: [{ k: 1, type: "fade", at: 20, frames: 10 }], black: [], cards: [], text: [],
    clips: [{ src: "a", at: 0, frames: 30 }, { src: "b", at: 20, frames: 30 }] };
  assert.deepEqual(TL.check(tl), []);
  assert.equal(TL.at(tl, 5).clip.src, "a");
  const mid = TL.at(tl, 25); assert.equal(mid.clip.src, "a"); assert.equal(mid.next.src, "b"); assert.equal(mid.mix, 0.5);
  assert.equal(TL.at(tl, 49).clip.src, "b"); assert.equal(TL.at(tl, 50), null);
  assert.match(TL.check({ ...tl, clips: [tl.clips[0], { ...tl.clips[1], at: 22 }] }).join(), /does not start where/);
  assert.match(TL.check({ ...tl, frames: 60 }).join(), /do not add up/);
  assert.match(TL.check({ ...tl, text: [{ from: 3, to: 4, text: "late" }] }).join(), /outside the video/);
  const m = TL.mapSources({ ...tl, music: { src: "m" } }, (s) => "/x/" + s);
  assert.deepEqual(TL.sources(m), ["/x/a", "/x/b", "/x/m"]);
});
