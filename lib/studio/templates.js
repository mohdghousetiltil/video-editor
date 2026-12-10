"use strict";
// The three Ink Motion films as native scene sequences of the Studio engine. They are built from the same reusable actions and
// pieces as any other stickman scene, so they can be edited, re-timed and re-worded, and they are composed for the aspect ratio
// they are made in (positions come from the width of that stage, not from the old tall frame). The 22 second running time,
// the colours and the words (title, two mindsets, two ending lines) are kept; the originals stay in lib/formats/ink.js.
const ink = require("../formats/ink");
const sk = require("./stickman");
const manifestLib = require("./manifest");

const TEMPLATES = ink.TEMPLATES.concat(["weight"]);
const sizeOf = (aspect) => manifestLib.ASPECTS[aspect] || manifestLib.ASPECTS["9:16"];
const hex = (accent) => ink.ACCENTS[accent] || ink.ACCENTS.gold;

// "weight": one pull, four chapters that each show a different thing. The load is simulated (it holds, then jolts free), the figure is placed
// from it, and every chapter has its own place, light, shot and event: MOTIVATION sees the goal and starts to pull; DISCIPLINE pulls again
// and again, slowly; EGO stops to be looked at, and trips on his own slack rope; the last chapter is the humble return and the payoff.
function weight(input, aspect) {
  const [W, H] = sizeOf(aspect), SW = sk.stageW(W, H), cl = (x) => String(x || "").replace(/[^A-Za-z0-9 %.,!?:'\/+\-]/g, " ").replace(/\s+/g, " ").trim().toUpperCase().slice(0, 18);
  const given = (Array.isArray(input.mindsets) ? input.mindsets : []).map(cl).filter(Boolean);
  const names = given.length >= 3 ? given.slice(0, 3) : ["MOTIVATION", "DISCIPLINE", "EGO"], title = cl(input.title) || "THE WEIGHT";
  const endText = (Array.isArray(input.ending) && input.ending.map(cl).filter(Boolean)[0]) || "KEEP PULLING.";
  const f = (n) => n / SW, L = 420, BW = 200, X0 = 0.1, flagU = Math.min(SW * 0.9, 1300), flagF = f(flagU);
  const xg = X0 + f(L * 0.6), xs = xg - f(130); // where the rope lies, where he stands when he first sees the goal
  const dx2 = 85, dx3a = 40, dx3b = 35, bx3 = X0 + f(dx2), bx4 = bx3 + f(dx3a + dx3b), bxEnd = f(flagU - 120 - L), dx5 = bxEnd - bx4;
  const cols = ["#ffb43a", "#2f8cff", "#ff3b4a", "#ffc23d"], shirts = cols;
  const hero = (track) => ({ character_id: "hero", track });
  const blockItem = { type: "block", x: X0, y: 0, w: BW / 1000, h: 0.2 }, flag = { type: "flag", x: flagF, y: 0, w: 0.1, h: 0.45 }, beam = (c, x = flagF) => ({ type: "beam", x, y: 0.5, w: 0.55, h: 0.5, color: c });
  const scene = (id, dur, i, cfg, camera, extra = {}) => ({ scene_id: id, duration: dur, renderer_type: "procedural_stickman", visual_description: names[Math.min(i, 2)] + ": " + title, captions: { on: false }, camera, character_ids: ["hero"],
    story: extra.story, render_configuration: { accent: cols[i], look: "toon", shirt: shirts[i], ...cfg }, transition_in: extra.cut ? "cut" : "fade", transition_out: "fade" });
  const sc = [
    // 1. MOTIVATION: he sees a far light he has never seen, understands, and decides
    scene("motivation-sees", 3, 0, { chapter: names[0], kicker: "CHAPTER 1", environment: { kind: "void", floor: 0.8, items: [{ type: "stars", x: 0.5, y: 0.55, w: 1.1, h: 0.4 }, { type: "peaks", x: 0.5, y: 0, w: 1.6, h: 0.4, color: "#4a3f66" }, beam(cols[0]), flag, blockItem] },
      pull: { x0: X0, L, segs: [] }, actors: [hero([{ t: 0, action: "look", x: xs, dir: 1, expression: "confused" }, { t: 1, action: "react", x: xs, dir: 1, expression: "surprised" }, { t: 1.7, action: "point", x: xs, dir: 1, expression: "determined" }])] }, { move: "reveal", amount: 0.1 },
      { story: { purpose: "Introduce the goal", event: "He notices a distant light and chooses to go for it", emotion: "confusion to resolve", payoff: "The shot opens to show how far the goal is" } }),
    // 2. MOTIVATION: he walks to the rope, picks it up, takes the slack out, braces, and drags the block free
    scene("motivation-pulls", 5, 0, { environment: { kind: "void", floor: 0.8, items: [{ type: "stars", x: 0.5, y: 0.55, w: 1.1, h: 0.4 }, { type: "peaks", x: 0.5, y: 0, w: 1.6, h: 0.4, color: "#4a3f66" }, beam(cols[0]), flag, blockItem] },
      pull: { x0: X0, L, segs: [{ t0: 3.3, t1: 5, dx: f(dx2), res: 0.9 }] },
      actors: [hero([{ t: 0, action: "walk", x: xs, to: xg, dir: 1, expression: "determined" }, { t: 1.2, action: "grab", x: xg, dir: 1, hold: true, slack: 0.4, expression: "determined" }, { t: 1.9, action: "walk", x: xg, dir: 1, hold: true, slack: 0.4, slackTo: 0 }, { t: 2.9, action: "brace", x: xg, dir: 1, hold: true, slack: 0, expression: "determined" }, { t: 3.3, action: "drag", x: xg, dir: 1, expression: "frustrated" }])] }, { move: "follow", amount: 0.1 },
      { cut: true, story: { purpose: "Show effort", event: "The block resists, then breaks loose", emotion: "determination", payoff: "The first inch of progress" } }),
    // 3. DISCIPLINE: the same pull, again, through something harder; rest, then pull; slow and tired
    scene("discipline-repeats", 5, 1, { chapter: names[1], kicker: "CHAPTER 2", environment: { kind: "void", floor: 0.8, items: [{ type: "stars", x: 0.5, y: 0.55, w: 1.1, h: 0.4 }, { type: "peaks", x: 0.5, y: 0, w: 1.6, h: 0.4, color: "#2b4f8a" }, { type: "cloud", x: 0.3, y: 0.62, w: 0.3, h: 0.12 }, { type: "cloud", x: 0.75, y: 0.7, w: 0.26, h: 0.1 }, beam(cols[1]), flag, { ...blockItem, x: bx3 }] },
      pull: { x0: bx3, L, segs: [{ t0: 0, t1: 1.6, dx: f(dx3a), res: 0.8 }, { t0: 2.9, t1: 4.6, dx: f(dx3b), res: 1.1 }] },
      actors: [hero([{ t: 0, action: "drag", x: xg, dir: 1, expression: "determined" }, { t: 1.6, action: "exhaust", x: xg, dir: 1, hold: true, slack: 0, slackTo: 0.15, expression: "exhausted" }, { t: 2.5, action: "brace", x: xg, dir: 1, hold: true, slack: 0.15, slackTo: 0, expression: "determined" }, { t: 2.9, action: "drag", x: xg, dir: 1, expression: "frustrated" }, { t: 4.6, action: "exhaust", x: xg, dir: 1, hold: true, slack: 0, slackTo: 0.15, expression: "exhausted" }])] }, { move: "dolly", amount: 0.05 },
      { story: { purpose: "Show consistency", event: "He pulls, rests and pulls again; each push moves the block a little less far than he hoped", emotion: "fatigue held in check", payoff: "Progress is small but real" } }),
    // 4. EGO: the crowd shows up; he stops pulling to be seen, struts away from the rope and trips over the slack
    scene("ego-trips", 4.5, 2, { chapter: names[2], kicker: "CHAPTER 3", environment: { kind: "void", floor: 0.8, items: [{ type: "dunes", x: 0.5, y: 0, w: 1.6, h: 0.4, color: "#6a2b3a" }, { type: "flash", x: 0.5, y: 0, w: 0.9, h: 0.5 }, beam(cols[2], 0.52), { ...blockItem, x: bx4 }] },
      pull: { x0: bx4, L, segs: [] },
      actors: [hero([{ t: 0, action: "stand", x: xg, dir: 1, hold: true, slack: 0.15, slackTo: 0.2, expression: "confident" }, { t: 0.6, action: "flex", x: xg, dir: 1, hold: true, slack: 0.2, expression: "confident" }, { t: 2.1, action: "walk", x: bx4 + f(L * 0.8), to: bx4 + f(L * 0.8) - f(150), dir: -1, expression: "confident" }, { t: 3.2, action: "slip", x: bx4 + f(L * 0.8) - f(150), dir: -1, expression: "surprised" }, { t: 3.7, action: "fall", x: bx4 + f(L * 0.8) - f(150), dir: -1, expression: "afraid" }])] }, { move: "low", amount: 0.05 },
      { story: { purpose: "Show what ego costs", event: "Showing off, he leaves the rope and falls over his own slack", emotion: "pride, then shock", payoff: "The block has not moved at all" } }),
    // 5. PAYOFF: back to the rope, no audience, one long steady pull all the way to the flag
    scene("payoff-arrives", 4.5, 3, { chapter: "", environment: { kind: "void", floor: 0.8, items: [{ type: "stars", x: 0.5, y: 0.6, w: 1.1, h: 0.3 }, { type: "peaks", x: 0.5, y: 0, w: 1.6, h: 0.38, color: "#7a4a5a" }, { type: "sun", x: flagF - 0.12, y: 0.3, w: 0.2, h: 0.2 }, beam(cols[3]), flag, { type: "confetti", x: flagF, y: 0.42, t0: 3.2, w: 0.1, h: 0.1 }, { ...blockItem, x: bx4 }] },
      endText, pull: { x0: bx4, L, segs: [{ t0: 0.6, t1: 3.1, dx: dx5, res: 0.5 }] },
      actors: [hero([{ t: 0, action: "brace", x: xg, dir: 1, hold: true, slack: 0, expression: "determined" }, { t: 0.6, action: "drag", x: xg, dir: 1, expression: "determined" }, { t: 3.1, action: "celebrate", x: xg, dir: 1, hold: true, slack: 0, expression: "relieved" }])] }, { move: "follow", amount: 0.08 },
      { story: { purpose: "Pay off the metaphor", event: "A long, calm pull brings the block to the goal", emotion: "relief", payoff: "Steady effort, not attention, gets it there" } }),
  ];
  return { title, aspect, style: "stick", approach: "procedural", narration: { enabled: false }, audio: { mode: "effects" }, template: "weight", characters: [{ id: "hero", name: "Hero", accessory: "none", color: "#f0c49a" }], scenes: sc };
}

function build(name, input = {}, aspect = "9:16") {
  if (name === "weight") return weight(input, aspect);
  const p = ink.cleanPlan({ ...input, template: name }), [W, H] = sizeOf(aspect), SW = sk.stageW(W, H), u = (n) => n / SW; // u(units): how far that is across this frame
  const accent = hex(p.accent), title = p.title, end = p.ending;
  const banners = (lines, y) => lines.map((t, i) => ({ type: "banner", x: 0.5, y: y - i * 0.11, w: 0.9, text: t }));
  const titleItem = { type: "banner", x: 0.5, y: 0.74, w: 0.9, text: title };
  const scene = (id, dur, cfg, camera) => ({ scene_id: id, duration: dur, renderer_type: "procedural_stickman", visual_description: title, captions: { on: false }, camera: camera || { move: "static", amount: 0.1 }, character_ids: cfg.actors.map((a) => a.character_id), render_configuration: { accent, ...cfg }, transition_in: "fade", transition_out: "fade" });
  const base = { title, aspect, style: "stick", approach: "procedural", narration: { enabled: false }, audio: { mode: "effects" }, template: name };
  if (name === "comfort") {
    const sx = Math.min(0.88, 0.5 + 0.3), floeX = Math.max(0.3, 0.5 - 0.18);
    const water = { type: "water", x: 0.5, y: 0, w: 1.8, h: 0.5 }, shoreItem = { type: "platform", x: sx, y: 0, w: 0.34, h: 0.03 };
    const floe = (w) => ({ type: "ice", x: floeX, y: 0, w, h: 0.04 });
    return { ...base, characters: [{ id: "hero", name: "Hero", accessory: "none" }], scenes: [
      scene("comfort-nap", 6, { environment: { kind: "outdoor", items: [water, shoreItem, floe(0.34), { type: "sun", x: 0.8, y: 0.62, w: 0.1, h: 0.1 }, titleItem] }, actors: [{ character_id: "hero", track: [{ t: 0, action: "sit", x: floeX, y: 0.03, expression: "happy" }] }] }),
      scene("comfort-melts", 5, { environment: { kind: "outdoor", items: [water, shoreItem, floe(0.16), { type: "cloud", x: 0.3, y: 0.6, w: 0.3, h: 0.12 }] }, actors: [{ character_id: "hero", track: [{ t: 0, action: "look", x: floeX, y: 0.03 }, { t: 2.2, action: "react", x: floeX, y: 0.03, expression: "surprised" }] }] }),
      scene("comfort-jump", 5, { environment: { kind: "outdoor", items: [water, shoreItem, floe(0.1)] }, actors: [{ character_id: "hero", track: [{ t: 0, action: "jump", x: floeX, to: sx, y: 0.03, toY: 0.03, dir: 1 }] }] }),
      scene("comfort-shore", 6, { environment: { kind: "outdoor", items: [water, shoreItem, { type: "sun", x: 0.2, y: 0.6, w: 0.1, h: 0.1 }].concat(banners(end, 0.58)) }, actors: [{ character_id: "hero", track: [{ t: 0, action: "celebrate", x: sx, y: 0.03, expression: "happy" }] }] }),
    ] };
  }
  if (name === "wall") {
    const [m0, m1] = p.mindsets, gap = u(250), wallA = 0.27, wallB = 0.77;
    const wall = (x, h) => ({ type: "wall", x, y: 0, w: 0.07, h });
    const sign = (x, t) => ({ type: "sign", x, y: 0.44, w: 0.2, h: 0.1, text: t });
    const items = (b) => [wall(wallA, 0.34), sign(wallA, m0), sign(wallB, m1), ...(b ? [wall(wallB, 0.34)] : [])];
    const A = (track) => ({ character_id: "burst", track }), B = (track) => ({ character_id: "steady", track });
    return { ...base, characters: [{ id: "burst", name: m0, accessory: "none", color: "#ff7a90" }, { id: "steady", name: m1, accessory: "hat" }], scenes: [
      scene("wall-push", 6, { environment: { kind: "room", items: items(true).concat([titleItem]) }, actors: [A([{ t: 0, action: "push", x: wallA - gap, dir: 1 }, { t: 3, action: "react", x: wallA - gap, dir: 1, expression: "sad" }]), B([{ t: 0, action: "push", x: wallB - gap, dir: 1 }])] }),
      scene("wall-tired", 8, { environment: { kind: "room", items: items(true) }, actors: [A([{ t: 0, action: "idle", x: wallA - gap - u(60), dir: 1, expression: "sad" }]), B([{ t: 0, action: "push", x: wallB - gap, dir: 1 }])] }, { move: "push", amount: 0.1 }),
      scene("wall-falls", 8, { environment: { kind: "room", items: items(false).concat(banners(end, 0.6)) }, actors: [A([{ t: 0, action: "look", x: wallA - gap - u(60), dir: 1 }]), B([{ t: 0, action: "celebrate", x: wallB - gap, dir: 1, expression: "happy" }])] }),
    ] };
  }
  // climb
  const lx = 0.5, up = u(70);
  const ladder = { type: "ladder", x: lx, y: 0, w: 0.1, h: 0.66 }, ledge = { type: "platform", x: lx + u(240), y: 0.6, w: 0.3, h: 0.03 };
  const hero = (track) => ({ character_id: "hero", track });
  return { ...base, characters: [{ id: "hero", name: "Hero", accessory: "scarf" }], scenes: [
    scene("climb-up", 7, { environment: { kind: "street", items: [ladder, ledge, titleItem] }, actors: [hero([{ t: 0, action: "climb", x: lx - up, y: 0, toY: 0.34, dir: 1 }])] }, { move: "vertical", amount: 0.1 }),
    scene("climb-slip", 4, { environment: { kind: "street", items: [ladder, ledge] }, actors: [hero([{ t: 0, action: "slip", x: lx - up, y: 0.34, dir: 1 }, { t: 1, action: "fall", x: lx - up, y: 0.34, toY: 0.1, dir: 1, expression: "surprised" }])] }),
    scene("climb-again", 7, { environment: { kind: "street", items: [ladder, ledge] }, actors: [hero([{ t: 0, action: "climb", x: lx - up, y: 0.1, toY: 0.55, dir: 1 }])] }, { move: "vertical", amount: 0.1 }),
    scene("climb-top", 4, { environment: { kind: "street", items: [ladder, ledge].concat(banners(end, 0.74)) }, actors: [hero([{ t: 0, action: "celebrate", x: lx + u(240), y: 0.63, expression: "happy" }])] }),
  ] };
}

module.exports = { TEMPLATES, build };
