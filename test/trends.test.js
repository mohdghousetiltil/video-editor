const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { normalize, itemsOf, num, when, secs } = require("../lib/trends/normalize");
const { rank } = require("../lib/trends/score");
const { createLimiter } = require("../lib/trends/limiter");
const { createTrends } = require("../lib/trends");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "trends-"));
const NOW = Date.UTC(2026, 11, 14, 12);
const tt = (id, plays, extra = {}) => ({ id, desc: "post " + id, author: { unique_id: "maya" }, play_count: plays, digg_count: plays / 10, comment_count: plays / 100, share_count: plays / 200, create_time: NOW / 1000 - 3600 * 10, ...extra });
const fake = (handler) => ({ name: "fake", platforms: ["tiktok", "youtube", "reddit"], configured: () => true, search: handler, transcript: async () => ({ text: "hello there" }) });
const mk = (opts, extra = {}) => createTrends(tmp(), { now: () => NOW, wait: async () => {}, limiter: createLimiter(tmp(), { now: () => NOW, ...extra }), ...opts });

test("normalize reads each platform's own field names and abbreviations", () => {
  const a = normalize("tiktok", tt("1", 5000));
  assert.equal(a.key, "tiktok:1"); assert.equal(a.views, 5000); assert.equal(a.author, "maya"); assert.equal(a.postedAt, NOW - 36e6);
  const y = normalize("youtube", { id: { videoId: "abc" }, snippet: { title: "A film", channelTitle: "Chan", publishedAt: "2026-12-01T00:00:00Z" }, statistics: { viewCount: "1200", likeCount: "30" }, contentDetails: { duration: "PT1M2S" } });
  assert.equal(y.id, "abc"); assert.equal(y.title, "A film"); assert.equal(y.views, 1200); assert.equal(y.duration, 62);
  const r = normalize("reddit", { id: "x9", title: "T", subreddit: "videos", ups: 10, num_comments: 2, created_utc: 1765000000, permalink: "https://r/x9" });
  assert.equal(r.likes, 10); assert.equal(r.comments, 2); assert.equal(r.url, "https://r/x9");
  assert.equal(normalize("tiktok", { desc: "no id or link" }), null);
  assert.equal(normalize("tiktok", null), null);
});

test("numbers, dates and durations in every format", () => {
  assert.equal(num("1.2M views"), 1200000); assert.equal(num("3,400"), 3400); assert.equal(num("12k"), 12000); assert.equal(num(null), 0); assert.equal(num("n/a"), 0);
  assert.equal(when(1765000000), 1765000000000); assert.equal(when(1765000000000), 1765000000000); assert.equal(when("junk"), null);
  assert.equal(secs("1:02"), 62); assert.equal(secs("1:01:01"), 3661); assert.equal(secs("PT45S"), 45); assert.equal(secs(null), null);
});

test("itemsOf finds the list wherever the provider put it", () => {
  assert.deepEqual(itemsOf([{ a: 1 }, 5]), [{ a: 1 }]); assert.deepEqual(itemsOf({ items: [{ b: 2 }] }), [{ b: 2 }]); assert.deepEqual(itemsOf({ data: { videos: [{ c: 3 }] } }), [{ c: 3 }]);
  assert.deepEqual(itemsOf({ nothing: 1 }), []); assert.deepEqual(itemsOf("x"), []);
});

test("score: faster and more engaging posts rank higher, per platform, 0-100", () => {
  const a = normalize("tiktok", tt("a", 1000)), b = normalize("tiktok", tt("b", 900000)), c = normalize("youtube", { id: "y", title: "t", statistics: { viewCount: 10 } });
  rank([a, b, c], NOW);
  assert.ok(b.score > a.score); assert.equal(b.score, 100); assert.equal(a.score, 0); assert.equal(c.score, 50);
});

test("limiter holds the hourly and daily budget and says how long to wait", () => {
  let t = NOW; const l = createLimiter(tmp(), { hour: 2, day: 3, now: () => t });
  assert.ok(l.take()); assert.ok(l.take()); assert.equal(l.take(), false); assert.ok(l.waitMs() > 0);
  t += 36e5 + 1; assert.ok(l.take()); assert.equal(l.take(), false); assert.ok(l.waitMs() > 36e5); // the day budget now binds
  assert.deepEqual(l.usage(), { hour: 1, day: 3, hourLimit: 2, dayLimit: 3 });
});

