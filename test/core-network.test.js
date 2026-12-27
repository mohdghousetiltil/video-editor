const test = require("node:test");
const assert = require("node:assert");
const { buildNetwork, bestSkill, domainsOf } = require("../lib/intelligence/network");

const skills = [
  { name: "ugc-ad-shots", tasks: ["ugc"], triggers: ["product", "shot", "ugc"], agents: ["director"] },
  { name: "model-selection", tasks: [], triggers: ["model", "cheaper", "price"], agents: ["director"] },
  { name: "storytelling", tasks: ["story"], triggers: ["story", "scene"], agents: ["orchestrator"] },
];
const registry = "## Registry\n- Execution: model-selection, workflow-orchestration\n- Creative production: storytelling\n";

test("registry lines and the craft map give each skill a domain", () => {
  const d = domainsOf(registry);
  assert.equal(d["model-selection"], "execution");
  assert.equal(d.storytelling, "creative");
  assert.equal(d["ugc-ad-shots"], "commercial");
});

test("a piece of knowledge goes to the skill it is about, or none", () => {
  assert.equal(bestSkill({ text: "the product shot shows the pump", agent: "ugc-shots" }, skills).name, "ugc-ad-shots");
  assert.equal(bestSkill({ text: "anything", skill: "storytelling" }, skills).name, "storytelling");
  assert.equal(bestSkill({ text: "nothing in common here" }, skills), null);
});

test("lessons, findings and developed skills become a network with meaningful links and real counts", () => {
  const now = Date.now();
  const net = buildNetwork({
    skills, registry, now,
    governed: ["nova", "director", "orchestrator"],
    agents: [{ agent: "ugc-shots", week: { attempts: 4, failures: 1, success: 75 } }],
    lessons: [
      { id: "l1", agent: "ugc-shots", status: "active", proven: true, do: "Show the product shot pump moment", when: "a product shot", created: now - 1000, evidence: ["e1"], before: { rate: 0.5 }, after: { rate: 0.1, n: 6 } },
      { id: "l2", agent: "writer", status: "retired", do: "Old story scene rule", created: now - 5000, evidence: [] },
    ],
    events: [{ id: "e1", what: "the pump was never shown", t: now - 2000 }],
    findings: [
      { id: "cf1", at: now - 3000, category: "model", text: "Kling is cheaper per model second", evidence: "price list | two runs", agents: ["core", "director"], seen: 2, outcome: "validated", decided: now - 100, result: { kind: "skill", name: "model-selection" } },
      { id: "cf2", at: now - 4000, category: "research", text: "Viewers skip long intros", agents: ["core"], status: "open" },
    ],
    devSkills: [{ name: "model-selection", status: "testing", version: 2, agents: ["director"], created: now - 50 }],
  });
  const by = new Map(net.nodes.map((n) => [n.id, n]));
  assert.ok(by.get("core"));
  assert.equal(by.get("a:nova").type, "agent"); // the chat agent "core" is Nova
  assert.equal(by.get("k:l1").status, "validated");
  assert.equal(by.get("k:l2").status, "dropped");
  assert.equal(by.get("k:cf1").status, "validated");
  assert.equal(by.get("k:cf2").status, "open");
  assert.equal(by.get("k:l1").skill, "ugc-ad-shots");
  assert.equal(by.get("k:cf1").domain, "execution");
  assert.equal(by.get("s:model-selection").status, "testing");
  const has = (a, b, kind) => net.edges.some((e) => e.a === a && e.b === b && e.kind === kind);
  assert.ok(has("a:director", "k:l1", "learnt")); // UGC clips is a job, not an agent: its lessons belong to the Director who makes them
  assert.ok(!by.get("a:ugc-shots") && by.get("k:l1").job === "UGC clips");
  assert.deepEqual([...by.values()].filter((n) => n.type === "agent").map((n) => n.agent).sort(), ["director", "nova", "orchestrator", "researcher", "reviewer", "writer"]); // only the real team
  assert.ok(has("a:nova", "k:cf1", "reported") && has("a:director", "k:cf1", "reported"));
  assert.ok(has("k:l1", "s:ugc-ad-shots", "informs"));
  assert.ok(has("core", "s:model-selection", "improved"));
  assert.ok(has("e:e1", "k:l1", "evidence"));
  assert.ok(has("d:commercial", "core", "feeds"));
  assert.ok(has("d:marketing", "core", "gap"));
  assert.deepEqual({ k: net.counts.knowledge, v: net.counts.validated, a: net.counts.awaiting, i: net.counts.improved, c: net.counts.corroborated },
    { k: 4, v: 2, a: 1, i: 1, c: 1 });
  assert.equal(by.get("d:marketing").gap, "no evidence yet");
  assert.ok(net.activity.length >= 5);
  assert.ok(net.activity.every((x, i, a) => i === 0 || a[i - 1].at >= x.at), "newest first");
  for (const e of net.edges) assert.ok(by.has(e.a) && by.has(e.b), "every link joins two real nodes");
});

test("an empty app gives an empty network, not an error", () => {
  const net = buildNetwork({});
  assert.equal(net.counts.knowledge, 0);
  assert.equal(net.counts.gaps, 6);
});
