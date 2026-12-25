// The Intelligence agent's learning loop (lib/intelligence/agent-learning.js): record, pair, learn, brief, prove, roll back.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createAgentLearning, isCorrection, kindOf } = require("../lib/intelligence/agent-learning");

const HOUR = 3600e3, DAY = 24 * HOUR;
function setup(answer, { embed = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "al-")); let t = Date.UTC(2026, 11, 20, 12);
  const asked = [];
  const L = createAgentLearning({ dir, now: () => t, embed, ask: async ({ messages }) => { asked.push(messages); return { text: JSON.stringify(answer(messages)), cost: 0.003 }; } });
  return { L, asked, at: (ms) => { t += ms; }, now: () => t, dir };
}
const LESSON = { lessons: [{ group: 1, type: "prompt", task: "clip", model: "kling", when: "a hand holds a bottle", do: "Say: all five fingers visible, holding the base.", why: "3 failed, the remakes with that line passed" }] };

test("failures, their fixes and the owner's corrections are recorded, with nothing secret kept", () => {
  const { L } = setup(() => ({}));
  const a = L.record({ agent: "UGC-Shots", task: "clip", model: "kling", ok: false, what: "six fingers on the hand at 2 s, key sk-abcdefghijklmnop" });
  assert.ok(!JSON.stringify(L.events()).includes("sk-abcdefghijklmnop"));
  assert.equal(L.lastFailure("ugc-shots", "clip").id, a);
  L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: true, fixOf: a, fix: "added: all five fingers visible" });
  assert.equal(L.events().find((e) => e.id === a).fix, "added: all five fingers visible", "the fix is kept with the failure");
  assert.equal(L.lastFailure("ugc-shots", "clip"), null, "a fixed failure is not paired twice");
  assert.ok(isCorrection("No, I said a 15 second ad") && isCorrection("you forgot the logo") && !isCorrection("make it explode"));
  assert.equal(kindOf("Six fingers at 2.5 s"), kindOf("six fingers at 4 s"), "numbers do not split one kind of failure");
});

test("a nightly lesson needs two failures, reaches the agent that made them, and is learnt once a day", async () => {
  const { L, asked, at } = setup(() => LESSON);
  L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: false, what: "six fingers at 2 s" });
  let r = await L.nightly();
  assert.equal(r.added, 0, "one failure is not a lesson");
  assert.equal(asked.length, 0, "nothing to study: no AI call");
  at(DAY);
  const f1 = L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: false, what: "six fingers at 1 s" });
  L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: false, what: "six fingers at 3 s" });
  L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: true, fixOf: f1, fix: "added: all five fingers visible" });
  r = await L.nightly();
  assert.equal(r.added, 1);
  assert.match(asked[0][1].content, /What fixed it: added: all five fingers visible/);
  assert.match(L.brief({ agent: "ugc-shots", task: "clip", model: "kling" }), /five fingers visible/);
  assert.equal(L.brief({ agent: "writer", task: "clip" }), "", "another agent does not get it");
  assert.equal(L.brief({ agent: "ugc-shots", task: "clip", model: "veo" }), "", "nor another model");
  assert.equal((await L.nightly()).skipped, "learnt today");
  assert.equal(L.version(), 1);
});

test("route lessons say which model to avoid; lessons that spend more or skip approval are never invented here", async () => {
  const { L, at } = setup(() => ({ lessons: [{ group: 1, type: "route", task: "explode", when: "product explosion", do: "Use another model.", avoidModel: "seedance" }, { group: 1, type: "bogus", do: "x" }] }));
  at(DAY); for (let i = 0; i < 2; i++) L.record({ agent: "effects", task: "explode", model: "seedance", ok: false, what: "the product melted" });
  await L.nightly();
  assert.deepEqual(L.avoid({ agent: "effects", task: "explode" }), ["seedance"]);
  assert.equal(L.lessons().length, 1, "an unknown type is dropped");
  assert.match(require("../lib/intelligence/agent-learning").LEARN, /Never write a lesson that spends more, skips the owner's approval/);
});

test("lessons are proven, retired when they change nothing, rolled back when worse, and every version can be undone", async () => {
  const { L, at } = setup(() => LESSON);
  const run = (n, failed) => { for (let i = 0; i < n; i++) L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: i >= failed, what: "six fingers" }); };
  at(DAY); run(4, 3);
  await L.nightly();
  const id = L.lessons()[0].id;
  at(HOUR); run(10, 1);               // 75% failures before, 10% after
  L.prove();
  assert.equal(L.lessons()[0].proven, true);
  assert.equal(L.lessons()[0].status, "active");
  assert.match(JSON.stringify(L.morning(Date.now() + 10 * DAY)), /"better":\[\]|/);
  L.decide(id, "retire");
  assert.equal(L.lessons()[0].status, "retired");
  assert.equal(L.brief({ agent: "ugc-shots", task: "clip", model: "kling" }), "");
  L.rollback(1);
  assert.equal(L.lessons()[0].status, "active", "version 1 had it active");
});

