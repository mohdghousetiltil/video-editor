const test = require("node:test");
const assert = require("node:assert");
const { runTool, runAgent, summary, TOOLS } = require("../lib/script-agent");

const post = (id, score = 90) => ({ id, platform: "tiktok", score, views: 1000, likes: 100, comments: 5, duration: 14, postedAt: Date.now() - 864e5 * 3, title: "T " + id, author: "maya", tags: ["a"], transcript: null });
const trends = (over = {}) => ({ list: () => [post("1"), post("2", 70)], lookup: async () => [post("9")], transcriptOf: async () => "once upon a time", ...over });
const call = (name, args, id = "c1") => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });

test("tools answer in a compact shape and never throw", async () => {
  const t = await runTool("search_trends", { query: "x" }, { trends: trends() });
  assert.equal(t.count, 2); assert.equal(t.posts[0].id, "1"); assert.equal(t.posts[0].days_old, 3); assert.equal("snaps" in t.posts[0], false);
  assert.equal((await runTool("search_live", { platform: "tiktok", query: "q" }, { trends: trends() })).posts[0].id, "9");
  assert.equal((await runTool("search_live", { platform: "myspace", query: "q" }, { trends: trends() })).error.includes("platform"), true);
  assert.equal((await runTool("read_transcript", { id: "1" }, { trends: trends() })).transcript, "once upon a time");
  assert.match((await runTool("read_transcript", { id: "1" }, { trends: trends({ transcriptOf: async () => null }) })).error, /No transcript/);
  assert.match((await runTool("search_live", { platform: "tiktok", query: "q" }, { trends: trends({ lookup: async () => { throw new Error("Call budget used up"); } }) })).error, /budget/);
  assert.match((await runTool("nope", {}, { trends: trends() })).error, /Unknown/);
  assert.match((await runTool("search_trends", {}, { trends: null })).error, /not set up/);
  const m = await runTool("measure_script", { text: "[0-5 s] one two three\n[5-10 s] four five", seconds: 10 }, {});
  assert.equal(m.words > 0, true); assert.equal(typeof m.too_long, "boolean");
});

test("the agent loop runs tools, feeds results back and ends with the model's answer", async () => {
  const seen = [];
  const script = [
    { message: { content: "", tool_calls: [call("search_trends", { query: "twist" })] }, cost: 0.001 },
    { message: { content: "", tool_calls: [call("read_transcript", { id: "1" }, "c2")] }, cost: 0.001 },
    { message: { content: "TITLE: Final" }, cost: 0.002 },
  ];
  const r = await runAgent({ chat: async (m, tools) => { seen.push({ n: m.length, tools: !!tools }); return script.shift(); }, messages: [{ role: "system", content: "s" }, { role: "user", content: "u" }], deps: { trends: trends() } });
  assert.equal(r.text, "TITLE: Final"); assert.equal(r.steps.length, 2); assert.equal(+r.cost.toFixed(3), 0.004);
  assert.deepEqual(seen.map((x) => x.n), [2, 4, 6]); // each round carries the earlier tool answers
  assert.match(summary(r.steps), /Looked at saved viral posts, a transcript/);
});

test("the tool-call limit forces an answer, and bad tool arguments come back as errors", async () => {
  let rounds = 0;
  const r = await runAgent({ maxRounds: 2, chat: async (m, tools) => { rounds++; return tools ? { message: { content: "", tool_calls: [{ id: "x" + rounds, function: { name: "search_trends", arguments: "{not json" } }] } } : { message: { content: "done" } }; },
    messages: [{ role: "user", content: "u" }], deps: { trends: trends() } });
  assert.equal(r.text, "done"); assert.equal(rounds, 3); assert.equal(r.steps.length, 2);
});

