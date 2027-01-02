// UGC Studio. Providers, the writer and voices are fakes that record every call; assembly and checks use real ffmpeg.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const creator = require("../lib/ugc/creator");
const product = require("../lib/ugc/product");
const director = require("../lib/ugc/director");
const post = require("../lib/ugc/post");
const { createStudio, readImage } = require("../lib/ugc/service");

let hasFF = true; try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { hasFF = false; }
const skip = !hasFF && "ffmpeg not installed";
const run = (args, cwd) => new Promise((ok, no) => {
  let e = ""; const p = spawn("ffmpeg", ["-hide_banner", "-nostats", ...args], { cwd });
  p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c === 0 ? ok(e) : no(new Error(e.slice(-600)))));
});
const info = (f) => new Promise((ok) => { let e = ""; const p = spawn("ffmpeg", ["-hide_banner", "-i", f]); p.stderr.on("data", (d) => (e += d)); p.on("close", () => ok(e)); });
const duration = async (f) => { const m = (await info(f)).match(/Duration: (\d+):(\d+):([\d.]+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; };
const hasAudio = async (f) => /Audio:/.test(await info(f));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ugc-"));

const MODEL = { id: "test/video", name: "Test Video", audio: true, durs: [4, 6, 8], res: ["720p"], asp: ["9:16"], frames: ["first_frame", "last_frame"], price: { "720p": [0.1, 0.05] }, route: "openrouter" };
const SILENT = { ...MODEL, id: "test/silent", name: "Silent", audio: false, frames: ["first_frame"] };
const PRODUCT = { name: "Glow Bottle", features: ["Holds 750 ml of water", "Stainless steel body"], approvedClaims: ["Keeps drinks cold on long days"], prohibitedClaims: ["cures dehydration"], unverified: ["dishwasher friendly"], cta: "Link below", place: "one_hand" };

test("product facts: verified, claims, unverified, opinion, prohibited and invented ones are told apart", () => {
  const p = product.cleanProduct(PRODUCT);
  const kinds = (t, o) => product.checkClaims(t, p, o).map((c) => [c.kind, c.severity]);
  assert.deepEqual(kinds("It holds 750 ml of water."), [["verified", "info"]]);
  assert.deepEqual(kinds("It keeps drinks cold on long days."), [["marketing", "info"]]);
  assert.deepEqual(kinds("Honestly I love the shape."), [["opinion", "info"]]);
  assert.deepEqual(kinds("It's dishwasher friendly."), [["unverified", "warning"]]);
  assert.deepEqual(kinds("It cures dehydration!"), [["prohibited", "fail"]]);
  for (const bad of ["It keeps ice for 48 hours.", "Dermatologist approved and certified.", "Money back guarantee.", "I've been using it for two weeks.", "Thousands of five star reviews."])
    assert.deepEqual(kinds(bad)[0], ["unsupported", "fail"], bad);
  assert.deepEqual(kinds("I've been using it for two weeks.", { experience: "I have been using it for two weeks on my commute" }), [["experience", "info"]]);
  assert.match(director.formatBlock("testimonial", {}), /real experience/);
  assert.match(director.formatBlock("testimonial", { experience: "x", speaker: "fictional" }), /fictional/);
});

test("creator: reference selection by framing, lock levels only change pictures and words, approval follows the picture", () => {
  const set = creator.referenceSet({ refs: [{ id: "aa", role: "face_profile" }], approval: { full: "rejected" } }, { views: ["half", "full"], own: [{ id: "h1", slot: "holding_product" }] });
  assert.equal(creator.pickReference(set, "side").id, "ref:aa");
  assert.equal(creator.pickReference(set, "medium").id, "view:half");
  assert.equal(creator.pickReference(set, "holding").id, "studio:h1");
  assert.equal(creator.pickReference(set, "closeup").id, "anchor");
  assert.ok(!set.some((r) => r.id === "view:full"), "a rejected view is never used");
  assert.equal(creator.pickReference(set, "environment"), null);
  const lock = (l) => creator.lockPlan(creator.cleanProfile({ lock: l, face: "round" }), MODEL, "medium");
  assert.equal(lock("standard").endOnStart, false); assert.ok(!lock("standard").text.includes("round"));
  assert.ok(lock("strong").text.includes("round"));
  assert.equal(lock("max").endOnStart, true);
  assert.equal(creator.lockPlan(creator.cleanProfile({ lock: "max" }), SILENT, "medium").endOnStart, false);
  assert.equal(creator.approvalState({ approved: { anchor: "a" } }, "b"), "changed");
});

test("writer reply, shot plan structure, speaking rate and capability checks", () => {
  const line = (role, text) => ({ role, text });
  const written = director.parseWriting("```json " + JSON.stringify({ hooks: ["a", "a", "b"], scripts: [1, 2, 3, 4].map((n) => ({ title: "t" + n, lines: [line("opening", "Okay so look at this."), line("explaining", "It holds 750 ml of water."), line("demo", "The body is stainless steel."), line("closing", "Link below.")] })) }) + " ```");
  assert.equal(written.scripts.length, 3); assert.deepEqual(written.hooks, ["a", "b"]);
  assert.equal(director.parseWriting("nonsense"), null);
  assert.ok(director.speakingSeconds("one two three four five", 2.5) === 2 && director.speakingSeconds("one two [pause 1s] three", 3) === 2);
  const plan = director.buildPlan({ script: written.scripts[0], brief: { format: "demo", duration: "10-15" }, product: product.cleanProduct(PRODUCT), hasPhoto: true, model: MODEL.id });
  for (const s of plan.shots) for (const k of ["id", "duration", "dialogue", "narration", "creatorRef", "productRef", "framing", "movement", "expression", "body", "gestures", "productInteraction", "environment", "lighting", "startPose", "endPose", "continuity", "model"]) assert.ok(k in s, k);
  assert.equal(plan.shots[0].role, "opening"); assert.equal(plan.shots.filter((s) => s.source === "video").at(-1).type, "cta");
  // the product named on screen after the hook, and an end card with its name and where to get it
  assert.equal(plan.shots[1].source, "photo"); assert.equal(plan.shots[1].title, plan.shots.at(-1).title);
  assert.equal(plan.shots.at(-1).type, "endcard"); assert.ok(plan.shots.at(-1).sub);
  assert.ok(plan.shots.some((s) => s.source === "photo"));
  assert.notEqual(plan.shots[0].expression, plan.shots.filter((s) => s.source === "video").at(-1).expression);
  const talk = plan.shots[0];
  assert.deepEqual(director.validateShot(talk, { [MODEL.id]: MODEL }), []);
  assert.match(director.validateShot({ ...talk, model: SILENT.id }, { [SILENT.id]: SILENT }).join(), /silent/);
  assert.match(director.validateShot({ ...talk, duration: 20 }, { [MODEL.id]: MODEL }).join(), /20 s/);
  assert.match(director.validateShot(talk, {}).join(), /not available/);
  assert.equal(director.capabilities(MODEL).audioDrivenLipSync, false);
  assert.equal(director.shotPrice(MODEL, { ...talk, duration: 5 }), 0.6);
});

test("captions are word level only with real word times; pronunciation and pauses; export presets", () => {
  const words = post.captionsFor({ text: "hi there", at: 1, words: [{ text: "hi", from: 0, to: 0.3 }] });
  assert.equal(words.level, "word");
  const est = post.captionsFor({ text: "one two three four five six", at: 2, span: { from: 0, to: 3 } });
  assert.equal(est.level, "phrase, estimated timing"); assert.equal(est.events[0].from, 2); assert.ok(est.events.length === 2);
  assert.equal(post.applyPronunciation("Vero is Vero-like and veronica", [{ word: "Vero", say: "Veh-ro" }]), "Veh-ro is Veh-ro-like and veronica");
  assert.deepEqual(post.voiceParts("Hi. Bye. [pause 0.6s] Ok"), [{ say: "Hi." }, { say: "Bye." }, { pause: 0.6 }, { say: "Ok" }]);
  const s = post.settings({});
  assert.deepEqual([s.width, s.height, s.preset], [1080, 1920, "vertical"]);
  assert.throws(() => readImage("data:image/png;base64," + Buffer.from("not a picture at all").toString("base64")), /not a readable/);
  assert.throws(() => readImage("data:text/html;base64,AAAA"), /JPG/);
});

// ---------- a whole production with fake providers ----------
function studioIn(root) {
  const calls = { ask: 0, generate: [], tts: 0, frame: 0 };
  const jpg = path.join(root, "person.jpg"), clip = path.join(root, "clip.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=720x1280", "-frames:v", "1", jpg]);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "life=s=360x640:r=24:mold=10:ratio=0.5:death_color=#203040:life_color=#e0e0ff", "-f", "lavfi", "-i", "sine=f=300:r=48000", "-t", "4", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", clip]);
  const picture = "data:image/jpeg;base64," + fs.readFileSync(jpg).toString("base64");
  const state = { status: "completed", fail: false };
  const history = new Map();
  const deps = {
    dir: () => path.join(root, "ugc"), spaceName: () => "owner", inSpace: (_, fn) => fn(),
    influencers: () => [{ id: "inf1", name: "Mia" }], imgFile: () => jpg, viewFile: () => undefined, refFile: () => undefined,
    models: async () => ({ [MODEL.id]: MODEL }), cachedModels: () => ({ [MODEL.id]: MODEL }), defaultModel: MODEL.id,
    ask: async () => { calls.ask++; return { text: JSON.stringify({ concept: "c", hooks: ["h1", "h2"], scripts: [{ title: "One", lines: [{ role: "opening", text: "Okay so look at this." }, { role: "demo", text: "It holds 750 ml of water." }, { role: "closing", text: "Link below." }] }] }), cost: 0, provider: "Google Gemini", model: "g" }; },
    startFrame: async () => { calls.frame++; return { image: picture, cost: 0.05 }; },
    generate: async (body) => { calls.generate.push(body); if (state.fail) throw Object.assign(new Error("provider said no"), { status: 502 }); return { id: "job" + calls.generate.length, provider: "openrouter" }; },
    jobStatus: async () => ({ status: state.status, cost: 0.4 }), fetchVideo: async () => clip,
    tts: async ({ text }) => { calls.tts++; const f = path.join(root, `v${calls.tts}.mp3`); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=220", "-t", String(Math.max(0.6, text.length / 20)), f]); return fs.readFileSync(f); },
    voiceModel: () => "v/model", voicePrice: () => 0.001, defaultVoice: () => "am_michael", capBlock: async () => null,
    run, duration, hasAudio, FFMPEG: "ffmpeg", queue: (fn) => fn(), history: () => ({ put: (id, r) => history.set(id, r) }),
  };
  return { studio: createStudio(deps), deps, calls, state, history, picture, clip };
}

test("a shot still marked Generating is released when you replace it with your own clip", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const { studio, picture } = studioIn(root);
    let p = await studio.create({ name: "Bottle ad" });
    const bottle = studio.saveProduct(PRODUCT);
    studio.addProductImage(bottle.id, picture, "front");
    studio.saveCreator("inf1", { lock: "strong", voice: { voice: "am_michael" } });
    p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "demo", duration: "10-15", model: MODEL.id } });
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);
    p = await studio.makePlan(p.id, { script: 0 });
    p = await studio.approve(p.id);
    const talk = p.shots[0];
    p = await studio.holdingPicture(p.id, { cost: 0.07 });
    await studio.generate(p.id, talk.id, { cost: 99 }); // sent, never refreshed: still Generating
    p = await studio.view(p.id);
    assert.equal(p.shots[0].job.status, "Generating");
    p = await studio.uploadClip(p.id, talk.id, fs.readFileSync(path.join(root, "clip.mp4")));
    assert.notEqual(p.shots[0].job.status, "Generating", "the replaced request no longer holds the shot as busy");
    assert.notEqual(p.stages.production, "Generating");
    assert.match(p.shots[0].job.error, /Replaced by your own clip/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("production, costs, assembly, QC, export, variation and recovery", { skip, timeout: 240000 }, async () => {
  const root = tmp();
  try {
    const { studio, deps, calls, state, history, picture } = studioIn(root);
    let p = await studio.create({ name: "Bottle ad" });
    const bottle = studio.saveProduct(PRODUCT);
    studio.addProductImage(bottle.id, picture, "front");
    studio.saveCreator("inf1", { lock: "strong", voice: { voice: "am_michael" } });
    p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "demo", duration: "10-15", model: MODEL.id } });
    assert.equal(p.stages.creator, "Waiting for approval");
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);
    await studio.writeScripts(p.id);
    assert.equal(calls.ask, 1, "an unchanged brief is not written twice");
    p = await studio.makePlan(p.id, { script: 0 });
    assert.equal(p.stages.director, "Waiting for approval");
    const [talk, demo] = p.shots.filter((s) => s.source === "video");
    await assert.rejects(studio.generate(p.id, talk.id, { cost: 99 }), /Approve the plan/);
    assert.equal(calls.generate.length, 0);
    p = await studio.approve(p.id);
    await assert.rejects(studio.generate(p.id, demo.id, { cost: 99 }), /picture of the creator with your product/);
    await assert.rejects(studio.generate(p.id, talk.id, { cost: 0 }), (e) => e.needsConfirm && e.price > 0);
    assert.equal(calls.generate.length, 0, "nothing is sent without the accepted price");
    p = await studio.holdingPicture(p.id, { cost: 0.07 });

    // a refusal is recorded and never retried by itself
    state.fail = true;
    await assert.rejects(studio.generate(p.id, talk.id, { cost: 99 }), /provider said no/);
    assert.equal(calls.generate.length, 1);
    assert.equal((await studio.view(p.id)).stages.production, "Failed");
    state.fail = false;
    for (const s of p.shots.filter((x) => x.source === "video")) {
      await studio.generate(p.id, s.id, { cost: 99 });
      p = await studio.refresh(p.id);
    }
    const sent = calls.generate.at(-1);
    assert.equal(sent.strict, true); assert.equal(sent.model, MODEL.id); assert.ok(sent.frame_image.startsWith("data:image/"));
    const job = p.jobs.find((j) => j.type === "video" && j.status === "Completed");
    for (const k of ["provider", "model", "references", "prompt", "settings", "estimate", "actual", "created", "finished"]) assert.ok(job[k] != null, k);
    const made = calls.generate.length;
    await studio.generate(p.id, talk.id, { cost: 99 }); // same request: reused, not bought
    assert.equal(calls.generate.length, made);
    p = await studio.view(p.id);
    const videos = p.shots.filter((x) => x.source === "video").length;
    assert.equal(p.costs.total, +(0.05 + 0.4 * videos).toFixed(4));

    // voiceover for a shot that has one
    p = await studio.editShot(p.id, demo.id, { speech: "voiceover", narration: "It holds 750 ml of water. [pause 0.4s] Link below.", dialogue: "" });
    assert.equal(p.approvedNow, false, "an edit asks for approval again");
    p = await studio.approve(p.id);
    await assert.rejects(studio.assemble(p.id, { wait: true }), /make the voiceover/);
    await assert.rejects(studio.makeVoice(p.id, demo.id, {}), (e) => e.needsConfirm);
    p = await studio.makeVoice(p.id, demo.id, { confirm: true });
    const track = p.shots.find((s) => s.id === demo.id).voiceTrack;
    assert.equal(track.timing.length, 2); assert.ok(track.timing[1].from >= track.timing[0].to + 0.35, "the pause is real");

    p = await studio.uploadClip(p.id, talk.id, fs.readFileSync(path.join(root, "clip.mp4")));
    assert.equal(p.approvedNow, true, "your own clip keeps the approval");
    await assert.rejects(studio.uploadClip(p.id, talk.id, Buffer.from("not a video")), /readable video/);
    p = await studio.assemble(p.id, { wait: true });
    p = await studio.view(p.id);
    assert.equal(p.render.status, "Completed", p.render.error);
    assert.deepEqual([p.render.width, p.render.height, p.render.fps], [1080, 1920, 24]);
    const file = path.join(studio.root(), p.render.file);
    assert.ok(await hasAudio(file));
    assert.ok(Math.abs((await duration(file)) - p.render.seconds) < 0.4);
    assert.ok(p.render.captions.count > 0); assert.match(p.render.captions.level, /phrase/);
    // the voiced shot lasts at least as long as its voice
    const voiced = p.render.shots.find((s) => s.id === demo.id);
    assert.ok(voiced.length >= track.seconds, `${voiced.length} < ${track.seconds}`);
    assert.equal(p.qc.report.v, 2); assert.ok(p.qc.notChecked.length);
    assert.ok(!p.issues.some((i) => /expected 24|size is/.test(i.problem)));

    for (const i of p.issues.filter((x) => x.severity === "fail")) await studio.decide(p.id, i.key, "accepted");
    p = await studio.exportVideo(p.id);
    p = await studio.view(p.id);
    const ex = p.exports.at(-1);
    assert.equal(ex.cost, p.costs.total); assert.ok(ex.size > 10000 && ex.audio && ex.fps === 24);
    assert.equal(history.size, 1);
    assert.equal(p.stages.review, "Completed");

    const v = await studio.duplicate(p.id, "Other hook");
    assert.equal(v.costs.total, 0); assert.ok(v.costs.reused > 0); assert.ok(v.shots.every((s) => s.source !== "video" || s.clip));
    assert.equal(studio.compare(p.id).length, 2);

    // a restart: records are on disk; a running clip is picked up again, a cut-off submit is flagged, not resent
    state.status = "in_progress";
    let q = await studio.generate(p.id, p.shots.filter((x) => x.source === "video").at(-1).id, { cost: 99, again: true });
    studio.flush();
    const after = createStudio(deps);
    q = await after.view(p.id);
    assert.equal(q.stages.production, "Generating");
    state.status = "completed";
    q = await after.refresh(p.id);
    assert.equal(q.jobs.filter((j) => j.status === "Generating").length, 0);
    const raw = JSON.parse(fs.readFileSync(path.join(root, "ugc", "projects.json"), "utf8"));
    assert.ok(raw[p.id]);
    await after.remove(v.id);
    assert.ok(fs.existsSync(path.join(after.root(), q.exports.at(-1).file)), "deleting a variation keeps shared and original files");
    after.flush(); // saves are batched, so write them before reading the file
    for (const a of Object.values(JSON.parse(fs.readFileSync(path.join(root, "ugc", "projects.json"), "utf8"))[p.id].assets)) assert.ok(fs.existsSync(path.join(after.root(), a.file)), a.file);

    // the creator's picture changes: approval is asked again, nothing is replaced silently
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=360x640", "-frames:v", "1", path.join(root, "person.jpg")]);
    q = await after.view(p.id);
    assert.equal(q.creator.state, "changed"); assert.equal(q.approvedNow, false);
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
});

