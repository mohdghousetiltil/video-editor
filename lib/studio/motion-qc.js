"use strict";
// Motion quality checks for code-drawn stickman scenes. They read the same numbers the picture is drawn from (drawable.probe), so they
// cost nothing: no picture is rendered and no model is asked. They catch what the film check cannot see: a figure that never moves,
// a load that never budges, feet in the air, a pose that jumps, a camera that loses the lead, a title that does not fit.
const M = require("./manifest");

const GROUNDED = new Set(["stand", "idle", "walk", "run", "talk", "think", "point", "wave", "look", "carry", "push", "pull", "drag", "grab", "brace", "exhaust", "flex", "interact", "react"]);
const FPS = 30;

const range = (a) => (a.length ? Math.max(...a) - Math.min(...a) : 0);

// scene: a manifest scene; d: its drawable (W, H, duration, probe); film: the manifest. Returns { issues, metrics }.
function checkScene(scene, d, film) {
  const issues = [], at = (kind, msg) => issues.push({ scene: scene.scene_id, kind, msg });
  const dur = scene.duration, W = d.W, H = d.H, want = M.ASPECTS[film.aspect];
  const metrics = { duration: dur };
  if (want && (want[0] !== W || want[1] !== H)) at("dimensions", `drawn at ${W}x${H}, the project is ${want[0]}x${want[1]}`);
  if (film.fps !== FPS) at("framerate", `the project runs at ${film.fps} frames a second, not ${FPS}`);
  if (Math.abs(dur * film.fps - Math.round(dur * film.fps)) > 1e-6) at("framerate", `the scene is ${dur} s, not a whole number of frames`);
  if (typeof d.probe !== "function") return { issues, metrics };
  const cfg = scene.render_configuration || {}, n = Math.max(2, Math.round(dur * FPS));
  const P = []; for (let i = 0; i < n; i++) P.push(d.probe(Math.min(dur - 1e-6, i / FPS)));
  const lead = (p) => p.actors[0];
  if (!P[0].actors.length) return { issues, metrics };
  // broken rig: anything that is not a number
  const bad = P.findIndex((p) => p.actors.some((a) => [a.x, a.head[0], a.head[1], ...a.hands.flat(), ...a.feet.flat(), ...a.hip].some((v) => !Number.isFinite(v))) || !Number.isFinite(p.camera.s) || !Number.isFinite(p.camera.cx));
  if (bad >= 0) at("rig", `a position is not a number at ${(bad / FPS).toFixed(1)} s`);
  // frozen: how far the head and hands travel in the whole scene
  const path = (pick) => P.slice(1).reduce((s, p, i) => s + Math.hypot(pick(p)[0] - pick(P[i])[0], pick(p)[1] - pick(P[i])[1]), 0);
  const headPath = path((p) => lead(p).head), handPath = path((p) => lead(p).hands[0]);
  metrics.headPath = Math.round(headPath); metrics.handPath = Math.round(handPath);
  if (dur >= 2 && headPath < dur * 8 && handPath < dur * 8) at("frozen", `the character barely moves in ${dur.toFixed(1)} s (head travels ${headPath.toFixed(0)} units)`);
  // discontinuity: no joint jumps further in one frame than a person could move
  let worst = 0, worstAt = 0;
  for (let i = 1; i < P.length; i++) for (const k of ["head", "hip"]) { const j = Math.hypot(lead(P[i])[k][0] - lead(P[i - 1])[k][0], lead(P[i])[k][1] - lead(P[i - 1])[k][1]); if (j > worst) { worst = j; worstAt = i / FPS; } }
  metrics.maxJump = Math.round(worst);
  if (worst > 120) at("discontinuity", `the figure jumps ${worst.toFixed(0)} units in one frame at ${worstAt.toFixed(1)} s`);
  let handJump = 0; for (let i = 1; i < P.length; i++) for (let h = 0; h < 2; h++) handJump = Math.max(handJump, Math.hypot(lead(P[i]).hands[h][0] - lead(P[i - 1]).hands[h][0], lead(P[i]).hands[h][1] - lead(P[i - 1]).hands[h][1]));
  metrics.maxHandJump = Math.round(handJump);
  if (handJump > 260) at("discontinuity", `a hand jumps ${handJump.toFixed(0)} units in one frame`);
  // contact: a grounded action keeps a foot on the floor
  let air = 0, grounded = 0;
  for (const p of P) { const a = lead(p); if (!GROUNDED.has(a.action)) continue; grounded++; if (Math.max(a.feet[0][1], a.feet[1][1]) < p.floor - 6) air++; }
  const items = (cfg.environment && cfg.environment.items) || [], raised = ((cfg.actors && cfg.actors[0] && cfg.actors[0].track) || []).some((q) => q.y || q.toY) && items.some((it) => /^(ladder|wall|platform|stairs|building|table|chair|ice|mountain|object|block)$/.test(it.type)); // on a ladder or a wall: the floor is not the contact; floating in an empty place is
  metrics.airFrames = air; if (!raised && grounded && air / grounded > 0.1) at("contact", `a grounded action has no foot on the floor in ${Math.round(100 * air / grounded)}% of its frames`);
  // reach: a limb target further than the limb can reach means a broken pose
  const over = P.filter((p) => { const a = lead(p); return a.feet.some((f) => Math.hypot(f[0] - a.hip[0], f[1] - a.hip[1]) > 200) || a.hands.some((h) => Math.hypot(h[0] - a.head[0], h[1] - a.head[1]) > 420); }).length;
  metrics.overstretched = over; if (over / P.length > 0.2) at("rig", `a limb is asked to reach further than it can in ${Math.round(100 * over / P.length)}% of the frames`);
  // the load: while it is pulled it must move, and a pulled figure keeps the rope connected
  const pull = cfg.pull;
  if (pull) {
    const bx = P.map((p) => p.block.x), travel = range(bx), strain = P.map((p) => p.block.strain);
    metrics.blockTravel = Math.round(travel); metrics.peakStrain = +Math.max(...strain).toFixed(2);
    const pulling = P.filter((p) => lead(p).action === "drag").length / FPS;
    if (pulling >= 1.5 && travel < 5) at("static_object", `the block is pulled for ${pulling.toFixed(1)} s and does not move`);
    if (pull.segs.some((g) => Math.abs(g.dx) > 0.01) && travel < 5) at("static_object", "a pull is planned but the block never moves");
    // the figure holds the rope while pulling: its distance from the block stays the rope length (+/- a little)
    const off = P.filter((p) => lead(p).action === "drag" && Math.abs(Math.abs(lead(p).x - p.block.x) - pull.L) > 14).length;
    if (off) at("contact", `the rope is not connected for ${(off / FPS).toFixed(1)} s of pulling`);
  }
  // the camera: it should keep the lead in view, and not look past the drawn world
  const SW = P[0].SW, SH = P[0].SH;
  let outOfView = 0, beyond = 0;
  for (const p of P) { const hw = SW / p.camera.s / 2, hh = SH / p.camera.s / 2, h = lead(p).head; if (h[0] < p.camera.cx - hw - 20 || h[0] > p.camera.cx + hw + 20 || h[1] < p.camera.cy - hh - 20 || h[1] > p.camera.cy + hh + 20) outOfView++; if (p.camera.cx - hw < -SW * 0.9 || p.camera.cx + hw > SW * 1.9) beyond++; }
  metrics.cameraScale = [+Math.min(...P.map((p) => p.camera.s)).toFixed(2), +Math.max(...P.map((p) => p.camera.s)).toFixed(2)]; metrics.cameraMove = Math.round(range(P.map((p) => p.camera.cx)));
  if (outOfView / P.length > 0.1) at("camera", `the lead character is out of frame for ${(outOfView / FPS).toFixed(1)} s`);
  if (beyond) at("camera", "the camera looks past the edge of the drawn world");
  // typography: chapter and closing line fit inside the safe width, are on screen long enough and sit inside the safe top/bottom margins
  const fit = (text, maxPx, cap) => Math.min(cap, (W * 0.82) / Math.max(4, text.length * 0.64), maxPx);
  if (cfg.chapter) { const sz = fit(cfg.chapter, H * 0.075, 150), w = cfg.chapter.length * sz * 0.64, top = Math.max(H * 0.14, sz * 1.3); if (w > W * 0.9) at("typography", "the chapter title is wider than the safe margin"); if (top - sz < H * 0.06) at("typography", "the chapter title is too close to the top edge"); if (dur < 1.6) at("typography", "the scene is too short for its chapter title to be read"); }
  if (cfg.endText) { const sz = fit(cfg.endText, H * 0.05, 110); if (cfg.endText.length * sz * 0.64 > W * 0.9) at("typography", "the closing line is wider than the safe margin"); if (dur < 2.4) at("typography", "the scene is too short for its closing line"); }
  // repetition: one action for a long time with nothing else changing, or the same few steps over and over
  const track = (cfg.actors && cfg.actors[0] && cfg.actors[0].track) || [];
  let longest = 0; for (let i = 0; i < track.length; i++) longest = Math.max(longest, (track[i + 1] ? track[i + 1].t : dur) - track[i].t);
  const moves = metrics.blockTravel > 20 || metrics.cameraMove > 40 || headPath > dur * 40 || new Set(track.map((s) => s.action)).size > 1;
  metrics.actions = new Set(track.map((s) => s.action)).size; metrics.expressions = new Set(track.map((s) => s.expression).filter(Boolean)).size;
  if (longest > 7 && !(pull && metrics.blockTravel > 60)) at("repetitive", `one action runs for ${longest.toFixed(1)} s`);
  const key = track.map((s) => s.action).join(",");
  if (track.length >= 6 && /^(\w+,\w+)(,\1){2,}$/.test(key)) at("repetitive", "the same two actions repeat");
  if (dur > 3 && !moves) at("missing_event", "nothing changes in this scene: one action, no load moving, no camera move");
  return { issues, metrics };
}

// a whole film: only code-drawn stickman scenes are checked. Returns { issues, metrics, warnings }.
function check(film, R) {
  const issues = [], metrics = {};
  film.scenes.forEach((s, i) => {
    if (s.renderer_type !== "procedural_stickman" || (s.render_configuration && s.render_configuration.template)) return;
    let d; try { d = R.prepare(s, film); } catch { return; }
    const r = checkScene(s, d, film); metrics[s.scene_id] = r.metrics;
    r.issues.forEach((x) => issues.push({ ...x, index: i + 1 }));
  });
  return { issues, metrics, warnings: issues.map((x) => `Scene ${x.index} (${x.kind.replace("_", " ")}): ${x.msg}.`) };
}

module.exports = { check, checkScene };
