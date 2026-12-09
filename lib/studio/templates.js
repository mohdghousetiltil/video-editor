"use strict";
// The three Ink Motion films as native scene sequences of the Studio engine. They are built from the same reusable actions and
// pieces as any other stickman scene, so they can be edited, re-timed and re-worded, and they are composed for the aspect ratio
// they are made in (positions come from the width of that stage, not from the old tall frame). The 22 second running time,
// the colours and the words (title, two mindsets, two ending lines) are kept; the originals stay in lib/formats/ink.js.
const ink = require("../formats/ink");
const sk = require("./stickman");
const manifestLib = require("./manifest");

const TEMPLATES = ink.TEMPLATES;
const sizeOf = (aspect) => manifestLib.ASPECTS[aspect] || manifestLib.ASPECTS["9:16"];
const hex = (accent) => ink.ACCENTS[accent] || ink.ACCENTS.gold;

function build(name, input = {}, aspect = "9:16") {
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
