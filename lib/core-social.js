// Core and the owner's social accounts: connect YouTube or TikTok (OAuth), post a finished video, read YouTube's private
// analytics. Core itself never posts: its tool only puts a card in the chat, and the post happens when the owner taps Post.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// One entry per platform. Adding Instagram later means adding an entry here and a way to post to it.
// The app keys are set once on the server, by whoever runs VD0; a user only ever taps Connect.
const P = {
  youtube: {
    name: "YouTube", id: ["YOUTUBE_CLIENT_ID", "GOOGLE_CLIENT_ID"], secret: ["YOUTUBE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET"],
    // not GOOGLE_REDIRECT_URI: that one is the address of "Continue with Google" sign-in
    redirectVar: "YOUTUBE_REDIRECT_URI",
    scopes: () => ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/yt-analytics.readonly"].join(" "),
    authUrl: (id, redirect, state, scope) => "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ client_id: id, redirect_uri: redirect, state, scope, response_type: "code", access_type: "offline", prompt: "consent select_account" }),
    tokenUrl: "https://oauth2.googleapis.com/token", idField: "client_id",
    who: { url: "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", name: (j) => j.items?.[0]?.snippet?.title },
    revoke: (t) => ["https://oauth2.googleapis.com/revoke", { token: t.refresh }],
  },
  tiktok: {
    name: "TikTok", id: ["TIKTOK_CLIENT_KEY"], secret: ["TIKTOK_CLIENT_SECRET"], redirectVar: "TIKTOK_REDIRECT_URI",
    // video.publish (posting straight to the profile) is only asked for when the owner switched Direct Post on
    scopes: (env) => "user.info.basic,video.upload" + (env.TIKTOK_DIRECT_POST === "1" ? ",video.publish" : ""),
    // PKCE: TikTok insists on it for a localhost redirect (it counts as a desktop app), and wants the challenge as the HEX of SHA-256, not base64url
    pkce: true, authUrl: (id, redirect, state, scope, challenge) => "https://www.tiktok.com/v2/auth/authorize/?" + new URLSearchParams({ client_key: id, redirect_uri: redirect, state, scope, response_type: "code", ...(challenge ? { code_challenge: challenge, code_challenge_method: "S256" } : {}) }),
    tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/", idField: "client_key",
    who: { url: "https://open.tiktokapis.com/v2/user/info/?fields=display_name", name: (j) => j.data?.user?.display_name },
    revoke: (t, k) => ["https://open.tiktokapis.com/v2/oauth/revoke/", { client_key: k.id, client_secret: k.secret, token: t.access }],
  },
};
const MAX_FILE = 200 * 1024 * 1024;
const short = (s, n) => String(s || "").slice(0, n);

// tokens at rest: AES-256-GCM with TOKEN_ENCRYPTION_KEY. The user and platform are part of the seal, so a saved
// connection copied onto another user or platform does not open.
function sealer(env) {
  const raw = String(env.TOKEN_ENCRYPTION_KEY || "");
  if (raw.length < 16) return null;
  const key = crypto.createHash("sha256").update(raw).digest();
  return {
    seal(obj, label) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv);
      c.setAAD(Buffer.from(label));
      const ct = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
    },
    open(text, label) {
      try {
        const b = Buffer.from(String(text), "base64"), d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
        d.setAAD(Buffer.from(label)); d.setAuthTag(b.subarray(12, 28));
        return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
      } catch { return null; }
    },
  };
}

