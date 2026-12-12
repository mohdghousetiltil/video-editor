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

const CONCEPTS = JSON.stringify({ concepts: [1, 2, 3, 4].map((n) => ({ title: "Idea " + n, type: "review", hook: "Hook " + n, script: "Words " + n, shots: "Shots " + n })) });
const PROMPT = "Mia sits at a kitchen table, smiles, and says she loves how light the bottle is.";

async function quickProject(h) {
  const { studio, picture } = h;
  const bottle = studio.saveProduct(PRODUCT);
  studio.addProductImage(bottle.id, picture, "front");
  const p = await studio.create({ name: "Quick bottle", production: "quick", creatorId: "inf1", productId: bottle.id });
  return { p, bottle };
}

test("Quick Create: nothing is paid until the accepted price, one clip, reuse of an unchanged request", { skip, timeout: 240000 }, async () => {
  const root = tmp();
  try {
    const h = studioIn(root), { studio, calls } = h;
    let { p } = await quickProject(h);
    assert.equal(p.production, "quick"); assert.equal(p.schema, 2);
    const plan = studio.quickMotion(p.id, { behaviour: "talk", seconds: 6 });
    assert.match(plan.text, /MOTION PLAN/);
    p = await studio.quickSave(p.id, { prompt: PROMPT, model: MODEL.id, duration: 6, audio: true });
    p = await studio.view(p.id);
    assert.equal(p.shots.length, 1);
    assert.deepEqual([calls.generate.length, calls.frame, calls.ask], [0, 0, 0], "saving, planning and viewing spend nothing");
    await assert.rejects(studio.quickGenerate(p.id, { prompt: PROMPT, model: MODEL.id, duration: 6, cost: 0 }), (e) => e.needsConfirm && e.price > 0);
    assert.equal(calls.generate.length, 0);
    p = await studio.view(p.id); const price = p.shots[0].price;
    p = await studio.quickGenerate(p.id, { prompt: PROMPT, model: MODEL.id, duration: 6, cost: price });
    assert.equal(calls.generate.length, 1);
    const sent = calls.generate[0];
    assert.equal(sent.strict, true); assert.equal(sent.model, MODEL.id); assert.ok(sent.prompt.startsWith(PROMPT), "the user's prompt goes first, as written");
    assert.match(sent.prompt, /rigid real object/); assert.ok(sent.frame_image.startsWith("data:image/"));
    p = await studio.refresh(p.id); p = await studio.view(p.id);
    assert.ok(p.shots[0].clip); assert.equal(p.costs.total, 0.4);
    // the same request is reused, not bought again
    await studio.quickGenerate(p.id, { prompt: PROMPT, model: MODEL.id, duration: 6, cost: price });
    assert.equal(calls.generate.length, 1);
    // a quick clip goes through the same assembly, QC and export as a campaign
    p = await studio.assemble(p.id, { wait: true }); p = await studio.view(p.id);
    assert.equal(p.render.status, "Completed", p.render.error); assert.ok(p.qc.report.v === 2);
    for (const i of p.issues.filter((x) => x.severity === "fail")) await studio.decide(p.id, i.key, "accepted");
    p = await studio.view(await studio.exportVideo(p.id).then((v) => v.id));
    assert.equal(p.exports.length, 1); assert.equal(h.history.size, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("Quick Create: a failed clip is recorded and never retried; concepts cost one writer call", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const h = studioIn(root), { studio, calls, state, deps } = h;
    let { p } = await quickProject(h);
    deps.ask = async () => { calls.ask++; return { text: CONCEPTS, cost: 0.002, provider: "OpenRouter", model: "m" }; };
    studio.flush(); const studio2 = createStudio(deps); // same folder, writer replaced
    const c = await studio2.quickConcepts(p.id, { idea: "a calm morning" });
    assert.equal(c.concepts.length, 4); assert.equal(calls.ask, 1);
    state.fail = true;
    await assert.rejects(studio2.quickGenerate(p.id, { prompt: PROMPT, model: MODEL.id, duration: 6, cost: 99 }), /provider said no/);
    assert.equal(calls.generate.length, 1, "no automatic retry");
    assert.equal((await studio2.view(p.id)).stages.production, "Failed");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("Quick Create becomes a Full Campaign without losing anything; a campaign still needs creator approval", { skip, timeout: 240000 }, async () => {
  const root = tmp();
  try {
    const h = studioIn(root), { studio, calls } = h;
    let { p } = await quickProject(h);
    p = await studio.quickSave(p.id, { prompt: PROMPT, model: MODEL.id, duration: 6, audio: true });
    p = await studio.view(p.id);
    p = await studio.quickGenerate(p.id, { prompt: PROMPT, model: MODEL.id, duration: 6, cost: p.shots[0].price });
    p = await studio.refresh(p.id);
    const before = { productId: p.productId, creatorId: p.creatorId, jobs: p.jobs.length, total: (await studio.view(p.id)).costs.total };
    p = await studio.promote(p.id);
    assert.equal(p.production, "campaign");
    assert.equal(p.productId, before.productId); assert.equal(p.creatorId, before.creatorId);
    assert.equal(p.jobs.length, before.jobs); assert.equal(p.costs.total, before.total);
    assert.ok(p.shots[0].clip, "the paid clip is still there");
    p = await studio.editShot(p.id, "q1", { add: true });
    assert.equal(p.shots.length, 2); assert.ok(p.shots[0].clip);
    p = await studio.approve(p.id).catch((e) => e);
    assert.match(String(p.message || ""), /creator/i, "a campaign needs the creator approved");
    assert.equal(calls.generate.length, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("an older project (no schema field) opens as a Full Campaign and keeps its data", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const h = studioIn(root), { studio, deps } = h;
    const p = await studio.create({ name: "Old one" });
    studio.flush();
    const file = path.join(root, "ugc", "projects.json"), raw = JSON.parse(fs.readFileSync(file, "utf8"));
    delete raw[p.id].schema; delete raw[p.id].production; delete raw[p.id].quick;
    fs.writeFileSync(file, JSON.stringify(raw));
    const again = createStudio(deps);
    const v = await again.view(p.id);
    assert.equal(v.production, "campaign"); assert.equal(v.schema, 2); assert.equal(v.name, "Old one");
    assert.equal(again.projects().find((x) => x.id === p.id).production, "campaign");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("blank quick clips do not pile up; clips with any work in them are kept", { skip, timeout: 120000 }, async () => {
  const root = tmp();
  try {
    const h = studioIn(root), { studio } = h;
    for (let i = 0; i < 5; i++) await studio.create({ name: "Quick clip", production: "quick" });
    assert.equal(studio.projects().filter((x) => x.production === "quick").length, 1, "only the newest blank clip stays");
    const { p } = await quickProject(h);
    await studio.create({ name: "Campaign", production: "campaign" });
    await studio.create({ name: "Quick clip", production: "quick" });
    const list = studio.projects();
    assert.ok(list.some((x) => x.id === p.id), "a clip with a product and creator is kept");
    assert.equal(list.filter((x) => x.production === "campaign").length, 1, "campaigns are never pruned");
    assert.equal(list.filter((x) => x.production === "quick" && x.empty).length, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
