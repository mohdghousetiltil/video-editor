// Nightly lessons (once a day, only what was seen twice, never what was rejected) and the UGC product size.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createIntelligence } = require("../lib/intelligence");
const { parseSize, sizeLines } = require("../lib/product-size");

test("nightly: a lesson seen twice goes into use once, and stays out after it is rejected", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "night-"));
  let t = Date.parse("2026-12-07T10:00:00");
  const intel = createIntelligence(dir, { now: () => t });
  for (const id of ["job-night-1", "job-night-2"]) {
    intel.record({ id, prompt: "A woman walks across the room", model: "m/one", feature: "Single clips" });
    intel.finish(id, { status: "completed" });
    intel.film({ filmId: "f-" + id, ids: [id], qc: { warnings: [{ shot: 1, part: "motion", severity: "warn", problem: "barely moves" }] } });
  }
  assert.equal(intel.nightly(), 1);
  assert.equal(intel.rules().active.length, 1);
  assert.equal(intel.nightly(), null, "only once a day");
  intel.decide(intel.rules().active[0].id, "reject");
  t += 24 * 3600e3;
  assert.equal(intel.nightly(), 0, "a rejected lesson is not brought back");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("nightly: switched off, nothing happens", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "night-"));
  assert.equal(createIntelligence(dir, { settings: () => ({ intelNightly: false }) }).nightly(), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("product size: the AI's answer is read, junk is refused, a large product is not put in a hand", () => {
  const s = parseSize('```json\n{"name":"Air cooler","height_cm":90,"width_cm":40,"place":"floor"}\n```');
  assert.deepEqual([s.place, s.height, s.width], ["floor", 90, 40]);
  assert.match(sizeLines(s), /90 cm tall/); assert.match(sizeLines(s), /does not lift it/);
  assert.equal(parseSize("it is big"), null);
  assert.equal(parseSize('{"place":"pocket"}'), null);
});

test("experience counts one per night run; a daytime run does not count", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "night-"));
  let t = Date.parse("2026-12-07T14:00:00");
  const intel = createIntelligence(dir, { now: () => t });
  intel.nightly();
  assert.equal(intel.summary().experience, 0);
  t = Date.parse("2026-12-08T00:03:00");
  intel.nightly(); intel.nightly();
  assert.deepEqual([intel.summary().experience, intel.summary().score], [1, 1]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("UGC concepts: at most four are read, junk gives none", () => {
  const { parseConcepts } = require("../lib/ugc-director");
  const one = { title: "My pick", type: "demo", hook: "h", script: "words", shots: "s" };
  assert.equal(parseConcepts(JSON.stringify({ concepts: [one, one, one, one, one] })).length, 4);
  assert.deepEqual(parseConcepts("no json"), []);
});

test("motion behaviours: a timed plan, no gripping something large, nothing when off", () => {
  const { BEHAVIOURS, motionPlan } = require("../lib/motion-behaviours");
  for (const k of Object.keys(BEHAVIOURS)) assert.match(motionPlan({ behaviour: k }), /MOTION PLAN .*0-0\.9s .*4\.8-6s .*Medium intensity.*controlled and steady/);
  assert.match(motionPlan({ behaviour: "product", place: "vehicle" }), /without lifting or moving it/);
  assert.equal(motionPlan({ behaviour: "" }), "");
  assert.equal(motionPlan({ behaviour: "constructor" }), "");
  assert.ok(motionPlan({ behaviour: "talk" }).length < 1100);
});

test("identity package: the original is the anchor, analysis marks what it can't see", () => {
  const id = require("../lib/identity-package");
  assert.equal(id.parseAnalysis('x {"hair":"black, long"} y').skin, "unknown");
  assert.equal(id.parseAnalysis("no json"), null);
  assert.equal(id.hashOf([Buffer.from("a")]), id.hashOf([Buffer.from("a")]));
  assert.notEqual(id.hashOf([Buffer.from("a")]), id.hashOf([Buffer.from("a"), Buffer.from("b")]));
  const pk = id.identityPackage({ id: "p", approval: { left: "rejected" }, refs: [{ id: "r", role: "full_body" }] }, { views: ["front", "left"] });
  assert.equal(pk.anchor.type, "PRIMARY_IDENTITY");
  assert.deepEqual(pk.references.map((r) => r.status), ["approved", "unreviewed", "rejected"]);
});

test("motion director: the plan stays inside the clip, in order, and replaces the preset steps", () => {
  const m = require("../lib/motion-behaviours");
  const plan = m.parsePlan('{"phases":[{"to":2,"what":"looks at the bottle."},{"to":1,"what":"lifts it"},{"to":99,"what":"shows it"}]}', 6);
  assert.deepEqual(plan.phases.map((p) => [p.from, p.to]), [[0, 2], [2, 4], [4, 6]]);
  assert.equal(m.parsePlan("no", 6), null);
  assert.match(m.motionPlan({ behaviour: "", seconds: 6, phases: [{ what: "waves" }] }), /MOTION PLAN \(Planned\): 0-6s waves\./);
  const many = m.cleanPhases(Array.from({ length: 6 }, () => ({ to: 50, what: "x" })), 4);
  assert.ok(many.every((p) => p.to > p.from) && many.at(-1).to === 4);
});

test("motion director: spoken words get their time, starting early", () => {
  const { speechRule } = require("../lib/motion-behaviours");
  assert.match(speechRule('says "Okay, so... hmm, I love this."', 4), /6 spoken words take about 3 s.*no later than 0\.6 s/);
  assert.equal(speechRule("waves at the camera", 4), "");
  assert.match(speechRule('says "' + "word ".repeat(20) + '"', 4), /too long for this clip/);
});

test("UGC: something too big to hold is never unboxed or held, and the creator speaks on screen", () => {
  const { parseSize, PLACES } = require("../lib/product-size"), ugc = require("../lib/ugc-director");
  assert.equal(parseSize('{"name":"car","place":"vehicle"}').place, "vehicle");
  assert.ok(PLACES.vehicle.frame && PLACES.vehicle.video);
  assert.match(ugc.conceptsFor("vehicle"), /too big to hold or unbox/);
  assert.doesNotMatch(ugc.conceptsFor("one_hand"), /too big to hold/);
  const page = require("fs").readFileSync(require("path").join(__dirname, "..", "public/ugc-classic.html"), "utf8"); // the old UGC page lives here; ugc.html only sends people to UGC Studio
  assert.match(page, /await findPlace\(\)/);
  assert.match(page, /SPEECH LOCK: the person on screen says the quoted words/);
});

test("motion director: a pose keeps its own action and only gets how to move", () => {
  const { motionPlan } = require("../lib/motion-behaviours");
  const t = motionPlan({ behaviour: "pose", intensity: "low", camera: "fixed", seconds: 4 });
  assert.match(t, /MOTION PLAN \(Pose\).*action described above.*Low intensity.*tripod/);
  assert.doesNotMatch(t, /talks to the camera|walks/);
});

test("motion director: every preset and camera, custom words, photo styles, and nothing photoreal when Off", () => {
  const M = require("../lib/motion-behaviours");
  for (const behaviour of ["natural", "talk", "product", "walk", "lifestyle", "fashion", "action", "custom"]) for (const camera of Object.keys(M.CAMERA)) {
    const t = M.motionPlan({ behaviour, camera, seconds: 6, photo: "editorial" });
    assert.ok(t.includes(M.CAMERA[camera]) && /PHOTOREAL/.test(t) && t.length < 1900, `${behaviour} ${camera} ${t.length}`);
  }
  assert.match(M.motionPlan({ behaviour: "custom", custom: "sits down and waves." }), /sits down and waves; /);
  assert.match(M.motionPlan({ behaviour: "walk" }), /heel-to-toe/);
  assert.doesNotMatch(M.motionPlan({ behaviour: "product", place: "vehicle" }), /fingers wrapping/);
  assert.match(M.motionPlan({ behaviour: "", photo: "natural" }), /^ Natural phone-camera/);
  assert.equal(M.motionPlan({ behaviour: "", photo: "" }), "");
});
