// Intelligence V2. Everything here is offline and deterministic: it checks what the app records, plans and reports.
// None of it says anything about how good a video looks; that only comes from real productions and your ratings.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { Readable } = require("stream");
const { spawn, spawnSync } = require("child_process");
process.env.CAMEO_POLL_MS = "5";
const { createIntelligence, continuity, motion, actions } = require("../lib/intelligence");
const { createStore, TABLE } = require("../lib/intelligence/store");
const evidence = require("../lib/intelligence/evidence");
const taxonomy = require("../lib/intelligence/taxonomy");
const profiles = require("../lib/intelligence/profiles");
const { persistentMap } = require("../lib/store");
const { createRenderer } = require("../lib/render");
const { createJobQueue, connect } = require("../lib/jobqueue");
const { withSync } = require("../lib/objstore");
const space = require("../lib/space");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "intel2-"));
const quiet = { log() {}, warn() {}, error() {} };
const silenced = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
const until = async (fn, ms = 60000) => { const end = Date.now() + ms; while (!(await fn())) { if (Date.now() > end) throw new Error("timed out waiting"); await new Promise((r) => setTimeout(r, 25)); } };
const fresh = (opts) => createIntelligence(temp(), opts);

let n = 0;
// one finished shot, judged by the user when a rating is given
function shot(intel, { model = "m/one-2", idea = "Mira walks to the window.", keys, rating = null, cost = 0.5, look = "Warm", template = "pe-2", sent, ...more } = {}) {
  const id = "j" + ++n;
  const prompt = sent || idea + (keys?.length ? " " + keys.join(" ") : "");
  intel.record({ id, jobId: id, model, idea, prompt, look, feature: "Story", shot: { shot: "medium" }, duration: 5, resolution: "720p",
    prompting: { template, version: crypto.createHash("sha1").update(prompt).digest("hex").slice(0, 10), lessons: [], ...(keys ? { keys } : {}) }, ...more });
  intel.finish(id, { status: "completed", cost });
  if (rating) intel.feedback(id, { rating });
  return id;
}

// ---------- languages ----------
const WORDINGS = {
  walk: ["Mira walks to the door", "Mira strolls along the path", "Mira darwaze ki taraf chalti hai", "मीरा धीरे धीरे चलती है"],
  turn: ["He turns around", "Ravi achanak mudta hai", "रवि अचानक मुड़ता है"],
  "look-back": ["She looks back over her shoulder", "Ravi peeche mudkar dekhta hai", "वह पीछे मुड़कर देखती है"],
  "sit-down": ["Dev sits down", "Dev takes a seat", "Dev kursi par baith jata hai", "वह कुर्सी पर बैठ जाता है"],
  "stand-up": ["Dev stands up", "Dev gets up", "Dev khada ho jata hai", "वह खड़ा हो जाता है"],
  run: ["The boy sprints across the field", "Ladka maidan mein daudta hai", "लड़का मैदान में दौड़ता है"],
  "raise-arm": ["She raises her right hand", "Woh apna haath upar uthati hai", "वह अपना हाथ उठाती है"],
  "pick-up": ["He picks the old brass key up", "Woh kitab uthata hai", "वह किताब उठाता है"],
  "open-door": ["She opens the wooden door", "Woh darwaza kholti hai", "वह दरवाज़ा खोलती है"],
  hug: ["They embrace", "Maa bete ko gale lagati hai", "माँ बेटे को गले लगाती है"],
  point: ["He points at the sky", "Woh aasman ki taraf ishara karta hai", "वह आसमान की तरफ इशारा करता है"],
  "look-at": ["Mira looks at Dev", "Mira Dev ki taraf dekhti hai", "मीरा देव की तरफ देखती है"],
};
test("languages: common actions are recognised in English, Hindi and Hinglish, and the words are left as written", () => {
  for (const [id, list] of Object.entries(WORDINGS)) for (const words of list) {
    const r = actions.normalise(words);
    assert.ok(r.actions.some((a) => a.id === id), `${id}: ${words} -> ${r.actions.map((a) => a.id)}`);
    assert.equal(r.text, words);
  }
});

test("languages: unknown wording is kept intact, speech is not read as action, and a negation is not an action", () => {
  const odd = "Woh dheere se muskurati hai.";
  assert.deepEqual(actions.normalise(odd), { text: odd, actions: [], unknown: ["Woh dheere se muskurati hai"] });
  assert.deepEqual(actions.ids('Mira says "run to the door and sit down".'), []);
  for (const t of ["He does not sit down", "वह नहीं चलता", "Woh nahi daudta"]) assert.deepEqual(actions.ids(t), [], t);
  const hindi = "मीरा दरवाज़ा खोलती है।";
  const spec = motion.spec({ prompt: hindi, shot: { shot: "medium" } });
  assert.deepEqual(spec.subject, ["मीरा दरवाज़ा खोलती है"], "the beat is the user's own words, not a translation");
  assert.equal(spec.mode, "action");
});

// ---------- motion and model evidence ----------
test("motion: structured and short; a simple action is not given more lines than it needs", () => {
  const one = motion.spec({ prompt: "Mira walks to the window.", shot: { shot: "medium", from: "at the table", to: "at the window" }, seconds: 5 });
  assert.deepEqual([one.start, one.end, one.progression, one.actions], ["at the table", "at the window", ["Mira walks to the window"], ["walk"]]);
  assert.ok(!motion.promptParts(one).some((p) => p.key === "order"));
  assert.deepEqual(motion.promptLines(one), motion.promptParts(one).map((p) => p.text));
});

