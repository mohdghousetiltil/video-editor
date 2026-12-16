// Full background run: the runner makes every scene then stitches, never pays twice, and tells the phone. No network:
// the app's own endpoints are played by a fake fetch.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { createBgRun } = require("../lib/bgrun");
const { createWebPush } = require("../lib/webpush");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "bgrun-"));
const reply = (status, j) => ({ ok: status < 300, status, json: async () => j });

// a pretend server: /api/generate returns ids, jobs complete after `ticks` polls, stitch completes after one poll
function fakeServer({ failScene, ticks = 1 } = {}) {
  const calls = [], jobs = {}; let n = 0, stitchBody = null, stitchPolls = 0;
  const fetchImpl = async (url, o) => {
    const p = url.replace("http://x", ""), body = o.body ? JSON.parse(o.body) : null;
    calls.push({ m: o.method, p, body, headers: o.headers });
    if (p === "/api/generate") { const id = "job" + ++n; jobs[id] = { left: ticks, body, fail: failScene === n }; return reply(200, { id, ownVoice: n === 1 }); }
    let m;
    if ((m = p.match(/^\/api\/jobs\/(\w+)$/))) { const j = jobs[m[1]]; if (--j.left > 0) return reply(200, { status: "running", stage: "generating", elapsed: 3 }); return reply(200, j.fail ? { status: "failed", error: "model said no" } : { status: "completed", cost: 0.5 }); }
    if ((m = p.match(/^\/api\/jobs\/(\w+)\/cancel$/))) return reply(200, { cancelled: true });
    if (p === "/api/stitch") { stitchBody = body; return reply(202, { id: "st1" }); }
    if (p === "/api/stitch/st1") return reply(200, ++stitchPolls < 2 ? { status: "running", step: "Joining…" } : { status: "completed", url: "/api/final/st1" });
    return reply(404, { error: "nope" });
  };
  return { fetchImpl, calls, jobs, stitched: () => stitchBody };
}
const until = async (f) => { for (let i = 0; i < 400; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 5)); } throw new Error("timed out"); };
const mk = (srv, extra = {}) => { const notes = []; const r = createBgRun({ file: path.join(tmp(), "runs.json"), base: () => "http://x", headers: () => ({ "x-proxy-key": "KEY" }), fetchImpl: srv.fetchImpl, pollMs: 5, stitchPollMs: 5, notify: async (run) => { notes.push(run.note); }, ...extra }); return { r, notes }; };
const scene = (extra = {}) => ({ body: { prompt: "a cat", model: "m" }, ...extra });

test("background run: scenes, then the stitch, then one notification; chained scenes start from the previous frame", async () => {
  const srv = fakeServer(), { r, notes } = mk(srv);
  const v = r.start({ title: "Cats", stitch: { title: "Cats", aspect: "16:9" }, scenes: [scene(), scene({ chain: true }), scene()] }, { who: "owner", headers: { cookie: "c=1", "x-lang": "hinglish", evil: "x" } });
  await until(() => r.get(v.id, "owner").status !== "running");
  const out = r.get(v.id, "owner");
  assert.equal(out.status, "done");
  assert.equal(out.final.url, "/api/final/st1");
  assert.deepEqual(notes, [{ title: "Your video is ready", body: "Cats" }]);
  const gens = srv.calls.filter((c) => c.p === "/api/generate");
  assert.equal(gens.length, 3);
  assert.equal(gens.find((g) => g.body.frame_from_job).body.frame_from_job, "job1", "the chained scene starts from the previous clip");
  assert.equal(gens[0].headers["x-proxy-key"], "KEY");
  assert.equal(gens[0].headers.cookie, "c=1");
  assert.equal(gens[0].headers["x-lang"], "hinglish");
  assert.equal(gens[0].headers.evil, undefined, "only the identity headers are carried");
  assert.deepEqual(srv.stitched().ids, ["job1", "job3", "job2"], "in scene order, whichever was sent first");
  assert.deepEqual(srv.stitched().native, [true, false, false], "own-voice flags come from what the server said");
  assert.equal(out.scenes[0].cost, 0.5);
});

test("background run: a failed scene means no stitch, the next chained scene is skipped, finished ones are kept", async () => {
  const srv = fakeServer({ failScene: 1 }), { r, notes } = mk(srv);
  const v = r.start({ title: "T", stitch: {}, scenes: [scene(), scene({ chain: true }), scene()] }, { who: "owner" });
  await until(() => r.get(v.id, "owner").status !== "running");
  const out = r.get(v.id, "owner");
  assert.equal(out.status, "failed");
  assert.deepEqual(out.scenes.map((s) => s.state), ["failed", "skipped", "done"]);
  assert.equal(srv.calls.filter((c) => c.p === "/api/stitch").length, 0);
  assert.equal(srv.calls.filter((c) => c.p === "/api/generate").length, 2, "the skipped scene was never sent (never paid)");
  assert.equal(notes[0].title, "A scene failed");
});

test("background run: scenes already made are reused, never sent again", async () => {
  const srv = fakeServer(), { r } = mk(srv);
  const v = r.start({ title: "T", stitch: {}, scenes: [{ have: { id: "old1", ownVoice: true } }, scene()] }, { who: "owner" });
  await until(() => r.get(v.id, "owner").status !== "running");
  assert.equal(srv.calls.filter((c) => c.p === "/api/generate").length, 1);
  assert.deepEqual(srv.stitched().ids, ["old1", "job1"]);
});