test("a lesson that makes things worse is rolled back; one that changes nothing is retired", async () => {
  for (const [after, failedAfter, status] of [[8, 8, "rolledback"], [12, 3, "retired"]]) {
    const { L, at } = setup(() => LESSON);
    const run = (n, failed) => { for (let i = 0; i < n; i++) L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: i >= failed, what: "six fingers" }); };
    at(DAY); run(8, 2); // 25% before, two failures to learn from
    await L.nightly();
    at(HOUR); run(after, failedAfter);
    L.prove();
    assert.equal(L.lessons()[0].status, status);
    assert.equal(L.brief({ agent: "ugc-shots", task: "clip", model: "kling" }), "");
    assert.equal(L.version(), 2, "the change is a new version");
  }
});

test("bugs: a server error seen twice is a report for the developer, never a lesson", async () => {
  const { L, asked, at, now } = setup(() => LESSON);
  at(DAY);
  L.record({ agent: "server", task: "/api/ad/run", ok: false, what: "Cannot read properties of undefined (reading 'shots')" });
  L.record({ agent: "server", task: "/api/ad/run", ok: false, what: "Cannot read properties of undefined (reading 'shots')" });
  await L.nightly();
  assert.equal(asked.length, 0, "server errors are not sent to the AI");
  assert.equal(L.bugs()[0].count, 2);
  assert.equal(L.morning(now() + HOUR) /* the test's own clock, not today's date */.bugs.length, 1);
});

test("with embeddings, failures in different words are one kind, and the closest lessons are briefed first", async () => {
  const meaning = (t) => (/finger|hand/i.test(t) ? [1, 0, 0] : /label|logo/i.test(t) ? [0, 1, 0] : [0, 0, 1]);
  let calls = 0;
  const { L, asked, at } = setup((m) => ({ lessons: [{ group: 1, type: "prompt", task: "clip", when: "hands", do: "Show all five fingers." }] }), { embed: async (xs) => { calls++; return xs.map(meaning); } });
  at(DAY);
  L.record({ agent: "ugc-shots", task: "clip", ok: false, what: "six fingers on the left hand" });
  L.record({ agent: "ugc-shots", task: "clip", ok: false, what: "an extra finger appears while she holds it" });
  const r = await L.nightly();
  assert.equal(r.added, 1, "two wordings, one kind of failure");
  assert.match(asked[0][1].content, /2 failures/);
  const before = calls; await L.nightly({ force: true }); assert.ok(calls <= before + 1, "texts are embedded once and kept");
});

test("Core's question finds past failures and lessons", async () => {
  const { L, at } = setup(() => LESSON);
  at(DAY); L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: false, what: "six fingers holding the bottle" }); L.record({ agent: "ugc-shots", task: "clip", model: "kling", ok: false, what: "six fingers holding the bottle" });
  await L.nightly();
  const a = L.answer("will kling get the fingers right holding a bottle?");
  assert.ok(a.lessons.length && a.past_failures.length);
  assert.equal(L.answer("weather in paris").note, "Nothing like this has failed before.");
});

test("stats compare each agent's week with the week before, for the Intelligence page", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "al-st-"));
  let t = Date.parse("2026-12-20T12:00:00Z");
  const L = createAgentLearning({ dir, ask: async () => "{}", now: () => t });
  L.record({ agent: "writer", task: "ugc script", ok: false, what: "not readable JSON" });
  L.record({ agent: "writer", task: "ugc script", ok: false, what: "not readable JSON" });
  t += 8 * DAY; // a new week
  L.record({ agent: "writer", task: "ugc script", ok: true });
  L.record({ agent: "writer", task: "ugc script", ok: false, what: "not readable JSON" });
  L.record({ agent: "server", task: "GET /api/x", ok: false, what: "500" });
  const s = L.stats(), w = s.agents.find((a) => a.agent === "writer");
  assert.deepEqual([w.week.success, w.prev.success], [50, 0]);
  assert.equal(s.week.failures, 1, "server errors are bugs, not agent mistakes");
  assert.ok(!s.agents.some((a) => a.agent === "server"));
  assert.ok(s.agents.some((a) => a.agent === "core" && a.week.success === null), "an idle agent still has a point on the radar");
});

test("studying on demand: the plan says what waits before anything is spent, and the owner's cost ceiling stops the study", async () => {
  const { L, asked, at } = setup(() => LESSON);
  assert.deepEqual(await L.plan(), { groups: 0, agents: 0, est: 0, ai: true }, "nothing waiting: nothing to pay");
  for (const agent of ["ugc-shots", "video", "core"]) for (let i = 0; i < 2; i++) L.record({ agent, task: "clip", model: "kling", ok: false, what: `${agent} went wrong ${i}` });
  const p = await L.plan();
  assert.equal(p.groups, 3); assert.equal(p.agents, 3); assert.ok(p.est > 0 && p.est <= 0.05, "a few cents");
  assert.equal(asked.length, 0, "reading the plan asks no AI");
  const r = await L.learn({ force: true, maxCost: 0.003 }); // each call costs 0.003 in this test: the second agent is never asked
  assert.equal(asked.length, 1, "stopped at the ceiling");
  assert.ok(r.cost <= 0.0031);
});
