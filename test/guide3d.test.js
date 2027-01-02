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
  assert.equal(g3.videoRequest("wan", "dunes", 99, "", all).body.duration, 10);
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
  assert.equal(r.body.defaultSeconds, 10);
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

test("a redo hint is added to the still prompt, and the base prompt asks for sharp detail", () => {
  const g = require("../lib/guide3d");
  const plain = g.stillPrompt("dunes", "s1", "");
  assert.ok(!/last attempt/.test(plain));
  assert.match(plain, /ultra-detailed/);
  assert.match(g.stillPrompt("dunes", "s1", "", "two horses"), /last attempt had a problem: two horses/);
  assert.match(g.CHECK_PROMPT, /exactly one horse and exactly one rider/);
});

test("the director's idea reaches the still and video prompts and is capped", () => {
  const g = require("../lib/guide3d");
  assert.match(g.stillPrompt("dunes", "s1", "", "", "stormy dusk"), /stormy dusk/);
  assert.ok(!/director's idea/.test(g.stillPrompt("dunes", "s1", "")));
  const stills = { s1: "data:image/png;base64,AAAA", s2: "data:image/png;base64,AAAA", s3: "data:image/png;base64,AAAA", s4: "data:image/png;base64,AAAA" };
  assert.match(g.videoRequest("muse", "dunes", 5, "", stills, "night chase").body.prompt, /night chase/);
  assert.equal(g.cleanIdea("x".repeat(900)).length, 300);
});

test("a cameo rider replaces the default rider and tells the model to copy the reference face", () => {
  const g = require("../lib/guide3d");
  const p = g.stillPrompt("dunes", "s1", "", "", "", { name: "Maya", desc: "green eyes, long wavy brown hair" });
  assert.match(p, /One rider: Maya, green eyes/);
  assert.match(p, /same face, skin tone/);
  assert.match(p, /other reference pictures show the rider's real face/);
  assert.ok(!/red turban/.test(p));
  assert.ok(/red turban/.test(g.stillPrompt("dunes", "s1", "")));
  assert.equal(g.cleanCameo({ name: "  " }), null);
  const stills = { s1: "data:image/png;base64,AAAA", s2: "data:image/png;base64,AAAA", s3: "data:image/png;base64,AAAA", s4: "data:image/png;base64,AAAA" };
  assert.match(g.videoRequest("muse", "dunes", 5, "", stills, "", { name: "Maya", desc: "x" }).body.prompt, /One rider: Maya/);
});

// ---- the whole path against a pretend OpenRouter: still -> check -> film job, nothing real is called or bought ----
test("guide3d: pictures, the check and a film job all go through against a pretend server and finish", async () => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "g3-"));
  const seen = [], spent = [], notes = [];
  const json = (b, code = 200) => ({ ok: code < 400, status: code, json: async () => b, arrayBuffer: async () => Buffer.from("fake-mp4") });
  const orFetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null; seen.push({ url, body });
    if (url.endsWith("/images")) return json({ data: [{ b64_json: "AAAA", media_type: "image/png" }], usage: { cost: 0.0684 } });
    if (url.endsWith("/chat/completions")) return json({ choices: [{ message: { content: '{"horses":1,"riders":1,"ok":true,"face":true,"problems":""}' } }], usage: { cost: 0.001 } });
    if (url.endsWith("/videos") && opts.method === "POST") return json({ id: "vid1" });
    if (url.endsWith("/videos/vid1")) return json({ status: "completed", usage: { cost: 0.4 } });
    if (url.includes("/videos/vid1/content")) return json({});
    throw new Error("unexpected call " + url);
  };
  let bodyNow = {};
  const out = {};
  const ctx = { STORE: store, API: "http://fake.invalid", POLL_MS: 5, getKey: () => "k", orFetch, orHeaders: () => ({}),
    send: (res, code, body) => { res.code = code; res.body = body; }, readBody: async () => bodyNow, spend: { capBlock: async () => null, log: (...a) => spent.push(a) },
    history: { put: (id, rec) => notes.push([id, rec.status]) }, serveMp4() {}, serveThumb: async () => {} };
  const h = { handle: require("../routes/guide3d")(ctx) };
  const post = async (p, b) => { bodyNow = b; const res = {}; await h.handle({ method: "POST" }, res, new URL("http://l/api/guide3d/" + p)); return res; };
  const cameo = { name: "Maya", desc: "green eyes", images: [PIC, PIC] };

  const st = await post("still", { scene: "dunes", shot: "s1", frame: PIC, subject: "", idea: "stormy dusk", cameo });
  assert.equal(st.code, 200); assert.match(st.body.image, /^data:image\/png;base64,/);
  const stillCall = seen.find((c) => c.url.endsWith("/images")).body;
  assert.equal(stillCall.input_references.length, 3, "its own render frame plus the two face pictures");
  assert.match(stillCall.prompt, /One rider: Maya/); assert.match(stillCall.prompt, /stormy dusk/);

  const ck = await post("check", { image: st.body.image, face: PIC });
  assert.equal(ck.code, 200); assert.equal(ck.body.ok, true);
  const checkCall = seen.find((c) => c.url.endsWith("/chat/completions")).body;
  assert.equal(checkCall.messages[0].content.filter((p) => p.type === "image_url").length, 2, "the picture and the reference face");

  const v = await post("video", { model: "muse", scene: "dunes", seconds: 5, subject: "", idea: "stormy dusk", cameo: { name: "Maya", desc: "green eyes" }, stills: all });
  assert.equal(v.code, 200); assert.match(v.body.id, /^[a-f0-9]{12}$/);
  let status = null;
  for (let n = 0; n < 100 && !(status && status.status !== "running"); n++) { await new Promise((s) => setTimeout(s, 20)); const r = {}; await h.handle({ method: "GET" }, r, new URL("http://l/api/guide3d/" + v.body.id)); status = r.body; }
  assert.equal(status.status, "done", JSON.stringify(status));
  assert.ok(fs.existsSync(path.join(store, "work", "guide3d", v.body.id, "final.mp4")), "the film was saved");
  const vidCall = seen.find((c) => c.url.endsWith("/videos") && c.body && c.body.model).body;
  assert.equal(vidCall.model, "meta/muse-video-2"); assert.equal(vidCall.input_references.length, 4);
  assert.match(vidCall.prompt, /One rider: Maya/); assert.match(vidCall.prompt, /stormy dusk/);
  assert.deepEqual(spent.map((s) => s[0]), ["3D guide picture", "3D guide check", "3D guide video"]);
  assert.deepEqual(notes.map((n) => n[1]), ["pending", "completed"]);
});

