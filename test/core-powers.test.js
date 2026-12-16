// Core's shared chats, its own database, and posting / private analytics. No network, no real database, nothing posted.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { merge } = require("../lib/core-chats");
const db = require("../lib/core-db");
const { createSocial } = require("../lib/core-social");

test("shared chats: the newer copy wins and a deleted chat stays deleted", () => {
  const now = Date.now(), c = (id, u, text) => ({ id, u, title: text, msgs: [{ role: "user", content: text }] });
  let all = merge([c("aaaa", now - 5000, "phone")], [c("bbbb", now - 4000, "laptop")], now);
  assert.deepEqual(all.map((x) => x.id), ["bbbb", "aaaa"]);
  all = merge(all, [c("aaaa", now - 1000, "newer")], now);
  assert.equal(all.find((x) => x.id === "aaaa").title, "newer");
  all = merge(all, [c("aaaa", now - 9000, "stale")], now);
  assert.equal(all.find((x) => x.id === "aaaa").title, "newer");
  all = merge(all, [{ id: "aaaa", u: now, del: true }], now);
  all = merge(all, [c("aaaa", now - 1000, "back again?")], now);
  assert.equal(all.find((x) => x.id === "aaaa").del, true);
  assert.equal(merge([c("oldd", now - 40 * 864e5, "old")], [], now).length, 0);
});

test("core database: it refuses to run against the real database", () => {
  const main = "postgres://u:p@ep-cool-1.neon.tech/app";
  assert.match(db.problem({}), /No database/);
  assert.match(db.problem({ DATABASE_URL: main, CORE_DATABASE_URL: main }), /same database as DATABASE_URL/);
  assert.match(db.problem({ DATABASE_URL: main, CORE_DATABASE_URL: "postgres://other:x@ep-cool-1-pooler.neon.tech/app?sslmode=require" }), /same database/);
  assert.match(db.problem({ DATABASE_URL_MIRROR: main, CORE_DATABASE_URL: main }), /DATABASE_URL_MIRROR/);
  assert.equal(db.problem({ DATABASE_URL: main, CORE_DATABASE_URL: "postgres://u:p@ep-core-2.neon.tech/app" }), null);
});

test("core database: what a read and a change may be", () => {
  assert.equal(db.refuse("select * from videos", false), null);
  assert.ok(db.refuse("update videos set a=1 where id=2", false));
  assert.equal(db.refuse("update videos set title = 'drop; it' where id = 2", true), null);
  assert.equal(db.refuse("insert into notes(t) values ('hi')", true), null);
  assert.match(db.refuse("delete from videos", true), /WHERE/);
  assert.match(db.refuse("update videos set a = 1", true), /WHERE/);
  assert.ok(db.refuse("drop table videos", true));
  assert.ok(db.refuse("truncate videos", true));
  assert.ok(db.refuse("alter table videos drop column title", true));
  assert.ok(db.refuse("select 1; drop table videos", false));
});

test("core database: reads are read-only and a change that hits too many rows is rolled back", async () => {
  let seen = [], rowCount = 3;
  const connect = () => ({ connect: async () => ({ release() {}, query: async (q) => {
    const text = typeof q === "string" ? q : q.text; seen.push(text);
    return { rows: [{ n: 1 }], rowCount: typeof q === "string" ? 0 : rowCount, command: "UPDATE" };
  } }) });
  const logFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "coredb-")), "log.jsonl");
  const d = db.createCoreDb({ env: { CORE_DATABASE_URL: "postgres://u:p@copy.test/core" }, connect, logFile });
  assert.equal((await d.run("db_query", { sql: "select 1" })).count, 1);
  assert.equal(seen[0], "BEGIN TRANSACTION READ ONLY");
  assert.equal(seen.at(-1), "ROLLBACK");
  seen = [];
  assert.equal((await d.run("db_change", { sql: "update t set a = 1 where id < 4", why: "test" })).rows_changed, 3);
  assert.equal(seen.at(-1), "COMMIT");
  assert.match(fs.readFileSync(logFile, "utf8"), /update t set a = 1/);
  seen = []; rowCount = 9000;
  assert.match((await d.run("db_change", { sql: "update t set a = 1 where id > 0", why: "test" })).error, /nothing was changed/);
  assert.equal(seen.at(-1), "ROLLBACK");
});