// ---------- Life: no product, places, formats, copying a movement ----------
const life = require("../lib/ugc/life");

test("life: formats and places are consistent, the writer never mentions a product, the plan has no product shots", () => {
  assert.ok(Object.keys(life.FORMATS).length >= 6);
  for (const [k, f] of Object.entries(life.FORMATS)) { assert.ok(director.DURATIONS[f.seconds], k + " length"); for (const pl of f.places) assert.ok(life.PLACES[pl], k + " place " + pl); }
  const msg = life.writerMessages({ format: "gym", duration: "10-15", topic: "leg day", places: ["gym", "not-a-place"] }, {});
  assert.match(msg[0].content, /NO product/); assert.match(msg[1].content, /locker_room|gym/); assert.doesNotMatch(msg[1].content, /not-a-place/);
  const script = director.cleanScript({ title: "Leg day", lines: [{ role: "opening", place: "locker_room", text: "Okay, leg day." }, { role: "activity", place: "gym", text: "", visual: "does a seated leg extension" }, { role: "closing", place: "gym", text: "Done. See you next week." }] });
  assert.equal(script.lines[1].role, "activity"); assert.equal(script.lines[1].place, "gym");
  const plan = life.buildPlan({ script, brief: { format: "gym", duration: "10-15" }, model: MODEL.id });
  assert.equal(plan.kind, "life"); assert.ok(plan.shots.every((s) => s.source === "video" && s.productRef === "none" && !s.insert));
  assert.ok(!plan.shots.some((s) => s.type === "cta" || director.PRODUCT_ONLY.includes(s.type)));
  assert.deepEqual(plan.shots.map((s) => s.type), ["talking_head", "activity", "talking_head"]);
  assert.equal(plan.shots[1].speech, "none"); assert.equal(plan.shots[1].place, "gym"); assert.equal(plan.shots[0].transition, "cut"); assert.equal(plan.shots[1].transition, "dissolve");
  assert.match(plan.shots[1].environment, /gym/i);
  const prompt = life.shotPrompt(plan.shots[0], { lockText: "Keep the same face." });
  assert.doesNotMatch(prompt, /rigid real object|product \(/i); assert.match(prompt, /says, in their own voice/);
  assert.match(life.shotPrompt(plan.shots[1], { copyMotion: true }), /identity only/);
});

test("life: a project with no product runs from writer to approved plan to a clip, and copying a movement is gated", { skip, timeout: 240000 }, async () => {
  const root = tmp();
  try {
    const { studio, deps, calls, picture, clip } = studioIn(root);
    deps.ask = async () => { calls.ask++; return { text: JSON.stringify({ concept: "Leg day", audience: "gym people", hooks: ["Leg day again."], scripts: [{ title: "Leg day", lines: [{ role: "opening", place: "locker_room", text: "Okay, leg day." }, { role: "activity", place: "gym", text: "Slow and controlled.", visual: "does a seated leg extension" }, { role: "closing", place: "gym", text: "Done. Next week, heavier." }] }] }), cost: 0, provider: "Google Gemini", model: "m" }; };
    let p = await studio.create({ name: "Leg day", production: "life" });
    assert.equal(p.production, "life"); assert.equal(p.brief.format, "hi_guys");
    studio.saveCreator("inf1", { lock: "standard", voice: { voice: "am_michael" } });
    p = await studio.update(p.id, { creatorId: "inf1", brief: { format: "gym", duration: "10-15", places: ["locker_room", "gym"], topic: "leg day", model: MODEL.id } });
    assert.deepEqual(p.brief.places, ["locker_room", "gym"]);
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);                    // no product needed
    assert.equal(p.writing.scripts[0].claims.length, 0);
    p = await studio.makePlan(p.id, { script: 0 });
    assert.equal(p.plan.kind, "life"); assert.ok(p.shots.length >= 3); assert.equal(p.claims.length, 0);
    p = await studio.approve(p.id);
    assert.ok(p.approvedNow);
    assert.equal(p.shots.find((s) => s.type === "talking_head").blockers.length, 0, "a talking shot needs nothing but the creator");
    p = await studio.generate(p.id, p.shots[0].id, { cost: 99 });
    const sent = calls.generate.at(-1);
    assert.ok(sent.frame_image.startsWith("data:image/")); assert.ok(!sent.input_references); assert.match(sent.prompt, /locker room/i); assert.doesNotMatch(sent.prompt, /product \(/);

    // copying a movement: clip first, then a model that takes it, then a public address
    const act = p.shots.find((s) => s.type === "activity");
    p = await studio.editShot(p.id, act.id, { copyMotion: true });
    p = await studio.approve(p.id);
    assert.match(p.shots.find((s) => s.id === act.id).blockers[0], /movement clip/);
    p = await studio.uploadMotion(p.id, fs.readFileSync(clip));
    assert.ok(p.motion && p.motion.seconds > 0);
    assert.match(p.shots.find((s) => s.id === act.id).blockers[0], /can't copy the movement/);
    const REF = { ...MODEL, tags: ["video-reference"] };
    deps.models = async () => ({ [MODEL.id]: REF }); deps.cachedModels = () => ({ [MODEL.id]: REF });
    p = await studio.view(p.id);
    assert.match(p.shots.find((s) => s.id === act.id).blockers[0], /public address/);
    deps.publicUrl = () => "https://vd0.example";
    p = await studio.view(p.id);
    assert.equal(p.shots.find((s) => s.id === act.id).blockers.length, 0);
    await studio.generate(p.id, act.id, { cost: 99 });
    const copy = calls.generate.at(-1);
    assert.ok(!copy.frame_image, "no start frame goes with a movement clip");
    assert.deepEqual(copy.input_references.map((r) => r.type), ["image_url", "video_url"]);
    assert.equal(copy.input_references[1].video_url.url, `https://vd0.example/api/studio/file/motion/${p.id}.mp4`);
    assert.match(copy.prompt, /identity only/);
    p = await studio.removeMotion(p.id);
    assert.equal(p.motion, null); assert.equal(p.shots.find((s) => s.id === act.id).copyMotion, false);
    await assert.rejects(studio.uploadMotion((await studio.create({ name: "x", production: "campaign" })).id, Buffer.from("x")), /Only a Life/);
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
});

test("life: changing a shot's place brings its scene and light along", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const { studio, deps, calls } = studioIn(root);
    deps.ask = async () => { calls.ask++; return { text: JSON.stringify({ concept: "c", hooks: ["h"], scripts: [{ title: "Hi", lines: [{ role: "opening", place: "bedroom", text: "Hi guys, quick hello." }, { role: "closing", place: "bedroom", text: "Talk soon." }] }] }), cost: 0, provider: "x", model: "m" }; };
    let p = await studio.create({ name: "Hi", production: "life" });
    p = await studio.update(p.id, { brief: { format: "hi_guys", duration: "10-15", model: MODEL.id } });
    p = await studio.writeScripts(p.id); p = await studio.makePlan(p.id, { script: 0 });
    assert.match(p.shots[0].environment, /bedroom/i);
    p = await studio.editShot(p.id, p.shots[0].id, { place: "cafe" });
    assert.equal(p.shots[0].place, "cafe"); assert.match(p.shots[0].environment, /cafe/i); assert.match(p.shots[0].lighting, /cafe/i);
    p = await studio.editShot(p.id, p.shots[0].id, { place: "park", environment: "my own garden" });
    assert.equal(p.shots[0].environment, "my own garden");
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
});

test("scripts and talking shots follow what real creators do: calm face, full stops, no platform asks", () => {
  assert.deepEqual(director.scriptWarnings("It holds ice for a day. The lid clicks shut."), []);
  assert.match(director.scriptWarnings("Hit like and share this video.").join(), /likes, shares/);
  assert.match(director.scriptWarnings("It is light, it is cold, it is tough, and it fits in every single bag you will ever own, honestly.").join(), /full stops/);
  assert.match(director.scriptWarnings('She said "wow" out loud.').join(), /Quote marks/);
  assert.match(director.writerMessages(require("../lib/ugc/product").cleanProduct(PRODUCT), { duration: "20-30" })[0].content, /real full stop/);
  assert.match(require("../lib/ugc/life").writerMessages({ duration: "20-30" })[0].content, /real full stop/);
  const talk = { type: "talking_head", speech: "native", dialogue: "Hi there.", role: "opening", expression: "calm", body: "upright", gestures: "", startPose: "a", endPose: "b", camera: "c", continuity: "d" };
  const prof = { voice: {}, gestures: "", environments: "", lighting: "" }, product = { name: "Bottle", features: [] };
  assert.doesNotMatch(director.shotPrompt(talk, { profile: prof, product }), /no tilting/, "a shot made before has the same prompt as before");
  assert.match(director.shotPrompt({ ...talk, direction: director.TALK_DIRECTION }, { profile: prof, product }), /no tilting or leaning/);
  const say = (n, secs) => ({ speech: "native", duration: secs, dialogue: Array(n).fill("word").join(" ") });
  assert.equal(director.paceWarning(say(28, 10)), null);
  assert.match(director.paceWarning(say(45, 10)), /too fast/);
  assert.match(director.paceWarning(say(10, 10)), /halting/);
  assert.equal(director.paceWarning(say(3, 2)), null, "a very short shot is not judged");
  assert.doesNotMatch(JSON.stringify(director.PERFORMANCE), /eyebrows lifting|leans in|smiling/);
});

test("ElevenLabs: a clip's words are checked against the script and its speech can be re-voiced, then restored", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const { studio, deps, picture } = studioIn(root);
    let p = await studio.create({ name: "Bottle ad" });
    const bottle = studio.saveProduct(PRODUCT);
    studio.addProductImage(bottle.id, picture, "front");
    studio.saveCreator("inf1", { lock: "strong", voice: { voice: "am_michael" } });
    p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "demo", duration: "10-15", model: MODEL.id } });
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);
    p = await studio.makePlan(p.id, { script: 0 });
    p = await studio.approve(p.id);
    const talk = p.shots.find((s) => s.speech === "native");
    p = await studio.uploadClip(p.id, talk.id, fs.readFileSync(path.join(root, "clip.mp4")));
    await assert.rejects(studio.checkWords(p.id, talk.id), /OpenRouter key/); // no checker wired: nothing is guessed
    const eleven = require("../lib/elevenlabs");
    deps.eleven = { available: () => true, canCheck: () => true, compareWords: eleven.compareWords, scribe: async () => [{ text: "Hello", start: 0, end: 0.4 }], speechToSpeech: async ({ voiceId, audio }) => { assert.equal(voiceId, "voice123456"); assert.ok(audio.length > 100); return audio; } };
    p = await studio.checkWords(p.id, talk.id);
    const sh = p.shots.find((s) => s.id === talk.id);
    assert.equal(sh.clipCheck.ok, false); assert.match(sh.clipCheck.problems[0], /Not said/);
    await assert.rejects(studio.swapVoice(p.id, talk.id), /voice ID/);
    studio.saveCreator("inf1", { voice: { elevenId: "voice123456" } });
    p = await studio.swapVoice(p.id, talk.id);
    const swapped = p.shots.find((s) => s.id === talk.id);
    assert.equal(swapped.clipVoice, "voice123456"); assert.equal(swapped.clipOriginal, true); assert.equal(swapped.clipCheck, null);
    assert.ok(await hasAudio(path.join(studio.root(), p.assets[talk.id].file)), "the re-voiced clip still has sound");
    p = await studio.revertVoice(p.id, talk.id);
    assert.equal(p.shots.find((s) => s.id === talk.id).clipVoice, null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("flow: an action shot gets the one-action direction, and too many steps or turning away is flagged", () => {
  const director = require("../lib/ugc/director"), life = require("../lib/ugc/life");
  assert.match(director.FLOW_DIRECTION, /ONE simple action/);
  assert.match(director.actionWarning({ speech: "none", duration: 4, movement: "holds a notebook, turns away, bends to the side table, then puts it down" }), /won't flow/);
  assert.match(director.actionWarning({ speech: "none", duration: 5, movement: "turns away from the camera" }), /facing the camera/);
  assert.equal(director.actionWarning({ speech: "none", duration: 5, movement: "sets the notebook on the table in front of her" }), null);
  assert.equal(director.actionWarning({ speech: "native", duration: 4, movement: "a, b, c, d" }), null);
  const plan = life.buildPlan({ script: { title: "t", lines: [{ role: "opening", text: "Hello there.", place: "home" }, { role: "activity", text: "", visual: "puts a notebook on the table", place: "home" }] }, brief: { format: "day" }, model: "m", maxSeconds: 8 });
  const act = plan.shots.find((s) => s.type === "activity");
  assert.ok(act.duration >= 5, "an action gets at least 5 s");
  assert.equal(act.direction, director.FLOW_DIRECTION);
  assert.match(life.shotPrompt(act, { profile: {} }), /ONE simple action/);
});

test("a model that refuses the person: the shot moves to another capable model, and waits for a tap (nothing paid by itself)", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const { studio, picture, deps, calls } = studioIn(root);
    const VEO = { ...MODEL, id: "google/veo-test", name: "Google Veo Test", q: 9 }, OTHER = { ...MODEL, id: "other/kling-test", name: "Kling Test", q: 7 }, MUTE = { ...MODEL, id: "other/mute", name: "Mute", audio: false };
    const all = { [VEO.id]: VEO, [OTHER.id]: OTHER, [MUTE.id]: MUTE };
    deps.models = async () => all; deps.cachedModels = () => all;
    const real = deps.generate; // only the first model refuses
    deps.generate = async (body) => { if (body.model === VEO.id) { calls.generate.push(body); throw Object.assign(new Error("Vertex AI stopped this: the image looks like a real person"), { status: 400 }); } return real(body); };
    let p = await studio.create({ name: "Refused" });
    const bottle = studio.saveProduct(PRODUCT);
    studio.addProductImage(bottle.id, picture, "front");
    studio.saveCreator("inf1", { lock: "strong", voice: { voice: "am_michael" } });
    p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "demo", duration: "10-15", model: VEO.id } });
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);
    p = await studio.makePlan(p.id, { script: 0 });
    p = await studio.approve(p.id);
    const talk = p.shots[0];
    p = await studio.holdingPicture(p.id, { cost: 0.07 });
    p = await studio.generate(p.id, talk.id, { cost: 99 });
    const sh = p.shots.find((s) => s.id === talk.id);
    assert.equal(sh.model, OTHER.id, "moved to the best other model that speaks and starts from a picture (not the silent one)");
    assert.equal(calls.generate.at(-1).model, VEO.id, "never started again by itself: the only paid call is the one that was tapped");
    assert.match(JSON.stringify(p.jobs || p.shots), /refused this person/); assert.match(JSON.stringify(p.jobs || p.shots), /confirm to make it/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("life: each shot starts from the last frame of the shot before, and can't be made before it", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const { studio, deps, calls } = studioIn(root);
    deps.ask = async () => ({ text: JSON.stringify({ concept: "c", hooks: ["h1", "h2"], scripts: [{ title: "One", lines: [{ role: "opening", text: "Morning, come with me today." }, { role: "demo", text: "This is the walk I take." }, { role: "cta", text: "That is my day." }] }] }) });
    studio.saveCreator("inf1", { lock: "strong", voice: { voice: "am_michael" } });
    let p = await studio.create({ name: "Day", production: "life" });
    const fmt = Object.keys(require("../lib/ugc/life").FORMATS)[0];
    p = await studio.update(p.id, { creatorId: "inf1", brief: { format: fmt, duration: "10-15", model: MODEL.id } });
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);
    p = await studio.makePlan(p.id, { script: 0 });
    p = await studio.approve(p.id);
    const vids = p.shots.filter((s) => s.source === "video");
    assert.ok(vids.length >= 2, "needs two video shots");
    const i = p.shots.findIndex((s, k) => k > 0 && s.source === "video" && p.shots[k - 1].source === "video");
    assert.ok(i > 0);
    await assert.rejects(studio.generate(p.id, p.shots[i].id, { cost: 99 }), /first: this shot starts from its last frame/);
    p = await studio.uploadClip(p.id, p.shots[i - 1].id, fs.readFileSync(path.join(root, "clip.mp4")));
    if (!p.approved) p = await studio.approve(p.id);
    await studio.generate(p.id, p.shots[i].id, { cost: 99 });
    const sent = calls.generate.at(-1);
    assert.match(sent.frame_image, /^data:image\/jpeg;base64,/);
    assert.equal(sent.last_frame_image, undefined);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("the clip check: a bad ending is cut for free, a bad hand prepares a remake with one sentence and keeps the approval", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const { studio, deps, calls, picture } = studioIn(root);
    const answers = [];
    deps.look = async ({ messages }) => { answers.sent = messages; return { text: JSON.stringify(answers.shift()), cost: 0.004 }; };
    let p = await studio.create({ name: "Bottle ad" });
    const bottle = studio.saveProduct(PRODUCT);
    studio.addProductImage(bottle.id, picture, "front");
    studio.saveCreator("inf1", { lock: "strong", voice: { voice: "am_michael" } });
    p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "demo", duration: "10-15", model: MODEL.id } });
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);
    p = await studio.makePlan(p.id, { script: 0 });
    p = await studio.approve(p.id);
    p = await studio.holdingPicture(p.id, { cost: 0.07 });
    const shot = p.shots.find((s) => s.source === "video");
    await studio.generate(p.id, shot.id, { cost: 99 });
    p = await studio.refresh(p.id);
    assert.ok(p.shots.find((s) => s.id === shot.id).clip);

    answers.push({ ok: false, score: 6, problems: [{ kind: "label", what: "label melts at 3.8 s" }], fix: { kind: "trim", keepSeconds: 3.3 } });
    p = await studio.lookShot(p.id, shot.id);
    let s = p.shots.find((x) => x.id === shot.id);
    assert.equal(s.clipLook.trimmed, true);
    assert.ok(s.clipOriginal, "the uncut clip is kept");
    const len = await deps.duration(path.join(root, "ugc", s.clip.replace("/api/studio/file/", "")));
    assert.ok(len > 3 && len < 3.7, "cut to the clean part: " + len);
    assert.equal(s.stale, false, "a cut clip still matches its shot");
    const pics = answers.sent[1].content.filter((c) => c.type === "image_url").length;
    assert.ok(pics >= 5, "frames plus the creator and product pictures");

    answers.push({ ok: false, score: 3, problems: [{ kind: "hands", what: "six fingers at 1 s" }], fix: { kind: "remake", add: "Her right hand holds the bottle by its base, five fingers visible." } });
    p = await studio.lookShot(p.id, shot.id);
    s = p.shots.find((x) => x.id === shot.id);
    assert.equal(s.clipLook.fix.kind, "remake");
    assert.equal(s.stale, true, "the shot now asks for something new");
    assert.equal(p.stages.director, "Completed", "the app's fix keeps your approval");
    const before = calls.generate.length;
    await studio.generate(p.id, shot.id, { cost: 99, again: true });
    assert.equal(calls.generate.length, before + 1);
    assert.match(calls.generate.at(-1).prompt, /five fingers visible\.$/, "the fix sentence is in the remake's request");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("research before writing: what sells reaches the writer once, and is reused for the next scripts", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const { studio, deps, picture } = studioIn(root);
    const prompts = [], ask = deps.ask;
    deps.ask = async (q) => { prompts.push(q.messages.map((m) => (typeof m.content === "string" ? m.content : "")).join("\n")); return ask(q); };
    let lookups = 0;
    deps.research = { lookup: async () => { lookups++; return [1, 2, 3].map((i) => ({ key: "t" + i, platform: "tiktok", url: "https://t.test/" + i, title: "bottle " + i, author: "a" + i, views: i * 100, duration: 20 })); },
      ask: async () => ({ text: JSON.stringify({ structures: [{ name: "Spill test", beats: ["0-2 s: tips the bottle over"], why: "proof first" }], hooks: ["a dare"] }), cost: 0.002 }) };
    let p = await studio.create({ name: "Bottle ad" });
    const bottle = studio.saveProduct(PRODUCT);
    studio.addProductImage(bottle.id, picture, "front");
    p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "demo", duration: "10-15", model: MODEL.id } });
    p = await studio.writeScripts(p.id);
    assert.match(prompts.at(-1), /WHAT ALREADY SELLS THIS KIND OF PRODUCT/);
    assert.match(prompts.at(-1), /Spill test: 0-2 s: tips the bottle over/);
    const spent = lookups;
    await studio.writeScripts(p.id, { fresh: true });
    assert.equal(lookups, spent, "the study is kept on the product, not bought again");
    assert.match(prompts.at(-1), /Spill test/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("story ad: the person's shots are filmed from three references on Wan 3.0, with one room picture for all of them", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const WAN = { ...MODEL, id: "alibaba/wan-3.0", name: "Wan 3.0", durs: [2, 3, 4, 5, 6, 7, 8], frames: ["first_frame", "last_frame"], price: { "720p": [0.1, 0.1] } };
    const { studio, deps, calls, picture } = studioIn(root);
    deps.models = async () => ({ [MODEL.id]: MODEL, [WAN.id]: WAN });
    let p = await studio.create({ name: "Bottle story" });
    const bottle = studio.saveProduct(PRODUCT);
    studio.addProductImage(bottle.id, picture, "front");
    studio.saveCreator("inf1", { lock: "strong", voice: { voice: "af_sarah" } });
    p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "hybrid", duration: "10-15", model: MODEL.id } });
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);
    p = await studio.makePlan(p.id, { script: 0 });
    const refShots = p.plan.shots.filter((s) => s.refs);
    assert.ok(refShots.length >= 1, "a person shot uses references");
    assert.ok(refShots.every((s) => s.model === WAN.id && s.speech !== "native"));
    p = await studio.approve(p.id, { weak: true });
    p = await studio.holdingPicture(p.id, { cost: 0.07 });
    const before = calls.frame;
    p = await studio.scenePictures(p.id, { cost: 99 });
    const sceneShots = p.plan.shots.filter((s) => s.scene && s.source === "video");
    assert.ok(calls.frame - before <= sceneShots.filter((s) => !s.refs).length + 2, "one room picture, not one per reference shot");
    await studio.generate(p.id, refShots[0].id, { cost: 99 });
    const sent = calls.generate.at(-1);
    assert.equal(sent.model, WAN.id);
    assert.equal(sent.input_references.length, 3);
    assert.ok(!sent.frame_image && !sent.last_frame_image);
    assert.match(sent.prompt, /^REFERENCES: image 1 is the person/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// Joined on the phone (lib/timeline.js, public/phone-render.js): the server only plans the cut and checks what comes back.
// A good file is accepted and put through the usual checks; a bad file, a phone that gives up or one that goes quiet
// hands the same video to the server, which joins it as before. The phone is played here by ffmpeg making a file of
// the timeline's size and length.
test("joined on the phone: planned without encoding, a good file is checked like a server render, anything else falls back to the server", { skip, timeout: 400000 }, async () => {
  const root = tmp();
  try {
    const { studio, picture } = studioIn(root);
    const ready = async (name) => {
      let p = await studio.create({ name });
      const bottle = studio.saveProduct(PRODUCT);
      studio.addProductImage(bottle.id, picture, "front");
      studio.saveCreator("inf1", { lock: "strong", voice: { voice: "am_michael" } });
      p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "demo", duration: "10-15", model: MODEL.id } });
      studio.approveCreator("inf1");
      p = await studio.writeScripts(p.id);
      p = await studio.makePlan(p.id, { script: 0 });
      p = await studio.approve(p.id);
      for (const s of p.shots) if (s.source === "video") p = await studio.uploadClip(p.id, s.id, fs.readFileSync(path.join(root, "clip.mp4")));
      for (const s of p.shots) if (s.speech === "voiceover" && s.narration && !s.voiceTrack) p = await studio.makeVoice(p.id, s.id, { confirm: true });
      return p;
    };
    const phoneFile = async (tl, { width = tl.width, height = tl.height, seconds = tl.seconds } = {}) => {
      const f = path.join(root, `phone-${width}-${seconds}.mp4`);
      await run(["-y", "-f", "lavfi", "-i", `testsrc2=s=${width}x${height}:r=${tl.fps}:d=${seconds}`, "-f", "lavfi", "-i", `sine=f=330:d=${seconds}`, "-shortest", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", f], root);
      return fs.readFileSync(f);
    };
    const settle = async (id) => { for (let i = 0; i < 600; i++) { const v = await studio.view(id); if (v.render?.status !== "Generating") return v; await new Promise((r) => setTimeout(r, 200)); } throw new Error("never finished"); };

    // 1. the plan: a timeline with fetchable sources, nothing encoded, the video waiting for the phone
    let p = await ready("Phone ad");
    const plan = await studio.phonePlan(p.id);
    const TL = require("../lib/timeline");
    assert.deepEqual(TL.check(plan.timeline), []);
    for (const u of TL.sources(plan.timeline)) { assert.match(u, /^\/api\/studio\/file\/(assets|clips|voice|renders|motion)\/[\w/-]+\.(mp4|jpg|png|webp|mp3|m4a|cube)$/, u); assert.ok(fs.existsSync(path.join(studio.root(), u.replace("/api/studio/file/", ""))), u); }
    p = await studio.view(p.id);
    assert.equal(p.render.status, "Generating"); assert.equal(p.render.on, "phone");
    const dir = path.join(studio.root(), "renders", p.id, plan.job);
    assert.ok(!fs.existsSync(path.join(dir, "final.mp4")), "nothing was encoded on the server");
    // asked again (a reload): the newest plan replaces the first, and only it is accepted
    const plan2 = await studio.phonePlan(p.id);
    await assert.rejects(studio.phoneResult(p.id, plan.job, Buffer.alloc(2000)), /no longer waiting/);

    // 2. a good file from the phone: measured, cut into shots, checked like a server render
    p = await studio.phoneResult(p.id, plan2.job, await phoneFile(plan.timeline));
    p = await settle(p.id);
    assert.equal(p.render.status, "Completed", p.render.error);
    assert.equal(p.render.graphics, "phone");
    assert.deepEqual([p.render.width, p.render.height], [plan.timeline.width, plan.timeline.height]);
    assert.ok(p.qc && p.qc.report.v === 2, "the usual checks ran");
    for (const s of p.render.shots) assert.ok(fs.existsSync(path.join(studio.root(), s.segment)), "each shot cut out for its check");
    await assert.rejects(studio.phoneResult(p.id, plan2.job, await phoneFile(plan.timeline)), /no longer waiting/, "a job is accepted once");

    // 3. a file of the wrong size: the server joins it instead
    let q = await ready("Phone ad, bad file");
    const bad = await studio.phonePlan(q.id);
    q = await studio.phoneResult(q.id, bad.job, await phoneFile(bad.timeline, { width: 360, height: 640 }));
    q = await settle(q.id);
    assert.equal(q.render.status, "Completed", q.render.error); assert.notEqual(q.render.graphics, "phone", "joined by the server");
    assert.ok(q.jobs.some((j) => j.id === bad.job && j.status === "Failed" && /check/.test(j.error)), "the phone's attempt is recorded as failed, with why");

    // 4. the phone says it can't: the server joins it
    let r = await ready("Phone ad, gave up");
    const gave = await studio.phonePlan(r.id);
    r = await studio.phoneFallback(r.id, gave.job, "The app went to the background.");
    r = await settle(r.id);
    assert.equal(r.render.status, "Completed", r.render.error); assert.notEqual(r.render.graphics, "phone");

    // 5. the phone goes quiet: after the wait the server joins it by itself
    let s = await ready("Phone ad, quiet");
    process.env.VD0_PHONE_WAIT_MS = "800";
    await studio.phonePlan(s.id);
    s = await settle(s.id);
    assert.equal(s.render.status, "Completed", s.render.error); assert.notEqual(s.render.graphics, "phone");
  } finally { delete process.env.VD0_PHONE_WAIT_MS; fs.rmSync(root, { recursive: true, force: true }); }
});

