const test = require("node:test"), assert = require("node:assert");
const path = require("path");
const { spawnSync } = require("child_process");
const doc = require("../lib/formats/documentary");

const lines = ["A diver sinks into the dark.", "The ship is Jascon 4, off Nigeria.", "Harrison Okene is a cook aboard.", "Sixty seven hours pass.", "The air pocket holds.", "Then a light appears."];

test("documentary: the renderer only gets a clean plan", () => {
  const p = doc.cleanPlan({
    title: "<b>x</b>".repeat(20), mood: "nope",
    beats: [
      { title: "Descent", kind: "card", card: { type: "map", place: "Gulf" } },                      // beat 1 is always footage
      { title: "Vessel", kind: "card", card: { type: "map", place: "Gulf of Guinea", caption: "Jascon 4", tag: "Nigeria" } },
      { title: "Cook", kind: "card", card: { type: "badge", name: "Harrison Okene", role: "Ship cook" } },
      { title: "Time", kind: "card", card: { type: "clock", number: "6x7", unit: "hours" } },
      { title: "Air", kind: "card", card: { type: "hologram" } },                                     // unknown card: becomes footage
      { title: "Light", kind: "footage" },
    ],
  }, { title: "T", lines });
  assert.strictEqual(p.beats.length, 6);
  assert.ok(p.title.length <= 30 && !p.title.includes("<"));
  assert.strictEqual(p.mood, "mystery");
  assert.strictEqual(p.beats[0].kind, "footage");
  assert.ok(p.beats[0].shot.includes("No text"));
  assert.strictEqual(p.beats[1].card.type, "map");
  assert.strictEqual(p.beats[3].card.number, "67");
  assert.strictEqual(p.beats[4].kind, "footage");
  assert.strictEqual(p.beats[2].shot, null);
  // cleaning twice changes nothing, so a plan the page sends back is the plan that was shown
  assert.deepStrictEqual(doc.cleanPlan(JSON.parse(JSON.stringify(p)), { title: "T", lines }), p);
});

test("documentary: footage is capped and priced before it is asked for", () => {
  const many = Array.from({ length: 14 }, (_, i) => `Sentence number ${i + 1} is here today.`);
  const p = doc.cleanPlan({ beats: many.map((t) => ({ title: t, kind: "footage" })) }, { title: "T", lines: many });
  assert.ok(p.beats.filter((b) => b.kind === "footage").length <= doc.MAX_FOOTAGE);
  const c = doc.footageCost(p);
  assert.strictEqual(c.clips, p.beats.filter((b) => b.kind === "footage").length);
  assert.ok(c.cost > 0 && Math.abs(c.cost - c.seconds * doc.FOOTAGE_RATE) < 0.001);
  assert.ok(doc.clipSeconds("a short line") >= 3 && doc.clipSeconds("word ".repeat(80)) <= 8);
});

test("documentary: every card kind draws a 1920x1080 frame", { skip: !require("../routes/mapdoc").findPython() }, () => {
  const py = require("../routes/mapdoc").findPython();
  const code = `
import sys; sys.path.insert(0, 'assets/archive'); sys.path.insert(0, 'assets/mapdoc')
import core, surfaces, graphics, motion, plan, audio
import doc_cards as D
for c in [{"type":"map","place":"Gulf","caption":"x","tag":"y"},{"type":"badge","name":"A B","role":"C"},{"type":"clock","number":"7","unit":"days"},{"type":"callout","tag":"t"},{"type":"mood","title":"t"}]:
    im = D.card_frame(c, 1.0, 3.0, seed=2)
    assert im.size == (1920, 1080), im.size
print("ok")`;
  const r = spawnSync(py, ["-c", code], { cwd: path.join(__dirname, ".."), encoding: "utf8", timeout: 120000 });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /ok/);
});
