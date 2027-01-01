// Nova Film Director, Phase 6: production DNA, fusion, the originality check and the memory kinds. Free.
const test = require("node:test");
const assert = require("node:assert");
const DNA = require("../lib/reference/dna");
const F = require("../lib/reference/fusion");
const M = require("../lib/memory-kinds");
const A = require("../lib/reference/analyse");

const analysis = (bounds, dur, audio = true) => ({ facts: { duration: dur, audio }, rhythm: A.rhythm(bounds, dur) });

test("DNA: every field has value, source, evidence and confidence; nothing supported is 'unknown'", () => {
  const d = DNA.build(analysis([1.0, 2.2, 3.1, 4.0], 6));
  assert.strictEqual(d.fields.editing.source, "measured");
  assert.strictEqual(d.fields.editing.value.shots, 5);
  assert.strictEqual(d.fields.hook.value.seconds, 1);
  assert.ok(d.fields.techniques.value.some((t) => t.name === "fast hook"));
  assert.deepStrictEqual(d.fields.camera, { value: null, source: null, evidence: null, confidence: 0 });
  assert.ok(!d.known.includes("camera") && d.known.includes("editing"));
});

test("DNA: heard words are kept word for word, unclear speech is marked, what is seen is 'shown'", () => {
  const d = DNA.build(analysis([2], 8), { transcript: [{ start: 0.2, end: 1.8, text: "Ever wondered why?" }, { start: 3, end: 4, text: "mumble", unclear: true }, { start: 6, end: 7.5, text: "Tap the link." }], vision: { camera: "handheld close-ups" } });
  assert.deepStrictEqual([d.fields.hook.value.line, d.fields.hook.source], ["Ever wondered why?", "heard"]);
  assert.strictEqual(d.fields.message.value, "Tap the link.");
  assert.strictEqual(d.fields.sound.value.unclearLines, 1);
  assert.deepStrictEqual([d.fields.camera.value, d.fields.camera.source], ["handheld close-ups", "shown"]);
  assert.ok(d.fields.techniques.value.some((t) => t.name === "question hook"));
});

test("fusion: needs 3 references; takes what most share, names conflicts, gives reasons, and never claims cause", () => {
  assert.strictEqual(F.fuse([DNA.build(analysis([1], 5))], {}).ok, false);
  const fast = () => DNA.build(analysis([0.8, 1.6, 2.4, 3.2, 4.0, 4.8, 5.6], 7)), slow = DNA.build(analysis([6], 14));
  const out = F.fuse([fast(), fast(), slow], { seconds: 20, objective: "sell the snack" });
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.treatment.pace, "very fast");
  assert.ok(out.conflicts.some((c) => c.about === "pace"));
  assert.ok(out.treatment.techniques.some((t) => t.name === "rapid cutting" && /2 of 3/.test(t.why)));
  assert.ok(!out.treatment.techniques.some((t) => t.name === "long takes"));
  assert.ok(out.reasons.length >= 2);
  assert.match(out.caution, /may be linked/);
  // the brief wins: slow references, a 12 s film
  const s = () => DNA.build(analysis([7], 16));
  const short = F.fuse([s(), s(), s()], { seconds: 12 });
  assert.strictEqual(short.treatment.pace, "moderate");
  assert.ok(short.conflicts.some((c) => /very short/.test(c.what)));
});

test("originality: a copied shot sequence, copied lines, a real creator's face or voice are rejected", () => {
  const seq = [{ type: "closeup", seconds: 2 }, { type: "insert", seconds: 1 }, { type: "wide", seconds: 3 }, { type: "medium", seconds: 2 }];
  const refs = [{ name: "Ref A", shots: [{ type: "wide", seconds: 4 }, ...seq], lines: ["Nobody tells you this about morning coffee, but it changes everything"] }];
  const bad = F.originality({ shots: seq, lines: ["Nobody tells you this about morning coffee and it is great"], people: [{ name: "Sam", creatorOf: "Ref A" }], voices: [{ name: "Sam", clonedFrom: "creator" }] }, refs);
  assert.deepStrictEqual(bad.problems.map((p) => p.kind).sort(), ["face", "lines", "sequence", "voice"]);
  const good = F.originality({ shots: [{ type: "wide", seconds: 3 }, ...seq.slice(0, 2)], lines: ["Your morning, sorted in one sip."], people: [{ name: "Ava" }] }, refs);
  assert.strictEqual(good.ok, true);
});

test("memory kinds: 'always' is a preference, 'this one' stays one-time, a repeat becomes a preference; techniques need evidence and a yes", () => {
  assert.strictEqual(M.kindOf("Always keep my ads under 20 seconds"), "preference");
  assert.strictEqual(M.kindOf("Make this one purple"), "one_time");
  assert.strictEqual(M.kindOf("Use warm colours"), "one_time");
  assert.strictEqual(M.kindOf("Use warm colours", { seen: 2 }), "preference");
  assert.strictEqual(M.techniqueKind({ worked: 5, approved: false }), "experimental");
  assert.strictEqual(M.techniqueKind({ worked: 2, approved: true }), "experimental");
  assert.strictEqual(M.techniqueKind({ worked: 3, approved: true }), "validated");
});

test("remember: a one-time instruction is not saved as a lasting rule", async () => {
  const tools = require("../lib/agent-tools");
  let added = 0; const memory = { add: () => { added++; return { ok: true }; }, list: () => [] };
  const one = await tools.run("remember", { fact: "Make this video purple", section: "rules" }, { memory });
  assert.deepStrictEqual([one.saved, one.kind, added], [false, "one_time", 0]);
  const lasting = await tools.run("remember", { fact: "Never use red in my ads", section: "avoid" }, { memory });
  assert.deepStrictEqual([lasting.saved, added], [true, 1]);
});
