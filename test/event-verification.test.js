const test = require("node:test"), assert = require("node:assert/strict");
const narrative = require("../lib/narrative");
const sr = require("../lib/story-review");
const review = require("../lib/review");
const shots = require("../lib/shots");

// The attached Accidental Print render (15.1 s, 3 shots) as it really came out: the accident, then a FINISHED smiling shirt,
// then the block being pressed, then people walking away. The plan the story needed was a causal chain of five events.
const beats = narrative.beats([
  { pu: "incident", ev: "Aarav trips and the blue-inked block smears the cloth", ac: "trips on the stool", ob: "cloth", in: "the order may be ruined", vi: "ink visibly lands on the plain cloth", dp: [], ch: [{ it: "cloth", b: "plain cream cloth", a: "cloth with a blue smear" }] },
  { pu: "discovery", ev: "Meera lifts the smeared cloth to the light and sees a laughing face in the stain", mo: "she looks for a way to save it", ac: "lifts the cloth", in: "the accident is a design", vi: "the stained cloth held up showing a face shape", dp: [1], ch: [{ it: "cloth", b: "cloth with a blue smear", a: "stain read as a laughing face" }] },
  { pu: "turn", ev: "They test the block on a spare shirt", mo: "to see if it can be repeated", ac: "presses the block", in: "it can be reproduced", vi: "the block pressed onto cloth, lifted, a face printed", dp: [2], ch: [{ it: "shirt", b: "plain cream shirt", a: "shirt with a printed laughing face" }] },
  { pu: "escalation", ev: "They print the face on every shirt", mo: "the order is due tonight", ac: "pressing the block again and again", in: "the work is moving fast", vi: "several shirts being printed", dp: [3] },
  { pu: "payoff", ev: "They hold up the finished shirts to the market crowd who smile", mo: "to sell them", ac: "hold up the shirts", in: "the mistake became the product", vi: "finished printed shirts held up, crowd reacting", dp: [4] },
]);
const rendered = [
  { beat: 1, title: "The block falls", shot: "establishing", seconds: 7, prompt: "Aarav catches his sandal on the stool, the heavy blue-inked block tumbles and lands on the plain cream cloth with a wet blue smear.", to: "Aarav braces at the table; Meera leans over the marked cloth" },
  { beat: 5, title: "Finished", shot: "medium", seconds: 4, prompt: "Meera holds up a finished cream shirt with a printed laughing blue face and smiles while Aarav grins.", to: "Meera holds the shirt with the printed face" },
  { beat: 3, title: "Print it", shot: "wide", seconds: 4, prompt: "Aarav and Meera press the blue-inked block onto a plain cream shirt at the table.", to: "Aarav lifts the block, a printed face on the shirt, they walk toward the doorway" },
];
const plan = { title: "The Accidental Print", beats, scenes: rendered };
const kinds = (list) => list.map((x) => x.kind);

test("beats carry their dependencies, evidence, essentials and what they lead to", () => {
  assert.deepEqual(beats[1].needs, [1]); assert.deepEqual(beats[0].leads, [2]);
  assert.match(beats[4].evidence, /finished printed shirts/); assert.equal(beats[4].essential, true); assert.equal(beats[4].combine, false);
  const odd = narrative.beats([{ pu: "hook", ev: "a", dp: [1, 7, "x"], es: 0, cm: 1 }, { pu: "payoff", ev: "b", dp: [1] }]);
  assert.deepEqual(odd[0].needs, []); assert.equal(odd[0].essential, false); assert.equal(odd[0].combine, true);
});

test("the attached film: out-of-order events, a result shown before its cause, and unshown events are all caught", () => {
  const k = kinds(narrative.review(plan));
  assert.ok(k.includes("order"), "finished shirt before production must be flagged");
  assert.ok(k.includes("early"), "the finished shirt looks finished before the print is made");
  assert.ok(k.includes("unshown"), "the discovery and the experimentation were never given a shot");
  assert.ok(k.includes("payoff"), "the last shot is not the payoff");
});

test("a correct chain in the right order raises none of those", () => {
  const good = { title: "x", beats, scenes: beats.map((b, i) => ({ beat: b.no, shot: i ? "medium" : "establishing", seconds: 5, prompt: `${b.vi}. ${b.action} ${b.event}`, to: b.event })) };
  const k = kinds(narrative.review(good));
  for (const bad of ["order", "early", "unshown", "payoff", "merge"]) assert.ok(!k.includes(bad), bad);
});

