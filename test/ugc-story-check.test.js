const test = require("node:test"), assert = require("node:assert/strict");
const sc = require("../lib/ugc/story-check"), director = require("../lib/ugc/director");
const L = (role, text, visual, shot) => ({ role, text, visual, shot });
const weak = { lines: [L("opening", "Dull hair can ruin a good day.", "Creator looks at hair in a mirror", "creator"), L("explaining", "It is designed for dehydrated hair.", "bottle", "product"), L("demo", "It leaves hair soft and shiny.", "hands in hair", "hands"), L("demo", "Hyaluronic acid is in the formula.", "label", "detail"), L("closing", "Give your routine a hydrating option.", "shelf", "product")] };
const strong = { lines: [L("opening", "Third wash this week and it still feels like straw.", "Creator holds a dry, frizzy ponytail up to the mirror", "creator"), L("explaining", "So I tried this shampoo with hyaluronic acid.", "bottle on the shelf", "product"), L("demo", "Ten minutes later my hair actually moves.", "hands run through smooth hair", "hands"), L("closing", "Link below, grab it tonight.", "bottle on the shelf", "product")] };

test("story check: the shampoo ad's script fails and says why", () => {
  const r = sc.check(weak), codes = r.items.map((i) => i.code);
  assert.equal(r.status, "fail"); assert.ok(r.score < 55);
  for (const c of ["generic-hook", "filler", "vague-cta", "problem-not-shown"]) assert.ok(codes.includes(c), c);
  assert.ok(r.items.every((i) => i.fix));
});
test("story check: a specific hook, a shown problem and a concrete ending pass", () => {
  const r = sc.check(strong); assert.equal(r.status, "pass"); assert.equal(r.items.length, 0);
});
test("story check: stock openers, long hooks and repeated lines are caught", () => {
  assert.ok(sc.check({ lines: [L("opening", "Hi guys, welcome back to my little corner.", "", "creator"), ...strong.lines.slice(1)] }).items.some((i) => i.code === "template-hook"));
  assert.ok(sc.check({ lines: [L("opening", "I have honestly never ever seen a shampoo that does all of this for dry hair at once.", "", "creator"), ...strong.lines.slice(1)] }).items.some((i) => i.code === "long-hook"));
  assert.ok(sc.check({ lines: [...strong.lines.slice(0, 3), L("demo", "Ten minutes later my hair really moves.", "x", "hands"), strong.lines[3]] }).items.some((i) => i.code === "repeat"));
});
test("story check: best picks the highest score, an empty script fails", () => {
  assert.equal(sc.best([{ story: sc.check(weak) }, { story: sc.check(strong) }]), 1);
  assert.equal(sc.check({ lines: [] }).status, "fail");
});
test("the plan carries the check and its warnings, and a bad script never blocks a plan", () => {
  const brief = { format: "hybrid", look: "natural_daylight", duration: "10-15" }, product = { name: "Shampoo", images: [{}], cta: "" };
  const p = director.buildPlan({ script: weak, brief, product, hasPhoto: true, model: "m" });
  assert.equal(p.story.status, "fail"); assert.ok(p.warnings.some((w) => /general statement/.test(w)));
  assert.ok(p.shots.length >= 5);
});

test("approval: a failing story is held until the owner confirms, and the route and page pass it on", () => {
  const fs = require("fs"), svc = fs.readFileSync(__dirname + "/../lib/ugc/service.js", "utf8"), route = fs.readFileSync(__dirname + "/../routes/studio.js", "utf8"), page = fs.readFileSync(__dirname + "/../public/ugc-studio.js", "utf8");
  assert.match(svc, /story\.status === "fail" && !weak\) throw fail\(409/);
  assert.match(route, /studio\.approve\(pid, \{ weak: b\.weak === true \}\)/);
  assert.match(route, /"weakStory", "score"/);
  assert.match(page, /e\.weakStory[\s\S]*post\('approve', \{ weak: true \}\)/);
});