test("motion: an instruction is left out for a model only after enough judged shots on both sides say so", () => {
  const intel = fresh();
  const make = (keys, rating, count, model) => { for (let i = 0; i < count; i++) shot(intel, { model, keys, rating }); };
  const ask = (model) => intel.prepare({ prompt: "Mira walks to the window.", shot: { shot: "medium", to: "at the window" }, model, cameraMode: "locked", seconds: 5 });
  make(["body", "timing", "perform"], "incorrect", 5, "m/one-2");
  make(["body", "perform"], "excellent", 4, "m/one-2");
  assert.ok(ask("m/one-2").keys.includes("timing"), "four on one side is not enough");
  make(["body", "perform"], "excellent", 1, "m/one-2");
  const after = ask("m/one-2");
  assert.ok(!after.keys.includes("timing"));
  assert.ok(after.keys.includes("body"), "only the instruction the evidence is about is dropped");
  assert.deepEqual(after.omitted.map((o) => o.key), ["timing"]);
  assert.match(after.dropped.find((d) => /Timing/.test(d.text)).why, /left out on evidence: 100% of 5 judged walking shots/);
  assert.ok(ask("m/two-1").keys.includes("timing"), "another model is not affected");
  const profile = intel.profile("m/one-2");
  assert.equal(profile.dimensions.category[0].value, "walking");
  assert.equal(profile.dimensions.duration[0].value, "5 s");
});

test("taxonomy: shots are put in comparable categories", () => {
  const of = (idea, more = {}) => taxonomy.shapeOf({ idea, motion: motion.spec({ prompt: idea, shot: { shot: "medium" } }), ...more }).category;
  assert.equal(of("A wide shot of the city skyline at dawn.", { shot: { shot: "wide" } }), "establishing");
  assert.equal(of("Mira walks along the road."), "walking");
  assert.equal(of("Mira runs for the bus."), "running");
  assert.equal(of("Mira hugs her father."), "interaction");
  assert.equal(of("Mira picks up the cup."), "object");
  assert.equal(of("Mira walks in, sits down, then picks up the letter."), "complex");
  assert.equal(of("Mira answers.", { shot: { shot: "closeup", lines: [{ who: "Mira", text: "Yes." }] } }), "dialogue");
  assert.equal(taxonomy.shapeOf({ kind: "still", idea: "a portrait" }).category, "still");
});

// ---------- scene graph and continuity ----------
const plan = () => ({ bible: "Mira is 30 and wears a blue saree. Dev is 40 in a grey shirt.", characters: [{ name: "Mira" }, { name: "Dev" }], scenes: [
  { scene: 1, title: "The letter", shot: "wide", prompt: "Night. Mira sits on a chair in the kitchen, warm lamp light, a tense quiet. Mira picks up the letter.", from: "empty-handed", to: "Mira reading, facing the window", seconds: 5, narration: "  वह चिट्ठी  खोलती है।  " },
  { scene: 1, shot: "closeup", prompt: "Mira reads.", seconds: 4, lines: [{ who: "Mira", text: "Why now,  Papa?", feel: "hurt" }] },
  { scene: 2, shot: "wide", prompt: "Next morning. Dev walks into the garden.", to: "Dev at the gate", seconds: 5, transition: "fade" },
] });
test("scene graph: shots inherit their scene and know before and after; dialogue and narration stay verbatim", () => {
  const p = plan(), before = JSON.stringify(p), g = continuity.sceneGraph(p);
  assert.equal(JSON.stringify(p), before, "the screenplay is only read");
  const [one] = g.scenes, [a, b, c] = g.shots;
  assert.deepEqual([one.location, one.timeOfDay, one.wardrobe.Mira, one.emotion], ["a chair in the kitchen", "night", "blue saree", ["hurt"]]);
  assert.ok(one.atmosphere.includes("tense")); assert.match(one.lighting, /lamp light/); assert.equal(one.orientation.Mira, "facing the window");
  assert.equal(one.objects.letter.heldBy, "Mira");
  assert.equal(one.narration[0].text, p.scenes[0].narration);
  assert.equal(one.dialogue[0].text, "Why now,  Papa?");
  assert.equal(a.narration, p.scenes[0].narration);
  assert.deepEqual([a.before, a.after.index, b.before.sameScene, b.after.sameScene, b.dependsOn], [null, 1, true, false, [0]]);
  assert.deepEqual([b.holding, b.wardrobe, b.startsWith.posture], [{ Mira: "letter" }, { Mira: "blue saree" }, { Mira: "sitting" }]);
  assert.match(b.inherits, /still night; Mira still has the letter; Mira is still sitting/);
  assert.ok(!b.inherits.includes("grey shirt"), "the whole bible is not repeated");
  assert.equal(c.inherits, "", "nothing carries into another scene");
});

test("continuity: state carries in Hindi and Hinglish, changed clothing persists", () => {
  const hi = continuity.carry([{ scene: 1, prompt: "रात। मीरा रसोई में बैठी है। मीरा किताब उठाती है।" }], { scene: 1, prompt: "मीरा मुस्कुराती है।" }, ["मीरा"]).note;
  for (const part of ["still night", "मीरा still has the book", "मीरा is still sitting", "the same place (the kitchen)"]) assert.ok(hi.includes(part), part + " in " + hi);
  const mix = continuity.carry([{ scene: 1, prompt: "Raat ko baarish. Mira chhata uthati hai." }], { scene: 1, prompt: "Mira muskurati hai." }, ["Mira"]).note;
  assert.match(mix, /still night; the same rain; Mira still has the umbrella/);
  const wear = continuity.carry([{ scene: 1, prompt: "Mira changes into a red jacket." }], { scene: 1, prompt: "Mira smiles." }, ["Mira"]).note;
  assert.match(wear, /Mira is still wearing the red jacket/);
});

