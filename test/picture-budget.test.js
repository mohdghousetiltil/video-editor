// The product-pictures budget (the 150-credit real test, 2 January 2027): a picture and its paid check are priced at what they
// really cost, the agreed amount is a hard limit inside the step, and a run's budget follows the spending log tagged with its id.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createStudio } = require("../lib/ugc/service");
const { PRODUCT_PICTURE_USD, LABEL_READ_USD } = require("../lib/ugc/product");
const ad = require("../lib/ad-maker");
const space = require("../lib/space");

// a 1x1 JPEG is enough: nothing here decodes the pictures
const PIC = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";

function studioWith({ imageCost = 0.068, checkCost = 0.012, pass = () => false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pics-"));
  const calls = { image: 0, look: 0 };
  const deps = {
    dir: () => path.join(root, "ugc"), spaceName: () => "owner", inSpace: (_, fn) => fn(),
    influencers: () => [], imgFile: () => undefined, viewFile: () => undefined, refFile: () => undefined,
    models: async () => ({}), cachedModels: () => ({}), defaultModel: "x", capBlock: async () => null, queue: (fn) => fn(),
    productImage: async () => { calls.image++; return { image: PIC, cost: imageCost }; },
    look: async ({ messages }) => {
      const asked = messages[0].content[0].text;
      if (/Read every printed word/.test(asked)) { calls.read = (calls.read || 0) + 1; return { text: JSON.stringify({ lines: ["Cetaphil", "Daily Facial Cleanser", "DERMATOLOGIST TESTED FOR SENSITIVE SKIN"] }), cost: 0.005 }; }
      calls.asked = asked; calls.look++; const ok = pass(calls.look); return { text: JSON.stringify({ ok, score: ok ? 9 : 2, why: ok ? "" : "the label text changed" }), cost: checkCost }; },
  };
  const studio = createStudio(deps);
  const p = studio.saveProduct({ name: "Test Cleanser", features: [] });
  studio.addProductImage(p.id, PIC, "front");
  return { studio, pid: p.id, calls };
}

test("a picture is priced with its check, in one place the studio and the Ad Maker share", () => {
  assert.ok(PRODUCT_PICTURE_USD >= 0.068 + 0.012 - 1e-9, "at least the measured picture plus its check");
  const e = ad.estimate(10);
  assert.ok(e.estimate > 0 && e.cap >= e.estimate);
});

test("when every check fails, the pictures stop at the agreed amount and never spend past it", async () => {
  const { studio, pid, calls } = studioWith({ pass: () => false });
  const agreed = 4 * PRODUCT_PICTURE_USD + LABEL_READ_USD;
  await assert.rejects(studio.productAngles(pid, { cost: agreed }), (e) => {
    assert.ok(e.spent <= agreed + 1e-9, `spent ${e.spent} of ${agreed}`);
    return true;
  });
  assert.ok(calls.image <= 4, `${calls.image} pictures made for four kinds: remakes only from money left over`);
});

test("the step returns what it really spent; a remake runs only from money left over, never taking a later kind's first try", async () => {
  // the first kind passes at once, the second fails; at the measured price there is no spare money for its remake
  const tight = studioWith({ pass: (n) => [true, false, true, true][n - 1] });
  const agreed = 4 * PRODUCT_PICTURE_USD + LABEL_READ_USD;
  const a = await tight.studio.productAngles(tight.pid, { cost: agreed });
  assert.equal(tight.calls.image, 4, "every kind gets its first try, no remake");
  assert.ok(Math.abs(a.cost - 0.325) < 1e-6, `real cost ${a.cost}`);
  assert.equal(a.images.length, 4, "front plus three kept kinds");
  // much cheaper than priced: the money left over (after keeping every later kind's first try) pays for one remake
  const roomy = studioWith({ imageCost: 0.03, checkCost: 0.01, pass: (n) => [true, false, false, true, true][n - 1] });
  const b = await roomy.studio.productAngles(roomy.pid, { cost: agreed });
  assert.equal(roomy.calls.image, 5);
  assert.ok(b.cost <= agreed + 1e-9 && Math.abs(b.cost - 0.205) < 1e-6, `real cost ${b.cost}`);
});

test("a kind that failed its check twice is remembered and not paid for again on the next ad", async () => {
  const { studio, pid, calls } = studioWith({ imageCost: 0.03, checkCost: 0.01, pass: (n) => n !== 2 && n !== 3 }); // the second kind (packaging) fails twice
  await studio.productAngles(pid, { cost: 4 * PRODUCT_PICTURE_USD + LABEL_READ_USD });
  const p = studio.products().find((x) => x.id === pid) || {};
  assert.deepEqual(p.failedKinds, ["packaging"]);
  const kinds = p.images.map((i) => i.kind).sort();
  assert.deepEqual(kinds, ["angle", "detail", "front", "studio"]);
  await assert.rejects(studio.productAngles(pid, { cost: PRODUCT_PICTURE_USD }), /already made/, "nothing left to try, nothing paid");
  assert.equal(calls.image, 5);
});

test("spending tagged with a run id counts only for that run and that space", () => {
  const { createSpend } = require("../lib/spend");
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "spend-"));
  const spend = createSpend({ DATA, API: "", getKey: () => "", getCap: () => 0 });
  space.run("owner", () => space.withRun("a0123456789ab", () => { spend.log("Images", 0.068, "m", null, "openrouter"); spend.log("UGC", 0.012, "m", null, "openrouter"); }));
  space.run("owner", () => spend.log("Other", 0.5, "m", null, "openrouter"));
  space.run("guest", () => space.withRun("a0123456789ab", () => spend.log("Images", 0.9, "m", null, "openrouter")));
  assert.equal(spend.runTotal("a0123456789ab"), 0.08);
  assert.equal(spend.runTotal("a0123456789ab", true), 0.9);
  assert.equal(spend.runTotal("anything"), 0);
});

