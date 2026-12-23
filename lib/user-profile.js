// How the owner works, learnt from what they actually make: their defaults per kind of video (length, frame, size, model,
// look, budget), how often they keep or remake, and when they make things. Plain counting, no AI call, nothing sent anywhere.
//
// Repeated behaviour is evidence, not an instruction: each habit carries its confidence (how many videos, how consistent),
// habits are kept per context (ads are not stories), and Core uses them as starting points that the owner can always change.
// Nothing personal is inferred: only creative choices.
const LABEL = { ugc: "product ads", ad: "product ads", story: "Story films", clip: "single clips", short: "Shorts", effect: "effects", motion: "motion copies", swap: "face swaps", poses: "poses", estudio: "explainers", influencer: "influencer clips" };
// the first that matches wins: the most specific looks first
const LOOKS = [["animated", /\b(anime|cartoon|pixar|animated|toon|clay)\b/i], ["creator-style", /\b(ugc|talking head|selfie|creator|vertical smartphone)\b/i], ["documentary", /\b(documentary|archival|narrator)\b/i],
  ["cinematic", /\b(cinematic|film grain|anamorphic|35mm|dolly)\b/i], ["realistic", /\b(photoreal|realistic|real skin|true-to-life|authentic)\b/i]];
const HOURS = [["at night", 0, 5], ["in the morning", 5, 12], ["in the afternoon", 12, 17], ["in the evening", 17, 24]];

const top = (values) => {
  const m = new Map();
  for (const v of values) if (v != null && v !== "") m.set(v, (m.get(v) || 0) + 1);
  const [value, n] = [...m].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  return { value, n, of: values.filter((v) => v != null && v !== "").length };
};
// high: 5+ videos and 70%+ of them; medium: 3+ and 60%+; else low (not used)
const confidence = ({ n, of }) => (n >= 5 && n / of >= 0.7 ? "high" : n >= 3 && n / of >= 0.6 ? "medium" : "low");
const bucket = (s) => (s == null ? null : s <= 8 ? "up to 8 s" : s <= 15 ? "10-15 s" : s <= 30 ? "20-30 s" : s <= 70 ? "about a minute" : "over a minute");

function contextOf(r) {
  const k = String(r.kind || "clip").toLowerCase();
  return LABEL[k] ? (k === "ad" ? "ugc" : k) : "clip";
}
// one video record -> the choices it shows
function choices(r) {
  const body = (r.retry && r.retry.body) || {};
  const words = [r.title, body.prompt, r.theme].filter(Boolean).join(" ");
  const look = LOOKS.find(([, re]) => re.test(words));
  return { seconds: Number(r.duration) || Number(body.duration) || null, aspect: body.aspect_ratio || body.aspect || null, res: r.res || body.resolution || null,
    model: r.model || body.model || null, look: look ? look[0] : null, theme: r.theme || null, cost: Number(r.cost) || null, ok: r.status === "completed", hour: r.t ? new Date(r.t).getHours() : null };
}

/** records: history records (newest last or any order); ads: Ad Maker jobs; names(id) -> model name. */
function build(records = [], { ads = [], names = (id) => id, now = Date.now() } = {}) {
  const recent = records.filter((r) => r && r.t && now - r.t < 180 * 86400e3); // the last six months: tastes change
  const by = new Map();
  for (const r of recent) { const c = contextOf(r); (by.get(c) || by.set(c, []).get(c)).push(choices(r)); }
  const contexts = [...by].map(([ctx, list]) => {
    const habit = (key, fmt = (v) => v) => { const t = top(list.map((x) => x[key])); return t.value == null ? null : { value: fmt(t.value), n: t.n, of: t.of, confidence: confidence(t) }; };
    const costs = list.map((x) => x.cost).filter(Number.isFinite).sort((a, b) => a - b);
    return { context: ctx, label: LABEL[ctx], videos: list.length, kept: list.filter((x) => x.ok).length,
      length: habit("seconds", bucket), aspect: habit("aspect"), resolution: habit("res"), model: habit("model", names), look: habit("look"), theme: habit("theme"),
      typicalCost: costs.length ? +costs[Math.floor(costs.length / 2)].toFixed(2) : null };
  }).sort((a, b) => b.videos - a.videos);
  const hour = top(recent.map((r) => (r.t ? HOURS.find(([, a, b]) => new Date(r.t).getHours() >= a && new Date(r.t).getHours() < b)[0] : null)));
  const adList = ads.filter((j) => j && j.createdAt && now - j.createdAt < 180 * 86400e3);
  const adHabits = adList.length ? { ads: adList.length, length: (() => { const t = top(adList.map((j) => j.seconds + " s")); return { value: t.value, n: t.n, of: t.of, confidence: confidence(t) }; })(),
    creator: (() => { const t = top(adList.map((j) => j.creator || null)); return t.value ? { value: t.value, n: t.n, of: t.of, confidence: confidence(t) } : null; })(),
    budget: (() => { const b = adList.map((j) => j.credits).filter(Number.isFinite).sort((a, b) => a - b); return b.length ? b[Math.floor(b.length / 2)] : null; })(),
    finished: adList.filter((j) => j.status === "done").length } : null;
  return { videos: recent.length, contexts, when: hour.value ? { value: hour.value, confidence: confidence(hour) } : null, ads: adHabits, at: now };
}

/** The lines Core reads: only habits it can trust (medium or high), per context, with how sure it is. */
function promptText(p) {
  if (!p || p.videos < 3) return "";
  const say = (h, what) => (h && h.confidence !== "low" ? `${what} ${h.value} (${h.n} of ${h.of}${h.confidence === "high" ? "" : ", fairly sure"})` : null);
  const lines = p.contexts.filter((c) => c.videos >= 3).slice(0, 5).map((c) => {
    const bits = [say(c.length, "usually"), say(c.aspect, "frame"), say(c.resolution, "at"), say(c.look, "look"), say(c.model, "on"), c.typicalCost != null ? `about ${require("./money").credits(c.typicalCost)} credits each` : null].filter(Boolean);
    return bits.length ? `- ${c.label[0].toUpperCase() + c.label.slice(1)} (${c.videos} made, ${c.kept} finished): ${bits.join(", ")}.` : null;
  }).filter(Boolean);
  if (p.ads) {
    const bits = [say(p.ads.length, "mostly"), p.ads.creator && say(p.ads.creator, "with"), p.ads.budget ? `budget around ${p.ads.budget} credits` : null].filter(Boolean);
    if (bits.length) lines.push(`- Ads from a product link (${p.ads.ads}, ${p.ads.finished} finished): ${bits.join(", ")}.`);
  }
  if (p.when && p.when.confidence !== "low") lines.push(`- Usually makes videos ${p.when.value}.`);
  if (!lines.length) return "";
  return ["HOW THE OWNER USUALLY WORKS (learnt from the videos they made; defaults, not rules):", ...lines,
    "Use these as the starting choice when they don't say, and never as a reason to refuse what they ask. Mention it in a few words only when it saves them a choice or explains a pick (\"15 s vertical, like your last ads\"); not in every reply. What they tell you outranks this."].join("\n");
}

module.exports = { build, promptText, confidence, choices, contextOf };
