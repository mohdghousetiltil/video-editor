const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const ad = require("../lib/ad-maker.js");
const director = require("../lib/ugc/director.js");
const bio = require("../lib/influencer-bio.js");

test("the product page's own directions, the area and the feel after reach the writer as a beauty story", () => {
  const f = ad.cleanFacts({ name: "Hydra Gel Cream", category: "moisturizer", kind: "beauty", use: ["Twist off the cap", "Take a pea-size amount onto the fingertips", "Smooth over face and neck"], area: "face and neck", feel: "light, absorbs fast, no sticky layer", shop: "Sephora" }, {});
  assert.deepStrictEqual(f.use.length, 3); assert.strictEqual(f.area, "face and neck"); assert.strictEqual(f.shop, "Sephora");
  const n = ad.angleNotes(f);
  assert.match(n, /^REAL USE \(the page's own directions; film these steps, one per shot, as written\): Twist off the cap; Take a pea-size amount onto the fingertips; Smooth over face and neck\./);
  assert.match(n, /BEAUTY STORY, in this order, one beat per shot: where it is from \(Sephora\)/);
  assert.match(n, /put on face and neck and worked in; the fingers on the skin after, the feel the page describes \(light, absorbs fast, no sticky layer\)/);
  assert.ok(!/BEAUTY STORY/.test(ad.angleNotes(ad.cleanFacts({ name: "Desk lamp", kind: "home_decor" }, {}))), "only beauty products get the beauty story");
  assert.match(ad.FACTS_PROMPT, /"use":\["the OWN directions of the page/);
});

test("the writer plans whole beats and never claims a purchase or result that was not supplied", () => {
  const product = { name: "Gel", category: "", features: [], specs: [], approvedClaims: [], unverified: [], prohibitedClaims: [], brand: {}, description: "" };
  const sys = director.writerMessages(product, { format: "hybrid", duration: "20-30" })[0].content;
  assert.match(sys, /PLAN THE STORY BEFORE THE WORDS: every shot is one whole beat/);
  assert.match(sys, /The narrator has not bought or used the product unless an authorised experience is given/);
});

test("an action shot lasts long enough to finish, and no beat of the story is cut to fit", () => {
  const product = { name: "Gel", cta: "", audience: "" };
  const lines = [["opening", "creator", "Dry cheeks by noon again."], ["demo", "hands", "Cap off."], ["explaining", "lifestyle", "On the cheeks."], ["demo", "hands", "Worked in."], ["explaining", "lifestyle", "Soft after."], ["demo", "hands", "Gone in seconds."], ["closing", "creator", "Link below."]]
    .map(([role, shot, text]) => ({ role, shot, text, visual: "x" }));
  const plan = director.buildPlan({ script: { lines, title: "t" }, brief: { format: "hybrid", seconds: 15 }, product, hasPhoto: false });
  const acts = plan.shots.filter((s) => s.type === "demo" || s.type === "broll");
  assert.ok(acts.length === 5 && acts.every((s) => s.duration >= 4 && s.act === true), "every use beat is kept and is at least 4 s");
  const post = fs.readFileSync(require.resolve("../lib/ugc/post.js"), "utf8"), svc = fs.readFileSync(require.resolve("../lib/ugc/service.js"), "utf8");
  assert.match(post, /Math\.max\(1\.2, s\.voice\.seconds \+ 0\.14, s\.act && !photo \? Math\.min\(length, s\.duration\) : 0\)/);
  assert.match(svc, /act: !!s\.act,/);
});

test("personas that are not real-looking are left out of the UGC lists unless asked for", async () => {
  assert.strictEqual(bio.unreal({ desc: "A stunning, photorealistic female influencer" }), false);
  assert.strictEqual(bio.unreal({ desc: "A young woman wearing a doll-like dress" }), false);
  for (const d of ["A cute cartoon girl", "An anime boy", "A 3D animated elf", "A robot mascot"]) assert.strictEqual(bio.unreal({ desc: d }), true, d);
  const js = fs.readFileSync(require.resolve("../public/ugc-studio.js"), "utf8");
  assert.strictEqual((js.match(/\$\{realOnes\(\)\.map\(/g) || []).length, 2);
  assert.match(js, /creators\.filter\(\(x\) => x\.real !== false \|\| \(p && x\.id === p\.creatorId\)\)/);
  const tools = fs.readFileSync(require.resolve("../lib/agent-tools.js"), "utf8");
  assert.match(tools, /creators = realFirst\(creators, a\.unreal === true, creatorGiven\)/);
  assert.match(tools, /unreal: \{ type: "boolean"/);
});
