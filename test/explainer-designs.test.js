const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const engine = require("../lib/estudio/engine");
const manifest = require("../lib/estudio/manifest");
const samples = require("../lib/estudio/samples");
const ex = require("../lib/formats/explainer");
const root = path.join(__dirname, "..");

test("Studio has 28 looks, each with a mood, full colours, a known background pattern and a corner shape", () => {
  const ids = Object.keys(engine.THEMES);
  assert.ok(ids.length >= 28);
  for (const id of ids) {
    const th = engine.THEMES[id];
    assert.ok(engine.MOODS[id], id + " has a mood");
    for (const k of ["bg0", "bg1", "glow", "ink", "soft", "muted", "grid", "card", "cardLine", "track", "land", "coast", "sea0", "sea1"]) assert.ok(th[k], `${id}.${k}`);
    assert.equal(th.accents.length, 6, id + " has six accents");
    assert.ok(!th.bg || ["dust", "grid", "dots", "rays", "waves", "rings", "paper"].includes(th.bg), id + " pattern");
    assert.ok(th.round == null || (th.round >= 0 && th.round <= 1.4), id + " corners");
  }
});

test("a film with no look gets one from its title; the director is told every look's mood; the Studio defaults to Auto", () => {
  assert.equal(manifest.pickTheme("How hackers steal passwords"), "terminal");
  assert.equal(manifest.pickTheme("Why the ocean is salty"), "ocean");
  assert.equal(manifest.pickTheme(""), "midnight");
  assert.equal(manifest.pickTheme("A title with no mood words zzzz"), manifest.pickTheme("A title with no mood words zzzz"), "the same film always gets the same look");
  assert.equal(manifest.normalise({ title: "Why the ocean is salty", theme: "auto", scenes: samples.scenes.slice(0, 1) }).manifest.theme, "ocean");
  assert.equal(manifest.normalise({ title: "x", theme: "neon", scenes: samples.scenes.slice(0, 1) }).manifest.theme, "neon", "a chosen look is kept");
  const dir = fs.readFileSync(path.join(root, "lib", "estudio", "director.js"), "utf8");
  assert.match(dir, /Pick "theme" to fit the topic's mood/);
  const page = fs.readFileSync(path.join(root, "public", "estudio.html"), "utf8"), line = page.split("\n").find((l) => l.includes("['auto'].concat(j.themes)"));
  assert.match(line, /\$\('theme'\)\.value = 'auto';/);
  assert.ok(!/\/\/.*opts\(\$\('addType'\)/.test(line) && line.includes("opts($('addType'), j.types)"), "the scene list is still filled on the same line");
});

test("six more scene types: big number, ranking, versus, steps, quote and donut, each checked and with a starter in the editor", () => {
  for (const t of ["stat", "rank", "compare", "steps", "quote", "donut"]) assert.ok(manifest.TYPES.includes(t), t);
  for (const a of ["16:9", "9:16", "1:1"]) { const n = manifest.normalise(samples.sample(a)); assert.ok(n.ok, n.errors.join("; ")); }
  const bad = manifest.normalise({ title: "t", scenes: [
    { type: "stat", data: { title: "a" } }, { type: "rank", data: { title: "b", items: [{ label: "x" }] } },
    { type: "compare", data: { title: "c", left: { label: "L", points: [] }, right: { points: ["p"] } } },
    { type: "steps", data: { title: "d", steps: [{ label: "one" }] } }, { type: "quote", data: { title: "e" } }, { type: "donut", data: { title: "f", items: [{ label: "a", value: 0 }, { label: "b", value: 0 }] } }] });
  assert.equal(bad.ok, false);
  for (const msg of ["Big number: needs a value", "Ranking: needs at least 3", "left side needs 1", "right side needs a label", "Steps: needs at least 2", "Quote: needs the quote", "Donut: all values are zero"]) assert.ok(bad.errors.some((e) => e.includes(msg)), msg);
  const html = fs.readFileSync(path.join(root, "public", "estudio.html"), "utf8");
  for (const t of ["stat", "rank", "compare", "steps", "quote", "donut"]) assert.match(html, new RegExp(`${t}: \\{ type: '${t}'`));
});

test("2.5D explainer: over 40 art styles, one picked from the topic and kept through the plan, the references, the frames and the clips", () => {
  assert.ok(ex.ART_STYLES.length >= 40);
  for (const s of ex.ART_STYLES) { assert.match(s.character, /flat 2D/, s.id + " keeps flat 2D characters"); assert.ok(s.world.length > 40); }
  assert.equal(new Set(ex.ART_STYLES.map((s) => s.id)).size, ex.ART_STYLES.length);
  assert.equal(ex.pickStyle({ title: "How the Titanic sank" }), "ocean");
  assert.equal(ex.pickStyle({ title: "The first Moon landing", category: "history" }), "space");
  assert.equal(ex.pickStyle({ title: "Why inflation happens" }), "vector");
  assert.equal(ex.pickStyle({ title: "zzz" }), ex.pickStyle({ title: "zzz" }), "steady for one film");
  const st = ex.artStyle("ocean");
  assert.ok(ex.planPrompt({ script: "word ".repeat(30), seconds: 30, opts: ex.options({}), effects: [], moods: [], style: "ocean" }).system.includes(st.world));
  assert.ok(ex.referencePrompt("character", ex.character({ name: "Mira", hair: "short" }, 0), "", "chalk").includes(ex.artStyle("chalk").character));
  assert.equal(ex.artStyle("nope").id, "house");
  assert.match(fs.readFileSync(path.join(root, "routes", "explainer.js"), "utf8"), /style: ex\.pickStyle\(\{ title: b\.title, category: b\.category, script \}\)/);
  assert.match(fs.readFileSync(path.join(root, "public", "explainer.js"), "utf8"), /api\('\/ref', \{ kind, item, change, style: X\.plan && X\.plan\.style \}\)/);
});
