const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");
const an = require("../lib/anatomy");

const example = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "lib", "anatomy", "examples", "arms.json"), "utf8"));

test("anatomy plan: bundled examples pass, extras are dropped, bad plans are refused", () => {
  const p = an.cleanPlan({ ...example, evil: "<script>", voice: "x" });
  assert.ok(!("evil" in p) && !("voice" in p));
  assert.equal(p.beats.length, example.beats.length);
  assert.throws(() => an.cleanPlan(null), /no plan/);
  assert.throws(() => an.cleanPlan({ beats: [] }), /at least one line/);
  assert.throws(() => an.cleanPlan({ beats: [{ say: "Hi" }] }), /needs a shot/);
  assert.throws(() => an.cleanPlan({ beats: [{ say: "", shot: {} }] }), /no words/);
  assert.equal(an.cleanPlan({ accent: "red", character: { shorts: "nope" }, beats: [{ say: "Hi", shot: { view: "front" } }] }).accent, "#cfacff");
  assert.ok(an.cleanPlan({ ...example, beats: Array(80).fill(example.beats[0]) }).beats.length <= an.MAX_BEATS);
});

test("anatomy prompt carries the format rules and the voice cost counts spoken words only", () => {
  const q = an.planPrompt("quads");
  assert.match(q.system, /Muscles/); assert.match(q.system, /camera/); assert.match(q.user, /quads/);
  assert.ok(an.voiceCost(an.cleanPlan(example), 0.0005) > 0);
});

test("anatomy renders a free preview sheet in Chrome", { timeout: 120000, skip: !process.env.HYPERFRAMES_BROWSER_PATH && !["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium"].some((f) => fs.existsSync(f)) && "no Chrome" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "anat-test-"));
  try {
    const out = await an.render({ plan: an.cleanPlan(example), dir, out: path.join(dir, "sheet.jpg"), sheet: true });
    assert.ok(fs.statSync(out).size > 20000);
    await assert.rejects(an.render({ plan: an.cleanPlan({ beats: [{ say: "Hi", shot: { view: "nope" } }] }), dir, out: path.join(dir, "x.jpg"), sheet: true }), /unknown view/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
