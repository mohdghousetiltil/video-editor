// Releases 2 and 3 of the approved Commercial Director integration map: free, no network.
const test = require("node:test");
const assert = require("node:assert");
const director = require("../lib/ugc/director");
const bible = require("../lib/ugc/bible");
const am = require("../lib/ad-maker");

test("three concepts: the writer is asked for emotional, premium and direct-response scripts, and each keeps its why", () => {
  assert.deepEqual(Object.keys(director.CONCEPT_TYPES), ["emotional", "premium", "direct"]);
  const msgs = director.writerMessages(require("../lib/ugc/product").cleanProduct ? require("../lib/ugc/product").cleanProduct({ name: "Glow Serum", features: ["vitamin C"] }) : { name: "Glow Serum", features: ["vitamin C"], specs: [], claims: [], images: [] }, { seconds: 20, format: "hybrid" });
  const sys = (Array.isArray(msgs) ? msgs : msgs.messages || []).map((m) => m.content).join(" ");
  assert.match(sys, /THREE DIFFERENT CONCEPTS/);
  const w = director.parseWriting(JSON.stringify({ scripts: [
    { title: "A", concept_type: "emotional", rationale: "A morning rush every parent knows.", emotion: "relief", complexity: "moderate", lines: [{ role: "opening", shot: "creator", text: "Third school run this week." }] },
    { title: "B", concept_type: "Premium", rationale: "The glass and the gold cap sell themselves.", emotion: "desire", complexity: "involved", lines: [{ role: "opening", shot: "creator", text: "Look at this." }] },
    { title: "C", concept_type: "made-up", lines: [{ role: "opening", shot: "creator", text: "Stop scrolling." }] },
  ] }));
  assert.equal(w.scripts[0].concept.type, "emotional");
  assert.equal(w.scripts[0].concept.rationale, "A morning rush every parent knows.");
  assert.equal(w.scripts[1].concept.type, "premium", "case does not matter");
  assert.equal(w.scripts[2].concept, undefined, "an unknown kind is not invented into one");
});

test("the owner picks a concept by number or kind; an unclear note picks none", () => {
  const scripts = [{ concept: { type: "emotional" } }, { concept: { type: "premium" } }, { concept: { type: "direct" } }];
  assert.equal(am.chosenConcept("2", scripts), 1);
  assert.equal(am.chosenConcept("the third one", scripts), 2);
  assert.equal(am.chosenConcept("go with the premium showcase", scripts), 1);
  assert.equal(am.chosenConcept("direct response please", scripts), 2);
  assert.equal(am.chosenConcept("", scripts), -1);
  assert.equal(am.chosenConcept("hmm not sure", scripts), -1);
  assert.equal(am.chosenConcept("5", scripts), -1);
});

test("selling points and positioning reach the writer as things to show, with claim words taken out", () => {
  assert.match(am.FACTS_PROMPT, /"usps"/); assert.match(am.FACTS_PROMPT, /"positioning"/);
  const notes = am.angleNotes({ name: "Glow Serum", usps: ["instantly brighter skin", "glass dropper"], positioning: "a premium serum at a mid price" });
  assert.match(notes, /WHY THIS ONE/); assert.match(notes, /glass dropper/); assert.match(notes, /WHERE IT SITS/);
  assert.ok(!/instantly/i.test(notes), "a claim word is never handed to the writer");
});