const ENV = { YOUTUBE_CLIENT_ID: "yid", YOUTUBE_CLIENT_SECRET: "ysec", TIKTOK_CLIENT_KEY: "tkey", TIKTOK_CLIENT_SECRET: "tsec", TOKEN_ENCRYPTION_KEY: "a-long-test-key-for-sealing" };
// connects for real through start + callback (against a stand-in for Google and TikTok), so the tests cover what is stored
function social({ connected = true, guest = false, env = {}, scope = "" } = {}) {
  const calls = [], file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "social-")), "c.json");
  const json = (o, headers = {}) => new Response(JSON.stringify(o), { status: 200, headers });
  const http = async (u, o = {}) => {
    u = String(u); calls.push({ u, method: o.method || "GET", body: o.body });
    if (u.startsWith("http://self/")) return new Response(Buffer.from("video"));
    if (/oauth2\.googleapis\.com\/token|oauth\/token/.test(u)) return json({ access_token: "ACCESS-SECRET", refresh_token: "REFRESH-SECRET", expires_in: 3600, scope });
    if (/revoke/.test(u)) return json({});
    if (u.includes("channels?part=snippet&mine=true")) return json({ items: [{ snippet: { title: "Goat Films" } }] });
    if (u.includes("user/info")) return json({ data: { user: { display_name: "goatfilms" } } });
    if (u.includes("creator_info")) return json({ data: { creator_nickname: "goatfilms", privacy_level_options: ["SELF_ONLY"], comment_disabled: false, duet_disabled: true, stitch_disabled: false } });
    if (u.includes("/upload/youtube/")) return json({}, { location: "https://upload.test/1" });
    if (u === "https://upload.test/1") return json({ id: "abc12345678", status: { privacyStatus: "private" } });
    if (u.includes("publish/inbox/video/init") || u.includes("publish/video/init")) return json({ data: { upload_url: "https://upload.test/tt" } });
    if (u === "https://upload.test/tt") return new Response(null, { status: 201 });
    if (u.includes("youtubeanalytics")) return json(u.includes("elapsedVideoTimeRatio") ? { rows: [[0.01, 1], [0.5, 0.4]] } : { columnHeaders: [{ name: "views" }], rows: [[1234]] });
    throw new Error("unexpected call " + u);
  };
  let out = null, body = {}, who = "owner", isGuest = false;
  const s = createSocial({ file, env: { ...ENV, ...env }, fetch: http, send: (res, code, o) => { out = { code, ...o }; }, readBody: async () => body, isGuest: () => isGuest, user: () => who,
    history: { get: (id) => (id === "v1" ? { id: "v1", title: "My film", url: "/api/video/v1" } : null), list: () => [] }, base: () => "http://self", headers: () => ({}) });
  const call = async (method, p, b = {}) => {
    body = b; out = null; let location = null, html = "";
    const res = { writeHead(code, h) { location = h && h.Location; }, end(t) { html = t || ""; } };
    await s.handle({ method, headers: { host: "x" }, socket: {} }, res, new URL("http://x" + p));
    return out || { location, html };
  };
  const connect = async (p) => {
    const state = new URL((await call("GET", `/api/connect/${p}/start`)).location).searchParams.get("state");
    return call("GET", `/api/connect/${p}/callback?code=ok&state=${state}`);
  };
  const ready = (async () => { if (connected) { await connect("youtube"); await connect("tiktok"); } calls.length = 0; isGuest = guest; })();
  const post = async (b) => { await ready; return call("POST", "/api/core/post", b); };
  return { s, calls, post, call, connect, ready, file, as: (u) => { who = u; }, run: async (...a) => { await ready; return s.run(...a); } };
}

test("posting: Core's tool only makes a card; nothing is uploaded", async () => {
  const { run, calls } = social(), extras = {};
  const r = await run("post_video", { platform: "youtube", video_id: "v1", title: "T" }, extras);
  assert.equal(r.card_shown, true);
  assert.equal(extras.social.post.id, "v1");
  assert.equal(calls.length, 0);
});

test("posting: it needs the owner's tap, and a guest can't", async () => {
  const a = social();
  assert.equal((await a.post({ platform: "youtube", id: "v1" })).code, 400);
  assert.equal(a.calls.length, 0);
  assert.equal((await social({ guest: true }).post({ confirm: true, platform: "youtube", id: "v1" })).code, 403);
});

test("posting: YouTube is private unless chosen otherwise, TikTok goes to the inbox", async () => {
  const a = social();
  const yt = await a.post({ confirm: true, platform: "youtube", id: "v1", title: "T" });
  assert.equal(yt.url, "https://youtu.be/abc12345678");
  assert.equal(JSON.parse(a.calls.find((c) => c.u.includes("/upload/youtube/")).body).status.privacyStatus, "private");
  const tt = await a.post({ confirm: true, platform: "tiktok", id: "v1" });
  assert.match(tt.note, /TikTok inbox/);
  assert.ok(!a.calls.some((c) => c.u.includes("video/init/") && !c.u.includes("inbox")));
});

