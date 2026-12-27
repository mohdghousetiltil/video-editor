// The Orchestrator making a whole film inside one budget, a shot going to another model, and a scheduled film with the
// Director on. No network and no AI: the app's own endpoints are played by a fake fetch.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createBgRun } = require("../lib/bgrun");
const { createFilms } = require("../lib/film-record");
const { createProducer } = require("../lib/film-producer");
const { alternative } = require("../lib/director");

const reply = (status, j) => ({ ok: status < 300, status, json: async () => structuredClone(j) });
const until = async (f) => { for (let i = 0; i < 800; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 5)); } throw new Error("timed out"); };
const KEEP = { verdict: "keep", score: 8, summary: "Good", issues: [], fix: "", cost: 0.004 };
const REDO = { verdict: "remake", score: 3, summary: "The lamp stays dark", issues: [{ category: "wrong-action", severity: "fail", reason: "lamp dark" }], fix: "The lamp lights up.", cost: 0.004 };

function world({ shots = 3, price = 0.1, still = 0.06, verdicts = {}, fail = {}, director = {}, stillFails = false, swap, balance = 500, slowPlan } = {}) {
  const calls = [], dir = fs.mkdtempSync(path.join(os.tmpdir(), "prod-")), prices = {}; let n = 0, pic = 0, spent = 0;
  const fetchImpl = async (url, o) => {
    const p = url.replace("http://x", ""), body = o.body ? JSON.parse(o.body) : null; calls.push({ p, body, h: o.headers }); let m;
    if (p === "/api/plan") { if (slowPlan) await slowPlan; return reply(200, { title: "The lamp", bible: "Emma, red coat", narratorVoice: "george", states: [], scenes: Array.from({ length: shots }, (_, i) => ({ title: "S" + i, prompt: "shot " + i, seconds: 5, narration: i ? "She walked." : "", lines: i ? [] : [{ who: "Emma", text: "Hello there." }] })) }); }
    if (p === "/api/director") return reply(200, { cost: { total: +(shots * price + still).toFixed(4), still }, plan: { pictureFirst: true, resolution: "720p", scenes: Array.from({ length: shots }, () => ({ model: "a/one", duration: 5, cost: price })) }, ...director });
    if (p === "/api/cast") { spent += 0.02; return reply(200, { id: "c1", cost: 0.02 }); }
    if (p === "/api/still") { if (stillFails) return reply(502, { error: "no picture" }); spent += 0.02; return reply(200, { id: "s" + String(++pic).padStart(16, "0"), cost: 0.02 }); }
    if (p === "/api/generate") { const id = "job" + ++n; prices[id] = body.model === "b/two" ? 0.2 : price; if (!fail[id]) spent += prices[id]; return reply(200, { id }); }
    if ((m = p.match(/^\/api\/jobs\/(\w+)$/))) return reply(200, fail[m[1]] ? { status: "failed", error: fail[m[1]] } : { status: "completed", cost: prices[m[1]] });
    if (p === "/api/film/check") { spent += 0.004; return reply(200, typeof verdicts === "function" ? verdicts(body) : verdicts[body.job] || KEEP); }
    if (p === "/api/film/rewrite") { spent += 0.002; return reply(200, { prompt: "A simpler staging of the same shot, seen plainly.", cost: 0.002 }); }
    if (p === "/api/stitch") return reply(202, { id: "st1" });
    if (p === "/api/stitch/st1") return reply(200, { status: "completed", url: "/api/final/st1" });
    return reply(404, { error: "nope " + p });
  };
  const films = createFilms({ file: path.join(dir, "films.json") }), told = [], checked = [];
  const runner = createBgRun({ file: path.join(dir, "runs.json"), films, swap, base: () => "http://x", fetchImpl, pollMs: 3, stitchPollMs: 3 });
  const make = () => createProducer({ file: path.join(dir, "jobs.json"), base: () => "http://x", runner, fetchImpl, pollMs: 5, balance: async () => balance, check: async (id) => { checked.push(id); return { ok: true }; }, notify: async (w, x) => { told.push(x); } });
  const prod = make(), keep = setInterval(() => {}, 1000);
  return { prod, make, films, runner, calls, told, checked, dir, spent: () => +spent.toFixed(4), of: (p) => calls.filter((c) => c.p === p), done: () => clearInterval(keep),
    film: async (b = {}) => { const j = await prod.start({ script: "A lamp story", seconds: 15, credits: 100, key: "tap-0001", ...b }, { who: "owner", headers: { cookie: "c=1", "x-other": "no" } }); await until(() => !["planning", "filming"].includes(prod.get(j.id, "owner").status)); return prod.get(j.id, "owner"); } };
}
const two = { swap: async (body, { tried, max }) => (body.model === "b/two" || tried.includes("b/two") || max < 0.2 ? null : { model: "b/two", name: "Two", duration: 6, resolution: "720p", price: 0.2 }) };

