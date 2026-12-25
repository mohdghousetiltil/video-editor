// The optional AI judge (lib/ai-judge.js) with a fake network and a fake ffmpeg: off by default, asks
// before paying, pays once per clip, stops at the spend cap, stores verdicts with reasons, and never makes a video.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { createIntelligence } = require("../lib/intelligence");
const { createAiJudge, parse, UNPRICED } = require("../lib/ai-judge");
const createSettings = require("../lib/settings");
const intelligenceRoutes = require("../routes/intelligence");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "vd0-judge-test-"));
const good = { status: "completed", cost: 0.2, quality: { status: "pass", issues: [] } };
const BAD = { verdict: "bad", summary: "She never reaches the window.", issues: [{ category: "missing-event", severity: "fail", reason: "stops halfway" }] };
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

function setup({ set = {}, answer = BAD, cost = 0.002, status = 200, priced = true, used = 0, blocked = null, key = "k" } = {}) {
  const dir = temp(), videoDir = path.join(dir, "videos");
  fs.mkdirSync(videoDir, { recursive: true });
  const settings = { visionModel: "google/gemini-3.5-flash-lite", intelAiJudge: true, monthlyCap: 10, ...set };
  const intel = createIntelligence(dir, { settings: () => settings });
  const calls = { chat: [], other: [], spend: [], ffmpeg: [] };
  const state = { used, blocked, answer, status };
  const judge = createAiJudge({
    intel, videoDir, cacheDir: path.join(dir, "verdicts"), API: "https://fake.test/v1", settings: () => settings, getKey: () => key,
    orHeaders: () => ({}), mediaDuration: async () => 5,
    run: async (args, cwd) => { calls.ffmpeg.push(args); fs.writeFileSync(path.join(cwd, args[args.length - 1]), "pixels"); },
    fetcher: async (url) => { calls.other.push(url); return priced ? reply(200, { data: [{ id: settings.visionModel, pricing: { prompt: "0.0000003", completion: "0.0000025" } }] }) : reply(500, {}); },
    orFetch: async (url, opts, retry) => {
      calls.chat.push({ url, body: JSON.parse(opts.body), retry });
      return state.status < 400 ? reply(200, { choices: [{ message: { content: typeof state.answer === "string" ? state.answer : JSON.stringify(state.answer) } }], usage: { cost } }) : reply(state.status, { error: { message: "provider down" } });
    },
    spend: { log: (...a) => calls.spend.push(a), capBlock: async () => state.blocked, capUsed: async () => state.used },
  });
  let n = 0;
  // a finished shot nothing has judged, with its clip on the server
  const shot = ({ clip = "clip " + (n + 1), done = good, ...more } = {}) => {
    const id = "job" + ++n;
    intel.record({ id, model: "kwaivgi/kling-v3.0-std", prompt: "Mira walks to the window.", duration: 5, audio: true, ...more });
    if (done) intel.finish(id, done);
    if (clip) fs.writeFileSync(path.join(videoDir, id + ".mp4"), clip);
    return id;
  };
  const approve = async (id) => judge.judgeShot(id, { maxCost: (await judge.plan()).shots.find((s) => s.id === id)?.cost ?? 0 });
  return { dir, intel, judge, calls, state, settings, shot, approve };
}

test("ai judge: off by default, and planning spends nothing", async () => {
  assert.equal(createSettings(temp()).get().intelAiJudge, false);
  const s = setup({ set: { intelAiJudge: false } }), id = s.shot();
  const p = await s.judge.plan();
  assert.equal(p.enabled, false); assert.equal(p.paid, 1); assert.ok(p.estimate > 0 && p.priced);
  await assert.rejects(s.judge.judgeShot(id, { maxCost: 1 }), /switched off/);
  assert.equal(s.calls.chat.length, 0); assert.equal(s.calls.spend.length, 0);
});

test("ai judge: only unjudged shots with a clip are offered", async () => {
  const s = setup();
  const waiting = s.shot();
  s.shot({ clip: null });                                          // clip cleaned away
  s.shot({ done: { status: "failed", error: "refused" } });        // already decided
  s.shot({ done: { status: "cancelled" } });                       // never delivered
  s.shot({ done: null });                                          // still being made
  s.intel.feedback(s.shot(), { rating: "excellent" });             // the user has spoken
  const p = await s.judge.plan();
  assert.deepEqual(p.shots.map((x) => x.id), [waiting]); assert.equal(p.missing, 1);
});