test("a run collects, dedupes across runs and keeps going when one call fails", async () => {
  let n = 0;
  const tr = mk({ providers: [fake(async ({ query }) => { n++; if (query === "viral product review") throw Object.assign(new Error("bad request"), { status: 400 }); return { items: [tt("1", 5000), tt("2", 90000), tt("2", 90000)] }; })] });
  tr.setConfig({ niches: [{ name: "stories", platforms: ["tiktok"], queries: ["a", "viral product review", "b"] }] });
  const run = tr.start(); await tr.idle();
  assert.equal(run.status, "done"); assert.equal(run.ok, 2); assert.equal(run.failed, 1); assert.equal(run.errors[0].error.includes("bad request"), true);
  assert.equal(tr.list().length, 2); // ids 1 and 2, duplicates merged
  assert.equal(tr.list()[0].id, "2");
  tr.start(); await tr.idle();
  assert.equal(tr.list().length, 2); // a second run adds nothing new
  assert.deepEqual(tr.list({ niche: "none" }), []);
});

test("rate-limit answers are retried, other client errors are not", async () => {
  let calls = 0;
  const tr = mk({ providers: [fake(async () => { calls++; if (calls < 3) throw Object.assign(new Error("slow down"), { status: 429, retryAfter: 1 }); return [tt("9", 100)]; })] });
  tr.setConfig({ niches: [{ name: "x", platforms: ["tiktok"], queries: ["q"] }] });
  const run = tr.start(); await tr.idle();
  assert.equal(calls, 3); assert.equal(run.ok, 1); assert.equal(run.failed, 0);
});

test("a spent budget ends the run as partial and keeps what it got", async () => {
  const tr = mk({ providers: [fake(async ({ query }) => [tt(query, 1000)])] }, { hour: 2, day: 2 });
  tr.setConfig({ niches: [{ name: "x", platforms: ["tiktok"], queries: ["a", "b", "c", "d"] }] });
  const run = tr.start(); await tr.idle();
  assert.equal(run.status, "partial"); assert.equal(run.stopped, "budget"); assert.equal(run.ok, 2); assert.equal(tr.list().length, 2);
});

test("with no key the run stops at once and says so", async () => {
  const tr = mk({ providers: [{ ...fake(async () => { throw Object.assign(new Error("MONID_API_KEY is not set"), { code: "NO_KEY" }); }) }] });
  tr.setConfig({ niches: [{ name: "x", platforms: ["tiktok"], queries: ["a", "b"] }] });
  const run = tr.start(); await tr.idle();
  assert.equal(run.stopped, "no key"); assert.equal(run.failed, 1); assert.equal(tr.status().providers[0].configured, true);
});

test("only one run at a time", async () => {
  const tr = mk({ providers: [fake(async () => [tt("1", 10)])] });
  const a = tr.start(), b = tr.start(); assert.equal(a.id, b.id); await tr.idle();
});

test("config keeps only valid niches and platforms", () => {
  const tr = mk({ providers: [] });
  const c = tr.setConfig({ niches: [{ name: "ok", platforms: ["tiktok", "myspace"], queries: ["a", " "] }, { name: "", platforms: ["tiktok"], queries: ["a"] }, { name: "none", platforms: [], queries: ["a"] }], perQuery: 999 });
  assert.deepEqual(c.niches, [{ name: "ok", platforms: ["tiktok"], queries: ["a"] }]); assert.equal(c.perQuery, 50);
});

test("probe returns the untouched answer next to what the pipeline reads from it", async () => {
  const tr = mk({ providers: [fake(async () => ({ weird: { videos: [tt("p", 7)] } }))] });
  const p = await tr.probe({ platform: "tiktok", query: "x" });
  assert.equal(p.found, 1); assert.equal(p.normalized[0].id, "p"); assert.ok(p.raw.weird);
});

test("the top YouTube posts get a transcript when the budget allows", async () => {
  const yt = (id, v) => ({ id, title: "t" + id, statistics: { viewCount: String(v), likeCount: String(v / 10) }, snippet: { publishedAt: new Date(NOW - 36e5 * 10).toISOString() } });
  const tr = mk({ providers: [fake(async () => [yt("a", 10), yt("b", 1000), yt("c", 900000)])] });
  tr.setConfig({ niches: [{ name: "x", platforms: ["youtube"], queries: ["q"] }] });
  const run = tr.start(); await tr.idle();
  assert.ok(run.transcripts >= 1); assert.equal(tr.list({ platform: "youtube" })[0].transcript, "hello there");
});

const { createMonid } = require("../lib/trends/providers/monid");
const reply = (status, body) => ({ status, text: async () => JSON.stringify(body), headers: { get: () => null } });
const monidWith = (...replies) => { const sent = []; const m = createMonid({ env: { MONID_API_KEY: "k" }, wait: async () => {}, fetchImpl: async (url, o) => { sent.push({ url, o }); return replies.shift(); } }); return { m, sent }; };

