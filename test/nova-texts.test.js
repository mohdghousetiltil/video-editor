// Nova texts like a person: a long answer comes as a few short messages, and a video goes in a message of its own,
// right after the words that bring it up.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs");
const page = fs.readFileSync(__dirname + "/../public/scripts.html", "utf8");
const chunksOf = new Function(page.match(/const BUB=300;\n/)[0] + page.match(/function chunksOf\(t\)\{[\s\S]*?\n\}\n/)[0] + "return chunksOf;")();

test("a long answer is split into short messages; a short one stays one message", () => {
  assert.deepEqual(chunksOf("Sure, here you go."), ["Sure, here you go."]);
  const a = "First point about the hook. ".repeat(6).trim(), b = "Second point about the ending. ".repeat(6).trim();
  const out = chunksOf(a + "\n\n" + b);
  assert.equal(out.length, 2);
  assert.ok(out.every((c) => c.length <= 320));
});
test("short paragraphs go together; a very long paragraph is split between sentences; a list stays whole; at most six", () => {
  assert.deepEqual(chunksOf("Hi.\n\nAll good."), ["Hi.\n\nAll good."]);
  const long = "This sentence is about twenty words long so that the paragraph grows well past the limit quickly. ".repeat(8);
  const parts = chunksOf(long);
  assert.ok(parts.length >= 3 && parts.every((p) => /[.!?]$/.test(p)), "each part ends on a whole sentence");
  const list = "• one thing to try\n• another thing to try\n• a third thing";
  assert.ok(chunksOf("Intro line.\n\n" + list).includes(list));
  assert.ok(chunksOf(Array.from({ length: 12 }, (_, i) => ("Paragraph " + i + ". ").repeat(25)).join("\n\n")).length <= 6);
});
test("a video link on its own line becomes its own message where it was; the reply's buttons stay on the last words", () => {
  assert.match(page, /if\(lone\(l\)&&vcount<2\)\{ flush\(\); const v=players\(l\); if\(v\)\{ items\.push\(\{v\}\); vcount\+\+; \} \}/);
  assert.match(page, /const mainAt=items=>\{ for\(let k=items\.length-1;k>=0;k--\) if\(items\[k\]\.t!==undefined\) return k; return -1; \};/);
  assert.match(page, /\.chat \.msg\.assistant\.media\{padding:6px !important;width:min\(300px,78%\)\}/);
  assert.match(page, /if\(!\(typeLast&&i===msgs\.length-1\)&&msgs\[i\]\) spread\(el,msgs\[i\]\);/, "old replies are shown split too");
  assert.match(page, /if\(k>0&&!stop\) await new Promise\(r=>setTimeout\(r,450\)\);/, "a short pause between messages, like someone texting");
});