test("ai judge: a verdict with its reasons is stored, spend is logged once, and no video is made", async () => {
  const s = setup(), id = s.shot();
  const r = await s.approve(id);
  assert.equal(r.outcome, "failed"); assert.equal(r.charged, 0.002);
  const x = s.intel.get(id);
  assert.equal(x.ai.verdict, "bad"); assert.match(x.ai.summary, /window/); assert.equal(x.ai.method, "watched");
  assert.deepEqual(x.failures, [{ category: "missing-event", source: "ai", severity: "fail", detail: "stops halfway" }]);
  assert.deepEqual(s.calls.spend, [["AI judge", 0.002, "google/gemini-3.5-flash-lite"]]);
  assert.deepEqual(s.intel.summary().spend, { paidCalls: 1, cost: 0.002 });
  assert.equal(s.calls.chat.length, 1);
  assert.equal(s.calls.chat[0].url, "https://fake.test/v1/chat/completions");
  assert.deepEqual(s.calls.chat[0].retry, { retries: 0, safe: false });
  assert.ok(s.calls.chat[0].body.messages[1].content.some((c) => c.type === "video_url"));
  assert.ok(s.calls.other.every((u) => u.endsWith("/models")), "the only other request reads the price list");
  assert.equal(s.intel.experiences().length, 1, "nothing was remade");
  assert.equal((await s.judge.plan()).shots.length, 0);
});

test("ai judge: good means success, and the user's word still wins", async () => {
  const s = setup({ answer: { verdict: "good", summary: "Does what was asked.", issues: [] } }), id = s.shot();
  assert.equal((await s.approve(id)).outcome, "success");
  assert.equal(s.intel.feedback(id, { rating: "incorrect", reason: "wrong face" }).outcome, "failed");
  assert.equal(s.intel.feedback(id, { rating: null }).outcome, "success", "the verdict is kept");
});

test("ai judge: the same clip is never paid for twice, even after the memory is deleted", async () => {
  const s = setup(), a = s.shot({ clip: "same bytes" }), b = s.shot({ clip: "same bytes" });
  const p = await s.judge.plan();
  assert.equal(p.paid, 1); assert.equal(p.cached, 1);
  const cost = Object.fromEntries(p.shots.map((x) => [x.id, x.cost]));
  const [one, two] = await Promise.all([s.judge.judgeShot(a, { maxCost: 1 }), s.judge.judgeShot(b, { maxCost: 1 })]);
  assert.equal(s.calls.chat.length, 1); assert.equal(one.charged + two.charged, 0.002); assert.equal(Object.values(cost).filter((c) => c === 0).length, 1);
  s.intel.clear("delete");
  const c = s.shot({ clip: "same bytes" });
  s.state.blocked = "Monthly spending cap reached";
  assert.equal((await s.judge.judgeShot(c, { maxCost: 0 })).charged, 0, "a kept answer is free, cap or not");
  assert.equal(s.calls.chat.length, 1); assert.equal(s.intel.get(c).ai.reused, true);
});

test("ai judge: nothing is bought without the accepted cost or past the spend cap", async () => {
  const s = setup(), id = s.shot();
  await assert.rejects(s.judge.judgeShot(id), /estimated cost has changed/);
  s.state.blocked = "Monthly spending cap reached";
  await assert.rejects(s.judge.judgeShot(id, { maxCost: 1 }), (e) => e.status === 402 && e.cap);
  s.state.blocked = null; s.state.used = 9.9999;
  await assert.rejects(s.judge.judgeShot(id, { maxCost: 1 }), /would pass the monthly spending cap/);
  assert.equal(s.calls.chat.length, 0);
  const noKey = setup({ key: "" });
  await assert.rejects(noKey.judge.judgeShot(noKey.shot(), { maxCost: 1 }), /OPENROUTER_API_KEY/);
  assert.equal(noKey.calls.chat.length, 0);
});