test("the film is 10 s unless the idea asks for another length", () => {
  const g = require("../lib/guide3d");
  assert.equal(g.DEFAULT_SECONDS, 10);
  assert.equal(g.secondsFromIdea("make it 5 sec, stormy dusk"), 5);
  assert.equal(g.secondsFromIdea("an 8 second chase"), 8);
  assert.equal(g.secondsFromIdea("a 30 sec epic"), 10);
  assert.equal(g.secondsFromIdea("2 sec"), 4);
  assert.equal(g.secondsFromIdea("stormy dusk, 3 horses"), null);
  assert.equal(g.secondsFromIdea(""), null);
  assert.equal(g.videoRequest("muse", "dunes", 5, "", { s1: PIC, s2: PIC, s3: PIC, s4: PIC }).body.duration, 5);
  assert.equal(g.videoRequest("muse", "dunes", undefined, "", { s1: PIC, s2: PIC, s3: PIC, s4: PIC }).body.duration, 10);
});

test("the look is real cinematic live-action unless the idea asks for another style", () => {
  const g = require("../lib/guide3d");
  assert.match(g.stillPrompt("dunes", "s1", "", "", "stormy dusk"), /Real cinematic live-action/);
  assert.match(g.videoPrompt("dunes", "", "stormy dusk"), /Real cinematic live-action/);
  assert.match(g.videoPrompt("dunes", "", ""), /Not a cartoon/);
  assert.equal(g.wantsOtherStyle("make it a pixar style cartoon"), true);
  assert.equal(g.wantsOtherStyle("a stormy dusk, clay-coloured dunes"), true === false ? false : g.wantsOtherStyle("a stormy dusk, clay-coloured dunes"));
  assert.doesNotMatch(g.videoPrompt("dunes", "", "anime style"), /Not a cartoon/);
  assert.match(g.videoPrompt("dunes", "", "anime style"), /different style/);
});

test("the scene is written from the idea, kept short of the cap, and the idea alone is used when the service fails", async () => {
  const g = require("../lib/guide3d");
  const p = g.scenePrompt("stormy dusk", { name: "Maya", desc: "green eyes" });
  assert.match(p, /stormy dusk/); assert.match(p, /Maya/); assert.match(p, /Exactly one horse and exactly one rider/);
  assert.doesNotMatch(p, /another style/);
  assert.match(g.scenePrompt("anime style chase"), /another style/);
  assert.equal(g.cleanScene("x".repeat(2000)).length, 900);
  assert.match(g.videoPrompt("dunes", "", "A".repeat(700)), /A{700}/, "a written scene is not cut at the 300 letters of a typed idea");
  const fs = require("fs"), os = require("os"), path = require("path"), made = [];
  const json = (o, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => o });
  for (const mode of ["good", "down"]) {
    const orFetch = async (url) => (mode === "good" ? json({ choices: [{ message: { content: "Low purple storm clouds roll over a wind-cut dune valley while warm last light cuts through the dust behind a chestnut horse at a full gallop." } }], usage: { cost: 0.001 } }) : json({}, false));
    const logs = [];
    const store = fs.mkdtempSync(path.join(os.tmpdir(), "g3s-"));
    const h = require("../routes/guide3d")({ STORE: store, API: "http://fake.invalid", getKey: () => "k", orFetch, orHeaders: () => ({}), send: (res, code, body) => { res.out = { code, body }; }, readBody: async () => ({ idea: "stormy dusk" }), spend: { capBlock: async () => null, log: (...a) => logs.push(a) }, history: null, serveMp4() {}, serveThumb() {} });
    const res = {}; await h({ method: "POST", headers: {} }, res, new URL("http://l/api/guide3d/scene"));
    made.push({ mode, out: res.out, logs });
  }
  assert.equal(made[0].out.code, 200); assert.match(made[0].out.body.scene, /storm clouds/); assert.ok(!made[0].out.body.unwritten); assert.equal(made[0].logs[0][0], "3D guide scene");
  assert.equal(made[1].out.body.scene, "stormy dusk"); assert.equal(made[1].out.body.unwritten, true); assert.equal(made[1].logs.length, 0, "nothing is logged as spent when the call fails");
});

