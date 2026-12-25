// Preview first (Story page): the logic lives in the page, so these are guards on the source plus a run of the cost and size rules in a small sandbox.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), vm = require("vm");
const page = fs.readFileSync(path.join(__dirname, "..", "public", "story.html"), "utf8");

// the block between "let PREV" and "function previewPanel", run on its own with a small price table
const block = page.slice(page.indexOf("let PREV="), page.indexOf("function previewPanel"));
const sandbox = (res) => {
  const ctx = { PRICE: { cheap: { "480p": 0.05, "720p": 0.1, "1080p": 0.2 }, noSmall: { "720p": 0.3 }, none: {} }, scenes: [], $: () => ({ value: res }) };
  vm.createContext(ctx);
  vm.runInContext(`${block}; price = (s) => ((PRICE[s.model] || {})[resOf(s)] || 0) * 5; this.api = { PREV, resOf, lowestRes, costWhen };`, ctx);
  return ctx;
};

test("preview first: off by default, so nothing changes for anyone who does not turn it on", () => {
  const c = sandbox("720p"); assert.equal(c.api.PREV.on, false);
  assert.equal(c.api.resOf({ model: "cheap" }), "720p"); assert.equal(c.api.resOf({ model: "cheap", res: "1080p" }), "1080p");
});
test("preview first: previews use the smallest size each model offers, a model without 480p uses its lowest, finals use the chosen size", () => {
  const c = sandbox("1080p"); c.api.PREV.on = true;
  assert.equal(c.api.resOf({ model: "cheap" }), "480p"); assert.equal(c.api.resOf({ model: "noSmall" }), "720p", "no 480p: the lowest it has");
  assert.equal(c.api.resOf({ model: "none" }), "1080p", "a model with no price table falls back to the chosen size");
  c.api.PREV.phase = "final"; assert.equal(c.api.resOf({ model: "cheap" }), "1080p");
});
test("preview first: the two costs are worked out for the same shots, and checking them leaves the setting as it was", () => {
  const c = sandbox("720p"); c.scenes.push({ model: "cheap" }, { model: "cheap" }, { model: "noSmall" });
  assert.ok(Math.abs(c.api.costWhen("preview") - (0.05 * 5 * 2 + 0.3 * 5)) < 1e-9); assert.ok(Math.abs(c.api.costWhen("final") - (0.1 * 5 * 2 + 0.3 * 5)) < 1e-9);
  assert.equal(c.api.PREV.on, false); assert.equal(c.api.PREV.phase, "preview");
});
test("preview first: the final needs an explicit click and a cost check, makes every shot again, and says it is not an upscale", () => {
  assert.match(page, /id="prevFinal"[\s\S]*?Approve the preview and make the final/);
  const fin = page.slice(page.indexOf("const fin=$('prevFinal')"), page.indexOf("const bk=$('prevBack')"));
  assert.match(fin, /confirmScenes\(idx\)/); assert.match(fin, /keepTake\(i\)/); assert.match(fin, /execute\(idx,true\)/);
  assert.match(page, /made again from scratch/); // the tip was shortened on the page
});
