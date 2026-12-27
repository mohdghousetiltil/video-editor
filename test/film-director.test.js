// The Director in a background run: it checks every finished shot, suggests or makes a remake, keeps the best take, and
// never goes past the owner's limit. No network and no AI: the app's own endpoints are played by a fake fetch.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createBgRun } = require("../lib/bgrun");
const { createFilms } = require("../lib/film-record");
const { parse, createShotDirector } = require("../lib/shot-director");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "filmdir-"));
const reply = (status, j) => ({ ok: status < 300, status, json: async () => structuredClone(j) });
const until = async (f) => { for (let i = 0; i < 600; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 5)); } throw new Error("timed out"); };
const KEEP = { verdict: "keep", score: 8, summary: "Good", issues: [], fix: "", cost: 0.004 };
const REDO = (score = 3) => ({ verdict: "remake", score, summary: "She never opens the door", issues: [{ category: "wrong-action", severity: "fail", reason: "door stays shut" }], fix: "She opens the door wide.", cost: 0.004 });

// verdicts: what the Director says of each clip, by job id; costs / fail / refuse: the same way
function server({ verdicts = {}, cost = 0.5, costs = {}, fail = {}, refuse = {}, check } = {}) {
  const calls = []; let n = 0, stitched = null;
  const fetchImpl = async (url, o) => {
    const p = url.replace("http://x", ""), body = o.body ? JSON.parse(o.body) : null; calls.push({ m: o.method, p, body });
    if (p === "/api/generate") { const id = "job" + ++n; return refuse[id] ? reply(402, { error: refuse[id] }) : reply(200, { id, ownVoice: id === "job2" }); }
    let m;
    if ((m = p.match(/^\/api\/jobs\/(\w+)$/))) return reply(200, fail[m[1]] ? { status: "failed", error: fail[m[1]] } : { status: "completed", cost: m[1] in costs ? costs[m[1]] : cost });
    if (p === "/api/film/check") return check ? check(body) : reply(200, verdicts[body.job] || KEEP);
    if (p === "/api/stitch") { stitched = body; return reply(202, { id: "st1" }); }
    if (p === "/api/stitch/st1") return reply(200, { status: "completed", url: "/api/final/st1" });
    return reply(404, { error: "nope" });
  };
  return { fetchImpl, calls, sent: () => calls.filter((c) => c.p === "/api/generate"), checks: () => calls.filter((c) => c.p === "/api/film/check"), stitched: () => stitched };
}
function mk(srv, dir = tmp()) {
  const films = createFilms({ file: path.join(dir, "films.json") });
  return { dir, films, r: createBgRun({ file: path.join(dir, "runs.json"), films, base: () => "http://x", fetchImpl: srv.fetchImpl, pollMs: 3, stitchPollMs: 3 }) };
}
const scene = (extra = {}) => ({ sid: extra.sid, body: { prompt: "she opens a door", model: "m", duration: 5, seed: 10, shot: { from: "outside", to: "inside" }, production: { id: "p1", shot: extra.sid } }, ...extra });
const go = async (r, plan) => { const v = r.start({ title: "Door", stitch: {}, film: { project: "p1", goal: "a door story" }, ...plan }, { who: "owner" }); await until(() => r.get(v.id, "owner").status !== "running"); return r.get(v.id, "owner"); };

test("off: nothing is checked and nothing changes", async () => {
  const srv = server(), { r } = mk(srv), out = await go(r, { scenes: [scene()] });
  assert.equal(out.status, "done"); assert.equal(srv.checks().length, 0); assert.equal(out.director, undefined);
});

test("check: a bad shot is only reported, never remade", async () => {
  const srv = server({ verdicts: { job1: REDO() } }), { r } = mk(srv), out = await go(r, { director: { mode: "suggest" }, scenes: [scene()] });
  assert.equal(srv.sent().length, 1);
  assert.equal(out.scenes[0].director.verdict, "remake"); assert.match(out.scenes[0].director.fix, /door wide/);
  assert.equal(out.status, "done"); assert.equal(out.director.spent, 0.004);
});

