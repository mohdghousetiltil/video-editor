const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync, spawn } = require("child_process");
const il = require("../lib/formats/illus");

const SCRIPT = "Imagine you wake up and nobody on Earth can sleep. Hour one is fine, even exciting, because you have all night to do what you want. By day three, your memory starts to fail, and small tasks feel huge. On day seven, your brain begins to hallucinate, and the people around you stop making sense! Then something strange happens. The world goes quiet.";

test("scenes follow the script exactly and stay in order", () => {
  const { lines, scenes } = il.scenesOf(SCRIPT);
  assert.equal(lines.length, 6);
  assert.ok(scenes.length >= lines.length);
  assert.equal(scenes.map((s) => s.text).join(" "), lines.join(" "));
  assert.deepEqual(scenes.map((s) => s.n), scenes.map((_, i) => i + 1));
  assert.ok(scenes.every((s, i) => i === 0 || s.sentence >= scenes[i - 1].sentence));
  assert.ok(scenes.every((s) => s.text.split(" ").length >= 3));
});

test("a long script is spread wider instead of passing the scene limit; an endless one gets no plan", () => {
  const long = Array.from({ length: 60 }, (_, i) => `Something number ${i} happens to you in the middle of the night.`).join(" ");
  const { scenes } = il.scenesOf(long);
  assert.ok(scenes.length > 0 && scenes.length <= il.MAX_SCENES);
  const endless = Array.from({ length: 900 }, (_, i) => `Something number ${i} happens to you in the middle of the night.`).join(" ");
  assert.equal(il.scenesOf(endless).scenes.length, 0);
});

test("cleanPlan reuses a picture for 'same', fills gaps and never returns another shape", () => {
  const { scenes } = il.scenesOf(SCRIPT);
  const raw = { title: "What if nobody slept", bible: { character: "a tall stickman in a red scarf", world: "white room" }, scenes: [
    { prompt: "stickman yawns", shot: "close", move: "in" }, { same: true, move: "in" }, { prompt: "a clock at 3 am", move: "bogus" }, "junk", null ] };
  const p = il.cleanPlan(raw, { title: "t", style: "nope", scenes });
  assert.equal(p.style, "stick");
  assert.equal(p.scenes.length, scenes.length);
  assert.equal(p.scenes[0].image, 0);
  assert.equal(p.scenes[1].same, true);
  assert.equal(p.scenes[1].image, 0);
  assert.equal(p.scenes[1].prompt, null);
  assert.ok(p.scenes.every((s) => il.MOVES.includes(s.move) && il.STYLES.stick && ["wide", "medium", "close"].includes(s.shot)));
  assert.ok(p.scenes.slice(1).every((s, i) => s.move !== p.scenes[i].move || s.move === "still"), "two cuts in a row never use the same move");
  assert.ok(p.scenes.every((s) => s.same || s.prompt), "every new picture has a prompt");
  assert.equal(p.images, new Set(p.scenes.map((s) => s.image)).size);
  assert.throws(() => il.cleanPlan(null, { title: "", style: "stick", scenes: [] }).scenes[0].x);
});

test("a plan that needs too many pictures is refused, not silently cut", () => {
  const scenes = Array.from({ length: il.MAX_IMAGES + 5 }, (_, i) => ({ n: i + 1, sentence: i, text: "some words go here" }));
  assert.throws(() => il.cleanPlan({ scenes: scenes.map(() => ({ prompt: "x" })) }, { title: "t", style: "stick", scenes }), /pictures/);
});

test("picture prompts carry the style, the hero and a ban on text", () => {
  const { scenes } = il.scenesOf(SCRIPT);
  const p = il.cleanPlan({ bible: { character: "a tall stickman in a red scarf", world: "white room" }, scenes: [{ prompt: "stickman yawns" }] }, { title: "t", style: "comic", scenes });
  const t = il.imagePrompt(p, p.scenes[0]);
  assert.match(t, /Comic/);
  assert.match(t, /red scarf/);
  assert.match(t, /stickman yawns/);
  assert.match(t, /Empty of any text/);
  assert.match(il.sheetPrompt(p), /Character sheet/);
});

