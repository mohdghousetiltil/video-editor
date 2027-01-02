// The stronger three.js scene agent (docs/nova-plan-threejs-agent.md): Muse Spark writes the scenes through the text router with Gemini as the
// fallback, the prompt asks for library models and finished materials, K.mat gives those materials, the look scores the shots and the page fixes
// up to twice keeping the best round, and computers export 1080p frames drawn at twice the size. No network and no spending: every model is pretend.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const g3 = require("../lib/guide3d");
const { createTextRouter } = require("../lib/intelligence/text-router");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const GOOD = "const sub = new THREE.Mesh(new THREE.BoxGeometry(1,1,1), K.mat('carpaint', 0xb01020)); scene.add(sub);\nreturn { subject: sub, frame(t) { camera.position.set(4, 2, 4); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix(); } };";
const reply = (code) => "LABELS: a | b | c | d\n```js\n" + code + "\n```";
const json = (o, ok = true, status = ok ? 200 : 503) => ({ ok, status, json: async () => o });

test("the code3d job picks Muse Spark 1.3 first and keeps Gemini 3.5 Flash as the only fallback", () => {
  const p = createTextRouter().pick("code3d");
  assert.equal(p.model, "meta/muse-spark-1.3");
  assert.deepEqual(p.fallbacks, ["google/gemini-3.5-flash"]);
  assert.ok(p.estimate > 0.05 && p.estimate < 0.1, "about seven cents a scene");
});

function route(orFetch, body, router) {
  const logs = [];
  const h = require("../routes/guide3d")({ STORE: fs.mkdtempSync(path.join(os.tmpdir(), "g3a-")), API: "http://fake.invalid", getKey: () => "k", orFetch, orHeaders: () => ({}), send: (res, code, b) => { res.out = { code, body: b }; }, readBody: async () => body, spend: { capBlock: async () => null, log: (...a) => logs.push(a) }, history: null, serveMp4() {}, serveThumb() {}, textRouter: router });
  return { logs, run: async (p) => { const res = {}; await h({ method: "POST", headers: {} }, res, new URL("http://l/api/guide3d/" + p)); return res.out; } };
}

test("a new scene is written by Muse Spark with room to think; the spend names the model that wrote it", async () => {
  const asked = [];
  const orFetch = async (url, o) => { const b = JSON.parse(o.body); asked.push(b); return json({ choices: [{ message: { content: reply(GOOD) }, finish_reason: "stop" }], usage: { cost: 0.07 } }); };
  const r = createTextRouter(), { logs, run } = route(orFetch, { idea: "abstract swirling colours" }, r);
  const out = await run("world");
  assert.equal(out.code, 200);
  assert.equal(asked[0].model, "meta/muse-spark-1.3");
  assert.equal(asked[0].reasoning.effort, "medium"); assert.equal(asked[0].max_tokens, 24000);
  assert.equal(out.body.writer, "meta/muse-spark-1.3");
  assert.deepEqual(logs[0], ["3D guide world", 0.07, "meta/muse-spark-1.3"]);
  assert.equal(r.stats("code3d", "meta/muse-spark-1.3").ok, 1, "the router learns the code was usable");
});

test("Muse Spark down: Gemini writes it; a change by words thinks less", async () => {
  const asked = [];
  const orFetch = async (url, o) => { const b = JSON.parse(o.body); asked.push(b); if (b.model === "meta/muse-spark-1.3") return json({ error: { message: "overloaded" } }, false, 503); return json({ choices: [{ message: { content: reply(GOOD) } }], usage: { cost: 0.03 } }); };
  const { logs, run } = route(orFetch, { idea: "a calm starry night sky", edit: "make it bluer", code: GOOD }, createTextRouter());
  const out = await run("world");
  assert.equal(out.code, 200);
  assert.deepEqual(asked.map((b) => b.model), ["meta/muse-spark-1.3", "google/gemini-3.5-flash"]);
  assert.equal(asked[1].reasoning.effort, "low");
  assert.equal(out.body.writer, "google/gemini-3.5-flash"); assert.equal(logs.length, 1, "the outage cost nothing");
});

