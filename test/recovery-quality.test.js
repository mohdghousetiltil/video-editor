// Nova Film Director, Phase 3: failure recovery, the Quality Index, the commercial review and live supervision. Free.
const test = require("node:test");
const assert = require("node:assert");
const R = require("../lib/recovery");
const Q = require("../lib/quality-index");
const S = require("../lib/supervisor");

test("recovery: faults fall into one class each, from provider errors or QC's words", () => {
  assert.strictEqual(R.classify({ error: "The request was blocked by our content policy" }), "policy");
  assert.strictEqual(R.classify({ error: "Payment required", status: 402 }), "budget");
  assert.strictEqual(R.classify({ error: "503 Service Unavailable" }), "model");
  assert.strictEqual(R.classify({ qc: "The label on the bottle is misspelled" }), "label");
  assert.strictEqual(R.classify({ qc: "Her face changed: a different woman in shot 4" }), "continuity");
  assert.strictEqual(R.classify({ qc: "The hand melts into the cup" }), "motion");
  assert.strictEqual(R.classify({ qc: "The second line is missing" }), "audio");
  assert.strictEqual(R.classify({ qc: "It doesn't show her opening the box" }), "prompt");
});

test("recovery: a safety refusal stops and never moves to another model; a cap stops too", () => {
  assert.strictEqual(R.next({ cls: "policy" }).action, "stop");
  assert.match(R.next({ cls: "policy" }).why, /never gets round a safety block/);
  assert.strictEqual(R.next({ cls: "budget" }).action, "stop");
});

test("recovery: each attempt is a different fix; free fixes first and outside the limit; then the owner decides", () => {
  let n = R.next({ cls: "motion" });
  assert.deepStrictEqual([n.action, n.fix, n.free], ["fix", "trim", true]);
  n = R.next({ cls: "motion", tried: ["trim"] });
  assert.strictEqual(n.fix, "steadier_move");
  n = R.next({ cls: "motion", tried: ["trim", "steadier_move"], remakes: 1 });
  assert.strictEqual(n.fix, "shorter");
  n = R.next({ cls: "motion", tried: ["trim", "steadier_move", "shorter"], remakes: 2 });
  assert.strictEqual(n.action, "escalate");
  assert.match(n.why, /2 remakes/);
  // a label fault goes to the real product photo, not to a retry of the same thing
  assert.strictEqual(R.next({ cls: "label" }).fix, "real_photo");
  // no contingency left: a paid fix waits for the owner, a free one still runs
  assert.strictEqual(R.next({ cls: "prompt", room: false }).action, "escalate");
  assert.strictEqual(R.next({ cls: "rendering", room: false }).fix, "rejoin");
  // only the failed part is remade
  assert.strictEqual(R.next({ cls: "audio" }).fix, "retime"); // free first
  assert.strictEqual(R.next({ cls: "audio", tried: ["retime"] }).remake, "line");
});

test("recovery: a worse take never replaces a passed one", () => {
  const passed = { id: "a", passed: true, score: 70 }, failed = { id: "b", passed: false, score: 95 }, better = { id: "c", passed: true, score: 80 };
  assert.strictEqual(R.keep(passed, failed).id, "a");
  assert.strictEqual(R.keep(failed, passed).id, "a");
  assert.strictEqual(R.keep(passed, better).id, "c");
  assert.strictEqual(R.keep(better, passed).id, "c");
  assert.strictEqual(R.keep(null, failed).id, "b");
});

test("recovery: every attempt is written down, and one that worked is a lesson candidate", () => {
  assert.deepStrictEqual(R.attempt({ shot: 3, cls: "label", fix: "real_photo", ok: true }), { shot: 3, class: "label", fix: "real_photo", ok: true, lesson: 'label faults: "real_photo" worked' });
  assert.strictEqual(R.attempt({ shot: 3, cls: "label", fix: "real_photo", ok: false }).lesson, null);
});

