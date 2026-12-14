// The Scripts writer as an agent: before it writes, it may look at what is going viral (saved trend posts, a live
// search, a post's transcript) and measure its own draft against the length. It can only READ: nothing here posts,
// publishes or changes anything outside this app's own saved trend data.
const kit = require("../public/script-kit");
const appTools = require("./agent-tools"); // the app's own data and the suggestion box for Intelligence

const BASE_TOOLS = [
  { type: "function", function: { name: "search_trends", description: "Search the saved viral posts (TikTok, YouTube, Reddit) the app has collected, best first. Use it to see which hooks, lengths and story shapes are working before you write. Returns id, platform, score (0-100 how strongly it took off), views, likes, duration, age in days, title, author, tags and whether a transcript is saved.",
    parameters: { type: "object", properties: { query: { type: "string", description: "words to match in title, author or tags (optional)" }, platform: { type: "string", enum: ["tiktok", "youtube", "reddit"] }, min_score: { type: "number" }, limit: { type: "integer", minimum: 1, maximum: 12 } } } } },
  { type: "function", function: { name: "search_live", description: "Run one fresh search for a topic on one platform right now (uses part of a limited daily budget, so use it only when the saved posts don't cover the idea). Results are saved too.",
    parameters: { type: "object", properties: { platform: { type: "string", enum: ["tiktok", "youtube", "reddit"] }, query: { type: "string" } }, required: ["platform", "query"] } } },
  { type: "function", function: { name: "read_transcript", description: "The spoken words of one saved YouTube post (by its id), to study how a viral story is told: hook, pacing, turn, ending. Study the structure only; never reuse its words.",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } } },
  { type: "function", function: { name: "measure_script", description: "Count the spoken words and beats of a draft STORY and say whether it fits the length. Use on your draft before answering.",
    parameters: { type: "object", properties: { text: { type: "string" }, seconds: { type: "number" } }, required: ["text", "seconds"] } } },
];

const TOOLS = [...BASE_TOOLS, ...appTools.TOOLS];

const AGENT_RULES = [
  "You are also a research agent with tools. Before writing a new story or ideas, look at what is going viral: call search_trends (and search_live or read_transcript only if it helps). Work out WHY the best posts worked (the hook, the first 3 seconds, the length, the emotional turn, the ending).",
  "Then write something ORIGINAL that uses those lessons. Never reuse a viral post's words, characters, plot or footage; use its structure only. Avoid generic AI-slop: no vague 'journey' stories, no stock opening lines, give one specific person with a specific want and one real surprise.",
  "You also know the owner's own app: my_videos, my_spend, intel_overview and intel_lessons show what they made, spent and what Intelligence has learnt; list_competitors and competitor_scan show what competitors post. Use them when the request is about their channel, results, competitors or what to make next, and let them shape your answer. Answer questions about these directly, without a script layout.",
  "When you find a specific, repeatable lesson (for example how the best posts open), call suggest_lesson so Intelligence can learn it after the owner approves. Only genuinely useful findings, never filler.",
  "Do not use tools for plain edits ('make it shorter', 'change the ending'). Use at most about 6 tool calls. When you have what you need, answer in the usual layout. After the script, add one short line starting 'Why it should work:' naming which viral pattern you used.",
].join("\n");

const short = (p) => ({
  id: p.id, platform: p.platform, score: p.score, views: p.views, likes: p.likes, comments: p.comments, seconds: p.duration || null,
  days_old: p.postedAt ? Math.max(0, Math.round((Date.now() - p.postedAt) / 864e5)) : null,
  title: String(p.title || "").slice(0, 140), author: p.author || "", tags: (p.tags || []).slice(0, 5), has_transcript: !!p.transcript,
});

