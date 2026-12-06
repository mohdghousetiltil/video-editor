const test = require("node:test"), assert = require("node:assert/strict");
const narrative = require("../lib/narrative");
const sr = require("../lib/story-review");
const state = require("../lib/story-state");
const kinds = (list) => list.map((x) => x.kind);

const design = narrative.design({ sh: "a laughing face with two round eyes and a wide curved mouth", co: "deep blue", or: "upright", sz: "palm sized", po: "centre of the chest", dt: "left eye slightly smudged" });
const beats = narrative.beats([
  { pu: "hook", ev: "A blue laughing face glows on a shirt", fb: 1, dp: [] },
  { pu: "situation", ev: "Aarav and Meera prepare cloth in the workshop", dp: [] },
  { pu: "incident", ev: "Aarav trips and the inked block prints on the cloth", dp: [2], cs: ["Aarav walks to the table", "his foot catches the stool", "the stool tips and he grabs the table", "the block slides off the tray", "the block lands face down on the cloth and presses ink in", "he lifts it and a blue mark is left"], vi: "ink lands on cloth" },
  { pu: "discovery", ev: "Meera sees a laughing face in the mark", dp: [3] },
  { pu: "turn", ev: "They decide to repeat it on purpose", dp: [4] },
  { pu: "experiment", ev: "They test the block on a spare shirt", dp: [5] },
  { pu: "production", ev: "They print the face on many shirts", dp: [6] },
  { pu: "payoff", ev: "They display the finished shirts to a crowd", dp: [7], vi: "shirts held up, crowd reacting" },
]);

test("the design is one persistent spec and steps are kept on the beat", () => {
  assert.match(design.text, /laughing face/); assert.match(design.text, /centre of the chest/);
  assert.equal(narrative.design(null), null);
  assert.equal(beats[2].steps.length, 6); assert.equal(beats[0].flashback, true);
  assert.ok(narrative.PURPOSES.includes("experiment") && narrative.PURPOSES.includes("production"));
});

test("seconds a beat needs: payoff 6, a long accident ~9, others 4", () => {
  assert.equal(narrative.needSeconds(beats[7]), 6); assert.equal(narrative.needSeconds(beats[2]), 9); assert.equal(narrative.needSeconds(beats[3]), 4);
});

test("an unmarked preview, a missing return, missing steps, a wrong pattern and a short payoff are all caught", () => {
  const unmarked = narrative.beats([{ pu: "hook", ev: "A blue laughing face glows on a shirt" }, { pu: "incident", ev: "x happens", dp: [] }, { pu: "payoff", ev: "A blue laughing face glows on a shirt", dp: [2] }]);
  let k = kinds(narrative.review({ beats: unmarked, scenes: [{ beat: 1, shot: "wide", seconds: 5, prompt: "a shirt" }, { beat: 2, shot: "medium", seconds: 5, prompt: "x" }, { beat: 3, shot: "wide", seconds: 5, prompt: "y" }] }));
  assert.ok(k.includes("preview"));
  const scenes = [
    { beat: 1, shot: "wide", seconds: 4, prompt: "a blue laughing face glows on a shirt" },
    { beat: 2, shot: "medium", seconds: 4, prompt: "Aarav and Meera prepare cloth" },
    { beat: 3, shot: "medium", seconds: 4, prompt: "the block falls onto the cloth", to: "mark" },
    { beat: 4, shot: "close", seconds: 4, prompt: "the printed pattern of red dots on the cloth" },
    { beat: 5, shot: "medium", seconds: 4, prompt: "they decide" }, { beat: 6, shot: "medium", seconds: 4, prompt: "test" }, { beat: 7, shot: "wide", seconds: 4, prompt: "many shirts" },
    { beat: 8, shot: "wide", seconds: 2, prompt: "the shirts are shown" }];
  k = kinds(narrative.review({ beats, design, scenes }));
  for (const need of ["return", "steps", "contact", "design", "short"]) assert.ok(k.includes(need), need);
});