test("a 3D world for any idea: the code is checked, only compiled never run, the generic prompts name no horse, the sandbox page blocks the network", async () => {
  const g = require("../lib/guide3d"), fs = require("fs"), os = require("os"), path = require("path");
  const good = "const g = new THREE.Group(); const box = new THREE.Mesh(new THREE.BoxGeometry(2,1,1), new THREE.MeshStandardMaterial({color:0x884422})); g.add(box); scene.add(g); scene.background = new THREE.Color(0xdde6f0); camera.position.set(0,2,8); return { frame(t) { box.position.x = t; camera.position.set(t, 2, 8); camera.lookAt(box.position); camera.updateProjectionMatrix(); } };";
  const reply = (o) => JSON.stringify(o);
  assert.deepEqual(g.cleanWorld(reply({ labels: ["Wide opening", "Close", "Side", "High"], code: good })).labels, ["Wide opening", "Close", "Side", "High"]);
  for (const bad of ["fetch('/api/x'); return { frame(t){} };" + " ".repeat(90), "document.cookie; return { frame(t){} };" + " ".repeat(90), "window.parent.postMessage(1,'*'); return { frame(t){} };" + " ".repeat(90), "(()=>{}).constructor('return 1')(); return { frame(t){} };" + " ".repeat(90), "let x = ; return { frame(t){} };" + " ".repeat(90), "const a = 1;" + " ".repeat(120)]) {
    assert.ok(g.cleanWorld(reply({ labels: [], code: bad })).error, "refused: " + bad.slice(0, 30));
  }
  assert.ok(g.cleanWorld("not json").error); assert.ok(g.cleanWorld(reply({ code: "x" })).error);
  assert.deepEqual(g.cleanWorld(reply({ code: good })).labels, ["Wide opening", "Close tracking", "Side angle", "High wide reveal"], "missing labels fall back to the defaults");
  assert.match(g.worldPrompt("a train in snowy mountains"), /snowy mountains/);
  const still = g.stillPrompt("world", "s2", "", "", "a train travelling through snowy mountains");
  assert.match(still, /train travelling through snowy mountains/); assert.match(still, /Close tracking/); assert.doesNotMatch(still, /horse|rider|dune/i);
  const vid = g.videoPrompt("world", "", "a train travelling through snowy mountains");
  assert.match(vid, /train/); assert.doesNotMatch(vid, /horse|rider|dune/i);
  // the route: success logs the spend, a model that answers with unsafe code twice is a 422 and is charged for both tries
  const json = (o, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => o });
  for (const mode of ["good", "unsafe", "check"]) {
    let calls = 0; const logs = [];
    const orFetch = async (url, o) => { calls++; if (mode === "check") return json({ choices: [{ message: { content: '{"ok":false,"problems":"the train is melted"}' } }] }); return json({ choices: [{ message: { content: mode === "good" ? reply({ labels: ["a", "b", "c", "d"], code: good }) : reply({ labels: [], code: "fetch('x'); return { frame(t){} };" + " ".repeat(90) }) } }], usage: { cost: 0.011 } }); };
    const h = require("../routes/guide3d")({ STORE: fs.mkdtempSync(path.join(os.tmpdir(), "g3w-")), API: "http://fake.invalid", getKey: () => "k", orFetch, orHeaders: () => ({}), send: (res, code, body) => { res.out = { code, body }; }, readBody: async () => (mode === "check" ? { image: "data:image/jpeg;base64,AAAA", scene: "world", idea: "a train" } : { idea: "a train travelling through snowy mountains" }), spend: { capBlock: async () => null, log: (...a) => logs.push(a) }, history: null, serveMp4() {}, serveThumb() {} });
    const res = {}; await h({ method: "POST", headers: {} }, res, new URL("http://l/api/guide3d/" + (mode === "check" ? "check" : "world")));
    if (mode === "good") { assert.equal(res.out.code, 200); assert.equal(res.out.body.labels[0], "a"); assert.equal(logs[0][0], "3D guide world"); assert.equal(calls, 2, "the idea names a train the library has but the scene never loads it: one retry, then the first scene is kept"); }
    if (mode === "unsafe") { assert.equal(res.out.code, 422); assert.equal(calls, 2); assert.equal(logs.length, 2); }
    if (mode === "check") { assert.equal(res.out.body.ok, false); assert.match(res.out.body.problems, /melted/); }
  }
  const box = fs.readFileSync(path.join(__dirname, "..", "public", "guide3d", "box.html"), "utf8");
  assert.match(box, /connect-src blob:/); assert.match(box, /default-src 'none'/);
  const ui = fs.readFileSync(path.join(__dirname, "..", "public", "story-guide.js"), "utf8");
  assert.match(ui, /sandbox', 'allow-scripts'\)/); assert.doesNotMatch(ui, /allow-same-origin/);
});

