// The Intelligence Core (lib/intelligence): memory, judging, lessons, model history, motion, continuity, prompts.
// Everything is local and free: no test here makes or could make a provider call.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { createIntelligence, motion, continuity, registry } = require("../lib/intelligence");
const { createStore, TABLE } = require("../lib/intelligence/store");
const experience = require("../lib/intelligence/experience");
const { judge, fromReason } = require("../lib/intelligence/evaluation");
const lessons = require("../lib/intelligence/lessons");
const engine = require("../lib/intelligence/prompt-engine");
const director = require("../lib/director");
const shots = require("../lib/shots");

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "vd0-intel-"));
const open = (settings = {}, dir = temp()) => createIntelligence(dir, { settings: () => settings });
let n = 0;
const walk = (more = {}) => ({ id: "job" + ++n, jobId: "job" + n, model: "kwaivgi/kling-v3.0-std", prompt: "Mira walks across the room to the window.", feature: "Story", ...more });
const bad = { status: "completed", cost: 0.2, quality: { status: "fail", issues: [{ code: "static", severity: "fail", problem: "very little movement" }] } };
const good = { status: "completed", cost: 0.2, quality: { status: "pass", issues: [] } };

test("memory: a shot is recorded with its ids and settings, kept across restarts, with no secrets or pictures", () => {
  const dir = temp(), intel = open({}, dir);
  const x = intel.record(walk({ productionId: "p1", shotId: "s1", duration: 6, resolution: "720p", prompt: "Mira walks. data:image/png;base64,AAAA sk-or-v1-abcdefghijklmnop https://cdn.example/a.mp4?token=zzz",
    prompting: { template: "pe-1", version: "abc", lessons: [], apiKey: "nope" } }));
  assert.equal(x.productionId, "p1"); assert.equal(x.shotId, "s1"); assert.equal(x.task, "action"); assert.equal(x.modelVersion, "3.0");
  assert.equal(x.params.duration, 6); assert.equal(x.outcome, "unrated");
  const saved = JSON.stringify(x);
  assert.doesNotMatch(saved, /sk-or|base64|token=zzz|apiKey|nope/);
  intel.finish(x.id, good);
  intel.flush();
  const again = open({}, dir).get(x.id);
  assert.equal(again.status, "completed"); assert.equal(again.cost, 0.2); assert.ok(again.latencyMs >= 0); assert.ok(again.completedAt);
});

test("memory: switched off, nothing is recorded; a job never recorded can still be remembered when it ends", () => {
  const off = open({ intelLearn: false });
  assert.equal(off.record(walk()), null);
  assert.equal(off.finish("swap1", good, { model: "fal/swap", feature: "Face swap" }), null);
  const intel = open();
  const x = intel.finish("swap2", good, { model: "fal/swap", feature: "Face swap" });
  assert.equal(x.task, "swap"); assert.equal(x.status, "completed");
});

test("judging: a clean check is not success; only the user or a clear failure decides", () => {
  const intel = open(), a = intel.record(walk()), b = intel.record(walk()), c = intel.record(walk());
  assert.equal(intel.finish(a.id, good).outcome, "unrated");
  assert.equal(intel.finish(b.id, bad).outcome, "failed");
  assert.deepEqual(intel.get(b.id).failures.map((f) => f.category), ["weak-motion"]);
  const f = intel.finish(c.id, { status: "failed", error: "provider refused" });
  assert.equal(f.outcome, "failed"); assert.equal(f.failures[0].category, "generation-failed");
  assert.equal(intel.feedback(a.id, { rating: "excellent" }).outcome, "success");
  assert.equal(intel.feedback(b.id, { rating: "acceptable" }).outcome, "success", "the user's word beats a check");
  assert.equal(intel.feedback(b.id, { rating: null }).outcome, "failed", "and can be taken back");
  assert.throws(() => intel.feedback("nothing", { rating: "excellent" }), /No record/);
  assert.throws(() => intel.feedback(a.id, { rating: "superb" }), /Unknown rating/);
});

test("judging: a camera move is never evidence that the subject did the action", () => {
  const x = { status: "completed", task: "action", qc: { issues: [{ code: "camera-only", severity: "info", problem: "only the picture drifts" }] }, signals: {} };
  const r = judge(x);
  assert.equal(r.outcome, "flagged"); assert.equal(r.failures[0].category, "frozen-subject");
  assert.equal(judge({ ...x, task: "scenery" }).outcome, "unrated");
});

test("judging: reasons are understood", () => {
  assert.ok(fromReason("only the camera moved").includes("frozen-subject"));
  assert.ok(fromReason("her saree changed colour").includes("wrong-clothing"));
  assert.ok(fromReason("extra fingers on the hand").includes("artefacts"));
  const intel = open(), x = intel.record(walk());
  intel.finish(x.id, good);
  assert.deepEqual(intel.feedback(x.id, { rating: "incorrect", reason: "wrong face" }).failures.map((f) => f.category), ["wrong-character"]);
});

