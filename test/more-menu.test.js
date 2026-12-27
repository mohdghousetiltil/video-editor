const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

test("More never stays open on a page you left: it closes as you pick a page, when the shell shows the page again, and on pagehide", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "public", "app.js"), "utf8");
  assert.match(app, /radial\.addEventListener\('click', \(e\) => \{ if \(e\.target\.closest\('a\[href\]'\)\) setTimeout\(shut, 0\); \}\);/);
  assert.match(app, /e\.data\.shell === 'shown' \|\| e\.data\.shell === 'hidden'\)\) shut\(\);/);
  assert.match(app, /addEventListener\('pagehide', shut\);/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "public", "app.css"), "utf8"), /body\.radial-snap \.radial/, "no closing animation when it closes off screen");
});
