const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const pn = require("../public/premiere");

test("premiere night: long titles wrap, and only a freshly stitched film can start it", () => {
  assert.deepEqual(pn.wrap("THE LONG WAY HOME", (s) => s.length <= 8), ["THE LONG", "WAY HOME"]);
  assert.ok(pn.wrap("a b c d e f g", () => false).length <= 4);
  const html = fs.readFileSync(path.join(__dirname, "../public/story.html"), "utf8");
  assert.ok(html.includes('src="/premiere.js"'));
  assert.equal(html.split("premiereNight.show(").length, 2);
  assert.ok(html.includes(String.raw`replace(/\s+/g,' ').slice(0,48)); // easter egg`));
});
