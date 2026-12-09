// Camera Intelligence: the schema, the move recommended from a story beat, the prompt written from it, what a model is
// allowed to be sent, and (with ffmpeg-made clips of known camera moves) whether a clip's camera is read correctly.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const camera = require("../lib/camera");
const clipcheck = require("../lib/clipcheck");
const capability = require("../lib/capability");

test("camera schema: a valid move is completed, a bad one is named", () => {
  const ok = camera.parse({ move: "push_in", speed: "slow", seconds: 5, purpose: "discovery", junk: 1 });
  assert.equal(ok.camera.move, "push_in"); assert.equal(ok.camera.height, "eye level"); assert.equal(ok.camera.junk, undefined);
  assert.match(camera.parse({ move: "teleport" }).error, /unknown camera movement/);
  assert.match(camera.parse({ move: "push_in", speed: "warp" }).error, /speed must be/);
  assert.match(camera.parse({ move: "push_in", seconds: 400 }).error, /duration/);
  assert.match(camera.parse({ move: "static", speed: "fast" }).error, /no speed/);
  assert.match(camera.parse(null).error, /no camera direction/);
  for (const id of Object.keys(camera.MOVES)) assert.ok(camera.WORDS[id], id + " has words for a prompt");
});

test("camera recommendation: follows the story beat, can be overridden, and is the same every time", () => {
  assert.equal(camera.recommend({ purpose: "discovery" }).camera.move, "push_in");
  assert.equal(camera.recommend({ purpose: "dialogue" }).camera.move, "static");
  assert.equal(camera.recommend({ purpose: "hook" }).camera.speed, "fast");
  assert.equal(camera.recommend({ purpose: "closing", seconds: 2 }).camera.speed, "medium", "a 2 s shot cannot carry a slow move");
  assert.equal(camera.recommend({}).camera.move, "drift");
  assert.deepEqual(camera.recommend({ purpose: "twist" }), camera.recommend({ purpose: "twist" }));
});

test("camera prompt: one movement, identity kept, and a reference clip only for a model that is proven", () => {
  const plain = camera.prompt({ move: "track_left", speed: "fast", foreground: "a crowd" }, { hasStartFrame: true });
  assert.match(plain.text, /starting frame/); assert.match(plain.text, /right to left/); assert.match(plain.text, /crowd.*parallax/);
  assert.match(plain.text, /Do not introduce new characters/); assert.equal(plain.fallback, false);
  assert.equal((plain.text.match(/camera (travels|pans|dollies|cranes)/g) || []).length, 1, "one movement sentence");
  const unproven = camera.prompt({ move: "push_in" }, { referenceClip: true, caps: capability.describe({ id: "x/y", name: "Model Y", tags: ["video-reference"], frames: ["first_frame"] }) });
  assert.equal(unproven.fallback, true); assert.match(unproven.notes[0], /no proven camera-reference/); assert.doesNotMatch(unproven.text, /reference video/);
  const proven = camera.prompt({ move: "push_in" }, { referenceClip: true, caps: { name: "Z", cameraReference: { value: true, source: "measured" } } });
  assert.equal(proven.fallback, false); assert.match(proven.text, /ONLY to show how the camera moves/); assert.match(proven.text, /no people, faces/);
  assert.match(camera.prompt({ move: "static" }).text, /deliberate, steady/); assert.doesNotMatch(camera.prompt({ move: "static" }).text, /keeps moving/);
});

test("capability: no model claims camera-reference support until it has been measured", () => {
  for (const m of [{ id: "a", tags: ["video-reference"], inputs: ["video"], frames: ["first_frame"] }, { id: "b" }]) {
    const d = capability.describe(m);
    assert.deepEqual([d.cameraReference.value, d.cameraReference.source], [null, "unverified"]);
    assert.equal(camera.referenceUsable(d).ok, false);
  }
});

test("camera adherence: right way is strong, wrong way and no move are flagged, a planned still shot is fine", () => {
  const path = (o) => ({ seconds: 4, dx: 0, dy: 0, zoom: 0, agree: 1, shake: 0, cuts: [], ...o });
  const right = path({ dx: 60 }); // 15 a second to the right
  assert.equal(camera.adherence({ move: "track_right" }, right).adherence >= 80, true);
  const wrong = camera.adherence({ move: "track_left" }, right);
  assert.equal(wrong.adherence < 50, true); assert.equal(wrong.findings[0].code, "camera-direction"); assert.match(wrong.findings[0].evidence, /measured: sideways right/);
  const none = camera.adherence({ move: "crane_up" }, path());
  assert.equal(none.adherence, 0); assert.equal(none.findings[0].code, "camera-missing");
  assert.equal(camera.adherence({ move: "static" }, path()).adherence, 100);
  assert.equal(camera.adherence({ move: "static" }, path()).findings.length, 0, "a deliberate still shot is not a defect");
  assert.equal(camera.adherence({ move: "track_right", speed: "slow" }, right).findings.some((f) => f.code === "camera-excess"), true);
  assert.equal(camera.adherence({ move: "track_right" }, path({ dx: 60, cuts: [2.5] })).findings.some((f) => f.code === "camera-cut"), true);
  assert.equal(camera.adherence({ move: "track_right" }, null).adherence, null);
});

