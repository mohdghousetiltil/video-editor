// Nova Film Director, Phase 2: brief, creative directions, shot specification and the coverage check (lib/film-direction.js). Free.
const test = require("node:test");
const assert = require("node:assert");
const D = require("../lib/film-direction");

test("brief: what is missing is assumed and said, not asked", () => {
  const b = D.brief({ text: "a 30 second luxury watch commercial about precision and ambition" });
  assert.strictEqual(b.kind, "ad");
  assert.strictEqual(b.seconds, 30);
  assert.strictEqual(b.platform, "tiktok");
  assert.strictEqual(b.aspect, "9:16");
  assert.match(b.feeling, /luxury/);
  assert.ok(b.assumptions.some((a) => /Platform not given/.test(a)));
  assert.ok(b.assumptions.length >= 3);
  // one question at most, and only when a wrong guess wastes money: an ad with nothing to show
  assert.deepStrictEqual(b.questions, ["Which product is this for? Paste its link or a photo."]);
  assert.deepStrictEqual(D.brief({ text: "watch ad", link: "https://example.com/watch" }).questions, []);
});

test("brief: what was given is kept", () => {
  const b = D.brief({ kind: "film", seconds: 60, aspect: "16:9", platform: "youtube", audience: "runners", objective: "make them lace up" });
  assert.deepStrictEqual([b.kind, b.seconds, b.aspect, b.platform, b.audience, b.objective], ["film", 60, "16:9", "youtube", "runners", "make them lace up"]);
  assert.deepStrictEqual(b.assumptions, ["Feeling not given: curiosity, then satisfaction."]);
  assert.deepStrictEqual(b.questions, []);
});

test("directions: four scored, one recommended with two alternatives, each with its reason", () => {
  const lux = D.directions(D.brief({ text: "45 second premium watch commercial, timeless precision", link: "x" }));
  assert.strictEqual(lux.recommended.id, "premium");
  assert.strictEqual(lux.alternatives.length, 2);
  assert.ok(lux.all.length === 4 && lux.all.every((d) => d.why));
  const fast = D.directions(D.brief({ text: "12 second viral tiktok hook for a fun snack", link: "x" }));
  assert.strictEqual(fast.recommended.id, "social");
  assert.ok(fast.all.find((d) => d.id === "premium").score < fast.recommended.score);
});

const plan = () => ({
  idea: "An ad for a watch", look: "golden hour",
  beats: [
    { no: 1, purpose: "hook", event: "She checks the time before the race", why: "the race is everything", needs: [], changes: [] },
    { no: 2, purpose: "payoff", event: "She crosses the line as the second hand hits twelve", action: "crosses the finish line", needs: [1], changes: [] },
  ],
  scenes: [
    { scene: 1, shot: "establishing", beat: 1, prompt: "A running track at dawn, a woman in a red jacket stretches", to: "she looks down at her wrist", seconds: 4 },
    { scene: 1, shot: "insert", beat: 1, prompt: "Close on the watch face on her wrist", from: "she looks down at her wrist", to: "the second hand sweeps", seconds: 3 },
    { scene: 1, shot: "tracking", beat: 2, prompt: "She runs the last straight in her red jacket", to: "she crosses the line", seconds: 5, lines: [{ who: "Mia", text: "Now.", feel: "determined" }] },
  ],
});

test("shot spec: purpose, camera, size, lens, start and end, performance, depends, checks, why", () => {
  const p = plan();
  const s = D.spec(p.scenes[2], p, 2);
  assert.match(s.purpose, /^payoff: She crosses the line/);
  assert.strictEqual(s.size, "medium, moving");
  assert.strictEqual(s.camera, "tracking alongside the subject");
  assert.match(s.light, /golden hour/);
  assert.strictEqual(s.start, "the second hand sweeps", "starts where the last shot ended");
  assert.match(s.performance, /Mia: "Now\." \(determined\)/);
  assert.ok(s.depends.includes("shot 2"), "continues the previous shot");
  assert.ok(s.depends.includes("shot 1"), "its beat needs beat 1");
  assert.ok(s.checks.some((c) => /crosses the finish line/.test(c)));
  assert.ok(s.checks.some((c) => /every line is heard/.test(c)));
  assert.match(s.why, /carries us along/);
  assert.match(D.spec(p.scenes[0], p, 0).why, /because the race is everything/);
  const insert = D.spec(p.scenes[1], p, 1);
  assert.ok(insert.checks.some((c) => /real shape and text/.test(c)));
});

test("check: a well-covered plan passes with no notes", () => {
  const r = D.check(plan());
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(D.notes(r), []);
  assert.strictEqual(r.specs.length, 3);
});

test("check: no purpose, a jump cut, a costume change and a missing product insert are all found", () => {
  const p = plan();
  p.scenes[1] = { scene: 1, shot: "establishing", prompt: "", seconds: 3 }; // no beat, no title, no prompt; same framing as shot 1
  p.scenes[2].prompt = "She runs the last straight in her blue jacket";
  const r = D.check(p);
  const kinds = [...r.problems, ...r.coverage].map((x) => x.kind).sort();
  assert.deepStrictEqual(kinds, ["checks", "costume", "framing", "insert", "purpose"]);
  assert.strictEqual(r.ok, false);
  assert.match(D.notes(r).find((n) => /jacket/.test(n)), /red in shot 1 and blue in shot 3/);
});

test("check: a costume change the story asks for is not a fault", () => {
  const p = plan();
  p.scenes[2].prompt = "She runs the last straight in her blue jacket";
  p.beats[1].changes = [{ item: "jacket", before: "red", after: "blue" }];
  assert.ok(!D.check(p).problems.some((x) => x.kind === "costume"));
});

test("check: a conversation needs each speaker's own angle and a reaction", () => {
  const p = { beats: [], scenes: [
    { scene: 1, shot: "wide", title: "two friends at a cafe", prompt: "Two friends at a cafe table", seconds: 4 },
    { scene: 1, shot: "two", title: "she asks", prompt: "both at the table", lines: [{ who: "Ava", text: "Did you get it?" }, { who: "Leo", text: "I did." }], seconds: 4 },
    { scene: 1, shot: "medium", title: "he answers", prompt: "Leo smiles", lines: [{ who: "Leo", text: "Look." }], seconds: 3 },
  ] };
  const kinds = D.check(p).coverage.map((c) => c.kind).sort();
  assert.deepStrictEqual(kinds, ["reaction", "reverse"]);
});

test("check: screen direction — leaving right, the next shot must not enter from the right", () => {
  const p = plan();
  p.scenes[0].to = "she walks off to the right";
  p.scenes[1].from = "she enters from the right";
  assert.ok(D.check(p).problems.some((x) => x.kind === "direction"));
  p.scenes[1].from = "she enters from the left";
  assert.ok(!D.check(p).problems.some((x) => x.kind === "direction"));
});
