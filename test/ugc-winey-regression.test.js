// The Winey lipstick run (29 Dec 2026): a 15 s Demonstration ad of M·A·Cximal Silky Matte Lipstick. Four 4-5 s clips of one sentence each,
// the name written "M A C ximal" and said "MAC Examin", a lipstick drawn as long as the hand, the hook filmed twice, the last shot refused
// by Veo and left waiting for a tap. Each test below is one of those failures, so none of them comes back.
const test = require("node:test");
const assert = require("node:assert/strict");
const say = require("../lib/ugc/say-name");
const director = require("../lib/ugc/director");
const productLib = require("../lib/ugc/product");
const productSize = require("../lib/product-size");
const fidelity = require("../lib/ugc/fidelity");
const look = require("../lib/ugc/clip-look");
const { createHistory } = require("../lib/history");
const fs = require("fs"), os = require("os"), path = require("path");

const NAME = "M·A·Cximal Silky Matte Lipstick";
const lipstick = (more = {}) => productLib.cleanProduct({ name: NAME, category: "lipstick", place: "one_hand", features: ["Silky matte finish", "Creamy blend of coconut oil and shea butter"], brand: { name: "MAC Cosmetics" }, size: { height: 8, width: 2 }, ...more });

test("Macximal: the name is said as one word, never letters", () => {
  assert.equal(say.spokenName(NAME), "Macximal Silky Matte Lipstick");
  assert.equal(say.spokenName("MACximal"), "Macximal");
  assert.equal(say.spokenName("MAC Cosmetics"), "Mac Cosmetics");
  assert.equal(say.spokenName("UGC starter kit"), "UGC starter kit", "an ordinary acronym is left alone");
  assert.equal(say.spokenName("McDonald iPhone case"), "McDonald iPhone case", "normal capitals are left alone");
  const names = { name: NAME, brand: "MAC Cosmetics" };
  for (const bad of ["Meet M A C ximal Silky Matte Lipstick.", "Meet M-A-C-ximal Silky Matte Lipstick.", "Meet M.A.C.ximal Silky Matte Lipstick.", "Meet MACximal Silky Matte Lipstick.", "Meet M·A·Cximal Silky Matte Lipstick."])
    assert.equal(say.fixSpoken(bad, names), "Meet Macximal Silky Matte Lipstick.", bad);
  assert.equal(say.fixSpoken("Get it at MAC Cosmetics.", names), "Get it at Mac Cosmetics.");
});

test("Macximal: the writer is told how the name is said, and the acronym rule no longer splits brand names", () => {
  const sheet = productLib.factSheet(lipstick());
  assert.match(sheet, /SAY THE NAME: .*"Macximal Silky Matte Lipstick".*never split into separate letters/);
  assert.match(sheet, /REAL SIZE: about 8 cm by 2 cm/);
  assert.match(director.WRITE_RULES, /product or brand name always written as the whole word it is said as/);
  const [sys, user] = director.writerMessages(lipstick(), { format: "demo", seconds: 20, duration: "20-30" });
  assert.match(sys.content + user.content, /SAY THE NAME/);
});

test("Macximal: a talking clip of the lipstick is told to say every name as one word; other products' prompts are unchanged", () => {
  const shot = { type: "talking_head", tpl: 2, speech: "native", dialogue: "This is Macximal Silky Matte Lipstick.", movement: "talks to the camera", duration: 6 };
  assert.match(director.shotPrompt(shot, { profile: {}, product: lipstick(), holding: true }), /said as one whole word/);
  const plain = productLib.cleanProduct({ name: "Glow Serum" });
  assert.doesNotMatch(director.shotPrompt(shot, { profile: {}, product: plain, holding: true }), /one whole word|TRUE SIZE/);
});

