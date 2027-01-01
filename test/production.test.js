// Nova Film Director, Phase 1: the production record (lib/production.js). Free: no AI, no provider, no money.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path");
const P = require("../lib/production");

const filled = () => {
  const r = P.create({ title: "Watch ad", kind: "film" });
  P.putArtefact(r, "brief", { seconds: 30 }, { by: "owner" });
  P.putArtefact(r, "treatment", { type: "premium" });
  return r;
};

test("three approvals (A concept, B plan and budget, C final cut) and publishing as its own permission", () => {
  assert.deepStrictEqual(P.MILESTONES, { concept: "A", plan: "B", final: "C" });
  assert.deepStrictEqual(P.PERMISSIONS, ["concept", "plan", "final", "publish"]);
});

test("stages are gated: script needs A, production needs B, delivery needs C", () => {
  const r = filled();
  assert.strictEqual(P.canEnter(r, "script").ok, false);
  assert.strictEqual(P.canEnter(r, "script").needs, "concept");
  assert.throws(() => P.advance(r, "production"), /approval B/);
  P.approve(r, "concept", { by: "owner" });
  P.advance(r, "script");
  P.putArtefact(r, "script", { lines: 6 }); P.putArtefact(r, "storyboard", { shots: 6 }); P.putArtefact(r, "plan", { shots: 6 });
  assert.strictEqual(P.canEnter(r, "production").ok, false);
  P.approve(r, "plan", { by: "owner" });
  P.advance(r, "production");
  assert.strictEqual(r.lastGood, "script");
  assert.strictEqual(P.canEnter(r, "delivery").ok, false);
  P.putArtefact(r, "cut", { seconds: 30 });
  P.approve(r, "final", { by: "owner" });
  assert.strictEqual(P.canEnter(r, "delivery").ok, true);
});

test("only the owner approves: Nova can never give an approval or release a hold", () => {
  const r = filled();
  assert.throws(() => P.approve(r, "concept", { by: "nova" }), /Only the owner/);
  assert.throws(() => P.approve(r, "concept", {}), /Only the owner/);
  const h = P.hold(r, "Wrong label in the last shot");
  assert.throws(() => P.releaseHold(r, h.id, { by: "nova" }), /Only the owner/);
});

test("publishing needs the final cut approved first, and is never implied by it", () => {
  const r = filled();
  P.approve(r, "concept", { by: "owner" });
  P.putArtefact(r, "script", {}); P.putArtefact(r, "storyboard", {}); P.putArtefact(r, "plan", {});
  P.approve(r, "plan", { by: "owner" });
  P.putArtefact(r, "cut", {});
  assert.throws(() => P.approve(r, "publish", { by: "owner" }), /final cut/);
  P.approve(r, "final", { by: "owner" });
  assert.strictEqual(P.isApproved(r, "publish"), false);
  P.approve(r, "publish", { by: "owner" });
  assert.strictEqual(P.isApproved(r, "publish"), true);
});

test("nothing to approve yet is refused; 'changes' is recorded but does not count", () => {
  const r = P.create({});
  assert.throws(() => P.approve(r, "concept", { by: "owner" }), /nothing to approve/);
  P.putArtefact(r, "brief", {}); P.putArtefact(r, "treatment", {});
  P.approve(r, "concept", { by: "owner", decision: "changes", note: "more playful" });
  assert.strictEqual(P.isApproved(r, "concept"), false);
  assert.strictEqual(r.approvals[0].note, "more playful");
});