test.skip("fix: the bad shot is made again with the fix, and the better take goes in the film with its own voice flag [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  const srv = server({ verdicts: { job1: REDO() } }), { r, films } = mk(srv), out = await go(r, { director: { mode: "fix", limit: 1 }, scenes: [scene({ sid: "a" })] });
  const [first, again] = srv.sent().map((c) => c.body);
  assert.equal(first.boost, undefined); assert.equal(again.boost, "She opens the door wide."); assert.notEqual(again.seed, first.seed); assert.equal(again.production.remake_of, "job1");
  assert.deepEqual(srv.stitched().ids, ["job2"]); assert.deepEqual(srv.stitched().native, [true]);
  assert.equal(out.scenes[0].cost, 1, "both takes are in the scene's cost"); assert.equal(out.director.remakes, 1);
  assert.equal(out.director.spent, 0.508, "one remake and two checks; the first take is the film's own price");
  assert.deepEqual(out.scenes[0].director.others.map((t) => t.id), ["job1"]);
  const f = films.get("owner", "p1");
  assert.equal(f.status, "done"); assert.equal(f.goal, "a door story"); assert.equal(f.shots[0].chosen, "job2"); assert.equal(f.film, "story-st1");
  assert.deepEqual(f.shots[0].takes.map((t) => [t.id, t.by, t.verdict]), [["job1", "first", "remake"], ["job2", "director", "keep"]]);
  assert.equal(f.spent.video, 1); assert.equal(f.spent.checks, 0.008);
});

test.skip("fix: at most two remakes, and the best of them is used even when the last is worse [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  const srv = server({ verdicts: { job1: REDO(2), job2: REDO(5), job3: REDO(1) } }), { r } = mk(srv), out = await go(r, { director: { mode: "fix", limit: 9 }, scenes: [scene()] });
  assert.equal(srv.sent().length, 3); assert.deepEqual(srv.stitched().ids, ["job2"]);
  assert.equal(out.scenes[0].director.verdict, "remake"); assert.match(out.scenes[0].director.why, /already made again 2 times/);
});

test.skip("the limit holds when many shots want a remake at once [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  const srv = server({ check: () => reply(200, REDO()) }), { r } = mk(srv), out = await go(r, { director: { mode: "fix", limit: 1.3 }, scenes: Array.from({ length: 6 }, () => scene()) });
  assert.equal(srv.sent().length, 8, "six shots and the two remakes that fit");
  assert.ok(out.director.spent <= 1.3, "spent " + out.director.spent); assert.equal(out.status, "done");
  assert.ok(out.scenes.some((s) => /limit/.test(s.director.why)));
});

test.skip("a remake that fails or is refused never costs the take that was there [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  for (const bad of [{ fail: { job2: "model said no" } }, { refuse: { job2: "Monthly cap reached" } }]) {
    const srv = server({ verdicts: { job1: REDO() }, ...bad }), { r } = mk(srv), out = await go(r, { director: { mode: "fix", limit: 2 }, scenes: [scene()] });
    assert.equal(out.status, "done"); assert.deepEqual(srv.stitched().ids, ["job1"]);
    assert.match(out.scenes[0].director.why, /earlier take is used/); assert.equal(out.director.spent, 0.004, "a remake that was not made is not counted");
  }
});

test.skip("an unknown price is never spent by itself, and a check that fails leaves the film alone [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  const a = server({ verdicts: { job1: REDO() }, costs: { job1: null } }), x = mk(a), o1 = await go(x.r, { director: { mode: "fix", limit: 5 }, scenes: [scene()] });
  assert.equal(a.sent().length, 1); assert.match(o1.scenes[0].director.why, /price is not known/);
  const b = server({ check: () => reply(502, { error: "down" }) }), y = mk(b), o2 = await go(y.r, { director: { mode: "fix", limit: 5 }, scenes: [scene()] });
  assert.equal(o2.status, "done"); assert.equal(b.sent().length, 1); assert.equal(o2.scenes[0].director.verdict, "unchecked");
});

test.skip("fix needs a limit; a chained shot starts from the take that was kept [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  const srv = server({ verdicts: { job1: REDO() } }), { r } = mk(srv);
  assert.throws(() => r.start({ stitch: {}, director: { mode: "fix" }, scenes: [scene()] }, { who: "owner" }), /how many credits/);
  await go(r, { director: { mode: "fix", limit: 2 }, scenes: [scene(), scene({ chain: true })] });
  assert.equal(srv.sent()[2].body.frame_from_job, "job2");
});