test("continuity: errors are reported with shots and words; intentional changes are left alone", () => {
  const base = { characters: [{ name: "Mira" }, { name: "Dev" }], bible: "Mira wears a blue saree." };
  const bad = { ...base, scenes: [{ scene: 1, prompt: "Night. Mira sits in the kitchen. Mira picks up the letter." }, { scene: 1, prompt: "Morning. Mira in a red saree walks to the window. Dev holds the letter." }] };
  const copy = JSON.stringify(bad), found = continuity.check(bad).filter((f) => f.kind !== "ending"); // neither shot says where it ends
  assert.equal(JSON.stringify(bad), copy, "nothing is corrected by itself");
  assert.deepEqual(found.map((f) => f.kind).sort(), ["clothing", "posture", "prop", "time"]);
  const time = found.find((f) => f.kind === "time");
  assert.deepEqual(time.shots, [1, 2]); assert.match(time.evidence[0], /^Shot 1: "Night/); assert.match(time.evidence[1], /^Shot 2: "Morning/);
  const meant = { ...base, scenes: [{ scene: 1, prompt: "Night. Mira sits in the kitchen." }, { scene: 1, prompt: "Later, by morning, Mira changes into a red saree and gets up." }] };
  assert.deepEqual(continuity.check(meant).filter((f) => f.kind !== "ending"), []);
});

// ---------- evidence ----------
test("evidence: thresholds, and offline results never count as production", () => {
  assert.deepEqual([4, 5, 10, 20].map(evidence.forSample), ["insufficient", "preliminary", "supported", "strong"]);
  assert.equal(evidence.forPattern({ n: 1 }), "insufficient");
  assert.equal(evidence.forPattern({ n: 2 }), "preliminary");
  assert.equal(evidence.forPattern({ n: 3, against: 2 }), "supported");
  assert.equal(evidence.forPattern({ n: 3, against: 6 }), "preliminary", "mostly contradicted");
  assert.equal(evidence.forPattern({ n: 10, against: 2, byUser: 3 }), "strong");
  assert.equal(evidence.forPattern({ n: 10, against: 2, byUser: 0 }), "supported", "strong needs the user's word");
  const intel = fresh();
  for (let i = 0; i < 6; i++) shot(intel, { rating: "excellent", origin: "offline" });
  const a = intel.insights();
  assert.equal(a.sources.offline, 6); assert.equal(a.sources.production, 0);
  assert.deepEqual(a.byCategory, []); assert.equal(intel.summary().totals.shots, 0); assert.deepEqual(intel.lessons(), []); assert.deepEqual(intel.adjustments(), {});
});

test("evidence: one success is not a rule; lessons keep examples for and against", () => {
  const intel = fresh();
  shot(intel, { rating: "excellent" });
  assert.deepEqual(intel.lessons(), []);
  const bad = [1, 2].map(() => { const id = shot(intel); intel.feedback(id, { rating: "incorrect", reason: "wrong face" }); return id; });
  const lesson = intel.lessons().find((l) => l.kind === "avoid");
  assert.equal(lesson.level, "preliminary"); assert.equal(lesson.count, 2); assert.equal(lesson.against, 1);
  assert.deepEqual(lesson.examples.sort(), bad.sort()); assert.equal(lesson.counterExamples.length, 1);
  assert.deepEqual(intel.rules().active, [], "nothing is promoted without approval");
});

test("analytics: nothing is ranked below five judged shots, and technical and user results stay separate", () => {
  const intel = fresh();
  for (let i = 0; i < 4; i++) shot(intel, { model: "m/one-2", rating: "excellent" });
  let walking = intel.insights().byCategory.find((c) => c.id === "walking");
  assert.deepEqual(walking.ranked, []); assert.equal(walking.tooFew[0].successRate, null); assert.equal(walking.tooFew[0].level, "insufficient");
  shot(intel, { model: "m/one-2", rating: "incorrect" });
  walking = intel.insights().byCategory.find((c) => c.id === "walking");
  const [row] = walking.ranked;
  assert.deepEqual([row.judged, row.successRate, row.level], [5, 0.8, "preliminary"]);
  assert.deepEqual(row.user, { rated: 5, positive: 4 }); assert.deepEqual(row.tech, { checked: 0, passed: 0 });
  assert.ok(!("score" in row));
  assert.equal(intel.insights().byLook[0].ranked[0].judged, 5);
});

test("remakes: replaced and replacement ratings, success, and cost per accepted shot and liked film", () => {
  const intel = fresh();
  const first = shot(intel, { productionId: "p1", shotId: "s1", cost: 0.4, rating: "incorrect" });
  const second = shot(intel, { productionId: "p1", shotId: "s1", cost: 0.6, rating: "excellent" });
  intel.film({ filmId: "story-f1", ids: [second], qc: { status: "pass", score: 90 } });
  intel.rate([second], { rating: 5 });
  const a = intel.insights();
  assert.deepEqual([a.remakes.pairs, a.remakes.succeeded, a.remakes.successRate], [1, 1, null], "one remake is not a rate");
  assert.equal(a.remakes.originalRatings.incorrect, 1); assert.equal(a.remakes.replacementRatings.excellent, 1);
  assert.equal(intel.get(second).remakeOf, first);
  assert.deepEqual([a.costs.avgCostOfAcceptedShot, a.costs.spentPerAcceptedShot, a.costs.avgCostPerLikedFilm, a.costs.likedFilms], [0.6, 1, 0.6, 1]);
  assert.deepEqual([a.sources.remake, a.sources.film], [2, 1]);
});

