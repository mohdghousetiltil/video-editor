// The Ad Maker (lib/ad-maker.js): reading product pages, picking the creator and script, and a whole run against a stand-in
// shop page and a stand-in UGC Studio, so nothing is paid. The money rules are checked: nothing past the budget, one remake at most.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
const ad = require("../lib/ad-maker");

const PAGE = `<html><head><title>Glow Serum | Shop</title><meta property="og:image" content="/img/serum.jpg"><meta name="description" content="A light vitamin C serum.">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Product","name":"Glow Serum 30ml","description":"A light vitamin C serum for daily use.","brand":{"@type":"Brand","name":"Lumi"},"image":["https://cdn.shop.test/a.jpg",{"url":"https://cdn.shop.test/b.jpg"}],"offers":{"@type":"Offer","price":"24.00","priceCurrency":"USD"}}]}</script>
<style>.x{color:red}</style><script>var tracking=1;</script></head><body><nav>Menu Home Cart</nav><h1>Glow Serum</h1><p>Absorbs in seconds &amp; leaves no residue.</p></body></html>`;

test("a product page is read from its JSON-LD first, with Open Graph as the fallback", () => {
  const p = ad.parseProductPage(PAGE, "https://shop.test/p/glow");
  assert.equal(p.name, "Glow Serum 30ml");
  assert.equal(p.brand, "Lumi");
  assert.equal(p.price, "24.00 USD");
  assert.match(p.description, /vitamin C/);
  assert.deepEqual(p.images.slice(0, 3), ["https://cdn.shop.test/a.jpg", "https://cdn.shop.test/b.jpg", "https://shop.test/img/serum.jpg"]);
  const og = ad.parseProductPage('<meta property="og:title" content="Desk Lamp &amp; Stand"><meta property="og:image" content="https://x.test/l.png">', "https://x.test/");
  assert.equal(og.name, "Desk Lamp & Stand");
  assert.deepEqual(og.images, ["https://x.test/l.png"]);
  assert.equal(ad.parseProductPage("<p>nothing</p>", "https://x.test/").name, "");
});

test("the page text keeps what a person reads and drops scripts, styles and menus", () => {
  const t = ad.visibleText(PAGE);
  assert.match(t, /Absorbs in seconds & leaves no residue/);
  assert.doesNotMatch(t, /tracking|color:red|Menu Home Cart/);
});

test("the creator is the one named, else the one with a picture and the most poses", () => {
  const list = [{ id: "a", name: "Ava", hasImage: true, references: [1] }, { id: "b", name: "Beck", hasImage: true, references: [1, 2, 3] }, { id: "c", name: "Cleo", hasImage: false, references: [1, 2, 3, 4] }];
  assert.equal(ad.pickCreator(list, "ava").id, "a");
  assert.equal(ad.pickCreator(list, "").id, "b");
  assert.equal(ad.pickCreator(list, "cleo").id, "b", "a creator with no picture can't be used");
  assert.equal(ad.pickCreator([], ""), null);
});

test("the script kept is the one without a broken product claim and closest to the length", () => {
  const range = [10, 15];
  assert.equal(ad.pickScript([{ seconds: 30 }, { seconds: 13 }, { seconds: 9 }], range), 1);
  assert.equal(ad.pickScript([{ seconds: 12, claims: [{ severity: "fail" }] }, { seconds: 20 }], range), 1);
  assert.equal(ad.pickScript([], range), -1);
});

test("facts are cleaned to the product fields, with a safe way of holding it", () => {
  const f = ad.cleanFacts({ name: "  Glow  Serum ", place: "rocket", features: ["Vitamin C", "", 5, "x".repeat(500)] }, { description: "from the page" });
  assert.equal(f.place, "one_hand");
  assert.equal(f.description, "from the page");
  assert.equal(f.features.length, 3);
  assert.ok(f.features[2].length <= 200);
});

test("the card's price grows with the length and the cap leaves room for a remake", () => {
  const a = ad.estimate(15), b = ad.estimate(30);
  assert.ok(b.estimate > a.estimate);
  assert.ok(a.cap >= a.estimate * 1.5 && a.cap >= 100);
  assert.equal(ad.estimate(7).seconds, 15, "an odd length falls back to 15 s");
});