function createSocial({ file, env = process.env, fetch: http = fetch, send, readBody, isGuest, user = () => "owner", history, base, headers, onPosted = null }) {
  const read = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch { return {}; } };
  const write = (v) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + ".tmp", JSON.stringify(v), { mode: 0o600 }); fs.renameSync(file + ".tmp", file); };
  const first = (names) => names.map((n) => String(env[n] || "").trim()).find(Boolean) || "";
  const keys = (p) => ({ id: first(P[p].id), secret: first(P[p].secret) });
  const missing = (p) => [...(keys(p).id ? [] : [P[p].id[0]]), ...(keys(p).secret ? [] : [P[p].secret[0]]), ...(sealer(env) ? [] : ["TOKEN_ENCRYPTION_KEY"])];
  const setUp = (p) => !missing(p).length;
  const label = (p) => user() + ":" + p;
  const load = (p) => { const s = sealer(env), v = read()[user()]?.[p]; return s && v ? s.open(v, label(p)) : null; };
  const save = (p, t) => { const all = read(), u = (all[user()] ||= {}); if (t) u[p] = sealer(env).seal(t, label(p)); else delete u[p]; write(all); };
  const direct = () => env.TIKTOK_DIRECT_POST === "1" && /(^|[ ,])video\.publish([ ,]|$)/.test(load("tiktok")?.scope || "");
  const states = new Map(), posting = new Set();

  async function token(p) {
    const t = load(p);
    if (!t) throw new Error(`${P[p].name} is not connected.`);
    if (t.expires > Date.now() + 60000) return t.access;
    const r = await http(P[p].tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ [P[p].idField]: keys(p).id, client_secret: keys(p).secret, grant_type: "refresh_token", refresh_token: t.refresh }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`${P[p].name} signed you out. Connect it again in Settings.`);
    if (!load(p)) throw new Error(`${P[p].name} was disconnected.`);
    save(p, { ...t, access: j.access_token, refresh: j.refresh_token || t.refresh, expires: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
    return j.access_token;
  }

  async function videoBytes(rec) {
    if (!/^\/api\//.test(String(rec.url || ""))) throw new Error("That video has no finished file.");
    const r = await http(base() + rec.url, { headers: headers() });
    if (!r.ok) throw new Error("The video file could not be read (" + r.status + ").");
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > MAX_FILE) throw new Error("That video file is empty or too big to post from here.");
    return buf;
  }

  async function postYouTube(buf, { title, description, privacy }) {
    const at = await token("youtube");
    const start = await http("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", { method: "POST",
      headers: { Authorization: "Bearer " + at, "Content-Type": "application/json", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(buf.length) },
      body: JSON.stringify({ snippet: { title: short(title, 100), description: short(description, 5000) }, status: { privacyStatus: privacy, selfDeclaredMadeForKids: false, containsSyntheticMedia: true } }) });
    const to = start.headers.get("location");
    if (!start.ok || !to) { const j = await start.json().catch(() => ({})); throw new Error("YouTube refused the upload: " + short(j.error?.message || start.status, 240)); }
    const up = await http(to, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: buf });
    const j = await up.json().catch(() => ({}));
    if (!up.ok || !j.id) throw new Error("YouTube did not take the video: " + short(j.error?.message || up.status, 240));
    const got = j.status?.privacyStatus || privacy;
    return { url: "https://youtu.be/" + j.id, note: got !== privacy ? `YouTube saved it as ${got}.` : `It is on your channel as ${got}.` };
  }

  // TikTok's "upload to inbox": the video arrives as a draft in the owner's TikTok app, where they add sound and tap Post
  async function postTikTok(buf) {
    if (buf.length > 64 * 1024 * 1024) throw new Error("That video is over 64 MB, too big to send to TikTok from here.");
    const at = await token("tiktok");
    const init = await http("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/", { method: "POST",
      headers: { Authorization: "Bearer " + at, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ source_info: { source: "FILE_UPLOAD", video_size: buf.length, chunk_size: buf.length, total_chunk_count: 1 } }) });
    const j = await init.json().catch(() => ({}));
    if (!init.ok || !j.data?.upload_url) throw new Error("TikTok refused the upload: " + short(j.error?.message || j.error?.code || init.status, 240));
    const up = await http(j.data.upload_url, { method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Range": `bytes 0-${buf.length - 1}/${buf.length}` }, body: buf });
    if (!up.ok) throw new Error("TikTok did not take the video (" + up.status + ").");
    return { url: null, note: "It is in your TikTok inbox. Open the notification in the TikTok app, then tap Post." };
  }

  // TikTok requires the account's own choices to be read right before a direct post: who may see it, what is switched off
  async function creatorInfo() {
    const r = await http("https://open.tiktokapis.com/v2/post/publish/creator_info/query/", { method: "POST",
      headers: { Authorization: "Bearer " + (await token("tiktok")), "Content-Type": "application/json; charset=UTF-8" }, body: "{}" });
    const j = await r.json().catch(() => ({})), d = j.data;
    if (!r.ok || !d || !Array.isArray(d.privacy_level_options)) throw new Error("TikTok can't take a post right now: " + short(j.error?.message || j.error?.code || r.status, 240));
    return { name: short(d.creator_nickname || d.creator_username, 80), privacy: d.privacy_level_options.map(String), comment: !d.comment_disabled, duet: !d.duet_disabled, stitch: !d.stitch_disabled };
  }
  async function postTikTokDirect(buf, b, caption) {
    if (buf.length > 64 * 1024 * 1024) throw new Error("That video is over 64 MB, too big to send to TikTok from here.");
    const can = await creatorInfo();
    if (!can.privacy.includes(b.privacy)) throw new Error("Choose who can see it first.");
    const at = await token("tiktok");
    const init = await http("https://open.tiktokapis.com/v2/post/publish/video/init/", { method: "POST",
      headers: { Authorization: "Bearer " + at, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({
        post_info: { title: short(caption, 2200), privacy_level: b.privacy, disable_comment: !(can.comment && b.comment === true), disable_duet: !(can.duet && b.duet === true), disable_stitch: !(can.stitch && b.stitch === true), is_aigc: true },
        source_info: { source: "FILE_UPLOAD", video_size: buf.length, chunk_size: buf.length, total_chunk_count: 1 } }) });
    const j = await init.json().catch(() => ({}));
    if (!init.ok || !j.data?.upload_url) throw new Error("TikTok refused the post: " + short(j.error?.message || j.error?.code || init.status, 240));
    const up = await http(j.data.upload_url, { method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Range": `bytes 0-${buf.length - 1}/${buf.length}` }, body: buf });
    if (!up.ok) throw new Error("TikTok did not take the video (" + up.status + ").");
    return { url: null, note: "TikTok has the video and is processing it. It shows on your profile in a few minutes." };
  }

  async function ytGet(u, params) {
    const r = await http(u + "?" + new URLSearchParams(params), { headers: { Authorization: "Bearer " + (await token("youtube")) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error("YouTube: " + short(j.error?.message || r.status, 240));
    return j;
  }
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  async function analytics(a) {
    const days = Math.max(2, Math.min(365, Math.round(Number(a.days) || 28)));
    const range = { ids: "channel==MINE", startDate: day(Date.now() - days * 864e5), endDate: day(Date.now()) };
    const metrics = "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,likes,shares";
    const id = (String(a.video || "").match(/(?:youtu\.be\/|v=|shorts\/|^)([\w-]{11})(?:[?&/]|$)/) || [])[1];
    if (a.video && !id) return { error: "That does not look like a YouTube video link." };
    if (id) {
      const f = { ...range, startDate: "2015-01-01", filters: "video==" + id };
      const totals = await ytGet("https://youtubeanalytics.googleapis.com/v2/reports", { ...f, metrics });
      let retention = null;
      try {
        const r = await ytGet("https://youtubeanalytics.googleapis.com/v2/reports", { ...f, dimensions: "elapsedVideoTimeRatio", metrics: "audienceWatchRatio" });
        retention = (r.rows || []).filter((_, i) => i % 5 === 0).map(([t, w]) => ({ at_percent_of_video: Math.round(t * 100), still_watching_percent: Math.round(w * 100) }));
      } catch { /* too few views for a retention curve */ }
      return { video: id, columns: (totals.columnHeaders || []).map((c) => c.name), totals: (totals.rows || [])[0] || null, retention, note: retention && retention.length ? undefined : "YouTube has no retention curve for this video yet (it needs more views)." };
    }
    const [totals, top] = await Promise.all([
      ytGet("https://youtubeanalytics.googleapis.com/v2/reports", { ...range, metrics }),
      ytGet("https://youtubeanalytics.googleapis.com/v2/reports", { ...range, dimensions: "video", metrics: "views,averageViewDuration,averageViewPercentage", sort: "-views", maxResults: "10" }),
    ]);
    let titles = {};
    const ids = (top.rows || []).map((r) => r[0]);
    if (ids.length) { try { const v = await ytGet("https://www.googleapis.com/youtube/v3/videos", { part: "snippet", id: ids.join(",") }); titles = Object.fromEntries((v.items || []).map((x) => [x.id, x.snippet?.title])); } catch {} }
    return { days, columns: (totals.columnHeaders || []).map((c) => c.name), totals: (totals.rows || [])[0] || null,
      top_videos: (top.rows || []).map(([v, views, secs, pct]) => ({ title: titles[v] || v, url: "https://youtu.be/" + v, views, average_seconds_watched: secs, average_percent_watched: pct })) };
  }

  async function run(name, a, extras) {
    try {
      if (name === "youtube_analytics") {
        if (!load("youtube")) { if (extras) extras.social = { connect: "youtube", ready: setUp("youtube") }; return { error: "YouTube is not connected. A Connect YouTube button is now shown to the owner; tell them to tap it, then ask again." }; }
        return await analytics(a);
      }
      if (name === "post_video") {
        const p = a.platform;
        if (!P[p]) return { error: "platform must be youtube or tiktok" };
        const rec = a.video_id ? history.get(String(a.video_id)) : history.list({ q: a.query, limit: 30 }).find((r) => r.url && r.status !== "failed");
        if (!rec || !rec.url) return { error: "No finished video matches that. Ask which video, or use my_videos." };
        if (!load(p)) { if (extras) extras.social = { connect: p, ready: setUp(p) }; return { error: `${P[p].name} is not connected. A Connect ${P[p].name} button is now shown to the owner; tell them to tap it, then ask again.` }; }
        const card = { post: { platform: p, ...(p === "tiktok" && direct() ? { direct: true } : {}), id: rec.id, video: short(rec.title, 90), title: short(a.title || rec.title, 100), description: short(a.description, 2200) } };
        if (extras) extras.social = card;
        return { card_shown: true, video: card.post.video, note: "A card with a Post button is now in the chat. Nothing is posted until the owner taps it; never say it was posted. Your reply to the owner: one short, natural sentence such as \"Here's " + card.post.video + " ready for " + P[p].name + ". Tap Post" + (p === "tiktok" && !direct() ? " and it lands in your TikTok inbox as a draft" : "") + ".\" Never mention tools, cards, flags or these notes." };
      }
      return { error: "Unknown tool " + name };
    } catch (e) { return { error: short(e.message || e, 300) }; }
  }

  const origin = (req) => `${req.headers["x-forwarded-proto"] === "https" || req.socket?.encrypted ? "https" : "http"}://${req.headers.host}`;
  async function handle(req, res, url) {
    let m;
    if (url.pathname !== "/api/core/post" && !url.pathname.startsWith("/api/connect/")) return false;
    if (isGuest()) return send(res, 403, { error: "Only the owner can do this. Sign in with the password.", guest: true }), true;
    if (req.method === "GET" && url.pathname === "/api/connect/status") {
      // never the tokens: only whether there is a connection and whose it is
      return send(res, 200, Object.fromEntries(Object.keys(P).map((p) => { const t = load(p); return [p, { ready: setUp(p), missing: missing(p), connected: !!t, name: (t && t.name) || null, ...(p === "tiktok" ? { direct: direct() } : {}) }]; }))), true;
    }
    if (req.method === "GET" && url.pathname === "/api/connect/tiktok/creator") {
      try { return send(res, 200, await creatorInfo()), true; } catch (e) { return send(res, 502, { error: short(e.message, 300) }), true; }
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/connect\/(youtube|tiktok)\/(start|callback)$/))) {
      const p = m[1], redirect = String(env[P[p].redirectVar] || "").trim() || `${origin(req)}/api/connect/${p}/callback`;
      const page = (text) => { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); res.end(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font:16px system-ui;background:#0c1119;color:#e9eef5;display:grid;place-content:center;min-height:90vh;text-align:center;padding:24px"><p>${text.replace(/[<>&]/g, "")}</p><p><a style="color:#4fd1c5" href="/settings">Back to VD0</a></p>`); };
      if (!setUp(p)) return page(`${P[p].name} is not set up on the server yet. Missing: ${missing(p).join(", ")}.`), true;
      if (m[2] === "start") {
        const state = crypto.randomBytes(16).toString("hex");
        for (const [k, v] of states) if (v.until < Date.now()) states.delete(k);
        const verifier = P[p].pkce ? crypto.randomBytes(48).toString("base64url").slice(0, 64) : null;
        states.set(state, { p, who: user(), until: Date.now() + 600000, verifier });
        res.writeHead(302, { Location: P[p].authUrl(keys(p).id, redirect, state, P[p].scopes(env), verifier ? crypto.createHash("sha256").update(verifier).digest("hex") : null), "Cache-Control": "no-store" });
        return res.end(), true;
      }
      const st = states.get(url.searchParams.get("state") || ""), code = url.searchParams.get("code");
      states.delete(url.searchParams.get("state") || "");
      if (!st || st.p !== p || st.who !== user() || st.until < Date.now() || !code) return page("That sign-in was cancelled or expired. Go back and tap Connect again."), true;
      try {
        const r = await http(P[p].tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ [P[p].idField]: keys(p).id, client_secret: keys(p).secret, grant_type: "authorization_code", code, redirect_uri: redirect, ...(st.verifier ? { code_verifier: st.verifier } : {}) }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.access_token || !j.refresh_token) throw new Error(short(j.error_description || j.error || r.status, 200));
        let name = null; // whose account this is, to show in Settings; the connection works without it
        try { const w = await http(P[p].who.url, { headers: { Authorization: "Bearer " + j.access_token } }); if (w.ok) name = short(P[p].who.name(await w.json()), 100) || null; } catch {}
        save(p, { access: j.access_token, refresh: j.refresh_token, expires: Date.now() + (Number(j.expires_in) || 3600) * 1000, scope: String(j.scope || ""), name });
        return page(`${P[p].name} is connected${name ? " as " + name : ""}.`), true;
      } catch (e) { return page(`${P[p].name} could not be connected: ${e.message}`), true; }
    }
    if (req.method === "POST" && (m = url.pathname.match(/^\/api\/connect\/(youtube|tiktok)\/disconnect$/))) {
      const p = m[1];
      let revoked = false;
      try {
        if (load(p)) {
          await token(p).catch(() => {}); // TikTok revokes by access token, so it has to be a live one
          const t = load(p), [to, form] = P[p].revoke(t, keys(p));
          const r = await http(to, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) });
          revoked = r.ok;
        }
      } catch {}
      const all = read(); if (all[user()]) { delete all[user()][p]; write(all); }
      return send(res, 200, { ok: true, revoked }), true;
    }
    if (req.method === "POST" && url.pathname === "/api/core/post") {
      const b = await readBody(req);
      if (b.confirm !== true || !P[b.platform]) return send(res, 400, { error: "Tap Post on the card to post this." }), true;
      const rec = history.get(String(b.id || ""));
      if (!rec) return send(res, 404, { error: "That video is no longer in History." }), true;
      const privacy = ["public", "unlisted", "private"].includes(b.privacy) ? b.privacy : "private";
      const key = b.platform + ":" + rec.id;
      if (posting.has(key)) return send(res, 409, { error: "That video is already being posted." }), true;
      posting.add(key);
      try {
        const buf = await videoBytes(rec);
        const out = b.platform === "youtube" ? await postYouTube(buf, { title: b.title || rec.title, description: b.description, privacy })
          : b.direct === true && direct() ? await postTikTokDirect(buf, b, b.description || b.title || rec.title) : await postTikTok(buf);
        // the video remembers where it went, so its numbers can be read later (lib/intelligence/performance.js)
        try { const vid = (String(out.url || "").match(/youtu\.be\/([\w-]{11})/) || [])[1] || null;
          history.put(rec.id, { posts: [...(rec.posts || []), { platform: b.platform, at: Date.now(), url: out.url || null, videoId: vid, privacy: b.platform === "youtube" ? privacy : null }] });
          if (onPosted) onPosted(history.get(rec.id), b.platform); } catch {}
        return send(res, 200, out), true;
      } catch (e) { return send(res, 502, { error: short(e.message, 300) }), true; }
      finally { posting.delete(key); }
    }
    return send(res, 404, { error: "Not found" }), true;
  }
  /** One posted video's numbers, as plain fields (for lib/intelligence/performance.js). */
  async function videoStats(videoId) {
    if (!load("youtube")) throw new Error("YouTube is not connected.");
    const a = await analytics({ video: "https://youtu.be/" + videoId }); if (a.error) throw new Error(a.error);
    const row = a.totals || [], col = (n) => { const i = a.columns.indexOf(n); return i >= 0 && Number.isFinite(Number(row[i])) ? Number(row[i]) : null; };
    const early = (a.retention || []).find((x) => x.at_percent_of_video >= 10);
    return { views: col("views") ?? 0, minutes: col("estimatedMinutesWatched"), avgSecs: col("averageViewDuration"), avgPct: col("averageViewPercentage"), likes: col("likes"), shares: col("shares"),
      subs: col("subscribersGained"), hook: early ? early.still_watching_percent : null };
  }
  return { handle, run, videoStats, connected: (p) => !!load(p) };
}

const fn = (name, description, properties = {}, required = []) => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });
const TOOLS = [
  fn("post_video", "Prepare a finished video to be posted to the owner's YouTube or TikTok. It puts a card with a Post button in the chat; NOTHING is posted until they tap it. Find the video with my_videos first and pass its id. YouTube: write a title and description. TikTok: it arrives as a draft in their TikTok app.", { platform: { type: "string", enum: ["youtube", "tiktok"] }, video_id: { type: "string" }, query: { type: "string", description: "words from the video's title, when you have no id" }, title: { type: "string" }, description: { type: "string" } }, ["platform"]),
  fn("youtube_analytics", "The owner's PRIVATE YouTube numbers: watch time, average view duration, average percent watched, subscribers gained, their top videos. Pass a video link for one video's numbers and its audience retention curve.", { days: { type: "number", description: "how many days back, default 28" }, video: { type: "string", description: "optional YouTube link or video id" } }),
];

module.exports = { createSocial, TOOLS };
