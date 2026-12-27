const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "routes/faceswap.js"), "utf8");
const klingPrompt = new Function(src.match(/function klingPrompt[\s\S]*?\r?\n}\r?\n/)[0] + "return klingPrompt;")();

test("Kling is asked for the whole person, in the influencer's clothes", () => {
  const p = klingPrompt({});
  assert.match(p, /whole person/);
  assert.match(p, /body shape/);
  assert.match(p, /clothes the person in @Image1 wears/);
  assert.doesNotMatch(p, /same clothes as the person in @Video1/);
});

test("saying keep my clothes keeps the user's clothes", () => {
  assert.match(klingPrompt({ note: "keep my clothes" }), /same clothes as the person in @Video1/);
  assert.match(klingPrompt({ note: "Keep my own outfit on" }), /same clothes as the person in @Video1/);
  assert.match(klingPrompt({ note: "take the cup away" }), /clothes the person in @Image1 wears/);
});

test("camera: full-body picture first, parts under 15 s", () => {
  const cam = fs.readFileSync(path.join(root, "public/core-camera.js"), "utf8");
  assert.match(cam, /PART = 14\.5/);
  assert.match(cam, /Math\.ceil\(dur \/ PART\)/);
  assert.match(cam, /views: \['full'\]/);
  assert.match(cam, /if \(needsBody\(p\)\) faceDeep/);
});

test("a saved influencer goes to Kling as one element: front face plus body pictures, and a real-footage prompt", () => {
  const ENGINES = new Function("klingPrompt", "return {" + src.match(/  kling: \{[\s\S]*?\} \},\r?\n/)[0] + "};")(klingPrompt);
  const k = ENGINES.kling.input("V", "FULL", { front: "FRONT", refs: ["HALF"] });
  assert.deepStrictEqual(k.elements, [{ frontal_image_url: "FRONT", reference_image_urls: ["FULL", "HALF"] }]);
  assert.strictEqual(k.image_urls, undefined);
  assert.match(k.prompt, /person from @Element1/);
  assert.match(k.prompt, /real, unedited phone-camera footage/);
  assert.match(k.prompt, /no beauty filter/);
  const u = ENGINES.kling.input("V", "PIC", {});
  assert.deepStrictEqual(u.image_urls, ["PIC"]);
  assert.match(u.prompt, /@Image1/);
  assert.ok(klingPrompt({ who: "@Element1", note: "x".repeat(200), holding: "cup", sunglasses: true }).length < 2500);
});