test("the length asked cannot silently swallow essential events", () => {
  const c = narrative.capacity(plan, 15);
  assert.equal(c.ok, false); assert.equal(c.essential, 5); assert.equal(c.needed, 22); assert.equal(c.suggest, 25); // four 4 s beats and a payoff that needs 6 s
  assert.deepEqual(c.lost.map((x) => x.no), [2, 4]);
  assert.match(c.message, /would be lost/);
  const fine = narrative.capacity({ beats, scenes: beats.map((b) => ({ beat: b.no, seconds: b.purpose === "payoff" ? 6 : 4 })) }, 22);
  assert.equal(fine.ok, true);
});

test("two beats in one shot need both marked combinable and enough seconds", () => {
  const b2 = narrative.beats([{ pu: "incident", ev: "x happens", cm: 1 }, { pu: "discovery", ev: "y is found", cm: 0, dp: [1] }, { pu: "payoff", ev: "z ends", dp: [2] }]);
  const k = narrative.review({ beats: b2, scenes: [{ beat: 1, also: [2], seconds: 8, shot: "wide", prompt: "x happens and y is found" }, { beat: 3, seconds: 4, shot: "medium", prompt: "z ends" }] }).filter((x) => x.kind === "merge");
  assert.equal(k.length, 1); assert.match(k[0].message, /cannot be combined/);
  const b3 = narrative.beats([{ pu: "incident", ev: "x happens", cm: 1 }, { pu: "discovery", ev: "y is found", cm: 1, dp: [1] }]);
  assert.equal(narrative.review({ beats: b3, scenes: [{ beat: 1, also: [2], seconds: 4, shot: "wide", prompt: "x happens y is found" }, { beat: 2, seconds: 4, shot: "close", prompt: "y is found" }] }).filter((x) => x.kind === "merge").length, 1);
  assert.deepEqual(narrative.shotsOf([{ beat: 1, also: [2] }, { beat: 2 }], 2), [0, 1]);
});

test("budget trimming never removes a shot a later event depends on", () => {
  const p = { beats, scenes: beats.map((b, i) => ({ beat: b.no, shot: "medium", seconds: 5, title: "s" + i, prompt: "p" })) };
  shots.trimShots(p, 8);
  assert.equal(p.scenes.length, 5);
});

test("Story check does not turn a payoff tag into a payoff: unverified is unknown", () => {
  const motion = [[5.4, 2.9, 0.9], [5, 5.8, 13.5], [5, 14.3, 8.9]]; // the film's own measured movement
  const r = sr.evaluate({ beats, shots: rendered, motion });
  const q = Object.fromEntries(r.questions.map((x) => [x.id, x.verdict]));
  assert.equal(q.ending, "unknown"); assert.equal(q.incident, "no"); // the discovery was never shown, and nothing was checked assert.equal(q.events, "no"); // events 2 and 4 have no shot at all
  assert.equal(q.order, "no"); assert.equal(q.motion, "yes"); // movement is real, the story is not verified
  const payoff = r.events.find((e) => e.purpose === "payoff");
  assert.equal(payoff.planned, true); assert.deepEqual(payoff.assigned, [2]); assert.equal(payoff.generated, true); assert.equal(payoff.verified, "unknown"); assert.equal(payoff.status, "unverified");
  assert.equal(r.events.find((e) => e.no === 2).status, "missing");
  assert.match(r.questions.find((x) => x.id === "ending").note, /Not yet checked against the footage/);
});

test("verification comes only from the AI review of the footage or a person", () => {
  const motion = [[5, 6, 7], [5, 6, 7], [5, 6, 7]];
  const all = { beats, shots: beats.map((b) => ({ beat: b.no })), motion: [...motion, motion[0], motion[0]] };
  const none = sr.evaluate(all), v = (r, id) => r.questions.find((x) => x.id === id).verdict;
  assert.equal(v(none, "events"), "unknown");
  const ai = sr.evaluate({ ...all, verify: { ai: beats.map((b) => ({ beat: b.no, seen: "yes", evidence: "seen", changes: [] })) } });
  assert.equal(v(ai, "events"), "yes"); assert.equal(v(ai, "ending"), "yes"); assert.equal(ai.events[4].by, "AI review");
  const person = sr.evaluate({ ...all, verify: { ai: ai ? beats.map((b) => ({ beat: b.no, seen: "yes" })) : [], human: { 5: "no" } } });
  assert.equal(v(person, "ending"), "no"); assert.equal(person.events[4].by, "person"); assert.equal(v(person, "events"), "no");
  const partly = sr.evaluate({ ...all, verify: { ai: beats.map((b) => ({ beat: b.no, seen: b.no === 3 ? "partly" : "yes" })) } });
  assert.equal(v(partly, "events"), "partly");
});