test("join anyway: only when asked, the filmed shots are joined and the unfilmed ones left out and named; a held cut is lifted for it", { skip, timeout: 240000 }, async () => {
  const root = tmp();
  try {
    const { studio, picture } = studioIn(root);
    let p = await studio.create({ name: "Bottle ad" });
    const bottle = studio.saveProduct(PRODUCT);
    studio.addProductImage(bottle.id, picture, "front");
    studio.saveCreator("inf1", { lock: "strong", voice: { voice: "am_michael" } });
    p = await studio.update(p.id, { creatorId: "inf1", productId: bottle.id, brief: { format: "demo", duration: "10-15", model: MODEL.id } });
    studio.approveCreator("inf1");
    p = await studio.writeScripts(p.id);
    p = await studio.makePlan(p.id, { script: 0 });
    p = await studio.approve(p.id);
    const talk = p.shots.find((s) => s.source === "video");
    p = await studio.uploadClip(p.id, talk.id, fs.readFileSync(path.join(root, "clip.mp4"))); // one shot filmed, the others not
    await assert.rejects(studio.assemble(p.id, { wait: true }), /Missing clip/, "without the ask, a missing clip still stops the join");
    p = await studio.assemble(p.id, { wait: true, force: true });
    p = await studio.view(p.id);
    assert.equal(p.render.status, "Completed", p.render.error);
    assert.ok(p.render.forced && p.render.forced.skipped.some((x) => /no clip was made/.test(x)), JSON.stringify(p.render.forced));
    assert.ok(p.render.shots.some((s) => s.id === talk.id));
    // a held cut: joining anyway lifts the hold for the new cut, and the hold stays on record
    studio.holdAd(p.id, { reasons: ["A line was said twice"] });
    assert.ok((await studio.view(p.id)).held);
    p = await studio.assemble(p.id, { wait: true, force: true });
    p = await studio.view(p.id);
    assert.equal(p.held, null); assert.ok(p.render.forced);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
