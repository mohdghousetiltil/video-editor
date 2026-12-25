// Face swap by measurement: the frame a swap is built on, the verdict on a finished swap and when it is remade (lib/face/swap-check.js),
// and the tracker itself on a real clip when Python and the face models are on this machine (lib/face/face_track.py). No fee.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const face = require("../lib/face");
const check = require("../lib/face/swap-check");

const fr = (t, o = {}) => ({ frame: Math.round(t * 24), t, found: true, open: 0.4, covered: false, turn: 0, roll: 0, score: 0.9, mouth: 0.8, self: 0.93, identity: 0.5, ...o });

test("keyframe: eyes most open and facing the camera wins; sunglasses and closed eyes are told apart", () => {
  const k = check.keyframes({ frames: [fr(0, { open: 0.5 }), fr(0.5, { open: 0.2 }), fr(1, { open: 0.45, turn: 0.4 }), fr(1.5, { open: 0.44 }), fr(2, { open: 0.3 })] });
  assert.equal(k.frames[0].t, 1.5, "the open, straight-on frame; frame 0 is an edge frame and often blurred");
  assert.equal(k.frames[0].frame, 37, "counted the way the swap model counts: 1-based at 24 a second");
  assert.equal(k.sunglasses, false); assert.equal(k.eyesUnsure, false);
  const shades = check.keyframes({ frames: [fr(0, { covered: true }), fr(1, { covered: true }), fr(2, { covered: true, open: 0 })] });
  assert.equal(shades.sunglasses, true); assert.equal(shades.frames.length, 0, "no frame behind sunglasses is offered");
  const shut = check.keyframes({ frames: [fr(0.5, { open: 0.1 }), fr(1, { open: 0.15 }), fr(1.5, { open: 0.12 })] });
  assert.equal(shut.eyesUnsure, true);
  assert.equal(check.nextKeyframe(k, k.frames[0].frame).t >= 1.9 || check.nextKeyframe(k, k.frames[0].frame).t <= 1.1, true, "a remake is built on a frame at least 0.4 s away");
});

test("verdict: a steady match is good, a wobble is weak, a face that fails on many frames is remade", () => {
  const src = { frames: Array.from({ length: 12 }, (_, i) => fr(i / 6, { mouth: 0.8 + 0.05 * Math.sin(i) })) };
  const good = check.judge({ frames: src.frames.map((f) => ({ ...f })), summary: {} }, src);
  assert.equal(good.verdict, "good"); assert.equal(good.follows.mouth, 1);
  const wobble = check.judge({ frames: src.frames.map((f, i) => ({ ...f, self: i % 2 ? 0.8 : 0.84 })), summary: { identityJumps: [24] } }, src);
  assert.equal(wobble.verdict, "weak"); assert.match(wobble.notes.join(" "), /wobbles/);
  const wrong = check.judge({ frames: src.frames.map((f, i) => ({ ...f, identity: i < 6 ? 0.2 : 0.5 })), summary: {} }, src);
  assert.equal(wrong.verdict, "remake"); assert.equal(wrong.identity.low, 0.5); assert.equal(wrong.worst[0].identity, 0.2);
  const lost = check.judge({ frames: src.frames.map((f, i) => (i < 9 ? { frame: f.frame, t: f.t, found: false } : f)), summary: {} }, src);
  assert.equal(lost.verdict, "remake"); assert.match(lost.notes.join(" "), /lost/);
  const frozen = check.judge({ frames: src.frames.map((f) => ({ ...f, mouth: 0.8 + 0.05 * Math.cos(f.t * 9) })), summary: {} }, src);
  assert.ok(frozen.follows.mouth < 0.3 && frozen.verdict === "weak", "a mouth that moves on its own does not copy the original");
  assert.equal(check.judge({ error: "Face tracking is not set up on this server." }).verdict, "unmeasured");
  // dark sunglasses: a low match with the picture is expected, so it is never remade for that (a real case: typical 0.37, worst 0.14, looked right)
  const shades = check.judge({ frames: src.frames.map((f, i) => ({ ...f, covered: true, identity: i < 6 ? 0.15 : 0.4 })), summary: {} }, src);
  assert.equal(shades.verdict, "weak"); assert.equal(shades.covered, true); assert.match(shades.notes.join(" "), /Sunglasses/);
});

