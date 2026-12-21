// Core's reminders, scheduled videos, low-credit alert and brain file. Nothing here reaches a provider.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path");
const { createAuto, verdict, nextRun, readWhen } = require("../lib/core-auto");
const { createBrain } = require("../lib/core-brain");
const { createBgRun } = require("../lib/bgrun");

const TZ = "Australia/Sydney";
const at = (iso) => Date.parse(iso);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "vd0-auto-"));
const until = async (ok) => { for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ok()); };

function make({ credits = 500, director = 0.6, check = async () => ({ ok: true }) } = {}) {
  const dir = tmp(), pushes = [], calls = [];
  let clock = at("2026-12-17T03:00:00Z"), have = credits; // Thursday 14:00 in Sydney
  const answer = (j) => ({ ok: true, status: 200, json: async () => j });
  const fetchImpl = async (u, o) => {
    const p = new URL(u).pathname, body = o.body ? JSON.parse(o.body) : null;
    calls.push({ path: p, body });
    if (p === "/api/explainer/script") return answer({ title: "The tea road", script: "Tea left China. It crossed the desert. It reached London." });
    if (p === "/api/mapdoc/plan") return answer({ cost: 0.03, plan: { title: "The tea road", beats: [] } });
    if (p === "/api/mapdoc/render") return answer({ id: "aaaabbbbcccc" });
    if (p === "/api/mapdoc/aaaabbbbcccc") return answer({ status: "done" });
    if (p === "/api/scripts") return answer({ reply: "STORY: a lighthouse keeper finds a letter." });
    if (p === "/api/plan") return answer({ title: "The letter", bible: "", scenes: [{ prompt: "a keeper climbs", seconds: 5, narration: "He climbed." }, { prompt: "he reads", seconds: 5, narration: "Then he read it." }] });
    if (p === "/api/director") return answer({ cost: { total: director }, plan: { resolution: "480p", scenes: [{ model: "m1", duration: 5 }, { model: "m1", duration: 5 }] } });
    if (p === "/api/generate") return answer({ id: "job" + calls.length });
    if (p.startsWith("/api/jobs/")) return answer({ status: "completed", cost: 0.2 });
    if (p === "/api/stitch") return answer({ id: "abc123abc123" });
    if (p.startsWith("/api/stitch/")) return answer({ status: "completed", url: "/api/final/abc123abc123" });
    if (p === "/api/core/post") return answer({ url: "https://youtu.be/x", note: "It is on your channel as private." });
    throw new Error("unexpected " + p);
  };
  const brain = createBrain(dir);
  const runner = createBgRun({ file: path.join(dir, "bg.json"), base: () => "http://local", fetchImpl, pollMs: 5, stitchPollMs: 5 });
  const push = { count: () => 1, notify: async (who, n) => { pushes.push(n); } };
  const auto = createAuto({ check, dir, base: () => "http://local", fetchImpl, runner, push, brain, balance: async () => have, tz: () => TZ, now: () => clock });
  // the runner's polling timers don't hold the process open by themselves
  const keep = setInterval(() => {}, 1000);
  return { auto, brain, pushes, calls, runner, done: () => clearInterval(keep), set: (t) => { clock = t; }, credits: (n) => { have = n; } };
}

test("schedule times are in the owner's time zone, also across daylight saving", () => {
  const from = at("2026-12-17T03:00:00Z");
  assert.equal(nextRun({ repeat: "daily", time: "18:00" }, TZ, from), at("2026-12-17T07:00:00Z"));
  assert.equal(nextRun({ repeat: "daily", time: "09:00" }, TZ, from), at("2026-12-17T22:00:00Z"));
  assert.equal(nextRun({ repeat: "weekly", time: "09:00", days: [1] }, TZ, from), at("2026-12-20T22:00:00Z"));
  assert.equal(nextRun({ repeat: "daily", time: "18:00" }, TZ, at("2027-06-10T00:00:00Z")), at("2027-06-10T08:00:00Z"));
  assert.equal(nextRun({ repeat: "once", time: "09:00", date: "2026-12-01" }, TZ, from), null);
  assert.throws(() => readWhen({ repeat: "once", time: "09:00", date: "2026-12-01" }, TZ, from), /passed/);
  assert.throws(() => readWhen({ repeat: "daily", time: "six" }, TZ, from), /HH:MM/);
});

test("a reminder notifies at its time, once, and comes back the next day", async () => {
  const t = make();
  t.auto.run("set_reminder", { title: "Post today's video", repeat: "daily", time: "18:00" });
  await t.auto.tick();
  assert.equal(t.pushes.length, 0);
  t.set(at("2026-12-17T07:00:30Z"));
  await t.auto.tick(); await t.auto.tick();
  assert.deepEqual(t.pushes.map((n) => [n.title, n.body]), [["Reminder", "Post today's video"]]);
  assert.equal(t.auto.list()[0].next, at("2026-12-18T07:00:00Z"));
  assert.deepEqual(t.auto.inbox().map((m) => m.text), ["Reminder: Post today's video"]); // waits to be shown as a message from Core
  t.done();
});

