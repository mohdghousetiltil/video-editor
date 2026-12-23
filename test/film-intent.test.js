// Film mode keeps what the owner asked for: their events and camera directions survive Write and the Director.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const FI = require("../public/film-intent");

const TRAIN = "a 1800 train travelling through snowy mountains\n\ncamera shows a wolf watching the train from the mountain peak then camera zooms to train windows where children are seeing outside of train with amusement.";

test("the three kinds of request", () => {
  assert.equal(FI.kind(TRAIN), "sequence");
  assert.equal(FI.kind("Scene 1: Wide aerial shot of a valley.\nScene 2: The camera tracks a rider."), "screenplay");
  assert.equal(FI.kind("a heartwarming story about a wolf and a steam train"), "idea");
});

test("a script that invents a new story is caught; a faithful one passes", () => {
  const invented = "This steam train is the only warm thing in these frozen mountains.\nHigh on the peak, a hungry wolf watches the glowing windows.\nHe prepares to leap, tracking the roaring engine through the pines.\nBut inside, a boy presses a gingerbread man against the glass.";
  const bad = FI.check(TRAIN, invented);
  assert.equal(bad.ok, false);
  assert.ok(bad.camera, "the camera directions are gone");
  assert.ok(bad.missing.includes("amusement"));
  const kept = "An 1800s steam train cuts through the snowy mountains. (Camera: wide aerial establishing shot)\nHigh on the peak, a wolf watches it pass. (Camera: reveal the wolf on the mountain peak)\nInside, children press to the windows, amused. (Camera: slow zoom to the train windows, close on their delighted faces)";
  assert.deepEqual(FI.check(TRAIN, kept), { kind: "sequence", missing: [], camera: false, ok: true });
  assert.equal(FI.check("a story about friendship", "Anything at all.").ok, true, "a loose idea is free");
});

test("Write asks for a director's script for a sequence, and a story only for an idea", () => {
  const ask = FI.writeAsk(TRAIN, 30);
  assert.match(ask, /film director, not a story writer/);
  assert.match(ask, /Do not invent a plot twist/);
  assert.match(ask, /\(Camera:/);
  assert.ok(ask.includes(TRAIN.trim()));
  assert.match(FI.writeAsk("a story about a lost dog", 30), /hook, one clear turn and a payoff/);
});

test("the Director plans every Film with the intent rules, and the page uses them", () => {
  const route = fs.readFileSync(require.resolve("../routes/story.js"), "utf8");
  assert.match(route, /filmIntent\.RULES/);
  assert.match(route, /'\(Camera: \.\.\.\)' note for a beat, that is binding/);
  const page = fs.readFileSync(require.resolve("../public/story.html"), "utf8");
  assert.match(page, /<script src="\/film-intent\.js"><\/script>/);
  assert.match(page, /FI\.writeAsk\(text,len\)/);
  assert.match(page, /FI\.check\(text,out\)/);
  assert.match(FI.RULES, /no gingerbread man/);
});
