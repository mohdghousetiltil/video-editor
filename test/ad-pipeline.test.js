// The product ad pipeline: the buyer brief, a scene picture for every shot with the person, the animated reveal,
// the product fidelity check and the HyperFrames edit layer. All free: no model or render is called.
const test = require("node:test");
const assert = require("node:assert");
const director = require("../lib/ugc/director");
const fidelity = require("../lib/ugc/fidelity");
const ag = require("../lib/ugc/ad-graphics");
const { angleNotes, cleanFacts } = require("../lib/ad-maker");

const PRODUCT = { name: "Mini Smart Projector", description: "A small projector.", features: ["180 degree rotation"], images: [], place: "table" };
const script = { title: "Movie night", lines: [
  { role: "opening", shot: "creator", text: "Our wall was always empty on movie night.", visual: "she looks at a blank bedroom wall at night" },
  { role: "explaining", shot: "product", text: "Then this tiny projector showed up.", visual: "the projector alone" },
  { role: "demo", shot: "hands", text: "It turns to face any wall.", visual: "her hands turn the projector head towards the wall" },
  { role: "explaining", shot: "lifestyle", text: "Now the whole wall is our screen.", visual: "she sits on the bed as a film plays on the wall" },
  { role: "closing", shot: "creator", text: "Link below.", visual: "she smiles at the camera holding it" },
] };

test("hybrid plan: every shot with the person has its own scene; the hook has no product; the reveal is animated", () => {
  const plan = director.buildPlan({ script, brief: { format: "hybrid", duration: "20-30" }, product: PRODUCT, hasPhoto: true, model: "m" });
  const [hook, reveal, hands, life, close] = plan.shots;
  assert.deepStrictEqual(hook.scene, { text: "she looks at a blank bedroom wall at night", product: false });
  assert.strictEqual(reveal.scene, undefined);
  assert.strictEqual(reveal.source, "video");
  assert.match(reveal.movement, /orbit/);
  assert.strictEqual(reveal.title, "Mini Smart Projector");
  for (const s of [hands, life, close]) assert.strictEqual(s.scene.product, true);
  assert.strictEqual(plan.shots.at(-1).type, "endcard"); // the real photo still closes the ad
});

test("the buyer brief: the strongest group, its moment, what it visibly does and where it is used reach the writer", () => {
  const f = cleanFacts({ name: "P", audience: "students in small rooms", pain: "no space for a TV", works: "throws a movie onto the wall", moments: ["movie night in a dorm", "a presentation in class"], segments: [{ who: "students", pain: "small rooms" }, { pain: "no who" }] });
  assert.strictEqual(f.segments.length, 1);
  const n = angleNotes(f);
  assert.match(n, /BUYER: students in small rooms/);
  assert.match(n, /hook\): no space for a TV/);
  assert.match(n, /throws a movie onto the wall/);
  assert.match(n, /dorm; a presentation/);
  assert.strictEqual(angleNotes({}), "");
});

test("fidelity: a changed label fails, a low score fails, an unreadable answer or no checker never blocks", async () => {
  assert.deepStrictEqual(fidelity.parse('{"ok":false,"score":3,"why":"logo changed"}'), { ok: false, score: 3, why: "logo changed" });
  assert.strictEqual(fidelity.parse('{"ok":true,"score":4}').ok, false);
  assert.strictEqual(fidelity.parse("nonsense"), null);
  assert.strictEqual((await fidelity.check(null, "a", "b")).ok, true);
  assert.strictEqual((await fidelity.check(async () => { throw new Error("down"); }, "a", "b")).ok, true);
  const bad = await fidelity.check(async ({ messages }) => { assert.strictEqual(messages[0].content.length, 3); return { text: '{"ok":false,"score":2,"why":"words garbled"}', cost: 0.002 }; }, "a", "b");
  assert.deepStrictEqual([bad.ok, bad.why, bad.cost], [false, "words garbled", 0.002]);
});