test("a scheduled video does nothing until the owner turns it on", async () => {
  const t = make(), extras = {};
  const out = t.auto.run("schedule_video", { title: "Daily story", topic: "lighthouses", repeat: "daily", time: "18:00", post_to: "youtube" }, extras);
  assert.equal(out.schedule.on, false);
  assert.deepEqual(extras.auto.post, { platform: "youtube", privacy: "private" });
  t.set(at("2026-12-19T07:01:00Z"));
  await t.auto.tick();
  assert.equal(t.calls.length, 0);
  t.done();
});

test("turned on, it writes, plans, makes, stitches and posts by itself", async () => {
  const t = make();
  const it = t.auto.create({ kind: "video", title: "Daily story", topic: "lighthouses", repeat: "daily", time: "18:00", post_to: "youtube", privacy: "unlisted" });
  t.auto.change(it.id, "on");
  t.set(at("2026-12-17T07:00:30Z"));
  await t.auto.tick();
  await until(() => { const r = [...t.runner.runs.values()][0]; return r && r.status !== "running"; });
  await t.auto.tick();
  const post = t.calls.filter((c) => c.path === "/api/core/post");
  assert.deepEqual(post.map((c) => c.body), [{ confirm: true, platform: "youtube", privacy: "unlisted", id: "story-abc123abc123", title: "The letter", description: "lighthouses" }]);
  assert.equal(t.calls.filter((c) => c.path === "/api/generate").length, 2);
  assert.deepEqual(t.calls.find((c) => c.path === "/api/stitch").body.narration.lines, ["He climbed.", "Then he read it."]);
  assert.match(t.auto.list()[0].last.text, /made, checked and posted/);
  assert.match(t.brain.text(), /Daily story.*made, checked and posted/);
  t.done();
});

test("a scheduled run waits for Turn on, then Core does the task and messages the result", async () => {
  const t = make();
  const out = t.auto.run("schedule_run", { title: "Morning ideas", task: "Check what is viral and give me 3 ideas", repeat: "daily", time: "18:00" });
  assert.equal(out.schedule.on, false);
  t.auto.change(out.schedule.id, "on");
  t.set(at("2026-12-17T07:00:30Z"));
  await t.auto.tick();
  await until(() => t.auto.inbox().length);
  const asked = t.calls.find((c) => c.path === "/api/scripts").body;
  assert.equal(asked.scheduled, true);
  assert.match(asked.messages[0].content, /^Check what is viral/);
  assert.match(t.auto.inbox()[0].text, /lighthouse keeper/);
  assert.equal(t.auto.list()[0].next, at("2026-12-18T07:00:00Z"));
  t.done();
});

test("a scheduled map video is researched, narrated, checked and then posted", async () => {
  const seen = [], t = make({ check: async (id) => { seen.push(id); return { ok: true }; } });
  const it = t.auto.create({ kind: "video", style: "map", title: "Morning map", topic: "trade routes", repeat: "daily", time: "18:00", post_to: "youtube" });
  assert.deepEqual([it.style, it.seconds, it.credits], ["map", 45, 50]);
  t.auto.change(it.id, "on");
  t.set(at("2026-12-17T07:00:30Z"));
  await t.auto.tick();
  await until(() => t.calls.some((c) => c.path === "/api/mapdoc/render"));
  await new Promise((r) => setTimeout(r, 50));
  await t.auto.tick();
  assert.deepEqual(seen, ["map-aaaabbbbcccc"]);
  assert.match(t.auto.inbox().at(-1).text, /^Video successfully posted to YouTube \(private\): "The tea road"/);
  assert.deepEqual(t.calls.find((c) => c.path === "/api/core/post").body.id, "map-aaaabbbbcccc");
  assert.equal(t.calls.find((c) => c.path === "/api/explainer/script").body.research, true);
  t.done();
});

test("a video that fails its check is not posted, and Core says why", async () => {
  const t = make({ check: async () => verdict({ audio: false, audioStatus: "missing", issues: [] }) });
  const it = t.auto.create({ kind: "video", style: "map", title: "Morning map", repeat: "daily", time: "18:00", post_to: "youtube" });
  t.auto.change(it.id, "on");
  t.set(at("2026-12-17T07:00:30Z"));
  await t.auto.tick();
  await until(() => t.calls.some((c) => c.path === "/api/mapdoc/render"));
  await new Promise((r) => setTimeout(r, 50));
  await t.auto.tick();
  assert.ok(!t.calls.some((c) => c.path === "/api/core/post"));
  assert.match(t.auto.inbox().at(-1).text, /did not pass the check, so I did not post it: it has no sound/);
  t.done();
});

test("a map script never narrates its own instructions", () => {
  const { sentences, unmeta } = require("../lib/formats/mapdoc");
  assert.equal(unmeta("Thus tea moved from court to common life, answering the hook."), "Thus tea moved from court to common life.");
  assert.equal(unmeta("It reached London, which answers our opening question."), "It reached London.");
  assert.equal(unmeta("He hung the net on a fishing hook."), "He hung the net on a fishing hook.");
  assert.deepEqual(sentences("Ships left the port of Macau. Tea moved to common life, answering the hook."), ["Ships left the port of Macau.", "Tea moved to common life."]);
});

