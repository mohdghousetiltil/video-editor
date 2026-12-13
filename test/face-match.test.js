const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const face = require("../lib/face");

test("verdict bands", () => {
  assert.equal(face.verdict(0.6), "strong");
  assert.equal(face.verdict(0.4), "same");
  assert.equal(face.verdict(0.2), "different");
  assert.equal(face.verdict(null), null);
  assert.equal(face.percent(0.474), 47);
  assert.equal(face.percent(1.4), 100);
});

test("no pictures or no face gives an error entry, never a throw", async () => {
  const none = await face.score([], ["x.jpg"]);
  assert.ok(none[0].error);
  assert.deepEqual(await face.score(["a.jpg"], []), []);
  if (!face.available()) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fm-"));
  const junk = path.join(dir, "junk.jpg");
  fs.writeFileSync(junk, "not a picture");
  const r = await face.score([junk], [junk]);
  assert.ok(r[0].error);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a picture matches itself", { skip: !face.available() || !fs.existsSync(path.join(__dirname, "..", "data", "img")) }, async () => {
  const dir = path.join(__dirname, "..", "data", "img");
  const pic = fs.readdirSync(dir).filter((f) => /\.jpe?g$/.test(f)).map((f) => path.join(dir, f)).find(Boolean);
  if (!pic) return;
  const [r] = await face.score([pic], [pic]);
  if (r.error) return; // the picture has no face
  assert.ok(r.identity > 0.99 && r.structure > 0.99);
});
