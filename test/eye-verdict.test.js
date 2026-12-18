const test = require("node:test");
const assert = require("node:assert");
const { confident, bestFrame } = require("../lib/eye-verdict");

test("open and sure is confident; open but unsure, or sure but shut, is not", () => {
  assert.equal(confident({ openness: 0.9, confidence: 0.9 }), true);
  assert.equal(confident({ openness: 0.95, confidence: 0.4 }), false); // too small or blurred to be sure
  assert.equal(confident({ openness: 0.2, confidence: 0.95 }), false); // clearly shut
  assert.equal(confident({ openness: "x", confidence: 1 }), false);
  assert.equal(confident(null), false);
});

test("the best frame weighs openness by confidence", () => {
  const r = bestFrame([{ frame: 1, openness: 1, confidence: 0.3 }, { frame: 2, openness: 0.85, confidence: 0.9 }, { frame: 3, openness: 0.1, confidence: 1 }], 3);
  assert.equal(r.frame, 2); assert.equal(r.confident, true);
});

test("when no frame is sure, the result is not confident and sunglasses take over", () => {
  const r = bestFrame([{ frame: 1, openness: 0.9, confidence: 0.5 }, { frame: 2, openness: 0.6, confidence: 0.6 }], 2);
  assert.equal(r.confident, false);
});

test("bad frame numbers and an empty list are ignored", () => {
  assert.equal(bestFrame([{ frame: 9, openness: 1, confidence: 1 }, { frame: 0, openness: 1, confidence: 1 }], 3).frame, 0);
  assert.equal(bestFrame(undefined, 3).confident, false);
});

test("the thresholds can be changed", () => {
  assert.equal(confident({ openness: 0.6, confidence: 0.6 }, 0.5, 0.5), true);
});