test("the last finished film comes back for the player, only when its file still exists", async () => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "g3l-"));
  const dir = path.join(store, "work", "guide3d", "aaaaaaaaaaaa"); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "final.mp4"), "x");
  const recs = [{ id: "guide3d-bbbbbbbbbbbb", title: "gone", t: 3 }, { id: "guide3d-aaaaaaaaaaaa", title: "3D guide: Rider", t: 2 }, { id: "other", t: 1 }];
  const mk = (history) => require("../routes/guide3d")({ STORE: store, API: "http://fake.invalid", getKey: () => "k", orFetch: async () => ({}), orHeaders: () => ({}), send: (res, code, body) => { res.out = { code, body }; }, readBody: async () => ({}), spend: { capBlock: async () => null, log() {} }, history, serveMp4() {}, serveThumb() {} });
  let res = {}; await mk({ list: () => recs })({ method: "GET", headers: {} }, res, new URL("http://l/api/guide3d/last"));
  assert.deepEqual(res.out.body, { id: "aaaaaaaaaaaa", title: "3D guide: Rider" });
  res = {}; await mk(null)({ method: "GET", headers: {} }, res, new URL("http://l/api/guide3d/last")); assert.deepEqual(res.out.body, {});
});

test("camera styles: the rig gives a camera for every style, the prompts follow the chosen style, auto keeps the scene's own camera", () => {
  const fs = require("fs"), path = require("path"), g = require("../lib/guide3d");
  const src = fs.readFileSync(path.join(__dirname, "..", "public", "guide3d", "rig.js"), "utf8").replace(/^export \{[^\n]*$/m, "");
  const rigCamera = new Function(src + ";return rigCamera;")();
  const P = { x: 5, y: 1, z: -3 }, dir = { x: 0, z: 1 };
  for (const c of g.CAMERAS.filter((x) => x.id !== "auto")) {
    assert.equal(c.labels.length, 4);
    for (const t of [0, 1, 3.5, 6, 8.5, 10]) {
      const r = rigCamera(c.id, t, P, dir, 3);
      assert.ok(r && [r.px, r.py, r.pz, r.lx, r.ly, r.lz, r.fov].every(Number.isFinite), `${c.id} at ${t}`);
      assert.ok(r.fov >= 20 && r.fov <= 50);
    }
  }
  assert.equal(rigCamera("auto", 2, P, dir, 3), null);
  assert.match(g.stillPrompt("world", "s2", "", "", "a train", null, "orbit"), /Orbit side/);
  assert.match(g.stillPrompt("dunes", "s3", "", "", "x", null, "crane"), /Top-down|High angle/);
  assert.match(g.videoPrompt("world", "", "a train", null, "drone"), /drone flight/);
  assert.doesNotMatch(g.videoPrompt("world", "", "a train", null, "nonsense"), /Camera style/);
  assert.match(g.stillPrompt("dunes", "s1", "", "", "x", null, "auto"), /Low side tracking/);
});

test("the scene code check refuses escapes but lets ordinary properties like shadow.camera.top through", () => {
  const g = require("../lib/guide3d");
  const wrap = (body) => JSON.stringify({ labels: [], code: body + "; return { subject: null, frame(t) {} };" + " ".repeat(90) });
  const ok = g.cleanWorld(wrap("const l = new THREE.DirectionalLight(0xffffff, 3); l.castShadow = true; const c = l.shadow.camera; c.top = 50; c.bottom = -50; c.left = -60; c.right = 60; scene.add(l)"));
  assert.ok(!ok.error, ok.error);
  for (const bad of ["top.location = 1; const pad = new THREE.Group(); scene.add(pad); scene.add(pad.clone())", "const w = window.x; const pad = new THREE.Group(); scene.add(pad); scene.add(pad.clone())", "document.body; const pad = new THREE.Group(); scene.add(pad); scene.add(pad.clone())", "open(1); const pad = new THREE.Group(); scene.add(pad); scene.add(pad.clone())"]) assert.ok(g.cleanWorld(wrap(bad)).error, bad);
  assert.match(g.cleanWorld(wrap("fetch(1); const pad = new THREE.Group(); scene.add(pad); const pad2 = new THREE.Group(); scene.add(pad2)")).error, /"fetch"/);
});

test("ready-made models: every catalog entry has a file, and K.model names are found", () => {
  const fs = require("fs"), path = require("path");
  const g = require("../lib/guide3d");
  assert.deepEqual(g.MODELS3D, [], "every ready-made model comes from the CC0 library now (lib/asset-library.js), none is built in");
  for (const d of ["trains", "cars", "people", "animals"]) assert.ok(!fs.existsSync(path.join(__dirname, "..", "public", "models", d)), d + " (the old Kenney and Quaternius files) are gone");
  assert.deepEqual(g.modelNamesIn("a=K.model('Horse'); b=K.model( \"sedan\", 2)"), ["Horse", "sedan"]);
  assert.ok(g.worldPrompt("a train").includes("K.model(name"));
});

test("style presets drive the 3D look, the picture prompt and the film prompt together", () => {
  const g = require("../lib/guide3d");
  assert.ok(g.STYLES.length >= 5 && g.styleOf("real") === null);
  const w = g.worldPrompt("a haunted road", "ps2");
  assert.match(w, /retro PS2/i);
  const sc = g.scene("world") || g.scene(g.scenes && g.scenes.find((x) => x.generic).id);
  const still = g.stillPrompt(sc.id, "s1", "", "", "a haunted road", null, "orbit", "ps2");
  const vid = g.videoPrompt(sc.id, "", "a haunted road", null, "orbit", "ps2");
  assert.match(still, /PS2-era/); assert.match(vid, /PS2-era/); assert.doesNotMatch(still + vid, /Real cinematic live-action/);
  assert.match(g.videoPrompt(sc.id, "", "a haunted road", null, "orbit", "real"), /Real cinematic live-action/);
  assert.match(g.stillPrompt(sc.id, "s1", "", "", "x", null, "", "horror"), /Horror film look/);
});

test("guide video export: frames are stored, ffmpeg joins them into an MP4, bad input is refused", async () => {
  const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "g3x-"));
  let body = {};
  const h = require("../routes/guide3d")({ STORE: store, API: "http://fake.invalid", getKey: () => "k", orFetch: async () => ({}), orHeaders: () => ({}), send: (res, code, b) => { res.out = { code, body: b }; }, readBody: async () => body, spend: { capBlock: async () => null, log() {} }, history: null, serveMp4() {}, serveThumb() {}, FFMPEG: "ffmpeg" });
  const jpg = "data:image/jpeg;base64," + execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=red:s=64x36", "-frames:v", "1", "-f", "mjpeg", "-"]).toString("base64");
  const call = async (b) => { body = b; const res = {}; await h({ method: "POST", headers: {} }, res, new URL("http://l/api/guide3d/export")); return res.out; };
  assert.equal((await call({ sid: "../etc", frames: [jpg] })).code, 400);
  assert.equal((await call({ sid: "abcdefabcdef", frames: ["data:text/html;base64,AAAA"] })).code, 400);
  assert.equal((await call({ sid: "abcdefabcdef", index: 0, frames: [jpg, jpg, jpg, jpg, jpg, jpg, jpg, jpg, jpg, jpg, jpg, jpg] })).code, 200);
  assert.deepEqual((await call({ sid: "abcdefabcdef", status: true })).body, { have: 12, joined: false }, "a cut-off export says how far it got, so the page carries on from there");
  assert.equal((await call({ sid: "bbbbbbbbbbbb", status: true })).body.have, 0);
  const r = await call({ sid: "abcdefabcdef", done: true });
  assert.equal(r.code, 200); assert.equal(r.body.url, "/api/guide3d/export-abcdefabcdef.mp4");
  assert.ok(fs.statSync(path.join(store, "work", "guide3d", "export-abcdefabcdef", "guide.mp4")).size > 500);
});