// ---------- whole runs against stand-ins ----------
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(6000, 7)]);
function world({ prices = [0.3, 0.3], wordsOk = [true, true], page = PAGE, images = true, creators = null, failFirst = false, failError = "the model refused", looks = null, noLowRes = false, known = null, unfit = [], renderSeconds = null } = {}) {
  const calls = [], state = { gens: {}, checks: 0, render: null };
  const shots = [{ id: "s1", type: "talking_head", source: "video", speech: "native", dialogue: "Nobody told me this.", price: prices[0] }, { id: "p1", type: "detail", source: "photo", speech: "none" }, { id: "s2", type: "demo", source: "video", speech: "native", dialogue: "Watch it go on.", price: prices[1] }]; // a real plan: the hook and the product shown being used
  const view = () => ({ id: "pj1", shots: shots.map((s) => ({ ...s, resolution: state.res || "720p", ...(noLowRes && state.res === "480p" && s.source === "video" ? { price: 0, blockers: ["Veo 3.1 Lite has no 480p."] } : {}), clip: state.gens[s.id] ? "/api/studio/file/clips/" + s.id + ".mp4" : null, job: state.gens[s.id] ? { status: state.gens[s.id] } : null,
    clipCheck: state.checked && state.checked[s.id], clipLook: state.looked && state.looked[s.id] })), render: state.render, qc: { open: 0 }, plan: { fits: !unfit.includes(state.plan ? state.plan.script : 0), totalSeconds: 22, story: { status: "pass" } } });
  const json = (o, status = 200) => ({ ok: status < 400, status, headers: new Map([["content-type", "application/json"]]), json: async () => o });
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url), body = opt.body ? JSON.parse(opt.body) : undefined;
    if (u.hostname === "shop.test") return { ok: !!page, status: page ? 200 : 403, headers: new Map([["content-type", "text/html"]]), arrayBuffer: async () => Buffer.from(page || "") };
    if (u.hostname === "cdn.shop.test") return images ? { ok: true, status: 200, headers: new Map([["content-type", "image/jpeg"]]), arrayBuffer: async () => JPEG } : { ok: false, status: 404, headers: new Map() };
    const p = u.pathname.replace("/api/studio/", "");
    calls.push(opt.method + " " + p);
    if (p === "products" && opt.method === "GET") return json({ products: known ? [known] : [] });
    if (p === "products") { state.product = body; return json({ id: "pr1" }); }
    if (p === "products/pr1/memory") { state.memory = body; return json({ adHistory: [body] }); }
    if (p === "products/pr1/image") return json({ id: "pr1" });
    if (p === "products/pr1/angles") { state.angles = body; return json({ id: "pr1" }); }
    if (p === "creators") return json({ creators: creators || [{ id: "c1", name: "Ava", hasImage: true, state: "draft", references: [1, 2] }] });
    if (p === "creators/c1/approve") return json({});
    if (p === "projects" && opt.method === "POST") return json({ id: "pj1" });
    if (p === "projects/pj1" && opt.method === "POST") { if (body && body.brief) state.brief = body.brief; return json(view()); }
    if (p === "projects/pj1/write") return json({ writing: { scripts: [{ seconds: 40, claims: [] }, { seconds: 12, claims: [] }, { seconds: 11, claims: [{ severity: "fail" }] }] } });
    if (p === "projects/pj1/plan") { state.plan = body; return json(view()); }
    if (p === "projects/pj1/all") { state.res = body.resolution; state.resTried = [...(state.resTried || []), body.resolution]; return json(view()); }
    if (p === "projects/pj1/approve") return json(view());
    if (p === "projects/pj1/holding") { assert.equal(body.cost, 0.07); return json(view()); }
    const g = p.match(/^projects\/pj1\/shot\/(\w+)\/(generate|check|look)$/);
    if (g && g[2] === "look") {
      if (!looks) return json({ error: "No vision checker is set up on this server." }, 400);
      state.lookN = { ...(state.lookN || {}), [g[1]]: ((state.lookN || {})[g[1]] || 0) + 1 };
      state.looked = { ...(state.looked || {}), [g[1]]: looks(g[1], state.lookN[g[1]]) };
      return json(view());
    }
    if (g && g[2] === "generate") {
      const s = shots.find((x) => x.id === g[1]);
      assert.ok(body.cost >= s.price, "every shot is paid at its quoted price");
      state.made = (state.made || 0) + 1; state.fixes = [...(state.fixes || []), body.fix || null];
      state.gens[s.id] = failFirst && state.made === 1 ? "Failed" : "Done";
      if (state.gens[s.id] === "Failed") { state.gens[s.id] = undefined; state.failedOnce = s.id; }
      return json(view());
    }
    if (g && g[2] === "check") {
      const i = shots.filter((x) => x.source === "video").findIndex((x) => x.id === g[1]);
      state.checked = { ...(state.checked || {}), [g[1]]: { ok: wordsOk[Math.min(i + state.checks, wordsOk.length - 1)] !== false } };
      state.checks++;
      return json(view());
    }
    if (p === "projects/pj1/refresh") {
      const v = view();
      if (state.failedOnce) { const s = v.shots.find((x) => x.id === state.failedOnce); s.job = { status: "Failed", error: failError }; s.clip = null; state.failedOnce = null; }
      return json(v);
    }
    if (p === "projects/pj1/assemble") { state.render = { status: "Completed", url: "/api/studio/file/renders/pj1/final.mp4", ...(renderSeconds ? { seconds: renderSeconds } : {}) }; return json(view()); }
    if (p === "projects/pj1" && opt.method === "GET") return json(view());
    return json({ error: "not in the stand-in: " + p }, 404);
  };
  const asks = [];
  const ask = async ({ messages, web }) => {
    asks.push({ web, messages });
    const sys = String(messages[0].content);
    if (/facts a UGC ad may use/.test(sys)) return { text: JSON.stringify({ name: "Glow Serum", category: "skincare", description: "A light vitamin C serum.", audience: "people with dull skin", place: "one_hand", features: ["Vitamin C", "Absorbs in seconds"] }), cost: 0.002 };
    if (/Find the product at the link/.test(sys)) return { text: "Glow Serum by Lumi. Photo: https://cdn.shop.test/web.jpg", cost: 0.01 };
    return { text: "Problem then reveal; confession hooks work; product enters in hand.", cost: 0.01 };
  };
  return { calls, state, fetchImpl, ask, asks };
}
async function runAd(w, b = {}, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ad-"));
  const maker = ad.createAdMaker({ file: path.join(dir, "jobs.json"), base: () => "http://studio.local", ask: w.ask, fetchImpl: w.fetchImpl, wait: async () => {}, pollMs: 1, notify: async () => {}, ...opts });
  const started = await maker.start({ link: "https://shop.test/p/glow", credits: 200, seconds: 15, ...b }, { who: "owner" });
  for (let k = 0; k < 400 && ["reading", "making"].includes(maker.get(started.id, "owner").status); k++) await new Promise((r) => setImmediate(r));
  return { maker, job: maker.get(started.id, "owner"), started };
}
// the stand-in studio lives on a private address: the run reaches it through base(), which is this app's own server
const fetchlink = require("../lib/fetchlink");

