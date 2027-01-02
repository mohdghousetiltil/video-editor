// Nova's chat look: bubbles, and the working display (what she is doing now, the steps done below it, nothing blinking)
const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path");
const page = fs.readFileSync(path.join(__dirname, "../public/scripts.html"), "utf8");

test("the working display shows the step in progress with its icon, and the finished steps ticked below", () => {
  assert.match(page, /const NWIC=\{think:/); assert.match(page, /function nwNow\(text\)/);
  assert.match(page, /const nwKind=t=>/);
  assert.match(page, /const want=done\.slice\(-3\)/, "the last three finished steps");
  assert.equal((page.match(/class="nw" role="status" aria-live="polite"/g) || []).length, 3, "a new reply, a reply collected after a reload, and the guest preview");
  assert.doesNotMatch(page, /<div class="think open"><div class="think-head"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"\/><path d="M12 7.5V12l3 2"\/>/, "the old clock line is gone");
});

test("bubbles: yours on the right, Nova's on the left, no 'You' label, and nothing blinks", () => {
  assert.match(page, /\.chat \.msg\.user\{align-self:flex-end !important;[^}]*border-radius:20px 20px 6px 20px/);
  assert.match(page, /\.chat \.msg\.user::before\{content:none !important\}/);
  assert.match(page, /\.chat \.msg\.assistant:not\(\.thinking\)\{[^}]*border-radius:20px 20px 20px 6px/);
  assert.match(page, /\.msg\.typing \.txt::after\{animation:none !important/);
  assert.match(page, /@media \(prefers-reduced-motion:reduce\)\{\.nw-ic::before\{animation:none\}/);
});