test("remakes: the replaced take counts against its model, and changes are noted", () => {
  const intel = open();
  const a = intel.record(walk({ productionId: "p1", shotId: "s1", idea: "Mira walks to the window." }));
  intel.finish(a.id, good);
  const b = intel.record(walk({ productionId: "p1", shotId: "s1", idea: "Mira runs down the stairs and opens the door.", model: "google/veo-3.1-fast" }));
  assert.equal(b.remakeOf, a.id);
  const old = intel.get(a.id);
  assert.equal(old.outcome, "failed"); assert.equal(old.signals.editedPrompt, true); assert.equal(old.signals.changedModel, true);
  const other = intel.record(walk({ productionId: "p2", shotId: "s1" }));
  assert.equal(other.remakeOf, null, "the same shot id in another film is another shot");
});

test("film: only what the video model is answerable for reaches its shots; a rated film counts", () => {
  const intel = open(), a = intel.record(walk()), b = intel.record(walk());
  intel.finish(a.id, good); intel.finish(b.id, good);
  intel.film({ filmId: "story-1", ids: [a.id, b.id], qc: { critical: [{ shot: 1, part: "audio", severity: "fail", problem: "narration missing" }], warnings: [{ shot: 2, part: "motion", severity: "warning", problem: "barely moves" }] } });
  assert.equal(intel.get(a.id).failures.length, 0);
  assert.equal(intel.get(b.id).failures[0].category, "weak-motion");
  intel.rate([a.id, b.id], { rating: 5 });
  assert.equal(intel.get(a.id).outcome, "success");
});

test("lessons: one example is tentative and cannot be approved; only approved rules reach a prompt; changes roll back", () => {
  const intel = open(), model = "kwaivgi/kling-v3.0-std";
  intel.finish(intel.record(walk()).id, bad);
  let [l] = intel.lessons();
  assert.equal(l.evidence, "tentative"); assert.equal(l.status, "pending"); assert.equal(l.canApprove, false);
  assert.throws(() => intel.decide(l.id, "approve"), /seen again/);
  for (let i = 0; i < 2; i++) intel.finish(intel.record(walk()).id, bad);
  [l] = intel.lessons();
  assert.equal(l.evidence, "supported"); assert.equal(l.count, 3); assert.equal(l.examples.length, 3); assert.ok(l.confidence < 1);
  assert.deepEqual(intel.prepare({ prompt: "Dev walks to the door.", model, seconds: 5 }).lessonIds, [], "pending lessons change nothing");
  intel.decide(l.id, "approve");
  const p = intel.prepare({ prompt: "Dev walks to the door.", model, seconds: 5 });
  assert.deepEqual(p.lessonIds, [l.id]); assert.match(p.notes, /Carry the action through/);
  assert.deepEqual(intel.prepare({ prompt: "Dev walks to the door.", model: "google/veo-3.1-fast" }).lessonIds, [], "another model is not blamed");
  assert.deepEqual(intel.prepare({ prompt: "A wide shot of the skyline.", model }).lessonIds, [], "nor another kind of shot");
  assert.equal(intel.rules().version, 1);
  intel.rollback(0);
  assert.equal(intel.rules().active.length, 0);
  intel.rollback(1);
  assert.equal(intel.rules().active.length, 1); assert.equal(intel.rules().version, 3);
  assert.equal(intel.clear("delete"), 3);
  assert.equal(intel.lessons()[0].status, "verified", "approved rules survive clearing the memory");
});

test("lessons: turned off, they are not used; archiving stops shots counting", () => {
  const s = {}, intel = open(s), model = "kwaivgi/kling-v3.0-std";
  for (let i = 0; i < 3; i++) intel.finish(intel.record(walk()).id, bad);
  intel.decide(intel.lessons()[0].id, "approve");
  s.intelUse = false;
  assert.deepEqual(intel.prepare({ prompt: "Dev walks to the door.", model }).lessonIds, []);
  assert.deepEqual(intel.adjustments(), {});
  assert.equal(intel.clear("archive"), 3);
  assert.equal(intel.summary().totals.shots, 0); assert.equal(intel.summary().totals.archived, 3);
});

