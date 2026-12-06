// Quality Control: it measures and reports, it never makes video, and it never pays twice. Whole stitches are run with
// real ffmpeg; the network is a fake that records every call.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync, execFileSync } = require("child_process");
const { Readable } = require("stream");
const clipcheck = require("../lib/clipcheck");

const FF = "ffmpeg";
let hasFF = true; try { execFileSync(FF, ["-version"], { stdio: "ignore" }); } catch { hasFF = false; }
const skip = !hasFF && "ffmpeg not installed";
const LIFE = "life=s=360x640:r=24:mold=10:ratio=0.5:death_color=#203040:life_color=#e0e0ff";
const make = (dir, name, source, secs = 3) => {
  execFileSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", source, "-t", String(secs), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", name], { cwd: dir });
  return path.join(dir, name);
};
const temp = async (fn) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "qc-")); try { await fn(d); } finally { fs.rmSync(d, { recursive: true, force: true }); } };

test("clips: normal passes, black and frozen are reported, a broken file fails, results are kept by content", { skip }, () => temp(async (dir) => {
  const opts = { cacheDir: path.join(dir, "cache"), expect: { seconds: 3, aspect: "9:16" } };
  const good = await clipcheck.checkClip(make(dir, "good.mp4", LIFE), opts);
  assert.equal(good.status, "pass", JSON.stringify(good.issues));
  assert.equal((await clipcheck.checkClip(path.join(dir, "good.mp4"), opts)).cached, true);
  const black = await clipcheck.checkClip(make(dir, "black.mp4", "color=c=black:s=360x640:r=24"), opts);
  assert.equal(black.status, "fail"); assert.equal(black.verdict, "black");
  const frozen = await clipcheck.checkClip(make(dir, "frozen.mp4", "color=c=gray:s=360x640:r=24"), opts);
  assert.notEqual(frozen.status, "pass"); assert.equal(frozen.verdict, "frozen");
  fs.writeFileSync(path.join(dir, "bad.mp4"), "not a video");
  const bad = await clipcheck.checkClip(path.join(dir, "bad.mp4"), opts);
  assert.equal(bad.status, "fail"); assert.equal(bad.verdict, "unreadable");
  const short = await clipcheck.checkClip(path.join(dir, "good.mp4"), { ...opts, expect: { seconds: 8, aspect: "16:9", resolution: "720p", audio: true } });
  assert.deepEqual(short.issues.map((x) => x.code).sort(), ["aspect", "duration", "noaudio", "resolution"], "expectations are judged afresh on kept measurements");
}));

