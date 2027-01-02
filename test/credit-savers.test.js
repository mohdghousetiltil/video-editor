// The credit savers (asked for on 2 January 2027): checks at the picture stage, pictures kept for the next ad, free moving stills for the
// product's detail shots, and a cheaper model only where it fits. None of them adds a step, a choice or a tap.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createStudio } = require("../lib/ugc/service");
const director = require("../lib/ugc/director");
const fidelity = require("../lib/ugc/fidelity");

const PIC = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";

test("the picture check also judges the hands and whether the picture shows the moment the words describe, in the same look (no extra cost)", () => {
  assert.match(fidelity.ASK, /HANDS: it FAILS when a visible hand has extra, missing, fused or bent-back fingers/);
  assert.match(fidelity.ASK, /THE MOMENT: .*FAILS when image 2 clearly shows a different action or place/);
  assert.match(fidelity.ASK, /SMALL PRINT/, "the label checks are kept");
});

function studioFor(root, personFile) {
  const calls = { frames: 0 };
  const deps = {
    dir: () => path.join(root, "ugc"), spaceName: () => "owner", inSpace: (_, fn) => fn(),
    influencers: () => [{ id: "inf1", name: "Mia" }], imgFile: () => personFile(), viewFile: () => undefined, refFile: () => undefined,
    models: async () => ({}), cachedModels: () => ({}), defaultModel: "x", capBlock: async () => null, queue: (fn) => fn(),
    startFrame: async () => { calls.frames++; return { image: PIC, cost: 0.07 }; },
    look: async () => ({ text: JSON.stringify({ ok: true, score: 9, why: "" }), cost: 0.01 }),
  };
  return { studio: createStudio(deps), calls };
}

test("the picture of the creator with the product is kept: the next ad of the same creator and product uses it for free", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "keep-"));
  try {
    let person = path.join(root, "mia.jpg"); fs.writeFileSync(person, "mia's photo");
    const { studio, calls } = studioFor(root, () => person);
    const pr = studio.saveProduct({ name: "Test Cleanser", features: [] });
    studio.addProductImage(pr.id, PIC, "front");
    const ad = async () => { studio.approveCreator("inf1"); const p = await studio.create({ name: "Ad" }); await studio.update(p.id, { creatorId: "inf1", productId: pr.id }); return studio.holdingPicture(p.id, { cost: 0.07 }); };
    const first = await ad();
    assert.equal(calls.frames, 1);
    assert.ok(!first.holding.reused);
    const second = await ad();
    assert.equal(calls.frames, 1, "nothing paid for the second ad's picture");
    assert.equal(second.holding.reused, true);
    assert.notEqual(second.holding.file, first.holding.file, "a copy of its own, so deleting one ad never takes the other's picture");
    assert.equal(second.jobs.at(-1).actual, 0);
    // a new photo of the creator is a new person to draw: made again
    person = path.join(root, "mia2.jpg"); fs.writeFileSync(person, "a new photo");
    const third = await ad();
    assert.equal(calls.frames, 2);
    assert.ok(!third.holding.reused);
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
});

test("kept scene pictures and the product's room picture are used again (and so the clips filmed from them, whose request is the same)", () => {
  const src = fs.readFileSync(require.resolve("../lib/ugc/service.js"), "utf8");
  assert.match(src, /const kept = !s\.refs && keptPicture\(sceneKey\(s\)\);/);
  assert.match(src, /if \(!s\.refs\) keepPicture\(sceneKey\(s\), p\.scenes\[s\.id\]\.file\);/);
  assert.match(src, /const setKey = picKey\("set", sha\(front\), room \? sha\(fs\.readFileSync\(room\)\) : "studio"\), keptSet = keptPicture\(setKey\);/);
  assert.match(src, /the same request that already produced a clip \(here or in a variation\) is not bought again/, "a clip whose request matches is reused");
  assert.match(src, /fingerprint: sha\(\[shot\.model, prompt, settings, \.\.\.\(start\.files \|\| \[start\.file\]\)\.map\(\(f\) => sha\(fs\.readFileSync\(f\)\)\)/, "the request includes the start picture's bytes, which a kept picture keeps the same");
});

test("a close look at the product alone is a free moving still of its own close-up picture; without one it is filmed", () => {
  const script = { lines: [{ text: "You need this.", role: "opening" }, { text: "Look at the pump.", visual: "the pump up close" }, { text: "Get yours.", role: "closing" }] };
  const kinds = ["creator", "detail", "creator"];
  const src = fs.readFileSync(require.resolve("../lib/ugc/director.js"), "utf8");
  assert.match(src, /const still = hasPhoto && \(product\.images \|\| \[\]\)\.some\(\(x\) => x\.kind === "detail"\); type = "detail"; framing = "closeup"; source = still \? "photo" : "video";/, "only from the product's own close-up picture: the pack photo stays at two showings");
  assert.match(src, /still: "the real product picture, moved slowly, so the label is exact"/);
  void script; void kinds;
});

const M = (q, rate, extra = {}) => ({ q, durs: [4, 6, 8], res: ["480p", "720p"], frames: ["first_frame"], price: { "720p": [rate, rate], "480p": [rate / 2, rate / 2] }, ...extra });
test("the good model where it shows, a cheaper one where it fits: only b-roll moves, and only to a model at most one step below", () => {
  const models = { good: M(8, 0.1), near: M(7, 0.05), poor: M(4, 0.01), pricey: M(9, 0.2), still: M(8, 0.02, { frames: [] }) };
  const broll = { type: "broll", source: "video", speech: "voiceover", duration: 4, resolution: "720p", model: "good" };
  const c = director.cheaperFor(broll, models);
  assert.equal(c.model, "near", "the cheapest within one step of quality that starts from the picture (not the cheap poor one, not one without a start picture)");
  assert.ok(Math.abs(c.saves - 0.2) < 1e-9, `saves ${c.saves}`);
  for (const type of ["talking_head", "demo", "closeup"]) assert.equal(director.cheaperFor({ ...broll, type }, models), null, `${type} keeps the ad's model`);
  assert.equal(director.cheaperFor({ ...broll, speech: "native" }, models), null, "a shot that talks keeps it");
  assert.equal(director.cheaperFor({ ...broll, model: "near" }, { near: models.near, poor: models.poor }), null, "nothing close enough in quality: it stays");
  assert.equal(director.cheaperFor({ ...broll, model: "near" }, { near: models.near, almost: M(7, 0.046) }), null, "less than 15% cheaper is not worth the change");
});
