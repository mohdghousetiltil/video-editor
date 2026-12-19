// 3D guide (Story's second mode): request shapes, prices and guards. No network, nothing is bought.
const test = require("node:test");
const assert = require("node:assert");
const g3 = require("../lib/guide3d");

const PIC = "data:image/jpeg;base64,AAAA";
const all = { s1: PIC, s2: PIC, s3: PIC, s4: PIC };

test("guide3d: every still prompt says one horse, one rider and uses the shared subject", () => {
  for (const sh of g3.scene("dunes").shots) {
    const p = g3.stillPrompt("dunes", sh.id, "");
    assert.match(p, /exactly one horse and exactly one rider/);
    assert.ok(p.includes(g3.scene("dunes").subject.slice(0, 40)), "uses the fixed character description");
  }
  assert.equal(g3.stillPrompt("dunes", "nope", ""), null);
  assert.equal(g3.stillPrompt("nope", "s1", ""), null);
});

test("guide3d: an edited subject is used, trimmed and capped", () => {
  const p = g3.stillPrompt("dunes", "s1", "  A grey   horse and a rider in blue.  ");
  assert.match(p, /A grey horse and a rider in blue\./);
  assert.ok(g3.cleanSubject("x".repeat(900)).length <= 500);
});

test("guide3d: Wan gets first and last pictures only, never reference pictures", () => {
  const r = g3.videoRequest("wan", "dunes", 5, "", all);
  assert.ok(!r.error);
  assert.equal(r.body.model, "alibaba/wan-3.0");
  assert.deepEqual(r.body.frame_images.map((f) => f.frame_type), ["first_frame", "last_frame"]);
  assert.equal(r.body.input_references, undefined, "Wan rejects reference pictures next to first and last pictures");
  assert.equal(r.body.duration, 5);
  assert.match(r.body.prompt, /never a second one/);
});

test("guide3d: Muse gets the four approved pictures as references and no frames", () => {
  const r = g3.videoRequest("muse", "dunes", 8, "", all);
  assert.ok(!r.error);
  assert.equal(r.body.model, "meta/muse-video-2");
  assert.equal(r.body.input_references.length, 4);
  assert.equal(r.body.frame_images, undefined);
  assert.equal(r.body.resolution, "720p");
  assert.equal(r.video, 0.64);
});

test("guide3d: a missing or oversized picture stops the request before anything is sent", () => {
  assert.match(g3.videoRequest("wan", "dunes", 5, "", { s1: PIC }).error, /s4/);
  assert.match(g3.videoRequest("muse", "dunes", 5, "", { ...all, s3: "not a picture" }).error, /s3/);
  assert.match(g3.videoRequest("muse", "dunes", 5, "", { ...all, s2: "data:image/png;base64," + "A".repeat(9e6) }).error, /s2/);
  assert.match(g3.videoRequest("nope", "dunes", 5, "", all).error, /Pick/);
  assert.match(g3.videoRequest("wan", "nope", 5, "", all).error, /Pick/);
});

test("guide3d: only the offered lengths are used, and prices add up", () => {
  assert.equal(g3.videoRequest("wan", "dunes", 99, "", all).body.duration, 5);
  const e = g3.estimate("muse", 10, 4);
  assert.deepEqual(e, { seconds: 10, video: 0.8, stills: 0.28, total: 1.08 });
  assert.equal(g3.estimate("wan", 5).video, 0.25);
  assert.equal(g3.estimate("nope", 5), null);
});

// ---- the HTTP routes, with a stand-in server: no key, so nothing can be bought ----
function routes(over = {}) {
  const calls = [];
  const ctx = {
    STORE: require("os").tmpdir(), API: "http://x.invalid", getKey: () => over.key ?? "", orFetch: async (...a) => { calls.push(a); throw new Error("no network in tests"); }, orHeaders: () => ({}),
    send: (res, code, body) => { res.code = code; res.body = body; }, readBody: async () => over.body || {}, spend: { capBlock: async () => over.blocked || null, log() {} },
    history: null, serveMp4() {}, serveThumb: async () => {},
  };
  return { handle: require("../routes/guide3d")(ctx), calls };
}
const call = async (h, method, path) => { const res = {}; const handled = await h.handle({ method }, res, new URL("http://l" + path)); return { handled, code: res.code, body: res.body }; };

test("guide3d routes: ignores other paths and lists the scene, models and prices", async () => {
  const h = routes();
  assert.equal((await call(h, "GET", "/api/other")).handled, false);
  const r = await call(h, "GET", "/api/guide3d");
  assert.equal(r.code, 200);
  assert.equal(r.body.scenes[0].id, "dunes");
  assert.deepEqual(r.body.models.map((m) => m.id), ["wan", "muse"]);
  assert.equal(r.body.stillCost, g3.STILL_COST);
  assert.equal(r.body.defaultSeconds, 5);
});

test("guide3d routes: paid requests need the key and respect the monthly cap, and spend nothing", async () => {
  let h = routes({ key: "" });
  assert.equal((await call(h, "POST", "/api/guide3d/still")).code, 500);
  assert.equal((await call(h, "POST", "/api/guide3d/video")).code, 500);
  h = routes({ key: "k", blocked: "Monthly limit reached." });
  const r = await call(h, "POST", "/api/guide3d/video");
  assert.equal(r.code, 429);
  assert.equal(h.calls.length, 0, "nothing was sent to a paid service");
});

test("guide3d routes: a film request without its approved pictures is refused before any call", async () => {
  const h = routes({ key: "k", body: { model: "muse", scene: "dunes", seconds: 5, stills: { s1: PIC } } });
  const r = await call(h, "POST", "/api/guide3d/video");
  assert.equal(r.code, 400);
  assert.match(r.body.error, /approved pictures/);
  assert.equal(h.calls.length, 0);
});

test("guide3d routes: a picture request needs a real guide frame and a known shot", async () => {
  let h = routes({ key: "k", body: { scene: "dunes", shot: "s1", frame: "nope" } });
  assert.equal((await call(h, "POST", "/api/guide3d/still")).code, 400);
  h = routes({ key: "k", body: { scene: "dunes", shot: "zz", frame: PIC } });
  assert.equal((await call(h, "POST", "/api/guide3d/still")).code, 400);
  assert.equal(h.calls.length, 0);
});

test("guide3d routes: an unknown film id is a clean 404", async () => {
  const r = await call(routes(), "GET", "/api/guide3d/aaaaaaaaaaaa");
  assert.equal(r.code, 404);
});