test("what counts as fit to post", () => {
  assert.ok(verdict({ audio: true, audioStatus: "present", issues: [{ code: "static", severity: "info" }] }).ok);
  assert.match(verdict({ audio: true, issues: [{ code: "frozen", severity: "warning", problem: "the picture is frozen for 14.0 s" }] }).why, /frozen/);
  assert.match(verdict({ audio: true, issues: [{ code: "duration", severity: "fail", problem: "lasts 9.0 s, 45 s was asked for" }] }).why, /lasts 9/);
  assert.ok(!verdict({ status: "unchecked" }).ok);
});

test("a video that would cost more than its limit is not made", async () => {
  const t = make({ director: 0.97 });
  const it = t.auto.create({ kind: "video", title: "Pricey", repeat: "daily", time: "18:00", credits: 100 });
  t.auto.change(it.id, "on");
  t.set(at("2026-12-17T07:00:30Z"));
  await t.auto.tick();
  await until(() => t.auto.list()[0].last);
  assert.match(t.auto.list()[0].last.text, /10\d credits/);
  assert.ok(!t.calls.some((c) => c.path === "/api/generate"));
  t.done();
});

test("with too few credits nothing is even written, and a run missed for hours is skipped", async () => {
  const t = make({ credits: 40 });
  const it = t.auto.create({ kind: "video", title: "Broke", repeat: "daily", time: "18:00" });
  t.auto.change(it.id, "on");
  t.set(at("2026-12-17T07:00:30Z"));
  await t.auto.tick();
  await until(() => t.auto.list()[0].last);
  assert.match(t.auto.list()[0].last.text, /only 40 credits/);
  t.credits(500);
  t.set(at("2026-12-18T12:00:00Z"));
  await t.auto.tick();
  assert.match(t.auto.list()[0].last.text, /skipped/);
  assert.equal(t.calls.length, 0);
  t.done();
});

test("the low-credit alert fires once below 70, and again only after a top-up", async () => {
  const t = make({ credits: 65 });
  await t.auto.checkCredits(); await t.auto.checkCredits();
  assert.equal(t.pushes.length, 1);
  assert.match(t.pushes[0].body, /65 credits left/);
  t.credits(900); await t.auto.checkCredits();
  t.credits(12); await t.auto.checkCredits();
  assert.equal(t.pushes.length, 2);
  t.auto.setAlert(0); t.credits(1); await t.auto.checkCredits();
  assert.equal(t.pushes.length, 2);
  t.done();
});

test("the brain is a markdown file Core adds to, reads back and forgets from; the owner can edit it", () => {
  const dir = tmp(), b = createBrain(dir, { seed: () => ["Their channel is called Driftspace"] });
  assert.ok(b.add("Twist endings get the most views", "works").ok);
  assert.ok(b.add("Never use horror music", "rules").ok);
  assert.ok(!b.add("never use horror music").ok);
  const md = fs.readFileSync(path.join(dir, "agent", "brain.md"), "utf8");
  assert.match(md, /## About you\n- Their channel is called Driftspace/);
  assert.match(md, /## Rules\n- Never use horror music/);
  assert.match(b.promptText(), /What works:\n2\. Twist endings/);
  assert.ok(b.forget("horror").ok);
  b.replace("## What to avoid\n- talking animals\n");
  assert.deepEqual(b.list(), [{ n: 1, text: "talking animals", section: "avoid" }]);
});

test("a planned week puts one video on each day, all off, and planning again replaces only untouched ones", () => {
  const t = make(), five = [1, 2, 3, 4, 5].map((n) => ({ title: "Idea " + n, hook: "Hook " + n, seconds: 60 }));
  t.auto.planWeek([{ ...five[0], date: "2026-12-19", time: "09:30" }, { ...five[1], date: "2020-01-01" }, ...five.slice(2)]);
  let w = t.auto.week();
  assert.deepEqual(w.days.map((d) => d.date.slice(8)), ["17", "18", "19", "20", "21", "22", "23"]);
  assert.deepEqual(w.days.map((d) => d.items.map((x) => x.title + " " + x.time)), [[], [], ["Idea 1 09:30", "Idea 2 18:00"], ["Idea 3 18:00"], ["Idea 4 18:00"], ["Idea 5 18:00"], []]);
  assert.ok(t.auto.list().every((x) => !x.on && !x.next));
  t.auto.change(w.days[3].items[0].id, "on");
  t.auto.run("set_reminder", { title: "Reply to comments", repeat: "daily", time: "08:00" });
  t.auto.run("set_reminder", { title: "New year", repeat: "once", date: "2027-01-01", time: "08:00" });
  t.auto.planWeek(five.slice(0, 3));
  w = t.auto.week();
  assert.equal(t.auto.list().filter((x) => x.kind === "video").length, 4);
  assert.deepEqual(w.days.map((d) => d.items.filter((x) => x.kind === "reminder").length), [0, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(w.later.map((x) => x.title), ["New year"]);
  t.done();
});