test("tracker on a real clip: a face followed through it, sunglasses seen through reflections", { skip: !face.available() && "Python with OpenCV is not set up here", timeout: 120000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "track-"));
  try {
    const ff = process.env.FFMPEG || "ffmpeg", pic = path.join(__dirname, "..", "assets", "models", "face");
    // a moving test clip with no face: the tracker must answer, find nothing and never throw
    const clip = path.join(dir, "c.mp4");
    try { execFileSync(ff, ["-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=12:duration=1", "-pix_fmt", "yuv420p", clip], { stdio: "ignore" }); } catch { return; } // no ffmpeg here
    const t = await face.track(clip, [], { fps: 6 });
    assert.ok(!t.error, t.error); assert.equal(t.summary.found, 0); assert.ok(t.frames.length >= 4);
    assert.equal(check.judge(t).verdict, "unmeasured");
    assert.ok(fs.existsSync(pic));
    const sample = "C:/Users/moham/Downloads/vidjjeo.mp4"; // the swap this was built from, when it is on this machine
    if (fs.existsSync(sample)) {
      const s = await face.track(sample, [], { fps: 6 });
      assert.equal(s.summary.found, s.summary.sampled);
      assert.ok(s.summary.covered >= 0.9, "glossy black sunglasses with sky reflections read as covered");
      assert.equal(check.judge(s).verdict, "weak");
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("swap check: expressions copied from the original pass, and lost ones are named", () => {
  const check = require("../lib/face/swap-check");
  const frame = (t, gap, lift, open) => ({ t, found: true, gap, lift, open, mouth: 0.9 + gap / 4, turn: 0, roll: 0, identity: 0.6, self: 0.95 });
  const T = Array.from({ length: 24 }, (_, i) => i / 8);
  const wave = (i) => Math.max(0, Math.sin(i * 1.3));
  const blink = (i) => (i % 8 === 4 ? 0.05 : 0.6);
  const src = { frames: T.map((t, i) => frame(t, wave(i) * 0.4, 1.4 + wave(i + 3) * 0.2, blink(i))) };
  const copied = { frames: T.map((t, i) => frame(t, wave(i) * 0.35, 1.45 + wave(i + 3) * 0.18, blink(i))), summary: {} };
  const blank = { frames: T.map((t) => frame(t, 0.02, 1.4, 0.6)).map((f, i) => ({ ...f, gap: 0.02 + (i % 2) * 0.01 })), summary: {} };
  const good = check.judge(copied, src);
  assert.ok(good.expressions.score > 0.8);
  assert.deepStrictEqual(good.expressions.lost, []);
  assert.equal(check.blinks(src.frames), 3);
  const bad = check.judge(blank, src);
  assert.equal(bad.verdict, "weak");
  assert.ok(bad.expressions.lost.includes("the blinks"));
  assert.match(bad.notes.join(" "), /does not copy the original's expressions/);
});

test("Kling swap: the influencer's picture, the clip's sound and the user's own words go to the model", () => {
  const { ENGINES } = require("../routes/faceswap.js");
  const k = ENGINES.kling.input("v.mp4", "f.jpg", { holding: "red cap", sunglasses: true });
  assert.deepStrictEqual([k.video_url, k.image_urls, k.keep_audio], ["v.mp4", ["f.jpg"], true]);
  assert.match(k.prompt, /@Video1/); assert.match(k.prompt, /@Image1/);
  assert.match(k.prompt, /red cap in the hand/); assert.match(k.prompt, /sunglasses/);
  const r = ENGINES.kling.input("v", "f", { holding: "red cap", note: "remove the cap   please" }).prompt;
  assert.match(r, /The user also asked: "remove the cap please"/);
  assert.doesNotMatch(r, /red cap in the hand/, "a cap the user wants gone is not kept");
  assert.strictEqual(ENGINES.kling.minSecs, 3);
});
