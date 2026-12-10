"use strict";
// The stickman engine's motion: a load that resists, a figure placed from it, chapters that show different things, a camera with reasons,
// and quality checks that catch what is wrong. No model and no network: everything is drawn by code.
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../lib/studio/manifest");
const T = require("../lib/studio/templates");
const R = require("../lib/studio/renderers");
const Q = require("../lib/studio/motion-qc");
const sk = require("../lib/studio/stickman");
const D = require("../lib/studio/director");

const weight = (a = "9:16") => { const n = M.normalise(T.build("weight", {}, a)); assert.ok(n.ok, n.errors.join("; ")); return n.manifest; };
const solo = (track, extra = {}, items = [], cam = { move: "static" }, aspect = "16:9") => M.normalise({ aspect, characters: [{ id: "h", name: "H" }], scenes: [{ renderer_type: "procedural_stickman", duration: 5, character_ids: ["h"], camera: cam, render_configuration: { look: "toon", environment: { kind: "void", items }, actors: [{ character_id: "h", track }], ...extra } }] }).manifest;

test("the film is four chapters and a payoff, 22 s, and each shows something different", () => {
  const m = weight();
  assert.equal(m.scenes.length, 5); assert.equal(Math.round(m.scenes.reduce((s, x) => s + x.duration, 0)), 22);
  const sig = (s) => JSON.stringify([s.camera.move, s.render_configuration.environment.items.map((i) => i.type + (i.color || "")), s.render_configuration.actors[0].track.map((t) => t.action)]);
  assert.equal(new Set(m.scenes.map(sig)).size, 5, "no two scenes share a composition");
  assert.deepEqual(m.scenes.map((s) => s.camera.move), ["reveal", "follow", "dolly", "low", "follow"]);
  assert.ok(m.scenes.every((s) => s.story && s.story.purpose && s.story.event && s.story.payoff), "every scene says why it exists");
  const acts = new Set(m.scenes.flatMap((s) => s.render_configuration.actors[0].track.map((t) => t.action)));
  for (const a of ["look", "react", "point", "walk", "grab", "brace", "drag", "exhaust", "flex", "slip", "fall", "celebrate"]) assert.ok(acts.has(a), a);
  const exps = new Set(m.scenes.flatMap((s) => s.render_configuration.actors[0].track.map((t) => t.expression)));
  for (const e of ["confused", "surprised", "determined", "frustrated", "exhausted", "confident", "afraid", "relieved"]) assert.ok(exps.has(e), e);
});

test("the load resists: it holds while the pull builds, then breaks free; the figure moves only when it does", () => {
  const m = weight(), s = m.scenes[1], d = R.prepare(s, m), L = s.render_configuration.pull.L;
  const at = (t) => d.probe(t);
  // before the pull starts, and while it builds (3.3 s to 4.2 s), the block barely moves and the strain climbs
  assert.equal(at(3.0).block.x, at(3.2).block.x);
  const stuck = [3.4, 3.7, 4.1].map((t) => at(t));
  assert.ok(stuck[2].block.x - stuck[0].block.x < 10, "it only creeps");
  assert.ok(stuck[2].block.strain > stuck[0].block.strain, "the pull builds");
  // then it breaks free and slides, and the strain eases
  assert.ok(at(4.9).block.x - at(4.2).block.x > 40, "it moves once free");
  assert.ok(at(4.2).block.strain > at(4.95).block.strain);
  // the figure is placed from the block, so the rope length never changes while pulling
  for (const t of [3.4, 4.0, 4.6, 4.95]) { const p = at(t); assert.ok(Math.abs(p.actors[0].x - p.block.x - L) < 0.01, "rope length at " + t); }
  // no sliding feet: while the block is stuck, the planted foot stays put on the floor
  const feet = [3.45, 3.6, 3.8, 4.0].map((t) => at(t).actors[0].feet);
  const back = feet.map((f) => Math.min(f[0][0], f[1][0]));
  assert.ok(Math.max(...back) - Math.min(...back) < 14, "feet dig in");
  for (const f of feet) assert.ok(Math.max(f[0][1], f[1][1]) >= at(3.5).floor - 1, "a foot is on the ground");
});

