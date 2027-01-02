// Phase 1 and 2 of the Intelligence work: the owner's taste and the checks' findings are learnt, graded, shared with every
// agent, and change what later generations are told. All from the real stores (core-learn signals, agent-learning events
// and lessons), drawn on the map from those records.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createBrain } = require("../lib/core-brain");
const { createLearn, changesIn } = require("../lib/core-learn");
const { createAgentLearning } = require("../lib/intelligence/agent-learning");
const quality = require("../lib/intelligence/quality");
const { buildNetwork } = require("../lib/intelligence/network");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "pq-"));
const clock = (t = 1.8e12) => { const c = () => t; c.add = (ms) => { t += ms; }; return c; };

test("taste: three of the same change request become a shared preference that reaches the writer's next brief", () => {
  const D = tmp(), now = clock(), brain = createBrain(D), learn = createLearn(D, { brain, now });
  assert.strictEqual(learn.shared({ agent: "writer" }), "", "nothing learnt yet");
  learn.noteChange("make it shorter please"); now.add(1000); learn.noteChange("still too long, cut it down");
  assert.strictEqual(learn.shared({ agent: "writer" }), "", "twice is not a preference");
  now.add(1000); learn.noteChange("shorter again");
  const brief = learn.shared({ agent: "writer" });
  assert.match(brief, /THE OWNER'S TASTE/);
  assert.match(brief, /shorter \(3 times\)/);
  const k = learn.knowledge().learnt.find((x) => x.key === "change-shorter");
  assert.strictEqual(k.confidence, "high");
  assert.strictEqual(k.uses, 1, "the use is counted for impact tracking");
  assert.ok(brain.list().some((f) => /shorter/.test(f.text)), "it is one line in the brain file, not a second store");
});

test("taste: what the owner said outranks a learnt line that goes against it, and the clash is flagged", () => {
  const D = tmp(), now = clock(), brain = createBrain(D), learn = createLearn(D, { brain, now });
  brain.add("Never make anime ads for me.", "rules");
  for (let i = 0; i < 4; i++) { learn.record({ kind: "approved", what: "ad", style: "anime" }); now.add(1000); }
  const k = learn.knowledge();
  assert.ok(!k.learnt.some((x) => /anime/.test(x.text)), "the learnt line is not written");
  assert.ok(k.conflicts.some((c) => /their words win/.test(c.why)));
  assert.strictEqual(k.said[0].confidence, "very high");
  assert.match(learn.shared({ agent: "director" }), /Never make anime ads/);
});

test("taste: of two opposite changes the newer wins; signals older than six months fade away", () => {
  const D = tmp(), now = clock(), brain = createBrain(D), learn = createLearn(D, { brain, now });
  for (let i = 0; i < 3; i++) { learn.noteChange("closer shots please"); now.add(1000); }
  assert.match(learn.shared({ agent: "director" }), /closer shots/);
  for (let i = 0; i < 3; i++) { learn.noteChange("make it wider, show more of the room"); now.add(1000); }
  const brief = learn.shared({ agent: "director" });
  assert.match(brief, /wider shots/);
  assert.doesNotMatch(brief, /closer shots/);
  assert.ok(learn.knowledge().learnt.find((x) => x.key === "change-wider").note, "the pair is flagged");
  now.add(200 * 86400e3); learn.consolidate();
  assert.strictEqual(learn.shared({ agent: "director" }), "", "an old habit fades");
});

test("taste: the video request gets a short line about what shows in the picture only", () => {
  const D = tmp(), now = clock(), brain = createBrain(D), learn = createLearn(D, { brain, now });
  for (let i = 0; i < 3; i++) { learn.noteChange("closer shots"); learn.noteChange("less talking please"); now.add(1000); }
  const s = learn.shared({ agent: "ugc-shots", short: true });
  assert.match(s, /^The owner's taste: /);
  assert.match(s, /closer shots/);
  assert.doesNotMatch(s, /talking/);
  assert.ok(s.length < 200);
  assert.deepStrictEqual(changesIn("I'm nearly done with the room"), []);
});

test("quality: one automated warning is only detected; seen in a second video it is confirmed and taught to every agent it concerns", () => {
  const D = tmp(), now = clock(), L = createAgentLearning({ dir: D, now });
  L.finding({ what: "The line is longer than the shot at your speaking rate, so it may sound rushed or be cut off.", job: "ad1", ref: "rushed:s1" });
  let q = L.quality().find((x) => x.id === "rushed");
  assert.strictEqual(q.status, "detected");
  assert.strictEqual(q.confidence, "low");
  assert.strictEqual(L.brief({ agent: "writer", task: "ugc script" }), "", "a warning is not taught");
  now.add(1000);
  L.finding({ what: "The line is longer than the shot at your speaking rate, so it may sound rushed or be cut off.", job: "ad1", ref: "rushed:s1" });
  assert.strictEqual(L.quality().find((x) => x.id === "rushed").videos, 1, "the same finding in the same video is kept once");
  now.add(1000);
  L.finding({ what: "The line is longer than the shot at your speaking rate, so it may sound rushed or be cut off.", job: "ad2", ref: "rushed:s3" });
  q = L.quality().find((x) => x.id === "rushed");
  assert.strictEqual(q.status, "confirmed");
  assert.strictEqual(q.confidence, "medium");
  for (const agent of ["writer", "director", "ugc-shots"]) assert.match(L.brief({ agent }), /one action per shot/, agent + " is told");
  assert.ok(L.lessons().every((l) => l.by !== "qc" || l.qc === "rushed"));
});

test("quality: the owner confirming is high confidence at once; rejecting it retires what was taught", () => {
  const D = tmp(), now = clock(), L = createAgentLearning({ dir: D, now });
  L.finding({ what: "The product's label was redrawn with wrong small print.", job: "ad1", ref: "label:s2" });
  L.verdict({ job: "ad1", ref: "label:s2", verdict: "confirmed" });
  let q = L.quality().find((x) => x.id === "product");
  assert.strictEqual(q.status, "confirmed");
  assert.strictEqual(q.confidence, "high");
  assert.match(L.brief({ agent: "ugc-shots" }), /exactly as in its photo/);
  now.add(1000);
  L.finding({ what: "The product label looks different.", job: "ad2", ref: "label:s1" });
  L.verdict({ job: "ad2", ref: "label:s1", verdict: "rejected" }); now.add(1000);
  L.finding({ what: "Label looks a bit off.", job: "ad3", ref: "label:s4" });
  L.verdict({ job: "ad3", ref: "label:s4", verdict: "rejected" });
  q = L.quality().find((x) => x.id === "product");
  assert.strictEqual(q.status, "rejected");
  assert.doesNotMatch(L.brief({ agent: "ugc-shots" }), /exactly as in its photo/, "not every automated warning is taught");
});

test("quality: a confirmed problem that stops coming back is verified", () => {
  const D = tmp(), now = clock(), L = createAgentLearning({ dir: D, now });
  L.finding({ what: "Frozen frames in the middle of the clip.", job: "a1", ref: "f1" }); now.add(1000);
  L.finding({ what: "The clip ends on a black frame.", job: "a2", ref: "f2" }); now.add(1000);
  assert.strictEqual(L.quality().find((x) => x.id === "failed-shot").status, "confirmed");
  for (const job of ["a3", "a4"]) { L.record({ agent: "ugc-shots", task: "clip", ok: true, job }); now.add(1000); }
  const q = L.quality().find((x) => x.id === "failed-shot");
  assert.strictEqual(q.status, "verified");
  assert.strictEqual(q.impact.reappeared, 0);
  assert.strictEqual(q.impact.cleanVideos, 2);
});

test("quality: the clip check's own kinds and the owner's remake notes are read as findings", () => {
  assert.strictEqual(quality.categorize("the mouth does not match the words at 2 s"), "audio");
  assert.strictEqual(quality.categorize("something odd", "face"), "character");
  const fs0 = quality.findingsOf([
    { id: "e1", t: 1, agent: "ugc-shots", task: "clip", ok: false, what: "hands: extra finger at 1 s; label: text rewritten" },
    { id: "e2", t: 2, agent: "ugc-shots", task: "clip", ok: false, by: "owner", what: "The owner asked for shot 2 (\"Face feels tight\") to be remade: it is rushed" },
  ]);
  assert.deepStrictEqual(fs0.map((f) => f.cat).sort(), ["failed-shot", "product", "rushed"]);
  assert.ok(fs0.find((f) => f.cat === "rushed").owner, "the owner's note confirms it");
});

test("map: taste, graded findings and Nova's advice come from the records into the Quality and Intelligence domains", () => {
  const D = tmp(), now = clock(), brain = createBrain(D), learn = createLearn(D, { brain, now }), L = createAgentLearning({ dir: D, now });
  brain.add("Always use bright, natural light.", "rules");
  for (let i = 0; i < 3; i++) { learn.noteChange("closer shots"); now.add(1000); }
  learn.shared({ agent: "director" });
  L.finding({ what: "Lip sync is off at 3 s.", job: "a1", ref: "x" }); L.verdict({ job: "a1", ref: "x", verdict: "confirmed" });
  const skills = [{ name: "user-personalisation", agents: ["nova"], triggers: [] }, { name: "quality-evaluation", agents: ["director"], triggers: [] }, { name: "strategic-reasoning", agents: ["nova"], triggers: [] }];
  const registry = "## Registry\n- Intelligence: strategic-reasoning\n- Quality and personalisation: quality-evaluation, user-personalisation\n";
  const net = buildNetwork({ skills, registry, lessons: L.lessons(), events: L.events(), taste: learn.knowledge(), quality: L.quality(),
    strategic: [{ id: "r1", kind: "recommendation", text: "Post the skincare ad on Friday evening.", status: "worked", at: now(), confidence: "medium" }] });
  const q = net.nodes.find((n) => n.id === "d:quality"), i = net.nodes.find((n) => n.id === "d:intelligence");
  assert.ok(q.items >= 3, "the owner's rule, the learnt taste and the confirmed finding");
  assert.strictEqual(q.gap, null);
  assert.ok(i.items >= 1);
  const taste = net.nodes.find((n) => n.source === "taste" && /closer/.test(n.text));
  assert.strictEqual(taste.impact.uses, 1);
  assert.ok(net.edges.some((e) => e.a === taste.id && e.kind === "shared"), "linked to the agent that used it");
  const f = net.nodes.find((n) => n.id === "k:q:audio");
  assert.strictEqual(f.grade, "confirmed");
  assert.strictEqual(f.confidence, "high");
  assert.ok(net.edges.some((e) => e.b === "k:q:audio" && e.kind === "evidence"), "its lesson and evidence are linked");
});

test("wiring: every agent hears the taste, findings reach Intelligence, and the map reads real records", () => {
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /learning\.briefFor = async \(q = \{\}\) => \[tasteFor\(q\.agent\)/);
  assert.match(server, /learning\.requestLine = async \(q = \{\}\) => \[tasteFor\(q\.agent, true\)/);
  assert.match(server, /tasteFor\(id\), perfFor\(id\), learning\.plainBrief\(\{ agent: id \}\)/, "the Director and the team");
  assert.match(server, /coreLearn\.noteChange\(msgs\[msgs\.length - 1\]\.content\)/, "change requests in chat");
  assert.match(server, /taste: \(\) => coreLearn\.knowledge\(\), strategic: \(\) => novaMem\.items\(\)/);
  const svc = fs.readFileSync(path.join(__dirname, "..", "lib", "ugc", "service.js"), "utf8");
  assert.match(svc, /deps\.learn\.finding\(\{ what: i\.problem, job: p\.id, ref: i\.key \}\)/);
  assert.match(svc, /deps\.learn\.verdict\(\{ job: p\.id, ref: key, verdict: decision === "fix" \? "confirmed" : decision === "ignored" \? "rejected" : null \}\)/);
  const route = fs.readFileSync(path.join(__dirname, "..", "routes", "intelligence.js"), "utf8");
  assert.match(route, /quality: safe\(\(\) => learning && learning\.quality\(\), \[\]\)/);
});

test("map look: each domain one palette hue, state shown by shape, and CORE's heartbeat only when motion is allowed", () => {
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "intelligence.html"), "utf8");
  assert.match(page, /const DOM_COL = \{ intelligence: '#9275FF', creative: '#FFB454', marketing: '#6EA8FF', commercial: '#42C995', execution: '#42D6D0', quality: '#FF8FA3' \}/);
  assert.match(page, /DOM_COL\[n\.domain\]/, "knowledge and skills wear their domain's hue");
  assert.match(page, /class: 'body ring', r/, "being tested: a ring with a dot");
  const still = page.indexOf("if (still) return;\n  // the heart of VD0"), beat = page.indexOf("const BEAT = 3.6");
  assert.ok(still > 0 && beat > still, "reduced motion stops before the heartbeat is set up");
  assert.doesNotMatch(page.slice(beat, beat + 2500), /animation:|blink/i, "no flashing");
});
