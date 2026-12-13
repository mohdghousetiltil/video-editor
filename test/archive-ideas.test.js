const test = require("node:test"), assert = require("node:assert");
const { BANK } = require("../lib/formats/archive_ideas");

test("archive dice: 100+ distinct stories, each a short question", () => {
  assert.ok(BANK.length >= 100);
  assert.strictEqual(new Set(BANK.map((x) => x.toLowerCase())).size, BANK.length);
  for (const x of BANK) assert.ok(x.length > 20 && x.length <= 140 && /\?$/.test(x), x);
});
