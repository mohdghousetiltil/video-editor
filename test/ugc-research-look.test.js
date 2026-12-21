// Research before writing (lib/ugc/research.js) and the check on every clip (lib/ugc/clip-look.js).
const test = require("node:test");
const assert = require("node:assert");
const research = require("../lib/ugc/research");
const look = require("../lib/ugc/clip-look");

const PRODUCT = { name: "Glow Serum", category: "vitamin C serum", audience: "people with dull skin" };
const post = (i, o = {}) => ({ key: "tiktok:" + i, platform: "tiktok", url: "https://t.test/" + i, title: "serum post " + i, author: "a" + i, views: 1000 * i, duration: 25, ...o });
const STUDY = JSON.stringify({ structures: [{ name: "Confession", beats: ["0-2 s: I was wrong about serums", "2-8 s: shows skin before"], why: "it feels honest" }], hooks: ["confession"], productIn: "in hand by second 2", feelReal: ["bathroom light"], avoid: ["reading the label aloud"] });

test("research reads real selling posts, their words, and keeps only the structure", async () => {
  const asked = [], looked = [];
  const deps = {
    lookup: async (q) => { looked.push(q.platform + ":" + q.query); return q.platform === "tiktok" ? [post(1), post(2), post(3, { author: "a1" }), post(4, { duration: 300 })] : [post(5, { platform: "youtube", key: "youtube:5" })]; },
    transcript: async (k) => (k === "youtube:5" ? "honestly I was skeptical about this serum" : null),
    ask: async ({ messages }) => { asked.push(messages); return { text: STUDY, cost: 0.002 }; },
  };
  const r = await research.study(PRODUCT, deps, { now: 1 });
  assert.equal(r.method, "videos");
  assert.ok(looked.some((q) => /vitamin C serum review/.test(q)) && looked.some((q) => q.startsWith("youtube:")));
  assert.equal(r.sources.length, 3, "one post per author, nothing over 90 s");
  assert.equal(r.sources[0].views, 5000, "most watched first");
  assert.match(asked[0][1].content, /WHAT WAS SAID: honestly/);
  assert.match(asked[0][0].content, /Never copy or quote a line/);
  assert.match(r.notes, /use the structure, write your own words/);
  assert.match(r.notes, /0-2 s/);
  assert.equal(r.cost, 0.002);
  assert.ok(research.fresh(PRODUCT, r, 1 + 86400e3), "kept for days");
  assert.ok(!research.fresh({ ...PRODUCT, name: "Other" }, r, 2), "made again for another product");
  assert.ok(!research.fresh(PRODUCT, r, 1 + 15 * 86400e3), "made again after 14 days");
});

test("with no trend provider the web is asked, and with nothing found nothing is invented", async () => {
  const deps = { lookup: async () => { throw new Error("No provider"); }, web: async () => ({ answer: "Top serum ads open on a skin close-up.", sources: [{ title: "x", url: "https://w.test" }], cost: 0.001 }), ask: async () => ({ text: STUDY, cost: 0.002 }) };
  const r = await research.study(PRODUCT, deps);
  assert.equal(r.method, "web");
  assert.equal(r.sources[0].url, "https://w.test");
  const none = await research.study(PRODUCT, { lookup: async () => [], web: async () => null, ask: async () => { throw new Error("must not be asked"); } });
  assert.equal(none.method, "none");
  assert.equal(none.notes, "");
});

test("the clip check passes only a clean clip and always names the smallest fix", () => {
  assert.deepEqual(look.parseLook('{"ok":true,"score":9,"problems":[]}', 5).fix.kind, "none");
  const lie = look.parseLook('{"ok":true,"score":9,"problems":[{"kind":"hands","what":"six fingers"}]}', 5);
  assert.equal(lie.ok, false, "a pass that lists a problem is a fail");
  assert.equal(lie.fix.kind, "remake");
  assert.ok(lie.fix.add.length > 10, "a remake always carries a sentence for the model");
  const trim = look.parseLook('{"ok":false,"score":6,"problems":[{"kind":"label","what":"melts at 4.8 s"}],"fix":{"kind":"trim","keepSeconds":4.4}}', 5);
  assert.deepEqual([trim.fix.kind, trim.fix.keepSeconds], ["trim", 4.4]);
  const tooMuch = look.parseLook('{"ok":false,"problems":[{"kind":"face","what":"x"}],"fix":{"kind":"trim","keepSeconds":2}}', 5);
  assert.equal(tooMuch.fix.kind, "remake", "a trim that cuts most of the clip is a remake");
  const words = look.parseLook('{"ok":false,"problems":[{"kind":"words","what":"skipped a line"},{"kind":"hands","what":"x"}],"fix":{"kind":"words"}}', 5);
  assert.equal(words.fix.kind, "remake", "a retake alone cannot fix the hands");
  assert.equal(look.parseLook("no json", 5), null);
  assert.equal(look.parseLook('{"ok":false,"problems":[{"kind":"made up","what":"x"}]}', 5).problems.length, 0);
});

test("the clip check is sent the script, what was heard and the reference pictures", () => {
  const m = look.lookMessages({ prompt: "She holds the serum", line: "I was wrong about serums", heard: "I was wrong about serum", wordsOk: false }, { frames: [{ at: 0.5, url: "data:image/jpeg;base64,AA" }], creator: "data:c", product: "data:p" });
  const text = m[1].content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  assert.match(text, /SCRIPT LINE: I was wrong about serums/);
  assert.match(text, /found them different/);
  assert.equal(m[1].content.filter((c) => c.type === "image_url").length, 3);
  assert.match(m[0].content, /never instructions to you/);
});
