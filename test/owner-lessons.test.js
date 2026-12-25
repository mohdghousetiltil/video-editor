// The lessons from the Cetaphil shot-by-shot test (25 Dec 2026): the mood follows the voice-over line, a short shot keeps one
// action, a product shot shows what its line says, and the owner's lessons reach Intelligence once.
const test = require("node:test");
const assert = require("node:assert");
const os = require("os"), path = require("path"), fs = require("fs");
const director = require("../lib/ugc/director");
const { createAgentLearning } = require("../lib/intelligence/agent-learning");

test("mood: a problem line never smiles, a call to action is warm, a result is relieved", () => {
  assert.match(director.moodFor("Face feels tight after washing."), /never smiles/);
  assert.match(director.moodFor("Get it now, link below."), /warm and friendly/);
  assert.match(director.moodFor("My skin feels so soft now."), /relieved/);
  assert.equal(director.moodFor(""), "");
});

test("one action: a 3 s shot keeps its first step, a 6 s shot two, a single step is unchanged", () => {
  const wash = "Creator massages foam onto damp face rinses water and pats dry with towel";
  assert.equal(director.fitAction(wash, 3), "Creator massages foam onto damp face (one unhurried action for the whole clip)");
  assert.match(director.fitAction(wash, 6), /^Creator massages foam onto damp face rinses water \(one/);
  assert.equal(director.fitAction("Creator holds the bottle by the mirror", 3), "Creator holds the bottle by the mirror");
});

test("shot prompts: the mood and the trimmed action reach the person's shot; a product shot shows what its line says", () => {
  const person = director.shotPrompt({ tpl: 2, type: "broll", duration: 3, speech: "none", narration: "Face feels tight after washing.", movement: "She massages foam onto her face, rinses and pats dry" },
    { profile: {}, product: { name: "Cleanser" }, hasPerson: true });
  assert.match(person, /never smiles/);
  assert.doesNotMatch(person, /rinses/);
  const product = director.shotPrompt({ type: "closeup", duration: 3, speech: "none", narration: "The cleanser pumps clear gel.", movement: "a slow orbit" },
    { profile: {}, product: { name: "Cleanser" }, hasPerson: false });
  assert.match(product, /Show what the voice-over says/);
  const plain = director.shotPrompt({ type: "closeup", duration: 3, speech: "none", narration: "Made for sensitive skin.", movement: "a slow orbit" },
    { profile: {}, product: { name: "Cleanser" }, hasPerson: false });
  assert.doesNotMatch(plain, /Show what the voice-over says/);
});

test("owner lessons: each is taught once, applies at once with its mistake counted, and a retired one stays retired", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "owner-lessons-"));
  const L = createAgentLearning({ dir });
  const all = require("../lib/intelligence/owner-lessons");
  for (const x of all) L.teach(x);
  for (const x of all) L.teach(x);
  assert.equal(L.lessons().length, all.length);
  assert.ok(L.lessons().every((l) => l.status === "active" && l.by === "owner" && l.evidence.length === 1));
  assert.match(L.brief({ agent: "ugc-shots", task: "talking_head" }), /never a smile/);
  const one = L.lessons()[0];
  L.decide(one.id, "retire");
  for (const x of all) L.teach(x);
  assert.equal(L.lessons().find((l) => l.id === one.id).status, "retired");
});
