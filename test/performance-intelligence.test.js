// Phase 3: performance intelligence. Posted videos keep their real YouTube numbers on their History record; the choices
// behind them are compared against the owner's usual video, graded by how sure, shared with the agents, drawn on the map,
// and used to judge Nova's advice. No new store.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const perf = require("../lib/intelligence/performance");
const { createHistory } = require("../lib/history");
const { createNovaMemory } = require("../lib/nova-memory");
const { buildNetwork } = require("../lib/intelligence/network");

const DAY = 86400e3, T0 = 1.8e12;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "perf-"));
// a posted video with its numbers: question hooks do well, long videos do badly
const vid = (i, { hook, duration = 20, views, pct }) => ({ id: "v" + i, kind: "ugc", title: "Ad " + i, duration, hook, format: "talking head", shotSecs: 3,
  posts: [{ platform: "youtube", at: T0 + i * DAY, url: "https://youtu.be/abcdefghij" + (i % 10), videoId: "abcdefghij" + (i % 10) }], perf: { youtube: { views, avgPct: pct, at: T0 + 30 * DAY } } });

test("choices are read from the History record: kind, length, format, hook style, shot pace", () => {
  const t = perf.traitsOf({ kind: "ugc", duration: 22, format: "Talking head", hook: "Why does your skin feel tight?", shotSecs: 2 }).map((x) => x.trait + ":" + x.value);
  assert.deepStrictEqual(t, ["kind:ugc", "length:16 to 30 s", "format:talking head", "hook:question", "pace:fast cuts (under 2.5 s a shot)"]);
  assert.strictEqual(perf.hookStyle("3 things nobody tells you"), "number");
});

test("nothing is learnt from fewer than four measured videos, and one video is never shared", () => {
  const few = perf.summarize([vid(1, { hook: "Why?", views: 900, pct: 70 }), vid(2, { hook: "Buy it.", views: 100, pct: 30 })]);
  assert.strictEqual(few.findings.length, 0);
  assert.match(few.note, /4 posted videos/);
  assert.strictEqual(perf.brief(few), "");
});

test("a choice that keeps doing better becomes a medium or high finding that reaches the agents; a weak one does not", () => {
  const rs = [];
  for (let i = 0; i < 6; i++) rs.push(vid(i, { hook: "Why does this happen?", views: 800 + i * 20, pct: 65 }));
  for (let i = 6; i < 10; i++) rs.push(vid(i, { hook: "This is our cleanser.", views: 150, pct: 35, duration: 70 }));
  const sum = perf.summarize(rs);
  const q = sum.findings.find((f) => f.id === "perf-hook-question");
  assert.ok(q && q.better, "question hooks do better");
  assert.strictEqual(q.confidence, "high");
  const long = sum.findings.find((f) => f.trait === "length" && f.value === "over a minute");
  assert.ok(long && !long.better && long.confidence === "medium");
  const brief = perf.brief(sum);
  assert.match(brief, /WHAT PERFORMS ON THEIR CHANNEL/);
  assert.match(brief, /Lean towards a question hook/);
  assert.ok(sum.videos.every((v) => Number.isFinite(v.score)));
});

test("numbers are read a day after posting, at most once a day, and kept on the History record", async () => {
  const D = tmp(), h = createHistory(D); let calls = 0;
  h.put("v1", { kind: "ugc", title: "Ad", posts: [{ platform: "youtube", at: T0, videoId: "abcdefghijk" }] });
  h.put("v2", { kind: "ugc", title: "New", posts: [{ platform: "youtube", at: T0 + 20 * 3600e3, videoId: "bbbbbbbbbbb" }] });
  h.put("v3", { kind: "ugc", title: "TikTok", posts: [{ platform: "tiktok", at: T0 }] });
  const stats = async () => { calls++; return { views: 420, avgPct: 55, hook: 80 }; };
  let r = await perf.refresh({ history: h, stats, now: T0 + 1.5 * DAY });
  assert.strictEqual(r.read, 1);
  assert.strictEqual(h.get("v1").perf.youtube.views, 420);
  assert.ok(!h.get("v2").perf, "under a day old: too new to judge");
  r = await perf.refresh({ history: h, stats, now: T0 + 1.6 * DAY });
  assert.strictEqual(calls, 1, "not read twice in a day");
});

test("Nova's advice is judged by the real numbers of the video it led to", () => {
  const D = tmp(); let t = T0; const mem = createNovaMemory(D, { now: () => t });
  mem.note({ kind: "recommendation", text: "Open the cleanser ad with a question hook about tight skin", confidence: "high" });
  t += 2 * DAY;
  const id = mem.judge({ text: "Cleanser ad question hook tight skin", at: t, good: true, score: 0.8, video: "v1" });
  assert.ok(id);
  const s = mem.score();
  assert.strictEqual(s.judged, 1); assert.strictEqual(s.performed, 1); assert.strictEqual(s.sure_and_right, 1);
  assert.strictEqual(mem.items()[0].status, "worked");
});

test("map: channel results go to Marketing, Nova's advice record to Intelligence", () => {
  const rs = [];
  for (let i = 0; i < 6; i++) rs.push(vid(i, { hook: "Why does this happen?", views: 800, pct: 65 }));
  for (let i = 6; i < 10; i++) rs.push(vid(i, { hook: "This is our cleanser.", views: 150, pct: 35 }));
  const skills = [{ name: "social-platform-intelligence", agents: ["researcher"], triggers: [] }, { name: "strategic-reasoning", agents: ["nova"], triggers: [] }];
  const registry = "## Registry\n- Intelligence: strategic-reasoning\n- Content and marketing: social-platform-intelligence\n";
  const net = buildNetwork({ skills, registry, performance: perf.summarize(rs), advice: { judged: 4, performed: 3, sure: 2, sure_and_right: 2, settled: 4, worked: 3, hit_rate: 75 } });
  const m = net.nodes.find((n) => n.id === "d:marketing"), i = net.nodes.find((n) => n.id === "d:intelligence");
  assert.ok(m.items >= 1 && i.items >= 1);
  const p = net.nodes.find((n) => n.id === "k:p:perf-hook-question");
  assert.strictEqual(p.status, "validated");
  assert.match(net.nodes.find((n) => n.id === "k:n:accuracy").text, /3 did better than the usual video \(75%\)/);
});

test("wiring: posts are remembered, numbers read daily, and the writer, Nova and the team hear what performs", () => {
  const social = fs.readFileSync(path.join(__dirname, "..", "lib", "core-social.js"), "utf8");
  assert.match(social, /history\.put\(rec\.id, \{ posts: \[\.\.\.\(rec\.posts \|\| \[\]\), \{ platform: b\.platform/);
  assert.match(social, /async function videoStats\(videoId\)/);
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /perfRefresh\(\)\.catch/);
  assert.match(server, /\[tasteFor\(q\.agent\), perfFor\(q\.agent\), await bf\(q\)\]/);
  assert.match(server, /tasteFor\(id\), perfFor\(id\), learning\.plainBrief/);
  assert.match(server, /novaMem\.judge\(/);
  const svc = fs.readFileSync(path.join(__dirname, "..", "lib", "ugc", "service.js"), "utf8");
  assert.match(svc, /format: p\.brief\?\.format \|\| undefined, hook:/);
});
