const test = require("node:test"), assert = require("node:assert");
const md = require("../lib/formats/mapdoc");
const maps = require("../lib/formats/mapdoc-maps");

const lines = ["Nadir Shah left Persia in 1738.", "His army crossed the Khyber Pass.", "Then Delhi fell, and the throne went west."];
const beats = [{ places: [{ name: "Isfahan", lon: 51.7, lat: 32.6 }] }, { places: [{ name: "Khyber", lon: 71, lat: 34 }] }, { places: [{ name: "Delhi", lon: 77.2, lat: 28.6 }] }];

test("map choice: a preset, a typed country list, and an unknown name", () => {
  assert.deepStrictEqual(maps.resolveMap({ preset: "europe" }).bbox, [-12, 45, 34, 66]);
  const m = maps.resolveMap("Egypt and Iran");
  assert.strictEqual(m.name, "Iran, Egypt");
  assert.strictEqual(m.highlight.length, 2);
  assert.ok(m.bbox[0] < 30 && m.bbox[1] > 54 && m.bbox[2] < 27 && m.bbox[3] > 32);
  assert.strictEqual(maps.resolveMap("the silk road").name, "The Silk Road");
  assert.strictEqual(maps.resolveMap("Atlantis"), null);
  assert.strictEqual(maps.resolveMap({ preset: "nope" }), null);
  assert.deepStrictEqual(maps.resolveMap("Egypt and Iran"), maps.resolveMap("Egypt and Iran"), "same words, same map");
});

test("map choice: a plan's map is cleaned and never tiny, flipped or off the globe", () => {
  const m = maps.cleanMap({ name: "<b>x</b>", bbox: [200, 10, 90, -90], highlight: [{ name: "A", lon: 5, lat: 5, radius: 99 }, { lon: "x", lat: 1 }] });
  assert.deepStrictEqual(m.bbox, [10, 180, -80, 80]);
  assert.ok(!m.name.includes("<"));
  assert.deepStrictEqual(m.highlight.map((h) => h.radius), [8]);
  assert.ok(maps.cleanMap({ bbox: [10, 10, 5, 5] }).bbox[1] - 10 >= 3);
  assert.strictEqual(maps.cleanMap({ bbox: [1, 2, 3] }), null);
  assert.strictEqual(maps.cleanMap(null), null);
});

test("zoom: the first scene and any far jump zoom in; the model may ask for a close-up; junk falls back", () => {
  const p = md.cleanPlan({ beats: [beats[0], { ...beats[1], zoom: "close" }, { ...beats[2], zoom: "sideways" }] }, { title: "T", lines });
  assert.deepStrictEqual(p.beats.map((b) => b.zoom), ["in", "close", "in"]);
  const near = md.cleanPlan({ beats: [beats[0], { places: [{ name: "Near", lon: 52, lat: 33 }] }, { places: [{ name: "Near2", lon: 52.5, lat: 33 }] }] }, { title: "T", lines });
  assert.deepStrictEqual(near.beats.map((b) => b.zoom), ["in", "none", "none"]);
  for (const z of md.ZOOMS) assert.ok(md.ZOOMS.includes(z));
});

test("characters: the planner picks each avatar; only known ones reach the renderer", () => {
  const p = md.cleanPlan({ beats: [{ ...beats[0], figures: [{ art: "emperor", label: "Nadir Shah", word: "Nadir" }, { art: "queen", label: "A" }, { art: "photo-of-someone", label: "B" }] }, beats[1], beats[2]] }, { title: "T", lines });
  assert.deepStrictEqual(p.beats[0].figures.map((f) => f.art), ["emperor", "queen"], "at most two, unknown avatars dropped");
  assert.strictEqual(p.beats[0].figures[0].label, "Nadir Shah");
  assert.ok(md.PEOPLE.every((n) => md.ART.includes(n)));
  assert.deepStrictEqual(md.cleanPlan(p, { title: "T", lines }), p, "cleaning twice changes nothing");
});

test("characters: the plan prompt lets the planner choose the avatars, and names the chosen map and the zoom words", () => {
  const asked = md.planPrompt({ title: "T", lines, map: maps.resolveMap("Egypt") });
  assert.match(asked.system, /YOU choose the avatar/);
  assert.match(asked.system, /emperor/);
  assert.match(asked.system, /"zoom"/);
  assert.match(asked.system, /Egypt/);
  assert.doesNotMatch(md.planPrompt({ title: "T", lines }).system, /set on this map/);
});

