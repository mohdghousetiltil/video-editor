"use strict";
const test = require("node:test"), assert = require("node:assert");
const tools = require("../lib/agent-tools");
const agent = require("../lib/script-agent");

const history = { list: ({ q } = {}) => [{ id: "v1", title: "Kite", kind: "short", status: "completed", url: "/api/shorts/v1/short.mp4", duration: 15, t: Date.now() }].filter((r) => !q || r.title.includes(q)), get: (id) => ({ v1: { id: "v1", title: "Kite", kind: "short", status: "completed", url: "/api/shorts/v1/short.mp4", duration: 15, t: Date.now() }, bad: { id: "bad", title: "Broken", status: "failed", error: "Video render failed" }, none: { id: "none", title: "Empty", status: "completed" } })[id] };

test("my_credits reports the live balance in credits (1 credit = 1 cent)", async () => {
  const spend = { openrouter: async () => ({ balance: 12.34, day: 0.5, week: 2, month: 7.25, keyRemaining: null }) };
  const r = await tools.run("my_credits", {}, { spend, trends: { status: () => ({ posts: 31, budget: { used: 3 } }) }, history });
  assert.equal(r.credits_left, 1234); assert.equal(r.used_today, 50); assert.equal(r.used_this_month, 725); assert.equal(r.trend_search.saved_posts, 31);
  const none = await tools.run("my_credits", {}, { spend: { openrouter: async () => null }, history });
  assert.match(none.error, /balance/);
});

test("check_video: a failed record, a record with no file, a missing id and a real file", async () => {
  assert.match((await tools.run("check_video", { id: "bad" }, { history })).problem, /render failed/);
  assert.equal((await tools.run("check_video", { id: "bad" }, { history })).valid, false);
  assert.match((await tools.run("check_video", { id: "none" }, { history })).problem, /No finished file/);
  assert.match((await tools.run("check_video", { id: "zzz" }, { history })).error, /No video matches/);
  const orig = global.fetch; global.fetch = async () => { throw new Error("offline"); };
  try { const r = await tools.run("check_video", { id: "v1" }, { history, clipcheck: {}, base: "http://x" }); assert.equal(r.valid, false); assert.match(r.problem, /offline/); } finally { global.fetch = orig; }
});

test("check_video: a file that checks out is reported with its real length and sound", async () => {
  const orig = global.fetch; global.fetch = async () => ({ ok: true, headers: { get: () => "100" }, arrayBuffer: async () => new ArrayBuffer(100) });
  try {
    const clipcheck = { checkClip: async () => ({ verdict: "ok", duration: 14.8, width: 1080, height: 1920, audio: true, issues: [{ severity: "warning", problem: "short stop in the middle" }] }) };
    const r = await tools.run("check_video", { query: "Kite" }, { history, clipcheck, base: "http://x" });
    assert.equal(r.valid, true); assert.equal(r.seconds, 14.8); assert.equal(r.has_sound, true); assert.equal(r.length_matches, true); assert.equal(r.warnings.length, 1);
  } finally { global.fetch = orig; }
});

test("web_search is refused unless the owner switched Search on, and is capped at three a turn", async () => {
  assert.match((await agent.runTool("web_search", { query: "x" }, {}, {})).error, /switched off/);
  const state = {}, deps = { webSearch: async (q) => ({ answer: q, sources: [], count: 0 }) };
  for (let i = 0; i < 3; i++) assert.equal((await agent.runTool("web_search", { query: "q" + i }, deps, state)).answer, "q" + i);
  assert.match((await agent.runTool("web_search", { query: "q4" }, deps, state)).error, /three times/);
});

test("the agent's rules cover credits, video checks, attachments, web and page context; the web tool is separate", () => {
  for (const w of ["my_credits", "check_video", "HONEST", "web_search", "PAGE CONTEXT"]) assert.ok(agent.AGENT_RULES.includes(w), w);
  assert.ok(!agent.TOOLS.some((t) => t.function.name === "web_search"), "only offered when Search is on");
  assert.equal(agent.WEB_TOOL.function.name, "web_search");
  for (const n of ["my_credits", "check_video"]) assert.ok(agent.TOOLS.some((t) => t.function.name === n), n);
  assert.match(agent.summary([{ tool: "my_credits" }, { tool: "check_video" }, { tool: "web_search" }]), /your credits, a video file, the web/);
});

