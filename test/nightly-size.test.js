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