// run one tool; always answers a JSON-able object (an error is told to the model, never thrown)
async function runTool(name, args, deps, state) {
  const { trends } = deps || {};
  const a = args && typeof args === "object" ? args : {};
  try {
    if (appTools.NAMES.has(name)) return deps && deps.guest ? { error: "Not available here." } : await appTools.run(name, a, deps || {}, state);
    if (!trends && name !== "measure_script") return { error: "Trend data is not set up." };
    if (name === "search_trends") {
      const posts = trends.list({ platform: a.platform, minScore: Number(a.min_score) || 0, q: a.query, limit: Math.min(12, Number(a.limit) || 8) });
      return { count: posts.length, posts: posts.map(short), note: posts.length ? undefined : "Nothing saved matches. Try search_live or broader words." };
    }
    if (name === "search_live") {
      if (!["tiktok", "youtube", "reddit"].includes(a.platform) || !a.query) return { error: "platform and query are required" };
      const posts = await trends.lookup({ platform: a.platform, query: String(a.query), limit: 10 });
      return { count: posts.length, posts: posts.slice(0, 8).map(short) };
    }
    if (name === "read_transcript") {
      const t = await trends.transcriptOf(String(a.id || ""));
      return t ? { transcript: t.slice(0, 3500) } : { error: "No transcript is available for that post." };
    }
    if (name === "measure_script") {
      const secs = Math.max(5, Math.min(300, Number(a.seconds) || 30)), text = String(a.text || ""), b = kit.budget(secs);
      const c = kit.check(/STORY:/i.test(text) ? text : "STORY:\n" + text, secs); // the check reads the STORY block of a full script
      if (!c) return { error: "Could not read that draft: send the spoken lines with their [0-5 s] times." };
      return { words: c.words, beats: c.beats, seconds: secs, aim_words: b.aimWords, max_words: b.maxWords, too_long: !!c.long, too_short: !!c.short };
    }
    return { error: "Unknown tool " + name };
  } catch (e) { return { error: String(e.message || e).slice(0, 200) }; }
}

const LABEL = { search_trends: "Looked through saved viral posts", search_live: "Searched live", read_transcript: "Read a viral transcript", measure_script: "Measured the draft", my_videos: "Checked your videos", my_spend: "Checked your spend", intel_overview: "Asked Intelligence", intel_lessons: "Read Intelligence's lessons", list_competitors: "Checked your competitor list", competitor_scan: "Scanned a competitor", suggest_lesson: "Suggested a lesson to Intelligence" };

// the loop: the model may ask for tools; each answer goes back to it; it ends with a normal reply.
// chat(messages, tools) answers { message: { content, tool_calls? }, cost }
async function runAgent({ chat, messages, deps, tools = TOOLS, maxRounds = 6, now = Date.now, limit = 90000 }) {
  const started = now(), steps = [], msgs = [...messages], state = {};
  let cost = 0;
  for (let round = 0; ; round++) {
    const last = round >= maxRounds || now() - started > limit * 0.7; // no more tools: it must answer now
    const r = await chat(msgs, last ? null : tools);
    cost += r.cost || 0;
    const m = r.message || {};
    const calls = Array.isArray(m.tool_calls) ? m.tool_calls.slice(0, 4) : [];
    if (!calls.length || last) return { text: String(m.content || "").trim(), cost, steps };
    msgs.push({ role: "assistant", content: m.content || "", tool_calls: calls });
    for (const c of calls) {
      let args = {}; try { args = JSON.parse(c.function?.arguments || "{}"); } catch { /* the model sent broken JSON: it gets an error back */ }
      const out = await runTool(c.function?.name, args, deps, state);
      steps.push({ tool: c.function?.name, label: LABEL[c.function?.name] || c.function?.name, input: args.query || args.platform || null, found: out.count ?? null, error: out.error || null });
      msgs.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(out).slice(0, 12000) });
    }
  }
}

// what to tell the user the agent did, in one line
function summary(steps) {
  const looked = steps.filter((s) => s.tool !== "measure_script" && s.tool !== "suggest_lesson");
  if (!looked.length) return "";
  const posts = looked.reduce((n, s) => n + (s.found || 0), 0);
  const bits = [];
  if (looked.some((s) => s.tool === "search_trends")) bits.push("saved viral posts");
  if (looked.some((s) => s.tool === "search_live")) bits.push("a live search");
  if (looked.some((s) => s.tool === "read_transcript")) bits.push("a transcript");
  if (looked.some((s) => ["my_videos", "my_spend"].includes(s.tool))) bits.push("your videos and spend");
  if (looked.some((s) => ["intel_overview", "intel_lessons"].includes(s.tool))) bits.push("Intelligence");
  if (looked.some((s) => ["list_competitors", "competitor_scan"].includes(s.tool))) bits.push("a competitor");
  const taught = steps.filter((x) => x.tool === "suggest_lesson" && !x.error).length;
  return `Looked at ${bits.join(", ")}${posts ? ` (${posts} posts)` : ""}.${taught ? ` Suggested ${taught} lesson${taught > 1 ? "s" : ""} to Intelligence for your approval.` : ""}`;
}

module.exports = { TOOLS, BASE_TOOLS, AGENT_RULES, runTool, runAgent, summary };
