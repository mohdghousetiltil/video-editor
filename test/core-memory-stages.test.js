// Core's memory, stages 2-5: project records across chats, the memory panel's API, and learning from results.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createProjects } = require("../lib/core-projects");
const { createLearn } = require("../lib/core-learn");
const { createBrain, SECTIONS } = require("../lib/core-brain");
const { createMemoryRoutes } = require("../lib/core-memory-routes");
const agentTools = require("../lib/agent-tools");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "coremem-"));

test("projects: one running record per piece of work, found by its name in any later message", () => {
  let t = 1000; const P = createProjects(tmp(), { now: () => t });
  assert.ok(P.note({ project: "Backpack campaign", kind: "campaign", type: "decision", text: "Creator-led lifestyle look with product close-ups" }).ok);
  t += 10; P.note({ project: "backpack campaign", type: "open", text: "The zip close-up looks blurry" });
  t += 10; P.note({ project: "Backpack", type: "note", text: "Budget about 60 credits per ad" });
  assert.equal(P.list().length, 1, "the same project whatever it is called");
  const r = P.relevant("make another one for the backpack please");
  assert.equal(r.about[0].name, "Backpack campaign");
  const text = P.contextText(r);
  assert.match(text, /decided: Creator-led lifestyle/);
  assert.match(text, /still open: The zip close-up looks blurry/);
  assert.deepEqual(P.relevant("hello there").about, []);
  assert.match(P.contextText(P.relevant("hello there")), /Other active projects: Backpack campaign/);
});

test("projects: a solved problem closes, a changed decision keeps its history, and the owner can finish or delete", () => {
  let t = 1000; const P = createProjects(tmp(), { now: () => t });
  P.note({ project: "Lamp series", type: "open", text: "Lamp voice sounds robotic" });
  t++; P.note({ project: "Lamp series", type: "resolved", text: "Lamp voice fixed with a warmer voice" });
  t++; P.note({ project: "Lamp series", type: "decision", text: "Lamp episodes are 30 seconds long" });
  t++; P.note({ project: "Lamp series", type: "decision", text: "Lamp episodes are 45 seconds long now" });
  const p = P.get("Lamp series");
  assert.deepEqual(p.open, []);
  assert.deepEqual(p.decisions, ["Lamp episodes are 45 seconds long now"]);
  assert.ok(p.entries.some((e) => e.type === "decision" && e.replaced), "the old decision is kept, marked replaced");
  assert.ok(P.change({ id: p.id, action: "done" }).ok);
  assert.equal(P.list().length, 0); assert.equal(P.list({ all: true }).length, 1);
  assert.ok(P.change({ id: p.id, action: "delete" }).ok);
  assert.equal(P.list({ all: true }).length, 0);
});

test("project tools: Core writes and reads the record itself", async () => {
  const P = createProjects(tmp());
  assert.deepEqual((await agentTools.run("project_note", { project: "Shoe ad", text: "Use slow motion for the splash" }, { projects: P })).saved, true);
  const r = await agentTools.run("project_open", { project: "shoe ad" }, { projects: P });
  assert.equal(r.project.notes[0], "Use slow motion for the splash");
  assert.match((await agentTools.run("project_open", { project: "x" }, { projects: null })).error, /not available/);
});

test("learning: one try is not a preference; repeats become a lasting line with how often, and go away when it stops holding", () => {
  const dir = tmp(), brain = createBrain(dir); let t = 0;
  const L = createLearn(dir, { brain, now: () => ++t });
  L.record({ kind: "approved", what: "ad", style: "anime" });
  assert.ok(!brain.list().some((f) => /anime/.test(f.text)), "one anime video is not a preference");
  for (let i = 0; i < 3; i++) L.record({ kind: "approved", what: "ad", style: "creator-led" });
  const works = brain.list().find((f) => /creator-led ads/.test(f.text));
  assert.ok(works && works.section === "works" && /3 of 3/.test(works.text));
  for (let i = 0; i < 4; i++) L.record({ kind: "stopped", what: "ad", style: "creator-led" });
  assert.ok(!brain.list().some((f) => /keep approving creator-led/.test(f.text)), "taken back once it stops holding");
  assert.ok(!brain.list().some((f) => /creator-led/.test(f.text)), "mixed (3 yes, 4 no): no line either way");
  for (let i = 0; i < 6; i++) L.record({ kind: "stopped", what: "ad", style: "creator-led" });
  assert.ok(brain.list().some((f) => /keep stopping creator-led ads \(10 of 13/.test(f.text) && f.section === "avoid"));
});

test("learning: failures by model, posting habits, and how they write", () => {
  const dir = tmp(), brain = createBrain(dir), chats = path.join(dir, "core-chats.json");
  fs.writeFileSync(chats, JSON.stringify([{ id: "c1", u: 1, title: "x", msgs: Array.from({ length: 24 }, (_, i) => ({ role: "user", content: "make it shorter pls " + i })) }]));
  const L = createLearn(dir, { brain, chatsFile: chats });
  for (let i = 0; i < 3; i++) L.record({ kind: "failed", what: "film", model: "Model X" });
  for (let i = 0; i < 3; i++) L.record({ kind: "posted", what: "video" });
  const all = brain.list().map((f) => f.section + ": " + f.text).join("\n");
  assert.match(all, /avoid: Model X failed 3 of 3 times/);
  assert.match(all, /works: They post their videos/);
  assert.match(all, /attitude: Writes short, direct messages/);
  assert.equal(L.summary().signals, 6);
});

test("memory API: the owner sees everything, corrects and deletes; a deleted learnt line is not learnt again", async () => {
  const dir = tmp(), brain = createBrain(dir), P = createProjects(dir), L = createLearn(dir, { brain });
  brain.add("Their niche is outdoor gear", "about");
  P.note({ project: "Backpack campaign", text: "Launch in March" });
  let guest = false; const sent = [];
  const h = createMemoryRoutes({ brain, projects: P, learn: L, chatsFile: path.join(dir, "none.json"), sections: SECTIONS, isGuest: () => guest,
    send: (res, code, body) => sent.push({ code, body }), readBody: async (req) => req.body });
  const call = async (method, p, body) => { await h({ method, body }, {}, new URL("http://x" + p)); return sent[sent.length - 1]; };
  let r = await call("GET", "/api/core/memory");
  assert.equal(r.body.facts[0].text, "Their niche is outdoor gear");
  assert.equal(r.body.projects[0].name, "Backpack campaign");
  r = await call("POST", "/api/core/memory", { action: "edit", n: 1, text: "Their niche is hiking gear" });
  assert.equal(r.body.facts[0].text, "Their niche is hiking gear");
  for (let i = 0; i < 3; i++) await call("POST", "/api/core/memory/signal", { kind: "approved", what: "ad", style: "unboxing" });
  const learnt = brain.list().find((f) => /unboxing/.test(f.text));
  assert.ok(learnt);
  await call("POST", "/api/core/memory", { action: "forget", n: learnt.n });
  await call("POST", "/api/core/memory/signal", { kind: "approved", what: "ad", style: "unboxing" });
  assert.ok(!brain.list().some((f) => /unboxing/.test(f.text)), "the owner deleted it: it stays deleted");
  guest = true; r = await call("GET", "/api/core/memory");
  assert.equal(r.code, 403);
});
