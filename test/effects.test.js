// Effects (lib/effects.js): every recipe is valid, Core's words find the right one, the best model is chosen, and whole runs against a
// stand-in server keep to the budget, remake once when the camera, the clip or the director's look fails, and never use a stranger's face.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
const fx = require("../lib/effects"), camera = require("../lib/camera"), { VIDEO } = require("../lib/models");

test("every recipe is a full brief: a real camera move, real models, timed action, set, lens, light, and nothing left unfilled", () => {
  assert.ok(Object.keys(fx.RECIPES).length >= 20);
  for (const [id, r] of Object.entries(fx.RECIPES)) {
    assert.ok(!camera.parse(r.camera).error, id + ": " + camera.parse(r.camera).error);
    for (const m of r.models) assert.ok(VIDEO[m], `${id}: unknown model ${m}`);
    assert.ok(r.action && r.set && r.lens && r.light && r.sound && r.words.length, id);
    assert.match(r.action, /0-\d/, id + " has timed beats");
    const p = fx.promptFor(r, { thing: "white running shoe", target: "a bouquet of roses" });
    assert.doesNotMatch(p, /\{thing\}|\{target\}/, id);
    assert.match(p, /Avoid: .*misspelled or garbled logos/, id);
    assert.ok(p.length < 2400, `${id} prompt is ${p.length} characters`);
  }
  assert.match(fx.promptFor(fx.RECIPES.hair_flip, {}), /real skin texture/);
  assert.match(fx.promptFor(fx.RECIPES.explode, { thing: "shoe" }), /exact object from the first frame/);
});

test("Core's words find the effect", () => {
  const cases = { "make my shoe explode": "explode", "zoom out to space from my desk": "zoom_space", "turn the bottle into a flower": "morph", "freeze frame spin": "freeze_spin",
    "spin it 360": "spin", "slow motion hair flip": "hair_flip", "pour shot of my coffee": "pour", "day to night timelapse of my shop": "day_night", "crash zoom on the logo": "crash_zoom" };
  for (const [t, id] of Object.entries(cases)) assert.equal(fx.pick(t), id, t);
  assert.equal(fx.pick("write me a script"), null);
});

test("the cheapest model good enough comes first, finished at 720p; the price is the model's own", () => {
  const e = fx.estimate("zoom_space", VIDEO, { startPicture: true });
  assert.equal(e.model, "google/veo-3.1-fast");
  assert.equal(e.estimate, Math.ceil(8 * VIDEO["google/veo-3.1-fast"].price["720p"][0] * 100));
  // with the full catalogue (tiers and strengths) the router picks, and says why
  const full = require("../lib/models").merge(null, null), routed = fx.estimate("zoom_space", full, { startPicture: true });
  assert.match(routed.why, /cheapest model that reaches 70/);
  assert.ok(routed.estimate <= e.estimate, "never dearer than the old pick");
  assert.ok(e.cap >= e.estimate * 2, "room for one remake");
  const only = { "bytedance/seedance-2.0-mini": VIDEO["bytedance/seedance-2.0-mini"], "kwaivgi/kling-v3.0-pro": VIDEO["kwaivgi/kling-v3.0-pro"] };
  assert.equal(fx.chooseModel(fx.RECIPES.explode, only, { startPicture: true }), "kwaivgi/kling-v3.0-pro", "the best tier, not the cheapest");
  assert.equal(fx.chooseModel(fx.RECIPES.explode, { "x-ai/grok-imagine-video": { ...VIDEO["x-ai/grok-imagine-video"], frames: [] } }, { startPicture: true }), null, "a start picture needs a model that takes one");
});

test("the director's verdict is read strictly", () => {
  assert.deepEqual(fx.verdict('{"score":8,"pass":true,"problems":[]}'), { score: 8, pass: true, problems: [] });
  assert.equal(fx.verdict('{"score":6,"pass":true}').pass, false, "under 7 never passes");
  assert.equal(fx.verdict("no json"), null);
});

test("an ad opens on an effect that suits the product", () => {
  assert.equal(fx.adOpening("sneakers").id, "explode");
  assert.equal(fx.adOpening("coffee").id, "pour");
  assert.equal(fx.adOpening("").id, "spin");
});