test("a restart while a remake was being sent: it is counted, not sent again, and the first take is used", async () => {
  const dir = tmp(), t = { id: "job1", cost: 0.5, ownVoice: false, quality: null, by: "first", ...REDO() };
  fs.writeFileSync(path.join(dir, "runs.json"), JSON.stringify({ g1234567: { id: "g1234567", who: "owner", title: "T", createdAt: Date.now(), status: "running", headers: {}, stitch: {}, director: { mode: "fix", limit: 1, spent: 0.004, checks: 0.004, remakes: 1 },
    scenes: [{ state: "submitting", id: null, hold: 0.5, takes: [t], body: { prompt: "x" }, want: { prompt: "x" } }] } }));
  const srv = server(), { r } = mk(srv, dir); r.resume(1);
  await until(() => r.get("g1234567", "owner").status !== "running");
  assert.equal(srv.sent().length, 0); assert.deepEqual(srv.stitched().ids, ["job1"]); assert.equal(r.get("g1234567", "owner").director.spent, 0.504);
});

test.skip("a technically broken clip needs no opinion [automatic remakes removed 2026-12-27: no paid run without a tap]", async () => {
  const srv = server(), real = srv.fetchImpl;
  srv.fetchImpl = async (u, o) => (u.endsWith("/api/jobs/job1") ? reply(200, { status: "completed", cost: 0.2, quality: { status: "fail", issues: [{ code: "black", severity: "fail", problem: "the picture is black" }] } }) : real(u, o));
  const { r } = mk(srv), out = await go(r, { director: { mode: "fix", limit: 1 }, scenes: [scene()] });
  assert.deepEqual(srv.checks().map((c) => c.body.job), ["job2"]); assert.deepEqual(srv.stitched().ids, ["job2"]); assert.equal(out.director.remakes, 1);
});

test("the film record keeps one film through several runs and never shows it to somebody else", async () => {
  const srv = server(), { r, films } = mk(srv);
  await go(r, { scenes: [scene({ sid: "a" }), scene({ sid: "b" })] });
  await go(r, { scenes: [{ sid: "a", have: { id: "job1" } }, scene({ sid: "b" })] });
  const f = films.get("owner", "p1"); assert.equal(films.list("owner").length, 1);
  assert.equal(f.shots[0].takes.length, 1); assert.equal(f.shots[1].takes.length, 2); assert.equal(f.shots[0].want, "she opens a door");
  assert.equal(films.get("guest", "p1"), null); assert.deepEqual(films.list("guest"), []);
});

test("the Director's answer: a remake must say what is wrong and what to ask for", () => {
  assert.equal(parse('{"verdict":"remake","score":2,"issues":[],"fix":"x"}').verdict, "unsure");
  assert.equal(parse(JSON.stringify({ ...REDO(), fix: "" })).verdict, "unsure");
  assert.equal(parse("sorry").verdict, "unsure"); assert.equal(parse(JSON.stringify(REDO())).verdict, "remake");
  assert.equal(parse('{"verdict":"keep","score":99}').score, null);
});

test("the same clip is asked about once", async () => {
  const dir = tmp(), clip = path.join(dir, "c.mp4"); fs.writeFileSync(clip, "clip"); let asked = 0; const heard = [];
  const run = async (args, cwd) => { fs.writeFileSync(path.join(cwd, args[args.length - 1]), "pic"); };
  const d = createShotDirector({ run, mediaDuration: async () => 4, ensureVideo: async () => clip, cacheDir: path.join(dir, "k"), model: () => "meta/x", onVerdict: (id, v) => heard.push(v.verdict),
    ask: async ({ messages }) => { asked++; assert.ok(messages[1].content.filter((c) => c.type === "image_url").length >= 6); return { text: JSON.stringify(KEEP), cost: 0.003 }; } });
  const q = { job: "j", want: { prompt: "a door" }, prev: "p" }, [a, b] = await Promise.all([d.check(q), d.check(q)]);
  assert.equal(asked, 1); assert.equal(a.cost + b.cost, 0.003); assert.deepEqual(heard, ["keep"]);
});

test("the Director never remakes a shot by itself, even in fix mode: one paid take per shot, and the reason is said", async () => {
  const srv = server({ verdicts: { job1: REDO() } }), { r } = mk(srv), out = await go(r, { director: { mode: "fix", limit: 5 }, scenes: [scene({ sid: "a" })] });
  assert.equal(srv.sent().length, 1, "only the take that was asked for");
  assert.equal(out.director.remakes || 0, 0);
  assert.equal(out.scenes[0].director.verdict, "remake"); assert.match(out.scenes[0].director.why, /tap Remake/);
});