test("story: a 15, 20 or 30 s ad is one six-beat review that fills the length less the end card", () => {
  const arc = director.storyArc(20);
  assert.deepEqual(arc.map((b) => b.beat), ["hook", "reveal", "demo", "review", "result", "cta"]);
  assert.equal(+arc.reduce((a, b) => a + b.secs, 0).toFixed(1), 18, "18 s spoken + the 2 s end card = 20 s");
  assert.equal(arc[0].from, 0); assert.ok(arc[2].secs >= 4, "the demo has time to happen");
  assert.equal(director.storyArc(10), null, "a 10 s ad keeps its four-shot short form");
  for (const format of ["demo", "hybrid", "talk"]) {
    const [, user] = director.writerMessages(lipstick(), { format, seconds: 20, duration: "20-30" });
    assert.match(user.content, /STORY \(one complete product review in 20 s/, format);
    assert.match(user.content, /reveal.*demo.*review.*result.*cta/s, format);
  }
  const [, user] = director.writerMessages(lipstick(), { format: "demo", seconds: 15, duration: "10-15" });
  assert.match(user.content, /LENGTH: 11 to 13 seconds/, "the exact ad length wins over the 10-15 range");
});

// the lines a writer following the story would give for a 20 s lipstick ad (about 45 words at 2.5 words a second)
const WINEY20 = [
  ["opening", "Matte lipstick always leaves my lips so dry."],
  ["explaining", "So this is Macximal Silky Matte Lipstick."],
  ["demo", "Watch it glide on with no dragging at all."],
  ["explaining", "It feels creamy, with coconut oil and shea butter."],
  ["explaining", "Still soft hours later."],
  ["closing", "Grab yours at Mac, link below."],
].map(([role, text]) => ({ role, text, visual: "" }));

test("shots: whole scenes at the model's lengths, never every clip 4 s, and the ad fills the length asked (a little over when the words need it)", () => {
  const plan = director.buildPlan({ script: { title: "t", lines: WINEY20 }, brief: { format: "demo", seconds: 20, duration: "20-30" }, product: lipstick(), hasPhoto: true, model: "google/veo-3.1-lite", maxSeconds: 8, durs: [4, 6, 8] });
  assert.equal(plan.fits, true, plan.warnings.join(" "));
  assert.ok(plan.totalSeconds >= 20 && plan.totalSeconds <= 20 + director.overBy(20), `${plan.totalSeconds} s`);
  const filmed = plan.shots.filter((s) => s.source === "video");
  assert.ok(filmed.length <= 4, "six lines become at most four scenes");
  assert.ok(filmed.some((s) => s.duration > 5), "a scene holds more than one sentence");
  assert.ok(filmed.some((s) => s.type === "demo"), "the product is shown being used in its own scene");
  assert.ok(!plan.shots.some((s) => s.id === "p1"), "no silent photo cuts into the talk");
  assert.equal(plan.shots.at(-1).type, "endcard");
  for (const s of filmed) assert.ok(s.duration >= director.speakingSeconds(s.dialogue) + 0.3 - 1e-9, `${s.id}: the words are never rushed`);
});

test("shots: the original 4-line Winey script can't fill 20 s, and the plan says so instead of making 16 s", () => {
  const lines = ["Nobody told me matte could feel soft.", "Meet Macximal Silky Matte Lipstick from Mac Cosmetics.", "It glides on without dragging or skipping.", "Get it at Mac Cosmetics for twelve hours of color."].map((text, i) => ({ role: ["opening", "explaining", "demo", "closing"][i], text, visual: "" }));
  const plan = director.buildPlan({ script: { title: "t", lines }, brief: { format: "demo", seconds: 20, duration: "20-30" }, product: lipstick(), hasPhoto: true, model: "m", maxSeconds: 8, durs: [4, 6, 8] });
  assert.equal(plan.fits, false);
  assert.ok(plan.warnings.some((w) => /don't fill the 20 s/.test(w)));
});

test("shots: a repeated line is said once, and two shots with the same words are found before joining", () => {
  const lines = [...WINEY20.slice(0, 2), { ...WINEY20[1] }, ...WINEY20.slice(2)];
  const plan = director.buildPlan({ script: { title: "t", lines }, brief: { format: "demo", seconds: 20, duration: "20-30" }, product: lipstick(), hasPhoto: true, model: "m", maxSeconds: 8, durs: [4, 6, 8] });
  assert.equal(plan.shots.filter((s) => /Macximal Silky Matte Lipstick\./.test(s.dialogue || "")).length, 1);
  assert.deepEqual(director.duplicateLines([{ id: "s1", dialogue: "Nobody told me matte could feel soft." }, { id: "s2", dialogue: "Glides on." }, { id: "s3", dialogue: "nobody told me, matte could feel soft!" }]).map((d) => [d.id, d.same]), [["s3", "s1"]]);
});

test("size: the lipstick's real cm reach the picture, every clip, the picture check and the clip check", () => {
  const p = lipstick();
  assert.deepEqual(p.size, { height: 8, width: 2 }, "the product keeps its real size");
  assert.equal(productLib.cleanProduct({ name: "x", sayAs: '"Ex"' }).sayAs, "Ex");
  const pic = productSize.sizeLines({ place: "one_hand", height: 8, width: 2 });
  assert.match(pic, /about 8 cm tall and 2 cm wide/);
  assert.match(pic, /shorter than the hand holding it.*never enlarged to make the label readable/);
  assert.doesNotMatch(productSize.sizeLines({ place: "table", height: 60 }), /shorter than the hand/);
  const line = director.sizeLine(p);
  assert.match(line, /about 8 cm tall and 2 cm wide, clearly smaller than the hand holding it/);
  const shot = { type: "demo", tpl: 2, speech: "native", dialogue: "Watch it glide on.", movement: "puts it on the lips", productInteraction: "puts it on the lips", duration: 6 };
  const prompt = director.shotPrompt(shot, { profile: {}, product: p, holding: true });
  assert.match(prompt, /TRUE SIZE: .*8 cm/);
  assert.match(prompt, /label turned towards the camera where the hand allows/, "a small thing is not pushed at the lens to show its label");
  assert.match(fidelity.ASK, /SIZE: .*FAILS if the product is clearly bigger or smaller/);
  assert.match(look.lookMessages({ prompt, line: "" }, []).map((m) => JSON.stringify(m.content)).join(" "), /real size/);
});

test("retries: a remade take replaces the old one; History lists the shot once and still counts what was paid", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hist-"));
  const h = createHistory(dir);
  h.put("gen-1", { kind: "clip", title: "UGC: s1", status: "completed", cost: 0.3 });
  h.put("gen-2", { kind: "clip", title: "UGC: s1", status: "completed", cost: 0.3 });
  h.put("gen-1", { replacedBy: "gen-2" });
  assert.deepEqual(h.list({ replaced: false }).map((r) => r.id), ["gen-2"], "the History page shows the shot once");
  assert.equal(h.list().length, 2, "spending and counts still see both paid takes");
});

test("length: a script that needs a little more runs a little longer (17 s for a 15 s ad), never rushed; far over or short is still caught", () => {
  const talk = (id, words) => ({ id, source: "video", speech: "native", dialogue: Array(words).fill("word").join(" "), duration: 8 });
  const card = () => ({ id: "p2", source: "photo", type: "endcard", speech: "none", duration: 2 });
  const over = [talk("s1", 16), talk("s2", 16), card()]; // 6.4 s of words each: with a natural breath, 2 x 7 + 2 = 16 s
  const f = director.fitLength(over, 15, [4, 6, 8]);
  assert.equal(f.fits, true, `about ${f.total} s fits a 15 s ad`);
  assert.ok(f.total > 15 && f.total <= 15 + director.overBy(15));
  for (const s of over.slice(0, 2)) assert.ok(s.duration >= director.speakingSeconds(s.dialogue) + 0.6 - 1e-9, "each line keeps a natural breath");
  assert.equal(director.overBy(15), 2.5); assert.equal(director.overBy(30), 4.5);
  const far = [talk("s1", 25), talk("s2", 25), card()];
  assert.equal(director.fitLength(far, 15, [4, 6, 8]).fits, false, "twice as long is still refused before paying");
  const ad = require("../lib/ad-maker");
  const ok = { shots: [{ id: "s1", type: "demo", source: "video", clip: "a", dialogue: "Watch." }] };
  assert.deepEqual(ad.readyCheck({ ...ok, render: { seconds: 17.2 } }, 15, []), [], "a 17 s ad made for 15 s is ready");
  assert.match(ad.readyCheck({ ...ok, render: { seconds: 12 } }, 15, []).join(), /not the 15 s/);
});
