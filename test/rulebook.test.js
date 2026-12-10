// The Zelva rulebook: each rule fires on a plan that breaks it and stays quiet on one that does not. Plain code, nothing bought.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { check } = require("../lib/rulebook");
const rules = (shots, opt) => check(shots, opt).findings.map((f) => f.rule);
const mv = (move, o = {}) => ({ move, seconds: 5, ...o });

test("rulebook: a good plan raises nothing", () => {
  assert.deepEqual(rules([mv("track_right"), mv("track_forward", { transition: "whip_right" }), mv("crane_up"), mv("drift", { speaking: true }), mv("pull_out")]), []);
  assert.deepEqual(check([]).findings, []);
});
test("rulebook: repeated moves and runs of still shots", () => {
  assert.deepEqual(rules([mv("track_right"), mv("track_right"), mv("track_right")]), ["repeat-move"]);
  assert.ok(rules([mv("track_right"), mv("track_right"), mv("track_left")]).length === 0, "twice is fine");
  assert.ok(rules([mv("static"), mv("static")]).includes("still-run")); assert.ok(!rules([mv("static", { speaking: true }), mv("static", { speaking: true })]).includes("still-run"), "speech may hold still");
  assert.ok(rules([mv("static", { seconds: 8 })]).includes("long-still"));
});
test("rulebook: push-ins past the limit, and fast moves under speech", () => {
  assert.ok(rules([mv("dramatic_push_in", { speed: "fast", seconds: 10 })]).includes("push-limit"));
  assert.ok(!rules([mv("push_in", { speed: "slow", seconds: 4 })]).includes("push-limit"));
  assert.ok(rules([mv("rapid_tracking", { speaking: true })]).includes("speech-move")); assert.ok(rules([mv("track_left", { speaking: true, speed: "fast" })]).includes("speech-move"));
  assert.ok(!rules([mv("drift", { speaking: true })]).includes("speech-move"));
});
test("rulebook: whips are kept rare, apart, and out of continued scenes and speech", () => {
  const w = (o) => mv("track_right", { transition: "whip_right", ...o });
  assert.ok(rules([mv("track_left"), w({ continues: true })]).includes("whip-continues"));
  assert.ok(rules([mv("track_left"), w({ speaking: true })]).includes("whip-speech"));
  assert.ok(rules([mv("track_left"), w(), w()]).includes("whip-pair"));
  assert.ok(rules([mv("a"), w(), mv("b"), w(), mv("c")]).includes("whip-density"));
  assert.ok(!rules([mv("track_left"), w(), mv("crane_up"), mv("drift"), mv("pull_out")]).includes("whip-density"));
});
test("rulebook: characters and places: unapproved or missing are warnings, a named but unticked one is a note", () => {
  const cast = { c1: { name: "Meera", approval: "unapproved", kind: "character" }, c2: { name: "Ravi", approval: "approved", kind: "character" } };
  const r = check([mv("track_right", { cast: ["c1", "c9"], text: "Ravi runs home" })], { cast }).findings;
  assert.deepEqual(r.map((x) => [x.rule, x.severity]).sort(), [["cast-missing", "warning"], ["cast-named", "note"], ["cast-unapproved", "warning"]]);
  assert.deepEqual(check([mv("track_right", { cast: ["c2"], text: "Ravi" })], { cast }).findings, []);
  assert.deepEqual(check([mv("track_right", { text: "Ravi (the man)" })], {}).findings, [], "no cast given: nothing to compare");
});
test("rulebook: what cannot be promised is said, never hidden", () => {
  assert.ok(rules([mv("drift")], { captions: "zelva", captionTiming: "estimated" }).includes("captions-estimated"));
  assert.ok(!rules([mv("drift")], { captions: "zelva", captionTiming: "measured" }).includes("captions-estimated"));
  assert.ok(rules([mv("drift")], { combined: "unverified", startFrame: [true] }).includes("combined-unverified"));
  const r = check([mv("static"), mv("static")]); assert.equal(r.summary.warnings + r.summary.notes, r.findings.length);
  for (const f of r.findings) assert.ok(f.problem && f.fix && ["warning", "note"].includes(f.severity));
});
test("rulebook: the advice never lowers the film's score and is wired into the route, the page and the stitch", () => {
  const story = fs.readFileSync(path.join(__dirname, "..", "routes", "story.js"), "utf8"), cam = fs.readFileSync(path.join(__dirname, "..", "routes", "camera.js"), "utf8"), page = fs.readFileSync(path.join(__dirname, "..", "public", "story.html"), "utf8");
  assert.match(story, /severity: "info", problem: "Rulebook:/); assert.match(cam, /p === "rulebook"/); assert.match(page, /id="cineRules"/); assert.match(page, /\/api\/camera\/rulebook/);
});