test("a whole ad from a link: page, research, product sheet, creator, the best script, every shot, word checks, joined", async () => {
  const w = world();
  const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error || job.note);
  assert.equal(job.url, "/api/studio/file/renders/pj1/final.mp4");
  assert.equal(job.title, "Glow Serum");
  assert.ok(w.calls.includes("POST creators/c1/approve"), "the creator is approved for the run");
  assert.deepEqual(w.state.plan, { script: 1 }, "the 12 s script is kept, not the 40 s one or the one with a broken claim");
  assert.equal(w.calls.filter((c) => /generate$/.test(c)).length, 2, "one clip for each video shot, none for the photo shot");
  assert.ok(!w.asks.some((a) => /UGC ads/.test(String(a.messages[0].content))), "research is done by UGC Studio's writing step (lib/ugc/research.js), not twice");
  assert.ok(job.spent <= 200, "inside the budget");
  assert.match(job.note, /words checked/);
});

test("words that come out wrong are remade once, and only once; still wrong, the ad is not called ready", async () => {
  const w = world({ wordsOk: [false, false, false, false] });
  const { job } = await runAd(w);
  const gens = w.calls.filter((c) => /generate$/.test(c)).length;
  assert.equal(gens, 3, "two shots plus one remake (half the shots, rounded up), even with shots filmed at the same time");
  assert.equal(job.status, "failed", "wrong words left in the ad are critical, not a warning");
  assert.match(job.error, /the words are still wrong/);
});

test("a shot the model fails is tried once more", async () => {
  const w = world({ failFirst: true });
  const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error);
  assert.equal(w.calls.filter((c) => /generate$/.test(c)).length, 3);
});

test("an ad that would pass the budget is refused before any picture or clip is paid", async () => {
  const w = world({ prices: [3, 3] });
  const { job } = await runAd(w, { credits: 100 });
  assert.equal(job.status, "failed");
  assert.match(job.error, /more than your 100 credit budget/);
  assert.ok(!w.calls.some((c) => /holding|generate/.test(c)), "nothing paid");
});

test("a page with no usable photo stops before any video is paid, and says to send a photo", async () => {
  const w = world({ images: false, page: PAGE.replace(/https:\/\/cdn\.shop\.test\/[ab]\.jpg/g, "https://cdn.shop.test/x.jpg") });
  const { job } = await runAd(w);
  assert.equal(job.status, "failed");
  assert.match(job.error, /Send a photo of the product/);
  assert.ok(!w.calls.some((c) => /^POST (products|projects)/.test(c)), "nothing was created in UGC Studio");
});

test("a page that will not open for a server is found on the web instead", async () => {
  const w = world({ page: "" });
  const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error);
  assert.ok(w.asks.some((a) => a.web && /Find the product at the link/.test(String(a.messages[0].content))));
});