test("his pose changes through the pull: approach, grab, take up the slack, brace, drag, with the body leaning harder as the strain rises", () => {
  const m = weight(), s = m.scenes[1], d = R.prepare(s, m);
  const seq = [0.5, 1.5, 2.4, 3.0, 4.0].map((t) => d.probe(t).actors[0]);
  assert.deepEqual(seq.map((a) => a.action), ["walk", "grab", "walk", "brace", "drag"]);
  const poses = new Set(seq.map((a) => JSON.stringify([a.hands.map((h) => h.map(Math.round)), a.feet.map((f) => f.map(Math.round))])));
  assert.equal(poses.size, 5, "five different poses");
  const lean = [3.35, 3.8, 4.2].map((t) => d.probe(t).actors[0].lean);
  assert.ok(lean[1] > lean[0] && lean[2] > lean[0], "he leans in as the load holds: " + lean.map((x) => x.toFixed(2)));
  // he reacts: expression changes at meaningful points
  const faces = [0.5, 1.5, 3.6].map((t) => d.probe(t).actors[0].expression);
  assert.ok(new Set(faces).size >= 2, faces.join(","));
});

test("each chapter has its own event: discipline pulls twice and rests, ego leaves the rope and falls, the payoff reaches the flag", () => {
  const m = weight(), P = (i, t) => R.prepare(m.scenes[i], m).probe(t);
  const dis = m.scenes[2], dd = R.prepare(dis, m);
  assert.equal(dis.render_configuration.pull.segs.length, 2);
  assert.ok(dd.probe(2.0).block.x > dd.probe(0.1).block.x && dd.probe(5).block.x > dd.probe(2.2).block.x, "two separate advances");
  assert.equal(dd.probe(2.0).block.x, dd.probe(2.4).block.x, "and a rest between them");
  const ego = R.prepare(m.scenes[3], m);
  assert.equal(ego.probe(0.1).block.x, ego.probe(4.4).block.x, "the block never moves in the ego chapter");
  assert.ok(ego.probe(1.5).actors[0].action === "flex" && ego.probe(3.4).actors[0].action === "slip" && ego.probe(4.2).actors[0].action === "fall");
  const pay = R.prepare(m.scenes[4], m), end = pay.probe(4.4);
  assert.ok(end.block.prog > 0.99, "the block arrives");
  assert.ok(Math.abs(end.actors[0].x - end.goalX) < 160, "and he is at the flag");
  const svg = pay.frame(4.3); assert.ok(/<rect x="-6" y="-3.5"/.test(svg), "confetti at the payoff");
});

test("the camera has a reason for each move: a reveal opens from his face to the goal, follow frames both him and the load, low looks up", () => {
  const m = weight(), p = (i, t) => R.prepare(m.scenes[i], m).probe(t);
  const a = p(0, 0.05).camera, b = p(0, 2.95).camera;
  assert.ok(a.s > 2 && b.s < 1.1, "from a close-up to a wide shot");
  assert.ok(b.cx > a.cx, "and across towards the goal");
  for (const t of [0.5, 2.5, 4.5]) { const q = p(1, t), hw = q.SW / q.camera.s / 2; assert.ok(q.block.x > q.camera.cx - hw - 40, "the load stays in frame while following at " + t); assert.ok(q.actors[0].x < q.camera.cx + hw, "and so does he"); }
  const low = p(3, 2).camera, med = p(1, 2).camera; assert.ok(low.cy > 0 && low.s !== med.s);
});

test("depth: the far layers move more slowly than the ground when the camera moves", () => {
  const m = solo([{ t: 0, action: "walk", x: 0.2, to: 0.8 }], {}, [{ type: "peaks", x: 0.5, y: 0, w: 1.6, h: 0.4 }], { move: "follow", amount: 0.1 });
  const d = R.prepare(m.scenes[0], m), shift = (t) => Number((d.frame(t).match(/<g transform="translate\((-?[\d.]+) 0\)"><polygon/) || [])[1]);
  assert.notEqual(shift(0.2), shift(4.5), "the mountains slide");
  const cam0 = d.probe(0.2).camera.cx, cam1 = d.probe(4.5).camera.cx;
  assert.ok(Math.abs(shift(4.5) - shift(0.2)) < Math.abs(cam1 - cam0), "but less than the camera does");
});

