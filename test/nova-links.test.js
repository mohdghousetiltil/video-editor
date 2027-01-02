// Nova's chat: links are tappable, video links play in the chat in the platform's own player, and the voice never reads links
const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path"), vm = require("vm");
const page = fs.readFileSync(path.join(__dirname, "../public/scripts.html"), "utf8");
const grab = (start, end) => { const i = page.indexOf(start); assert.ok(i > 0, start); return page.slice(i, page.indexOf(end, i)); };
const code = grab("const URL_RE=", "const typed=t=>{");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const box = { esc, URL, document: { addEventListener() {} } }; vm.runInNewContext(code + "\nthis.linkText=linkText;this.videoOf=videoOf;this.players=players;", box);

test("links become tappable, open in a new tab, keep trailing punctuation outside, and never carry script", () => {
  const h = box.linkText("See https://example.com/a?b=1&c=2. Or [the guide](https://x.io/g) and www.site.com!");
  assert.match(h, /<a class="lnk" href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">/);
  assert.match(h, /<\/a>\. Or /);
  assert.match(h, />the guide<\/a>/);
  assert.match(h, /href="https:\/\/www\.site\.com"/);
  assert.doesNotMatch(box.linkText('javascript:alert(1) <b>"x"</b>'), /<a |<b>/);
});

test("video links get the platform's own player; other links do not", () => {
  assert.match(box.videoOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ").src, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.equal(box.videoOf("https://youtu.be/dQw4w9WgXcQ").k, "YouTube");
  assert.equal(box.videoOf("https://youtube.com/shorts/abcdefghijk").tall, 1);
  assert.match(box.videoOf("https://www.tiktok.com/@a/video/7312345678901234567").src, /tiktok\.com\/player\/v1\/7312345678901234567/);
  assert.match(box.videoOf("https://www.instagram.com/reel/Cxyz123/").src, /instagram\.com\/reel\/Cxyz123\/embed/);
  assert.match(box.videoOf("https://vimeo.com/76979871").src, /player\.vimeo\.com\/video\/76979871/);
  assert.equal(box.videoOf("https://cdn.site.com/clip.mp4").file, 1);
  assert.equal(box.videoOf("https://example.com/page"), null);
  assert.equal(box.videoOf("https://vm.tiktok.com/ZMabc/"), null, "a short TikTok link cannot be resolved in the page: link only");
  const two = box.players("a https://youtu.be/aaaaaaa b https://youtu.be/bbbbbbb c https://youtu.be/ccccccc");
  assert.equal((two.match(/class="vplay"/g) || []).length, 2, "two players at most");
});

test("plain answers and user messages use the links; the cover turns into the player only on a tap", () => {
  assert.match(page, /return linkText\(body\)\+players\(body\);/);
  assert.match(page, /readable\(splitNext\(m\.content\)\.body,m\):linkText\(m\.content\)/);
  assert.match(page, /b\.replaceWith\(el\)/);
});

test("the voice never reads a link, on the page or on the server", () => {
  const v = fs.readFileSync(path.join(__dirname, "../public/nova-voice.js"), "utf8");
  assert.match(v, /links are on screen, never read aloud/);
  const { speakable } = require("../lib/nova-voice.js");
  assert.equal(speakable("Watch it here: https://www.youtube.com/watch?v=abc. It is great"), "Watch it here: It is great");
  assert.doesNotMatch(speakable("Go to www.site.com now"), /www|site/);
});