// ---- real clips with a known camera move (ffmpeg only) ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cam-"));
const ff = (...a) => execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-v", "error", "-y", ...a], { stdio: "pipe" });
const W = 360, H = 640;
let measured;
async function clips() {
  if (measured) return measured;
  const canvas = path.join(dir, "canvas.png");
  ff("-f", "lavfi", "-i", "mandelbrot=s=1800x1800:start_scale=2:end_scale=2:end_pts=1,eq=contrast=1.4,noise=alls=40:allf=t", "-frames:v", "1", canvas);
  const make = (name, vf, input = ["-loop", "1", "-framerate", "24", "-i", canvas]) => { const f = path.join(dir, name + ".mp4"); ff(...input, "-t", "4", "-vf", vf, "-pix_fmt", "yuv420p", f); return f; };
  const zoom = (z) => `crop=1000:1000:400:400,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=24`;
  const files = {
    still: make("still", `crop=${W}:${H}:700:600`),
    right: make("right", `crop=${W}:${H}:'300+t*120':600`), left: make("left", `crop=${W}:${H}:'1200-t*120':600`),
    up: make("up", `crop=${W}:${H}:700:'1000-t*120'`), down: make("down", `crop=${W}:${H}:700:'200+t*120'`),
    push: make("push", zoom("1+0.25*on/24")), pull: make("pull", zoom("1.9-0.25*on/24")),
    shake: make("shake", `crop=${W}:${H}:'700+25*sin(t*47)+18*sin(t*113)':'600+25*cos(t*61)+18*sin(t*97)'`),
  };
  // someone moves in front of a camera that does not
  files.subject = make("subject", `crop=${W}:${H}:700:600[bg];color=red:s=90x90:r=24,format=yuv420p[box];[bg][box]overlay=x='t*70':y=250`);
  // two different views joined with a hard cut in the middle
  const a = make("cutA", `crop=${W}:${H}:100:100,trim=duration=2`), b = make("cutB", `crop=${W}:${H}:1300:1000,trim=duration=2`);
  fs.writeFileSync(path.join(dir, "list.txt"), `file '${a.replace(/\\/g, "/")}'\nfile '${b.replace(/\\/g, "/")}'\n`);
  files.cut = path.join(dir, "cut.mp4"); ff("-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"), "-c", "copy", files.cut);
  measured = {};
  for (const [k, f] of Object.entries(files)) measured[k] = (await clipcheck.measureCached(f, {})).path;
  return measured;
}

test("real clips: the camera's direction is read correctly for sideways, up, down, in and out moves", async () => {
  const p = await clips(), a = (k) => camera.actual(p[k]);
  assert.equal(a("still").h, null); assert.equal(a("still").v, null); assert.equal(a("still").d, null);
  assert.equal(a("right").h, "right"); assert.equal(a("left").h, "left");
  assert.equal(a("up").v, "up"); assert.equal(a("down").v, "down");
  assert.equal(a("push").d, "in"); assert.equal(a("pull").d, "out");
  assert.equal(a("push").h, null, "a zoom is not read as a pan");
});

test("real clips: a moving subject is not camera movement, shake is shake, a hard cut is a cut", async () => {
  const p = await clips();
  const subject = camera.actual(p.subject);
  assert.deepEqual([subject.h, subject.v, subject.d], [null, null, null]);
  assert.equal(camera.adherence({ move: "track_right" }, p.subject).findings[0].code, "camera-missing");
  assert.equal(camera.actual(p.shake).shaky, true); assert.equal(camera.actual(p.right).shaky, false);
  assert.equal(camera.actual(p.cut).cuts.length >= 1, true); assert.equal(camera.actual(p.right).cuts.length, 0);
});

