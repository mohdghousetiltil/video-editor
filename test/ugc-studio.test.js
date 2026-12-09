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
  assert.equal(plan.shots[0].role, "opening"); assert.equal(plan.shots.at(-1).type, "cta");
  assert.ok(plan.shots.some((s) => s.source === "photo"));
  assert.notEqual(plan.shots[0].expression, plan.shots.at(-1).expression);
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
    const [talk, demo] = p.shots;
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
