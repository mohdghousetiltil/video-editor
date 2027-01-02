// The text and vision model router (lib/intelligence/text-router.js): each job gets the model it needs, inside the budget, learning
// from results, with the owner's choice first and no switch after a safety refusal.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createTextRouter, JOBS, isRefusal, canMoveOn } = require("../lib/intelligence/text-router");

test("scripts and concepts get a strong creative writer; summaries and plans get cheap ones", () => {
  const r = createTextRouter();
  assert.match(r.pick("script").model, /claude-sonnet/);
  assert.match(r.pick("concept").model, /claude-sonnet/);
  assert.equal(r.pick("summary").model, "nvidia/nemotron-3.5-lightning");
  assert.equal(r.pick("plan").model, "openai/gpt-5.6-luna-pro");
  assert.ok(r.pick("script").estimate > r.pick("summary").estimate * 10, "a script costs more, because it needs more");
  assert.notEqual(r.pick("script").model, "nvidia/nemotron-3-super-120b-a12b", "never the default cheap model for the scripts");
  assert.equal(r.pick("script").basis, "unverified", "a starting score is never shown as a measurement");
});

test("vision jobs only pick models that see pictures", () => {
  const r = createTextRouter();
  for (const job of Object.keys(JOBS).filter((j) => JOBS[j].vision)) {
    const p = r.pick(job);
    assert.ok(!/nemotron-3-super-120b|lightning/.test(p.model), `${job}: ${p.model}`);
  }
});

test("a tight budget steps down, and says why", () => {
  const r = createTextRouter();
  const full = r.pick("script");
  const tight = r.pick("script", { budgetLeft: 0.05 });
  assert.notEqual(tight.model, full.model);
  assert.ok(tight.estimate <= 0.25 * 0.05 + 1e-9 || tight.estimate < full.estimate);
  assert.match(tight.why, /budget/);
});

test("the owner's choice wins", () => {
  const r = createTextRouter();
  const p = r.pick("script", { prefer: "meta/muse-ember" });
  assert.equal(p.model, "meta/muse-ember");
  assert.match(p.why, /your choice/);
});

test("measured results move the pick once there are enough of them, and real costs replace the estimate", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tr-")), "jobs.json");
  const r = createTextRouter({ file });
  for (let k = 0; k < 8; k++) r.record("script", "anthropic/claude-sonnet-5.6", { ok: false, cost: 0.05 });
  for (let k = 0; k < 8; k++) r.record("script", "anthropic/claude-sonnet-5.5", { ok: true, cost: 0.04 });
  const p = r.pick("script");
  assert.equal(p.model, "anthropic/claude-sonnet-5.5", "the writer whose scripts were usable wins");
  assert.equal(p.basis, "measured");
  assert.equal(r.estimate("script", "anthropic/claude-sonnet-5.5"), 0.04);
  // kept on disk
  const again = createTextRouter({ file });
  assert.equal(again.stats("script", "anthropic/claude-sonnet-5.5").n, 8);
});

test("a safety refusal never moves to another model; an outage or a timeout may", () => {
  assert.equal(isRefusal(new Error("Request blocked by content policy")), true);
  assert.equal(isRefusal({ finish_reason: "content_filter" }), true);
  assert.equal(canMoveOn(Object.assign(new Error("The model refused: safety"), { status: 400 })), false);
  assert.equal(canMoveOn(Object.assign(new Error("Upstream error"), { status: 503 })), true);
  assert.equal(canMoveOn(Object.assign(new Error("The operation was aborted due to timeout"), {})), true);
  assert.equal(canMoveOn(Object.assign(new Error("bad request"), { status: 400 })), false);
});

test("a call tries the pick, moves on only after an outage or an empty answer, and stops at a refusal", async () => {
  const r = createTextRouter();
  const tried = [];
  // the first model is down, the second answers empty, the third writes
  const out = await r.call("script", async (m) => { tried.push(m); if (tried.length === 1) throw Object.assign(new Error("Upstream error"), { status: 503 }); return { text: tried.length === 2 ? "" : "{\"scripts\":[]}", cost: 0.01 }; });
  assert.equal(tried.length, 3);
  assert.equal(out.model, tried[2]);
  assert.equal(r.stats("script", tried[1]).n, 1, "the empty answer counts against that model");
  // a refusal: no second model is tried
  const seen = [];
  await assert.rejects(r.call("script", async (m) => { seen.push(m); throw Object.assign(new Error("Request blocked by content policy"), { status: 400 }); }), /content policy/);
  assert.equal(seen.length, 1);
  const seen2 = [];
  await assert.rejects(r.call("script", async (m) => { seen2.push(m); return { text: "", finish_reason: "content_filter" }; }), (e) => e.refused === true);
  assert.equal(seen2.length, 1);
});

test("the studio writer, concepts and research name their jobs", () => {
  const src = fs.readFileSync(path.join(__dirname, "../lib/ugc/service.js"), "utf8");
  assert.match(src, /deps\.ask\(\{ messages, job: "script" \}\)/);
  assert.match(src, /deps\.ask\(\{ messages, job: "concept" \}\)/);
  assert.match(fs.readFileSync(path.join(__dirname, "../lib/ugc/research.js"), "utf8"), /job: "research"/);
  assert.match(fs.readFileSync(path.join(__dirname, "../lib/ugc/wiring.js"), "utf8"), /textRouter\.call\(job/);
});

test("every job lists only priced models, and the table explains each pick", () => {
  const r = createTextRouter();
  const t = r.table();
  assert.equal(t.length, Object.keys(JOBS).length);
  for (const row of t) { assert.ok(row.estimate > 0, row.job); assert.ok(row.why.length > 10, row.job); }
});
