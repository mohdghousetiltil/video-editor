// Releases 4 to 7 of the approved Commercial Director integration map: free, no network, nothing paid.
const test = require("node:test");
const assert = require("node:assert");
const router = require("../lib/intelligence/model-router");
const { budgetView } = require("../lib/budget-view");
const director = require("../lib/ugc/director");
const bible = require("../lib/ugc/bible");

// two made-up models: a cheap one that is good enough and a dearer one VD0 measured as stronger
const catalog = {
  cheap: { id: "cheap", name: "Cheap", q: 7, tags: [], res: ["720p"], durs: [5, 10], price: { "720p": [0.05, 0.05] } },
  strong: { id: "strong", name: "Strong", q: 7, tags: [], res: ["720p"], durs: [5, 10], price: { "720p": [0.12, 0.12] } },
};
const perf = (ok) => ({ enough: true, judged: 20, successRate: ok, completed: 20, shots: 20, tech: { passed: 20 * ok, checked: 20 }, motion: { measured: 20, problems: 20 * (1 - ok) }, consistency: { judged: 20, problems: 20 * (1 - ok) }, user: { rated: 0, positive: 0 } });
const need = router.requirementsOf({ type: "closeup", seconds: 5 }, { resolution: "720p" });

test("premium routing picks the strongest model inside the budget; value routing keeps the cheapest good one", () => {
  const p = { cheap: perf(0.8), strong: perf(0.97) };
  const value = router.select(catalog, { ...need, minQuality: 60 }, { perf: p });
  assert.equal(value.model, "cheap");
  const premium = router.select(catalog, { ...need, minQuality: 60 }, { perf: p, mode: "premium" });
  assert.equal(premium.model, "strong"); assert.match(premium.reason, /strongest/);
  const tight = router.select(catalog, { ...need, minQuality: 60 }, { perf: p, mode: "premium", budget: 0.3 });
  assert.equal(tight.model, "cheap", "the budget is still a hard limit");
  assert.equal(router.premiumScore({ technical: 1, adherence: 1, motion: 1, consistency: 1, reliability: 1 }), 100);
  assert.equal(router.premiumScore({ technical: 0.5 }), 50, "missing parts are left out, not counted as zero");
});

test("the budget view names the tightest limit and keeps room for ads already running", () => {
  const v = budgetView({ capUsd: 10, capUsedUsd: 9, bank: { kinds: { ai: { credits: 5000 }, persona: { credits: 800 } } }, ads: [{ status: "making", credits: 100, spent: 0 }, { status: "done", credits: 900, spent: 0 }] });
  assert.equal(v.tightest, "cap");
  assert.ok(v.room < v.items.find((i) => i.id === "cap").credits, "a running ad's credits are kept aside");
  assert.equal(v.items.filter((i) => i.id === "ads").length, 1, "finished ads hold nothing");
  assert.equal(budgetView({}).tightest, null);
  const d = budgetView({ capUsd: 30, capUsedUsd: 1, bank: { kinds: { ai: { credits: 2000 } } }, video: { dailyCap: 1.5, weeklyCap: 10, today: 0, week: 0, pending: 0 } });
  assert.equal(d.tightest, "day", "the daily video limit is counted, and here it is the tightest");
});

test("product cinematography: every product-alone shot gets a class, filmed its own way", () => {
  const plan = director.contract({ shots: [{ type: "talking_head" }, { type: "closeup" }, { type: "detail", title: "the creamy texture" }, { type: "closeup" }, { type: "endcard" }] });
  assert.deepEqual(plan.shots.map((s) => s.cine || null), [null, "hero", "texture", "orbit", "hero"]);
  assert.equal(director.cineOf({ type: "detail", title: "the cap" }), "macro");
  assert.ok(Object.keys(director.CINE).every((k) => director.CINE[k].length > 20));
});

test("the storyboard critique flags two shots in a row framed the same way, but not a run of talking", () => {
  const plan = director.contract({ shots: [{ type: "talking_head" }, { type: "talking_head" }, { type: "demo" }, { type: "demo" }] });
  assert.deepEqual(plan.repeats, [[3, 4]]);
  assert.ok(plan.warnings.some((w) => /Shots 3 and 4 are framed the same way/.test(w)));
  assert.deepEqual(director.contract({ shots: [{ type: "demo" }, { type: "closeup" }] }).repeats, []);
});

test("brand memory: past outcomes by concept reach the writer only as evidence, and only when there are enough", () => {
  const b = bible.cleanBrand({ name: "Glow", memory: [
    { outcome: "ready", concept: "emotional" }, { outcome: "ready", concept: "emotional" },
    { outcome: "failed", concept: "direct", note: "the label came out garbled" }, { outcome: "failed", concept: "direct" },
  ] });
  const l = bible.brandLessons(b);
  assert.match(l, /emotional: 2 ready, 0 not/); assert.match(l, /direct: 0 ready, 2 not/); assert.match(l, /evidence, not a rule/);
  assert.match(l, /label came out garbled/);
  assert.equal(bible.brandLessons(bible.cleanBrand({ name: "New", memory: [{ outcome: "ready", concept: "premium" }] })), "", "one ad says nothing yet");
  const merged = bible.mergeBrand(b, { name: "Glow", memory: [{ outcome: "ready", concept: "premium" }] });
  assert.equal(merged.memory.length, 5, "new outcomes add to the old");
});