test("versions: a story change marks exactly what depends on it stale, and lapses the approval that covered it", () => {
  const r = filled();
  P.putArtefact(r, "bible", { people: 1 });
  P.putArtefact(r, "script", {}); P.putArtefact(r, "storyboard", {}); P.putArtefact(r, "plan", {});
  assert.deepStrictEqual(P.staleOf(r), []);
  P.approve(r, "concept", { by: "owner" });
  P.approve(r, "plan", { by: "owner" });
  P.putArtefact(r, "script", { v: 2 }); // the owner changed the story
  assert.deepStrictEqual(P.staleOf(r), ["storyboard", "plan"]);
  assert.strictEqual(P.isApproved(r, "plan"), false, "approval B covered the old script, so it lapses");
  assert.strictEqual(P.isApproved(r, "concept"), true, "the concept did not change");
  assert.throws(() => P.approve(r, "plan", { by: "owner" }), /storyboard, plan/);
  P.putArtefact(r, "storyboard", { v: 2 }); P.putArtefact(r, "plan", { v: 2 });
  assert.deepStrictEqual(P.staleOf(r), []);
  P.approve(r, "plan", { by: "owner" });
  assert.deepStrictEqual(r.approvals[r.approvals.length - 1].versions, { script: 2, storyboard: 2, plan: 2 });
  // a new treatment makes the script, and everything below it, and the bible stale; the things unrelated stay
  P.putArtefact(r, "treatment", { v: 2 });
  assert.deepStrictEqual(P.staleOf(r).sort(), ["bible", "plan", "script", "storyboard"]);
  assert.ok(r.events.some((e) => e.type === "stale" && e.because === "treatment"));
});

test("money: nothing is paid before approval B; reservations never pass the approved total; failed paid attempts count", () => {
  const r = filled();
  assert.throws(() => P.reserve(r, 1, "shot 1"), /approval B/);
  P.approve(r, "concept", { by: "owner" });
  P.putArtefact(r, "script", {}); P.putArtefact(r, "storyboard", {}); P.putArtefact(r, "plan", {});
  assert.throws(() => P.setBudget(r, { estimateUsd: 4 }), /approval B/);
  P.approve(r, "plan", { by: "owner" });
  const b = P.setBudget(r, { estimateUsd: 4 }); // 15% contingency by default
  assert.strictEqual(b.totalUsd, 4.6);
  const a = P.reserve(r, 2, "shot 1"), c = P.reserve(r, 2, "shot 2");
  assert.throws(() => P.reserve(r, 1, "shot 3"), (e) => e.status === 402 && /past its approved budget/.test(e.message));
  assert.ok(r.events.some((e) => e.type === "refused"));
  P.settle(r, a.id, 1.5);                // cheaper than held: the rest comes back
  P.settle(r, c.id, 2, { ok: false });   // paid, but the clip failed
  const d = P.reserve(r, 1.1, "remake of shot 2");
  assert.throws(() => P.reserve(r, 0.01, "one more"), /past its approved budget/);
  P.release(r, d.id);                    // never sent
  const card = P.budgetCard(r);
  assert.deepStrictEqual(card, { approved: true, estimate: 400, contingency: 60, total: 460, held: 0, spent: 150, failedPaid: 200, left: 110 });
  // the same step twice holds once
  const e1 = P.reserve(r, 0.5, "shot 4", { id: "s4" }), e2 = P.reserve(r, 0.5, "shot 4", { id: "s4" });
  assert.strictEqual(e1, e2);
  assert.strictEqual(r.reservations.filter((x) => x.id === "s4").length, 1);
});

test("the budget is never set above the owner's own cap", () => {
  const r = filled();
  P.approve(r, "concept", { by: "owner" });
  P.putArtefact(r, "plan", {});
  P.approve(r, "plan", { by: "owner" });
  assert.strictEqual(P.setBudget(r, { estimateUsd: 10, capUsd: 10.5 }).totalUsd, 10.5);
});

test("a critical hold stops delivery until the owner releases it", () => {
  const r = filled();
  P.approve(r, "concept", { by: "owner" });
  P.putArtefact(r, "plan", {}); P.approve(r, "plan", { by: "owner" });
  P.putArtefact(r, "cut", {}); P.approve(r, "final", { by: "owner" });
  const h = P.hold(r, "The logo is wrong in the closing shot");
  assert.match(P.canEnter(r, "delivery").why, /logo is wrong/);
  P.releaseHold(r, h.id, { by: "owner" });
  assert.strictEqual(P.canEnter(r, "delivery").ok, true);
});

