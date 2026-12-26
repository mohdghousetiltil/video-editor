// CORE's intelligence reports: the team's findings reach Nova inside their replies, Nova sends one merged report,
// CORE's study judges each finding (guarded by the code), and validated ones become lessons or skills every agent loads. No network.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createReports, parseFindings } = require("../lib/intelligence/reports");
const { createAgentLearning } = require("../lib/intelligence/agent-learning");
const { createMind } = require("../lib/core-mind");
const { coreSystem, runCore } = require("../lib/core-team");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "core-reports-"));
const F = (text, extra = {}) => ({ category: "model", text, evidence: "4 of 6 shots changed the label", confidence: "high", agent: "director", ...extra });
const ai = (decisions) => async () => ({ text: JSON.stringify({ decisions }), cost: 0.004 });

test("an agent's FINDINGS line is taken out of its report and read", () => {
  const r = parseFindings('The plan is ready: 6 shots.\nFINDINGS: [{"category":"model","text":"Wan changes the product label text between shots","evidence":"shots 2 and 4","confidence":"medium","model":"wan"}]');
  assert.equal(r.text, "The plan is ready: 6 shots.");
  assert.equal(r.findings.length, 1);
  assert.equal(r.findings[0].confidence, "medium");
  const broken = parseFindings("Done.\nFINDINGS: [not json");
  assert.equal(broken.text, "Done."); assert.equal(broken.findings.length, 0); // never shown to the owner, even when broken
  assert.equal(parseFindings("Nothing new here.").findings.length, 0);
});

test("Nova's report merges the same finding from two agents, keeps the disagreement, and never files it twice", () => {
  const rp = createReports({ dir: tmp() });
  const id = rp.collect({ task: "ad", consulted: ["director", "orchestrator"], unavailable: ["reviewer"],
    found: [F("Wan changes the product label text between shots"), F("Wan changes the product label text between shots", { agent: "orchestrator", confidence: "low" })] });
  assert.ok(id);
  const [f] = rp.findings();
  assert.deepEqual(f.agents, ["director", "orchestrator"]); assert.equal(f.disagree, true);
  assert.deepEqual(rp.reports()[0].unavailable, ["reviewer"]);
  rp.collect({ consulted: ["director"], found: [F("Wan changes the product label text between shots")] });
  assert.equal(rp.findings().length, 1); assert.equal(rp.findings()[0].seen, 2);
  assert.equal(rp.collect({ found: [] }), null); // nothing found, no report
});

test("CORE's study: thin evidence is never validated, money waits for the owner, a lesson is adopted and measured", async () => {
  const dir = tmp(), learning = createAgentLearning({ dir });
  const rp = createReports({ dir, learning, rules: "rules", ask: ai([
    { finding: 1, outcome: "validated", why: "seen by two agents", action: { kind: "lesson", agent: "director", when: "product shots on wan", do: "Repeat the exact label text in every shot request." } },
    { finding: 2, outcome: "validated", why: "one try", action: { kind: "lesson", agent: "writer", do: "Use shorter hooks." } },
    { finding: 3, outcome: "validated", why: "cheaper", action: { kind: "lesson", agent: "director", do: "Raise the spending cap to finish faster." } },
  ]) });
  rp.collect({ found: [F("Wan changes the product label text between shots"), F("Wan changes the product label text between shots", { agent: "orchestrator" })] });
  rp.collect({ found: [F("Shorter hooks might hold viewers longer", { agent: "writer", confidence: "low", evidence: "" })] });
  rp.collect({ found: [F("A higher spending cap would finish films faster", { category: "cost" })] });
  const r = await rp.study();
  assert.equal(r.judged, 3);
  const by = Object.fromEntries(rp.findings().map((f) => [f.text.split(" ")[0], f]));
  assert.equal(by.Wan.outcome, "validated"); assert.equal(by.Wan.result.kind, "lesson");
  assert.equal(by.Shorter.outcome, "investigate"); // low confidence, no evidence, one report
  assert.equal(by.A.outcome, "owner"); // spending cap: never applied without the owner
  const lesson = learning.lessons().find((l) => l.id === by.Wan.result.id);
  assert.equal(lesson.status, "active"); assert.equal(lesson.by, "core-report");
  assert.match(learning.brief({ agent: "director" }), /exact label text/);
  assert.equal(learning.lessons().some((l) => /spending cap/.test(l.do)), false);
  // the owner says yes through Nova: only then is it made
  const made = rp.decide(by.A.id, true); assert.equal(made.kind, "lesson");
  // an investigated finding is studied again only when it is reported again
  assert.equal((await rp.study()).judged, 0);
  rp.collect({ found: [F("Shorter hooks might hold viewers longer", { agent: "researcher", confidence: "low", evidence: "" })] });
  assert.equal(rp.findings().find((f) => f.text.startsWith("Shorter")).status, "open");
});