test("quality index: seven parts add to 100, with their minimums", () => {
  const total = Object.values(Q.PARTS).reduce((a, p) => a + p.max, 0);
  assert.strictEqual(total, 100);
  const good = Q.index({
    technical: { score: 100, parts: ["integrity", "motion", "picture", "repeats", "audio", "transitions", "rendering"].map((key) => ({ key, points: 10, max: 10 })) },
    story: { score: 90 }, camera: { score: 85 }, coverage: { problems: 0, coverage: 0 }, continuity: { faults: 0, shots: 6 },
    pacing: { seconds: 30, asked: 30 }, commercial: [{ answer: "yes" }, { answer: "yes" }, { answer: "unknown" }],
  });
  assert.ok(good.score >= 90, String(good.score));
  assert.strictEqual(good.pass, true);
  assert.strictEqual(good.hold, false);
});

test("quality index: a hard fail overrides any score and holds export", () => {
  const r = Q.index({ story: { score: 100 }, camera: { score: 100 }, hard: ["label"] });
  assert.strictEqual(r.hold, true);
  assert.strictEqual(r.pass, false);
  assert.ok(r.score <= 49);
  assert.deepStrictEqual(r.hard, [{ key: "label", why: "The product's name, label or logo is wrong" }]);
  // a broken file, measured, is a hard fail on its own
  const broken = Q.index({ technical: { score: 20, parts: [{ key: "integrity", points: 0, max: 25 }] } });
  assert.ok(broken.hard.some((h) => h.key === "export"));
});

test("quality index: a part under its minimum fails even with a good total; what nothing measured is said", () => {
  const r = Q.index({ story: { score: 100 }, camera: { score: 100 }, technical: { score: 60, parts: [{ key: "audio", points: 2, max: 15 }, { key: "motion", points: 15, max: 15 }, { key: "picture", points: 15, max: 15 }, { key: "transitions", points: 10, max: 10 }, { key: "rendering", points: 10, max: 10 }] } });
  assert.ok(r.below.includes("audio"));
  assert.strictEqual(r.pass, false);
  assert.ok(r.notes.some((n) => /Commercial effectiveness: nothing measured it/.test(n)));
});

test("commercial review: seven questions, every answer with its evidence; guesses are 'unknown'", () => {
  const a = Q.commercialReview({ productFirstSeen: 1.2, lines: ["Stop scrolling: this serum fixed my skin?", "It helps your skin stay calm all day.", "I use it every day.", "Tap the link to try it."], labelOk: true, productShots: 3 });
  assert.strictEqual(a.length, 7);
  const by = Object.fromEntries(a.map((x) => [x.key, x]));
  assert.deepStrictEqual(["product_early", "hook", "value", "desire", "cta", "accurate"].map((k) => by[k].answer), ["yes", "yes", "yes", "yes", "yes", "yes"]);
  assert.strictEqual(by.audience.answer, "unknown");
  assert.match(by.product_early.evidence, /1\.2 s/);
  const none = Q.commercialReview({});
  assert.ok(none.every((x) => x.answer === "unknown"));
});

test("supervision: continue, fix, hold, pause and stop, in plain words", () => {
  const budget = { totalUsd: 3, spentUsd: 0.5, failedUsd: 0 };
  assert.strictEqual(S.after({ shots: 6, done: [], budget, perShotUsd: 0.5 }, { shot: 1, passed: true }).action, "continue");
  const f = S.after({ shots: 6, done: [], budget, perShotUsd: 0.5 }, { shot: 1, passed: false, qc: "the logo is wrong" });
  assert.deepStrictEqual([f.action, f.cls, f.fix], ["fix", "label", "real_photo"]);
  assert.strictEqual(S.after({ shots: 6, done: [], budget }, { shot: 1, passed: false, hard: ["identity"] }).action, "hold");
  // two shots cost 2.4 of 3: the other four would pass the approved total
  const p = S.after({ shots: 6, done: [{ shot: 1, passed: true }], budget: { totalUsd: 3, spentUsd: 2.4, failedUsd: 0 } }, { shot: 2, passed: true });
  assert.strictEqual(p.action, "pause");
  assert.match(p.why, /720 credits of the 300 approved/);
  assert.strictEqual(S.after({ shots: 6, done: [], budget }, { shot: 1, passed: false, error: "blocked by content policy" }).action, "stop");
  assert.strictEqual(S.progress({ shots: 6, done: [{ passed: true }, { passed: false, hard: ["face"] }], budget }), "1 of 6 shots passed, 50 of 300 credits used, 1 waiting for you to watch.");
});