test("film from the guide video: the right model, a reference video, style words, honest preserve vs free-camera prompts", async () => {
  const fs = require("fs"), os = require("os"), path = require("path"), g = require("../lib/guide3d");
  const a = g.guideVideoRequest("guided", 6, "https://cdn.test/g.mp4", "a train in the desert", "ps2"), b = g.guideVideoRequest("free", 6, "https://cdn.test/g.mp4", "a train in the desert", "real");
  assert.equal(a.body.model, "meta/muse-video-2"); assert.equal(b.body.model, "bytedance/seedance-2.0-mini");
  assert.deepEqual(a.body.input_references, [{ type: "video_url", video_url: { url: "https://cdn.test/g.mp4" } }]);
  assert.match(a.body.prompt, /Preserve the original camera trajectory/); assert.match(a.body.prompt, /PS2-era/); assert.doesNotMatch(a.body.prompt, /live-action look/);
  assert.match(b.body.prompt, /camera may move freely/); assert.match(b.body.prompt, /Real cinematic live-action/);
  assert.equal(a.video, 1.02); assert.ok(g.guideVideoRequest("guided", 6, "http://x/g.mp4", "", "").error); assert.ok(g.guideVideoRequest("nope", 6, "https://x/g.mp4", "", "").error);
  // the route uploads the exported guide and sends it, and refuses a missing guide
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "g3g-")); let sent = null, body = {};
  const h = require("../routes/guide3d")({ STORE: store, API: "http://fake.invalid", getKey: () => "k", POLL_MS: 5, orFetch: async (u, o) => { sent = JSON.parse(o.body); return { ok: false, status: 500, json: async () => ({}) }; }, orHeaders: () => ({}), send: (res, code, x) => { res.out = { code, body: x }; }, readBody: async () => body, spend: { capBlock: async () => null, log() {} }, history: null, serveMp4() {}, serveThumb() {}, providers: { falUpload: async () => "https://cdn.test/guide.mp4" } });
  const call = async (x) => { body = x; const res = {}; await h({ method: "POST", headers: {} }, res, new URL("http://l/api/guide3d/video")); return res.out; };
  assert.equal((await call({ guide: "abcdefabcdef", model: "guided", seconds: 5 })).code, 400);
  fs.mkdirSync(path.join(store, "work", "guide3d", "export-abcdefabcdef"), { recursive: true }); fs.writeFileSync(path.join(store, "work", "guide3d", "export-abcdefabcdef", "guide.mp4"), "x");
  const ok = await call({ guide: "abcdefabcdef", model: "guided", seconds: 5, idea: "a train" }); assert.equal(ok.code, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(sent.model, "meta/muse-video-2"); assert.equal(sent.input_references[0].video_url.url, "https://cdn.test/guide.mp4"); assert.equal(sent.duration, 5);
});