test("one tap makes the whole film: shots, pictures, models, clips, checks, join, last check", async () => {
  const w = world(), f = await w.film(); w.done();
  assert.equal(f.status, "done"); assert.equal(f.url, "/api/final/st1"); assert.match(f.note, /checked 3 of 3 shots/);
  assert.deepEqual(w.checked, ["story-st1"]);
  assert.ok(w.of("/api/generate").every((c) => /^s\d{16}$/.test(c.body.still_id))); assert.ok(w.of("/api/still").every((c) => c.body.cast === "c1"));
  const st = w.of("/api/stitch")[0].body; assert.deepEqual(st.narration.lines, ["Hello there.", "She walked.", "She walked."]); assert.equal(st.narration.voice, "george");
  assert.equal(w.of("/api/plan")[0].h.cookie, "c=1"); assert.equal(w.of("/api/plan")[0].h["x-other"], undefined);
  assert.equal(w.films.get("owner", f.id).status, "done"); assert.equal(w.prod.get(f.id, "guest"), null);
});

test.skip("the budget covers everything, even when the Director wants every shot again [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  for (const credits of [50, 70, 100]) {
    const w = world({ ...two, verdicts: () => REDO }), f = await w.film({ credits }); w.done();
    assert.equal(f.status, "done"); assert.ok(w.spent() <= credits / 100, `${w.spent()} of ${credits / 100}`);
    if (credits === 100) assert.ok(f.director.remakes > 0);
  }
});

test("a plan over the budget, or a balance below it, makes nothing", async () => {
  const a = world({ price: 0.4 }), f = await a.film(); a.done();
  assert.equal(f.status, "failed"); assert.match(f.error, /too close to your 100 limit/); assert.equal(a.of("/api/generate").length + a.of("/api/still").length + a.of("/api/cast").length, 0); assert.equal(a.told.length, 1);
  const b = world({ balance: 40 }), g = await b.film(); b.done(); assert.match(g.error, /Only 40 credits/); assert.equal(b.calls.length, 0);
});

test("the same tap twice makes one film, and a picture that can't be drawn does not stop it", async () => {
  const w = world({ stillFails: true }), [x, y] = await Promise.all([w.film(), w.film()]); w.done();
  assert.equal(x.id, y.id); assert.equal(w.of("/api/plan").length, 1); assert.equal(x.status, "done"); assert.ok(w.of("/api/generate").every((c) => !c.body.still_id));
});

test("Stop while it is planned films nothing; a restart while it is planned says so", async () => {
  let go; const w = world({ slowPlan: new Promise((r) => { go = r; }) });
  const j = await w.prod.start({ script: "x", seconds: 15, credits: 100 }, { who: "owner" });
  await until(() => w.of("/api/plan").length); const again = w.make().get(j.id, "owner");
  assert.equal(again.status, "failed"); assert.match(again.error, /restarted/);
  await w.prod.stop(j.id, "owner"); go(); await until(() => w.prod.get(j.id, "owner").status === "stopped"); w.done();
  assert.equal(w.of("/api/generate").length, 0); assert.equal(w.of("/api/still").length, 0);
  await assert.rejects(w.prod.start({ script: "x", credits: 5 }, { who: "owner" }), /between 20/); await assert.rejects(w.prod.start({ script: " ", credits: 50 }, { who: "owner" }), /no script/);
});