test("ai judge: a failed request stores nothing; an unreadable answer is kept and not bought again", async () => {
  const s = setup({ status: 500 }), id = s.shot();
  await assert.rejects(s.approve(id), /provider down/);
  assert.equal(s.intel.get(id).ai, undefined); assert.equal(s.calls.spend.length, 0);
  s.state.status = 200; s.state.answer = "I think it looks nice";
  const r = await s.approve(id);
  assert.equal(r.outcome, "unrated"); assert.equal(r.ai.verdict, "unclear");
  assert.equal((await s.judge.plan()).shots.length, 0);
  s.settings.visionModel = "meta/muse-spark-1.3"; // another model may be asked
  assert.equal((await s.judge.plan()).paid, 1);
});

test("ai judge: a model that can't take video gets frames, without sound categories; an unread price list is guessed high", async () => {
  const s = setup({ set: { visionModel: "meta/muse-spark-1.3" }, priced: false, answer: { verdict: "bad", summary: "x", issues: [{ category: "poor-audio", severity: "fail", reason: "cannot be heard" }] } }), id = s.shot();
  const p = await s.judge.plan();
  assert.equal(p.priced, false); assert.equal(p.estimate, UNPRICED);
  const r = await s.approve(id);
  const sent = s.calls.chat[0].body.messages[1].content;
  assert.equal(sent.filter((c) => c.type === "image_url").length, 5); assert.ok(!sent.some((c) => c.type === "video_url"));
  assert.equal(r.ai.method, "frames only"); assert.equal(r.ai.verdict, "unclear", "frames can't judge sound");
});

test("ai judge: answers are reduced to what is known", () => {
  const cats = ["artefacts"];
  assert.equal(parse('```json\n{"verdict":"good","issues":[]}\n```', cats).verdict, "good");
  assert.equal(parse('{"verdict":"good","issues":[{"category":"artefacts","severity":"fail","reason":"six fingers"}]}', cats).verdict, "bad");
  assert.equal(parse('{"verdict":"bad","issues":[{"category":"made-up","severity":"fail","reason":"?"}]}', cats).verdict, "unclear");
  assert.equal(parse('{"verdict":"bad","issues":[{"category":"artefacts","severity":"warning","reason":"blur"}]}', cats).issues[0].severity, "fail");
});

test("ai judge routes: owner only, and a request without a confirmed cost is refused", async () => {
  const s = setup(), id = s.shot();
  let guest = false, body = {};
  const handle = intelligenceRoutes({ intel: s.intel, judge: s.judge, send: (res, code, out) => Object.assign(res, { code, out }), readBody: async () => body, liveModels: async () => ({}), isGuest: () => guest });
  const call = async (method, b = {}) => { body = b; const res = {}; await handle({ method }, res, new URL("http://x/api/intel/judge")); return res; };
  const plan = await call("GET");
  assert.equal(plan.code, 200); assert.equal(plan.out.paid, 1);
  assert.equal((await call("POST", { id })).code, 400);
  assert.equal((await call("POST", { id, confirm: true })).code, 400);
  guest = true;
  assert.equal((await call("GET")).code, 403);
  assert.equal((await call("POST", { id, confirm: true, maxCost: 1 })).code, 403);
  assert.equal(s.calls.chat.length, 0);
  guest = false;
  const done = await call("POST", { id, confirm: true, maxCost: plan.out.shots[0].cost });
  assert.equal(done.code, 200); assert.equal(done.out.ai.verdict, "bad");
});