test("prompt versions: text, results and sample size per version; comparing needs five each and promotes nothing", () => {
  const intel = fresh();
  for (let i = 0; i < 5; i++) shot(intel, { sent: "Prompt A", rating: i < 4 ? "excellent" : "incorrect" });
  for (let i = 0; i < 4; i++) shot(intel, { sent: "Prompt B", rating: "excellent" });
  let list = intel.versions();
  const A = list.find((v) => v.prompt === "Prompt A"), B = () => list.find((v) => v.prompt === "Prompt B");
  assert.deepEqual([A.model, A.category, A.judged, A.successRate, A.cost, A.ratings.excellent, A.technical.unchecked, A.remade], ["m/one-2", "walking", 5, 0.8, 2.5, 4, 5, 0]);
  assert.match(intel.compare(A.key, B().key).verdict, /Insufficient evidence/);
  assert.equal(B().successRate, null);
  shot(intel, { sent: "Prompt B", rating: "excellent" });
  list = intel.versions();
  const r = intel.compare(A.key, B().key);
  assert.match(r.verdict, /B succeeded 20 points more often/); assert.match(r.note, /Nothing is changed or promoted/); assert.equal(r.comparable, true);
  assert.equal(intel.rules().version, 0);
  assert.equal(intel.versions({ by: "template" })[0].judged, 10);
  assert.throws(() => intel.compare("no", "such"), /not in the records/);
});

// ---------- capture ----------
test("capture: stills and Clipper renders are kept apart from video shots; repeats update, retries add their cost", () => {
  const intel = fresh();
  const still = { id: "st1", kind: "still", task: "still", feature: "Storyboard", model: "img/a", prompt: "data:image/png;base64,AAAA a portrait", settings: { picturesAsked: 1, apiKey: "sk-abcdefghijklmnop" } };
  intel.capture({ ...still, result: { status: "completed" } });
  const x = intel.get("st1");
  assert.deepEqual([x.cost, x.latencyMs, x.params.duration, x.params.resolution], [null, null, null, null], "what was not reported is not made up");
  assert.deepEqual(x.settings, { picturesAsked: 1 }); assert.ok(!x.prompt.includes("base64"));
  const clip = { id: "short-9", kind: "clipper", task: "clipper", feature: "Clipper", model: "vision/a", duration: 22 };
  intel.capture({ ...clip, run: "1", result: { status: "failed", error: "boom", cost: 0.02 } });
  intel.capture({ ...clip, run: "1", result: { status: "failed", error: "boom", cost: 0.02 } });
  assert.equal(intel.get("short-9").cost, 0.02, "the same event twice");
  intel.capture({ ...clip, run: "2", result: { status: "completed", cost: 0.05 } });
  assert.deepEqual([intel.get("short-9").cost, intel.get("short-9").status, intel.get("short-9").error], [0.07, "completed", null]);
  assert.equal(intel.experiences().length, 2);
  assert.equal(intel.summary().totals.shots, 0); assert.deepEqual(intel.unjudged(), [], "the AI judge is for video only");
  assert.deepEqual(intel.insights().workflows.map((w) => [w.kind, w.records]).sort(), [["clipper", 1], ["still", 1]]);
  assert.deepEqual(intel.insights().byCategory, []);
});

test("capture: a job recorded twice is not reset", () => {
  const intel = fresh();
  const id = shot(intel, { rating: "excellent" });
  intel.record({ id, jobId: id, model: "m/other" });
  assert.deepEqual([intel.get(id).status, intel.get(id).outcome, intel.get(id).model], ["completed", "success", "m/one-2"]);
});

// a face swap through its real route, with the provider faked
test("face swap: the settings really used are recorded; a refusal is recorded and sent only once", async () => {
  const root = temp(), intel = fresh(), sent = [];
  let refuse = false;
  const ctx = {
    STORE: root, API: "http://fake", FFMPEG: "ffmpeg", send: (res, code, obj) => Object.assign(res, { code, obj }), readBody: async (req) => req.body,
    run: async () => {}, spend: { videoBlock: () => null, log: () => {} }, serveMp4: () => {}, mediaDuration: async () => 6.2, hasAudio: async () => true,
    history: { put: () => {} }, jobs: new Map(), imgFile: () => undefined, viewFile: () => undefined, frameToJpeg: async (f) => f, fetchLink: null, orFetch: async () => { throw new Error("no paid call expected"); }, orHeaders: () => ({}),
    ensureVideo: async () => {}, readInf: () => [], intel,
    providers: { configured: () => ({ fal: true }), falUpload: async () => "https://files/x", submitFalApp: async (app, input) => { sent.push({ app, input }); if (refuse) throw new Error("not allowed"); return { id: "fal_abc", job: { provider: "fal" } }; } },
  };
  const swap = require("../routes/faceswap")(ctx);
  const token = "a".repeat(24);
  fs.writeFileSync(path.join(root, "work", "swap", token + ".mp4"), "x");
  const post = async () => { const res = {}; await swap({ method: "POST", body: { consent: true, token, face: "data:image/jpeg;base64,QUJD", engine: "pixverse", keyframe: 12 } }, res, new URL("http://x/api/swap")); return res; };
  assert.equal((await post()).code, 202);
  const x = intel.get("fal_abc");
  assert.deepEqual([x.kind, x.feature, x.model, x.params.duration, x.params.resolution], ["swap", "Face swap", "fal-ai/pixverse/swap", 6.2, "720p"]);
  assert.deepEqual([x.settings.engine, x.settings.keyframe, x.settings.voiceAsked, x.settings.voiceApplied, x.settings.faceFrom, x.settings.cropped], ["pixverse", 12, "keep", "restore", "uploaded picture", false]);
  assert.ok(!JSON.stringify(x).includes("QUJD") && !JSON.stringify(x).includes("https://files"), "neither the face nor the links are kept");
  intel.finish("fal_abc", { status: "completed", cost: 0.35 });
  assert.equal(intel.get("fal_abc").settings.engine, "pixverse");
  refuse = true;
  assert.equal((await post()).code, 502);
  assert.equal(sent.length, 2, "a refused swap is not sent again");
  assert.equal(intel.experiences({ outcome: "failed" }).length, 1);
});

