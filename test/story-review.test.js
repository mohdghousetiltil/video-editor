const test = require("node:test"), assert = require("node:assert/strict");
const sr = require("../lib/story-review");
const narrative = require("../lib/narrative");

const beats = narrative.beats([
  { pu: "hook", ev: "A baker unpacks a plain white cake box", mo: "", ac: "unpacks", ob: "box", in: "a baker and a box", em: "curious", fr: "", nx: "" },
  { pu: "incident", ev: "The printer jams and smears ink over the cloth", ac: "pulls the sheet", ob: "cloth", in: "the cloth is ruined", em: "shock" },
  { pu: "payoff", ev: "She frames the smeared cloth as art", ac: "hangs it", ob: "cloth", in: "it becomes art", em: "pride" },
]);
const shots = [{ beat: 1 }, { beat: 2 }, { beat: 3 }];
const moving = [[5, 6, 7], [4, 5, 6], [3, 4, 5]];
const seenAll = { ai: beats.map((b) => ({ beat: b.no, seen: "yes", evidence: "seen", changes: [] })) };
const ids = (r) => Object.fromEntries(r.questions.map((q) => [q.id, q.verdict]));

test("a film with beats, an incident and movement answers yes once the footage has been verified", () => {
  const unchecked = ids(sr.evaluate({ beats, shots, motion: moving }));
  assert.equal(unchecked.incident, "unknown"); assert.equal(unchecked.ending, "unknown"); // a beat tag is not proof
  const r = sr.evaluate({ beats, shots, motion: moving, verify: seenAll });
  assert.equal(r.state, "done");
  assert.ok(r.questions.length >= 10); assert.ok(r.events.every((e) => e.planned && e.generated && e.verified === "yes"));
  const v = ids(r);
  assert.equal(v.opening, "yes"); assert.equal(v.incident, "yes"); assert.equal(v.advance, "yes");
  assert.equal(v.actions, "yes"); assert.equal(v.motion, "yes"); assert.equal(v.ending, "yes");
  assert.equal(v.continuity, "unknown"); // faces and clothes are never guessed
});

test("a held incident shot is not credited with showing the incident, and a person can say it was not shown", () => {
  const v = ids(sr.evaluate({ beats, shots, motion: [[5, 6, 7], [0.1, 0.2, 0.3], [3, 4, 5]], verify: { human: { 2: "no" } } }));
  assert.equal(v.incident, "no"); assert.equal(v.actions, "partly"); assert.notEqual(v.motion, "yes");
});

test("a film planned without beats is unknown, never a guess", () => {
  const v = ids(sr.evaluate({ beats: [], shots, motion: moving }));
  for (const k of ["opening", "incident", "advance", "ending"]) assert.equal(v[k], "unknown");
  assert.equal(v.actions, "yes");
});

test("an unshown beat and a repeated beat are caught", () => {
  const v = ids(sr.evaluate({ beats, shots: [{ beat: 1 }, { beat: 1 }, { beat: 3 }], motion: moving }));
  assert.notEqual(v.advance, "yes"); // beat 2 never shown, beat 1 repeated
  assert.equal(v.incident, "no");
});

test("ending that is not a payoff is partly, measured jumps lower continuity, repeated pictures lower repeats", () => {
  const r = sr.evaluate({ beats, shots: [{ beat: 1 }, { beat: 3 }, { beat: 2 }], motion: moving, verify: seenAll,
    between: [{ shot: 2, severity: "warning", problem: "sharp jump" }], issues: [{ area: "camera", scene: 2 }] });
  const v = ids(r);
  assert.equal(v.ending, "partly"); assert.equal(v.continuity, "partly"); assert.equal(v.repeats, "no");
});

test("old film: story.mp4 measurements read as moving, with no beats", () => {
  const r = sr.evaluate({ beats: [], shots: [{}, {}, {}], motion: [[5.38, 2.87, 0.92], [4.99, 5.79, 13.48], [4.96, 14.34, 8.91]] });
  assert.equal(ids(r).motion, "yes");
});

test("no shots, and shots whose motion was not measured", () => {
  assert.equal(sr.evaluate({ shots: [] }).state, "unavailable");
  const v = ids(sr.evaluate({ beats, shots, motion: [] }));
  assert.equal(v.actions, "unknown"); assert.equal(v.motion, "unknown");
});

test("movement classes", () => {
  assert.equal(sr.movement([3, 3, 3]), "moving");
  assert.equal(sr.movement([3, 0.2, 3]), "partly");
  assert.equal(sr.movement([0.1, 0.2, 3]), "held");
  assert.equal(sr.movement(null), null);
});
