// Performance intelligence: which creative decisions do better on the owner's channel, from their real numbers.
// Nothing is stored here: a posted video's History record keeps where it was posted (posts) and its numbers (perf), read
// from the owner's own YouTube Analytics once a day (free, their own connection). TikTok's numbers need its video.list
// permission, which VD0's TikTok app does not have yet, so TikTok posts are counted but not measured.
//
// Each measured video gets a score against the owner's usual video (their median): more views and a higher share watched
// score above 0. Then each creative choice (kind, length, format, hook style, shot pace, model) is compared: videos with it
// against videos without it. How sure: one video says nothing (low, never shared); three or more each way is medium;
// six or more with most of them agreeing is high. Only medium and above reaches the agents.
const clean = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const DAY = 86400e3;
const median = (xs) => { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const RANK = { high: 3, medium: 2, low: 1 };

// the hook's style, from its first spoken line
function hookStyle(text) {
  const t = clean(text, 200).toLowerCase(); if (!t) return null;
  if (/\?\s*$|^(why|what|how|did you|have you|do you|is it|are you|can you|ever)\b/.test(t)) return "question";
  if (/\b\d+\b/.test(t)) return "number";
  if (/\b(stop|never|don'?t|nobody|no one|secret|mistake|wrong)\b/.test(t)) return "bold claim";
  if (/\b(i|my|me)\b/.test(t)) return "personal story";
  return "statement";
}
const lengthOf = (s) => !Number.isFinite(s) || s <= 0 ? null : s <= 15 ? "up to 15 s" : s <= 30 ? "16 to 30 s" : s <= 60 ? "31 to 60 s" : "over a minute";
const paceOf = (s) => !Number.isFinite(s) || s <= 0 ? null : s < 2.5 ? "fast cuts (under 2.5 s a shot)" : s <= 4.5 ? "medium cuts (2.5 to 4.5 s a shot)" : "long shots (over 4.5 s a shot)";
const KIND = { ugc: "UGC ads", story: "stories", short: "Shorts", clip: "clips", swap: "face swaps", motion: "motion videos", scene: "3D scenes", influencer: "influencer videos" };

/** The creative choices of one History record: [{ trait, value, label }]. */
function traitsOf(r = {}) {
  const out = [], add = (trait, value, label) => { if (value) out.push({ trait, value: clean(value, 60), label: clean(label, 120) }); };
  add("kind", r.kind, KIND[r.kind] || r.kind);
  const len = lengthOf(Number(r.duration)); add("length", len, "videos " + len + " long");
  if (r.format) add("format", String(r.format).toLowerCase(), "the " + String(r.format).toLowerCase() + " format");
  const hs = hookStyle(r.hook); if (hs) add("hook", hs, "a " + hs + " hook");
  const pace = paceOf(Number(r.shotSecs)); if (pace) add("pace", pace, pace);
  if (r.theme) add("theme", String(r.theme).toLowerCase(), "the " + String(r.theme).toLowerCase() + " look");
  if (r.model) add("model", r.model, "videos made with " + r.model);
  return out;
}

/** The posted, measured videos and what their choices did. records: History records. */
function summarize(records = [], { now = Date.now() } = {}) {
  const posted = records.filter((r) => Array.isArray(r.posts) && r.posts.length);
  const measured = posted.filter((r) => r.perf && r.perf.youtube && Number.isFinite(r.perf.youtube.views));
  const mv = median(measured.map((r) => r.perf.youtube.views)), mp = median(measured.map((r) => r.perf.youtube.avgPct));
  const videos = measured.map((r) => { const y = r.perf.youtube;
    const views = Math.log2((y.views + 1) / ((mv || 0) + 1)), watch = Number.isFinite(y.avgPct) && mp ? (y.avgPct - mp) / Math.max(10, mp) : 0;
    return { id: r.id, title: clean(r.title, 100), url: (r.posts.find((p) => p.platform === "youtube") || {}).url || null, views: y.views, avgPct: y.avgPct ?? null, hook: y.hook ?? null,
      score: +(0.5 * views + 0.5 * watch * 2).toFixed(3), traits: traitsOf(r), posted: Math.min(...r.posts.map((p) => p.at || now)) }; });
  const findings = [];
  if (videos.length >= 4) {
    const keys = new Map(); videos.forEach((v) => v.traits.forEach((t) => keys.set(t.trait + ":" + t.value, t)));
    for (const [key, t] of keys) {
      const yes = videos.filter((v) => v.traits.some((x) => x.trait + ":" + x.value === key)), no = videos.filter((v) => !yes.includes(v));
      if (!yes.length || no.length < 1) continue;
      const mean = (xs) => xs.reduce((a, v) => a + v.score, 0) / xs.length, effect = +(mean(yes) - (no.length ? mean(no) : 0)).toFixed(3);
      if (Math.abs(effect) < 0.25) continue;
      const agree = yes.filter((v) => Math.sign(v.score - mean(no)) === Math.sign(effect)).length / yes.length;
      const confidence = yes.length >= 6 && no.length >= 3 && agree >= 0.75 ? "high" : yes.length >= 3 && no.length >= 2 && agree >= 0.6 ? "medium" : "low";
      const better = effect > 0, pct = Math.round((2 ** Math.abs(effect) - 1) * 100);
      findings.push({ id: "perf-" + key.replace(/[^a-z0-9]+/gi, "-").toLowerCase(), trait: t.trait, value: t.value, label: t.label, n: yes.length, others: no.length, effect, agree: +agree.toFixed(2), confidence, better,
        text: `On their channel, ${t.label} do ${better ? "better" : "worse"} than their usual video (about ${pct}% ${better ? "above" : "below"}, ${yes.length} video${yes.length === 1 ? "" : "s"}).`,
        advice: better ? `Lean towards ${t.label}: they do better on this channel.` : `Avoid ${t.label} unless asked: they do worse on this channel.`,
        evidence: yes.slice(0, 3).map((v) => `${v.title}: ${v.views} views${v.avgPct != null ? ", " + Math.round(v.avgPct) + "% watched" : ""}`) });
    }
    findings.sort((a, b) => RANK[b.confidence] - RANK[a.confidence] || Math.abs(b.effect) - Math.abs(a.effect));
  }
  return { posted: posted.length, measured: videos.length, tiktokPosted: posted.filter((r) => r.posts.some((p) => p.platform === "tiktok")).length,
    median: { views: mv, avgPct: mp }, videos: videos.sort((a, b) => b.posted - a.posted).slice(0, 50), findings,
    note: videos.length < 4 ? `Performance is learnt once 4 posted videos have YouTube numbers (${videos.length} so far).` : null };
}

/** What performs, as a brief for an agent: medium and high only, at most three lines. */
function brief(sum, { max = 3 } = {}) {
  const ls = (sum && sum.findings || []).filter((f) => RANK[f.confidence] >= RANK.medium).slice(0, max);
  return ls.length ? "WHAT PERFORMS ON THEIR CHANNEL (from their real YouTube numbers; a guide, not a rule):\n" + ls.map((f) => "- " + f.advice + ` (${f.n} videos, ${f.confidence} confidence)`).join("\n") : "";
}

/** A posted YouTube video's numbers, once it has been up a day, at most once a day. stats(videoId) reads YouTube Analytics. */
async function refresh({ history, stats, now = Date.now(), max = 20 } = {}) {
  if (!history || typeof stats !== "function") return { read: 0 };
  let read = 0;
  for (const r of history.list({ limit: 1000 })) {
    if (read >= max) break;
    const yt = (r.posts || []).find((p) => p.platform === "youtube" && p.videoId); if (!yt) continue;
    if (now - (yt.at || 0) < DAY) continue; // too new to judge
    if (r.perf && r.perf.youtube && now - (r.perf.youtube.at || 0) < DAY) continue;
    try { const s = await stats(yt.videoId); if (s && Number.isFinite(s.views)) { history.put(r.id, { perf: { ...(r.perf || {}), youtube: { ...s, at: now } } }); read++; } }
    catch (e) { if (/not connected|invalid_grant|unauthor/i.test(String(e.message))) break; }
  }
  return { read };
}

module.exports = { traitsOf, hookStyle, summarize, brief, refresh };