test("timeline covers the whole voice with no gaps and flags long holds", () => {
  const { scenes } = il.scenesOf(SCRIPT);
  const p = il.cleanPlan({ scenes: scenes.map((s, i) => ({ prompt: "p" + i })) }, { title: "t", style: "stick", scenes });
  const lengths = [4, 5, 4, 6, 3, 12];
  const rows = il.timeline(p, lengths);
  assert.equal(rows.length, scenes.length);
  assert.equal(rows[0].start, 0);
  rows.slice(1).forEach((r, i) => assert.ok(Math.abs(r.start - rows[i].end) < 0.002));
  const total = lengths.reduce((a, b) => a + b, 0) + lengths.length * il.PAUSE;
  assert.ok(Math.abs(rows[rows.length - 1].end - total) < 0.01);
  assert.ok(rows.every((r) => r.duration > 0));
});

test("estimate adds the character sheet and uses the narration length", () => {
  const { scenes } = il.scenesOf(SCRIPT);
  const p = il.cleanPlan({ bible: { character: "x" }, scenes: scenes.map(() => ({ prompt: "p" })) }, { title: "t", style: "stick", scenes });
  const e = il.estimate(p, 0.0005);
  assert.equal(e.sheet, 1);
  assert.equal(e.pictures, p.images);
  assert.ok(e.total > e.imageCost && e.seconds > 20);
});

test("camera moves are valid zoompan filters with no commas", () => {
  for (const m of il.MOVES) {
    const f = il.moveFilter(m, 90, 1920, 1080, 30);
    assert.match(f, /^zoompan=z='[^,']+':x='[^,']+':y='[^,']+':d=90:s=1920x1080:fps=30$/);
  }
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
test("assemble builds a film of the voice's length from local pictures (free, no provider)", { skip: !hasFfmpeg }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "illus-"));
  const ff = (args) => new Promise((resolve, reject) => { const p = spawn("ffmpeg", ["-hide_banner", "-nostats", "-y", ...args], { cwd: dir }); let e = ""; p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(e.slice(-400))))); });
  try {
    for (let i = 0; i < 2; i++) await ff(["-f", "lavfi", "-i", `color=c=${i ? "0x336699" : "0xcc6633"}:s=640x360:d=1`, "-frames:v", "1", `p${i}.png`]);
    for (let i = 0; i < 2; i++) await ff(["-f", "lavfi", "-i", `sine=frequency=${300 + i * 100}:duration=${2 + i}`, `s${i}.mp3`]);
    const plan = { scenes: [{ n: 1, sentence: 0, text: "a b c d", image: 0, move: "in", shot: "wide", same: false }, { n: 2, sentence: 0, text: "e f g h", image: 0, move: "left", shot: "wide", same: true }, { n: 3, sentence: 1, text: "i j k l", image: 1, move: "out", shot: "wide", same: false }] };
    const rows = il.timeline(plan, [2, 3]);
    const run = (args, cwd) => new Promise((resolve, reject) => { const p = spawn("ffmpeg", ["-hide_banner", "-nostats", ...args], { cwd }); let e = ""; p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(e.slice(-600))))); });
    await il.assemble({ dir, rows, files: [path.join(dir, "p0.png"), path.join(dir, "p1.png")], sentenceFiles: [path.join(dir, "s0.mp3"), path.join(dir, "s1.mp3")], W: 320, H: 180, fps: 30, run });
    assert.ok(fs.statSync(path.join(dir, "final.mp4")).size > 1000);
    const info = spawnSync("ffmpeg", ["-hide_banner", "-i", path.join(dir, "final.mp4")], { encoding: "utf8" }).stderr;
    const m = info.match(/Duration: (\d+):(\d+):(\d+\.?\d*)/), secs = +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]);
    assert.ok(Math.abs(secs - (2 + 3 + 2 * il.PAUSE)) < 0.4, `duration ${secs}`);
    assert.match(info, /Video: h264/);
    assert.match(info, /Audio: aac/);
    assert.ok(!fs.readdirSync(dir).some((f) => /^clip\d+\.mp4$/.test(f)), "scratch clips are removed");
  } finally { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {} }
});

