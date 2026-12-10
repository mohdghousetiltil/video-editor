const test = require("node:test"), assert = require("node:assert");
const md = require("../lib/formats/mapdoc");

test("map documentary: one beat per sentence, short ones ride along", () => {
  const lines = md.sentences("A diamond changed hands. Why? It left India in 1739. Then it went to London.");
  assert.deepStrictEqual(lines, ["A diamond changed hands. Why?", "It left India in 1739.", "Then it went to London."]);
});

test("map documentary: the renderer only gets a clean plan", () => {
  const lines = ["One line here now.", "Two line here now.", "Three line here now."];
  const p = md.cleanPlan({ title: "<b>x</b>".repeat(20), token: "unicorn", beats: [{ places: [{ name: "Delhi", lon: 77, lat: 999 }], figures: [{ art: "nope" }, { art: "king" }], route: [[1, 2]] }] }, { title: "T", lines });
  assert.strictEqual(p.beats.length, 3);
  assert.strictEqual(p.token, null);
  assert.ok(p.title.length <= 30 && !p.title.includes("<"));
  assert.strictEqual(p.beats[0].places[0].lat, 78);
  assert.deepStrictEqual(p.beats[0].figures.map((f) => f.art), ["king"]);
  assert.strictEqual(p.beats[0].route, null);
  assert.strictEqual(p.beats[2].places[0].name, "Delhi");
  assert.deepStrictEqual(md.cleanPlan(p, { title: "T", lines }), p);
  assert.throws(() => md.cleanPlan({}, { title: "T", lines }), /nothing on the map/);
});

test("map documentary: the script prompt asks for places and keeps the sourced reply shape", () => {
  const ex = require("../lib/formats/explainer");
  const base = ex.scriptPrompt({ idea: "x", seconds: 45, research: true });
  const p = md.scriptPrompt(base, { seconds: 45 });
  assert.match(p.system, /MAP DOCUMENTARY/);
  assert.match(p.system, /about 9 sentences/);
  assert.ok(p.system.endsWith(base.system));
  assert.strictEqual(p.user, base.user);
});