// the Story picture routes, with the image model faked
test("stills: story pictures are recorded with their settings, success and failure, one request each", async () => {
  const root = temp(), seen = [], calls = [];
  let fail = false;
  const reply = () => (fail ? { ok: false, status: 400, json: async () => ({ error: { message: "refused" } }) } : { ok: true, status: 200, json: async () => ({ data: [{ b64_json: "QUJD", media_type: "image/png" }], usage: { cost: 0.03 } }) });
  const ctx = {
    STORE: root, DATA: root, STILLS: root, API: "http://fake", getKey: () => "k", orHeaders: () => ({}), orFetch: async (u, o) => { calls.push(JSON.parse(o.body)); return reply(); },
    send: (res, code, obj) => Object.assign(res, { code, obj }), readBody: async (req) => req.body, run: async () => {}, spend: { log: () => {} }, settings: { get: () => ({ imageModel: "img/a" }) },
    renderSlot: createRenderer({ log: quiet }), themes: { get: () => null }, themeText: () => "", readInf: () => [], imgFile: () => undefined,
    intelStill: (feature, body, more) => seen.push({ feature, body, more }),
  };
  const story = require("../routes/story")(ctx);
  const post = async () => { const res = {}; await story.handle({ method: "POST", headers: {}, body: { prompt: "A garden", aspect_ratio: "16:9" } }, res, new URL("http://x/api/still")); return res; };
  assert.equal((await post()).code, 200);
  fail = true;
  assert.equal((await post()).code, 400);
  assert.equal(calls.length, 2);
  assert.deepEqual(seen.map((s) => [s.feature, s.body.model, s.body.aspect_ratio, s.more.status || "completed", s.more.cost]), [["Storyboard", "img/a", "16:9", "completed", 0.03], ["Storyboard", "img/a", "16:9", "failed", undefined]]);
});

// ---------- Clipper, on a real render worker ----------
const FF = process.env.FFMPEG_PATH || "ffmpeg";
const hasFF = spawnSync(FF, ["-version"]).status === 0;
const run = (args, cwd) => new Promise((resolve, reject) => {
  const p = spawn(FF, ["-hide_banner", ...args], { cwd });
  let err = "";
  p.stderr.on("data", (d) => (err += d));
  p.on("close", (c) => (c === 0 ? resolve(err) : reject(new Error(err.slice(-800)))));
});
function memBucket() {
  const m = new Map();
  return { kind: "mem", shared: false,
    async put(k, f) { m.set(k, fs.readFileSync(f)); },
    async get(k, f) { if (!m.has(k)) throw Object.assign(new Error("404"), { status: 404 }); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, m.get(k)); },
    async del(k) { m.delete(k); },
    async list(p) { return [...m.keys()].filter((k) => k.startsWith(p)).map((key) => ({ key, size: m.get(key).length })); } };
}
// PostgreSQL: a server when TEST_DATABASE_URL is set, else PGlite (PostgreSQL compiled to WASM, a dev dependency)
async function postgres() {
  if (process.env.TEST_DATABASE_URL) { const pool = connect(process.env.TEST_DATABASE_URL); return { db: pool, real: true, close: () => pool.end() }; }
  try { const { PGlite } = await import("@electric-sql/pglite"); const db = new PGlite(); return { db, real: false, close: () => db.close() }; } catch { return null; }
}

