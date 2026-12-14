// One shape for a viral post, whatever the platform or provider called its fields.
// { key, platform, id, url, title, author, views, likes, comments, shares, duration, postedAt, tags, transcript }
const pick = (o, ...paths) => {
  for (const p of paths) {
    let v = o;
    for (const k of p.split(".")) { if (v == null) break; v = v[k]; }
    if (v != null && v !== "" && (typeof v !== "object" || Array.isArray(v))) return v; // a plain object is never the value wanted
  }
  return null;
};
const num = (v) => {
  if (v == null) return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = String(v).trim().toLowerCase().replace(/,/g, "").replace(/\s*(views?|likes?|plays?)$/, "");
  const m = /^([\d.]+)\s*([kmb])?$/.exec(s);
  if (!m) return 0;
  return Math.round(parseFloat(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1));
};
// seconds or milliseconds since 1970, or an ISO date; anything unreadable gives null
const when = (v) => {
  if (v == null || v === "") return null;
  if (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v))) { const n = +v; return n > 1e12 ? n : n > 1e9 ? n * 1000 : null; }
  const t = Date.parse(v); return Number.isFinite(t) ? t : null;
};
// "1:02", "PT1M2S" or seconds
const secs = (v) => {
  if (v == null) return null;
  if (typeof v === "number") return v;
  const s = String(v); let m;
  if ((m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(s))) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
  if (/^\d+(:\d+){1,2}$/.test(s)) return s.split(":").reduce((a, x) => a * 60 + +x, 0);
  return Number.isFinite(+s) ? +s : null;
};
// Some sources hand back text whose UTF-8 bytes were read as Windows-1252 ("Ã°Å¸" for an emoji, "â€™" for an apostrophe).
// Undo that when, and only when, the text turns back into valid UTF-8; anything else is returned untouched.
const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89, 0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e,
  0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f };
function repair(s) {
  if (!/[\u00c2-\u00f4][\u0080-\u00bf\u0152-\u203a\u2122\u20ac\u02c6\u02dc]/.test(s)) return s;
  const bytes = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 256) bytes.push(c); else if (CP1252[c] != null) bytes.push(CP1252[c]); else return s;
  }
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes)); } catch { return s; }
}
const clean = (s, n) => repair(String(s == null ? "" : s)).replace(/\s+/g, " ").trim().slice(0, n);

function normalize(platform, raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = pick(raw, "id", "video_id", "videoId", "aweme_id", "post_id", "name", "id.videoId");
  const url = pick(raw, "url", "link", "webVideoUrl", "permalink", "video_url", "shareUrl");
  if (!id && !url) return null;
  const sid = String(id || url);
  const tags = pick(raw, "hashtags", "tags", "textExtra");
  return {
    key: `${platform}:${sid}`, platform, id: sid,
    url: url ? String(url) : null,
    title: clean(pick(raw, "title", "text", "desc", "description", "caption", "snippet.title", "body", "selftext"), 300),
    author: clean(pick(raw, "author.handle", "author.displayName", "author.unique_id", "author.uniqueId", "author.name", "author", "channel.name", "channelTitle", "snippet.channelTitle", "channel", "username", "subreddit"), 80),
    views: num(pick(raw, "play_count", "playCount", "views", "view_count", "viewCount", "stats.playCount", "statistics.viewCount", "plays")),
    likes: num(pick(raw, "digg_count", "diggCount", "like_count", "likeCount", "likes", "stats.diggCount", "statistics.likeCount", "score", "ups")),
    comments: num(pick(raw, "comment_count", "commentCount", "comments", "num_comments", "stats.commentCount", "statistics.commentCount")),
    shares: num(pick(raw, "share_count", "shareCount", "shares", "stats.shareCount")),
    duration: secs(pick(raw, "durationSeconds", "duration", "video.duration", "lengthSeconds", "contentDetails.duration")),
    postedAt: when(pick(raw, "postedAt", "create_time", "createTime", "created_utc", "created_at", "createdAt", "published", "publishedAt", "snippet.publishedAt", "date", "uploadDate")),
    tags: (Array.isArray(tags) ? tags : []).map((x) => clean(typeof x === "string" ? x : x && (x.hashtagName || x.name || x.title), 40).replace(/^#/, "")).filter(Boolean).slice(0, 15),
    transcript: clean(pick(raw, "transcript", "captions"), 6000) || null,
  };
}

// the list of posts inside a provider's answer, whatever the answer called it
function itemsOf(res, depth = 0) {
  if (Array.isArray(res)) return res.filter((x) => x && typeof x === "object");
  if (!res || typeof res !== "object" || depth > 3) return [];
  const known = ["items", "results", "data", "videos", "posts", "output", "result"];
  for (const k of [...known, ...Object.keys(res).filter((k) => !known.includes(k))]) { // then whatever else it is called
    const inner = itemsOf(res[k], depth + 1);
    if (inner.length) return inner;
  }
  return [];
}

module.exports = { normalize, itemsOf, num, when, secs, repair };