test("model history: nothing is concluded from a few shots; enough judged shots move the Director", () => {
  const intel = open(), A = "kwaivgi/kling-v3.0-std", B = "google/veo-3.1-fast";
  const add = (model, ok) => { const x = intel.record(walk({ model })); intel.finish(x.id, good); intel.feedback(x.id, { rating: ok ? "excellent" : "incorrect" }); };
  for (let i = 0; i < 4; i++) add(A, false);
  assert.deepEqual(intel.adjustments(), {});
  add(A, false);
  for (let i = 0; i < 5; i++) add(B, true);
  const adj = intel.adjustments();
  assert.ok(adj[A].action.delta < 0); assert.ok(adj[B].action.delta > 0); assert.ok(Math.abs(adj[A].action.delta) <= 1.5);
  assert.equal(intel.summary().bestByTask.action.model, B);
  const base = { q: 8, res: ["720p"], durs: [5], asp: [], audio: true, frames: [], tags: [], price: { "720p": [0.1, 0.1] }, live: true };
  const cat = { [A]: { ...base, id: A, name: "Kling" }, [B]: { ...base, id: B, name: "Veo" } };
  const req = { page: "clip", prompt: "A man runs across the street.", budget: 2 };
  const plain = director.rulesClip(req, Object.values(cat)).model;
  const learnt = director.rulesClip(req, Object.values(cat).map((m) => ({ ...m, history: adj[m.id] }))).model;
  assert.equal(plain, A); assert.equal(learnt, B);
});

test("registry: capabilities come from the catalogue only; what it does not say is unknown", () => {
  const [m] = registry({ x: { id: "x/new-9", name: "New 9", res: ["720p"], durs: [5], asp: [], audio: undefined, tags: [], live: false } });
  assert.equal(m.capabilities.audio, "unknown"); assert.equal(m.capabilities.startFrame, "unknown"); assert.equal(m.capabilities.editorialQuality, "unknown");
  assert.match(m.source, /not confirmed live/);
  const { supports } = require("../lib/intelligence/model-capabilities");
  assert.deepEqual(supports({ id: "x", res: [], durs: [5] }, { startFrame: true, seconds: 10 }).missing, ["start picture", "10 s clips"]);
});

test("motion: action shots get a timed plan that fits the clip; speaking and still shots are left alone", () => {
  const m = motion.spec({ prompt: "Medium shot, 35mm. Mira walks to the table, then picks up the glass. Her hair moves in the wind.", shot: { shot: "medium", from: "by the door", to: "holding the glass at the table" }, seconds: 6 });
  assert.equal(m.mode, "action"); assert.deepEqual(m.families.sort(), ["hands", "locomotion"]);
  assert.equal(m.timeline[0].what, "by the door"); assert.equal(m.timeline.at(-1).what, "holding the glass at the table"); assert.equal(m.timeline.at(-1).to, 6);
  assert.ok(m.timeline.every((t, i) => t.from <= t.to && (!i || t.from >= m.timeline[i - 1].from)));
  assert.equal(m.camera.type, "static");
  assert.ok(motion.promptLines(m).length >= 2);
  const talk = motion.spec({ prompt: "Close-up. Mira walks and talks.", shot: { shot: "closeup", lines: [{ who: "Mira", text: "No." }] } });
  assert.equal(talk.mode, "dialogue"); assert.deepEqual(motion.promptLines(talk), []);
  const quiet = motion.spec({ prompt: "Insert shot of a letter on the desk.", shot: { shot: "insert" } });
  assert.equal(quiet.mode, "still"); assert.deepEqual(motion.promptLines(quiet), []);
  const pan = motion.spec({ prompt: "The camera pans across the valley.", cameraMode: "look" });
  assert.equal(pan.mode, "still", "a pan is not the subject's action"); assert.equal(pan.camera.type, "pan");
});

test("prompts: no camera movement under a fixed shot, no repeats, no contradictions, within the length", () => {
  const rules = [{ id: "a", advice: "The camera follows the runner." }, { id: "b", advice: "Hands keep a natural shape." }, { id: "c", advice: "Move in a slow unhurried way." }];
  const r = engine.build({ base: "He runs. Hands keep a natural shape.", lessons: rules, energy: "high", motionLines: ["x".repeat(600)] });
  assert.deepEqual(r.parts, []);
  assert.deepEqual(r.dropped.map((d) => d.why), ["would move a fixed camera", "already said", "contradicts a fast shot", "over the length allowed"]);
  const { CATEGORIES } = require("../lib/intelligence/evaluation");
  for (const c of Object.values(CATEGORIES)) if (c.advice) assert.doesNotMatch(c.advice, engine.MOVES_VIEW);
  const intel = open();
  const p = intel.prepare({ prompt: "Mira walks to the window.", shot: { shot: "medium", lines: [] }, model: "m", seconds: 5 });
  assert.doesNotMatch(p.notes, engine.MOVES_VIEW);
  const full = shots.clipPrompt({ bible: "Mira is 30.", prompt: "Mira walks to the window.", shot: { shot: "medium", lines: [] }, notes: p.notes });
  assert.ok(full.includes(p.parts[0].text)); assert.ok(full.length <= 2500);
});