test("with no influencer to film, it stops before any video is paid", async () => {
  const w = world({ creators: [{ id: "x", name: "No Pic", hasImage: false }] });
  const { job } = await runAd(w);
  assert.equal(job.status, "failed");
  assert.match(job.error, /no persona with a picture/);
  assert.ok(!w.calls.some((c) => /holding|generate/.test(c)));
});

test("a sent photo works without a link, and goes to the model with the facts", async () => {
  const w = world();
  const photo = "data:image/jpeg;base64," + JPEG.toString("base64");
  const { job } = await runAd(w, { link: "", photo });
  assert.equal(job.status, "done", job.error);
  const facts = w.asks.find((a) => /facts a UGC ad may use/.test(String(a.messages[0].content)));
  assert.ok(Array.isArray(facts.messages[1].content) && facts.messages[1].content.some((c) => c.type === "image_url"));
});

test("start refuses private links, odd budgets and a third ad at once; the same tap twice is one ad", async () => {
  const w = world();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ad-"));
  const never = new Promise(() => {});
  const maker = ad.createAdMaker({ file: path.join(dir, "jobs.json"), base: () => "http://studio.local", ask: () => never, fetchImpl: w.fetchImpl, wait: async () => {} });
  await assert.rejects(maker.start({ link: "http://192.168.1.5/admin", credits: 200 }, { who: "o" }), /public web address/);
  await assert.rejects(maker.start({ link: "file:///etc/passwd", credits: 200 }, { who: "o" }), /public web address/);
  await assert.rejects(maker.start({ link: "https://shop.test/p", credits: 5 }, { who: "o" }), /between 50 and 3,000/);
  await assert.rejects(maker.start({ credits: 200 }, { who: "o" }), /link or a product photo/);
  const a = await maker.start({ link: "https://shop.test/p", credits: 200, key: "tap-123456" }, { who: "o" });
  const again = await maker.start({ link: "https://shop.test/p", credits: 200, key: "tap-123456" }, { who: "o" });
  assert.equal(again.id, a.id);
  await maker.start({ link: "https://shop.test/q", credits: 200 }, { who: "o" });
  await assert.rejects(maker.start({ link: "https://shop.test/r", credits: 200 }, { who: "o" }), /Two ads are already being made/);
  assert.equal(maker.get(a.id, "someone else"), null, "another person can't see it");
  assert.equal(maker.stop(a.id, "o").step, "Stopping after this step");
});

test("a redirect to a private address is refused", async () => {
  const w = world();
  const inner = w.fetchImpl;
  w.fetchImpl = async (url, opt) => (new URL(url).hostname === "shop.test" ? { ok: false, status: 302, headers: new Map([["location", "http://127.0.0.1:3100/api/settings"]]), arrayBuffer: async () => Buffer.alloc(0) } : inner(url, opt));
  const { job } = await runAd(w);
  // the page could not be read, so the product is looked up on the web instead; the private address was never fetched
  assert.ok(w.asks.some((a) => a.web && /Find the product/.test(String(a.messages[0].content))));
  assert.notEqual(job.status, "reading");
  assert.ok(fetchlink.isPublicUrl("https://shop.test/p") && !fetchlink.isPublicUrl("http://127.0.0.1:3100/"));
});

test("a run cut off by a restart is closed honestly", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ad-")), file = path.join(dir, "jobs.json");
  fs.writeFileSync(file, JSON.stringify({ a0123456789ab: { id: "a0123456789ab", who: "o", status: "making", credits: 200 } }));
  const maker = ad.createAdMaker({ file, base: () => "", ask: async () => ({}) });
  const j = maker.get("a0123456789ab", "o");
  assert.equal(j.status, "failed"); assert.match(j.error, /restarted/);
});

test("a chat photo is held for its card and handed back once asked", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ad-"));
  const maker = ad.createAdMaker({ file: path.join(dir, "jobs.json"), base: () => "", ask: async () => ({}) });
  const t = maker.hold("data:image/jpeg;base64,AAAA");
  assert.match(t, /^[a-f0-9]{18}$/);
  assert.equal(maker.held(t), "data:image/jpeg;base64,AAAA");
  assert.equal(maker.hold("javascript:alert(1)"), null);
  assert.equal(maker.held("nope"), null);
});

test("a spending limit lower than the cap lowers the budget, and too little left stops before anything", async () => {
  const w = world();
  const { job } = await runAd(w, { credits: 300 }, { limits: async () => ({ name: "daily video limit", usd: 1.5 }) });
  assert.equal(job.status, "done", job.error);
  assert.equal(job.credits, 150);
  const w2 = world();
  const r = await runAd(w2, { credits: 300 }, { limits: async () => ({ name: "daily video limit", usd: 0.3 }) });
  assert.equal(r.job.status, "failed");
  assert.match(r.job.error, /too few for an ad/);
  assert.equal(w2.calls.length, 0);
});