test("the route plans, buys each picture once, and resumes without buying twice (fake providers)", { skip: !hasFfmpeg }, async () => {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "illus-route-"));
  const png = (() => { const f = path.join(store, "seed.png"); spawnSync("ffmpeg", ["-hide_banner", "-y", "-f", "lavfi", "-i", "color=c=0x225588:s=320x180:d=1", "-frames:v", "1", f]); return fs.readFileSync(f).toString("base64"); })();
  const mp3 = (() => { const f = path.join(store, "seed.mp3"); spawnSync("ffmpeg", ["-hide_banner", "-y", "-f", "lavfi", "-i", "sine=frequency=300:duration=2", f]); return fs.readFileSync(f); })();
  const calls = { images: 0, text: 0, tts: 0, fail: 0 };
  const orFetch = async (u, o) => {
    const body = JSON.parse(o.body);
    if (u.endsWith("/chat/completions")) {
      calls.text++;
      const n = body.messages[1].content.split("\n").length - 1;
      const scenes = Array.from({ length: n }, (_, i) => (i % 2 ? { same: true, move: "in" } : { prompt: "drawing " + i, move: "left", shot: "wide" }));
      return { ok: true, json: async () => ({ usage: { cost: 0.01 }, choices: [{ message: { content: JSON.stringify({ bible: { character: "a stickman", world: "white" }, scenes }) } }] }) };
    }
    if (calls.fail > 0 && body.prompt.includes("drawing 2")) { calls.fail--; return { ok: false, status: 500, json: async () => ({ error: { message: "boom" } }) }; }
    calls.images++;
    return { ok: true, json: async () => ({ usage: { cost: 0.02 }, data: [{ b64_json: png, media_type: "image/png" }] }) };
  };
  const logged = [];
  const ctx = { STORE: store, API: "x", getKey: () => "k", orFetch, orHeaders: () => ({}), readBody: async (req) => req.body, send: (res, code, body) => { res.code = code; res.body = body; },
    spend: { capBlock: async () => null, log: (...a) => logged.push(a) }, settings: { get: () => ({ imageModel: "m", textModel: "t" }) }, tts: async () => { calls.tts++; return mp3; },
    history: null, serveMp4: () => {}, serveThumb: async () => {}, renderSlot: (fn) => fn(), mediaDuration: async () => 2,
    run: (args, cwd) => new Promise((resolve, reject) => { const p = spawn("ffmpeg", ["-hide_banner", "-nostats", ...args], { cwd }); let e = ""; p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(e.slice(-400))))); }) };
  const handle = require("../routes/illus")(ctx);
  const call = async (method, p, body) => { const res = {}; await handle({ method, body }, res, new URL("http://x/api/illus" + p)); return res; };
  const wait = async (id) => { for (let i = 0; i < 1500; i++) { const r = await call("GET", "/" + id); if (r.body.status !== "running") return r.body; await new Promise((r2) => setTimeout(r2, 100)); } throw new Error("timeout"); };
  try {
    const planned = await call("POST", "/plan", { title: "Sleep", script: SCRIPT, style: "comic", aspect: "16:9" });
    assert.equal(planned.code, 200, JSON.stringify(planned.body));
    assert.equal(calls.images, 0, "planning buys no pictures");
    assert.ok(planned.body.estimate.total > 0);
    calls.fail = 1; // one picture fails the first time
    const first = await call("POST", "/render", { plan: planned.body.plan, voice: "george" });
    const out1 = await wait(first.body.id);
    assert.equal(out1.status, "failed");
    assert.equal(out1.kept, true);
    assert.match(out1.error, /Finish|again/);
    const bought = calls.images, spoken = calls.tts;
    const again = await call("POST", "/render", { id: first.body.id, voice: "george" });
    assert.equal(again.body.id, first.body.id);
    const out2 = await wait(first.body.id);
    assert.equal(out2.status, "done", JSON.stringify(out2));
    assert.equal(calls.images - bought, 1, "only the missing picture is bought on the second go");
    assert.equal(calls.tts, spoken, "narration already made is not bought again");
    assert.ok(fs.existsSync(path.join(store, "work", "illus-films", first.body.id, "final.mp4")));
    const tl = JSON.parse(fs.readFileSync(path.join(store, "work", "illus-films", first.body.id, "timeline.json"), "utf8"));
    assert.equal(tl.scenes.length, planned.body.plan.scenes.length);
    assert.ok(logged.every((l) => l[0] === "Illustrated story"));
    const bad = await call("POST", "/render", { id: "../../etc/passwd" });
    assert.equal(bad.code, 404);
    assert.equal((await call("POST", "/render", { plan: { scenes: [] } })).code, 400);
  } finally { try { fs.rmSync(store, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {} }
});