test("real clips: planned moves are matched, mismatches become QC findings", async () => {
  const p = await clips();
  assert.equal(camera.adherence({ move: "track_right" }, p.right).adherence >= 80, true);
  assert.equal(camera.adherence({ move: "track_left" }, p.right).findings[0].code, "camera-direction");
  assert.equal(camera.adherence({ move: "crane_up" }, p.still).findings[0].code, "camera-missing");
  assert.equal(camera.adherence({ move: "push_in" }, p.push).adherence >= 80, true);
  assert.equal(camera.adherence({ move: "static" }, p.still).adherence, 100);
  // through the clip check itself: the finding appears with its evidence, and a clip without a plan is unchanged
  const m = { measured: true, exists: true, video: true, frames: 96, duration: 4, motion: 8, tail: 8, dup: 0, frozen: 0, black: 0, path: p.right, width: W, height: H, fps: 24, audio: false };
  const bad = clipcheck.assess(m, { camera: { move: "track_left" } });
  assert.equal(bad.issues.some((x) => x.code === "camera-direction" && /confidence/.test(x.problem)), true); assert.equal(bad.cameraAdherence < 50, true);
  assert.equal(clipcheck.assess(m, {}).cameraAdherence, null);
  assert.equal(clipcheck.assess(m, { camera: { move: "track_right" } }).issues.some((x) => /camera-/.test(x.code)), false);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("camera routes: options, recommendation and the prompt come back with no AI call; a bad move is refused", async () => {
  const handler = require("../routes/camera")({ send: (res, code, body) => { res.code = code; res.body = body; }, readBody: async (req) => req.body });
  const call = async (method, p, body) => { const res = {}; const handled = await handler({ method, body }, res, { pathname: "/api/camera/" + p }); return { handled, ...res }; };
  const o = await call("GET", "options"); assert.equal(o.code, 200); assert.equal(o.body.reference.available, false); assert.ok(o.body.moves.length > 20);
  assert.equal((await call("POST", "recommend", { purpose: "discovery" })).body.camera.move, "push_in");
  const p = await call("POST", "prompt", { camera: { move: "crane_up" }, hasStartFrame: true }); assert.equal(p.code, 200); assert.match(p.body.text, /replaces any other camera/);
  assert.equal((await call("POST", "prompt", { camera: { move: "nope" } })).code, 400);
  assert.equal((await handler({ method: "GET" }, {}, { pathname: "/api/other" })), false);
});

test("camera-reference library: clips are made free, measured as the move they are named for, kept once, and served; no model is sent one yet", async () => {
  const refs = require("../lib/camera-refs").create({ dir: path.join(dir, "refs"), FFMPEG: process.env.FFMPEG_PATH || "ffmpeg" });
  assert.deepEqual(refs.list(), []);
  const r = await refs.make("track_left");
  assert.equal(r.source, "generated"); assert.match(r.content, /no people/); assert.equal(r.measured >= 70, true);
  assert.equal((await refs.make("track_left")).madeAt, r.madeAt, "made once, then reused");
  assert.equal(refs.list().length, 1); assert.equal(refs.get("../x"), null);
  const seen = camera.actual((await clipcheck.measureCached(refs.file(r.id), {})).path); assert.equal(seen.h, "left");
  await assert.rejects(refs.make("not_a_move"), /Unknown camera move/);
  const handler = require("../routes/camera")({ send: (res, c, b) => { res.code = c; res.body = b; }, readBody: async (q) => q.body, refs });
  const res = {}; await handler({ method: "GET" }, res, { pathname: "/api/camera/refs" }); assert.equal(res.body.refs.length, 1);
  const ok = camera.prompt({ move: "track_left" }, { referenceClip: true, caps: capability.describe({ id: "m/x", tags: ["video-reference"] }) });
  assert.equal(ok.fallback, true, "unverified model: fallback to words, with the reason");
});

test("QC report: the planned and measured camera and the score reach the clip row; a clip with no plan shows nothing", () => {
  const qcreport = require("../lib/qcreport");
  const p = { seconds: 4, dx: 60, dy: 0, zoom: 0, agree: 1, shake: 0, cuts: [] };
  const m = { measured: true, exists: true, video: true, frames: 96, duration: 4, motion: 8, tail: 8, dup: 0, frozen: 0, black: 0, path: p, width: 360, height: 640, fps: 24, audio: false };
  const bad = qcreport.clipRow(0, "Opening", clipcheck.assess(m, { camera: { move: "track_left" } }));
  assert.equal(bad.camera.planned, "Track left"); assert.match(bad.camera.saw, /sideways right/); assert.equal(bad.camera.score < 50, true);
  assert.equal(bad.issues.some((x) => x.code === "camera-direction"), true);
  assert.equal(qcreport.clipRow(0, "Opening", clipcheck.assess(m, {})).camera, undefined);
});

test("Intelligence: planned and measured camera are kept per shot and summed per move and model, with your rating separate", () => {
  const { createIntelligence } = require("../lib/intelligence");
  const intel = createIntelligence(fs.mkdtempSync(path.join(dir, "intel-")), { settings: () => ({ intelLearn: true }) });
  const p = { seconds: 4, dx: 60, dy: 0, zoom: 0, agree: 1, shake: 0, cuts: [] };
  const m = { measured: true, exists: true, video: true, frames: 96, duration: 4, motion: 8, tail: 8, dup: 0, frozen: 0, black: 0, path: p, width: 360, height: 640, fps: 24, audio: false };
  const make = (id, move) => {
    intel.record({ id, feature: "Story", provider: "x", model: "m/one", prompt: "a shot", camera: { mode: "locked", direction: { move } } });
    intel.finish(id, { status: "completed", cost: 0.1, quality: clipcheck.assess(m, { camera: { move } }) });
  };
  make("x_1", "track_right"); make("x_2", "track_left");
  const c = intel.insights().camera;
  assert.equal(c.shots, 2);
  const by = Object.fromEntries(c.byMove.map((r) => [r.move, r]));
  assert.equal(by.track_right.meanScore >= 80, true); assert.equal(by.track_left.wrongWay, 1); assert.equal(by.track_left.meanScore < 50, true);
  assert.equal(c.byModel[0].model, "m/one"); assert.match(c.basis, /ratings are yours/);
});