function studio(root, flags = {}, voice = null) {
  const calls = { net: [], spend: [] };
  const settings = require("../lib/settings")(path.join(root, "data"));
  if (Object.keys(flags).length) settings.set(flags);
  const run = (args, cwd) => new Promise((ok, no) => { let e = ""; const p = spawn(FF, ["-nostdin", "-v", "error", ...args], { cwd }); p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c ? no(new Error(e.slice(-400))) : ok())); });
  const info = (f) => new Promise((ok) => { let e = ""; const p = spawn(FF, ["-hide_banner", "-i", f]); p.stderr.on("data", (d) => (e += d)); p.on("close", () => ok(e)); });
  const records = new Map(), done = [];
  const renderSlot = require("../lib/render").createRenderer({ slots: 1, log: { log() {}, error() {} } });
  const submit = renderSlot.submit;
  renderSlot.submit = (...a) => { const p = submit(...a); done.push(p); return p; };
  const story = require("../routes/story")({
    STORE: root, DATA: path.join(root, "data"), API: "http://fake", getKey: () => "k", orHeaders: () => ({}), run, settings, renderSlot, FFMPEG: FF,
    orFetch: async (url, o) => { calls.net.push({ url, body: o && o.body }); return { ok: true, status: 200, json: async () => ({ usage: { cost: 0.005 }, choices: [{ message: { content: '{"verdict":"good","summary":"Fine.","scores":{"story":8},"issues":[]}' } }] }) }; },
    send: (res, code, obj) => Object.assign(res, { code, obj }), readBody: async (req) => req.body, serveMp4() {}, tts: voice || (async () => { throw new Error("no voices in this test"); }),
    spend: { log: (...a) => calls.spend.push(a), capBlock: async () => null },
    mediaDuration: async (f) => { const m = (await info(f)).match(/Duration: (\d+):(\d+):([\d.]+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; },
    hasAudio: async (f) => /Audio:/.test(await info(f)), glitchFilter: () => "", ensureVideo: async () => { throw new Error("nothing to download"); },
    history: { get: (id) => records.get(id) || null, put: (id, r) => records.set(id, { ...records.get(id), ...r }) },
  });
  fs.mkdirSync(path.join(root, "work", "videos"), { recursive: true });
  const stitch = async (ids, extra = {}) => {
    const res = {};
    await story.handle({ method: "POST", headers: {}, body: { ids, aspect: "9:16", prompts: ids.map((x) => "A shot of " + x), meta: ids.map((x, i) => ({ title: x, scene: i + 1 })), ...extra } }, res, new URL("http://x/api/stitch"));
    await Promise.all(done);
    const dir = path.join(root, "work", res.obj.id);
    return { st: JSON.parse(fs.readFileSync(path.join(dir, "status.json"), "utf8")), dir, record: records.get("story-" + res.obj.id) };
  };
  return { calls, stitch, videos: path.join(root, "work", "videos") };
}

test("stitch: a black and a frozen clip are stitched as they are, reported, with no paid call at all", { skip }, () => temp(async (root) => {
  const s = studio(root);
  make(s.videos, "good.mp4", LIFE); make(s.videos, "black.mp4", "color=c=black:s=360x640:r=24"); make(s.videos, "frozen.mp4", "color=c=gray:s=360x640:r=24");
  const r = await s.stitch(["good", "black", "frozen"]);
  assert.equal(r.st.status, "completed", r.st.error);
  assert.deepEqual(r.st.qc.clips.map((c) => c.status === "pass"), [true, false, false]);
  assert.equal(r.st.qc.status, "fail"); assert.equal(r.st.qc.ai.state, "off"); assert.equal(r.st.review, undefined);
  assert.equal(s.calls.net.length, 0, "nothing is called: no remake, no AI"); assert.equal(s.calls.spend.length, 0);
  assert.ok(fs.existsSync(path.join(r.dir, "final.mp4")) && fs.existsSync(path.join(r.dir, "qc.json")));
  assert.equal(r.record.qc.status, "fail", "History keeps the report");
}));

test("stitch: an unreadable clip stops the film with an explanation, and nothing is remade or dropped", { skip }, () => temp(async (root) => {
  const s = studio(root);
  make(s.videos, "good.mp4", LIFE); fs.writeFileSync(path.join(s.videos, "bad.mp4"), "not a video");
  const r = await s.stitch(["good", "bad"]);
  assert.equal(r.st.status, "failed"); assert.match(r.st.error, /scene 2 can't be read[\s\S]*Nothing was left out or remade/);
  assert.equal(r.st.qc.clips[1].status, "fail"); assert.equal(s.calls.net.length, 0);
}));

test("stitch: with both AI reviews on, one request per film; a new sound mix reuses it", { skip }, () => temp(async (root) => {
  const s = studio(root, { qcAiVisual: true, qcAiStory: true });
  make(s.videos, "a.mp4", LIFE);
  const first = await s.stitch(["a"]);
  assert.equal(first.st.qc.ai.state, "done", JSON.stringify(first.st.qc.ai)); assert.equal(s.calls.net.length, 1);
  assert.equal(first.st.qc.areas.story, "pass"); assert.ok(s.calls.net.every((c) => /chat\/completions/.test(c.url)));
  const again = await s.stitch(["a"], { sound: { music: "chill" } });
  assert.equal(again.st.qc.ai.state, "reused"); assert.equal(s.calls.net.length, 1);
}));

test("stitch: keeping each shot's own sound uses it, and the cast voice only fills in a silent clip", { skip }, () => temp(async (root) => {
  const spoken = [];
  const s = studio(root, {}, async ({ text }) => {
    spoken.push(text);
    const f = path.join(root, "v.mp3");
    spawnSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=500:d=1", f]);
    return fs.readFileSync(f);
  });
  make(s.videos, "quiet.mp4", LIFE);
  make(s.videos, "plain.mp4", LIFE.replace("#203040", "#304020"));
  const muxed = spawnSync(FF, ["-v", "error", "-y", "-i", path.join(s.videos, "plain.mp4"), "-f", "lavfi", "-i", "sine=f=300:d=8", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest", path.join(s.videos, "talks.mp4")]);
  assert.equal(muxed.status, 0, String(muxed.stderr));
  const r = await s.stitch(["talks", "quiet"], { keepSound: true, sound: { ambience: "rain" }, dialogue: { model: "m", voices: { A: "x" }, lines: [[{ who: "A", text: "Hello there." }], [{ who: "A", text: "Goodbye now." }]] } });
  assert.equal(r.st.status, "completed", r.st.error);
  assert.deepEqual(r.st.timeline.map((c) => c.source), ["model", "cast voice"]);
  assert.deepEqual(spoken, ["Goodbye now."], "no voice is bought for a shot that has its own sound");
  assert.equal(s.calls.net.length, 0, "keeping the sound costs no listening call");
  assert.ok(r.st.warnings.some((w) => /Shot 2[\s\S]*without sound[\s\S]*Remake/.test(w)), r.st.warnings.join(" | "));
  assert.ok(!fs.existsSync(path.join(r.dir, "amb-rain.m4a")), "no second ambience under kept sound");
}));

test("score: measured problems cost points by how bad and how widespread; notes and AI opinions cost nothing", () => {
  const report = require("../lib/qcreport");
  const row = (n, ...issues) => ({ n, status: "x", issues, name: "s" + n });
  const make = (clips, extra = {}) => report.build({ clips, film: [], ...extra });
  const clean = make([row(1), row(2)]);
  assert.equal(clean.score, 100); assert.equal(clean.status, "pass"); assert.equal(clean.parts.reduce((a, p) => a + p.max, 0), 100);
  const noted = make([row(1, { code: "camera-only", severity: "info", problem: "p" }), row(2)], { continuity: [{ shot: 2, code: "lighting", severity: "info", problem: "q" }] });
  assert.equal(noted.score, 100); assert.equal(noted.status, "pass"); assert.equal(noted.info.length, 2);
  const one = make([row(1, { code: "static", severity: "warning", problem: "p" }), row(2), row(3), row(4)]);
  const all = make([1, 2, 3, 4].map((n) => row(n, { code: "static", severity: "warning", problem: "p" })));
  assert.ok(one.score < 100 && all.score < one.score && one.status === "warning", `${one.score} ${all.score}`);
  const broken = make([row(1, { code: "black", severity: "fail", problem: "p" }), row(2), row(3), row(4)]);
  assert.ok(broken.score <= 59 && broken.status === "fail");
  const disliked = make([row(1), row(2)], { ai: { state: "done", scope: "story", issues: [{ scene: 1, area: "story", problem: "dull" }], scores: { story: 2 } } });
  assert.equal(disliked.score, 100, "an artistic opinion is not a technical score");
  assert.equal(report.build({ technical: false, clips: [], film: [] }).score, null);
  assert.equal(report.build({ clips: [row(1)], film: null }).score, null, "a film that was never finished has no score");
});

test("quiet shots and cuts: intended stillness is only noted, light changes are not failures", () => {
  const m = { measured: true, exists: true, video: true, frames: 72, duration: 3, motion: 1, tail: 1, dup: 0, black: 0, frozen: 0, camera: 1, subject: 1, busy: 2, stalls: [], thumbs: [] };
  assert.equal(clipcheck.assess(m).status, "warning");
  const meant = clipcheck.assess(m, { still: true });
  assert.equal(meant.status, "pass"); assert.equal(meant.verdict, "ok"); assert.equal(meant.issues[0].severity, "info");
  assert.equal(clipcheck.assess({ ...m, busy: 12 }).status, "pass", "a moving mouth or hand is not a still picture");
  const pan = clipcheck.assess({ ...m, motion: 6, tail: 6, camera: 10, subject: 1.5 });
  assert.deepEqual(pan.issues.map((x) => [x.code, x.severity]), [["camera-only", "info"]]);
  assert.equal(clipcheck.assess({ ...m, motion: 6, tail: 6, stalls: [[1, 1.5]] }).issues[0].code, "stall");
  const flat = (v) => Buffer.alloc(18 * 32 * 3, v).toString("base64");
  const cuts = clipcheck.continuity([{ id: "a", scene: 1, m: { thumbs: [flat(40), flat(40), flat(40)] } }, { id: "b", scene: 1, m: { thumbs: [flat(200), flat(200), flat(200)] } }]);
  assert.deepEqual(cuts.map((x) => [x.code, x.severity]), [["lighting", "info"]]);
});

test("motion: a pan is told apart from movement in the picture", () => {
  const picture = (shift) => { const f = Buffer.alloc(64 * 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) f[y * 64 + x] = 128 + 90 * Math.sin((x + shift) / 3) * Math.cos(y / 4); return f; };
  const pan = clipcheck.motionOf(Array.from({ length: 24 }, (_, i) => picture(i * 0.7)));
  assert.ok(pan.camera > 10 && pan.subject < pan.camera * 0.4, JSON.stringify(pan));
  const noise = clipcheck.motionOf(Array.from({ length: 24 }, (_, i) => { const f = picture(0); for (let k = 0; k < f.length; k++) f[k] = (f[k] + ((k * 31 + i * i * 97) % 67)) & 255; return f; }));
  assert.ok(noise.subject > noise.camera * 0.4, JSON.stringify(noise));
});

test("selective recheck and spend: a remade shot is the only thing measured again, and kept answers cost nothing", { skip }, () => temp(async (root) => {
  const s = studio(root, { qcAiVisual: true });
  for (const [n, c] of [["a", "#203040"], ["b", "#304020"], ["c", "#402030"], ["d", "#204040"]]) make(s.videos, n + ".mp4", LIFE.replace("#203040", c), 2);
  make(s.videos, "b2.mp4", LIFE.replace("#203040", "#505020"), 2);
  const first = await s.stitch(["a", "b", "c", "d"]);
  assert.deepEqual(first.st.qc.cost.free, { clips: 4, clipsReused: 0, cuts: 3, cutsReused: 0, film: true });
  assert.equal(first.st.qc.cost.review.requests, 1); assert.equal(first.st.qc.cost.total, 0.005, "the provider's own figure");
  assert.equal(typeof first.st.qc.score, "number");
  const remade = await s.stitch(["a", "b2", "c", "d"]);
  assert.deepEqual(remade.st.qc.cost.free, { clips: 1, clipsReused: 3, cuts: 2, cutsReused: 1, film: true }, "the new shot and the cuts on both sides of it");
  const same = await s.stitch(["a", "b2", "c", "d"], { sound: { music: "chill" } });
  assert.deepEqual([same.st.qc.cost.total, same.st.qc.cost.review.requests, same.st.qc.cost.review.reused, same.st.qc.cost.review.saved], [0, 0, 1, 0.005]);
  assert.equal(s.calls.net.length, 2, "one review for each version of the film, none for the remix; nothing else is ever asked");
}));

test("settings: old lip-sync and auto-remake settings are ignored; AI review starts off", () => temp(async (root) => {
  fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ clipRetries: 2, lipSync: true, voice: "af_bella" }));
  const settings = require("../lib/settings")(root), got = settings.get();
  assert.ok(!("clipRetries" in got) && !("lipSync" in got)); assert.equal(got.voice, "af_bella");
  assert.deepEqual([got.qcTechnical, got.qcAiVisual, got.qcAiStory, got.qcDetails], [true, false, false, true]);
  assert.equal(settings.set({ qcAiStory: true, clipRetries: 2 }).qcAiStory, true);
}));

test("no page or server code remakes a clip or buys lip-sync by itself", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  for (const f of ["server.js", "shorts.js", "routes/story.js", "public/story.html", "public/shorts.html", "public/settings.html"]) {
    assert.doesNotMatch(read(f), /sync-lipsync|lipSync|projLips|CLIP_RETRIES|clipRetries/, f);
  }
  assert.doesNotMatch(read("public/story.html"), /return run\(i\)/, "a finished clip is never sent again");
});
