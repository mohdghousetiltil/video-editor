// Six small skills for the Agent. All run here with no AI call and no cost: they read the owner's own data
// (history, spend, saved trend posts) or check a piece of text, and hand back plain facts for the Agent to explain.
const short = (s, n) => String(s == null ? "" : s).slice(0, n);
const words = (t) => (String(t || "").toLowerCase().match(/[a-z0-9']+/g) || []);
const STOP = new Set("the a an and or of to in on for with is it my me i you your this that at by from as be are was were story video about make made".split(" "));
const stem = (w) => w.replace(/'s$/, "").replace(/(?<=[a-z]{3})s$/, "");
const key = (t) => words(t).map(stem).filter((w) => !STOP.has(w) && w.length > 2);
const median = (a) => { const n = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return n.length ? n[Math.floor(n.length / 2)] : null; };

const TOOLS = [
  { type: "function", function: { name: "title_check", description: "Score a video title or opening hook line for short-form platforms (length, a number or a concrete detail, a curiosity gap, power words, shouting, clutter) and say what to fix. Free. Use it on every title you propose before you give it to the owner.", parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } } },
  { type: "function", function: { name: "script_pacing", description: "Check the pacing of a script draft: spoken words per second line by line, how fast the hook lands, the longest sentence, dead stretches and a strong or weak ending. Free. Pass the draft with its [0-5 s] times.", parameters: { type: "object", properties: { text: { type: "string" }, seconds: { type: "number" } }, required: ["text"] } } },
  { type: "function", function: { name: "hashtag_picks", description: "Pick hashtags for a topic from the posts saved in the trend store: the tags the best-viewed posts use, with how often and the average views. Free (saved data only). Use it when they ask for hashtags, captions or posting help.", parameters: { type: "object", properties: { topic: { type: "string" }, platform: { type: "string", enum: ["tiktok", "youtube", "reddit"] } }, required: ["topic"] } } },
  { type: "function", function: { name: "credit_forecast", description: "How long the owner's credits will last at their real spending rate (today, this week, this month), and what that buys in 30-second films. Free. Use it when they ask about budget, runway or whether they can afford to make more.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "my_best", description: "What has worked best for the owner: their rated videos grouped by kind, model and length, with the average rating and the cost, so you can say what to do more of. Free.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "already_made", description: "Before you suggest a story or topic, check whether the owner already made something like it (by its title words) so you never repeat an idea. Free.", parameters: { type: "object", properties: { topic: { type: "string" } }, required: ["topic"] } } },
];

const POWER = ["secret", "never", "nobody", "stopped", "last", "finally", "why", "how", "truth", "hidden", "wrong", "mistake", "free", "only", "first", "impossible", "forgot", "lost", "found", "warning"];
function titleCheck(text) {
  const t = String(text || "").trim(); if (!t) return { error: "Send the title." };
  const w = words(t), fixes = []; let score = 50;
  if (t.length <= 60 && t.length >= 18) score += 12; else fixes.push(t.length > 60 ? `Too long (${t.length} characters): cut it under 60 so it is not clipped.` : `Very short (${t.length} characters): add the one concrete detail that makes it specific.`);
  if (/\d/.test(t)) score += 8; else fixes.push("No number: a figure or a count makes a title feel real.");
  const power = POWER.filter((p) => w.includes(p)); if (power.length) score += Math.min(12, power.length * 6); else fixes.push("No curiosity word: hint at what is hidden, wrong or about to change.");
  if (/\?$/.test(t) || /^(why|how|what|who|when)\b/i.test(t)) score += 6;
  if (t.replace(/[^A-Z]/g, "").length > t.length * 0.5 && t.length > 8) { score -= 12; fixes.push("Too much CAPS: it reads as shouting; capitalise only one word."); }
  if ((t.match(/[!?]{2,}|!/g) || []).length > 1) { score -= 8; fixes.push("Too many exclamation marks."); }
  if (/(^|\s)(video|story|clip|part \d)(\s|$)/i.test(t) && w.length < 5) { score -= 8; fixes.push("Generic words: say what actually happens."); }
  if (w.length > 12) { score -= 6; fixes.push("Over 12 words: the first five must carry it."); }
  score = Math.max(5, Math.min(98, score));
  return { text: short(t, 120), score, verdict: score >= 75 ? "strong" : score >= 55 ? "decent" : "weak", characters: t.length, words: w.length, fixes: fixes.slice(0, 3), note: "A rule-based check, not a view prediction." };
}

function scriptPacing(text, seconds) {
  const lines = [...String(text || "").matchAll(/\[(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*s\]\s*([^\n]+)/gi)].map((m) => ({ from: +m[1], to: +m[2], text: m[3].replace(/\|\s*VISUAL:.*$/i, "").trim() })).filter((l) => l.to > l.from);
  if (!lines.length) return { error: "Send the draft with its [0-5 s] times so the pace can be measured." };
  const per = lines.map((l) => ({ at: `${l.from}-${l.to} s`, words: words(l.text).length, words_per_second: +(words(l.text).length / (l.to - l.from)).toFixed(1) }));
  const total = Number(seconds) || lines[lines.length - 1].to, all = per.reduce((n, p) => n + p.words, 0), avg = +(all / total).toFixed(2);
  const sentences = lines.flatMap((l) => l.text.split(/(?<=[.!?])\s+/)), longest = sentences.reduce((b, s) => (words(s).length > words(b).length ? s : b), "");
  const notes = [];
  if (lines[0].from > 0.5) notes.push("The first line starts late: begin at 0 s.");
  const hookWords = words(lines[0].text).length; if (hookWords > 14) notes.push(`The opening line is ${hookWords} words: a hook should land in under 12.`); else if (hookWords < 4) notes.push("The opening line is very short: give it one concrete detail.");
  if (avg > 2.9) notes.push("Too fast: over 2.9 words a second is hard to follow; cut words."); else if (avg < 1.4) notes.push("Slow: under 1.4 words a second leaves dead air; add a line or trim the time.");
  for (const p of per) if (p.words_per_second > 3.4) notes.push(`${p.at} is rushed (${p.words_per_second} words a second).`);
  const gaps = lines.slice(1).filter((l, i) => l.from - lines[i].to > 1.5); if (gaps.length) notes.push("There is a gap of over 1.5 s between lines.");
  if (words(longest).length > 22) notes.push(`The longest sentence is ${words(longest).length} words: split it.`);
  const last = lines[lines.length - 1]; if (total - last.to > 1.5) notes.push("The story ends well before the length: the last line should run to the end.");
  if (!/[.!?"”]$/.test(last.text.trim())) notes.push("The last line does not end on a clear full stop: finish on a punch.");
  return { seconds: total, spoken_words: all, words_per_second: avg, verdict: notes.length ? "needs work" : "good pace", lines: per.slice(0, 12), longest_sentence_words: words(longest).length, fixes: notes.slice(0, 5) };
}

function hashtagPicks(trends, topic, platform) {
  const t = String(topic || "").trim(); if (!t) return { error: "Say the topic." };
  const posts = trends.list({ q: t, platform: platform || undefined, sort: "score", limit: 60 });
  if (!posts.length) return { error: "No saved posts match " + short(t, 40) + ". Run a trend search first, or try broader words." };
  const tags = new Map();
  for (const p of posts) for (const g of (p.tags || []).slice(0, 12)) { const k = String(g).toLowerCase(); const e = tags.get(k) || { tag: k, posts: 0, views: 0 }; e.posts++; e.views += Number(p.views) || 0; tags.set(k, e); }
  const ranked = [...tags.values()].filter((e) => e.tag.length > 2).map((e) => ({ tag: "#" + e.tag, used_in_posts: e.posts, avg_views: Math.round(e.views / e.posts) }))
    .sort((a, b) => b.used_in_posts - a.used_in_posts || b.avg_views - a.avg_views).slice(0, 12);
  if (!ranked.length) return { posts_checked: posts.length, error: "Those posts carry no hashtags." };
  return { topic: short(t, 40), posts_checked: posts.length, broad: ranked.filter((r) => r.used_in_posts >= Math.max(3, posts.length / 5)).slice(0, 3), niche: ranked.filter((r) => r.used_in_posts < Math.max(3, posts.length / 5)).slice(0, 5), all: ranked, tip: "Use 3 to 5 in total: one or two broad, the rest specific." };
}

async function creditForecast(spend, trends) {
  const s = await spend.openrouter(true); if (!s || s.balance == null) return { error: "The credit balance could not be read right now." };
  const cr = (usd) => Math.round(require("./money").aud(usd) * 100), bal = cr(s.balance); // AUD cents
  const perDay = Math.max(s.day || 0, (s.week || 0) / 7, (s.month || 0) / 30), rate = cr(perDay), recent = cr((s.week || 0) / 7), monthly = cr((s.month || 0) / 30);
  const days = rate > 0 ? Math.floor(bal / rate) : null;
  return { credits_left: bal, spent_today: cr(s.day), average_per_day_this_week: recent, average_per_day_this_month: monthly,
    days_left: days, runs_out_around: days == null ? null : new Date(Date.now() + days * 864e5).toISOString().slice(0, 10), films_30s_at_120_credits: Math.floor(bal / 120),
    advice: days == null ? "No spending yet, so no runway to estimate." : days < 5 ? "Low: top up soon or use 480p and shorter cuts." : days < 14 ? "Fine for now; plan a top up within two weeks." : "Comfortable at this pace." };
}

function myBest(history) {
  const all = history.list({ limit: 500 }).filter((r) => r.status !== "failed");
  const rated = all.filter((r) => r.rating != null); if (!all.length) return { error: "No finished videos yet." };
  const group = (keyf) => { const m = new Map(); for (const r of rated) { const k = keyf(r); if (!k) continue; const e = m.get(k) || { name: k, n: 0, sum: 0, cost: 0 }; e.n++; e.sum += Number(r.rating) || 0; e.cost += Number(r.cost) || 0; m.set(k, e); }
    return [...m.values()].filter((e) => e.n >= 1).map((e) => ({ name: e.name, videos: e.n, avg_rating: +(e.sum / e.n).toFixed(2), avg_cost_credits: Math.round((e.cost / e.n) * 100) })).sort((a, b) => b.avg_rating - a.avg_rating || b.videos - a.videos).slice(0, 4); };
  const bucket = (r) => (r.duration ? (r.duration <= 15 ? "up to 15 s" : r.duration <= 35 ? "16-35 s" : "over 35 s") : null);
  return { finished: all.length, rated: rated.length, median_seconds: median(all.map((r) => r.duration)), by_kind: group((r) => r.kind), by_model: group((r) => r.model && short(r.model, 40)), by_length: group(bucket),
    note: rated.length < 5 ? "Only " + rated.length + " rated: rate more videos in History so this gets reliable." : "Averages of the owner's own 1-5 ratings." };
}

function alreadyMade(history, topic) {
  const k = new Set(key(topic)); if (!k.size) return { error: "Say the topic." };
  const hits = history.list({ limit: 500 }).map((r) => { const rk = key(r.title); const shared = rk.filter((w) => k.has(w)); return { r, shared, score: shared.length / Math.max(2, Math.min(k.size, rk.length || 1)) }; })
    .filter((x) => x.shared.length >= 2 || (x.shared.length >= 1 && x.score >= 0.75)).sort((a, b) => b.score - a.score).slice(0, 4);
  return { topic: short(topic, 60), already_made: hits.length > 0, matches: hits.map((x) => ({ title: short(x.r.title, 80), kind: x.r.kind, days_ago: Math.round((Date.now() - x.r.t) / 864e5), rating: x.r.rating ?? null, shared_words: x.shared.slice(0, 4) })),
    advice: hits.length ? "Something close exists: change the character, place or twist, or make it a part 2." : "Nothing similar found: safe to make." };
}

const NAMES = new Set(TOOLS.map((t) => t.function.name));
async function run(name, a, deps) {
  const { history, trends, spend } = deps;
  switch (name) {
    case "title_check": return titleCheck(a.text);
    case "script_pacing": return scriptPacing(a.text, a.seconds);
    case "hashtag_picks": return trends ? hashtagPicks(trends, a.topic, a.platform) : { error: "Trend data is not available." };
    case "credit_forecast": return spend ? creditForecast(spend, trends) : { error: "Spend data is not available." };
    case "my_best": return history ? myBest(history) : { error: "History is not available." };
    case "already_made": return history ? alreadyMade(history, a.topic) : { error: "History is not available." };
  }
  return { error: "Unknown tool " + name };
}
module.exports = { TOOLS, NAMES, run, titleCheck, scriptPacing, hashtagPicks, creditForecast, myBest, alreadyMade };