test("the clip check's smallest fix: a bad ending is cut for free, a bad hand is remade once", async () => {
  const bad = { ok: false, score: 3, problems: [{ kind: "hands", what: "six fingers at 2 s" }], fix: { kind: "remake", add: "All five fingers visible." } };
  const cut = { ok: false, score: 6, problems: [{ kind: "label", what: "label melts in the last second" }], fix: { kind: "trim", keepSeconds: 4.5 }, trimmed: true };
  const good = { ok: true, score: 8, problems: [], fix: { kind: "none" } };
  const w = world({ looks: (id, n) => (id === "s1" ? (n === 1 ? bad : good) : cut) });
  const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error);
  assert.equal(w.calls.filter((c) => /generate$/.test(c)).length, 3, "two shots and one remake of the bad-hand shot; the cut costs nothing");
  assert.equal(w.calls.filter((c) => /look$/.test(c)).length, 3, "every clip is looked at, the remake too");
  assert.doesNotMatch(job.note, /still not right/);
  assert.match(job.note, /checked for hands, face and label/);
  assert.match(job.note, /1 bad ending cut/);
});

test("shots are filmed at the same time, never more than three", async () => {
  const w = world({ prices: [0.2, 0.2] });
  const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error);
  const order = w.calls.filter((c) => /shot\/\w+\/generate$/.test(c) || /refresh$/.test(c));
  assert.equal(order[0].includes("generate") && order[1].includes("generate"), true, "the second shot starts before the first is collected");
});

test("a shot still wrong after its one remake is not remade again, and the ad is not called ready (the final gate)", async () => {
  const bad = { ok: false, score: 2, problems: [{ kind: "face", what: "the face changes at 3 s" }], fix: { kind: "remake", add: "Same face throughout." } };
  const w = world({ looks: (id) => (id === "s1" ? bad : { ok: true, score: 8, problems: [], fix: { kind: "none" } }) });
  const { job } = await runAd(w);
  assert.equal(w.calls.filter((c) => /generate$/.test(c)).length, 3, "one remake, never a second");
  assert.equal(job.status, "failed", "a critical problem left after the remake is not a warning: the ad is not ready");
  assert.match(job.error, /not ready: shot 1 of 3: the face changes at 3 s/);
  assert.ok(job.url, "the joined video stays reachable to fix in UGC Studio");
});

test("a model with no cheaper size never turns the plan into an unpriced one (the 'No video model could price these shots' bug)", async () => {
  const w = world({ prices: [0.7, 0.7], noLowRes: true }); // 1.4 fits the 200 credits but leaves too little for a remake, so a cheaper size is tried
  const { job } = await runAd(w, { credits: 200 });
  assert.equal(job.status, "done", job.error);
  assert.deepEqual(w.state.resTried, ["480p", "720p"], "480p was tried, found unpriced, and the priced 720p plan put back");
  assert.equal(w.calls.filter((c) => /generate$/.test(c)).length, 2);
  assert.ok(job.stages.every((x) => ["completed", "warning", "skipped"].includes(x.status)), JSON.stringify(job.stages));
});

test("a product made before is recognised: its facts, photo and ad research are reused, and the ad is remembered on it", async () => {
  const known = { id: "pr1", name: "Glow Serum", category: "skincare", description: "A light vitamin C serum.", features: ["Vitamin C"], links: ["https://www.shop.test/p/glow?utm=x"], images: [{ id: "i1" }], research: { notes: "kept", at: Date.now() } };
  const w = world({ page: null, known });
  const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error);
  assert.equal(job.known, true);
  assert.equal(w.state.product.id, "pr1", "the same product is updated, never a new one");
  assert.ok(!w.calls.includes("POST products/pr1/image"), "the kept photo is used");
  assert.ok(!w.asks.some((a) => /facts a UGC ad may use|Find the product/.test(String(a.messages[0].content))), "nothing paid to read the product again");
  assert.equal(w.state.memory.outcome, "ready");
  assert.ok(job.stages.some((x) => x.status === "warning" && /learnt about this product/.test(x.note)));
  assert.ok(job.stages.some((x) => /Reused the research/.test(x.note || "")));
});

