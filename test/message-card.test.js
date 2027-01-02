// Errors used to sit at the end of the page, at the bottom of the screen (or out of sight below it): they now float at the
// top under the notch, and go into an open window (the camera) so they are never hidden behind it.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs");
const app = fs.readFileSync(__dirname + "/../public/app.js", "utf8"), css = fs.readFileSync(__dirname + "/../public/app.css", "utf8"), theme = fs.readFileSync(__dirname + "/../public/theme-normal.css", "utf8");
test("a message floats at the top of the screen under the notch, never at the bottom", () => {
  assert.match(css, /\.page-status\{position:fixed;z-index:400;top:calc\(var\(--sat,0px\) \+ 12px\);left:50%;transform:translateX\(-50%\)/);
  assert.ok(!/\.page-status\{[^}]*bottom:/.test(css), "nothing pins it to the bottom");
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\.page-status\{animation:none\}\}/);
});
test("over an open window it goes into that window; a tap closes it; errors keep their own look", () => {
  assert.match(app, /const over = \[\.\.\.document\.querySelectorAll\('dialog\[open\]'\)\]\.pop\(\);/);
  assert.match(app, /status\.addEventListener\('click', \(\) => \{ status\.textContent = ''; \}\);/);
  assert.match(app, /type === 'err' \? ' bad' : ''/, "not .err: the page's own error box style would take it over");
  assert.match(css, /\.page-status\.bad\{border-color:rgba\(255,113,133,\.45\)/);
  assert.match(theme, /\.page-status:not\(\.bad\)\{position:absolute;width:1px/, "plain messages stay for screen readers only");
});