// the benchmark set: fixed scripts for different products, each checked by the free planning checks. A change that makes the planner
// worse on any of them fails here before a paid ad is ever made.
const BENCH = [
  { product: "serum", lines: [["opening", "creator"], ["problem", "detail"], ["proof", "hands"], ["closing", "creator"]] },
  { product: "headphones", lines: [["opening", "creator"], ["problem", "product"], ["proof", "creator"], ["closing", "creator"]] },
  { product: "water bottle", lines: [["opening", "creator"], ["problem", "hands"], ["proof", "detail"], ["closing", "product"]] },
];
test("benchmark set: every fixed script passes the beat check and gets a full shot contract", () => {
  for (const b of BENCH) {
    const script = { lines: b.lines.map(([role, shot], i) => ({ role, shot, text: `Line ${i + 1} about the ${b.product}.` })) };
    const beats = director.beatCheck(script, { seconds: 12 });
    assert.equal(beats.ok, true, `${b.product}: ${beats.problems.join("; ")}`);
    const plan = director.contract({ shots: b.lines.map(([, shot]) => ({ type: shot === "creator" ? "talking_head" : shot === "hands" ? "demo" : shot === "detail" ? "detail" : "closeup" })) });
    for (const s of plan.shots) for (const k of ["sequence", "purpose", "qcProfile", "lens", "angle", "focus"]) assert.ok(s[k] != null, `${b.product}: shot ${s.sequence} has no ${k}`);
  }
});

test("a 10 s ad whose shots can't shrink to 10 s drops the end card instead of failing, and the closing line ends it", () => {
  // the real 10 s Cetaphil run of 1 January 2027: 20 words, yet 14.2 s because of each shot's floor and the 2 s end card
  const shots = [
    { id: "s1", type: "talking_head", source: "video", speech: "native", dialogue: "Face gets oily after washing.", duration: 3 },
    { id: "s2", type: "closeup", source: "video", speech: "voiceover", narration: "Cetaphil Daily Facial Cleanser controls oil.", duration: 4 },
    { id: "s3", type: "broll", source: "video", speech: "voiceover", narration: "Foam washes away shine.", duration: 4, act: true },
    { id: "s4", type: "talking_head", source: "video", speech: "native", dialogue: "Tap to buy link below.", duration: 3 },
    { id: "p2", type: "endcard", source: "photo", speech: "none", duration: 2 },
  ];
  const p = director.fitted({ shots }, { seconds: 10, wps: 2.5 }, [4, 6, 8]);
  assert.equal(p.fits, true); assert.ok(p.totalSeconds <= 12.5, String(p.totalSeconds));
  assert.ok(!p.shots.some((s) => s.type === "endcard")); assert.equal(p.shots.at(-1).dialogue, "Tap to buy link below.");
  // a 15 s ad that fits keeps its end card
  const long = [{ id: "a", type: "talking_head", source: "video", speech: "native", dialogue: "One two three four five six seven eight nine ten eleven twelve thirteen.", duration: 8 }, { id: "b", type: "demo", source: "video", speech: "none", duration: 6 }, { id: "c", type: "endcard", source: "photo", speech: "none", duration: 2 }];
  assert.ok(director.fitted({ shots: long }, { seconds: 15, wps: 2.5 }, [4, 6, 8]).shots.some((s) => s.type === "endcard"));
});

test("the ready check sees the product in use from what a shot shows and says, not only its kind", () => {
  const am = require("../lib/ad-maker");
  // the shots of the real 10 s Cetaphil run of 1 January 2027: held as "no shot shows the product being used" with the use on screen
  const shots = [
    { id: "s1", type: "talking_head", source: "video", clip: "a", dialogue: "Face feels tight after makeup." },
    { id: "s2", type: "closeup", source: "video", clip: "b", narration: "Cetaphil Daily Facial Cleanser foams." },
    { id: "s3", type: "broll", source: "video", clip: "c", narration: "Massage foam onto face." },
    { id: "s4", type: "talking_head", source: "video", clip: "d", dialogue: "Get Cetaphil Cleanser, link below." },
  ];
  const done = { shots, render: { seconds: 12.2 } };
  assert.ok(!am.readyCheck(done, 10).some((x) => /being used/.test(x)));
  // a close-up that only names a verb is not use: the product alone on a table shows no one using it
  const none = [{ id: "a", type: "talking_head", source: "video", clip: "a", dialogue: "Look at this." }, { id: "b", type: "closeup", source: "video", clip: "b", narration: "It foams." }];
  assert.ok(am.readyCheck({ shots: none, render: { seconds: 10 } }, 10).some((x) => /being used/.test(x)));
});

test("the label check reads a product close-up at twice the size and compares its printed lines with the real photo", () => {
  const look = require("../lib/ugc/clip-look");
  const m = look.lookMessages({ prompt: "the bottle, macro", closeup: true, line: "" }, { frames: [], product: "data:image/jpeg;base64,AA" });
  assert.match(m[0].content, /PRODUCT CLOSE-UP/); assert.match(m[0].content, /line by line/);
  assert.match(m[1].content[0].text, /PRODUCT CLOSE-UP: yes/);
  assert.ok(!/PRODUCT CLOSE-UP: yes/.test(look.lookMessages({ prompt: "her face", line: "hi" }, { frames: [] })[1].content[0].text), "only close-ups are asked");
  const fs = require("fs"), svc = fs.readFileSync(require.resolve("../lib/ugc/service.js"), "utf8"), am = fs.readFileSync(require.resolve("../lib/ad-maker.js"), "utf8");
  assert.match(svc, /closeup \? \{ width: 896 \} : \{\}/);
  assert.match(am, /lk\.problems\.some\(\(p\) => p\.kind === "label"\)/, "a label fault on a close-up goes to the real picture, whatever the words say");
});