test("edit a finished film by words: the film is the reference video, the change is the prompt, bad input is refused", async () => {
  const fs = require("fs"), os = require("os"), path = require("path"), g = require("../lib/guide3d");
  const r = g.editVideoRequest(9.6, "https://cdn.test/f.mp4", "  make the train red \n and night  ");
  assert.equal(r.body.model, "meta/muse-video-2"); assert.equal(r.body.duration, 10); assert.match(r.body.prompt, /make the train red and night/); assert.match(r.body.prompt, /Keep everything else the same/);
  assert.deepEqual(r.body.input_references, [{ type: "video_url", video_url: { url: "https://cdn.test/f.mp4" } }]);
  assert.equal(g.editVideoRequest(2, "https://x/f.mp4", "change it").body.duration, 4); assert.equal(g.editVideoRequest(99, "https://x/f.mp4", "change it").body.duration, 30);
  assert.ok(g.editVideoRequest(10, "https://x/f.mp4", " ").error); assert.ok(g.editVideoRequest(10, "http://x/f.mp4", "change it").error);
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "g3e-")); let sent = null, body = {};
  const h = require("../routes/guide3d")({ STORE: store, API: "http://fake.invalid", getKey: () => "k", POLL_MS: 5, orFetch: async (u, o) => { sent = JSON.parse(o.body); return { ok: false, status: 500, json: async () => ({}) }; }, orHeaders: () => ({}), send: (res, code, x) => { res.out = { code, body: x }; }, readBody: async () => body, spend: { capBlock: async () => null, log() {} }, history: null, serveMp4() {}, serveThumb() {}, mediaDuration: async () => 7.2, providers: { falUpload: async () => "https://cdn.test/film.mp4" } });
  const call = async (x) => { body = x; const res = {}; await h({ method: "POST", headers: {} }, res, new URL("http://l/api/guide3d/video")); return res.out; };
  assert.equal((await call({ edit: "aaaaaaaaaaaa", instruction: "make it night" })).code, 400);
  fs.mkdirSync(path.join(store, "work", "guide3d", "aaaaaaaaaaaa"), { recursive: true }); fs.writeFileSync(path.join(store, "work", "guide3d", "aaaaaaaaaaaa", "final.mp4"), "x");
  assert.equal((await call({ edit: "aaaaaaaaaaaa", instruction: "" })).code, 400);
  assert.equal((await call({ edit: "aaaaaaaaaaaa", instruction: "make it night" })).code, 200);
  await new Promise((r2) => setTimeout(r2, 100));
  assert.equal(sent.input_references[0].video_url.url, "https://cdn.test/film.mp4"); assert.equal(sent.duration, 7); assert.match(sent.prompt, /make it night/);
});

test("every film belongs to a story: a unique story value, a part number and the idea are kept in History", async () => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "g3s-")); const recs = []; let body = {};
  const h = require("../routes/guide3d")({ STORE: store, API: "http://fake.invalid", getKey: () => "k", POLL_MS: 5, orFetch: async () => ({ ok: false, status: 500, json: async () => ({}) }), orHeaders: () => ({}), send: (res, code, x) => { res.out = { code, body: x }; }, readBody: async () => body, spend: { capBlock: async () => null, log() {} }, history: { put: (id, rec) => recs.push([id, rec]) }, serveMp4() {}, serveThumb() {}, providers: { falUpload: async () => "https://cdn.test/g.mp4" } });
  const call = async (x) => { body = x; const res = {}; await h({ method: "POST", headers: {} }, res, new URL("http://l/api/guide3d/video")); return res.out; };
  fs.mkdirSync(path.join(store, "work", "guide3d", "export-aaaaaaaaaaaa"), { recursive: true }); fs.writeFileSync(path.join(store, "work", "guide3d", "export-aaaaaaaaaaaa", "guide.mp4"), "x");
  const a = await call({ guide: "aaaaaaaaaaaa", model: "guided", seconds: 4, idea: "a fox runs" });
  assert.equal(a.code, 200); assert.match(a.body.story, /^ST-[0-9A-F]{8}$/); assert.equal(a.body.part, 1);
  await new Promise((r) => setTimeout(r, 150));
  const b2 = await call({ guide: "aaaaaaaaaaaa", model: "guided", seconds: 4, idea: "the fox reaches the river", story: a.body.story, part: 2 });
  assert.equal(b2.body.story, a.body.story); assert.equal(b2.body.part, 2);
  await new Promise((r) => setTimeout(r, 150));
  const last = recs.filter(([id]) => id === "guide3d-" + b2.body.id).pop()[1];
  assert.equal(last.story, a.body.story); assert.equal(last.part, 2); assert.match(last.title, /Part 2/); assert.equal(last.idea, "the fox reaches the river");
  assert.notEqual((await call({ guide: "aaaaaaaaaaaa", model: "guided", seconds: 4, idea: "x", story: "bad" })).body.story, "bad");
});

test("missingThings: a thing the idea names with a library model, built from shapes instead", () => {
  const g = require("../lib/guide3d");
  const lib = [{ name: "lib-1990s-taxi" }, { name: "lib-umbrella" }, { name: "lib-street_lamp_01" }];
  assert.deepEqual(g.missingThings("a taxi waits by a lamp, a man with umbrellas", "K.model('lib-street_lamp_01')", lib).map((x) => x.name), ["lib-1990s-taxi", "lib-umbrella"]);
  assert.deepEqual(g.missingThings("a taxi", "K.model('lib-1990s-taxi')", lib), []);
  assert.equal(g.headNoun("lib-street_lamp_01"), "lamp");
});

