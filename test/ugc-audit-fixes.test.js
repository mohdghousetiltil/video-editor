const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs");
const director = require("../lib/ugc/director"), qc = require("../lib/ugc/qc");
const script = { title: "T", music: "ambient", lines: [
  { role: "opening", text: "Dull hair can ruin a good day.", visual: "mirror", shot: "creator" },
  { role: "explaining", text: "It is designed for dry hair.", visual: "bottle", shot: "product" },
  { role: "demo", text: "Hyaluronic acid is in the formula.", visual: "label", label: "Hyaluronic Acid", shot: "detail" },
  { role: "closing", text: "Try it tonight.", visual: "shelf", shot: "creator" }] };
const brief = { format: "hybrid", look: "natural_daylight", duration: "10-15" }, product = { name: "Shampoo", images: [{}], cta: "" };
const plan = (speaks) => director.buildPlan({ script, brief, product, hasPhoto: true, model: "m", speaks });

test("hybrid: the creator on camera speaks when the model has sound, the rest stay the story voice", () => {
  const p = plan(true), by = (id) => p.shots.find((s) => s.id === id);
  assert.equal(by("s1").speech, "native"); assert.equal(by("s1").dialogue, "Dull hair can ruin a good day."); assert.equal(by("s1").narration, "");
  assert.equal(by("s4").speech, "native");
  assert.equal(by("s2").speech, "voiceover"); assert.equal(by("s3").speech, "voiceover");
});
test("hybrid: a silent model keeps voiceover everywhere (nothing that cannot be made)", () => {
  assert.ok(plan(false).shots.every((s) => s.speech !== "native"));
});
test("hybrid: the pack photo is shown at most twice (reveal and end card), the detail shot moves", () => {
  const p = plan(true);
  assert.equal(p.shots.find((s) => s.id === "s3").source, "video");
  assert.ok(p.shots.filter((s) => s.source === "photo").length <= 2);
});
test("QC: the end card counts as a call to action", () => {
  const shots = plan(true).shots.map((x) => ({ ...x, narration: "", dialogue: "" })); // no words: only the shot list is under test
  const items = qc.ugc({ project: { plan: { shots }, brief: { wps: 2.5 }, voice: {} }, product: { images: [{ file: "a" }], features: [], specs: [], approvedClaims: [], prohibitedClaims: [] }, creatorState: "approved", render: null }).items;
  assert.ok(!items.some((i) => i.problem === "There is no call-to-action shot."));
});
test("a Hindi female voice is never used for an English film or a male creator; the remake of a frozen shot is prepared", () => {
  const src = fs.readFileSync(__dirname + "/../lib/ugc/service.js", "utf8");
  const m = src.match(/const HINDI[^\n]*\n[\s\S]*?\n  }\n/); assert.ok(m, "fitVoice present");
  const fit = new Function("return (()=>{" + m[0] + "return fitVoice;})()")();
  assert.equal(fit("hf_beta", { gender: "male" }, { language: "" }, "am_michael"), "am_michael");
  assert.equal(fit("hf_beta", null, { language: "English" }, "am_michael"), "am_michael");
  assert.equal(fit("hf_beta", { gender: "female" }, { language: "Hindi" }, "am_michael"), "hf_beta");
  assert.equal(fit("af_heart", { gender: "male" }, {}, "am_michael"), "am_michael");
  assert.equal(fit("af_heart", { gender: "female" }, {}, "am_michael"), "af_heart");
  assert.match(src, /shot\.fix = "The picture keeps moving/); assert.match(src, /remake\.length \? \{ remake \}/);
});

test("hybrid writer: a pictureable hook, the problem shown, a concrete spoken call to action", () => {
  const sys = director.writerMessages({ name: "Shampoo", features: [], specs: [], approvedClaims: [], prohibitedClaims: [], unverified: [], images: [], brand: { guidelines: "" }, brandKit: { guidelines: "" } }, { format: "hybrid", duration: "10-15" })[0].content;
  assert.match(sys, /The hook is specific and can be pictured/);
  assert.match(sys, /must SHOW that problem/);
  assert.match(sys, /Link below/);
  assert.match(sys, /saying the phrase to the camera/);
});
test("hybrid: a label that only repeats the spoken words is not shown a second time", () => {
  const p = plan(true), d = p.shots.find((s) => s.id === "s3");
  assert.equal(d.title, undefined); // "Hyaluronic Acid" is already in "Hyaluronic acid is in the formula."
  const other = director.buildPlan({ script: { ...script, lines: script.lines.map((l) => l.shot === "detail" ? { ...l, label: "72 hours" } : l) }, brief, product, hasPhoto: true, model: "m" });
  assert.equal(other.shots.find((s) => s.id === "s3").title, "72 hours");
});
test("hybrid: a plan far over the asked length loses its weakest middle shot and says so", () => {
  const long = { ...script, lines: [script.lines[0], ...Array.from({ length: 6 }, (_, i) => ({ role: "explaining", text: "This is a rather long spoken phrase number " + i + " about it.", visual: "x", shot: i % 2 ? "product" : "lifestyle" })), script.lines[3]] };
  const p = director.buildPlan({ script: long, brief: { ...brief, duration: "10-15" }, product, hasPhoto: true, model: "m" });
  const secs = p.shots.reduce((a, s) => a + s.duration, 0);
  assert.ok(secs < 30 && p.shots[0].id === "s1" && p.shots.at(-1).id === "p2");
  assert.ok(p.warnings.length >= 1);
});
