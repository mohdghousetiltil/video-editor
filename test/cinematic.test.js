// Zelva Cinematic: the story-wide camera plan. Plain deterministic code; no provider, no cost.
const test = require("node:test"), assert = require("node:assert/strict");
const cin = require("../lib/cinematic"), camera = require("../lib/camera");

const story = () => [{ seconds: 5 }, { seconds: 5, beat: "situation" }, { seconds: 6, beat: "discovery" }, { seconds: 5, speaking: true }, { seconds: 5, beat: "incident" },
  { seconds: 5, beat: "escalation" }, { seconds: 4, beat: "turn" }, { seconds: 7, beat: "payoff" }, { seconds: 5, beat: "resolution" }];

test("plan: the same story gives the same plan, and every move is a valid camera description", () => {
  const a = cin.plan(story()), b = cin.plan(story());
  assert.deepEqual(a, b);
  for (const s of a.shots) assert.ok(camera.parse(s.camera).camera, s.move);
  assert.equal(a.shots.length, 9);
});

test("plan: it follows the story, not a quota: opening, ending, conversation, beats", () => {
  const p = cin.plan(story()).shots;
  assert.equal(p[0].move, "track_right", "opens on a sideways track");
  assert.equal(p[8].move, "crane_up", "ends on a crane up");
  assert.equal(p[1].move, "crane_reveal", "a new place is revealed");
  assert.equal(p[2].move, "push_in", "a discovery pushes in");
  assert.ok(["drift", "static"].includes(p[3].move), "a conversation is not thrown around");
  assert.equal(p[6].purpose, "twist");
  assert.equal(cin.plan(story(), { opening: "crane", ending: "static" }).shots[8].move, "static", "asked-for ending wins");
  assert.equal(cin.plan(story(), { opening: "crane" }).shots[0].move, "crane_up");
});

test("plan: stillness is allowed (calm dialogue), and moves vary instead of repeating", () => {
  assert.equal(cin.plan(story(), { intensity: "calm" }).shots[3].move, "static");
  const kinds = cin.plan(story()).summary.moves;
  assert.ok(Object.keys(kinds).length >= 6, "varied");
  const same = Array.from({ length: 8 }, () => ({ seconds: 5, beat: "discovery" }));
  const m = cin.plan(same).shots.map((s) => s.move);
  for (let i = 2; i < m.length; i++) assert.ok(!(m[i] === m[i - 1] && m[i] === m[i - 2]), "never three of the same move in a row");
});

test("plan: sideways tracks alternate, but a scene that carries on keeps its direction", () => {
  const t = cin.plan(Array.from({ length: 5 }, () => ({ seconds: 5, beat: "goal" })), { tracking: "high" }).shots.map((s) => s.move).filter((m) => /^track_(left|right)$/.test(m));
  assert.ok(t.length >= 2); assert.notEqual(t[0], t[1]);
  const c = cin.plan([{ seconds: 5 }, { seconds: 5, beat: "action", continues: true }, { seconds: 5, beat: "action", continues: true }]).shots;
  assert.equal(c[1].move, c[0].move, "a continued scene keeps the sideways direction");
});

test("push-in limit: slowed to stay within 2x; past it even at the slowest is a warning, not a silent change", () => {
  assert.ok(cin.zoomFactor("dramatic_push_in", "medium", 15) > 2);
  const p = cin.plan([{ seconds: 5 }, { seconds: 15, beat: "turn" }, { seconds: 5 }]);
  const x = p.shots[1]; assert.ok(cin.zoomFactor(x.move, x.camera.speed, 15) <= 2); assert.match(x.why, /within 2x/);
  const long = cin.plan([{ seconds: 5 }, { seconds: 40, beat: "discovery" }, { seconds: 5 }]);
  assert.ok(long.notes.some((n) => n.level === "warning" && /goes past 2x/.test(n.text)));
  assert.equal(cin.plan([{ seconds: 5 }, { seconds: 15, beat: "turn" }, { seconds: 5 }], { pushInLimit: 99 }).settings.pushInLimit, 3, "the limit is bounded");
});

test("framing: a close-up is not given a pull-back; a long shot for the rhythm is noted", () => {
  const p = cin.plan([{ seconds: 5 }, { seconds: 5, beat: "twist", tight: true }, { seconds: 5, beat: "turn", tight: true }, { seconds: 5 }]);
  for (const s of p.shots.slice(1, 3)) assert.ok(!["pull_out", "dolly_out", "track_back", "crane_down"].includes(s.move));
  assert.ok(cin.plan([{ seconds: 5 }, { seconds: 15, beat: "goal" }, { seconds: 5 }], { rhythm: "fast" }).notes.some((n) => /long for a "fast" rhythm/.test(n.text)));
});

test("whips: none when off, matched to the shot's direction, never into a conversation or a continued scene", () => {
  assert.equal(cin.plan(story(), { whip: "off" }).summary.whips, 0);
  const many = Array.from({ length: 24 }, (_, i) => ({ seconds: 4, beat: i % 2 ? "action" : "goal", speaking: i === 5, continues: i === 9 }));
  const p = cin.plan(many, { whip: "strong" });
  assert.ok(p.summary.whips >= 2);
  p.shots.forEach((s, i) => { if (!s.whipAfter) return; assert.ok(!many[i + 1].continues && !many[i].speaking && !many[i + 1].speaking && i !== 0);
    if (s.move === "track_right") assert.equal(s.whipAfter.direction, "right"); if (s.move === "track_left") assert.equal(s.whipAfter.direction, "left"); });
  assert.ok(cin.plan(many, { whip: "light" }).summary.whips < p.summary.whips);
});

test("settings: unknown values fall back to the defaults, nothing is invented", () => {
  const s = cin.settings({ intensity: "wild", whip: "strong", pushInLimit: "x", useReference: "yes" });
  assert.equal(s.intensity, "balanced"); assert.equal(s.whip, "strong"); assert.equal(s.pushInLimit, 2); assert.equal(s.useReference, false);
});

test("route: the plan comes back with no AI call; no shots is refused", async () => {
  const handler = require("../routes/camera")({ send: (r, c, b) => { r.code = c; r.body = b; }, readBody: async (q) => q.body });
  const call = async (body) => { const res = {}; await handler({ method: "POST", body }, res, { pathname: "/api/camera/cinematic" }); return res; };
  const ok = await call({ shots: story(), settings: { rhythm: "fast" } });
  assert.equal(ok.code, 200); assert.equal(ok.body.shots.length, 9); assert.equal(ok.body.settings.rhythm, "fast");
  assert.equal((await call({ shots: [] })).code, 400);
});
