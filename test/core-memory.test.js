// Core's memory of the owner and of products: the creative profile learnt from what they made (lib/user-profile.js), and the
// research that never holds up an ad (lib/ugc/research.js). Nothing here makes a request or spends anything.
const test = require("node:test"), assert = require("node:assert/strict");
const profile = require("../lib/user-profile");
const research = require("../lib/ugc/research");

const now = Date.UTC(2026, 11, 23, 12);
const rec = (kind, o = {}) => ({ id: Math.random().toString(36).slice(2), t: now - 86400e3, status: "completed", kind, duration: 15, res: "720p", model: "google/veo-3.1-lite", cost: 0.4,
  retry: { body: { aspect_ratio: "9:16", prompt: "Authentic vertical smartphone video of a creator" } }, ...o });

test("profile: habits are learnt per kind of video, with how sure it is", () => {
  const list = [...Array.from({ length: 6 }, () => rec("ugc")), rec("ugc", { duration: 30 }), ...Array.from({ length: 4 }, () => rec("story", { duration: 60, retry: { body: { aspect_ratio: "16:9", prompt: "anime style, cartoon" } } }))];
  const p = profile.build(list, { now });
  const ads = p.contexts.find((c) => c.context === "ugc"), story = p.contexts.find((c) => c.context === "story");
  assert.equal(ads.length.value, "10-15 s"); assert.equal(ads.length.confidence, "high");
  assert.equal(ads.look.value, "creator-style");
  assert.equal(story.aspect.value, "16:9", "stories keep their own frame, never merged with ads");
  assert.equal(story.look.value, "animated");
  const text = profile.promptText(p);
  assert.match(text, /Product ads \(7 made/); assert.match(text, /defaults, not rules/);
  assert.match(text, /never as a reason to refuse/);
});

test("profile: one or two videos teach nothing, old videos and personal details are not used", () => {
  assert.equal(profile.promptText(profile.build([rec("ugc"), rec("ugc")], { now })), "");
  const old = profile.build(Array.from({ length: 6 }, () => rec("ugc", { t: now - 400 * 86400e3 })), { now });
  assert.equal(old.videos, 0, "tastes change: only the last six months count");
  assert.deepEqual(Object.keys(profile.choices(rec("ugc"))).sort(), ["aspect", "cost", "hour", "look", "model", "ok", "res", "seconds", "theme"]);
});

test("research: a hanging search provider never holds up the ad, and the searches run together", async () => {
  let calls = 0;
  const deps = {
    lookup: () => { calls++; return new Promise(() => {}); }, // never answers
    web: async () => ({ answer: "Hooks: a confession. Product enters at 3 s.", sources: [] }),
    ask: async () => ({ text: JSON.stringify({ structures: [{ name: "confession", beats: ["0-2 s: hook"], why: "real" }], hooks: ["confession"] }), cost: 0.001 }),
  };
  const t0 = Date.now();
  const r = await research.study({ name: "Glow Serum", category: "skincare" }, deps, { searchMs: 50, transcriptMs: 50 });
  assert.ok(Date.now() - t0 < 1000, "stopped waiting at the time limit");
  assert.equal(calls, 4, "all four searches started at once");
  assert.equal(r.method, "web", "fell back to the web when the videos did not come");
  assert.match(r.notes, /confession/);
});

// a real ad said "I am holding it facing the camera now" out loud: a camera direction is never spoken
test("ad script: stage directions leave the words, facts get an on-screen label", () => {
  const director = require("../lib/ugc/director");
  const c = director.cleanScript({ lines: [
    { role: "explaining", text: "This is a plastic prop for Halloween. I am holding it facing the camera now.", label: "\"Plastic prop\"" },
    { role: "closing", text: "I'm holding it up to the camera." }] });
  assert.equal(c.lines.length, 1, "a line that was only a direction is dropped");
  assert.equal(c.lines[0].text, "This is a plastic prop for Halloween.");
  assert.match(c.lines[0].visual, /facing the camera/);
  assert.equal(c.lines[0].label, "Plastic prop");
});

test("ad edit: product name, fact labels and end card are drawn, cards never cover captions", () => {
  const post = require("../lib/ugc/post");
  const doc = post.assDoc([{ from: 0, to: 1, text: "hello" }, { style: "Title", from: 1, to: 2, text: "Glow Serum" }, { style: "Label", from: 2, to: 3, text: "Fragrance free", pos: [54, 768] }], post.settings({}).captions, 1080, 1920);
  assert.match(doc, /Style: Title,/); assert.match(doc, /Style: Label,/);
  assert.match(doc, /Title,,0,0,0,,\{\\fad\(220,160\)\}Glow Serum/);
  assert.match(doc, /\{\\pos\(54,768\)\}\{\\fad\(220,160\)\}Fragrance free/);
  assert.equal(post.settings({}).captions.size, 88);
});

// Hybrid UGC: one narrated story over the creator, hands, the product and everyday use, every phrase on the shot that shows it
test("hybrid ad: its own writer, one narrated story, product animated for the reveal, real photo on the end card, silent filmed shots", () => {
  const director = require("../lib/ugc/director");
  const msg = director.writerMessages({ name: "Trail Pack", features: ["30 litre"], specs: [], approvedClaims: [], unverified: [], prohibitedClaims: [], brand: {} }, { format: "hybrid", duration: "20-30" });
  assert.match(msg[0].content, /main character/); assert.match(msg[0].content, /"hands"/); assert.doesNotMatch(msg[0].content, /talking avatar.*welcome/i);
  const script = director.cleanScript({ lines: [
    { role: "opening", shot: "creator", text: "Your bag never fits your day.", visual: "creator shrugs" },
    { role: "explaining", shot: "product", text: "This one does.", visual: "pack alone" },
    { role: "demo", shot: "hands", text: "The bottle slides in the side.", visual: "hand puts a bottle in the side pocket" },
    { role: "explaining", shot: "lifestyle", text: "It goes from desk to trail.", visual: "creator lifts it on" },
    { role: "explaining", shot: "detail", text: "Thirty litres inside.", visual: "inside", label: "30 litre" },
    { role: "closing", shot: "creator", text: "Take a look at it.", visual: "creator smiles", bogus: 1 }] });
  const plan = director.buildPlan({ script, brief: { format: "hybrid", duration: "20-30" }, product: { name: "Trail Pack", cta: "Link below" }, hasPhoto: true, model: "m" });
  assert.equal(plan.kind, "hybrid");
  assert.deepEqual(plan.shots.map((s) => s.type), ["talking_head", "closeup", "demo", "broll", "detail", "talking_head", "endcard"]);
  assert.ok(plan.shots.filter((s) => s.narration).every((s) => s.speech === "voiceover" && s.tight), "one voice tells it, cut on each phrase");
  assert.equal(plan.shots[1].source, "video"); assert.match(plan.shots[1].movement, /orbit/); // the reveal is the product animated from its real picture assert.equal(plan.shots[1].title, "Trail Pack");
  assert.equal(plan.shots[4].title, "30 litre"); assert.equal(plan.shots[0].framing, "closeup"); assert.equal(plan.shots[5].framing, "medium");
  assert.equal(director.FORMATS.hybrid.split(":")[0], "Hybrid UGC");
});
