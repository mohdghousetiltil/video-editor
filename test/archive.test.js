const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path");
const ar = require("../lib/formats/archive");

test("archive documentary: the vocabulary matches the kit (run assets/archive/vocab.py after changing it)", () => {
  assert.ok(ar.V.worlds.length >= 40 && ar.V.diagrams.length === 20 && ar.V.transitions.length === 24 && ar.V.moves.length === 8);
  const file = path.join(__dirname, "..", "out", "archive-kit", "catalog.json"); // only there after assets/archive/catalog.py has run
  const catalog = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  if (catalog.items) {
    for (const t of ar.V.transitions) assert.ok(catalog.items.transition.includes(t), t);
    for (const w of ar.V.worlds) assert.ok(catalog.items.world.includes(w), w);
  }
});

test("archive documentary: the renderer only gets a clean plan", () => {
  const lines = ["One line here now.", "Two line here now.", "Three line here now."];
  const p = ar.cleanPlan({
    title: "<b>x</b>".repeat(20), world: "unicorn", paper: "mud", mood: "nope",
    beats: [{ title: "T".repeat(80), diagram: "bars", camera: "spin", transition: "explode", date: { text: "29 MAY 1919", word: "x" }, stamp: { text: "FILED", shape: "wat" } },
      { title: "B", diagram: "nope", stamp: { text: "OK", shape: "seal", word: "Two" } }],
  }, { title: "T", lines });
  assert.strictEqual(p.beats.length, 3);
  assert.ok(p.title.length <= 30 && !p.title.includes("<"));
  assert.strictEqual(p.world, "clockwork");
  assert.strictEqual(p.paper, null);
  assert.strictEqual(p.mood, "mystery");
  assert.strictEqual(p.beats[0].title.length, 34);
  assert.ok(ar.V.moves.includes(p.beats[0].camera) && ar.V.transitions.includes(p.beats[0].transition));
  assert.strictEqual(p.beats[0].stamp, null, "the hook plate has no stamp");
  assert.strictEqual(p.beats[1].stamp.shape, "seal");
  assert.ok(p.beats[1].diagram === null || ar.V.diagrams.includes(p.beats[1].diagram));
  assert.ok(p.beats.every((b) => b.date || b.diagram || b.label || b.stamp), "no plate is bare");
  assert.deepStrictEqual(ar.cleanPlan(p, { title: "T", lines }), p, "cleaning twice changes nothing");
});

test("archive documentary: the script prompt keeps the sourced reply shape", () => {
  const ex = require("../lib/formats/explainer");
  const base = ex.scriptPrompt({ idea: "x", seconds: 45, research: true });
  const p = ar.scriptPrompt(base, { seconds: 45 });
  assert.match(p.system, /ARCHIVE DOCUMENTARY/);
  assert.match(p.system, /about 9 sentences/);
  assert.ok(p.system.endsWith(base.system));
  assert.strictEqual(p.user, base.user);
});

test("archive documentary: the plan prompt lists only names the renderer knows", () => {
  const p = ar.planPrompt({ title: "T", lines: ["a", "b", "c"] });
  for (const n of [...ar.V.diagrams, ...ar.V.moves, ...ar.V.transitions]) assert.ok(p.system.includes(n), n);
  assert.match(p.user, /3\. c/);
});

test("archive documentary: Vox map style plans clean, keep maps, ask for pictures", () => {
  const lines = ["One line here now.", "Two line here now.", "Three line here now."];
  const p = ar.cleanPlan({ beats: [{ cutouts: [{ kind: "ship", prompt: "RMS Titanic, side view" }, { kind: "nope" }], map: { places: [{ name: "A", lon: 5, lat: 999 }, { name: "B" }] }, counter: { to: "12" }, circle: { word: "x" } }] }, { title: "T", lines, style: "vox" });
  assert.strictEqual(p.style, "vox");
  assert.strictEqual(p.beats.length, 3);
  assert.deepStrictEqual(p.beats[0].map.places, [{ name: "A", lon: 5, lat: 80 }]);
  assert.strictEqual(p.beats[0].counter.to, 12);
  assert.ok(p.beats.every((b) => b.cutouts.length >= 1 && ar.V.kinds.includes(b.cutouts[0].kind)), "every scene has a main cutout");
  assert.deepStrictEqual(ar.cleanPlan(p, { title: "T", lines, style: "vox" }), p);
  assert.match(ar.planPrompt({ title: "T", lines, style: "vox" }).system, /map/);
});