test("memory: remembers lasting facts, ignores duplicates, forgets by number or words, and goes into the prompt", async () => {
  const os = require("os"), fs = require("fs"), path = require("path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mem-"));
  const memory = require("../lib/agent-memory").createMemory(dir);
  const d = { memory };
  assert.equal((await tools.run("remember", { fact: "My channel makes cozy 30 second fantasy stories in English" }, d)).saved, true);
  assert.equal((await tools.run("remember", { fact: "my channel makes cozy 30 second fantasy stories in english" }, d)).saved, false);
  assert.equal((await tools.run("remember", { fact: "no" }, d)).saved, false);
  await tools.run("remember", { fact: "Never use jump scares or violence" }, d);
  assert.match(memory.promptText(), /cozy 30 second/);
  assert.equal(memory.list().length, 2);
  assert.match((await tools.run("forget", { which: "jump scares" }, d)).forgot, /jump scares/);
  assert.equal((await tools.run("forget", { which: "1" }, d)).forgot.startsWith("My channel"), true);
  assert.ok((await tools.run("forget", { which: "1" }, d)).error);
  assert.equal(memory.promptText(), "");
  assert.match((await tools.run("remember", { fact: "something long enough" }, {})).error, /not available/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("cheaper_options and review_video use what the server gives them", async () => {
  const r = await tools.run("cheaper_options", { seconds: 30 }, { estimateFilm: async (a) => ({ seconds: a.seconds, options: [{ name: "x", credits: 100 }] }) });
  assert.equal(r.options[0].credits, 100);
  assert.match((await tools.run("cheaper_options", { seconds: 30 }, {})).error, /not available/);
  assert.match((await tools.run("review_video", { id: "zzz" }, { history })).error, /No video matches/);
  assert.match((await tools.run("review_video", { id: "bad" }, { history })).error, /no finished file/);
  assert.match((await tools.run("review_video", { id: "v1" }, { history })).error, /not available/);
});

test("the Agent knows the new tools and labels them", () => {
  const names = agent.TOOLS.map((t) => t.function.name);
  for (const n of ["remember", "forget", "review_video", "cheaper_options", "check_draft"]) assert.ok(names.includes(n), n);
  assert.match(agent.summary([{ tool: "check_draft" }, { tool: "cheaper_options" }]), /best work|cheaper/);
});

test("suggest_voice_music fits the story, honours gender and Hindi, and hands the tracks to the page", async () => {
  const extras = {};
  const r = await tools.run("suggest_voice_music", { genre: "cozy fantasy", narrator_gender: "female" }, { extras });
  assert.equal(r.story_type, "cozy"); assert.equal(r.voices[0].voice, "af_heart"); assert.ok(r.voices.length >= 2);
  assert.equal(r.music[0].mood, "lofi"); assert.deepEqual(extras.music.map((m) => m.mood), r.music.map((m) => m.mood));
  const h = await tools.run("suggest_voice_music", { genre: "drama", narrator_gender: "male", language: "Hindi" }, {});
  assert.ok(h.voices.every((v) => /^hm_/.test(v.voice)));
  const horror = await tools.run("suggest_voice_music", { genre: "scary story" }, {});
  assert.equal(horror.story_type, "horror"); assert.equal(horror.music[0].mood, "suspense");
  assert.equal((await tools.run("suggest_voice_music", { genre: "unheard of" }, {})).story_type, "default");
});

test("compare_competitors sets their posts beside the owner's videos", async () => {
  const trends = { getConfig: () => ({ competitors: ["Rival Tales"] }), lookup: async ({ platform }) => platform === "tiktok" ? [{ title: "A", views: 1000, likes: 5, duration: 20 }, { title: "B", views: 9000, likes: 50, duration: 30 }] : [{ title: "C", views: 500, duration: 40 }] };
  const r = await tools.run("compare_competitors", {}, { trends, history });
  assert.equal(r.competitor, "Rival Tales"); assert.equal(r.their.posts_seen, 3); assert.equal(r.their.best[0].views, 9000); assert.ok(r.yours.videos >= 1);
  assert.match((await tools.run("compare_competitors", {}, { trends: { getConfig: () => ({ competitors: [] }), lookup: async () => [] }, history })).error, /No competitor/);
  assert.match((await tools.run("compare_competitors", { name: "x" }, { trends: { getConfig: () => ({ competitors: [] }), lookup: async () => { throw new Error("budget used"); } }, history })).error, /budget/);
});

test("ask_orchestrator and ask_director talk to the app's own planner and Director", async () => {
  const orig = global.fetch, seen = [];
  global.fetch = async (url, o) => {
    seen.push(String(url));
    if (/\/api\/plan$/.test(url)) return { ok: true, status: 200, json: async () => ({ title: "Tea Shop", idea: "x", len: 20, narrator: "female", voiceover: "narrator", sound: { music: "chill", ambience: "none" }, characters: [{ name: "Maeve", gender: "female" }],
      scenes: [{ title: "Moon", prompt: "a cottage", seconds: 6, key: true, transition: "cut" }, { title: "Dragon", prompt: "a dragon", seconds: 8, text: "SURPRISE", transition: "dip", sfx: [{ fx: "pop" }] }] }) };
    return { ok: true, status: 200, json: async () => ({ plan: { resolution: "720p", pictureFirst: true, reason: "ok", scenes: [{ i: 0, model: "m1", name: "Model One", duration: 6, cost: 0.5, reason: "faces" }] }, cost: { total: 1.2 }, warnings: [] }) };
  };
  try {
    const extras = {}, d = { base: "http://x", extras };
    assert.match((await tools.run("ask_director", {}, d)).error, /ask_orchestrator first/);
    assert.match((await tools.run("ask_orchestrator", { script: "short", seconds: 20 }, d)).error, /story text/);
    const o = await tools.run("ask_orchestrator", { script: "Maeve's tea shop only opened when the moon rose. A dragon sneezed.", seconds: 20 }, d);
    assert.equal(o.title, "Tea Shop"); assert.equal(o.music, "chill"); assert.equal(o.shots, 2); assert.equal(o.special_transitions, 1); assert.deepEqual(o.on_screen_text, ["SURPRISE"]);
    assert.equal(extras.plan.scenes.length, 2);
    const r = await tools.run("ask_director", { budget_credits: 150 }, d);
    assert.equal(r.total_credits, 120); assert.equal(r.shots[0].model, "Model One");
    assert.ok(seen.some((u) => /\/api\/director$/.test(u)));
  } finally { global.fetch = orig; }
});

test("propose_film only offers a film that was planned, directed, within budget and affordable", async () => {
  const spend = { openrouter: async () => ({ balance: 5 }) };
  const base = () => ({ extras: { plan: { scenes: [], music: "chill" }, directed: { credits: 120, shots: 4, models: ["Model One"], resolution: "720p" } }, spend });
  assert.match((await tools.run("propose_film", { budget_credits: 150, seconds: 20 }, { extras: {}, spend })).error, /ask_orchestrator and then ask_director/);
  assert.match((await tools.run("propose_film", { budget_credits: 2, seconds: 20 }, base())).error, /budget_credits: 100/);
  const over = base(); over.extras.directed.credits = 200;
  assert.match((await tools.run("propose_film", { budget_credits: 150, seconds: 20 }, over)).error, /over their 150/);
  assert.match((await tools.run("propose_film", { budget_credits: 150, seconds: 20 }, { ...base(), spend: { openrouter: async () => ({ balance: 0.5 }) } })).error, /only have 50/);
  const ok = base(), r = await tools.run("propose_film", { budget_credits: 150, seconds: 20 }, ok);
  assert.equal(r.card_shown, true); assert.deepEqual(ok.extras.proposal, { cap: 150, estimate: 120, seconds: 20, shots: 4, models: ["Model One"], resolution: "720p", music: "chill", balance: 500 });
});