test("a safety refusal stops there: no other writer is tried", async () => {
  const asked = [];
  const orFetch = async (url, o) => { asked.push(JSON.parse(o.body).model); return json({ choices: [{ message: { content: "" }, finish_reason: "content_filter" }], usage: { cost: 0.001 } }); };
  const { run } = route(orFetch, { idea: "a quiet lake" }, createTextRouter());
  const out = await run("world");
  assert.equal(out.code, 422); assert.deepEqual(asked, ["meta/muse-spark-1.3"]);
});

test("the prompt asks for library models first and a finished material on every surface, with room for bigger scenes", () => {
  const p = g3.worldPrompt("a fox runs through snowy pines");
  assert.doesNotMatch(p, /built-in geometry only/);
  assert.match(p, /use the ready-made models listed below first/);
  assert.match(p, /K\.mat\(kind, colorHex\)/); assert.match(p, /under 16000 characters/);
  assert.match(p, /may be shown as the finished film/);
  const big = GOOD.replace("scene.add(sub);", "scene.add(sub);\n" + Array.from({ length: 1100 }, (_, i) => "const q" + i + " = 1;").join("\n"));
  assert.ok(big.length > 14000 && big.length < 24000);
  assert.equal(g3.cleanWorld(reply(big)).error, undefined, "a 20 000 character scene is accepted");
  assert.match(g3.worldEditPrompt("x", big, "make it blue"), /const q1099 = 1;/);
});

