const test = require("node:test");
const assert = require("node:assert");
const router = require("../lib/intelligence/model-router");
const director = require("../lib/director");

const m = (id, q, price, extra = {}) => ({ id, name: id, q, tags: [], res: ["480p", "720p"], durs: [4, 5, 6, 8, 10], asp: [], audio: false, frames: ["first_frame"], price: { "480p": price, "720p": price }, ...extra });
const catalog = {
  "a/cheap": m("a/cheap", 4, [0.03, 0.03]),
  "a/mid": m("a/mid", 7, [0.08, 0.08], { tags: ["faces"] }),
  "a/top": m("a/top", 10, [0.4, 0.2], { tags: ["faces", "motion"], audio: true }),
  "a/noprice": m("a/noprice", 9, null, { price: {} }),
};
const needOf = (shot) => router.requirementsOf(shot, { resolution: "720p" });

test("router: the cheapest model good enough wins, and a hard shot gets a better one", () => {
  const simple = router.select(catalog, needOf({ prompt: "A quiet street at dusk", seconds: 5, shot: "establishing" }));
  assert.equal(simple.model, "a/cheap");
  const hard = router.select(catalog, needOf({ prompt: "Close-up of her face as she smiles", seconds: 5, shot: "closeup" }));
  assert.equal(hard.need.difficulty, "complex");
  assert.equal(hard.model, "a/mid", "the mid model reaches 70 with its face strength and costs less than the top one");
  assert.match(hard.reason, /cheapest model that reaches 70/);
});

test("router: models with no price, the wrong length or no sound are never picked", () => {
  const all = Object.values(catalog).map((x) => [x.id, router.blockers(x, needOf({ prompt: "x", seconds: 5 }), () => true)]);
  assert.deepEqual(Object.fromEntries(all)["a/noprice"].includes("no confirmed price"), true);
  const loud = router.select(catalog, needOf({ prompt: "A door opens", seconds: 5, sound: true }));
  assert.equal(loud.model, "a/top", "only the top model makes sound");
  assert.equal(loud.cost, 2, "billed at the with-sound rate, once");
  const long = router.select(catalog, needOf({ prompt: "A door opens", seconds: 12 }));
  assert.equal(long.status, "no_eligible_model");
});

test("router: over the budget it asks for a decision instead of quietly picking something dearer or worse", () => {
  const r = router.select(catalog, needOf({ prompt: "Close-up of his face", seconds: 5, shot: "closeup" }), { budget: 0.2 });
  assert.equal(r.status, "no_eligible_model");
  assert.equal(r.requiresBudgetDecision, true);
  assert.equal(r.fallback.id, "a/cheap");
});

test("router: measured results replace the starting tier, and the same request always gets the same answer", () => {
  const stat = (rate) => ({ shots: 10, completed: 10, judged: 10, successRate: rate, enough: true, tech: { checked: 10, passed: Math.round(rate * 10) }, user: { rated: 0, positive: 0 }, motion: { measured: 0, problems: 0 }, consistency: { judged: 10, problems: Math.round((1 - rate) * 10) } });
  const perf = { "a/cheap": { ...stat(0.9), tasks: { closeup: stat(0.9) } } };
  const need = needOf({ prompt: "Close-up of his face", seconds: 5, shot: "closeup" });
  const r = router.select(catalog, need, { perf });
  assert.equal(r.model, "a/cheap"); assert.equal(r.source, "measured"); assert.ok(r.quality >= 70);
  assert.deepEqual(router.select(catalog, need, { perf }), r);
  assert.equal(router.qualityFor(catalog["a/mid"], need, null).source, "unverified");
});

test("router: a film is planned scene by scene, with the most it may spend and the premium price beside it", () => {
  const p = router.planScenes(catalog, { scenes: [{ prompt: "A street", seconds: 5, shot: "establishing" }, { prompt: "Close-up of her face", seconds: 5, shot: "closeup" }] });
  assert.deepEqual(p.scenes.map((s) => s.model), ["a/cheap", "a/mid"]);
  assert.equal(p.expected, 0.55); assert.equal(p.max, 0.95, "one remake of the dearest shot for every four shots");
  assert.ok(p.premium > p.expected); assert.equal(p.needsDecision, false);
});

test("director: with no budget a story is not put on the dearest model for every scene", () => {
  const cat = { ...catalog }; delete cat["a/noprice"];
  const req = { page: "story", scenes: [0, 1, 2, 3].map((i) => ({ prompt: i ? "The street at dusk" : "Close-up of her face", seconds: 5, shot: i ? "wide" : "closeup", key: i === 0 })) };
  const plan = director.rulesStory(req, director.candidates(cat, req));
  assert.ok(plan.scenes.some((s) => s.model !== "a/top"), "filler scenes go to a cheaper model");
  assert.match(plan.reason, /No budget given/);
  assert.ok(plan.scenes.every((s) => s.duration >= 5), "no scene is cut short");
});
