"use strict";
const test = require("node:test"), assert = require("node:assert");
const sk = require("../lib/agent-skills");
const tools = require("../lib/agent-tools");

const now = Date.now(), day = 864e5;
const history = { list: () => [
  { id: "a", title: "The Dragon's Toast", kind: "story", model: "m1", duration: 20, cost: 1.2, rating: 5, status: "completed", t: now - 3 * day },
  { id: "b", title: "Lighthouse keeper and the cat", kind: "story", model: "m1", duration: 40, cost: 2, rating: 3, status: "completed", t: now - 9 * day },
  { id: "c", title: "Kite on the roof", kind: "short", model: "m2", duration: 12, cost: 0.4, rating: 4, status: "completed", t: now - 20 * day },
  { id: "d", title: "Broken render", kind: "story", model: "m1", duration: 0, cost: 0.2, status: "failed", t: now - 1 * day },
] };

test("title_check rewards specific, curious titles and flags shouting and clutter", () => {
  const good = sk.titleCheck("Nobody knew why the baker stopped at 3 am");
  const bad = sk.titleCheck("AMAZING STORY VIDEO!!! WATCH THIS NOW!!!");
  assert.ok(good.score > bad.score + 25); assert.equal(good.verdict, "strong"); assert.equal(bad.verdict, "weak");
  assert.ok(bad.fixes.some((f) => /CAPS/.test(f))); assert.ok(sk.titleCheck("x".repeat(80)).fixes.some((f) => /Too long/.test(f)));
  assert.ok(sk.titleCheck("").error);
});

test("script_pacing measures words a second and finds a rushed, late or gappy script", () => {
  const ok = sk.scriptPacing("[0-5 s] Maeve's tea shop only opened when the moon rose.\n[5-12 s] She needed one perfect sleep tea, but her fire kept burning every leaf.\n[12-20 s] A tiny dragon sneezed, and the whole village slept.", 20);
  assert.equal(ok.verdict, "good pace"); assert.ok(ok.words_per_second > 1.4 && ok.words_per_second < 2.9);
  const rushed = sk.scriptPacing("[0-2 s] " + "word ".repeat(12) + "\n[2-4 s] " + "go ".repeat(10), 4);
  assert.ok(rushed.fixes.some((f) => /Too fast|rushed/.test(f)));
  const late = sk.scriptPacing("[3-8 s] Starts late here.\n[12-14 s] And a gap before this one", 20);
  assert.ok(late.fixes.some((f) => /late/.test(f))); assert.ok(late.fixes.some((f) => /gap/.test(f)));
  assert.ok(sk.scriptPacing("no times at all").error);
});

test("hashtag_picks counts the tags of saved posts and separates broad from niche", () => {
  const posts = [
    { tags: ["fantasy", "cozy", "storytime"], views: 1000 }, { tags: ["fantasy", "cozy"], views: 3000 }, { tags: ["fantasy", "dragon"], views: 500 },
    { tags: ["fantasy", "cozy", "bakery"], views: 200 }, { tags: ["fantasy"], views: 100 }, { tags: ["Cozy"], views: 100 },
  ];
  const trends = { list: ({ q }) => (q === "none" ? [] : posts) };
  const r = sk.hashtagPicks(trends, "cozy fantasy");
  assert.equal(r.all[0].tag, "#fantasy"); assert.equal(r.all[0].used_in_posts, 5);
  assert.ok(r.broad.some((b) => b.tag === "#cozy")); assert.ok(r.niche.some((n) => n.tag === "#dragon"));
  assert.match(sk.hashtagPicks(trends, "none").error, /No saved posts/);
  assert.match(sk.hashtagPicks({ list: () => [{ tags: [] }] }, "x").error, /no hashtags/);
});

test("credit_forecast turns balance and spend into days left", async () => {
  const spend = { openrouter: async () => ({ balance: 10, day: 0.5, week: 3.5, month: 9 }) };
  const r = await sk.creditForecast(spend);
  assert.equal(r.credits_left, 1000); assert.equal(r.average_per_day_this_week, 50); assert.equal(r.days_left, 20); assert.equal(r.films_30s_at_120_credits, 8); assert.match(r.advice, /Comfortable/);
  const idle = await sk.creditForecast({ openrouter: async () => ({ balance: 5, day: 0, week: 0, month: 0 }) });
  assert.equal(idle.days_left, null);
  const low = await sk.creditForecast({ openrouter: async () => ({ balance: 1, day: 0.5, week: 0, month: 0 }) });
  assert.match(low.advice, /Low/);
  assert.ok((await sk.creditForecast({ openrouter: async () => null })).error);
});

test("my_best groups rated videos and ignores failed ones", () => {
  const r = sk.myBest(history);
  assert.equal(r.finished, 3); assert.equal(r.rated, 3);
  assert.equal(r.by_kind[0].name, "story"); assert.equal(r.by_kind[0].videos, 2);
  assert.equal(r.by_length[0].name, "16-35 s"); assert.equal(r.by_length[0].avg_rating, 5); assert.equal(r.by_model.find((m) => m.name === "m1").videos, 2);
  assert.match(r.note, /rate more/);
  assert.ok(sk.myBest({ list: () => [] }).error);
});

test("already_made finds close titles and clears new ideas", () => {
  const dup = sk.alreadyMade(history, "a dragon who toasts bread");
  assert.equal(dup.already_made, true); assert.equal(dup.matches[0].title, "The Dragon's Toast");
  const same = sk.alreadyMade(history, "The Dragon Toast");
  assert.equal(same.already_made, true); assert.equal(same.matches[0].title, "The Dragon's Toast");
  const fresh = sk.alreadyMade(history, "robot learns to paint");
  assert.equal(fresh.already_made, false); assert.match(fresh.advice, /safe/);
  assert.ok(sk.alreadyMade(history, "the a of").error);
});

test("the Agent runs all six through its tool runner", async () => {
  const names = ["title_check", "script_pacing", "hashtag_picks", "credit_forecast", "my_best", "already_made"];
  for (const n of names) assert.ok(tools.NAMES.has(n), n);
  const d = { history, trends: { list: () => [{ tags: ["a1b", "cozy"], views: 5 }] }, spend: { openrouter: async () => ({ balance: 2, day: 0, week: 0.7, month: 1 }) } };
  assert.ok((await tools.run("title_check", { text: "Why the baker stopped" }, d)).score > 0);
  assert.ok((await tools.run("hashtag_picks", { topic: "cozy" }, d)).all.length);
  assert.equal((await tools.run("credit_forecast", {}, d)).credits_left, 200);
  assert.ok((await tools.run("my_best", {}, d)).finished);
  assert.equal((await tools.run("already_made", { topic: "kite on the roof" }, d)).already_made, true);
  assert.ok((await tools.run("script_pacing", { text: "[0-4 s] One two three four five six." }, d)).seconds);
});
