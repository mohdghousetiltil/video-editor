// Camera takes go from the browser straight to the bucket with a presigned link (lib/objstore.js presignV4,
// lib/filmvault.js takeUpload), and the swap route cuts them from there. Against a fake bucket that checks signatures.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const { presignV4 } = require("../lib/objstore");
const { create, MAX_TAKE, TAKE_HOURS } = require("../lib/filmvault");

test("presigned links: the AWS example signature, and the size and type are part of the signature", () => {
  // the example in the AWS documentation ("Authenticating Requests: Using Query Parameters")
  const u = presignV4({ method: "GET", url: "https://examplebucket.s3.amazonaws.com/test.txt", accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1", expires: 86400, date: new Date("2013-05-24T00:00:00Z") });
  assert.match(u, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/);
  const o = { method: "PUT", url: "https://b.example.com/b/takes/x.webm", accessKeyId: "k", secretAccessKey: "s", region: "auto", date: new Date("2026-12-21T00:00:00Z") };
  const a = presignV4({ ...o, headers: { "content-length": "100", "content-type": "video/webm" } });
  assert.match(a, /X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost/);
  assert.notEqual(a, presignV4({ ...o, headers: { "content-length": "101", "content-type": "video/webm" } }), "another size is another signature");
  assert.match(presignV4({ ...o, expires: 1e9 }), /X-Amz-Expires=604800/, "never longer than a week");
});

// a fake bucket that checks every presigned request the way the real one does: same headers, same signature, not expired
async function setup(t, { env = {}, data: seed } = {}) {
  const objects = new Map(), seen = []; let clock = Date.parse("2026-12-21T00:00:00Z");
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x"), key = decodeURIComponent(u.pathname.replace(/^\/b\/?/, "")), parts = [];
    req.on("data", (c) => parts.push(c)).on("end", () => {
      const kind = req.method === "GET" && !key ? "LIST" : req.method; seen.push(kind + " " + key);
      const sig = u.searchParams.get("X-Amz-Signature");
      if (sig) {
        const amz = u.searchParams.get("X-Amz-Date"), at = Date.parse(amz.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, "$1-$2-$3T$4:$5:$6Z"));
        const names = u.searchParams.get("X-Amz-SignedHeaders").split(";").filter((n) => n !== "host");
        const plain = new URL(`http://${req.headers.host}${u.pathname}`);
        const again = presignV4({ method: req.method, url: plain.href, headers: Object.fromEntries(names.map((n) => [n, req.headers[n] || ""])), accessKeyId: "k", secretAccessKey: "s", region: "auto", expires: Number(u.searchParams.get("X-Amz-Expires")), date: new Date(at) });
        if (!again.endsWith("X-Amz-Signature=" + sig)) { res.writeHead(403); return res.end("<Message>SignatureDoesNotMatch</Message>"); }
        if (clock > at + Number(u.searchParams.get("X-Amz-Expires")) * 1000) { res.writeHead(403); return res.end("<Message>expired</Message>"); }
      }
      if (kind === "LIST") return res.end("<R>" + [...objects].map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.length}</Size></Contents>`).join("") + "</R>");
      if (kind === "PUT") { objects.set(key, Buffer.concat(parts)); return res.end(); }
      if (kind === "DELETE") { objects.delete(key); res.writeHead(204); return res.end(); }
      if (!objects.has(key)) { res.writeHead(404); return res.end(); }
      res.end(objects.get(key));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); t.after(() => { srv.closeAllConnections(); srv.close(); });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "takes-")), data = path.join(root, "data"); fs.mkdirSync(data);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  if (seed) fs.writeFileSync(path.join(data, "r2-usage.json"), JSON.stringify(seed));
  const make = () => create({ env: { S3_BUCKET: "b", S3_ENDPOINT: `http://127.0.0.1:${srv.address().port}`, S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s", ...env }, root, data, films: () => [], log: { log() {}, error() {} }, settleMs: -1e9, waitMs: 1, now: () => clock });
  return { objects, seen, data, make, vault: make(), tick: (ms) => { clock += ms; } };
}
const put = (up, body, headers = up.headers) => fetch(up.url, { method: "PUT", headers, body });

test("a take goes straight to the bucket with exactly the size and type it was signed for", async (t) => {
  const x = await setup(t);
  const up = await x.vault.takeUpload({ size: 5, type: "video/webm;codecs=vp9,opus" });
  assert.match(up.key, /^takes\/pc\/\d{13}-[a-f0-9]{16}\.webm$/);
  assert.deepEqual(up.headers, { "Content-Type": "video/webm" });
  assert.equal((await put(up, "12345")).status, 200);
  assert.equal(x.objects.get(up.key).toString(), "12345");
  assert.equal((await put(up, "123456")).status, 403, "a bigger file than signed is refused");
  assert.equal((await put(up, "12345", { "Content-Type": "text/html" })).status, 403, "another type is refused");
  x.tick(901e3);
  assert.equal((await put(up, "12345")).status, 403, "the link runs out after 15 minutes");
  assert.equal(x.vault.use().a, 2, "the bucket was measured (a list) and one upload was counted");
  assert.equal(x.vault.use().bytes, 5);
});

test("takes keep to the free limits: size, type, storage, monthly requests; fail closed when the bucket can't be measured", async (t) => {
  const x = await setup(t, { env: { R2_MAX_GB: "1" } });
  await assert.rejects(x.vault.takeUpload({ size: MAX_TAKE + 1, type: "video/mp4" }), (e) => e.status === 413);
  await assert.rejects(x.vault.takeUpload({ size: 10, type: "text/html" }), (e) => e.status === 400);
  await assert.rejects(x.vault.takeUpload({ size: 0, type: "video/mp4" }), (e) => e.status === 400);
  x.objects.set("films/pc/work/big.mp4", Buffer.alloc(10)); // the bucket is nearly full
  const near = await setup(t, { env: { R2_MAX_GB: "1" }, data: { month: "2026-12", a: 0, b: 0, bytes: 1e9 - 3, takes: {} } });
  await assert.rejects(near.vault.takeUpload({ size: 10, type: "video/mp4" }), (e) => e.status === 507);
  const capped = await setup(t, { data: { month: "2026-12", a: 100000, b: 0, bytes: 0, takes: {} } });
  await assert.rejects(capped.vault.takeUpload({ size: 10, type: "video/mp4" }), /free requests are used up/);
  // nothing measured yet and the bucket doesn't answer: no link is handed out
  const away = await setup(t); away.objects.clear();
  const v = create({ env: { S3_BUCKET: "b", S3_ENDPOINT: "http://127.0.0.1:1", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" }, root: os.tmpdir(), data: away.data, films: () => [], log: { log() {}, error() {} }, waitMs: 1 });
  await assert.rejects(v.takeUpload({ size: 10, type: "video/mp4" }));
});

test("the server reads only its own takes, and a take leaves the bucket after use or after a few hours", async (t) => {
  const x = await setup(t);
  const up = await x.vault.takeUpload({ size: 3, type: "video/mp4" });
  await put(up, "abc");
  const src = x.vault.takeSource(up.key);
  assert.equal(await (await fetch(src)).text(), "abc", "the server's own link reads the take");
  for (const bad of ["takes/pc/1234567890123-aaaaaaaaaaaaaaaa.mp4", "films/pc/work/x/final.mp4", "../.env", up.key.replace("/pc/", "/online/"), ""]) assert.equal(x.vault.takeSource(bad), null, bad);
  await x.vault.dropTake(up.key);
  assert.ok(!x.objects.has(up.key)); assert.equal(x.vault.use().bytes, 0); assert.equal(x.vault.takeSource(up.key), null);
  // one that was never used is swept away later; one that was handed out but never sent still counts until then
  const old = await x.vault.takeUpload({ size: 7, type: "video/webm" });
  assert.equal(x.vault.use().bytes, 7);
  x.tick(TAKE_HOURS * 3600e3 + 1); await x.vault.sweep();
  assert.equal(x.vault.takeSource(old.key), null); assert.equal(x.vault.use().bytes, 0);
  assert.ok(x.seen.includes("DELETE " + old.key));
});

test("off without the bucket keys, and never in the test suite", async () => {
  const v = create({ env: {}, root: os.tmpdir(), data: os.tmpdir(), films: () => [] });
  assert.equal(await v.takeUpload({ size: 5, type: "video/mp4" }), null);
  assert.equal(v.takeSource("takes/pc/1234567890123-aaaaaaaaaaaaaaaa.mp4"), null);
  const t2 = create({ env: { S3_BUCKET: "b", S3_ENDPOINT: "http://x", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s", NODE_TEST_CONTEXT: "child" }, root: os.tmpdir(), data: os.tmpdir(), films: () => [] });
  assert.equal(await t2.takeUpload({ size: 5, type: "video/mp4" }), null);
});

test("swap routes: the direct upload is the owner's, a guest or an unset bucket uploads to the server as before", async (t) => {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "swaproute-")); t.after(() => fs.rmSync(store, { recursive: true, force: true }));
  let guest = false; const asked = [];
  const takes = { takeUpload: async (o) => { asked.push(o); return { key: "takes/pc/1-a.webm", url: "https://bucket/x", headers: { "Content-Type": "video/webm" }, expires: 900 }; }, takeSource: () => null, dropTake: async () => {} };
  const mk = (extra) => require("../routes/faceswap")({ STORE: store, send: (res, code, o) => { res.code = code; res.body = o; }, readBody: async (req) => req.body, providers: { configured: () => ({}) }, ...extra });
  const call = async (h, p, body) => { const res = {}; const req = { method: "POST", body, resume() {}, [Symbol.asyncIterator]: async function* () {} }; await h(req, res, new URL("http://x" + p)); return res; };
  let h = mk({ takes, isGuest: () => guest });
  let r = await call(h, "/api/swap/upload", { size: 9, type: "video/webm" });
  assert.equal(r.code, 200); assert.equal(r.body.direct, true); assert.equal(r.body.url, "https://bucket/x"); assert.deepEqual(asked[0], { size: 9, type: "video/webm" });
  guest = true; r = await call(h, "/api/swap/upload", { size: 9, type: "video/webm" });
  assert.deepEqual(r.body, { direct: false }, "a guest uploads through the server, inside the guest limits");
  h = mk({}); r = await call(h, "/api/swap/upload", { size: 9, type: "video/webm" });
  assert.deepEqual(r.body, { direct: false });
  h = mk({ takes: { ...takes, takeUpload: async () => { throw Object.assign(new Error("Video too large (max 100 MB)."), { status: 413 }); } }, isGuest: () => false });
  r = await call(h, "/api/swap/upload", { size: 9e9, type: "video/webm" });
  assert.equal(r.code, 413);
  guest = false; h = mk({ takes, isGuest: () => guest });
  r = await call(h, "/api/swap/source?key=takes/pc/1-a.webm", null);
  assert.equal(r.code, 400, "a take the bucket doesn't hold is refused before ffmpeg runs");
});
