// The Agent's knowledge of the app itself (read-only) and its one way of teaching Intelligence: a suggestion that
// waits for the owner's approval. Nothing here changes a video, a setting, a social account or an approved rule.
const short = (s, n) => String(s == null ? "" : s).slice(0, n);
const money = (v) => +(Number(v) || 0).toFixed(4);

const TOOLS = [
  { type: "function", function: { name: "my_videos", description: "The videos and clips this app has made, newest first (title, kind, model, cost, status, rating). Use it to see what the owner already made and what they rated well.",
    parameters: { type: "object", properties: { query: { type: "string" }, kind: { type: "string", enum: ["clip", "story", "short", "influencer", "ugc", "motion"] }, limit: { type: "integer", minimum: 1, maximum: 15 } } } } },
  { type: "function", function: { name: "my_spend", description: "What the owner has spent this month, in total and by feature and provider.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "intel_overview", description: "Intelligence's picture of how the app's videos are going: its score, totals, the best model for each task and how many lessons it holds.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "intel_lessons", description: "Lessons Intelligence has learnt from the owner's own shots (what to avoid or prefer for each model), with their status.",
    parameters: { type: "object", properties: { status: { type: "string", enum: ["pending", "approved"] } } } } },
  { type: "function", function: { name: "list_competitors", description: "The competitor names and channels the owner watches.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "competitor_scan", description: "Look up one competitor's recent popular posts on TikTok and YouTube (uses part of a limited daily budget): what they post, how it performs. Name defaults to the first watched competitor.",
    parameters: { type: "object", properties: { name: { type: "string" } } } } },
  { type: "function", function: { name: "suggest_lesson", description: "Teach Intelligence something you found (a pattern in viral posts, a competitor habit). It is saved as a suggestion that the owner must approve before it is used. Give evidence. At most 3 per answer; only for useful, specific, repeatable findings.",
    parameters: { type: "object", properties: { text: { type: "string", description: "one specific, reusable lesson" }, evidence: { type: "string", description: "which posts or numbers show it" } }, required: ["text", "evidence"] } } },
];
const NAMES = new Set(TOOLS.map((t) => t.function.name));

async function run(name, a, deps, state = {}) {
  const { history, intel, spend, trends, notes } = deps;
  if (name === "my_videos") {
    const items = history.list({ q: a.query, kind: a.kind, limit: Math.min(15, Number(a.limit) || 8) });
    return { count: items.length, videos: items.map((r) => ({ title: short(r.title, 90), kind: r.kind, model: r.model, seconds: r.duration || null, cost: money(r.cost), status: r.status, rating: r.rating ?? null, days_ago: Math.round((Date.now() - r.t) / 864e5) })) };
  }
  if (name === "my_spend") {
    const s = spend.summarise(spend.read(spend.monthKey()));
    return { month: spend.monthKey(), total: money(s.total), by_feature: s.byFeature.slice(0, 6), by_provider: s.byProvider };
  }
  if (name === "intel_overview") {
    const s = intel.summary();
    return { score: s.score ?? null, totals: s.totals ?? null, lessons: s.lessons ?? null, best_by_task: s.bestByTask ?? null, models: Array.isArray(s.models) ? s.models.slice(0, 4) : null };
  }
  if (name === "intel_lessons") {
    const l = intel.lessons().filter((x) => !a.status || x.status === a.status).slice(0, 12);
    return { count: l.length, lessons: l.map((x) => ({ kind: x.kind, model: x.model, task: x.task, observation: short(x.observation, 200), advice: short(x.advice, 160), status: x.status, evidence: x.evidence })) };
  }
  if (name === "list_competitors") return { competitors: trends.getConfig().competitors };
  if (name === "competitor_scan") {
    const list = trends.getConfig().competitors, who = String(a.name || list[0] || "").trim();
    if (!who) return { error: "No competitor is set. Ask the owner for a name, or set competitors in the trend settings." };
    const out = [];
    for (const platform of ["tiktok", "youtube"]) {
      try { for (const p of (await trends.lookup({ platform, query: who, limit: 8 })).slice(0, 5)) out.push({ platform, title: short(p.title, 120), author: p.author, views: p.views, likes: p.likes, seconds: p.duration || null, score: p.score }); }
      catch (e) { out.push({ platform, error: short(e.message, 120) }); }
    }
    return { competitor: who, posts: out };
  }
  if (name === "suggest_lesson") {
    state.suggested = (state.suggested || 0) + 1;
    if (state.suggested > 3) return { error: "You already made 3 suggestions in this answer." };
    const r = notes.add({ text: a.text, evidence: a.evidence });
    return r.ok ? { saved: true, note: "Saved as a suggestion. The owner decides whether it is used." } : { saved: false, reason: r.reason };
  }
  return { error: "Unknown tool " + name };
}
module.exports = { TOOLS, NAMES, run };