test("terrain: forests, mountains, rivers, deserts and lakes are cleaned, rivers need a path, and the scene zooms in", () => {
  const p = md.cleanPlan({ beats: [
    { ...beats[0], zoom: "none", terrain: [{ kind: "forest", name: "<b>Black Forest</b>", lon: 8, lat: 48, radius: 99 }, { kind: "ocean", lon: 1, lat: 1 }, { kind: "river", name: "Indus", path: [[72, 34], [69, 28]] }, { kind: "river", lon: 3, lat: 3 }, { kind: "lake", lon: 1, lat: 1 }] },
    beats[1], beats[2]] }, { title: "T", lines });
  const t = p.beats[0].terrain;
  assert.deepStrictEqual(t.map((x) => x.kind), ["forest", "river"], "unknown kinds and a river without a path are dropped; at most two");
  assert.strictEqual(t[0].radius, 6);
  assert.ok(!t[0].name.includes("<"));
  assert.deepStrictEqual(t[1].path, [[72, 34], [69, 28]]);
  assert.strictEqual(p.beats[0].zoom, "none", "an explicit zoom is kept");
  const q = md.cleanPlan({ beats: [beats[0], { places: [{ name: "Near", lon: 52, lat: 33 }], terrain: [{ kind: "mountain", lon: 52, lat: 33 }] }, beats[2]] }, { title: "T", lines });
  assert.strictEqual(q.beats[1].zoom, "in", "a scene set among terrain zooms in even when the place is near");
  assert.deepStrictEqual(md.cleanPlan(q, { title: "T", lines }), q);
  assert.match(md.planPrompt({ title: "T", lines }).system, /forest, mountain range, river, desert or lake/);
});

test("a ruler that travels the map is the ruler, not a crown", () => {
  const withKing = md.cleanPlan({ token: "crown", beats: [{ ...beats[0], figures: [{ art: "king", label: "Nadir" }] }, beats[1], beats[2]] }, { title: "T", lines });
  assert.strictEqual(withKing.token, "king");
  assert.strictEqual(md.cleanPlan({ token: "crown", beats }, { title: "T", lines }).token, "crown", "no ruler in the film: the crown stays");
  assert.strictEqual(md.cleanPlan({ token: "gem", beats }, { title: "T", lines }).token, "gem");
  assert.match(md.planPrompt({ title: "T", lines }).system, /Never a crown or throne standing in for a ruler/);
});

test("avatars: each different person gets their own, the same person keeps theirs", () => {
  const p = md.cleanPlan({ beats: [
    { ...beats[0], figures: [{ art: "king", label: "Nadir Shah" }, { art: "king", label: "Muhammad Shah" }] },
    { ...beats[1], figures: [{ art: "king", label: "Nadir Shah" }, { art: "king", label: "Ali Khan" }] },
    { ...beats[2], figures: [{ art: "woman", label: "Meera" }, { art: "woman", label: "Zeenat" }] }] }, { title: "T", lines });
  const arts = p.beats.flatMap((b) => b.figures.map((f) => [f.label, f.art]));
  const byName = Object.fromEntries(arts);
  assert.strictEqual(new Set(Object.values(byName)).size, 5, "five people, five different avatars");
  assert.strictEqual(p.beats[0].figures[0].art, p.beats[1].figures[0].art, "Nadir Shah looks the same in both scenes");
  assert.strictEqual(byName["Nadir Shah"], "king");
  assert.ok(["queen", "woman"].includes(byName.Meera) && ["queen", "woman"].includes(byName.Zeenat), "women stay women");
  assert.ok(md.PEOPLE.includes(byName["Ali Khan"]) && byName["Ali Khan"] !== "narrator");
  assert.deepStrictEqual(md.cleanPlan(p, { title: "T", lines }), p, "cleaning twice changes nothing");
});

test("close-up scenes: the planner can dive into a place; bad kinds, long plans and too many scenes are cleaned", () => {
  const scene = (kind) => ({ kind, place: "Constantinople", plan: [{ text: "Block the bay", word: "chain" }, { text: "Haul the ships", word: "hills" }, { text: "c", word: "" }, { text: "d" }], target: { text: "The chain", word: "chain" } });
  const p = md.cleanPlan({ beats: [{ ...beats[0], scene: scene("port") }, { ...beats[1], scene: scene("camp") }, { ...beats[2], scene: scene("city") }] }, { title: "T", lines });
  assert.strictEqual(p.beats[0].scene.kind, "port");
  assert.strictEqual(p.beats[0].scene.plan.length, 3, "at most three plan steps");
  assert.strictEqual(p.beats[0].zoom, "in", "a scene always starts with a dive");
  assert.strictEqual(p.beats[1].scene.kind, "camp");
  assert.strictEqual(md.cleanPlan({ beats: [{ ...beats[0], scene: scene("moon") }] }, { title: "T", lines }).beats[0].scene, null, "an unknown kind is dropped");
  assert.strictEqual(p.beats[2].scene, null, "no more than half the lines get a close-up");
  assert.strictEqual(md.cleanPlan({ beats }, { title: "T", lines }).beats[0].scene, null, "no scene unless the planner asked for one");
  assert.deepStrictEqual(md.cleanPlan(p, { title: "T", lines }), p, "cleaning twice changes nothing");
  assert.match(md.planPrompt({ title: "T", lines }).system, /Close-up scenes/);
  for (const k of md.SCENES) assert.match(md.planPrompt({ title: "T", lines }).system, new RegExp(k));
});
