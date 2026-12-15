// Published videos the owner asked the Agent to follow. The owner pastes the link of a post (YouTube or TikTok); the Agent
// reads its public numbers (views, likes, comments) now, at about 1 day and at about 7 days, and at 7 days it writes what
// it saw as a suggestion for Intelligence. The owner still approves every suggestion. Nothing here posts or changes anything.
const path = require("path");
const crypto = require("crypto");
const { persistentMap } = require("./store");

const DAY = 864e5, MAX_VIDEOS = 40, MAX_SNAPS = 20;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

// the platform and the video's own id, from a pasted link
function parseLink(raw) {
  const s = String(raw || "").trim(); let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s); } catch { return null; }
  const host = u.hostname.replace(/^(www|m)\./, "").toLowerCase(), parts = u.pathname.split("/").filter(Boolean);
  if (host === "youtu.be" && parts[0]) return { platform: "youtube", vid: parts[0], url: "https://www.youtube.com/watch?v=" + parts[0] };
  if (/(^|\.)youtube\.com$/.test(host)) {
    const v = u.searchParams.get("v") || (["shorts", "live", "embed"].includes(parts[0]) ? parts[1] : null);
    return v && /^[\w-]{6,20}$/.test(v) ? { platform: "youtube", vid: v, url: "https://www.youtube.com/watch?v=" + v } : null;
  }
  if (/(^|\.)tiktok\.com$/.test(host)) {
    const i = parts.indexOf("video"), handle = parts[0] && parts[0].startsWith("@") ? parts[0] : null;
    return i >= 0 && /^\d{8,25}$/.test(parts[i + 1] || "") ? { platform: "tiktok", vid: parts[i + 1], handle, url: u.origin + "/" + (handle ? handle + "/" : "") + "video/" + parts[i + 1] } : null;
  }
  return null;
}

function createTracker(DATA, { trends, notes, now = Date.now } = {}) {
  const m = persistentMap(path.join(DATA, "agent", "tracked.json"), { max: 100 });
  const all = () => [...m.values()].sort((a, b) => b.added - a.added);
  const idOf = (p) => "v" + crypto.createHash("sha1").update(p.platform + ":" + p.vid).digest("hex").slice(0, 10);

  // one reading of a video's public numbers; null when the data service did not return that exact video
  async function read(v) {
    if (!trends || !trends.lookup) return null;
    const queries = v.platform === "youtube" ? [v.vid] : [v.url, v.handle].filter(Boolean);
    for (const q of queries) {
      const posts = await trends.lookup({ platform: v.platform, query: q, limit: v.platform === "youtube" ? 5 : 20 });
      const hit = (posts || []).find((p) => String(p.id) === String(v.vid) || String(p.url || "").includes(v.vid));
      if (hit) return { t: now(), views: num(hit.views), likes: num(hit.likes), comments: num(hit.comments), title: hit.title || null };
    }
    return null;
  }

  const median = (arr) => { const a = arr.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
  const last = (v) => v.snaps[v.snaps.length - 1] || null;
  const at = (v, d) => { const target = v.added + d * DAY; return v.snaps.filter((s) => s.t >= target - 0.5 * DAY).sort((a, b) => a.t - b.t)[0] || null; }; // the first reading near that age

  function summary(v) {
    const l = last(v), d1 = v.done.d1 || null, d7 = v.done.d7 || null;
    return { id: v.id, platform: v.platform, url: v.url, title: v.title || null, days_ago: +((now() - v.added) / DAY).toFixed(1),
      views: l ? l.views : null, likes: l ? l.likes : null, comments: l ? l.comments : null, day1_views: d1 ? d1.views : null, day7_views: d7 ? d7.views : null,
      status: v.missing ? "not found on the platform (private, deleted or not in the data service)" : d7 ? "7-day result in" : d1 ? "1-day result in" : "waiting for day 1" };
  }

  // what the 7-day number means next to the owner's other tracked videos, as a suggestion they can approve
  function lesson(v) {
    if (!notes) return null;
    const mine = all().filter((x) => x.id !== v.id && x.done.d7).map((x) => x.done.d7.views);
    const base = median(mine), views = v.done.d7.views, name = (v.title || v.url).slice(0, 70);
    if (views == null) return null;
    const text = base
      ? `"${name}" reached ${views.toLocaleString("en-US")} views in 7 days, ${views >= base ? "above" : "below"} your usual ${Math.round(base).toLocaleString("en-US")}. ${views >= base ? "Make more like it." : "Change what is different about it next time."}`
      : `"${name}" reached ${views.toLocaleString("en-US")} views in 7 days. This is the first 7-day result, so it is the baseline for your next videos.`;
    return notes.add({ text, evidence: `${v.platform} ${v.url}: ${views} views, ${v.done.d7.likes ?? "?"} likes at day 7` });
  }

  async function snap(v, label) {
    let s; try { s = await read(v); } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 120) }; }
    if (!s) { v.missing = true; m.set(v.id, v); return { ok: false, error: "not found" }; }
    v.missing = false; if (!v.title && s.title) v.title = s.title.slice(0, 120);
    v.snaps.push({ t: s.t, views: s.views, likes: s.likes, comments: s.comments }); v.snaps = v.snaps.slice(-MAX_SNAPS);
    if (label && !v.done[label]) v.done[label] = { t: s.t, views: s.views, likes: s.likes, comments: s.comments };
    m.set(v.id, v);
    return { ok: true, views: s.views };
  }

  return {
    parseLink,
    list: () => all().map(summary),
    // start following one post; the first reading is taken now
    async add({ url, title } = {}) {
      const p = parseLink(url);
      if (!p) return { ok: false, reason: "That link is not a YouTube or TikTok video link." };
      const id = idOf(p), had = m.get(id);
      if (had) return { ok: true, already: true, video: summary(had) };
      if (all().length >= MAX_VIDEOS) return { ok: false, reason: `You already follow ${MAX_VIDEOS} videos. Remove one first.` };
      const v = { id, platform: p.platform, vid: p.vid, handle: p.handle || null, url: p.url, title: String(title || "").slice(0, 120) || null, added: now(), snaps: [], done: {}, missing: false };
      m.set(id, v);
      const r = await snap(v, null);
      return { ok: true, video: summary(m.get(id)), reading: r.ok ? "taken" : r.error };
    },
    remove(which) { const v = all().find((x) => x.id === which || x.url === which); if (!v) return false; m.delete(v.id); return true; },
    // take the readings that are due (about 1 day and 7 days after the video was added); the 7-day one becomes a suggestion
    async checkDue({ force = false } = {}) {
      const out = [];
      for (const v of all().slice(0, 15)) {
        const age = (now() - v.added) / DAY;
        let label = null;
        if (!v.done.d7 && age >= 7) label = "d7"; else if (!v.done.d1 && age >= 1) label = "d1";
        if (!label && !force) continue;
        const r = await snap(v, label);
        if (r.ok && label === "d7") lesson(m.get(v.id));
        out.push({ id: v.id, label: label || "now", ok: r.ok });
      }
      return out;
    },
  };
}
module.exports = { createTracker, parseLink };