// the page's own script against a fake page and a fake network: what the button shows, asks and sends
async function openPage({ accept, enabled = true }) {
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "intelligence.html"), "utf8");
  const from = html.lastIndexOf("<script>") + 8;
  const script = html.slice(from, html.indexOf("</script>", from));
  const els = {}, posts = [], asked = [], toasts = [];
  // a stand-in element: the fields the test reads are real, any other call (drawing, classes, children) quietly works
  const stub = (base) => new Proxy(base, { get: (t, k) => (k in t ? t[k] : typeof k === "symbol" || /^((first|last)(Element)?Child|(next|previous)(Element)?Sibling|parent(Node|Element)|offsetParent|then)$/.test(k) ? undefined : k === "style" ? (t[k] = { getPropertyValue(n) { return this[n] || ""; }, setProperty(n, v) { this[n] = v; } }) : k === "dataset" ? (t[k] = {}) : k === "classList" ? (t[k] = { add() {}, remove() {}, toggle() {}, contains: () => false }) : k === "children" ? (t[k] = new Proxy([], { get: (arr, i) => (/^\d+$/.test(String(i)) ? (arr[i] ||= stub({ dataset: {} })) : arr[i]) })) : (...a) => (/^(querySelectorAll|getElementsBy)/.test(k) ? [] : k === "closest" ? null : stub({}))) });
  const el = (id) => (els[id] ||= stub({ id, dataset: {}, value: "", innerHTML: "", textContent: "", disabled: false, addEventListener() {} }));
  const waiting = { enabled, model: "google/gemini-3.5-flash-lite", method: "watches each clip with its sound", shots: [{ id: "a", cost: 0.003 }, { id: "b", cost: 0 }], paid: 1, cached: 1, missing: 1, estimate: 0.003, priced: true, capLeft: 8, capBlock: null };
  const summary = { totals: { shots: 0, success: 0, failed: 0, flagged: 0, unrated: 0 }, lessons: {}, minJudged: 5, storage: {}, spend: { paidCalls: 0, cost: 0 }, bestByTask: {}, models: [], categories: [], trends: [] };
  const answers = { summary, lessons: { lessons: [], history: [] }, experiences: { items: [] }, successes: { items: [] }, judge: waiting, settings: { settings: {} }, analytics: require("../lib/intelligence/analytics").insights([]), prompts: { items: [] } };
  const fakeFetch = async (u, o = {}) => {
    if (o.method === "POST") { posts.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ charged: JSON.parse(o.body).maxCost }) }; }
    return { ok: true, json: async () => answers[u.split("?")[0].split("/").pop()] };
  };
  const window = { studio: { money: (n) => "$" + n.toFixed(3), models: async () => ({ map: {} }) }, addEventListener() {}, scrollTo() {} };
  new Function("document", "window", "fetch", "confirm", "toast", "setInterval", "setTimeout", script)({ getElementById: el, querySelectorAll: () => [], querySelector: () => null, createElement: () => stub({}), createElementNS: () => stub({}) }, window, fakeFetch, (t) => { asked.push(t); return accept; }, (t) => toasts.push(t), () => 0, (fn, ms) => (ms >= 1000 ? 0 : setTimeout(fn, ms))); // the page's polling never starts here
  const settle = () => new Promise((r) => setTimeout(r, 20));
  await settle();
  return { els, posts, asked, toasts, press: async () => { await els.judge.onclick(); await settle(); } };
}

test("ai judge page: the cost is shown and asked first; saying no sends nothing", async () => {
  const p = await openPage({ accept: false });
  assert.equal(p.els.judge.textContent, "Judge 2 shots with AI"); assert.equal(p.els.judge.disabled, false);
  assert.match(p.els.judgeNote.textContent, /1 shot to send \(about \$0\.003\), 1 answered before \(free\).*no longer on the server/);
  await p.press();
  assert.match(p.asked[0], /Estimated cost: about \$0\.003 for 1 shot/); assert.match(p.asked[0], /No video is made or remade/); assert.match(p.asked[0], /\n/);
  assert.equal(p.posts.length, 0);
});

test("ai judge page: after a yes each shot is sent with its accepted cost; switched off, the button is dead", async () => {
  const p = await openPage({ accept: true });
  await p.press();
  assert.deepEqual(p.posts, [{ id: "a", confirm: true, maxCost: 0.003 }, { id: "b", confirm: true, maxCost: 0 }]);
  assert.match(p.toasts[0], /2 shots judged, \$0\.003 spent/);
  assert.equal((await openPage({ accept: true, enabled: false })).els.judge.disabled, true);
});

