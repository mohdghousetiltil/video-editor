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

test("a plain reply with no tools is returned as is, and the tool list is read-only", async () => {
  const r = await runAgent({ chat: async () => ({ message: { content: "just text" }, cost: 0.1 }), messages: [], deps: {} });
  assert.equal(r.text, "just text"); assert.equal(summary(r.steps), "");
  const names = TOOLS.map((t) => t.function.name).sort();
  assert.deepEqual(names, ["already_made", "ask_director", "ask_orchestrator", "cheaper_options", "check_draft", "check_video", "compare_competitors", "competitor_scan", "credit_forecast", "forget", "hashtag_picks", "intel_lessons", "intel_overview", "list_competitors", "measure_script", "my_best", "my_credits", "my_spend", "my_videos", "propose_film", "read_transcript", "remember", "review_video", "script_pacing", "search_live", "search_trends", "suggest_lesson", "suggest_voice_music", "title_check"]);
  assert.equal(names.some((n) => /post|publish|delete|approve|set_/.test(n)), false); // nothing that posts, deletes or approves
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
