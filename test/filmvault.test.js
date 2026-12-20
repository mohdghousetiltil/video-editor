// Finished films kept in the bucket: the free limits hold, films come back, deleting deletes. Against a fake bucket only.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const { create, place, MONTH } = require("../lib/filmvault");

async function setup(t, { env = {}, month } = {}) {
  const objects = new Map(), seen = []; let broken = null;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x"), key = decodeURIComponent(u.pathname.replace(/^\/b\/?/, "")), parts = [];
    req.on("data", (c) => parts.push(c)).on("end", () => {
      const kind = req.method === "GET" && !key ? "LIST" : req.method; seen.push(kind + " " + key);
      if (broken && broken(kind, key)) { res.writeHead(500); return res.end("no"); }
      if (kind === "LIST") return res.end("<R>" + [...objects].map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.fake || v.length}</Size></Contents>`).join("") + "</R>");
      if (kind === "PUT") { objects.set(key, Buffer.concat(parts)); return res.end(); }
      if (kind === "DELETE") { objects.delete(key); res.writeHead(204); return res.end(); }
      if (!objects.has(key)) { res.writeHead(404); return res.end(); }
      res.end(objects.get(key));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); t.after(() => { srv.closeAllConnections(); srv.close(); });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vault-")), data = path.join(root, "data"); fs.mkdirSync(data);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  if (month) fs.writeFileSync(path.join(data, "r2-usage.json"), JSON.stringify(month));
  const list = [], quiet = { log() {}, error() {} };
  const make = (more = {}) => create({ env: { S3_BUCKET: "b", S3_ENDPOINT: `http://127.0.0.1:${srv.address().port}`, S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s", ...env }, root, data, films: () => list, log: quiet, settleMs: -1e9, waitMs: 1, makeThumb: async (v, th) => fs.writeFileSync(th, "pic"), ...more });
  const write = (rel, s) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), s); };
  const film = (id, url, rel, s = "film", more = {}) => { write(rel, s); list.push({ id, url, status: "completed", kind: "story", ...more }); };
  return { objects, seen, root, data, list, make, write, film, vault: make(), break: (f) => { broken = f; }, rm: (rel) => fs.rmSync(path.join(root, rel), { force: true }), read: (rel) => fs.readFileSync(path.join(root, rel), "utf8"), has: (rel) => fs.existsSync(path.join(root, rel)) };
}
const A = "aaaaaaaaaaaa", B = "bbbbbbbbbbbb";

test("addresses: every film page has its file, and nothing outside work/ can be named", () => {
  assert.equal(place(`/api/final/${A}`).video, `work/${A}/final.mp4`);
  assert.equal(place(`/api/stickman/${A}/final.mp4`).video, `work/studio/films/${A}/final.mp4`);
  assert.equal(place(`/api/guide3d/${A}/thumb.jpg`).isThumb, true);
  for (const p of ["/api/video/../../.env", "/api/constructor/" + A + "/final.mp4", "/api/final/shorts", "/api/shorts", "/story"]) assert.equal(place(p), null, p);
});

test("only finished films are saved, once, with their picture", async (t) => {
  const x = await setup(t);
  x.film("story-" + A, `/api/final/${A}`, `work/${A}/final.mp4`);
  x.film("s1", "/api/video/s1", "work/videos/s1.mp4", "scene", { kind: "scene" });
  x.film("p1", "/api/video/p1", "work/videos/p1.mp4", "half", { status: "pending" });
  assert.equal(await x.vault.sweep(), 1);
  assert.deepEqual([...x.objects.keys()], [`films/pc/work/${A}/final.mp4`, `films/pc/work/${A}/thumb.jpg`]);
  const n = x.seen.length; assert.equal(await x.vault.sweep(), 0); assert.equal(x.seen.length, n, "nothing new: no request at all");
  x.write(`work/${A}/final.mp4`, "made again"); assert.equal(await x.vault.sweep(), 1);
  assert.equal(String(x.objects.get(`films/pc/work/${A}/final.mp4`)), "made again");
});