test("render worker end to end: a Clipper render on the worker is recorded once by the web service, for the right space", { skip: !hasFF && "ffmpeg not installed" }, async (t) => {
  let PGlite;
  try { ({ PGlite } = await import("@electric-sql/pglite")); } catch { return t.skip("PGlite not installed: npm install"); }
  const createShorts = require("../shorts");
  const db = new PGlite(), queue = createJobQueue(db, { backoffBaseSec: 0, backoffMaxSec: 0 });
  await queue.migrate();
  const bucket = memBucket(), webRoot = temp(), workerRoot = temp(), media = temp();
  const file = (name, args) => { spawnSync(FF, ["-y", ...args, name], { cwd: media }); return fs.readFileSync(path.join(media, name)); };
  const picture = file("p.jpg", ["-f", "lavfi", "-i", "testsrc=s=320x240", "-frames:v", "1"]);
  const drawn = file("c.png", ["-f", "lavfi", "-i", "color=c=red:s=180x320", "-frames:v", "1"]);
  const voice = file("v.mp3", ["-f", "lavfi", "-i", "sine=duration=1.5"]);
  const calls = [];
  const reply = (j, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => j });
  const orFetch = async (url) => {
    calls.push(url.replace("http://fake", ""));
    if (url.endsWith("/images")) return reply({ data: [{ b64_json: drawn.toString("base64"), media_type: "image/png" }], usage: { cost: 0.01 } });
    if (url.endsWith("/videos")) return reply({ id: "v1", status: "pending" });
    if (/\/videos\/v1$/.test(url)) return reply({ status: "failed", error: "moderated" });
    return reply({ choices: [{ message: { content: JSON.stringify({ title: "T", hook: "Look", slides: [{ image: 1, narration: "First point here." }, { image: 2, narration: "Second one." }] }) } }], usage: { cost: 0.002 } });
  };
  const opts = { queue, pollMs: 25, heartbeatMs: 50, maxAttempts: 2, log: quiet };
  const web = createRenderer({ ...opts, role: "web", storage: withSync(bucket, webRoot) });
  const worker = createRenderer({ ...opts, role: "worker", storage: withSync(bucket, workerRoot), workerId: "w1" });
  const webIntel = { owner: createIntelligence(temp(), { db, space: "owner" }), guest: createIntelligence(temp(), { db, space: "guest" }) };
  const workerIntel = fresh(), done = [], events = [];
  const submit = web.submit; web.submit = (...a) => { const p = submit(...a); done.push(p); return p; };
  const make = (renderSlot, root, apply) => {
    const remember = renderSlot.capture("intel.capture", apply);
    const face = path.join(root, "face.jpg"); fs.writeFileSync(face, picture);
    return createShorts({ STORE: root, FFMPEG: FF, API: "http://fake", getKey: () => "k", run, orFetch, renderSlot, send: (res, code, obj) => Object.assign(res, { code, obj }), serveMp4: () => {}, tts: async () => voice,
      readInf: () => [{ id: "abc123", name: "Sam", desc: "curly hair" }], imgFile: (id) => (id === "abc123" ? face : undefined), getImageModel: () => "img/a", remember });
  };
  const site = make(web, webRoot, (who, rec) => { events.push([who, rec]); webIntel[who].capture(rec); });
  make(worker, workerRoot, (who, rec) => workerIntel.capture(rec));
  try {
    await web.startWatcher();
    worker.startWorker({ concurrency: 1 });
    const data = "data:image/jpeg;base64," + picture.toString("base64");
    const req = Object.assign(Readable.from([JSON.stringify({ images: [data, data], music: "none", sfx: "0", influencer_id: "abc123", cameos: 1 })]), { method: "POST", headers: {} });
    const res = {};
    await space.run("guest", () => site.handle(req, res, new URL("http://x/api/shorts/pictures")));
    await Promise.all(done);
    await until(() => events.length >= 3);
    const id = "short-" + res.obj.id, x = webIntel.guest.get(id);
    assert.equal(x.status, "completed", x.error);
    assert.deepEqual([x.kind, x.feature, x.params.resolution, x.settings.pictures, x.settings.cameo.name, x.settings.cameo.imageModel], ["clipper", "Clipper pictures", "1080x1920", 2, "Sam", "img/a"]);
    assert.equal(webIntel.guest.get(id + "-cameo0").kind, "still");
    assert.deepEqual([webIntel.guest.get(id + "-cameovid0").status, webIntel.guest.get(id + "-cameovid0").cost], ["failed", null]);
    assert.equal(webIntel.owner.experiences().length, 0, "the guest's work stays in the guest's space");
    assert.equal(workerIntel.experiences().length, 0, "the worker keeps no records of its own");
    assert.equal(calls.filter((c) => c === "/videos").length, 1, "the failed clip is not made again");
    assert.equal(calls.filter((c) => c === "/images").length, 1);
    // the same events delivered again change nothing
    for (const [who, rec] of events.slice()) webIntel[who].capture(rec);
    assert.equal(webIntel.guest.experiences().length, 3);
    assert.equal(webIntel.guest.get(id).cost, x.cost);
    await webIntel.guest.sync();
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${TABLE} WHERE space = 'guest' AND kind = 'experience'`)).rows[0].n, 3);
  } finally {
    web.stopWatcher(); await worker.stopWorker(2000); await db.close();
  }
});

// ---------- storage ----------
test("local files: records survive a restart; a damaged file is kept aside and the last good copy used", async () => {
  const dir = temp(), file = path.join(dir, "m.json");
  const a = persistentMap(file); a.set("k", 1); a.flush();
  persistentMap(file); // a good start leaves a backup
  fs.writeFileSync(file, '{"k":1,'); // half written
  const b = await silenced(() => persistentMap(file));
  assert.equal(b.get("k"), 1);
  const aside = fs.readdirSync(dir).find((f) => f.includes(".corrupt-"));
  assert.equal(fs.readFileSync(path.join(dir, aside), "utf8"), '{"k":1,');
  const only = path.join(dir, "n.json"); fs.writeFileSync(only + ".tmp", '{"z":2}');
  assert.equal((await silenced(() => persistentMap(only))).get("z"), 2, "a write that never got renamed");
  const root = temp(), one = createIntelligence(root); const id = shot(one, { rating: "excellent" }); one.flush();
  assert.equal(createIntelligence(root).get(id).outcome, "success");
});

test("local files: a failed write is tried again, and a deliberate exit writes what is waiting", async () => {
  const dir = temp(), blocked = path.join(dir, "sub");
  fs.writeFileSync(blocked, "a file where the folder should be");
  const m = persistentMap(path.join(blocked, "m.json"), { retryMs: 20 });
  m.set("k", 1);
  assert.equal(await silenced(async () => m.flush()), false);
  fs.rmSync(blocked);
  await until(() => fs.existsSync(path.join(blocked, "m.json")), 5000);
  const out = path.join(dir, "exit.json");
  const child = spawnSync(process.execPath, ["-e", `const { persistentMap } = require(process.argv[1]); persistentMap(process.argv[2]).set("k", 5); process.exit(0);`, path.join(__dirname, "..", "lib", "store.js"), out]);
  assert.equal(child.status, 0, String(child.stderr));
  assert.deepEqual(JSON.parse(fs.readFileSync(out, "utf8")), { k: 5 });
});

test("PostgreSQL: outages, restarts, deletes made while away, older copies and unreadable rows", async (t) => {
  const pg = await postgres();
  if (!pg) return t.skip("PGlite not installed: npm install");
  t.diagnostic(pg.real ? "against the server in TEST_DATABASE_URL" : "against PGlite; no PostgreSQL server was used");
  const name = "t" + crypto.randomBytes(5).toString("hex");
  let down = false;
  const db = { query: (...a) => (down ? Promise.reject(new Error("down")) : pg.db.query(...a)) };
  const rows = async () => (await pg.db.query(`SELECT id, data FROM ${TABLE} WHERE space = $1 ORDER BY id`, [name])).rows;
  const open = (dir) => createStore(dir, { db, space: name, syncMs: 100000 });
  const dir = temp();
  try {
    const a = open(dir);
    a.put("experience", "keep", { id: "keep" }); a.put("experience", "drop", { id: "drop" });
    assert.equal((await a.sync()).ok, true);
    down = true;
    a.put("experience", "late", { id: "late" }); a.del("experience", "drop");
    await silenced(async () => assert.equal((await a.sync()).ok, false));
    a.flush();
    const b = await silenced(async () => { const s = open(dir); await s.sync(); return s; });
    assert.ok(b.get("experience", "late"), "kept locally through a restart without the database");
    assert.equal(b.get("experience", "drop"), null);
    down = false;
    assert.deepEqual(await b.sync(), { ok: true, pending: 0 });
    assert.deepEqual((await rows()).map((r) => r.id), ["keep", "late"], "the delete and the new record reached the database");
    assert.equal(b.get("experience", "drop"), null, "a deleted record does not come back");
    // a newer copy in the database is never written over by an older one
    await pg.db.query(`UPDATE ${TABLE} SET data = $3::jsonb, updated_at = $4 WHERE space = $1 AND id = $2`, [name, "keep", JSON.stringify({ id: "keep", by: "other", updatedAt: 9e15 }), 9e15]);
    b.put("experience", "keep", { id: "keep", by: "older" }); await b.sync();
    assert.equal((await rows()).find((r) => r.id === "keep").data.by, "other");
    await pg.db.query(`INSERT INTO ${TABLE} (space, kind, id, data, updated_at) VALUES ($1,'experience','bad','null'::jsonb,1)`, [name]);
    const c = await silenced(async () => { const s = open(temp()); assert.equal((await s.sync()).ok, true); return s; });
    assert.ok(c.get("experience", "late")); assert.equal(c.get("experience", "bad"), null);
    assert.equal(c.get("experience", "keep").by, "other", "another machine gets the records");
  } finally {
    await pg.db.query(`DELETE FROM ${TABLE} WHERE space = $1`, [name]).catch(() => {});
    await pg.close();
  }
});

test("two databases: both get every write, one being down never holds back the other, and it catches up", async (t) => {
  let PGlite;
  try { ({ PGlite } = await import("@electric-sql/pglite")); } catch { return t.skip("PGlite not installed: npm install"); }
  const local = new PGlite(), hosted = new PGlite(), space = "owner";
  let hostedDown = false;
  const wrapped = { query: (...a) => (hostedDown ? Promise.reject(new Error("railway down")) : hosted.query(...a)) };
  const ids = async (db) => (await db.query(`SELECT id FROM ${TABLE} WHERE space = $1 ORDER BY id`, [space])).rows.map((r) => r.id);
  const open = (dir) => createStore(dir, { db: [{ name: "local", db: local }, { name: "railway", db: wrapped }], space, syncMs: 100000 });
  const dir = temp();
  try {
    const a = open(dir);
    a.put("experience", "one", { id: "one" }); a.put("experience", "two", { id: "two" });
    assert.equal((await a.sync()).ok, true);
    assert.deepEqual(await ids(local), ["one", "two"]); assert.deepEqual(await ids(hosted), ["one", "two"]);
    // the hosted one goes away: the local one keeps receiving, the status says which is down
    hostedDown = true;
    a.put("experience", "three", { id: "three" }); a.del("experience", "one");
    await silenced(async () => assert.equal((await a.sync()).ok, false));
    assert.deepEqual(await ids(local), ["three", "two"], "the local database was not held back");
    const st = a.status();
    assert.deepEqual(st.databases.map((d) => [d.name, d.ok]), [["local", true], ["railway", false]]);
    assert.match(st.databaseError, /railway: railway down/); assert.equal(st.databases[0].pending, 0); assert.ok(st.databases[1].pending >= 2);
    a.flush();
    // a restart while it is still away, then it returns: the new record and the delete both arrive
    const b = await silenced(async () => { const s = open(dir); await s.sync(); return s; });
    assert.equal(b.get("experience", "one"), null);
    hostedDown = false;
    assert.deepEqual(await b.sync(), { ok: true, pending: 0 });
    assert.deepEqual(await ids(hosted), ["three", "two"], "the hosted database caught up, including the delete");
    // a record only one of them has reaches the other; the newer copy wins in both
    await local.query(`INSERT INTO ${TABLE} (space, kind, id, data, updated_at) VALUES ($1,'experience','only-local','{"id":"only-local","updatedAt":5}'::jsonb,5)`, [space]);
    await hosted.query(`UPDATE ${TABLE} SET data = '{"id":"two","by":"newer","updatedAt":9000000000000000}'::jsonb, updated_at = 9000000000000000 WHERE space = $1 AND id = 'two'`, [space]);
    const c = open(temp()); await c.sync();
    assert.equal(c.get("experience", "two").by, "newer"); assert.ok(c.get("experience", "only-local"));
    assert.deepEqual(await ids(hosted), ["only-local", "three", "two"]);
    assert.equal((await local.query(`SELECT data FROM ${TABLE} WHERE space = $1 AND id = 'two'`, [space])).rows[0].data.by, "newer");
    // a single database still works as before, with its status
    const solo = createStore(temp(), { db: local, space }); await solo.sync();
    assert.deepEqual(solo.status().databases.map((d) => d.name), ["primary"]);
    assert.deepEqual(createStore(temp()).status(), { file: true, database: false, databaseError: null, pending: 0, databases: [] });
  } finally { await local.close(); await hosted.close(); }
});

test("dashboard: the page shows findings with sample sizes and evidence, and the new routes only read", async () => {
  const intel = fresh();
  for (let i = 0; i < 5; i++) shot(intel, { rating: "excellent", keys: ["body"] });
  intel.capture({ id: "st1", kind: "still", task: "still", feature: "Storyboard", model: "img/a", result: { status: "completed", cost: 0.03 } });
  const routes = require("../routes/intelligence")({ intel, judge: {}, send: (res, code, obj) => Object.assign(res, { code, obj }), readBody: async () => ({}), liveModels: async () => ({}), isGuest: () => false });
  const get = async (u) => { const res = {}; await routes({ method: "GET" }, res, new URL("http://x" + u)); return res; };
  assert.equal((await get("/api/intel/experiences")).obj.items.length, 5, "recent shots stay video shots");
  assert.equal((await get("/api/intel/experiences?kind=all")).obj.items.length, 6);
  assert.equal((await get("/api/intel/compare?a=x&b=y")).code, 404);
  const answers = {};
  for (const k of ["summary", "lessons", "experiences", "successes", "analytics", "prompts"]) answers[k] = (await get("/api/intel/" + k)).obj;
  answers.judge = { enabled: false, shots: [], paid: 0, cached: 0, missing: 0 }; answers.settings = { settings: {} };
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "intelligence.html"), "utf8");
  const from = html.lastIndexOf("<script>") + 8, script = html.slice(from, html.indexOf("</script>", from));
  const els = {}, el = (id) => (els[id] ||= { id, dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} }, value: "", innerHTML: "", textContent: "", disabled: false, addEventListener() {}, appendChild() {}, append() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [] });
  const window = { addEventListener() {}, scrollTo() {}, studio: { money: (v) => "$" + v.toFixed(3), models: async () => ({ map: {} }) } };
  new Function("document", "window", "fetch", "confirm", "toast", script)({ getElementById: el, querySelectorAll: () => [], querySelector: () => null, createElementNS: function node() { return { style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, appendChild() {}, append() {}, addEventListener() {}, querySelectorAll: () => [], textContent: "" }; } }, window, async (u) => ({ ok: true, json: async () => answers[u.split("?")[0].split("/").pop()] }), () => false, () => {});
  await until(() => els.pvList?.innerHTML && els.evWork?.innerHTML, 3000);
  assert.match(els.evCategory.innerHTML, /Full-body walking[\s\S]*100%[\s\S]*5 of 5[\s\S]*Preliminary/);
  assert.match(els.evMotion.innerHTML, /Body movement line[\s\S]*too few \(0\)/);
  assert.match(els.evCost.innerHTML, /Average cost of an accepted shot[\s\S]*5 accepted/);
  assert.match(els.evWork.innerHTML, /Still pictures[\s\S]*Storyboard/);
  assert.match(els.pvList.innerHTML, /5 judged of 5/);
  assert.doesNotMatch(Object.values(els).map((e) => e.innerHTML + e.textContent).join(" "), /undefined|NaN/);
});

// ---------- cost and safety ----------
test("safety: planning, recording, analysing and comparing make no request and start nothing", () => {
  const real = global.fetch;
  global.fetch = () => { throw new Error("the Intelligence Core made a request"); };
  try {
    const intel = fresh();
    for (let i = 0; i < 6; i++) shot(intel, { rating: "incorrect", keys: ["body"] });
    const first = intel.prepare({ prompt: "Mira walks.", shot: { shot: "medium", to: "there" }, model: "m/one-2" });
    assert.ok(!("model" in first), "no model is chosen or switched here");
    intel.insights(); intel.versions(); intel.profile("m/one-2"); intel.summary();
    continuity.check(plan()); continuity.sceneGraph(plan());
    assert.equal(intel.experiences().length, 6, "nothing was regenerated");
  } finally { global.fetch = real; }
  const s = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const wiring = s.slice(s.indexOf("const intelFilm"), s.indexOf("const themes = createThemes"));
  assert.doesNotMatch(wiring, /orFetch|fetch\(|submit/);
});

test("local files: recovery never brings back what was deleted, and a file removed on purpose stays removed", async () => {
  const file = path.join(temp(), "history.json");
  const a = persistentMap(file); a.set("keep", 1); a.set("gone", 2); a.flush();
  const b = persistentMap(file); b.delete("gone"); b.set("new", 3); b.flush();
  fs.writeFileSync(file, "{broken");
  const c = await silenced(() => persistentMap(file));
  assert.deepEqual([...c.keys()], ["keep", "new"], "the backup is as new as the last write");
  fs.writeFileSync(file + ".tmp", '{"old":1}'); fs.rmSync(file);
  assert.equal(persistentMap(file).size, 0);
});