test("resume point and plain-words status (no ids)", () => {
  const r = filled();
  P.approve(r, "concept", { by: "owner" });
  P.advance(r, "script"); P.putArtefact(r, "script", {}); P.putArtefact(r, "storyboard", {}); P.putArtefact(r, "plan", {});
  P.advance(r, "plan");
  const rp = P.resumePoint(r);
  assert.deepStrictEqual(rp, { stage: "plan", lastGood: "script", openReservations: 0, held: false, stale: [] });
  const line = P.statusLine(r);
  assert.match(line, /"Watch ad" is at plan\./);
  assert.match(line, /approval B \(plan and budget\)/);
  assert.doesNotMatch(line, /\bp[0-9a-f]{12}\b/);
});

test("every change is an event, append-only, with its time", () => {
  const r = filled();
  P.approve(r, "concept", { by: "owner" });
  const types = r.events.map((e) => e.type);
  assert.deepStrictEqual(types, ["created", "artefact", "artefact", "approval"]);
  assert.ok(r.events.every((e) => typeof e.at === "number"));
  P.finish(r, "done", { spentUsd: 1.234567891 });
  assert.strictEqual(r.status, "done");
  assert.strictEqual(r.events[r.events.length - 1].spentUsd, 1.234568);
});

test("the store keeps records in a file across a restart, one record per run, and a refusal is still saved", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prod-")), file = path.join(dir, "productions.json");
  const s1 = P.createStore({ file });
  const r = s1.open({ ref: "a123", kind: "ad", who: "owner", title: "Serum ad" });
  assert.strictEqual(s1.open({ ref: "a123", kind: "ad" }).id, r.id, "the same run opens the same record");
  s1.change("a123", (x) => { P.putArtefact(x, "brief", { link: "https://example.com" }, { by: "owner" }); });
  assert.throws(() => s1.change("a123", (x) => P.reserve(x, 1, "shot")), /approval B/);
  s1.flush();
  const s2 = P.createStore({ file });
  const back = s2.byRef("a123");
  assert.strictEqual(back.title, "Serum ad");
  assert.strictEqual(P.current(back, "brief").content.link, "https://example.com");
  assert.deepStrictEqual(s2.list("owner").map((x) => x.id), [r.id]);
  assert.deepStrictEqual(s2.list("someone-else"), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the ad run and the film run keep a production record, and Nova can read it", () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, "..", "lib", f), "utf8");
  const ad = src("ad-maker.js"), film = src("film-producer.js"), tools = src("agent-tools.js"), server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(ad, /productions = null \}\) \{/);
  assert.match(ad, /productions\.open\(\{ ref: j\.id, kind: "ad"/);
  assert.match(ad, /P\.approve\(r, "concept", \{ by: j\.who, via: "card" \}\)/);
  assert.match(ad, /P\.finish\(r, status/);
  assert.match(film, /productions\.open\(\{ ref: j\.id, kind: "film"/);
  assert.match(film, /P\.finish\(r, status/);
  assert.match(server, /require\("\.\/lib\/production"\)\.createStore/);
  assert.match(server, /createProducer\(\{ productions,/);
  assert.match(server, /createAdMaker\(\{ productions,/);
  assert.match(tools, /name: "production_status"/);
  // the record only follows the run: a record that can't be written never stops an ad or a film
  assert.match(ad, /try \{ productions\.change\(j\.id, fn\); \} catch/);
  assert.match(film, /try \{ productions\.change\(j\.id, fn\); \} catch/);
});

test("production_status answers in plain words from the records", async () => {
  const tools = require("../lib/agent-tools");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prod-")), store = P.createStore({ file: path.join(dir, "p.json") });
  store.open({ ref: "f1", kind: "film", who: "owner", title: "Morning run" });
  store.change("f1", (r) => { P.putArtefact(r, "brief", {}, { by: "owner" }); P.putArtefact(r, "treatment", {}); P.advance(r, "concept"); });
  const out = await tools.run("production_status", { query: "morning" }, { productions: store, who: "owner" });
  assert.strictEqual(out.productions.length, 1);
  assert.match(out.productions[0].summary, /waiting for your approval A \(concept\)/);
  assert.deepStrictEqual(out.productions[0].approvals.map((a) => a.given), [false, false, false]);
  const none = await tools.run("production_status", {}, { who: "owner" });
  assert.match(none.error, /not available/);
  fs.rmSync(dir, { recursive: true, force: true });
});