test("background run: a refused scene (spending cap) is reported and nothing is stitched", async () => {
  const fetchImpl = async (url, o) => url.endsWith("/api/generate") ? reply(402, { error: "Monthly cap reached", cap: true }) : reply(404, {});
  const { r } = mk({ fetchImpl });
  const v = r.start({ title: "T", stitch: {}, scenes: [scene()] }, { who: "owner" });
  await until(() => r.get(v.id, "owner").status !== "running");
  const out = r.get(v.id, "owner");
  assert.equal(out.status, "failed");
  assert.match(out.scenes[0].error, /cap reached/);
});

test("background run: Stop sends nothing new and cancels what is running", async () => {
  const srv = fakeServer({ ticks: 1000 }), { r } = mk(srv);
  const v = r.start({ title: "T", stitch: {}, scenes: [scene(), scene({ chain: true })] }, { who: "owner" });
  await until(() => r.get(v.id, "owner").scenes[0].state === "generating");
  await r.stop(v.id, "owner");
  assert.ok(srv.calls.some((c) => /\/cancel$/.test(c.p)));
  srv.jobs.job1.left = 0; srv.jobs.job1.cancelled = true;
  // the provider now says it is cancelled
  const f = srv.fetchImpl; srv.fetchImpl = async (u, o) => /\/api\/jobs\/job1$/.test(u) ? reply(200, { status: "cancelled" }) : f(u, o);
  await until(() => r.get(v.id, "owner").status !== "running");
  const out = r.get(v.id, "owner");
  assert.equal(out.status, "stopped");
  assert.equal(srv.calls.filter((c) => c.p === "/api/generate").length, 1, "the chained scene was never sent");
  assert.equal(srv.calls.filter((c) => c.p === "/api/stitch").length, 0);
});

test("background run: a scene that was mid-send at a restart is reported, not sent again", async () => {
  const srv = fakeServer(), dir = tmp(), file = path.join(dir, "runs.json");
  fs.writeFileSync(file, JSON.stringify({ g1abcdef: { id: "g1abcdef", who: "owner", title: "T", createdAt: Date.now(), status: "running", headers: {}, stitch: {}, scenes: [{ state: "submitting", body: { prompt: "x" } }, { state: "generating", id: "old9" }] } }));
  srv.jobs.old9 = { left: 1 };
  const r = createBgRun({ file, base: () => "http://x", fetchImpl: srv.fetchImpl, pollMs: 5, stitchPollMs: 5 });
  r.resume(0);
  await until(() => r.get("g1abcdef", "owner").status !== "running");
  const out = r.get("g1abcdef", "owner");
  assert.equal(srv.calls.filter((c) => c.p === "/api/generate").length, 0);
  assert.equal(out.scenes[0].state, "failed");
  assert.equal(out.scenes[1].state, "done", "the scene that was already at the provider is simply polled");
});

test("background run: runs belong to their space, and the plan is checked", () => {
  const srv = fakeServer(), { r } = mk(srv, { pollMs: 100000 });
  const v = r.start({ title: "T", stitch: {}, scenes: [scene()] }, { who: "owner" });
  assert.equal(r.get(v.id, "guest"), null);
  assert.throws(() => r.start({ title: "T", stitch: {}, scenes: [] }, { who: "owner" }), /between 1 and 40/);
  assert.throws(() => r.start({ title: "T", stitch: {}, scenes: [{ body: { prompt: " " } }] }, { who: "owner" }), /no prompt/);
  assert.throws(() => r.start({ title: "T", scenes: [scene()] }, { who: "owner" }), /stitch/);
});

test("web push: a VAPID header a push service can check, subscriptions per space, gone ones dropped", async () => {
  const dir = tmp(), sent = [];
  const wp = createWebPush({ dir, subject: "https://example.test", fetchImpl: async (u, o) => { sent.push({ u, o }); return { ok: !u.includes("gone"), status: u.includes("gone") ? 410 : 201 }; } });
  const h = wp.authHeader("https://push.example.net/abc", 1e12);
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  const [head, claims, sig] = t.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url")), { aud: "https://push.example.net", exp: 1e9 + 12 * 3600, sub: "https://example.test" });
  const raw = Buffer.from(k, "base64url");
  assert.equal(raw.length, 65);
  const pub = crypto.createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") } });
  assert.ok(crypto.verify("sha256", Buffer.from(head + "." + claims), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")));
  assert.equal(createWebPush({ dir, subject: "x" }).publicKey(), wp.publicKey(), "the key pair is made once and kept");
  assert.throws(() => wp.add("owner", { endpoint: "http://insecure" }), /not a push subscription/);
  wp.add("owner", { endpoint: "https://push.example.net/abc" }); wp.add("owner", { endpoint: "https://push.example.net/gone" }); wp.add("guest", { endpoint: "https://push.example.net/g" });
  assert.equal(await wp.notify("owner"), 1);
  assert.equal(wp.count("owner"), 1, "the subscription the service called gone was dropped");
  assert.equal(sent.length, 2);
  assert.equal(wp.count("guest"), 1);
});