test("pictures first, then the chosen scene becomes a video clip in the final film (fake providers)", { skip: !hasFfmpeg }, async () => {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "illus-anim-"));
  const mk = (name, args) => { const f = path.join(store, name); spawnSync("ffmpeg", ["-hide_banner", "-y", ...args, f]); return f; };
  const png = fs.readFileSync(mk("seed.png", ["-f", "lavfi", "-i", "color=c=0x225588:s=320x180:d=1", "-frames:v", "1"])).toString("base64");
  const mp3 = fs.readFileSync(mk("seed.mp3", ["-f", "lavfi", "-i", "sine=frequency=300:duration=2"]));
  const clip = mk("clip.mp4", ["-f", "lavfi", "-i", "testsrc=s=320x180:d=1:r=24", "-pix_fmt", "yuv420p"]);
  const orFetch = async (u, o) => {
    const body = JSON.parse(o.body);
    if (u.endsWith("/chat/completions")) {
      const n = body.messages[1].content.split("\n").length - 1;
      return { ok: true, json: async () => ({ usage: {}, choices: [{ message: { content: JSON.stringify({ bible: { character: "", world: "white" }, scenes: Array.from({ length: n }, (_, i) => ({ prompt: "p" + i, action: i === 0, motion: i === 0 ? "the person waves slowly" : "" })) }) } }] }) };
    }
    return { ok: true, json: async () => ({ usage: {}, data: [{ b64_json: png, media_type: "image/png" }] }) };
  };
  const asked = [];
  const ctx = { STORE: store, API: "x", getKey: () => "k", orFetch, orHeaders: () => ({}), readBody: async (req) => req.body, send: (res, code, body) => { res.code = code; res.body = body; },
    spend: { capBlock: async () => null, log() {} }, settings: { get: () => ({ imageModel: "m", textModel: "t" }) }, tts: async () => mp3, history: null, serveMp4() {}, serveThumb: async () => {}, renderSlot: (fn) => fn(), mediaDuration: async () => 2,
    ensureVideo: async (id) => { asked.push(id); if (id === "missing-job") throw new Error("not found"); return clip; },
    run: (args, cwd) => new Promise((resolve, reject) => { const p = spawn("ffmpeg", ["-hide_banner", "-nostats", ...args], { cwd }); let e = ""; p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(e.slice(-400))))); }) };
  const handle = require("../routes/illus")(ctx);
  const call = async (method, p, body) => { const res = {}; await handle({ method, body }, res, new URL("http://x/api/illus" + p)); return res; };
  const wait = async (id) => { for (let i = 0; i < 1500; i++) { const r = await call("GET", "/" + id); if (r.body.status !== "running") return r.body; await new Promise((r2) => setTimeout(r2, 100)); } throw new Error("timeout"); };
  try {
    const planned = await call("POST", "/plan", { title: "Wave", script: SCRIPT, style: "stick", aspect: "16:9" });
    assert.equal(planned.code, 200, JSON.stringify(planned.body));
    assert.equal(planned.body.plan.scenes[0].action, true);
    assert.match(planned.body.plan.scenes[0].motion, /waves/);
    assert.equal(planned.body.plan.scenes[1].action, undefined);
    const first = await call("POST", "/pictures", { plan: planned.body.plan, voice: "george" });
    const id = first.body.id;
    assert.equal((await wait(id)).status, "pictures");
    assert.ok(!fs.existsSync(path.join(store, "work", "illus-films", id, "final.mp4")), "no film yet");
    const scenes = await call("GET", `/${id}/scenes`);
    assert.equal(scenes.code, 200);
    assert.ok(scenes.body.scenes.every((r) => r.duration > 0 && Number.isInteger(r.image)));
    assert.ok(fs.readdirSync(path.join(store, "work", "illus-films", id)).some((f) => /^p0./.test(f)), "the picture is kept on disk for the chooser");
    assert.equal((await call("GET", `/${id}/pic/99`)).code, 404);
    await call("POST", "/render", { id, voice: "george", clips: { 1: "good-job", 2: "missing-job", 3: "../../x", 99: "good-job" } });
    const out = await wait(id);
    assert.equal(out.status, "done", JSON.stringify(out));
    assert.deepEqual(asked.sort(), ["good-job", "missing-job"], "only valid scenes and ids are looked up");
    const tl = JSON.parse(fs.readFileSync(path.join(store, "work", "illus-films", id, "timeline.json"), "utf8"));
    assert.equal(tl.scenes[0].animated, true);
    assert.ok(!tl.scenes[1].animated);
    assert.ok(tl.review.some((r) => /Scene 2/.test(r.note || "")), "a clip that could not be used is reported and the scene stays a still");
  } finally { try { fs.rmSync(store, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {} }
});