test("a plain reply with no tools is returned as is, and the only tool that posts just prepares a card", async () => {
  const r = await runAgent({ chat: async () => ({ message: { content: "just text" }, cost: 0.1 }), messages: [], deps: {} });
  assert.equal(r.text, "just text"); assert.equal(summary(r.steps), "");
  const clock = require("../lib/core-auto").TOOLS.map((t) => t.function.name);
  const names = TOOLS.map((t) => t.function.name).filter((n) => !clock.includes(n)).sort();
  assert.deepEqual(names, ["already_made", "analyse_references", "ask_director", "ask_intelligence", "ask_orchestrator", "cheaper_options", "check_draft", "check_video", "compare_competitors", "competitor_scan", "core_reports", "credit_forecast", "db_change", "db_query", "db_tables", "explainer_video", "film_record", "forget", "hashtag_picks", "intel_lessons", "intel_overview", "list_competitors", "make_effect", "make_product_ad", "measure_script", "my_best", "my_credits", "my_influencers", "my_spend", "my_tracked", "my_videos", "post_video", "prepare_life_video", "production_status", "project_note", "project_open", "propose_film", "read_transcript", "recall_chats", "recommend_products", "remember", "review_video", "save_week_plan", "script_pacing", "search_live", "search_trends", "suggest_lesson", "suggest_voice_music", "title_check", "track_video", "watch_link_video", "youtube_analytics"]);
  // set_reminder and set_credit_alert only change what Core tells the owner; scheduled work waits for Turn on (test/core-auto.test.js)
  // nothing that publishes, deletes or approves. post_video is the one exception: it only puts a card with a Post button in the chat (test/core-powers.test.js)
  assert.equal(names.some((n) => !["post_video", "set_reminder", "set_credit_alert"].includes(n) && /post|publish|delete|approve|set_/.test(n)), false);
});

const { createNotes } = require("../lib/agent-notes");
const fs = require("fs"), os = require("os"), path = require("path");
const mkNotes = () => createNotes(fs.mkdtempSync(path.join(os.tmpdir(), "notes-")));

test("suggestions wait for approval, dedupe, and only approved ones reach the agent", () => {
  const n = mkNotes();
  const a = n.add({ text: "The best posts open on a concrete image, not a question.", evidence: "8 of the top 10 TikToks" });
  assert.equal(a.ok, true); assert.equal(n.add({ text: "the best posts open on a concrete IMAGE, not a question" }).ok, false);
  assert.equal(n.add({ text: "short" }).ok, false);
  assert.equal(n.approvedText(), ""); // nothing is used before approval
  n.decide(a.id, "approve");
  assert.match(n.approvedText(), /concrete image/); assert.equal(n.list({ status: "pending" }).length, 0);
  n.decide(a.id, "reject"); assert.equal(n.approvedText(), "");
  assert.equal(n.decide("nope", "approve"), null); assert.equal(n.decide(a.id, "explode"), null);
  assert.deepEqual(n.decide(a.id, "delete"), { id: a.id, deleted: true }); assert.equal(n.list().length, 0);
});

test("app tools read the owner's data and the Agent can only suggest, at most 3 per answer", async () => {
  const notes = mkNotes();
  const deps = {
    notes, trends: { ...trends(), getConfig: () => ({ competitors: ["Acme Films"] }), lookup: async ({ platform }) => [post(platform)] },
    history: { list: ({ limit }) => [{ title: "My film", kind: "story", model: "m", cost: 0.5, status: "completed", t: Date.now() - 864e5, rating: 4 }].slice(0, limit) },
    spend: { monthKey: () => "2026-12", read: () => [{ feature: "Scripts", cost: 0.03, t: Date.now(), provider: "openrouter" }], summarise: (rows) => ({ total: 0.03, byFeature: [{ feature: "Scripts", cost: 0.03, count: 1 }], byProvider: { openrouter: 0.03 } }) },
    intel: { summary: () => ({ score: 42, totals: { shots: 5 }, lessons: { approved: 1 } }), lessons: () => [{ kind: "avoid", model: "m", task: "t", observation: "o", advice: "a", status: "pending", evidence: "tentative" }] },
  };
  const state = {};
  assert.equal((await runTool("my_videos", {}, deps, state)).videos[0].title, "My film");
  assert.equal((await runTool("my_spend", {}, deps, state)).total, 0.03);
  assert.equal((await runTool("intel_overview", {}, deps, state)).score, 42);
  assert.equal((await runTool("intel_lessons", { status: "pending" }, deps, state)).count, 1);
  assert.deepEqual((await runTool("list_competitors", {}, deps, state)).competitors, ["Acme Films"]);
  const scan = await runTool("competitor_scan", {}, deps, state); assert.equal(scan.competitor, "Acme Films"); assert.equal(scan.posts.length, 2);
  for (let i = 1; i <= 4; i++) {
    const r = await runTool("suggest_lesson", { text: "Lesson number " + i + " about hooks in viral posts", evidence: "e" }, deps, state);
    assert.equal(!!r.saved, i <= 3);
  }
  assert.equal(notes.list({ status: "pending" }).length, 3);
  assert.equal(notes.list({ status: "approved" }).length, 0); // the Agent cannot approve its own suggestions
  assert.match((await runTool("my_videos", {}, { ...deps, guest: true }, state)).error, /Not available/); // a guest gets none of the owner's data
});