// ---------- whole runs ----------
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(6000, 7)]);
const PHOTO = "data:image/jpeg;base64," + JPEG.toString("base64");
function world({ adherence = [90], judge = [8], creators = null, statusFail = false } = {}) {
  const calls = [], made = [];
  const json = (o, status = 200) => ({ ok: status < 400, status, headers: new Map([["content-type", "application/json"]]), json: async () => o });
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url), p = u.pathname, body = opt.body ? JSON.parse(opt.body) : undefined;
    calls.push((opt.method || "GET") + " " + p);
    if (p === "/api/studio/creators") return json({ creators: creators || [{ id: "inf1", name: "Ava", hasImage: true, image: "/api/influencers/inf1/image", references: [1] }] });
    if (p === "/api/influencers/inf1/image") return { ok: true, status: 200, headers: new Map([["content-type", "image/jpeg"]]), arrayBuffer: async () => JPEG };
    if (p === "/api/generate") { made.push(body); return json({ id: "clip" + made.length }, 202); }
    const m = p.match(/^\/api\/jobs\/(clip\d+)$/);
    if (m) { const n = +m[1].slice(4) - 1; return json({ status: "completed", quality: { status: statusFail && n === 0 ? "fail" : "pass", cameraAdherence: adherence[Math.min(n, adherence.length - 1)], cameraSaw: "the camera moved in" } }); }
    return json({ error: "not in the stand-in " + p }, 404);
  };
  let looks = 0;
  const ask = async ({ messages }) => {
    if (String(messages[0].content).includes("commercial director")) { const s = judge[Math.min(looks++, judge.length - 1)]; return { text: JSON.stringify({ score: s, pass: s >= 7, problems: s >= 7 ? [] : ["the logo melts in the middle"] }), cost: 0.004 }; }
    return { text: "", cost: 0 };
  };
  return { calls, made, fetchImpl, ask, looks: () => looks };
}
async function runFx(w, b, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fx-"));
  const maker = fx.createEffectMaker({ file: path.join(dir, "j.json"), base: () => "http://vd0.local", ask: w.ask, frames: async () => [PHOTO, PHOTO, PHOTO, PHOTO], models: async () => VIDEO,
    fetchImpl: w.fetchImpl, wait: async () => {}, pollMs: 1, ...opts });
  const s = await maker.start({ credits: 300, ...b }, { who: "owner" });
  for (let k = 0; k < 400 && maker.get(s.id, "owner").status === "making"; k++) await new Promise((r) => setImmediate(r));
  return maker.get(s.id, "owner");
}

test("an effect from a sent photo: the brief, the camera move, the negative prompt and the director's score", async () => {
  const w = world();
  const j = await runFx(w, { effect: "explode", photo: PHOTO, subject: "white running shoe" });
  assert.equal(j.status, "done", j.error);
  assert.equal(j.url, "/api/video/clip1");
  const b = w.made[0];
  assert.equal(b.model, "bytedance/seedance-2.5");
  assert.equal(b.frame_image, PHOTO);
  assert.equal(b.compose, false); assert.equal(b.no_theme, true);
  assert.deepEqual(b.camera_dir.move, "static");
  assert.match(b.negative, /plastic or waxy skin/);
  assert.match(b.prompt, /white running shoe/);
  assert.match(j.note, /director's score 8\/10/);
  assert.equal(w.made.length, 1);
});

test("a clip the director fails is never made again by itself: one paid clip, and the reason is said", async () => {
  const w = world({ judge: [4, 4, 4] });
  const j = await runFx(w, { effect: "spin", photo: PHOTO });
  assert.equal(w.made.length, 1);
  assert.equal(j.status, "done");
  assert.match(j.note, /Still not right: the logo melts in the middle/);
  assert.doesNotMatch(j.note, /remade/);
});

test("a camera move that did not happen is reported, a broken clip fails, and neither is remade", async () => {
  const w = world({ adherence: [10, 90] });
  const j = await runFx(w, { effect: "zoom_space", subject: "my desk" });
  assert.equal(w.made.length, 1);
  assert.match(j.note, /Still not right: the camera move was off/);
  const w2 = world({ statusFail: true });
  const j2 = await runFx(w2, { effect: "spin", photo: PHOTO });
  assert.equal(w2.made.length, 1);
  assert.equal(j2.status, "failed"); assert.match(j2.error, /came back broken/); assert.match(j2.error, /Nothing more was charged/);
});

test("no remake past the budget; a clip dearer than the budget is never started", async () => {
  const w = world({ judge: [3] });
  const one = Math.ceil(fx.estimate("spin", VIDEO, { startPicture: true }).estimate);
  await runFx(w, { effect: "spin", photo: PHOTO, credits: one + 5 });
  assert.equal(w.made.length, 1, "no room for a second clip");
  const w2 = world();
  const j = await runFx(w2, { effect: "zoom_space", credits: 10 });
  assert.equal(j.status, "failed");
  assert.match(j.error, /more than the 10 credit budget/);
  assert.equal(w2.made.length, 0);
});

test("a product effect with no product says so before anything is made", async () => {
  const w = world();
  const j = await runFx(w, { effect: "explode" });
  assert.equal(j.status, "failed");
  assert.match(j.error, /needs the product/);
  assert.equal(w.made.length, 0);
});

test("people effects start from the owner's own influencer, and refuse when there is none", async () => {
  const w = world();
  const j = await runFx(w, { effect: "hair_flip", photo: PHOTO });
  assert.equal(j.status, "done", j.error);
  assert.equal(w.made[0].influencer_id, "inf1");
  assert.equal(w.made[0].frame_image, undefined, "a sent photo of a person is never used as the face");
  const w2 = world({ creators: [] });
  const j2 = await runFx(w2, { effect: "walk_in" });
  assert.equal(j2.status, "failed");
  assert.match(j2.error, /needs one of your personas/);
});

test("start refuses odd budgets, unknown effects and private links; the same tap twice is one effect", async () => {
  const w = world(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "fx-"));
  const maker = fx.createEffectMaker({ file: path.join(dir, "j.json"), base: () => "http://vd0.local", models: async () => new Promise(() => {}), fetchImpl: w.fetchImpl });
  await assert.rejects(maker.start({ effect: "nope", credits: 100 }, { who: "o" }), /which effect/);
  await assert.rejects(maker.start({ effect: "spin", credits: 2 }, { who: "o" }), /between 10 and 1,000/);
  await assert.rejects(maker.start({ effect: "spin", credits: 100, link: "http://10.0.0.1/x" }, { who: "o" }), /public web address/);
  const a = await maker.start({ effect: "spin", credits: 100, key: "tap-abcdef" }, { who: "o" });
  assert.equal((await maker.start({ effect: "spin", credits: 100, key: "tap-abcdef" }, { who: "o" })).id, a.id);
  assert.equal(maker.get(a.id, "someone else"), null);
});