// ---------- the cap under pressure, and money that may or may not have been charged ----------
// a judge whose provider does whatever `net` says, with a ledger that capUsed reads, as the real spend tracker does
function pressed({ cap = 10, net, dir = temp() }) {
  const videoDir = path.join(dir, "videos");
  fs.mkdirSync(videoDir, { recursive: true });
  const settings = { visionModel: "google/judge-a", intelAiJudge: true, monthlyCap: cap };
  const intel = createIntelligence(dir, { settings: () => settings });
  const ledger = [], sent = [];
  const judge = createAiJudge({
    intel, videoDir, cacheDir: path.join(dir, "verdicts"), API: "https://fake.test/v1", settings: () => settings, getKey: () => "k", orHeaders: () => ({}), mediaDuration: async () => 5,
    run: async (args, cwd) => fs.writeFileSync(path.join(cwd, args[args.length - 1]), "pixels"), fetcher: async () => reply(500, {}),
    orFetch: async (url, opts) => { sent.push(JSON.parse(opts.body).model); return net(); },
    spend: { log: (f, c) => ledger.push(c || 0), capBlock: async () => null, capUsed: async () => ledger.reduce((a, c) => a + c, 0) },
  });
  const shot = (id, clip = "clip " + id) => { intel.record({ id, model: "m/a", prompt: "Mira walks.", duration: 5 }); intel.finish(id, good); fs.writeFileSync(path.join(videoDir, id + ".mp4"), clip); return id; };
  return { dir, intel, judge, ledger, sent, settings, shot };
}
const answered = (cost = UNPRICED) => async () => { await new Promise((r) => setTimeout(r, 30)); return reply(200, { choices: [{ message: { content: '{"verdict":"good","summary":"ok","issues":[]}' } }], usage: cost === null ? {} : { cost } }); };

test("ai judge: requests made at the same moment can't pass the monthly cap", async () => {
  const s = pressed({ cap: UNPRICED * 2.5, net: answered() });
  const ids = ["a", "b", "c", "d", "e"].map((i) => s.shot(i));
  const r = await Promise.allSettled(ids.map((id) => s.judge.judgeShot(id, { maxCost: 1 })));
  assert.equal(s.sent.length, 2); assert.equal(r.filter((x) => x.status === "fulfilled").length, 2);
  assert.ok(r.filter((x) => x.status === "rejected").every((x) => x.reason.status === 402 && x.reason.cap));
  const p = await s.judge.plan();
  assert.deepEqual(p.uncertain, { requests: 0, estimate: 0 }); assert.equal(p.capLeft, +(UNPRICED * 0.5).toFixed(5), "nothing is still held");
});

test("ai judge: no answer after sending is uncertain spend, held against the cap and kept through a restart", async () => {
  const lost = async () => { throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }); };
  const s = pressed({ cap: UNPRICED * 1.5, net: lost }), a = s.shot("a"), b = s.shot("b");
  await assert.rejects(s.judge.judgeShot(a, { maxCost: 1 }), /may still charge/);
  assert.deepEqual(s.ledger, [], "an estimate is never logged as money spent");
  assert.deepEqual((await s.judge.plan()).uncertain, { requests: 1, estimate: UNPRICED });
  await assert.rejects(s.judge.judgeShot(b, { maxCost: 1 }), /monthly spending cap/);
  s.intel.flush();
  const again = pressed({ cap: UNPRICED * 1.5, net: answered(), dir: s.dir });
  assert.deepEqual((await again.judge.plan()).uncertain, { requests: 1, estimate: UNPRICED });
  await assert.rejects(again.judge.judgeShot(b, { maxCost: 1 }), /monthly spending cap/);
  assert.equal(again.sent.length, 0);
});

test("ai judge: a refusal or an unsent request frees the money; a server error or a missing price does not", async () => {
  const cases = [
    [async () => reply(400, { error: { message: "bad request" } }), 0],
    [async () => { throw Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND" } }); }, 0],
    [async () => reply(502, { error: { message: "upstream" } }), 1],
    [answered(null), 1],
  ];
  for (const [net, held] of cases) {
    const s = pressed({ net }), id = s.shot("a");
    await s.judge.judgeShot(id, { maxCost: 1 }).catch(() => {});
    assert.equal((await s.judge.plan()).uncertain.requests, held);
    assert.deepEqual(s.ledger, []);
  }
});

test("ai judge: a saved answer belongs to its clip, model and rubric, and keeps actual and estimated cost apart", async () => {
  const s = pressed({ net: answered(0.004) });
  const first = await s.judge.judgeShot(s.shot("a", "same"), { maxCost: 1 });
  assert.deepEqual([first.ai.cost, first.ai.estimate, typeof first.ai.rubric], [0.004, UNPRICED, "string"]);
  assert.equal((await s.judge.judgeShot(s.shot("b", "same"), { maxCost: 0 })).charged, 0);
  s.settings.visionModel = "google/judge-b";
  assert.equal((await s.judge.judgeShot(s.shot("c", "same"), { maxCost: 1 })).charged, 0.004, "another model is another question");
  assert.deepEqual(s.sent, ["google/judge-a", "google/judge-b"]);
});