test("the ad makes four more pictures of the product from its real photo, inside the budget, and a failure never stops the ad", async () => {
  const w = world(); const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error || job.note);
  assert.ok(w.calls.includes("POST products/pr1/angles"), "angle, back, detail and studio hero pictures are made");
  { const P = require("../lib/ugc/product"); assert.ok(Math.abs(w.state.angles.cost - (4 * P.PRODUCT_PICTURE_USD + P.LABEL_READ_USD)) < 1e-9, "paid at four pictures, at the real price of a picture and its check, plus reading the real label once"); }
  assert.ok(job.stages.some((s) => s.name === "Product pictures"));
  const down = world(); const f = down.fetchImpl; down.fetchImpl = async (u, o) => (String(u).includes("/angles") ? { ok: false, status: 502, headers: new Map(), json: async () => ({ error: "no pictures came back" }) } : f(u, o));
  const r = await runAd(down); assert.equal(r.job.status, "done", "the ad is finished with the real photo");
  assert.ok(r.job.stages.find((s) => s.name === "Product pictures").status === "warning");
});
test("the chosen style and influencer reach the project", async () => {
  const w = world({ creators: [{ id: "c1", name: "Ava", hasImage: true, state: "draft", references: [1] }, { id: "c2", name: "Ben", hasImage: true, state: "approved", references: [1] }] });
  const { job } = await runAd(w, { style: "demo", creator: "c2" });
  assert.equal(job.status, "done", job.error || job.note);
  assert.ok(!w.calls.includes("POST creators/c1/approve"));
});