test("a validated skill is tested on its agents' work, loaded by the mind, then approved or deprecated", async () => {
  let t = 1_000_000; const now = () => t;
  const dir = tmp(), learning = createAgentLearning({ dir, now });
  const rp = createReports({ dir, learning, now, rules: "rules", skillNames: () => ["video-review"], ask: ai([
    { finding: 1, outcome: "validated", why: "two agents, measured", action: { kind: "skill", skill: "product-visual-fidelity", description: "Keep a product exactly the same in every shot.", agents: ["director", "orchestrator"], rules: ["Name the label text, colours and shape in every shot request.", "Send the product photo with every product shot."] } },
    { finding: 2, outcome: "validated", why: "reviewer saw it twice", action: { kind: "rule", skill: "video-review", agents: ["reviewer"], rules: ["Compare the label in the first and last frame."] } },
  ]) });
  for (let i = 0; i < 4; i++) learning.record({ agent: "director", task: "ad", ok: i > 1 });
  rp.collect({ found: [F("Products change between shots unless the label is named", { skill: "product-visual-fidelity" }), F("Products change between shots unless the label is named", { agent: "orchestrator" })] });
  rp.collect({ found: [F("Label drift is easiest to see in the first and last frame", { agent: "reviewer", category: "production", skill: "video-review" }), F("Label drift is easiest to see in the first and last frame", { agent: "director", category: "production" })] });
  t += 10; await rp.study();
  const s = rp.skills().find((x) => x.name === "product-visual-fidelity");
  assert.equal(s.status, "testing"); assert.equal(s.version, 1); assert.ok(s.from.length >= 2); // keeps the finding and report it came from
  assert.equal(rp.skills().find((x) => x.name === "video-review").extends, true);
  const mind = createMind({ developed: () => rp.forMind() });
  assert.ok(mind.pick({ agent: "director", text: "the products keep changing between shots, name the label" }).some((x) => x.name === "product-visual-fidelity"));
  assert.ok(mind.skills().find((x) => x.name === "video-review").rules.includes("Compare the label in the first and last frame.")); // a rule joins the shipped skill
  for (let i = 0; i < 12; i++) { t += 10; learning.record({ agent: i % 2 ? "director" : "orchestrator", task: "ad", ok: i % 4 !== 0 }); } // 25% failing, was 50%
  t += 10; const ch = rp.prove();
  assert.deepEqual(ch.find((c) => c.name === "product-visual-fidelity"), { name: "product-visual-fidelity", to: "approved" });
  assert.equal(rp.summary().skills.approved >= 1, true);
});

test("the nightly study runs the reports after the lessons, and the plan counts them", async () => {
  const dir = tmp(), learning = createAgentLearning({ dir, ask: async () => ({ text: '{"lessons":[]}', cost: 0 }) });
  const rp = createReports({ dir, learning, rules: "rules", ask: ai([{ finding: 1, outcome: "existing", why: "already a skill" }]) });
  rp.wrap(learning);
  assert.equal((await learning.plan()).reports, 0);
  rp.collect({ found: [F("Grok Imagine Lite voices sound acted")] });
  const p = await learning.plan(); assert.equal(p.reports, 1); assert.ok(p.groups >= 1);
  const r = await learning.nightly({ force: true, maxCost: 1 });
  assert.equal(r.reports.judged, 1);
  assert.equal(rp.findings()[0].outcome, "existing");
});

test("a team job: each agent's findings come back to Nova, stripped from what the owner sees", async () => {
  let core = 0, sys = "";
  const job = (agent) => ({ id: "c" + agent, function: { name: "give_job", arguments: JSON.stringify({ agent, task: "plan it" }) } });
  const chat = async (m) => {
    if (m[0].content.startsWith("You are Nova")) return core++ === 0 ? { message: { tool_calls: [job("orchestrator"), job("director")] } } : { message: { content: "Planned and priced." } };
    sys = m[0].content;
    if (m[0].content.includes("You are the Orchestrator")) return { message: { content: 'Six shots.\nFINDINGS: [{"category":"production","text":"Ending each shot where the next begins removed jump cuts","evidence":"shots 3 to 4","confidence":"medium"}]' } };
    throw new Error("down");
  };
  const r = await runCore({ messages: [{ role: "system", content: coreSystem() }, { role: "user", content: "make a film" }], deps: {}, chat });
  assert.equal(r.text, "Planned and priced.");
  assert.match(sys, /FINDINGS:/); // every agent is asked
  assert.equal(r.found.length, 1); assert.equal(r.found[0].agent, "orchestrator");
  assert.deepEqual(r.consulted, ["orchestrator"]); assert.deepEqual(r.unavailable, ["director"]);
});