test("body and face: every expression draws, and the chapter title fits inside the safe margins in every shape", () => {
  for (const e of sk.EXPRESSIONS) { const m = solo([{ t: 0, action: "stand", x: 0.5, expression: e }]); const svg = R.prepare(m.scenes[0], m).frame(1); assert.ok(!/NaN|undefined/.test(svg), e); }
  for (const a of ["9:16", "16:9", "1:1"]) {
    const m = weight(a), d = R.prepare(m.scenes[2], m), svg = d.frame(1.2), size = Number((svg.match(/font-size="([\d.]+)"[^>]*fill="#ffffff">DISCIPLINE/) || [])[1]);
    assert.ok(size > 20, a + " title is drawn"); assert.ok("DISCIPLINE".length * size * 0.64 < d.W * 0.86, a + " title fits the width");
  }
  const m = weight(), d = R.prepare(m.scenes[2], m);
  assert.ok(/opacity="0\.\d+"><text/.test(d.frame(0.2)) && /opacity="1\.00"><text/.test(d.frame(1.2)), "eases in");
  assert.ok(!/>DISCIPLINE</.test(d.frame(3.9)), "and out");
});

test("quality checks pass the film and catch a frozen figure, a jump, a floating figure, a block that never moves, and a lost lead", () => {
  for (const a of ["9:16", "16:9", "1:1"]) { const r = Q.check(weight(a), R); assert.deepEqual(r.issues, [], a + ": " + r.warnings.join(" | ")); }
  const kinds = (m) => Q.check(m, R).issues.map((x) => x.kind);
  assert.ok(kinds(solo([{ t: 0, action: "stand", x: 0.5 }])).includes("frozen"));
  assert.ok(kinds(solo([{ t: 0, action: "stand", x: 0.1 }, { t: 2, action: "stand", x: 0.9 }])).includes("discontinuity"));
  assert.ok(kinds(solo([{ t: 0, action: "stand", x: 0.5, y: 0.3 }])).includes("contact"));
  assert.ok(kinds(solo([{ t: 0, action: "drag", x: 0.5 }], { pull: { x0: 0.2, L: 400, segs: [] } }, [{ type: "block", x: 0.2, w: 0.2, h: 0.2 }])).includes("static_object"));
  assert.ok(kinds(solo([{ t: 0, action: "walk", x: 0.02, to: 0.98 }], {}, [], { move: "zoom", amount: 0.5 })).includes("camera"), "a fixed zoom loses a walker");
  assert.ok(kinds(solo([{ t: 0, action: "stand", x: 0.5 }])).includes("missing_event"));
  const wide = solo([{ t: 0, action: "walk", x: 0.2, to: 0.8 }], { chapter: "A VERY LONG CHAPTER TITLE" }), r = Q.check(wide, R); assert.ok(!r.issues.some((x) => x.kind === "typography"), "a long title shrinks to fit rather than clipping");
  const short = solo([{ t: 0, action: "walk", x: 0.2, to: 0.8 }], { chapter: "HI" }); short.scenes[0].duration = 1; assert.ok(kinds(short).includes("typography"));
});

test("the checks are free: no render, no model, and well under a second for a whole film", () => {
  const t0 = Date.now(); Q.check(weight(), R); assert.ok(Date.now() - t0 < 1500);
});

test("the Director may name a shot and a story purpose for a beat, and never needs a second call for it", async () => {
  let calls = 0;
  const complete = async () => { calls++; return { text: JSON.stringify({ title: "T", characters: [{ id: "h", name: "H" }], beats: [{ narration: "He sees a light far away across the dark.", visual: "he looks up", kind: "action", camera: "reveal", story: { purpose: "Show the goal", event: "he looks up", emotion: "wonder", payoff: "the goal is far" }, actors: [{ character: "h", steps: [{ t: 0, action: "look", x: 0.4, expression: "confused" }] }], environment: { kind: "void", items: [] } }] }), provider: "test", model: "test" }; };
  const out = await D.plan({ brief: "A man sees a light far away and decides to walk to it.", aspect: "16:9", approach: "procedural", narration: false, complete });
  assert.ok(out.ok, (out.errors || []).join("; ")); assert.equal(calls, 1);
  const sc = out.manifest.scenes[0]; assert.equal(sc.camera.move, "reveal"); assert.equal(sc.story.purpose, "Show the goal"); assert.equal(sc.story.event, "he looks up");
  assert.equal(sc.render_configuration.actors[0].track[0].expression, "confused");
});

test("nothing wobbles: the same time always draws the same picture, and the scene cache changes only when the scene does", () => {
  const m = weight(), d = R.prepare(m.scenes[1], m); assert.equal(d.frame(2.2), d.frame(2.2));
  const h = (mm) => M.sceneHash(mm, mm.scenes[1]), base = h(m), m2 = JSON.parse(JSON.stringify(m));
  assert.equal(h(JSON.parse(JSON.stringify(m))), base);
  m2.scenes[1].render_configuration.pull.segs[0].dx += 0.01; assert.notEqual(h(m2), base);
});
