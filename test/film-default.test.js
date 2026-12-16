// The 100-credit film: one model per film, picked by its length.
const { test } = require("node:test");
const assert = require("node:assert");
const { VIDEO, merge } = require("../lib/models");
const director = require("../lib/director");

const catalog = merge(null, null);
const cands = Object.values(catalog).filter((m) => VIDEO[m.id]);
const scenes = (n, seconds, extra = {}) => Array.from({ length: n }, () => ({ title: "s", prompt: "a street", seconds, ...extra }));
const run = (sc, film, more = {}) => {
  const plan = { scenes: sc.map((_, i) => ({ i })), resolution: "720p", pictureFirst: true, connect: true };
  return { plan, out: director.filmDefault(plan, catalog, cands, { page: "story", scenes: sc, film, ...more }) };
};
const only = (plan) => [...new Set(plan.scenes.map((s) => s.model + " " + s.resolution))];

test("25 s: every shot on Seedance 2.0 Mini at 480p, with sound", () => {
  const { plan } = run(scenes(5, 5), { length: 25 });
  assert.deepEqual(only(plan), ["bytedance/seedance-2.0-mini 480p"]);
  assert.equal(plan.policy.videoVoice, true);
  assert.ok(director.costStory(plan, catalog, { scenes: scenes(5, 5) }).video <= 0.85);
});
test("26 s and up: every shot on Grok Lite, silent, no last-frame cuts", () => {
  for (const length of [26, 30, 40, 60]) {
    const { plan } = run(scenes(5, 6), { length });
    assert.deepEqual(only(plan), ["x-ai/grok-imagine-video-1.5-lite 480p"]);
    assert.equal(plan.policy.videoVoice, false);
    assert.equal(plan.connect, false);
  }
});
test("auto length goes by the planned seconds", () => {
  assert.match(run(scenes(5, 5), { length: null }).plan.scenes[0].model, /seedance-2.0-mini/);
  assert.match(run(scenes(5, 7), { length: null }).plan.scenes[0].model, /grok-imagine-video-1.5-lite/);
});
test("shots are trimmed to the length asked, but never below their words or the model's shortest clip", () => {
  assert.equal(run(scenes(5, 6), { length: 25 }).plan.policy.seconds, 25);
  assert.equal(run(scenes(5, 6, { minSeconds: 6 }), { length: 25 }).plan.policy.seconds, 30);
  assert.ok(run(scenes(8, 3), { length: 25 }).plan.scenes.every((s) => s.duration >= 4));
});
test("left alone without the flag, in Hindi mode and for the explainer", () => {
  assert.equal(run(scenes(5, 5), undefined).out, null);
  assert.equal(run(scenes(5, 5), { length: 25 }, { hinglish: true }).out, null);
  assert.equal(run(scenes(5, 5), { length: 25 }, { startPicture: true }).out, null);
});

// the cap on the Story page: the page's own function, with a film that costs `cents` a second
const src = require("fs").readFileSync(__dirname + "/../public/story.html", "utf8");
const fn = src.slice(src.indexOf("async function withinCap"), src.indexOf("async function confirmScenes"));
function page(seconds, fixed, cap = 1, press = "no") {
  const scenes = seconds.map((s) => ({ seconds: s }));
  let asked = null;
  const document = { body: { append() {} }, createElement: () => ({ setAttribute() {}, remove() {}, close() {}, on: {},
    addEventListener(t, f) { this.on[t] = f; },
    showModal() { asked = this.innerHTML; const d = this; queueMicrotask(() => d.on.click({ target: { closest: (q) => q === `[data-${press}]` } })); } }) };
  const make = new Function("scenes", "document", "setTimeout", `let projCap=${cap}; const dur=s=>Math.max(4,s.seconds), speechSecs=()=>0, render=()=>{}, save=()=>{}, $=()=>({value:'45'});
    ${fn}; return { go: (t) => withinCap(t), cap: () => projCap };`);
  const api = make(scenes, document, () => {});
  const total = () => fixed + scenes.reduce((a, s) => a + s.seconds, 0) * 0.04;
  return { api, total, scenes, go: () => api.go(total), asked: () => asked };
}
test("exactly 100 credits goes ahead untouched", async () => {
  const p = page([5, 5, 5, 5, 5], 0);
  assert.equal(await p.go(), true);
  assert.equal(p.asked(), null);
  assert.deepEqual(p.scenes.map((s) => s.seconds), [5, 5, 5, 5, 5]);
});
test("one credit over comes off the longest shot, without asking", async () => {
  const p = page([5, 6, 5, 5, 4], 0.01);
  assert.equal(await p.go(), true);
  assert.equal(p.asked(), null);
  assert.ok(p.total() <= 1);
});
test("well over stops and asks; Cancel changes nothing", async () => {
  const p = page([9, 9, 9, 9, 9], 0);
  assert.equal(await p.go(), false);
  assert.match(p.asked(), /Raise to 180 cr/);
  assert.match(p.asked(), /Shorten to 40 s/);
  assert.equal(p.api.cap(), 1);
  assert.deepEqual(p.scenes.map((s) => s.seconds), [9, 9, 9, 9, 9]);
});
test("Raise lets the film go ahead on the higher cap", async () => {
  const p = page([9, 9, 9, 9, 9], 0, 1, "raise");
  assert.equal(await p.go(), true);
  assert.equal(p.api.cap(), 1.8);
});
