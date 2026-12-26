// CORE's mind: the soul and skills in agent/ reach every brief, picked by agent, task and the words of the request.
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { createMind, parseSkill } = require("../lib/core-mind");

const mind = createMind({ dir: path.join(__dirname, "..", "agent") });

test("the soul is CORE and names Nova as its chat voice", () => {
  const s = mind.soul();
  assert.match(s, /^# SOUL.md — CORE/);
  assert.match(s, /Nova/);
  assert.match(s, /never Indian names/);
});

test("every skill file has a name, agents and rules", () => {
  const all = mind.skills();
  assert.ok(all.length >= 39, "the governed skills, the VD0 craft skills and the playbooks ship with the app");
  for (const s of all) { assert.ok(s.name && s.description, s.name); assert.ok(s.agents.length, s.name); assert.ok(s.rules.length, s.name + " has rules"); }
});

test("parseSkill reads frontmatter and sections", () => {
  const s = parseSkill("---\nname: x\ndescription: d\nagents: a, B\ntriggers: one,two\n---\n## Rules\n- r1\n## Guidance\n- g1\n- g2\n");
  assert.deepStrictEqual([s.name, s.agents, s.triggers, s.rules, s.guidance], ["x", ["a", "b"], ["one", "two"], ["r1"], ["g1", "g2"]]);
});

test("a UGC shot gets the short ad-shot rules only", () => {
  const t = mind.skillsFor({ agent: "ugc-shots", task: "closeup" }, { mode: "rules" });
  assert.match(t, /^HOW TO DO IT WELL: /);
  assert.match(t, /One unhurried action/);
  assert.ok(t.length <= 600);
  assert.doesNotMatch(t, /Guidance|\[ugc/);
});

test("a chat message picks only the skills it is about", () => {
  const ad = mind.pick({ agent: "core", text: "make an ad for this cleanser" }).map((s) => s.name);
  assert.ok(ad.includes("ugc-ad-shots") || ad.includes("ugc-ad-script"), ad.join());
  assert.deepStrictEqual(mind.pick({ agent: "core", text: "hi there, thanks!" }), []);
  const money = mind.pick({ agent: "core", text: "how much will this film cost in credits?" }).map((s) => s.name);
  assert.ok(money.includes("film-money"), money.join());
});

test("a team agent only gets skills meant for its role", () => {
  for (const s of mind.pick({ agent: "publisher", text: "post it to youtube with hashtags" })) assert.ok(s.agents.includes("publisher"));
  assert.deepStrictEqual(mind.pick({ agent: "database", text: "post it to youtube" }), []);
});

test("wrap adds skills before the lessons and keeps the same object", async () => {
  const learning = { brief: () => "LEARNT: lesson", briefFor: async () => "LEARNT: lesson", requestLine: async () => "lesson line" };
  const out = createMind({ dir: path.join(__dirname, "..", "agent") }).wrap(learning);
  assert.strictEqual(out, learning);
  const b = learning.brief({ agent: "ugc-shots", task: "talking_head" });
  assert.ok(b.indexOf("HOW TO DO IT WELL") === 0 && b.endsWith("LEARNT: lesson"));
  const f = await learning.briefFor({ agent: "writer", task: "ugc script", text: "face wash ad" });
  assert.match(f, /^CORE SKILLS/); assert.match(f, /ugc-ad-script/);
  const r = await learning.requestLine({ agent: "video", task: "story", text: "a slow shot" });
  assert.ok(r.length < 420 && r.endsWith("lesson line"), r);
  assert.strictEqual(createMind().wrap(learning), learning, "wrapping twice does nothing");
  assert.strictEqual(learning.brief({ agent: "nobody" }), "LEARNT: lesson");
});

test("a missing agent folder gives no soul and no skills, never an error", () => {
  const m = createMind({ dir: path.join(__dirname, "no-such-folder") });
  assert.strictEqual(m.soul(), ""); assert.strictEqual(m.skillsFor({ agent: "core", text: "ad" }), "");
});

test("model knowledge joins the brief once a model has enough judged shots", async () => {
  const { modelLine } = require("../lib/core-mind");
  const perf = { "x/wan-3": { judged: 6, successRate: 0.5, motion: { problems: 0 }, consistency: { problems: 3 } }, "x/new": { judged: 1, successRate: 1 } };
  assert.match(modelLine("x/wan-3", perf), /wan-3\): 6 judged shots here, 50% good; 3 where a face, outfit or place changed\. Keep faces/);
  assert.strictEqual(modelLine("x/new", perf), "", "too few judged shots says nothing");
  const learning = { brief: () => "", briefFor: async () => "", requestLine: async () => "" };
  createMind({ dir: path.join(__dirname, "..", "agent"), models: () => perf }).wrap(learning);
  assert.match(learning.brief({ agent: "ugc-shots", task: "closeup", model: "x/wan-3" }), /WHAT CORE KNOWS ABOUT THIS MODEL/);
  const line = await learning.requestLine({ agent: "video", task: "story", model: "x/wan-3" });
  assert.match(line, /Keep faces, clothes and the place exactly/); assert.doesNotMatch(line, /WHAT CORE KNOWS/);
});

test("every agent works under one constitution: SOUL, AGENTS, SKILLS, then its own AGENT.md", () => {
  const nova = mind.constitution("core"), dir = mind.constitution("director"), writer = mind.constitution("writer");
  for (const c of [nova, dir, writer]) { assert.match(c, /^# SOUL\.md — CORE/); assert.match(c, /# AGENTS\.md — VD0 Agent Governance/); assert.match(c, /# SKILLS\.md/); }
  assert.match(nova, /# Nova \(governed by CORE\)/); assert.match(dir, /# Director \(governed by CORE\)/);
  assert.doesNotMatch(writer, /governed by CORE\)\n/); // no AGENT.md of its own, only the shared foundation
  assert.match(mind.version(), /^[0-9a-f]{8}$/);
  assert.deepStrictEqual(mind.summary().governed.slice(0, 3).sort(), ["director", "nova", "orchestrator"]);
  for (const n of ["strategic-reasoning", "deep-research", "knowledge-retrieval", "continuous-learning", "creative-direction", "storytelling", "film-direction", "visual-consistency", "social-platform-intelligence", "audience-psychology", "trend-intelligence", "competitor-analysis", "product-intelligence", "ugc-advertising", "conversion-strategy", "workflow-orchestration", "model-selection", "production-engineering", "quality-evaluation", "user-personalisation"])
    assert.ok(mind.skills().some((s) => s.name === n), n + " is in the library");
});