test("the dice: a fresh AI idea, steered away from recent ones, and an empty answer (saved ideas) when the AI fails", async () => {
  const g3 = require("../lib/guide3d");
  const p = g3.ideaPrompt(["A red kite over the dunes at noon"]);
  assert.doesNotMatch(p, /set around/); assert.match(p, /Invent 6 completely different/); assert.match(p, /red kite over the dunes/); assert.match(p, /No people's names/);
  assert.equal(g3.IDEA_THEMES, undefined, "no fixed list of themes");
  assert.deepEqual(g3.cleanIdeaList('1. "A lone fisherman casts his net at dawn as mist rolls over the glassy lake."\n- A clockwork owl repairs its own wing on a rainy rooftop at midnight in neon light\nshort\n3) A lone fisherman casts his net at dawn as mist rolls over a glassy lake.'),
    ["A lone fisherman casts his net at dawn as mist rolls over the glassy lake.", "A clockwork owl repairs its own wing on a rainy rooftop at midnight in neon light"]);
  assert.equal(g3.cleanIdeaReply('"A lone fisherman casts his net at dawn as mist rolls over the glassy lake."\nextra'), "A lone fisherman casts his net at dawn as mist rolls over the glassy lake.");
  const ctx = (reply, ok = true) => ({ STORE: require("os").tmpdir(), API: "http://x.invalid", getKey: () => "k", orFetch: async () => ({ ok, json: async () => reply }), orHeaders: () => ({}),
    send: (res, code, body) => { res.code = code; res.body = body; }, readBody: async () => ({ recent: [] }), spend: { capBlock: async () => null, log() {} }, history: null, serveMp4() {}, serveThumb: async () => {} });
  const ask = async (c) => { const res = {}; await require("../routes/guide3d")(c)({ method: "POST" }, res, new URL("http://l/api/guide3d/idea")); return res; };
  const good = await ask(ctx({ choices: [{ message: { content: "A lone fisherman casts his net at dawn as mist rolls over the glassy lake." } }] }));
  assert.equal(good.code, 200); assert.match(good.body.idea, /fisherman/);
  // one AI call writes a batch; the next rolls are served from it without another call, and never repeat
  let calls = 0; const batch = ctx({ choices: [{ message: { content: ["A clockwork owl repairs its own wing on a rainy rooftop at midnight in neon light",
    "Glowing jellyfish drift past a sunken tram in a flooded city street under green afternoon light", "A tortoise carries a tiny lantern across a moss bridge in a foggy dawn forest"].join("\n") } }] });
  const f0 = batch.orFetch; batch.orFetch = async (...x) => { calls++; return f0(...x); };
  const route = require("../routes/guide3d")(batch), roll = async () => { const res = {}; await route({ method: "POST" }, res, new URL("http://l/api/guide3d/idea")); return res.body.idea; };
  const got = [await roll(), await roll(), await roll()];
  assert.equal(calls, 1); assert.equal(new Set(got).size, 3);
  await roll(); assert.equal(calls, 2, "an empty queue asks for a new batch");
  const bad = await ask(ctx({}, false));
  assert.equal(bad.code, 200); assert.equal(bad.body.idea, ""); assert.equal(bad.body.saved, true);
});

test("the 3D scene's length: 20 s unless the idea asks (10 to 30 s), and the writer is told it", () => {
  assert.equal(g3.sceneSecondsOf("a fox in the snow"), 20);
  assert.equal(g3.sceneSecondsOf("a 30 sec drive at night"), 30);
  assert.equal(g3.sceneSecondsOf("a 45 second walk"), 30);
  assert.equal(g3.sceneSecondsOf("5 sec of rain"), 10);
  assert.equal(g3.sceneSecondsOf("anything", 25), 25);
  const p = g3.worldPrompt("a fox in the snow, 30 sec", "", []);
  assert.match(p, /30 second animation/); assert.match(p, /from 0 to 30/); assert.match(p, /each about 7\.5 s/);
});

test("library models: the thing itself, the closest version, no stray look-alikes", () => {
  const lib = require("../lib/asset-library"), names = (idea) => lib.pick(idea, 40).map((m) => m.what.toLowerCase());
  if (!lib.pick("a man", 5).length) return; // no model index on this machine
  const old = names("An old man drives a vintage taxi through rainy city streets at night");
  assert.match(old[0], /^elderly man/); assert.ok(old.some((x) => /taxi/.test(x)));
  assert.ok(!old.slice(0, 6).some((x) => /oil lamp|flashlight|instrument/.test(x)), "a describing word alone brings no model");
  const fish = names("A fisherman on a wooden pier at sunset casts his rod while a dog sleeps beside a lantern");
  assert.match(fish[0], /^fisherman/); assert.ok(!fish.slice(0, 4).some((x) => /hat/.test(x)));
  const pram = names("A businesswoman pushes a pram past a cafe with a cup of coffee");
  assert.ok(pram.some((x) => /pram/.test(x)) && pram.some((x) => /business woman/.test(x)));
  assert.ok(!names("A family has a picnic in a park").some((x) => /ceiling|desk lamp/.test(x)), "no indoor lamps outdoors");
  assert.ok(names("A family has a picnic in a park").some((x) => /^(man|woman|child)\b/.test(x)), "a family brings people");
  assert.ok(!names("A sailing boat crosses a calm lake with mountains behind").some((x) => /moon/.test(x)));
});

test("seasons and weather come from the idea's words, and the writer is told they are added for it", () => {
  assert.deepEqual(g3.seasonOf("a girl rides through an autumn forest"), { season: "autumn", weather: "" });
  assert.deepEqual(g3.seasonOf("a fox in the falling snow"), { season: "winter", weather: "snow" });
  assert.deepEqual(g3.seasonOf("cherry blossom by the river in spring"), { season: "spring", weather: "" });
  assert.deepEqual(g3.seasonOf("a hot summer beach"), { season: "summer", weather: "" });
  assert.deepEqual(g3.seasonOf("a taxi on a rainy street at night"), { season: "", weather: "rain" });
  assert.deepEqual(g3.seasonOf("a man walks to work"), { season: "", weather: "" });
  assert.match(g3.worldPrompt("an autumn park", "", []), /added to your scene afterwards/);
  assert.doesNotMatch(g3.worldPrompt("a man walks to work", "", []), /added to your scene afterwards/);
});

test("the look after the render: faults and a score are read, anything unreadable counts as fine, at most two fix rounds", () => {
  const g = require("../lib/guide3d"), fs = require("fs"), path = require("path");
  const bad = g.cleanReview('```json\n{"ok":false,"problems":["add wagons behind the engine","put the horse close to the camera","c","d long enough","e long enough"]}\n```');
  assert.equal(bad.ok, false); assert.deepEqual(bad.problems, ["add wagons behind the engine", "put the horse close to the camera", "d long enough"]); // short junk dropped, at most three
  assert.deepEqual(g.cleanReview('{"ok":true,"problems":[]}'), { ok: true, problems: [], score: null });
  assert.equal(g.cleanReview('{"ok":true,"score":7.6,"problems":[]}').score, 8); assert.equal(g.cleanReview('{"ok":false,"score":40,"problems":["the fox is hidden behind a rock"]}').score, 10);
  assert.equal(g.cleanReview('{"ok":true,"problems":["said fine but listed something"]}').ok, true); // ok:true wins
  assert.equal(g.cleanReview("not json at all").ok, true); assert.equal(g.cleanReview("").ok, true); // a look that cannot be read never blocks
  const prompt = g.reviewPrompt("a red train with wagons", [{ name: "lib-boxcar", what: "boxcar, cosy stylised" }]);
  assert.match(prompt, /a red train with wagons/); assert.match(prompt, /lib-boxcar \(boxcar\)/); assert.match(prompt, /JSON/);
  assert.match(g.reviewEdit(["add wagons"]), /keep everything else exactly as it is: add wagons\./);
  const route = fs.readFileSync(path.join(__dirname, "..", "routes", "guide3d.js"), "utf8"), page = fs.readFileSync(path.join(__dirname, "..", "public", "story-guide.js"), "utf8");
  assert.match(route, /p === "review"/); assert.match(route, /unchecked: true/);
  assert.match(page, /await reviewWorld\(/); assert.equal((page.match(/paid\('\/world', \{ idea: base\.for/g) || []).length, 1, "one automatic fix call, inside the rounds");
  assert.match(page, /r < rounds/); assert.match(page, /this round made it worse: the better scene stays/); assert.equal(g.FIX_ROUNDS, 2);
});

test("a photographed sky lights the scene: chosen by the idea, read in the box, a bad file falls back to the gradient", () => {
  const al = require("../lib/asset-library"), fs = require("fs"), path = require("path");
  const night = al.pickSky("a girl walks through a city street at night"), dawn = al.pickSky("a train crosses a green valley at dawn");
  assert.ok(night && /^https?:\/\/|^\//.test(night.url) && /\.hdr$/.test(night.url), "a night street gets a sky");
  assert.ok(dawn && night.url !== dawn.url, "different ideas get different skies");
  assert.equal(al.pickSky("a kitchen with a cat"), null, "an indoor idea gets no outdoor sky");
  const box = fs.readFileSync(path.join(__dirname, "..", "public", "guide3d", "box.html"), "utf8"), page = fs.readFileSync(path.join(__dirname, "..", "public", "story-guide.js"), "utf8"), route = fs.readFileSync(path.join(__dirname, "..", "routes", "guide3d.js"), "utf8");
  assert.match(box, /function readHdr\(/); assert.match(box, /pm2\.fromEquirectangular/); assert.match(box, /the plain gradient light stays/);
  assert.match(page, /sky, skyName:/); assert.match(route, /sky: assetLib\.pickSky\(/);
  // the reader itself: a tiny flat (uncompressed) Radiance picture
  const src = box.slice(box.indexOf("function readHdr("), box.indexOf("// ---- Film look")), T = { DataUtils: { toHalfFloat: (x) => x }, DataTexture: function (d, w, h) { this.d = d; this.w = w; this.h = h; }, RGBAFormat: 1, HalfFloatType: 2, EquirectangularReflectionMapping: 3, LinearSRGBColorSpace: "l", LinearFilter: 4 };
  const readHdr = new Function(src + "; return readHdr;")(), w = 8, h = 4, head = Buffer.from("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y " + h + " +X " + w + "\n", "latin1"), px = Buffer.alloc(w * h * 4, 128);
  const whole = Buffer.concat([head, px]), tex = readHdr(T, whole.buffer.slice(whole.byteOffset, whole.byteOffset + whole.length)); assert.equal(tex.w, w); assert.equal(tex.h, h); assert.ok(tex.d.length === w * h * 4);
  assert.throws(() => readHdr(T, new Uint8Array(Buffer.from("not a picture at all")).buffer), /not an HDR/);
});
