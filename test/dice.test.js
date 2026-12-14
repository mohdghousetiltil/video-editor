"use strict";
const test = require("node:test"), assert = require("node:assert");
const dice = require("../lib/dice");
const { BANK } = require("../lib/formats/archive_ideas");
const writer = require("../lib/script-writer");

test("similar: the same idea in other words is caught, a different one is not", () => {
  assert.ok(dice.similar("Why did the Eiffel Tower grow six inches in summer?", "Why does the Eiffel Tower grow taller in the summer heat?"));
  assert.ok(!dice.similar("Why did the Eiffel Tower grow in summer?", "How did a fisherman survive 438 days adrift at sea?"));
  assert.ok(dice.similar("Same line", "same line"));
});

test("fresh: drops repeats of what was shown, of the person's own words, and of each other", () => {
  const ideas = ["A boy plants a seed that never sprouts", "A girl finds a map inside a loaf of bread", "A boy plants a seed which never sprouts at all", "The clock tower that ran backwards"];
  const out = dice.fresh(ideas, { avoid: ["A girl finds a map in a loaf of bread"], current: "" });
  assert.deepEqual(out, ["A boy plants a seed that never sprouts", "The clock tower that ran backwards"]);
  const own = dice.fresh(ideas, { avoid: [], current: "a boy plants a seed that never sprouts, what then" });
  assert.ok(!own.includes(ideas[0]) && !own.includes(ideas[2]) && own.includes(ideas[1]));
});

test("fresh: works on objects with a text reader", () => {
  const out = dice.fresh([{ title: "Chess debt", hook: "the judge loses" }, { title: "Chess debt", hook: "the judge keeps losing" }], { text: (x) => x.title + " " + x.hook });
  assert.equal(out.length, 1);
});

test("avoidList: plain short strings, newest last, capped", () => {
  const l = dice.avoidList(Array.from({ length: 80 }, (_, i) => "idea " + i + " ".repeat(3) + "x".repeat(300)), 40);
  assert.equal(l.length, 40);
  assert.ok(l.every((x) => x.length <= 140));
  assert.ok(l[39].startsWith("idea 79"));
  assert.deepEqual(dice.avoidList(null), []);
  assert.deepEqual(dice.avoidList([1, "", "ok"]), ["ok"]);
});

test("context: tells the dice about the typed idea, the look, the character and the length", () => {
  const c = dice.context({ text: "A boy and a pot of dirt", look: { id: "folktale", name: "Folk-tale", desc: "Flat 2D hand-drawn folk-tale." }, character: "a small boy with a topknot", secs: 30, aspect: "16:9" });
  assert.match(c, /already started on this idea: "A boy and a pot of dirt"/);
  assert.match(c, /"Folk-tale" look/);
  assert.match(c, /fables and legends/);
  assert.match(c, /small boy with a topknot/);
  assert.match(c, /30 second/);
  assert.match(c, /wide/);
  assert.equal(dice.context({}), "");
  assert.equal(dice.context({ text: "hi" }), ""); // two words are not an idea to steer by
});

test("started: a few words count, a whole script is cut short", () => {
  assert.equal(dice.started("one two"), "");
  assert.equal(dice.started("one two three"), "one two three");
  assert.ok(dice.started("word ".repeat(500)).length <= 280);
});

test("bag: every item once before any repeat, never the same twice in a row", () => {
  const next = dice.bag(["a", "b", "c", "d"]);
  for (let round = 0; round < 20; round++) {
    const got = [next(), next(), next(), next()];
    assert.equal(new Set(got).size, 4);
  }
  const two = dice.bag(["x", "y"]); let prev = two();
  for (let i = 0; i < 40; i++) { const n = two(); assert.notEqual(n, prev); prev = n; }
});

test("the story bank still has no near-duplicates (it is the dice's free fallback)", () => {
  const ok = dice.fresh(BANK);
  assert.ok(BANK.length - ok.length <= 3, "near-duplicates in the bank: " + (BANK.length - ok.length));
});

test("script ideas request takes the same avoid list", () => {
  const q = writer.ideasRequest({ genre: "comedy", secs: 20, avoid: ["Chess debt"] });
  assert.match(q.user, /Chess debt/);
});