test("analytics: asks to connect first; then returns watch numbers and retention", async () => {
  const off = social({ connected: false }), extras = {};
  assert.match((await off.run("youtube_analytics", {}, extras)).error, /not connected/);
  assert.equal(extras.social.connect, "youtube");
  const r = await social().run("youtube_analytics", { video: "https://youtu.be/abc12345678" }, {});
  assert.deepEqual(r.totals, [1234]);
  assert.equal(r.retention[0].still_watching_percent, 100);
});

test("connections: tokens are encrypted on disk and never sent to the page", async () => {
  const a = social(); await a.ready;
  const disk = fs.readFileSync(a.file, "utf8");
  assert.ok(!/ACCESS-SECRET|REFRESH-SECRET|Goat Films/.test(disk));
  const st = await a.call("GET", "/api/connect/status");
  assert.equal(st.youtube.connected, true);
  assert.equal(st.youtube.name, "Goat Films");
  assert.ok(!/SECRET/.test(JSON.stringify(st)));
});

test("connections: they belong to one user, and another user's copy does not open", async () => {
  const a = social(); await a.ready;
  a.as("someone-else");
  assert.equal((await a.call("GET", "/api/connect/status")).youtube.connected, false);
  const all = JSON.parse(fs.readFileSync(a.file, "utf8"));
  fs.writeFileSync(a.file, JSON.stringify({ ...all, "someone-else": all.owner }));
  assert.equal((await a.call("GET", "/api/connect/status")).youtube.connected, false);
});

test("connections: without the encryption key Connect is off and says what is missing", async () => {
  const a = social({ connected: false, env: { TOKEN_ENCRYPTION_KEY: "" } });
  assert.deepEqual((await a.call("GET", "/api/connect/status")).youtube.missing, ["TOKEN_ENCRYPTION_KEY"]);
  assert.match((await a.call("GET", "/api/connect/youtube/start")).html, /TOKEN_ENCRYPTION_KEY/);
});

test("connections: a callback with a made-up state stores nothing", async () => {
  const a = social({ connected: false }); await a.ready;
  assert.match((await a.call("GET", "/api/connect/youtube/callback?code=ok&state=made-up")).html, /cancelled or expired/);
  assert.equal(a.calls.length, 0);
  assert.equal(fs.existsSync(a.file), false);
});

test("connections: disconnect revokes at the platform and removes the tokens", async () => {
  const a = social(); await a.ready;
  assert.equal((await a.call("POST", "/api/connect/youtube/disconnect")).revoked, true);
  assert.ok(a.calls.some((c) => c.u === "https://oauth2.googleapis.com/revoke"));
  assert.equal((await a.call("GET", "/api/connect/status")).youtube.connected, false);
});

test("TikTok: direct posting is only asked for and allowed when switched on and granted", async () => {
  const off = social({ connected: false });
  assert.ok(!(await off.call("GET", "/api/connect/tiktok/start")).location.includes("video.publish"));
  const noScope = social({ env: { TIKTOK_DIRECT_POST: "1" }, scope: "user.info.basic,video.upload" });
  assert.match((await noScope.post({ confirm: true, platform: "tiktok", id: "v1", direct: true, privacy: "SELF_ONLY" })).note, /inbox/);
});

test("TikTok: a direct post reads the account's choices first and stays inside them", async () => {
  const a = social({ env: { TIKTOK_DIRECT_POST: "1" }, scope: "user.info.basic,video.upload,video.publish" });
  assert.match((await a.post({ confirm: true, platform: "tiktok", id: "v1", direct: true, privacy: "PUBLIC_TO_EVERYONE" })).error, /Choose who can see it/);
  assert.ok(!a.calls.some((c) => c.u.includes("video/init")));
  assert.match((await a.post({ confirm: true, platform: "tiktok", id: "v1", direct: true, privacy: "SELF_ONLY", duet: true, comment: true })).note, /processing/);
  const info = JSON.parse(a.calls.find((c) => c.u.endsWith("/publish/video/init/")).body).post_info;
  assert.deepEqual([info.privacy_level, info.disable_comment, info.disable_duet, info.disable_stitch, info.is_aigc], ["SELF_ONLY", false, true, true, true]);
});