test("edit layer: captions light each word as it is said; the end card carries the name, price and call to action", () => {
  const ws = ag.wordsOf({ from: 1, to: 3, text: "Link below now" });
  assert.strictEqual(ws[0].at, 1);
  assert.ok(ws[1].at > 1 && ws[2].at < 3 && ws[2].at > ws[1].at);
  const events = [{ from: 0.2, to: 2, text: "Our wall <was> empty" }, { style: "Label", from: 2, to: 4, text: "180° rotation" }, { style: "Title", from: 8, to: 10, text: "Mini Projector" }, { style: "Sub", from: 8.3, to: 10, text: "Link below" }];
  const { html, seconds } = ag.page({ events, W: 1080, H: 1920, total: 10, price: "A$58" });
  assert.strictEqual(seconds, 10);
  assert.match(html, /data-duration="10"/);
  assert.match(html, /&lt;was&gt;/); // text is escaped
  assert.match(html, /class="clip title end"/);
  assert.match(html, /class="clip price"[^>]*>A\$58/);
  assert.match(html, /class="clip cta"/);
  assert.match(html, /class="clip label"/);
  assert.match(html, /#FFD54A/);
  const m = ag.page({ events, W: 1080, H: 1920, total: 10, matte: true }).html;
  assert.match(m, /#root \*\{color:#fff!important\}/);
  assert.doesNotMatch(m, /class="clip price"/); // no price given, no price chip
});

test("the buyer brief never hands the writer a claim word", () => {
  const { angleNotes } = require("../lib/ad-maker");
  const n = angleNotes({ works: "the laptop instantly unlocks", pain: "the best moment", moments: ["proven at a desk"] });
  assert.doesNotMatch(n, /instantly|best|proven/i);
  assert.match(n, /laptop unlocks/);
});

test("a 10 second ad: four lines asked for, the creator comes back with the product, and the plan keeps near 10 s", () => {
  const msgs = director.writerMessages(require("../lib/ugc/product").cleanProduct(PRODUCT), { format: "hybrid", duration: "10-15", seconds: 10 });
  assert.match(msgs[0].content, /Write 4 to 4 lines/);
  assert.match(msgs[1].content, /LENGTH: 6 to 8 seconds/);
  assert.match(msgs[1].content, /SHORT AD/);
  const specs = { title: "Specs", lines: [
    { role: "opening", shot: "creator", text: "Your timeline lags.", visual: "she frowns at a frozen screen" },
    { role: "explaining", shot: "product", text: "Meet the new one.", visual: "the laptop alone" },
    { role: "explaining", shot: "detail", text: "Three fast ports.", visual: "ports", label: "Ports" },
    { role: "closing", shot: "hands", text: "Link below.", visual: "hands close it" },
  ] };
  const plan = director.buildPlan({ script: specs, brief: { format: "hybrid", duration: "10-15", seconds: 10 }, product: PRODUCT, hasPhoto: true, model: "m" });
  const filmed = plan.shots.filter((s) => s.id !== "p2");
  assert.strictEqual(filmed.at(-1).type, "talking_head"); // the closing line is the creator with it, not hands alone
  assert.match(filmed.at(-1).productInteraction, /uses the product/);
  assert.ok(plan.totalSeconds <= 11, "about 10 s, got " + plan.totalSeconds);
});

test("titles fit one line: no year, no size run-on, smaller type for longer names", () => {
  assert.strictEqual(ag.shortTitle("2023 MacBook Pro 16.2-inch Laptop"), "MacBook Pro");
  assert.strictEqual(ag.shortTitle("Smart Projector, 4K WiFi"), "Smart Projector");
  const { html } = ag.page({ events: [{ style: "Title", text: "2023 MacBook Pro 16.2-inch Laptop", from: 0, to: 2 }], W: 1080, H: 1920, total: 2 });
  assert.match(html, />MacBook Pro</);
  assert.doesNotMatch(html, /16\.2-inch/);
});

test("face check: a different person or a full side profile fails; no checker or no photo never blocks", async () => {
  const say = (t) => async () => ({ text: t, cost: 0.001 });
  assert.strictEqual((await fidelity.checkFace(say('{"ok":false,"score":3,"why":"side profile, face not visible"}'), "data:a", "data:b")).ok, false);
  assert.strictEqual((await fidelity.checkFace(say('{"ok":true,"score":9,"why":""}'), "data:a", "data:b")).ok, true);
  assert.strictEqual((await fidelity.checkFace(null, "data:a", "data:b")).ok, true);
  assert.strictEqual((await fidelity.checkFace(say("{}"), null, "data:b")).unchecked, true);
  assert.match(fidelity.FACE_ASK, /side profile/);
  const plan = director.buildPlan({ script, brief: { format: "hybrid", duration: "20-30" }, product: PRODUCT, hasPhoto: true, model: "m" });
  assert.match(plan.shots[0].continuity, /face stays towards the camera/);
  assert.doesNotMatch(plan.shots[1].continuity, /face/); // the product alone has no face
});

test("hands only: a non-personal product is told with hands in one place, no face shot, quiet captions", () => {
  const { facelessOf } = require("../lib/ad-maker");
  assert.strictEqual(facelessOf({ category: "Backpacks", name: "Rove daypack" }), true);
  assert.strictEqual(facelessOf({ category: "Skincare", name: "Vitamin C serum" }), false);
  const brief = { format: "hybrid", duration: "20-30", faceless: true, environment: "a bed with a sheepskin throw in soft morning light" };
  const msgs = director.writerMessages(require("../lib/ugc/product").cleanProduct(PRODUCT), brief);
  assert.match(msgs[1].content, /HANDS ONLY/);
  assert.match(msgs[1].content, /SETTING: every shot happens in this one place/);
  assert.match(msgs[0].content, /not a spec list/);
  const plan = director.buildPlan({ script, brief, product: PRODUCT, hasPhoto: true, model: "m" });
  const filmed = plan.shots.filter((s) => s.source === "video");
  assert.ok(filmed.every((s) => s.type !== "talking_head"), "no face shot");
  for (const s of filmed.filter((x) => x.scene)) { assert.strictEqual(s.scene.faceless, true); assert.strictEqual(s.scene.product, true); assert.match(s.scene.text, /sheepskin/); }
  const person = filmed.find((s) => s.faceless);
  assert.match(director.shotPrompt(person, { profile: {}, product: PRODUCT, hasPerson: true }), /face is never seen/);
  const { html } = ag.page({ events: [{ from: 0, to: 1.5, text: "This bag just screams" }, { style: "Title", text: "Rove Daypack", from: 2, to: 4 }, { style: "Sub", text: "Shop now", from: 2.3, to: 4 }], W: 1080, H: 1920, total: 4, look: "quiet" });
  assert.match(html, /Inter/);
  assert.doesNotMatch(html, /FFD54A"\},/); // no lit words
  assert.match(html, />ROVE DAYPACK</);
});

test("talking with the product: callout writer, few talking clips from one picture, one silent close look, header and keyword captions", () => {
  const { STYLES } = require("../lib/ad-maker");
  assert.ok(STYLES.talk);
  const msgs = director.writerMessages(require("../lib/ugc/product").cleanProduct(PRODUCT), { format: "talk", duration: "10-15", seconds: 15 });
  assert.match(msgs[0].content, /callout hook/);
  assert.match(msgs[0].content, /loops/);
  assert.match(msgs[0].content, /never say I have/);
  const talk = { title: "Burn", header: "for skin that burns", lines: [
    { role: "opening", text: "If your skin burns when you put sunscreen on, I have the fix for you." },
    { role: "explaining", text: "It's this Centella sunscreen." },
    { role: "demo", text: "It goes on light and sinks right in.", visual: "the cream on the back of the hand" },
    { role: "closing", text: "So if your skin burns from sunscreen..." },
  ] };
  const plan = director.buildPlan({ script: talk, brief: { format: "talk", duration: "10-15", seconds: 15 }, product: PRODUCT, hasPhoto: true, model: "m", maxSeconds: 8 });
  const talking = plan.shots.filter((s) => s.speech === "native"), demo = plan.shots.find((s) => s.type === "demo");
  assert.ok(talking.length >= 2 && talking.length <= 3);
  assert.ok(talking.every((s) => s.scene.text === talking[0].scene.text && s.scene.product)); // one take: the same picture
  assert.strictEqual(demo.speech, "none"); assert.strictEqual(demo.faceless, true);
  assert.ok(!plan.shots.some((s) => s.type === "endcard")); // it loops instead
  assert.strictEqual(plan.header, "for skin that burns");
  assert.strictEqual(ag.keyword("If your skin burns when you put"), "BURNS");
  const { html } = ag.page({ events: [{ from: 0, to: 2, text: "If your skin burns" }], W: 1080, H: 1920, total: 2, look: "keyword", header: "for skin that burns" });
  assert.match(html, /class="clip cap kw"[^>]*>BURNS</);
  assert.match(html, /class="clip hd"[^>]*>for skin that burns</);
});