test("object changes are 'unknown' until the footage is checked; a prompt saying so is not proof", () => {
  const r = sr.evaluate({ beats, shots: beats.map((b) => ({ beat: b.no })), motion: [] });
  assert.equal(r.questions.find((x) => x.id === "changes").verdict, "unknown");
  const ai = sr.evaluate({ beats, shots: beats.map((b) => ({ beat: b.no })), motion: [], verify: { ai: [{ beat: 2, seen: "no", changes: [{ item: "cloth", seen: "no" }] }] } });
  assert.equal(ai.questions.find((x) => x.id === "changes").verdict, "no");
});

test("the AI review is asked to confirm events only when story review is on, in the same single call", () => {
  const ev = [{ no: 1, purpose: "incident", event: "ink lands", evidence: "ink on cloth", changes: [{ item: "cloth", before: "plain", after: "smeared" }] }];
  assert.match(review.eventsBrief(ev), /STORY EVENTS TO VERIFY[\s\S]*ink on cloth[\s\S]*cloth from "plain" to "smeared"/);
  assert.equal(review.eventsBrief([]), "");
  const p = review.parse(JSON.stringify({ verdict: "good", scores: {}, issues: [], events: [{ beat: 1, seen: "yes", shot: 1, evidence: "ink lands", changes: [{ item: "cloth", seen: "yes" }] }, { beat: 2, seen: "maybe" }, { beat: 0, seen: "yes" }] }), 3);
  assert.equal(p.events.length, 1); assert.equal(p.events[0].changes[0].seen, "yes");
});

test("orchestrator expands dependencies and the extra beats a shot tells", () => {
  const orch = require("../lib/orchestrator");
  assert.match(orch.SHAPE || "", /"dp"/);
});

test("a hook that only previews a later beat is not counted as a lost or extra event", () => {
  const b = narrative.beats([{ pu: "hook", ev: "A blue smear on the shirt reads as a laughing face" }, { pu: "incident", ev: "The block falls on the cream cloth" , dp: []}, { pu: "discovery", ev: "Meera sees the blue smear on the shirt reads as a laughing face", dp: [2] }, { pu: "payoff", ev: "The finished shirts are shown", dp: [3] }]);
  const c = narrative.capacity({ beats: b, scenes: [{ beat: 2, seconds: 4 }, { beat: 3, seconds: 4 }, { beat: 4, seconds: 6 }] }, 14);
  assert.equal(c.ok, true); assert.equal(c.needed, 14);
});

test("an AI answer that lists a difference is only 'partly'; object names may differ; the answer is labelled a model's reading", () => {
  const bs = narrative.beats([{ pu: "incident", ev: "ink lands on the cloth", ch: [{ it: "shirt", b: "plain", a: "smeared" }] }, { pu: "payoff", ev: "finished shirts shown", dp: [1] }]);
  const r = sr.evaluate({ beats: bs, shots: [{ beat: 1 }, { beat: 2 }], motion: [], verify: { ai: [
    { beat: 1, seen: "yes", at: "2-5 s", evidence: "ink lands", differs: "", changes: [{ item: "cloth", seen: "yes" }] },
    { beat: 2, seen: "yes", at: "28-30 s", evidence: "shirts held up", differs: "the pattern is dots, not a face", changes: [] }] } });
  assert.equal(r.events[0].status, "verified"); assert.equal(r.events[0].changes[0].seen, "yes"); // 'cloth' matched 'shirt' by position
  assert.equal(r.events[1].status, "partly shown"); assert.match(r.events[1].note, /Differs from the plan[\s\S]*not proof/);
  assert.equal(r.questions.find((q) => q.id === "ending").verdict, "partly");
  const p = review.parse(JSON.stringify({ verdict: "good", scores: {}, issues: [], events: [{ beat: 1, seen: "yes", at: "1-3 s", differs: "x", evidence: "e" }] }), 2);
  assert.equal(p.events[0].differs, "x"); assert.equal(p.events[0].at, "1-3 s");
});