test("monid: a sync answer returns its output and sends the documented request", async () => {
  const { m, sent } = monidWith(reply(200, { status: "COMPLETED", providerResponse: { httpStatus: 200 }, output: { items: [{ id: "1" }] } }));
  const out = await m.search({ platform: "tiktok", query: "cats", limit: 99 });
  assert.deepEqual(out, { items: [{ id: "1" }] });
  assert.equal(sent[0].url, "https://api.monid.ai/v1/run");
  assert.equal(sent[0].o.headers.Authorization, "Bearer k");
  assert.deepEqual(JSON.parse(sent[0].o.body), { provider: "sft", endpoint: "/free/tiktok/search", input: { query: "cats", limit: 20 } });
  const y = monidWith(reply(200, { status: "COMPLETED", output: [] })); await y.m.search({ platform: "youtube", query: "x", limit: 99 });
  assert.equal(JSON.parse(y.sent[0].o.body).input.limit, 10); // YouTube allows at most 10 per call
});

test("monid: an async run is polled until it finishes", async () => {
  const { m, sent } = monidWith(reply(202, { runId: "R1", status: "READY" }), reply(200, { status: "RUNNING" }), reply(200, { status: "COMPLETED", output: { items: [{ id: "a" }] } }));
  const out = await m.search({ platform: "youtube", query: "x" });
  assert.deepEqual(out.items, [{ id: "a" }]); assert.equal(sent[1].url, "https://api.monid.ai/v1/runs/R1"); assert.equal(sent[1].o.method, "GET");
});

test("monid: no match is an empty list; provider limits and errors are errors", async () => {
  assert.deepEqual(await monidWith(reply(200, { status: "COMPLETED", providerResponse: { httpStatus: 404 } })).m.search({ platform: "reddit", query: "x" }), { items: [] });
  await assert.rejects(monidWith(reply(200, { status: "COMPLETED", providerResponse: { httpStatus: 429 } })).m.search({ platform: "reddit", query: "x" }), (e) => e.status === 429);
  await assert.rejects(monidWith(reply(200, { status: "BLOCKED", reason: "budget gate" })).m.search({ platform: "reddit", query: "x" }), (e) => e.code === "BLOCKED");
});

test("monid: refused key and empty balance are told apart and stop a run", async () => {
  await assert.rejects(monidWith(reply(401, { code: 401, message: "bad key" })).m.search({ platform: "tiktok", query: "x" }), (e) => e.code === "AUTH");
  await assert.rejects(monidWith(reply(402, { code: 402, message: "no funds" })).m.search({ platform: "tiktok", query: "x" }), (e) => e.code === "BALANCE");
  await assert.rejects(createMonid({ env: {} }).search({ platform: "tiktok", query: "x" }), (e) => e.code === "NO_KEY");
  const tr = mk({ providers: [fake(async () => { throw Object.assign(new Error("no funds"), { code: "BALANCE", status: 402 }); })] });
  tr.setConfig({ niches: [{ name: "x", platforms: ["tiktok"], queries: ["a", "b"] }] });
  const run = tr.start(); await tr.idle(); assert.equal(run.stopped, "no balance"); assert.equal(run.failed, 1);
});

test("monid: the real answer shapes (durationSeconds, postedAt text) normalise", () => {
  const p = normalize("tiktok", { id: "7", url: "https://t/7", author: "maya", text: "caption", likes: 5, comments: 1, shares: 2, views: 100, durationSeconds: 14, postedAt: "2026-12-01T10:00:00Z" });
  assert.equal(p.duration, 14); assert.equal(p.postedAt, Date.parse("2026-12-01T10:00:00Z")); assert.equal(p.title, "caption"); assert.equal(p.author, "maya");
});

test("garbled UTF-8 text is repaired, and good text is left alone", () => {
  const { repair } = require("../lib/trends/normalize");
  const garble = (t) => [...Buffer.from(t, "utf8")].map((b) => String.fromCharCode(b)).join(""); // each byte read as Latin-1 (close enough to Windows-1252 for these)
  assert.equal(repair("didn\u00e2\u20ac\u2122t wait"), "didn\u2019t wait"); // a real sample from the provider
  assert.equal(repair("\u00f0\u0178\u2018\u2018 crown"), "\u{1F451} crown");
  assert.equal(repair("Plain text, caf\u00e9 \u2728 #tag"), "Plain text, caf\u00e9 \u2728 #tag");
  assert.equal(repair("\u00c3 is a letter"), "\u00c3 is a letter");
  assert.equal(normalize("tiktok", { id: "1", text: "Part 2 \u00f0\u0178\u2018\u2018 go", author: { handle: "maya", displayName: "Maya" } }).title, "Part 2 \u{1F451} go");
  assert.equal(normalize("tiktok", { id: "1", text: "x", author: { handle: "maya", displayName: "Maya" } }).author, "maya");
  assert.equal(typeof garble, "function");
});

test("monid: a sync 404 answered at HTTP level is an empty list, not an error", async () => {
  const { m } = monidWith(reply(404, { runId: "R", status: "COMPLETED", output: null, providerResponse: { httpStatus: 404 } }));
  assert.deepEqual(await m.search({ platform: "reddit", query: "x" }), { items: [] });
});
