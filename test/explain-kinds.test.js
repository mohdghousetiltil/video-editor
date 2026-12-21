// Core's explanation videos come in three kinds, chosen by the agent: Map film, Archive film, or Explainer with charts.
// The app's own endpoints are played by a fake fetch; nothing is called outside and nothing is paid.
const test = require("node:test");
const assert = require("node:assert/strict");
const { run, TOOLS } = require("../lib/agent-tools");

function fake(over = {}) {
  const calls = [], real = global.fetch;
  global.fetch = async (url, o = {}) => {
    const p = String(url).replace(/^https?:\/\/[^/]+/, ""), body = o.body ? JSON.parse(o.body) : null; calls.push({ p, m: o.method, body });
    const j = (s, x) => ({ ok: s < 300, status: s, json: async () => x });
    if (over[p]) return j(...over[p]);
    if (p === "/api/mapdoc" || p === "/api/archive") return j(200, { available: true, voices: ["george", "lily"] });
    if (p === "/api/explainer/script") return j(200, { script: "One. Two. Three.", title: "The Silk Road" });
    if (p === "/api/mapdoc/plan") return j(200, { plan: { title: "Silk", beats: [{ text: "a" }, { text: "b" }, { text: "c" }] }, cost: 0.04 });
    if (p === "/api/archive/plan") return j(200, { plan: { title: "Titanic", beats: [{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }] }, cost: 0.05, pictures: 4, pictureEach: 0.03 });
    if (p === "/api/estudio") return j(200, { available: true, gemini: true });
    if (p === "/api/estudio/plan") return j(200, { ok: true, manifest: { title: "Prices", aspect: "16:9", scenes: [{ dur: 20 }, { dur: 25 }] } });
    if (p === "/api/estudio/estimate") return j(200, { cost: 0.03 });
    return j(404, { error: "nope " + p });
  };
  return { calls, done: () => { global.fetch = real; } };
}
const go = (a) => { const extras = {}; return run("explainer_video", a, { base: "http://x", extras }).then((r) => ({ r, card: extras.explainer })); };

test("the agent must choose a kind, and the three kinds are offered", () => {
  const t = TOOLS.find((x) => x.function.name === "explainer_video").function;
  assert.deepEqual(t.parameters.properties.kind.enum, ["explainer", "map", "archive"]); assert.ok(t.parameters.required.includes("kind"));
});

test("a Map film is researched, planned by the map maker and priced at its voice", async () => {
  const f = fake(), { r, card } = await go({ topic: "The Silk Road", kind: "map", why: "It travels between countries." }); f.done();
  assert.equal(r.kind, "map"); assert.equal(card.kind, "map"); assert.equal(card.cost, 0.04); assert.equal(card.scenes, 3); assert.equal(card.why, "It travels between countries.");
  assert.ok(["george", "lily"].includes(card.voice)); assert.equal(card.state, "ready");
  const s = f.calls.find((c) => c.p === "/api/explainer/script").body; assert.equal(s.look, "map"); assert.equal(s.research, true);
  assert.equal(f.calls.filter((c) => /render/.test(c.p)).length, 0, "nothing is made before the owner taps Make video");
});

test("an Archive film's price includes its pictures", async () => {
  const f = fake(), { card } = await go({ topic: "The Titanic's last night", kind: "archive" }); f.done();
  assert.equal(card.kind, "archive"); assert.equal(+card.cost.toFixed(2), 0.17);
});

test("a story carried by data is an Explainer with charts", async () => {
  const f = fake(), { card } = await go({ topic: "Why prices rise", kind: "explainer" }); f.done();
  assert.equal(card.kind, "explainer"); assert.ok(card.manifest); assert.equal(f.calls.some((c) => /mapdoc|archive/.test(c.p)), false);
});

test("a general story, or no clear kind, is an Archive film", async () => {
  for (const kind of [undefined, "poem"]) { const f = fake(), { card } = await go({ topic: "The last night of the Titanic", kind }); f.done(); assert.equal(card.kind, "archive"); }
});

test("the agent is told the rule: countries map, data explainer, other stories archive", () => {
  const d = TOOLS.find((x) => x.function.name === "explainer_video").function.description;
  assert.match(d, /map .*countries are involved/); assert.match(d, /explainer .*lot of data/); assert.match(d, /archive .*every other story/);
});

test("a server that cannot draw a map film says so and suggests charts", async () => {
  const f = fake({ "/api/mapdoc": [200, { available: false }] }), { r, card } = await go({ topic: "Rome's roads", kind: "map" }); f.done();
  assert.match(r.error, /cannot draw map films.*explainer/); assert.equal(card, undefined);
});