test("brand bible: colours and logo come only from the brand's page, and a dark colour is never the highlight", () => {
  const html = `<meta name="theme-color" content="#ff5a8a"><script type="application/ld+json">{"@type":"Organization","logo":"/img/logo.png"}</script>`;
  const look = bible.brandLook(html, "https://shop.example.com/p/1");
  assert.deepEqual(look.colours, ["#FF5A8A"]);
  assert.equal(look.logo, "https://shop.example.com/img/logo.png");
  assert.deepEqual(bible.brandLook("<html></html>"), { colours: [], logo: "" }, "nothing on the page, nothing invented");
  assert.equal(bible.accentFor({ colours: ["#FF5A8A"] }), "#FF5A8A");
  assert.equal(bible.accentFor({ colours: ["#111111"] }), null, "too dark to carry dark text");
  assert.equal(bible.accentFor({ colours: ["#CCCCCC"] }), null, "grey is not a highlight");
  const kept = bible.mergeBrand({ name: "Glow", colours: ["#00AAFF"], claims: { approved: ["vegan"] } }, { name: "Glow", colours: ["#FF0000"], logo: "https://x.test/l.png", claims: { never: ["cures acne"] } });
  assert.deepEqual(kept.colours, ["#00AAFF"], "the owner's colours are not wiped by a new page read");
  assert.equal(kept.logo, "https://x.test/l.png");
  assert.deepEqual(kept.claims, { approved: ["vegan"], never: ["cures acne"] });
  assert.equal(kept.key, "glow");
});

test("the highlight colour on captions and the price chip follows the brand, else stays the default", () => {
  const fs = require("fs"), src = fs.readFileSync(require.resolve("../lib/ugc/ad-graphics.js"), "utf8");
  assert.match(src, /const HI = \/\^#\[0-9A-F\]\{6\}\$\/i\.test\(accent\) \? accent : "#FFD54A"/);
  assert.equal((src.match(/#FFD54A/g) || []).length, 1, "the default lives in one place");
});

test("world bible: one world per ad, and a change says how far it reaches, with every change numbered", () => {
  const shots = [{ id: "s1", environment: "a bright bathroom, morning", lighting: "soft window light" }, { id: "s2", environment: "a bright bathroom, morning" }, { id: "s3", environment: "a bright bathroom, morning" }];
  const w = bible.worldOf({ shots, look: "natural_daylight" }, {});
  assert.equal(w.place, "a bright bathroom, morning"); assert.equal(w.time, "morning"); assert.equal(w.lighting, "soft window light");
  let b = { world: w, versions: [] };
  let r = bible.applyChange(b, shots, { field: "outfit", value: "a green linen shirt", scope: "rest", shot: "s2" });
  assert.deepEqual(r.shots.map((s) => s.wardrobe || null), [null, "a green linen shirt", "a green linen shirt"]);
  assert.equal(r.bible.versions[0].n, 1); assert.deepEqual(r.bible.versions[0].shots, ["s2", "s3"]);
  r = bible.applyChange(r.bible, r.shots, { field: "lighting", value: "golden evening light", scope: "shot", shot: "s3" });
  assert.equal(r.shots[2].lighting, "golden evening light"); assert.equal(r.shots[0].lighting, "soft window light");
  assert.equal(r.bible.world.lighting, "soft window light", "a one-shot change leaves the world as it was");
  r = bible.applyChange(r.bible, r.shots, { field: "place", value: "a small kitchen", scope: "all" });
  assert.ok(r.shots.every((s) => s.environment === "a small kitchen")); assert.equal(r.bible.world.place, "a small kitchen");
  assert.equal(r.bible.versions.length, 3);
  assert.throws(() => bible.applyChange(b, shots, { field: "dialogue", value: "x" }), /place, light, outfit or props/);
  assert.throws(() => bible.applyChange(b, shots, { field: "outfit", value: "x", scope: "shot", shot: "nope" }), /not in this ad/);
});

test("camera grammar: every shot gets a lens look, angle and focus, and the prompt describes them", () => {
  const plan = director.contract({ shots: [{ type: "talking_head" }, { type: "detail" }, { type: "demo" }] });
  assert.equal(plan.shots[0].lens, "portrait"); assert.equal(plan.shots[1].lens, "macro"); assert.match(plan.shots[1].focus, /shallow depth of field/);
  assert.match(director.cameraLine(plan.shots[1]), /^ Macro look, close and level angle, focus on one detail/);
  assert.equal(director.cameraLine({}), "", "a shot without camera fields adds nothing");
  const kept = director.contract({ shots: [{ type: "detail", lens: "wide" }] });
  assert.equal(kept.shots[0].lens, "wide", "a lens set on purpose is kept");
});