test("the resolution is one the model really prices, never below 720p, and 1080p only when asked", () => {
  const p = fx.price(VIDEO["bytedance/seedance-2.5"], fx.RECIPES.explode);
  assert.equal(p.resolution, "720p");
  assert.equal(fx.price(VIDEO["google/veo-3.1-fast"], fx.RECIPES.zoom_space).resolution, "720p");
  assert.equal(fx.price(VIDEO["google/veo-3.1-fast"], { ...fx.RECIPES.zoom_space, resolution: "1080p" }).resolution, "1080p");
  assert.equal(fx.price({ durs: [6], res: ["480p"], price: { "480p": [0.01, 0.01] } }, fx.RECIPES.spin), null);
});

test("drafts first only when two cheap drafts cost at most half a final, and the winner is made once", () => {
  const all = { a: { durs: [8], res: ["480p", "1080p"], asp: ["9:16"], frames: ["first_frame"], price: { "480p": [0.02, 0.02], "1080p": [0.2, 0.2] } },
    b: { durs: [8], res: ["480p", "1080p"], asp: ["9:16"], frames: ["first_frame"], price: { "480p": [0.03, 0.03], "1080p": [0.25, 0.25] } } };
  const recipe = { ...fx.RECIPES.explode, models: ["a", "b"], seconds: 6 };
  const plan = fx.draftPlan(recipe, all, { startPicture: true, budgetLeft: 10 });
  assert.deepEqual(plan.map((d) => [d.model, d.price.resolution, d.final.resolution]), [["a", "480p", "1080p"], ["b", "480p", "1080p"]]);
  assert.deepEqual(fx.draftPlan(recipe, all, { startPicture: true, budgetLeft: 1 }), [], "no drafts when they would leave no room for the final");
  const dear = { ...all, b: { ...all.b, price: { "480p": [0.2, 0.2], "1080p": [0.25, 0.25] } } };
  assert.deepEqual(fx.draftPlan(recipe, dear, { budgetLeft: 10 }), [], "drafts that cost as much as a final are skipped");
  assert.deepEqual(fx.draftPlan({ ...recipe, models: ["a"] }, all, { budgetLeft: 10 }), [], "one model: nothing to choose between");
});

test("a quick 4-second example shot of a product is one clip with its price on the card, never a whole ad", () => {
  const r = fx.RECIPES.showcase;
  assert.equal(r.seconds, 4); assert.equal(r.needs, "product"); assert.equal(r.group, "product");
  for (const t of ["make a 4 second example shot of this serum", "can you do a quick shot of the product first", "a hero shot of it"]) assert.equal(fx.pick(t), "showcase", t);
  assert.equal(fx.pick("spin it all the way round"), "spin", "other effects keep their own recipe");
  const full = require("../lib/models").merge(null, null), e = fx.estimate("showcase", full, { startPicture: true });
  assert.ok(e.model && e.estimate > 0, JSON.stringify(e));
  assert.ok(e.estimate <= 150, "a 4-second shot stays small");
  const tools = fs.readFileSync(path.join(__dirname, "../lib/agent-tools.js"), "utf8");
  assert.match(tools, /is showcase: one 4-second shot of the product only, never a whole ad/);
  assert.match(tools, /enum: \["showcase","explode"/);
});