test("cards: only known shapes, and only figures the narration says", () => {
  const c = il.cards;
  const said = "By day 7 about 40% of people lose focus, and 3 things happen.";
  assert.deepEqual(c.cleanCard({ type: "stat", head: "lose focus", value: "40%" }, said), { type: "stat", head: "lose focus", lines: [], value: "40%" });
  assert.equal(c.cleanCard({ type: "stat", head: "lose focus", value: "90%" }, said), null, "90 was never said");
  assert.equal(c.cleanCard({ type: "points", head: "Day 8", lines: ["a", "b"] }, said), null, "a day the narrator never named");
  assert.equal(c.cleanCard({ type: "points", head: "Effects", lines: ["one"] }, said), null, "a list needs two items");
  assert.equal(c.cleanCard({ type: "bogus", head: "x" }, said), null);
  assert.equal(c.cleanCard({ type: "compare", lines: ["Sleep", "No sleep"] }, said).lines.length, 2);
  assert.equal(c.cleanCard({ type: "definition", head: "REM", lines: ["The dreaming stage of sleep", "extra"] }, said).lines.length, 1);
  assert.equal(c.cleanCard({ type: "title", head: "<b>Day {7}</b>" }, said).head, "b Day 7 /b", "markup and braces are stripped");
  assert.ok(c.cleanCard({ type: "points", head: "x", lines: ["1,000 people", "b"] }, "1000 people"), "a grouped number matches");
});