// ---- posted videos, the weekly plan and Life videos from the chat ----
const { createTracker, parseLink } = require("../lib/agent-tracker");
const { createPlan, weekKey } = require("../lib/agent-plan");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "agentx-"));

test("links: YouTube and TikTok videos are recognised, anything else is refused", () => {
  assert.deepEqual(parseLink("https://youtu.be/dQw4w9WgXcQ?si=x"), { platform: "youtube", vid: "dQw4w9WgXcQ", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  assert.equal(parseLink("https://www.youtube.com/shorts/abcDEF12345").vid, "abcDEF12345");
  assert.equal(parseLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5").vid, "dQw4w9WgXcQ");
  const t = parseLink("https://www.tiktok.com/@some.one/video/7234885376991628549?lang=en");
  assert.equal(t.platform, "tiktok"); assert.equal(t.vid, "7234885376991628549"); assert.equal(t.handle, "@some.one");
  assert.equal(parseLink("https://example.com/video/123"), null); assert.equal(parseLink("not a link"), null); assert.equal(parseLink("https://www.youtube.com/channel/UC1"), null);
});

test("tracking: numbers now, at 1 day and at 7 days; the 7-day result becomes a suggestion that waits for approval", async () => {
  let clock = 1_000_000_000_000; const views = { v: 100 };
  const trends = { lookup: async ({ platform, query }) => [{ id: "other", url: "x", views: 5 }, { id: "dQw4w9WgXcQ", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "My short", views: views.v, likes: 9, comments: 2 }] };
  const notes = createNotes(tmp()), tr = createTracker(tmp(), { trends, notes, now: () => clock });
  const bad = await tr.add({ url: "https://example.com/x" }); assert.equal(bad.ok, false);
  const a = await tr.add({ url: "https://youtu.be/dQw4w9WgXcQ" });
  assert.equal(a.ok, true); assert.equal(a.video.views, 100); assert.equal(a.video.title, "My short"); assert.equal(a.video.status, "waiting for day 1");
  assert.equal((await tr.add({ url: "https://youtu.be/dQw4w9WgXcQ" })).already, true); // the same video is followed once
  assert.deepEqual(await tr.checkDue(), []); // nothing is due yet
  clock += 25 * 3600e3; views.v = 900;
  assert.equal((await tr.checkDue()).length, 1); assert.equal(tr.list()[0].day1_views, 900); assert.equal(tr.list()[0].status, "1-day result in");
  assert.deepEqual(await tr.checkDue(), []); // not read again until day 7
  clock += 6.2 * 864e5; views.v = 12_400;
  const due = await tr.checkDue(); assert.equal(due[0].label, "d7");
  const l = tr.list()[0]; assert.equal(l.day7_views, 12400); assert.equal(l.status, "7-day result in");
  const pend = notes.list({ status: "pending" }); assert.equal(pend.length, 1); assert.match(pend[0].text, /12,400 views in 7 days/); assert.match(pend[0].text, /baseline/);
  assert.equal(notes.approvedText(), ""); // it waits for the owner
});

test("tracking: a video the data service cannot find is reported, never invented", async () => {
  const tr = createTracker(tmp(), { trends: { lookup: async () => [] }, notes: createNotes(tmp()) });
  const r = await tr.add({ url: "https://www.tiktok.com/@a/video/12345678901" });
  assert.equal(r.ok, true); assert.match(r.video.status, /not found/); assert.equal(r.video.views, null);
});

test("the weekly plan: needs 3 ideas, one plan per week, old plans do not show as this week's", () => {
  let clock = Date.parse("2026-12-16T10:00:00Z"); const pl = createPlan(tmp(), { now: () => clock });
  assert.equal(pl.save([{ title: "One idea", hook: "A hook" }]).ok, false);
  const ideas = [1, 2, 3, 4, 5].map((n) => ({ title: "Idea number " + n, hook: "Hook " + n, why: "because " + n, seconds: 30 }));
  assert.equal(pl.save(ideas, { why: "Mystery week" }).ideas, 5); assert.equal(pl.current().ideas.length, 5); assert.equal(pl.current().summary, "Mystery week");
  assert.equal(weekKey(Date.parse("2026-12-20T23:00:00Z")), "2026-12-14"); // Sunday is still that week
  clock = Date.parse("2026-12-21T01:00:00Z"); assert.equal(pl.current(), null); assert.equal(pl.previous().ideas.length, 5);
});

test("tools: track_video, my_tracked, save_week_plan and prepare_life_video answer plainly and show their cards through extras", async () => {
  const tr = createTracker(tmp(), { trends: { lookup: async () => [{ id: "dQw4w9WgXcQ", views: 7, likes: 1, comments: 0, title: "T" }] }, notes: createNotes(tmp()) });
  const plan = createPlan(tmp()), extras = {}, deps = { tracker: tr, plan, extras };
  const t1 = await runTool("track_video", { url: "https://youtu.be/dQw4w9WgXcQ" }, deps, {}); assert.equal(t1.following, true);
  assert.equal((await runTool("track_video", { url: "nope" }, deps, {})).error.includes("not a YouTube"), true);
  assert.equal((await runTool("my_tracked", {}, deps, {})).count, 1);
  assert.match((await runTool("save_week_plan", { ideas: [{ title: "Only one", hook: "h hook" }] }, deps, {})).error, /at least 3/);
  const saved = await runTool("save_week_plan", { ideas: [1, 2, 3].map((n) => ({ title: "Plan idea " + n, hook: "Hook line " + n, why: "w" })) }, deps, {}); assert.equal(saved.saved, true); assert.equal(extras.plan_saved, 3);
  // Life video: it talks to UGC Studio over HTTP; here a small fake server stands in for it
  const http = require("http"), calls = [];
  const srv = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { calls.push(req.method + " " + req.url); res.setHeader("Content-Type", "application/json");
    if (req.url.endsWith("/creators")) return res.end(JSON.stringify({ creators: [{ id: "c1", name: "Mia", hasImage: true }] }));
    if (req.url.endsWith("/write")) return res.end(JSON.stringify({ writing: { concept: "A calm hello", hooks: ["Hi, I have news"], scripts: [{ title: "Warm hello", seconds: 12 }] } }));
    res.end(JSON.stringify({ id: "p123" })); }); }).listen(0);
  await new Promise((r) => srv.on("listening", r));
  try {
    const out = await runTool("prepare_life_video", { format: "hi_guys", topic: "my Sunday reset" }, { ...deps, base: "http://127.0.0.1:" + srv.address().port }, {});
    assert.equal(out.card_shown, true); assert.equal(extras.life.projectId, "p123"); assert.equal(extras.life.creator, "Mia"); assert.equal(extras.life.scripts, 1);
    assert.deepEqual(calls.map((c) => c.replace(/\d+/g, "#")), ["GET /api/studio/creators", "POST /api/studio/projects", "POST /api/studio/projects/p#", "POST /api/studio/projects/p#/write"]);
    assert.equal(calls.some((c) => /generate|export|approve|assemble/.test(c)), false); // it never starts the video
    assert.match((await runTool("prepare_life_video", { format: "nonsense" }, deps, {})).error, /Unknown kind/);
  } finally { srv.close(); }
  assert.equal((await runTool("track_video", { url: "https://youtu.be/dQw4w9WgXcQ" }, { ...deps, guest: true }, {})).error, "Not available here."); // guests never reach these tools
});