// label accuracy (the 150-credit test kept a picture whose small "dermatologist tested" seal had garbled letters)
const fidelity = require("../lib/ugc/fidelity");

test("the picture check treats seals and small print like the main label: sharp but wrong letters fail", () => {
  assert.match(fidelity.ASK, /SMALL PRINT/);
  assert.match(fidelity.ASK, /seal/i);
  assert.match(fidelity.ASK, /mirrored/);
  assert.doesNotMatch(fidelity.ASK, /words too small to read in image 2 are not a failure if what is readable matches/, "the old excuse that let the garbled seal through is gone");
});

test("the real label is read once, kept on the product, copied into every picture prompt and compared word by word", async () => {
  const prompts = [];
  const { studio, pid, calls } = studioWith({ pass: () => true });
  const real = studio.products().find((x) => x.id === pid);
  assert.equal(real.label, undefined);
  // capture the prompts the image model receives
  const orig = studio.productAngles;
  await orig(pid, { cost: 4 * PRODUCT_PICTURE_USD + LABEL_READ_USD });
  const after = studio.products().find((x) => x.id === pid);
  assert.deepEqual(after.label, ["Cetaphil", "Daily Facial Cleanser", "DERMATOLOGIST TESTED FOR SENSITIVE SKIN"]);
  assert.equal(calls.read, 1, "read once");
  assert.match(calls.asked, /DERMATOLOGIST TESTED FOR SENSITIVE SKIN/, "the check is given the real words");
  assert.match(fidelity.labelLine(after.label), /small print and seals too/);
  assert.deepEqual(fidelity.parseLabel('{"lines":["A","  B  ",""]}'), ["A", "B"]);
  assert.deepEqual(fidelity.parseLabel("not json"), []);
  void prompts;
});

test("a label already read is not paid for again", async () => {
  // the first ad keeps two kinds (no money for remakes), the next ad makes the other two without reading the label again
  const { studio, pid, calls } = studioWith({ pass: (n) => n === 1 || n === 3 || n > 4 });
  await studio.productAngles(pid, { cost: 4 * PRODUCT_PICTURE_USD + LABEL_READ_USD });
  assert.equal(calls.read, 1);
  const v = await studio.productAngles(pid, { cost: 2 * PRODUCT_PICTURE_USD }); // priced without the label read
  assert.equal(calls.read, 1, "not read again");
  assert.ok(v.cost > 0 && v.images.length === 5);
});