test.skip("a shot that fails twice is staged more simply and goes to another model [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  const w = world({ shots: 1, ...two, verdicts: (b) => (b.job === "job3" ? KEEP : REDO) }), f = await w.film({ credits: 200 }); w.done();
  assert.deepEqual(w.of("/api/generate").map((c) => [c.body.model, c.body.duration]), [["a/one", 5], ["a/one", 5], ["b/two", 6]]);
  assert.match(w.of("/api/generate")[2].body.prompt, /simpler staging/); assert.deepEqual(w.of("/api/stitch")[0].body.ids, ["job3"]);
  assert.equal(f.director.switches, 1); const r = [...w.runner.runs.values()][0]; assert.equal(r.scenes[0].report.model, "Two");
  assert.deepEqual(w.films.get("owner", f.id).shots[0].takes.map((t) => t.model), ["a/one", "a/one", "b/two"]);
});

test("a scene the first model can't make goes to another one, but not one that was refused", async () => {
  const a = world({ shots: 2, ...two, fail: { job1: "internal model error" } }), f = await a.film({ credits: 150 }); a.done();
  assert.equal(f.status, "done"); assert.equal(a.of("/api/generate").length, 3); assert.equal(a.of("/api/generate")[2].body.model, "b/two"); assert.equal(f.director.switches, 1);
  const b = world({ shots: 2, ...two, fail: { job1: "Blocked by the safety policy" } }), g = await b.film({ credits: 150 }); b.done();
  assert.equal(g.status, "failed"); assert.equal(b.of("/api/generate").length, 2); assert.equal(b.of("/api/stitch").length, 0);
});

test("the other model can do the same job, for the money, and is no worse", () => {
  const m = (id, q, rate, x = {}) => ({ id, name: id, q, res: ["720p"], durs: [4, 6, 8], asp: ["9:16"], price: { "720p": [rate, rate] }, tags: [], audio: true, frames: ["first_frame"], ...x });
  const cat = Object.fromEntries([m("a/one", 7, 0.05), m("b/best", 9, 0.2), m("c/ok", 8, 0.1), m("d/weak", 5, 0.02), m("e/words", 10, 0.05, { frames: [] }), m("f/loud", 10, 0.05, { audio: "always" })].map((x) => [x.id, x]));
  const body = { model: "a/one", prompt: "a lamp", duration: 5, resolution: "720p", aspect_ratio: "9:16", still_id: "s1" };
  assert.deepEqual(alternative(cat, body, { max: 5 }), { model: "b/best", name: "b/best", duration: 6, resolution: "720p", price: 1.32 });
  assert.equal(alternative(cat, body, { max: 0.7 }).model, "c/ok"); assert.equal(alternative(cat, body, { max: 0.3 }), null, "a weaker one is never used for a remake");
  assert.equal(alternative(cat, body, { max: 0.3, remake: false }).model, "d/weak"); assert.equal(alternative(cat, body, { max: 5, tried: ["b/best", "c/ok"] }), null);
  assert.equal(alternative(cat, { ...body, speech: true }, {}), null);
});

test("drawing a character sheet reaches the Story route with its body unread", async () => {
  let read = 0; const handle = require("../routes/castrefs")({ send() {}, readBody: async () => { read++; return {}; }, store: {} });
  assert.equal(await handle({ method: "POST" }, {}, new URL("http://x/api/cast")), false); assert.equal(read, 0);
});

test("a limit that would stop the film half way stops it before anything is paid", () => {
  const { tooTight } = require("../lib/film-producer");
  assert.match(tooTight({ name: "daily video limit", usd: 0.7 }, 100), /daily video limit leaves 70 credits/); assert.equal(tooTight({ name: "x", usd: 1 }, 100), null); assert.equal(tooTight(null, 100), null);
});