test("every material kind the prompt names exists in the kit, and K.mat builds physically based materials", () => {
  const box = read("public/guide3d/box.html");
  const named = g3.worldPrompt("x").match(/kind is one of ([^(]+?) \(neon/)[1].replace(/ or /, ", ").split(/,\s*/).map((x) => x.trim());
  const src = box.slice(box.indexOf("    mat(kind, color) {"), box.indexOf("    // a sea or lake surface"));
  for (const k of named) assert.ok(new RegExp("(^|[\\s{,])'?" + k + "'?: \\[").test(src), "K.mat has " + k);
  assert.match(src, /MeshPhysicalMaterial/); assert.match(src, /clearcoat/); assert.match(src, /transmission/); assert.match(src, /sheen/);
  // run it with a pretend THREE: shared per kind and colour, glass is see-through on a computer and only transparent on a phone
  const made = [];
  class Color { constructor(c) { this.c = c; } clone() { return new Color(this.c); } }
  class MeshPhysicalMaterial { constructor(q) { Object.assign(this, q); made.push(this); } }
  const body = src.replace(/^\s*mat\(kind, color\) \{/, "").replace(/\},\s*$/, "");
  const mk = (tier) => { const self = {}; const f = new Function("T", "self", "phoneTier", "kind", "color", body); return (k, c) => f({ Color, MeshPhysicalMaterial }, self, tier, k, c); };
  const desk = mk("desktop");
  const a = desk("carpaint", 0xb01020), b = desk("carpaint", 0xb01020), c = desk("carpaint", 0x2040ff);
  assert.equal(a, b); assert.notEqual(a, c); assert.equal(a.clearcoat, 1);
  assert.equal(desk("glass").transmission, 1); assert.equal(desk("neon", 0xff00ff).emissiveIntensity, 3);
  assert.equal(desk("no-such-kind").name, "plastic", "an unknown kind falls back to plastic");
  const phone = mk("phone")("glass"); assert.equal(phone.transmission, undefined); assert.equal(phone.transparent, true);
});

test("the look scores the shots, hears the scene's errors, and the rounds keep the better scene", () => {
  assert.match(g3.reviewPrompt("a fox", [], ["TypeError: x is undefined"]), /errors while it ran[\s\S]*TypeError: x is undefined/);
  assert.match(g3.reviewPrompt("a fox", []), /"score":1-10/);
  assert.match(g3.reviewPrompt("a fox", []), /built from plain boxes/);
  const f = (problems, score) => ({ ok: !problems, problems: problems ? Array(problems).fill("fix it") : [], score });
  assert.equal(g3.betterLook(f(0, 6), f(1, 9)), true, "fewer faults wins");
  assert.equal(g3.betterLook(f(1, 8), f(1, 6)), true, "then the higher score");
  assert.equal(g3.betterLook(f(1, 6), f(1, 6)), false, "the same look is not better");
  assert.equal(g3.lookDone(f(0, 8)), true); assert.equal(g3.lookDone(f(0, 7)), false, "no fault but plain: fix again");
  assert.equal(g3.lookDone(f(1, 9)), false); assert.equal(g3.lookDone({ ok: true, problems: [], unchecked: true }), true);
  assert.equal(g3.lookDone({ ok: true, problems: [], score: null }), true, "a look with no score ends it");
  const page = read("public/story-guide.js");
  assert.match(page, /const rounds = cfg\.fixRounds \|\| 2, good = cfg\.goodScore \|\| 8/);
  assert.match(page, /async function useOrRepair\(/); assert.match(page, /p\.step === 'repair'/);
  assert.match(read("routes/guide3d.js"), /fixRounds: g3\.FIX_ROUNDS, goodScore: g3\.GOOD_SCORE/);
});

test("the page's rounds: run the real loop with pretend looks and fixes", async () => {
  const page = read("public/story-guide.js");
  const src = page.slice(page.indexOf("  async function reviewWorld(label, from) {"), page.indexOf("  // a new scene that stops with an error"));
  const run = async (looks) => {
    let n = 0; const shown = [], kept = [], calls = [];
    const env = { cfg: { fixRounds: 2, goodScore: 8 }, guide: { s1: "a", s2: "b" }, world: { for: "idea", code: "v0", secs: 10 } };
    const paid = async (p, body, step) => { calls.push(step); if (p === "/review") return looks[n++]; return { code: "v" + (calls.filter((x) => x === "fix").length) }; };
    const f = new Function("env", "paid", "resumed", "useWorld", "keepWorld", "mkWorld", "curStyle", src.replace(/\bcfg\b/g, "env.cfg").replace(/\bguide\[/g, "env.guide[").replace(/\bworld\b/g, "env.world") + "; return reviewWorld;");
    const rw = f(env, paid, async () => null, async (w) => shown.push(w.code), () => kept.push(env.world.code), (w, forIdea, prev) => ({ for: forIdea, code: w.code, secs: prev.secs }), () => "");
    await rw(() => {});
    return { final: env.world.code, calls, shown };
  };
  const L = (p, s) => ({ ok: !p, problems: p ? Array(p).fill("put the fox in the light") : [], score: s });
  assert.deepEqual((await run([L(0, 9)])).calls, ["look"], "a first look that is happy ends it");
  const two = await run([L(2, 5), L(1, 7), L(0, 9)]);
  assert.deepEqual(two.calls, ["look", "fix", "look", "fix", "look"]); assert.equal(two.final, "v2", "the best and last round is kept");
  const worse = await run([L(1, 6), L(2, 5)]);
  assert.deepEqual(worse.calls, ["look", "fix", "look"]); assert.equal(worse.final, "v0", "a worse fix is dropped and the checking ends");
  assert.equal(worse.shown[worse.shown.length - 1], "v0", "the better scene is back on show");
  const capped = await run([L(1, 4), L(1, 5), L(1, 6)]);
  assert.equal(capped.calls.filter((x) => x === "fix").length, 2, "never more than two fixes"); assert.equal(capped.final, "v2");
});

test("a computer exports the film frames at 1080p, drawn at twice the size; phones and still pictures stay as they were", () => {
  const box = read("public/guide3d/box.html");
  assert.match(box, /hd = !!m\.video && phoneTier === 'desktop', want = hd \? 2 : 1/);
  assert.match(box, /OW = hd \? 1920 : W, OH = hd \? 1080 : H/);
  assert.match(box, /imageSmoothingQuality = 'high'/); assert.match(box, /g\.drawImage\(canvas, 0, 0, OW, OH\)/);
});

test("opening 3D stays light: no valley, no saved scene built until Render, the saved scene's picture shows instead", () => {
  const page = read("public/story-guide.js");
  const start = page.slice(page.indexOf("  async function start() {"), page.indexOf("  // the player is kept for the live 3D view"));
  assert.doesNotMatch(start, /await loadScene\(\)/, "opening does not build the valley");
  assert.match(page, /async function ensureScene\(\) \{\n\s*await loadScene\(\); if \(!scene3d\) return false;/);
  assert.match(page, /else if \(world\) \{ showPoster\(world\); return; \}/, "a saved scene is not rebuilt on opening");
  assert.match(page, /await useWorld\(world\); keepWorld\(\);/, "built on Render, then its picture is saved");
  assert.match(page, /function posterOf\(w\)/); assert.match(page, /c\.width = 480; c\.height = 270/);
  assert.match(page, /breathe = \(\) => new Promise/, "the valley is built a step a frame");
});