test("the hard stop counts the whole bucket, the other machine's films included", async (t) => {
  const x = await setup(t);
  x.objects.set("films/online/big", { fake: 8e9 - 5 });
  x.film("a", `/api/final/${A}`, `work/${A}/final.mp4`, "more than five");
  assert.equal(await x.vault.sweep(), 0);
  assert.equal(x.vault.status().full, true); assert.equal(x.seen.filter((s) => s.startsWith("PUT")).length, 0);
  x.objects.delete("films/online/big"); assert.equal(await x.vault.sweep(), 1); assert.equal(x.vault.status().full, false);
});

test("the limit can't be raised past 9 GB; a bucket that can't be measured gets nothing", async (t) => {
  const x = await setup(t, { env: { R2_MAX_GB: "500" } });
  assert.equal(x.vault.status().limit, 9e9);
  x.film("a", `/api/final/${A}`, `work/${A}/final.mp4`);
  x.break((k) => k === "LIST"); assert.equal(await x.vault.sweep(), 0);
  assert.ok(x.vault.status().error); assert.equal(x.seen.filter((s) => s.startsWith("PUT")).length, 0);
});

test("monthly requests stop at the cap, retries count, and a new month starts again", async (t) => {
  const month = new Date().toISOString().slice(0, 7);
  const x = await setup(t, { month: { month, a: MONTH.a - 2, b: 0, bytes: 0 } });
  x.film("a", `/api/final/${A}`, `work/${A}/final.mp4`);
  x.break((k) => k === "PUT"); await x.vault.sweep();
  assert.deepEqual(x.seen.map((s) => s.split(" ")[0]), ["LIST", "PUT"], "the retry is not sent");
  assert.equal(x.vault.use().a, MONTH.a);
  x.break(null); const next = x.make({ now: () => Date.now() + 40 * 864e5 });
  assert.equal(await next.sweep(), 1);
});

test("a cleaned-up film comes back once for parallel requests; its picture alone doesn't fetch the film", async (t) => {
  const x = await setup(t), rel = `work/${A}/final.mp4`;
  x.film("a", `/api/final/${A}`, rel); await x.vault.sweep();
  fs.rmSync(path.join(x.root, "work", A), { recursive: true });
  x.vault.flush(); const again = x.make(); // after a restart
  const out = []; const res = new (require("stream").Writable)({ write(c, e, cb) { out.push(c); cb(); } }); res.writeHead = (c) => out.push(c);
  const done = new Promise((r) => res.on("finish", r));
  assert.equal(await again.handle({ method: "GET" }, res, { pathname: `/api/final/${A}/thumb.jpg` }), true); await done;
  assert.equal(out[0], 200); assert.equal(String(out[1]), "pic"); assert.equal(x.has(rel), false);
  await Promise.all([1, 2, 3].map(() => again.handle({ method: "GET" }, null, { pathname: `/api/final/${A}` })));
  assert.equal(x.read(rel), "film"); assert.equal(x.seen.filter((s) => s === `GET films/pc/${rel}`).length, 1);
  const n = x.seen.length; assert.equal(await again.sweep(), 0); assert.equal(x.seen.length, n, "not uploaded again");
  assert.equal(await again.bring(`work/${B}/final.mp4`), false);
});

test("deleting removes the copy; if the bucket is away it is tried again; an empty History deletes nothing", async (t) => {
  const x = await setup(t);
  x.film("a", `/api/final/${A}`, `work/${A}/final.mp4`); x.film("b", `/api/final/${B}`, `work/${B}/final.mp4`); await x.vault.sweep();
  x.break((k) => k === "DELETE"); x.list.shift(); x.vault.forget("a"); await new Promise((r) => setTimeout(r, 150));
  assert.equal(x.objects.size, 4); assert.equal(x.vault.status().films, 1);
  x.break(null); await x.vault.sweep(); assert.deepEqual([...x.objects.keys()].filter((k) => k.includes(A)), []);
  x.list.length = 0; await x.vault.sweep(); assert.equal(x.objects.size, 2);
});

test("off without keys, and in the test suite", async (t) => {
  const x = await setup(t);
  for (const env of [{}, { S3_BUCKET: "b", R2_ACCOUNT_ID: "a", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s", NODE_TEST_CONTEXT: "child-v8" }]) {
    const v = x.make({ env }); assert.equal(v.on, false); assert.equal(await v.sweep(), 0); await v.start(); v.forget("a");
    assert.equal(await v.handle({ method: "GET" }, null, { pathname: `/api/final/${A}` }), false);
  }
});