test("continuity: state carries within a scene and never across scenes", () => {
  const first = { scene: 1, prompt: "Night, heavy rain. In the small kitchen, Mira picks up a red umbrella.", to: "Mira by the door" };
  const next = { scene: 1, prompt: "Mira walks to the door." };
  const note = continuity.carry([first], next, ["Mira"]).note;
  assert.match(note, /still night/); assert.match(note, /same rain/); assert.match(note, /Mira still has the red umbrella/); assert.match(note, /kitchen/);
  assert.equal(continuity.carry([first], { scene: 2, prompt: "Morning. Mira wakes." }, ["Mira"]).note, "");
  const put = continuity.carry([first, { scene: 1, prompt: "Mira puts down the umbrella." }], next, ["Mira"]).note;
  assert.doesNotMatch(put, /umbrella/);
  const graph = continuity.sceneGraph({ characters: [{ name: "Mira" }], bible: "Mira is 30 in a blue saree.", scenes: [first, next, { scene: 2, prompt: "Morning in the garden. Mira sits down." }] });
  assert.equal(graph.scenes.length, 2); assert.deepEqual(graph.scenes[0].shots, [0, 1]); assert.equal(graph.scenes[0].timeOfDay, "night"); assert.equal(graph.scenes[0].weather, "rain");
  assert.match(graph.scenes[0].appearance.Mira, /blue saree/); assert.equal(graph.shots.length, 3);
});

test("story checks: reactions before events, unexplained props and time jumps are raised; a sound plan is quiet", () => {
  const kinds = continuity.check({ characters: [{ name: "Dev" }], scenes: [
    { scene: 1, shot: "reaction", prompt: "Dev reacts in shock. Morning." },
    { scene: 1, shot: "medium", prompt: "Night. Dev puts down the letter.", lines: [{ who: "Zed", text: "hi" }] },
    { scene: 1, shot: "reaction", prompt: "Dev stares." }] }).map((i) => i.kind);
  for (const k of ["order", "time", "prop", "cast", "consequence"]) assert.ok(kinds.includes(k), k);
  assert.deepEqual(continuity.check({ characters: [{ name: "Dev" }], scenes: [{ scene: 1, shot: "medium", prompt: "Dev picks up the letter.", to: "reading it" }, { scene: 1, shot: "medium", prompt: "Dev puts down the letter.", to: "hand empty" }] }), []);
});

test("database: records reach PostgreSQL and come back on another machine; a broken database loses nothing", async (t) => {
  let PGlite;
  try { ({ PGlite } = await import("@electric-sql/pglite")); } catch { return t.skip("PGlite not installed: npm install"); }
  const db = new PGlite();
  const one = createStore(temp(), { db });
  one.put("experience", "a", { id: "a", model: "m" });
  assert.equal((await one.sync()).ok, true);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${TABLE}`)).rows[0].n, 1);
  const two = createStore(temp(), { db });
  await two.sync();
  assert.equal(two.get("experience", "a").model, "m");
  two.del("experience", "a"); await two.sync();
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${TABLE}`)).rows[0].n, 0);
  const broken = createStore(temp(), { db: { query: async () => { throw new Error("down"); } } });
  broken.put("experience", "b", { id: "b" });
  const quiet = console.error; console.error = () => {};
  try { assert.equal((await broken.sync()).ok, false); } finally { console.error = quiet; }
  assert.equal(broken.get("experience", "b").id, "b"); assert.match(broken.status().databaseError, /down/);
});

test("changed prompt: small wording differences are not an edit", () => {
  assert.equal(experience.changedPrompt("Mira walks to the window slowly", "Mira walks to the window slowly."), false);
  assert.equal(experience.changedPrompt("Mira walks to the window", "Dev sleeps on the sofa"), true);
});

test("independence: the Intelligence Core knows no provider and makes no request", () => {
  const dir = path.join(__dirname, "..", "lib", "intelligence");
  for (const f of fs.readdirSync(dir)) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), "utf8"), /\bfetch\(|orFetch|require\("https?"\)|openrouter\.ai|fal\.run/, f);
});

test("evaluation: on the fixed dataset every action shot is timed, quiet shots are left alone, no line is lost", () => {
  const r = require("../eval/intel-eval");
  assert.equal(r.after.actionWithTiming, r.after.actionShots);
  assert.equal(r.after.carryPresent, r.after.carryExpected);
  assert.equal(r.after.quietShotsGivenMovement, 0);
  assert.equal(r.after.cameraContradictions, 0);
  assert.equal(r.after.linesPreserved, r.after.linesExpected);
  assert.equal(r.storyChecks.after.found, r.storyChecks.after.of);
});

test("server: Fixed shot is applied to a Story shot when it is sent, and nowhere in the ffmpeg runner", () => {
  const s = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const at = [...s.matchAll(/shots\.still\(/g)].map((m) => m.index);
  assert.equal(at.length, 1);
  assert.ok(at[0] > s.indexOf('url.pathname === "/api/generate"'));
});
