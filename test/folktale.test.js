"use strict";
const test = require("node:test"), assert = require("node:assert");
const ft = require("../lib/formats/folktale");

test("credits: 3 a second up to 10 s, then the jump", () => {
  assert.equal(ft.credits(4), 12);
  assert.equal(ft.credits(8), 24);
  assert.equal(ft.credits(10), 30);
  assert.equal(ft.credits(11), 36);
  assert.equal(ft.credits(12), 42);
});

test("a beat over 10 s is split into two clips, and the split is cheaper", () => {
  assert.deepEqual(ft.splitBeat(12), [8, 4]);
  assert.deepEqual(ft.splitBeat(11), [8, 3]);
  assert.deepEqual(ft.splitBeat(8), [8]);
  assert.ok(ft.credits(8) + ft.credits(4) < ft.credits(12)); // 36 against 42
});

test("an 8 s clip holds four 2 s shots", () => {
  const w = ft.shotWindows(8);
  assert.equal(w.length, 4);
  assert.deepEqual(w.map((x) => [x.from, x.to]), [[0, 2], [2, 4], [4, 6], [6, 8]]);
  assert.equal(ft.shotWindows(3).length, 2);
});

test("shot table cuts on voice line ends and covers the whole voice", () => {
  const T = [];
  for (let i = 0; i < 20; i++) T.push({ text: "line " + i, start: i * 3.1, end: i * 3.1 + 2.9 });
  const total = 62;
  const clips = ft.shotTable(T, total);
  assert.ok(clips.length >= 7 && clips.length <= 11, "clips: " + clips.length);
  assert.ok(clips.every((c) => c.seconds >= 3 && c.seconds <= 10));
  const covered = clips.reduce((a, c) => a + c.seconds, 0);
  assert.ok(Math.abs(covered - total) <= 1.5, "covered " + covered);
  // every clip starts where the last one ended
  for (let i = 1; i < clips.length; i++) assert.ok(Math.abs(clips[i].from - (clips[i - 1].from + clips[i - 1].seconds)) < 0.1);
  assert.equal(ft.sum(clips), clips.reduce((a, c) => a + ft.credits(c.seconds), 0));
});

test("a long unbroken stretch of voice becomes an 8 s clip and a short one", () => {
  const clips = ft.shotTable([{ text: "one long line", start: 0, end: 12 }], 12);
  assert.deepEqual(clips.map((c) => c.seconds), [8, 4]);
});

test("script check follows the recipe", () => {
  const good = ['"Why does he smile at the empty pot?"'].concat(Array.from({ length: 14 }, (_, i) => `The boy walked a little further with a quiet heart, step ${i}.`)).join("\n");
  const g = ft.check(good);
  assert.ok(g.words >= 135 && g.words <= 190, "words " + g.words);
  assert.equal(g.ok, true, g.notes.join(" | "));
  const bad = ft.check("Once upon a time there was a boy.\nHe walked.");
  assert.equal(bad.ok, false);
  assert.ok(bad.notes.some((n) => /once upon/i.test(n)));
  assert.ok(bad.notes.some((n) => /short/.test(n)));
});

test("clip prompt has the six parts, timed shots, sound effects and a ban on music", () => {
  const cast = ft.castBlock([{ name: "The Boy", look: "small thin boy, topknot, indigo tunic" }, { name: "The Emperor", desc: "very old thin man, white mustache" }]);
  assert.match(cast, /^THE BOY: small thin boy/);
  const p = ft.clipPrompt({ seconds: 8, cast, shots: [
    { text: "the emperor holds up a seed", camera: "slow tilt up", sfx: "banners flapping" },
    { text: "a hand drops the seed into the boy's palm", camera: "still close" },
    { text: "the boy waters rows of vegetables" },
    { text: "the boy presses the seed into the pot", sfx: "trickling water" },
  ] });
  assert.match(p, /^Vertical 9:16, 8 seconds, multi shot flat 2D hand-drawn/);
  assert.match(p, /SHOT 1 \(0\.0 to 2\.0s\): the start frame, the emperor holds up a seed\. CAMERA: slow tilt up\./);
  assert.match(p, /SHOT 4 \(6\.0 to 8\.0s\): hard cut to the boy presses/);
  assert.match(p, /AUDIO: 0\.0s banners flapping, 6\.0s trickling water\. No speech, no narration, no singing, no music/);
  assert.match(p, /THE BOY: small thin boy/);
  assert.match(p, /NEGATIVE: no text/);
});

test("still prompt locks the style and asks for no text", () => {
  const p = ft.stillPrompt({ scene: "Low angle from a courtyard.", cast: "THE KIDS: round pink faces" });
  assert.ok(p.startsWith(ft.STYLE));
  assert.match(p, /THE KIDS: round pink faces/);
  assert.match(p, /No text, no letters/);
});

test("mix and captions follow the recipe", () => {
  assert.equal(ft.MIX.lufs, -14);
  assert.equal(ft.MIX.sfx, 0.35);
  assert.equal(ft.CAPTIONS.maxWords, 3);
  assert.equal(ft.CAPTIONS.y["9:16"], 0.8);
});

test("a scene is as long as its shots and never over 10 s", () => {
  const four = "SHOT 1 (0.0 to 2.0s): a. SHOT 2 (2.0 to 4.0s): b. SHOT 3 (4.0 to 6.0s): c. SHOT 4 (6.0 to 8.0s): d.";
  const six = four + " SHOT 5 (8.0 to 10.0s): e. SHOT 6 (10.0 to 12.0s): f.";
  const plan = { scenes: [{ prompt: four, seconds: 15 }, { prompt: six, seconds: 12 }, { prompt: "SHOT 1 (0.0 to 2.0s): a.", seconds: 8 }, { prompt: "no shots", seconds: 7 }] };
  assert.equal(ft.fitSeconds(plan), 3);
  assert.deepEqual(plan.scenes.map((x) => x.seconds), [8, 10, 4, 7]);
});