test("runAgent reports what it is doing, step by step, while it works", async () => {
  const sa = require("../lib/script-agent");
  const seen = []; let n = 0;
  const chat = async () => n++ === 0 ? { message: { content: "", tool_calls: [{ id: "1", function: { name: "my_credits", arguments: "{}" } }] } } : { message: { content: "done" } };
  const out = await sa.runAgent({ chat, messages: [{ role: "user", content: "hi" }], deps: {}, onProgress: (e) => seen.push(e.phase + ":" + e.text) });
  assert.equal(out.text, "done");
  assert.deepEqual(seen.slice(0, 3), ["think:Reading your request", "tool:Checking your credits", "done:Checking your credits"]);
  assert.equal(seen[seen.length - 1], "write:Writing the answer");
});

test("every Core tool has a progress label, and the one-line summary never reads 'Looked at .'", () => {
  const sa = require("../lib/script-agent");
  const names = [...sa.TOOLS.map((t) => t.function.name), sa.WEB_TOOL.function.name];
  assert.deepEqual(names.filter((n) => !sa.LABEL[n]), [], "a tool without a label shows its raw name while it runs");
  for (const n of names) assert.doesNotMatch(sa.summary([{ tool: n, found: null }]), /Looked at \./, n);
  assert.match(sa.summary([{ tool: "my_influencers" }]), /your personas/);
});