test("cleanPlan keeps cards apart, off the first line and checks them against the line", () => {
  const { scenes } = il.scenesOf("Imagine 40% of people stop sleeping. They get weaker each day. After 7 days it is serious. Then the world goes quiet and strange.");
  const card = (t) => ({ type: "stat", head: "of people", value: t });
  const raw = { scenes: scenes.map((s, i) => ({ prompt: "p" + i, card: card(s.text.includes("40%") ? "40%" : s.text.includes("7") ? "7 days" : "99") })) };
  const p = il.cleanPlan(raw, { title: "t", style: "stick", scenes });
  assert.ok(!p.scenes[0].card, "never the first line");
  assert.ok(p.scenes.filter((s) => s.card).every((s, i, a) => i === 0 || s.n - a[i - 1].n >= 2));
  assert.ok(p.scenes.every((s) => !s.card || /\d/.test(s.text)));
});

test("card script: timed inside the scene, a panel and text per line; too-short scenes get none", () => {
  const s = il.cards.script({ type: "points", head: "What happens", lines: ["Memory fades", "Focus drops", "Mood swings"], value: "" }, 4, 1920, 1080);
  assert.match(s, /PlayResX: 1920/);
  assert.match(s, /Dialogue: 0,0:00:00.35,0:00:03.85,Card/);
  assert.equal((s.match(/Dialogue: 2,/g) || []).length, 4);
  assert.equal(il.cards.script({ type: "points", head: "x", lines: ["a", "b"] }, 1.5, 1920, 1080), null);
  assert.ok(il.cards.script({ type: "stat", head: "of people", value: "40%" }, 3, 1080, 1920).includes("40%"));
});

test("story mode: shorter scenes, hook and picture rules, a plan that always has a second picture", () => {
  const script = Array.from({ length: 14 }, (_, i) => `A man named Joe sold ${i + 2} jars of rain water to a city that was dry.`).join(" ");
  const a = il.scenesOf(script).scenes.length, b = il.scenesOf(script, 3, true).scenes.length;
  assert.ok(b > a, "story mode cuts more scenes");
  const p = il.planPrompt({ title: "T", style: "stick", scenes: il.scenesOf(script, 3, true).scenes, story: true });
  assert.match(p.system, /STORY MODE/);
  assert.doesNotMatch(il.planPrompt({ title: "T", style: "stick", scenes: il.scenesOf(script).scenes }).system, /STORY MODE/);
  const sc = il.scenesOf(script, 3, true).scenes;
  const raw = { scenes: sc.map((s, i) => ({ prompt: "p" + i, same: i > 0, shot: "wide", move: "in" })) };
  assert.equal(il.cleanPlan(raw, { title: "T", style: "stick", scenes: sc, story: true }).scenes[1].same, false);
  assert.equal(il.cleanPlan(raw, { title: "T", style: "stick", scenes: sc }).scenes[1].same, true);
  assert.match(il.scriptPrompt({ system: "x" }, { seconds: 60, story: true }).system, /NOT A LESSON/);
});

test("story check: passes a tight film and flags a slow, call-to-action one", () => {
  const mk = (n, dur, newPic = true) => Array.from({ length: n }, (_, i) => ({ scene: i + 1, duration: dur, start: i * dur, end: (i + 1) * dur, newPicture: newPic || i === 0 }));
  const lines = ["A city paid a man 40 dollars to make rain and then refused to pay him.", "He built a tower of 12 tanks.", "It rained for 5 days.", "The city never paid the man for the rain."];
  const good = il.story.check(mk(8, 2.2), lines);
  assert.ok(good.pass, JSON.stringify(good.items.filter((x) => !x.ok)));
  const bad = il.story.check(mk(8, 5, false), ["Hi.", "Rain is wet.", "Please subscribe and follow me."]);
  assert.equal(bad.pass, false);
  for (const name of ["Scene length", "Longest time on one picture", "Hook length", "No call to action"]) assert.equal(bad.items.find((x) => x.name === name).ok, false, name);
  assert.ok(il.story.LOUDNORM.includes("-14"));
});
