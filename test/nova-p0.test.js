// Nova P0 (docs/NOVA_UPGRADE.md): four-layer memory, consulting agents in advice mode, recommendations judged by outcomes.
// A fake model and temp folders: no AI call, no cost.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path");
const { createNovaMemory } = require("../lib/nova-memory");
const { createBrain } = require("../lib/core-brain");
const coreTeam = require("../lib/core-team");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "nova-"));

test("memory: rules always, only the facts a message is about, recent mistakes that match, within the budget", () => {
  const DATA = tmp(), brain = createBrain(DATA);
  brain.add("Always ask before pushing to the live site", "rules");
  for (let i = 0; i < 20; i++) brain.add(`Unrelated fact number ${i} about gardening and tomatoes`, "about");
  brain.add("Prefers realistic product ads for skincare brands", "works");
  const t0 = Date.now();
  const learning = { events: () => [
    { t: t0 - 3600000, agent: "ugc-shots", task: "product shot", ok: false, what: "The skincare bottle label changed between shots in the product ad" },
    { t: t0 - 3600000, agent: "writer", task: "script", ok: false, what: "A horror story hook was too slow" },
  ] };
  const mem = createNovaMemory(DATA, { brain, learning, now: () => t0, budget: 6000 });
  const txt = mem.contextText("Make a realistic skincare product ad for the new bottle");
  assert.match(txt, /Always ask before pushing/); // rules: always
  assert.match(txt, /realistic product ads for skincare/); // the fact it is about
  assert.doesNotMatch(txt, /gardening/); // the rest stays out
  assert.match(txt, /other facts are stored/);
  assert.match(txt, /bottle label changed/); // a matching mistake from the records
  assert.doesNotMatch(txt, /horror/);
  assert.ok(createNovaMemory(DATA, { brain, learning, now: () => t0, budget: 200 }).contextText("skincare bottle").length <= 200);
});

test("recommendations: recorded once, joined to the outcome that follows, scored", () => {
  const DATA = tmp(); let t = 1_000_000_000_000;
  const mem = createNovaMemory(DATA, { now: () => t });
  const r = mem.note({ text: "Use Seedance for the talking skincare ad shots", objective: "A skincare ad that converts", confidence: "high" });
  assert.ok(r.ok && r.id);
  assert.ok(mem.note({ text: "Use Seedance for the talking skincare ad shots", objective: "same" }).repeated); // the same advice twice is one item
  t += 3600000;
  assert.equal(mem.outcome({ kind: "approve", what: "ad", style: "skincare", model: "seedance" }), r.id);
  assert.equal(mem.items()[0].status, "open"); // an approval is a start
  t += 3600000;
  assert.equal(mem.outcome({ kind: "finished", what: "ad", style: "skincare" }), r.id);
  assert.equal(mem.items()[0].status, "worked");
  assert.deepEqual(mem.score(), { recommendations: 1, settled: 1, worked: 1, hit_rate: 100, open: 0, judged: 0, performed: 0, sure_and_right: 0, sure: 0 });
  assert.equal(mem.outcome({ kind: "failed", what: "horror", style: "anime" }), null); // nothing open: no guess
  assert.ok(mem.events().some((e) => e.type === "nova.outcome"));
  // earlier advice comes back when the owner returns to the subject
  assert.match(mem.contextText("another skincare ad with Seedance"), /YOUR EARLIER ADVICE[\s\S]*Seedance[\s\S]*it worked/);
});

// a fake model: Nova consults two agents, they disagree, Nova answers naming both and records its recommendation
function fakeChat(log) {
  let round = 0;
  return async (messages, tools) => {
    const sys = String(messages[0].content);
    if (/You are the Director/.test(sys)) { log.director = (tools || []).map((t) => t.function.name); return { message: { content: "Use Seedance: faces hold better in talking shots. Evidence: 12 judged shots, 83% good.\nCONFIDENCE: high" }, cost: 0 }; }
    if (/You are the Orchestrator/.test(sys)) { log.orchestrator = (tools || []).map((t) => t.function.name); return { message: { content: "Use Kling: it is cheaper and the plan has few talking shots.\nCONFIDENCE: medium" }, cost: 0 }; }
    round++;
    if (round === 1) return { message: { content: "", tool_calls: [{ id: "c1", function: { name: "consult", arguments: JSON.stringify({ question: "Which model for a skincare ad?", agents: ["director", "orchestrator", "nobody"] }) } }] }, cost: 0 };
    if (round === 2) { log.consultResult = JSON.parse(messages[messages.length - 1].content);
      return { message: { content: "", tool_calls: [{ id: "c2", function: { name: "recommend", arguments: JSON.stringify({ objective: "A skincare ad", advice: "Seedance for the talking shots, Kling for the rest", confidence: "medium" }) } }] }, cost: 0 }; }
    return { message: { content: "The Director prefers Seedance (faces hold better, 83% good on 12 shots); the Orchestrator prefers Kling because it is cheaper. I'd use Seedance for the talking shots and Kling for the rest." }, cost: 0 };
  };
}

test("consult: same question to several agents in advice mode, answers with confidence, the recommendation is recorded", async () => {
  const DATA = tmp(), novaMem = createNovaMemory(DATA), log = {};
  const r = await coreTeam.runCore({ chat: fakeChat(log), messages: [{ role: "system", content: "Nova" }, { role: "user", content: "Which model should my skincare ad use?" }], deps: { novaMem } });
  const ans = log.consultResult.answers;
  assert.deepEqual(ans.map((a) => a.agent), ["director", "orchestrator"]); // an unknown agent is dropped
  assert.equal(ans[0].confidence, "high"); assert.equal(ans[1].confidence, "medium");
  assert.doesNotMatch(ans[0].answer, /CONFIDENCE/);
  assert.match(log.consultResult.note, /disagree/);
  // advice mode: nothing that spends, posts or starts work
  for (const t of ["propose_film", "make_product_ad", "make_effect", "prepare_life_video", "explainer_video", "post_video"]) assert.ok(!log.director.includes(t), t);
  assert.ok(log.director.includes("ask_director")); // it can still estimate
  assert.match(r.text, /Director prefers Seedance[\s\S]*Orchestrator prefers Kling/);
  assert.deepEqual(r.consulted.sort(), ["director", "orchestrator"]);
  const it = novaMem.items(); assert.equal(it.length, 1); assert.equal(it[0].kind, "recommendation"); assert.deepEqual(it[0].agents.sort(), ["director", "orchestrator"]);
});

test("Nova is told to consult before advising, to challenge risky changes and to state the objective", () => {
  const s = coreTeam.coreSystem();
  assert.match(s, /CONSULT BEFORE YOU ADVISE/); assert.match(s, /CHALLENGE WHEN IT MATTERS/); assert.match(s, /Objective:/);
});