test("a well-formed plan raises none of the new questions", () => {
  const good = [
    { beat: 1, shot: "wide", seconds: 4, transition: "fade", prompt: "A glowing preview of the blue laughing face with two round eyes and a wide curved mouth, centre of the chest, upright" },
    { beat: 2, shot: "wide", seconds: 4, continues: false, transition: "fade", title: "Earlier that day", prompt: "Earlier that day Aarav and Meera prepare cloth in the workshop" },
    { beat: 3, shot: "medium", seconds: 9, prompt: "Aarav walks to the table, his foot catches the stool, the stool tips and he grabs the table, the block slides off the tray, lands face down onto the cloth pressing ink in and leaves a blue mark afterwards" },
    { beat: 4, shot: "close", seconds: 4, prompt: "Meera inspects the smeared blue laughing face on the cloth" },
    { beat: 5, shot: "medium", seconds: 4, prompt: "they decide to repeat it" }, { beat: 6, shot: "medium", seconds: 4, prompt: "they press the block onto a spare shirt leaving the deep blue laughing face" },
    { beat: 7, shot: "wide", seconds: 4, prompt: "many shirts, each printed with the deep blue laughing face" }, { beat: 8, shot: "wide", seconds: 6, prompt: "they display the finished shirts, each with the deep blue laughing face, to a crowd" }];
  const k = kinds(narrative.review({ beats, design, scenes: good }));
  for (const bad of ["preview", "return", "steps", "contact", "design", "short"]) assert.ok(!k.includes(bad), bad);
});

test("capacity counts the seconds a payoff and a six-step accident need", () => {
  const c = narrative.capacity({ beats, scenes: beats.map((b) => ({ beat: b.no, seconds: 4 })) }, 30);
  assert.equal(c.ok, false); assert.ok(c.short.some((x) => x.purpose === "payoff" && x.needs === 6)); assert.match(c.message, /Too short to be seen/);
});

test("shot state: design words, steps, flash-forward and its return reach the shot prompts", () => {
  const scenes = [{ beat: 1, prompt: "a shirt with a printed face", shot: "wide", seconds: 4, to: "fades" }, { beat: 2, prompt: "workshop", shot: "wide", seconds: 4 }, { beat: 3, prompt: "the block prints the cloth", shot: "medium", seconds: 9 }];
  const n = state.track({ beats, design, scenes }).map((x) => x.note);
  assert.match(n[0], /FLASH-FORWARD/); assert.match(n[0], /printed design is always exactly this/);
  assert.match(n[1], /returns to the earlier moment/);
  assert.match(n[2], /1\) Aarav walks to the table.*6\) he lifts it/);
});

test("the story check keeps the design question unknown until verified, and the chain claims need verified events", () => {
  const scenes = beats.map((b) => ({ beat: b.no, seconds: b.purpose === "payoff" ? 6 : 4 }));
  const ids = (r) => Object.fromEntries(r.questions.map((q) => [q.id, q.verdict]));
  let v = ids(sr.evaluate({ beats, shots: scenes, motion: [], design }));
  for (const id of ["cause", "discovery", "experiment", "design", "presentation"]) assert.equal(v[id], "unknown", id);
  const ai = beats.map((b) => ({ beat: b.no, seen: "yes", evidence: "seen" }));
  v = ids(sr.evaluate({ beats, shots: scenes, motion: [], design, verify: { ai } }));
  assert.equal(v.cause, "yes"); assert.equal(v.discovery, "yes"); assert.equal(v.experiment, "yes"); assert.equal(v.presentation, "yes"); assert.equal(v.design, "unknown");
  v = ids(sr.evaluate({ beats, shots: scenes, motion: [], design, verify: { ai, designHuman: "no" } }));
  assert.equal(v.design, "no");
  v = ids(sr.evaluate({ beats, shots: scenes, motion: [], design, verify: { ai, design: { kept: "yes", evidence: "same face" } } }));
  assert.equal(v.design, "yes");
  // a brief payoff cannot be called presented
  const brief = scenes.map((s) => (s.beat === 8 ? { ...s, seconds: 2 } : s));
  assert.equal(ids(sr.evaluate({ beats, shots: brief, motion: [], design, verify: { ai } })).presentation, "partly");
  // production before the test is flagged even when everything was seen
  const swapped = scenes.map((s) => ({ ...s })); swapped[5].beat = 7; swapped[6].beat = 6;
  assert.equal(ids(sr.evaluate({ beats, shots: swapped, motion: [], design, verify: { ai } })).experiment, "no");
});

test("a film asked to have sound has every shot speak: the check names the silent shots", () => {
  const sc = [{ beat: 1, seconds: 4, lines: [{ who: "A", text: "hi" }] }, { beat: 2, seconds: 4, lines: [] }];
  const bs = narrative.beats([{ pu: "incident", ev: "a" }, { pu: "payoff", ev: "b", dp: [1] }]);
  assert.ok(!kinds(narrative.review({ beats: bs, scenes: sc })).includes("silent"));
  const k = narrative.review({ beats: bs, scenes: sc }, { speakAll: true }).filter((x) => x.kind === "silent");
  assert.equal(k.length, 1); assert.equal(k[0].shot, 2);
});