test("review: the run waits for the owner on the pictures and on every shot, remakes a shot with the owner's note, and only then joins", async () => {
  const w = world({ looks: () => ({ ok: true, score: 8, problems: [], fix: { kind: "none" } }) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ad-"));
  const maker = ad.createAdMaker({ file: path.join(dir, "jobs.json"), base: () => "http://studio.local", ask: w.ask, fetchImpl: w.fetchImpl, wait: async () => new Promise((r) => setImmediate(r)), pollMs: 1, notify: async () => {} });
  const { id } = await maker.start({ link: "https://shop.test/p/glow", credits: 300, seconds: 15, review: true }, { who: "owner" });
  const until = async (ok) => { for (let k = 0; k < 4000; k++) { const j = maker.get(id, "owner"); if (ok(j)) return j; await new Promise((r) => setImmediate(r)); } return maker.get(id, "owner"); };
  let j = await until((x) => x.waiting || !["reading", "making"].includes(x.status));
  // the first approval point is the concept (when the writer gave more than one script); the one VD0 would pick is marked
  if (j.waiting && j.waiting.what === "concept") {
    assert.ok(j.waiting.items.length > 1 && j.waiting.items.filter((c) => c.recommended).length === 1, "the concepts, with one recommended");
    assert.equal(w.calls.filter((c) => /generate$|holding$|scenes$/.test(c)).length, 0, "nothing is paid for pictures or video before the concept");
    maker.answer(id, "owner", { ok: true });
    j = await until((x) => (x.waiting && x.waiting.what !== "concept") || !["reading", "making"].includes(x.status));
  }
  assert.equal(j.waiting && j.waiting.what, "pictures", j.error || "waits on the pictures first");
  assert.equal(w.calls.filter((c) => /generate$/.test(c)).length, 0, "nothing is filmed before the pictures are approved");
  assert.equal(j.waiting.items.length, 3, "every shot of the plan is shown");
  assert.throws(() => maker.answer("a000000000000", "owner", {}) || (() => { throw new Error("none"); })());
  maker.answer(id, "owner", { ok: true });
  j = await until((x) => x.waiting && x.waiting.what === "shot");
  assert.equal(j.waiting.items[0].n, 1); assert.match(j.waiting.items[0].clip, /s1\.mp4$/); assert.equal(j.waiting.items[0].check, "passed");
  assert.equal(w.calls.filter((c) => /generate$/.test(c)).length, 1, "one shot at a time, so each is approved before the next is paid");
  maker.answer(id, "owner", { ok: false, note: "She plugs the cable in." });
  j = await until((x) => x.waiting && x.waiting.what === "shot" && w.calls.filter((c) => /generate$/.test(c)).length === 2);
  assert.equal(j.waiting.items[0].n, 1, "the remade shot is shown again");
  assert.equal(w.state.fixes[1], "She plugs the cable in.", "the owner's note goes with the remake");
  maker.answer(id, "owner", { ok: true });
  j = await until((x) => x.waiting && x.waiting.what === "shot" && x.waiting.items[0].n === 3);
  assert.ok(!w.calls.includes("POST projects/pj1/assemble"), "not joined before every shot is approved");
  maker.answer(id, "owner", { ok: true });
  j = await until((x) => !["reading", "making"].includes(x.status));
  assert.equal(j.status, "done", j.error); assert.equal(j.waiting, null);
  assert.throws(() => maker.answer(id, "owner", { ok: true }), /not waiting/);
});

test("the reader looks at the page's real photo, and the product's kind and how to show it reach the writer first", async () => {
  const w = world(); const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error);
  const factsAsk = w.asks.find((x) => /facts a UGC ad may use/.test(String(x.messages[0].content)));
  assert.ok(Array.isArray(factsAsk.messages[1].content) && factsAsk.messages[1].content.some((c) => c.type === "image_url"), "the photo goes with the words");
  assert.match(String(factsAsk.messages[0].content), /LOOK AT THE PHOTO FIRST/);
  assert.equal(job.intel.kind, "beauty", "a serum is a beauty product");
  assert.ok(w.state.brief.notes.indexOf("HOW TO SHOW IT") < w.state.brief.notes.indexOf("BUYER"), "the showcase comes before the rest, so the 1500-character cut never drops it");
  assert.match(w.state.brief.notes, /on the face, lips, skin or hair/);
});
test("each kind of product has its own way of being shown", () => {
  assert.equal(ad.kindOf({ name: "RC monster truck toy" }), "toy");
  assert.equal(ad.kindOf({ category: "electric SUV" }), "vehicle");
  assert.equal(ad.kindOf({ name: "Ceramic vase" }), "home_decor");
  assert.equal(ad.kindOf({ name: "A thriller novel" }), "book");
  assert.equal(ad.kindOf({ kind: "book", name: "lamp" }), "book", "the reader's own answer from the photo wins over the words");
  assert.match(ad.SHOWCASE.vehicle, /inside|get in/i); assert.match(ad.SHOWCASE.book, /story/);
  const f = ad.cleanFacts({ name: "Car", showcase: ["walk round it", "sit in it"], looks: "a red hatchback", kind: "nonsense" });
  assert.equal(f.kind, "vehicle"); assert.match(ad.angleNotes(f), /^HOW TO SHOW IT[^]*walk round it; sit in it/);
});

// ---------- the Winey lipstick run (29 Dec 2026): what went wrong there never happens again ----------
test("Winey regression: a model that refuses the person is filmed on the next model by itself, inside the budget, no tap and no remake used", async () => {
  const w = world({ failFirst: true, failError: "Google Veo 3.1 Lite refused this person. Switched this shot to Seedance 2.5 (1.16 credits: confirm to make it)." });
  const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error);
  assert.equal(w.calls.filter((c) => /generate$/.test(c)).length, 3, "the refused shot is filmed once more on the next model");
  assert.ok(!/remake/.test(job.note), "the fallback is not counted as a remake");
});
test("Winey regression: a plan that can't fill the length asked is swapped for another script before anything is paid", async () => {
  const w = world({ unfit: [0, 1] });
  const { job } = await runAd(w);
  assert.equal(job.status, "done", job.error);
  assert.equal(w.state.plan.script, 2, "the script that fits the length is the one filmed");
});
test("Winey regression: no script fits the length: it stops before any picture or clip is paid", async () => {
  const w = world({ unfit: [0, 1, 2] });
  const { job } = await runAd(w);
  assert.equal(job.status, "failed");
  assert.match(job.error, /couldn't be fitted to 15 s.*Nothing was spent on video/);
  assert.ok(!w.calls.some((c) => /holding|generate$/.test(c)), "nothing paid");
});
test("Winey regression: the final gate: short, a missing clip, a repeated line or no use shown is never called ready", () => {
  const ok = { render: { seconds: 20 }, shots: [{ id: "s1", type: "talking_head", source: "video", clip: "a", dialogue: "Nobody told me." }, { id: "s2", type: "demo", source: "video", clip: "b", dialogue: "Watch it go on." }] };
  assert.deepEqual(ad.readyCheck(ok, 20, []), []);
  assert.match(ad.readyCheck({ ...ok, render: { seconds: 16 } }, 20, []).join(), /16\.0 s, not the 20 s/);
  assert.match(ad.readyCheck({ ...ok, shots: [ok.shots[0], { ...ok.shots[1], clip: null }] }, 20, []).join(), /no clip/);
  assert.match(ad.readyCheck({ ...ok, shots: [ok.shots[0], { ...ok.shots[1], dialogue: "Nobody told me!" }] }, 20, []).join(), /said twice/);
  assert.match(ad.readyCheck({ ...ok, shots: [ok.shots[0]] }, 20, []).join(), /no shot shows the product being used/);
  assert.match(ad.readyCheck(ok, 20, ["shot 2 of 2: the words are still wrong"]).join(), /words are still wrong/);
});
test("Winey regression: the page reader keeps how the name is said and the real size", () => {
  const f = ad.cleanFacts({ name: "M·A·Cximal Silky Matte Lipstick", say: "Macximal Silky Matte Lipstick", size_cm: { height: 8, width: 2 } }, {});
  assert.equal(f.say, "Macximal Silky Matte Lipstick");
  assert.deepEqual(f.size, { height: 8, width: 2 });
  assert.match(ad.FACTS_PROMPT, /"say":/);
  assert.match(ad.FACTS_PROMPT, /"size_cm"/);
});

test("an ad's budget follows what was really charged: a step that overspends is seen, and the next paid step is refused", async () => {
  // a stand-in studio: everything succeeds, but the spending log says the pictures really cost US$0.90
  const w = world();
  let charged = 0;
  const f = w.fetchImpl;
  w.fetchImpl = async (u, o) => { if (String(u).includes("/angles")) charged = 0.9; return f(u, o); };
  const { job } = await runAd(w, { credits: 150, seconds: 10 }, { spentFor: () => charged });
  assert.equal(job.status, "failed");
  assert.match(job.error, /budget/);
  assert.ok(Number(job.spent) >= 0.9 * 100 - 1, `the card shows the real spend: ${job.spent}`);
});

test("join anyway (only on the owner's ask): a held cut is released, missing clips are left out, and the cut says it did not pass", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adforce-")), file = path.join(dir, "jobs.json");
  const calls = [];
  let project = { held: null, render: { status: "Completed", url: "/api/studio/file/old.mp4", stale: true } };
  const fetchImpl = async (url, o = {}) => {
    const p = url.replace("http://studio.local/api/studio/", ""), body = o.body ? JSON.parse(o.body) : null; calls.push([o.method, p, body]);
    if (o.method === "POST" && p === "projects/p1/assemble") { assert.equal(body.force, true); project = { held: null, render: { status: "Completed", url: "/api/studio/file/forced.mp4", forced: { skipped: ["Shot 4 (Demo): no clip was made"] } } }; }
    if (o.method === "POST" && p === "projects/p2/release") project2 = { ...project2, held: null };
    const out = p.startsWith("projects/p2") ? project2 : project;
    return { ok: true, status: 200, json: async () => out };
  };
  let project2 = { held: ["A line was said twice"], render: { status: "Completed", url: "/api/studio/file/held.mp4" } };
  const maker = ad.createAdMaker({ file, base: () => "http://studio.local", ask: async () => ({}), fetchImpl, wait: async () => {}, pollMs: 1 });
  const j1 = { id: "a111111111111", who: "owner", status: "failed", project: "p1", title: "Glow Serum", credits: 150, spent: 0.9, error: "Filming shot 4 of 4 would take the ad past your 150 credit budget" };
  const j2 = { id: "a222222222222", who: "owner", status: "failed", project: "p2", title: "Glow Serum", credits: 150, spent: 0.9, error: "Joined, but not ready: A line was said twice. It's in UGC Studio to fix." };
  const j3 = { id: "a333333333333", who: "owner", status: "failed", title: "Glow Serum", credits: 150, error: "The product could not be read" };
  for (const j of [j1, j2, j3]) maker.jobs.set(j.id, j);
  // missing clips: the clips that exist are joined (free), the missing shot is named
  const v1 = await maker.force(j1.id, "owner");
  assert.equal(v1.status, "done"); assert.equal(v1.url, "/api/studio/file/forced.mp4");
  assert.deepEqual(v1.forced.skipped, ["Shot 4 (Demo): no clip was made"]);
  assert.match(v1.note, /without passing the checks/); assert.match(v1.note, /150 credit budget/); assert.match(v1.note, /Left out: Shot 4/);
  // a held cut: the hold is lifted for it, nothing is joined again
  const v2 = await maker.force(j2.id, "owner");
  assert.equal(v2.url, "/api/studio/file/held.mp4"); assert.match(v2.note, /A line was said twice/);
  assert.ok(calls.some(([m, p]) => m === "POST" && p === "projects/p2/release")); assert.ok(!calls.some(([, p]) => p === "projects/p2/assemble"));
  // nothing filmed: nothing to join, and it says making it again is paid
  await assert.rejects(maker.force(j3.id, "owner"), /nothing to join/);
  // only the owner's own ad, and never one still being made
  assert.equal(await maker.force(j1.id, "someone"), null);
  maker.jobs.set("a444444444444", { id: "a444444444444", who: "owner", status: "making", project: "p1" });
  await assert.rejects(maker.force("a444444444444", "owner"), /still being made/);
});

test("join anyway is only used on the owner's ask: Nova's tool says so, the studio joins only filmed shots, and the route exists", () => {
  const tools = fs.readFileSync(path.join(__dirname, "../lib/agent-tools.js"), "utf8"), svc = fs.readFileSync(path.join(__dirname, "../lib/ugc/service.js"), "utf8"), film = fs.readFileSync(path.join(__dirname, "../routes/film.js"), "utf8");
  assert.match(tools, /name: "join_ad_anyway", description: "Join an ad that the checks stopped/);
  assert.match(tools, /ONLY when the owner asks for it in this message/);
  assert.match(svc, /if \(!s\.file \|\| !fs\.existsSync\(s\.file\)\) \{ skipped\.push\(`\$\{s\.name\}: no clip was made`\); return false; \}/);
  assert.match(svc, /if \(force && p\.hold && !p\.hold\.releasedAt\) p\.hold\.releasedAt = Date\.now\(\);/);
  assert.match(film, /\\\/force\$\/\);/);
});
