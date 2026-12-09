"use strict";
// Read-only adapters: a saved Ink Motion plan or a saved Story-pictures plan becomes a unified manifest, so an old project opens in
// the Studio without being touched. Ids and folders of the old projects are kept in `legacy`; nothing is rewritten or deleted.
const manifestLib = require("./manifest");
const ink = require("../formats/ink");
const il = require("../formats/illus");

// an Ink Motion plan { template, accent, title, mindsets, ending } -> a one-scene project that keeps the 22 s tall film as it was
function fromInk(plan, { id = "", title = "" } = {}) {
  const p = ink.cleanPlan(plan);
  const sc = ink.scene(p);
  return manifestLib.normalise({
    project_id: id ? "ink-" + id : "", title: title || p.title, aspect: "9:16", style: "stick", approach: "procedural",
    narration: { enabled: false }, audio: { mode: "effects" }, legacy: { kind: "ink", id },
    scenes: [{ scene_id: "ink-" + p.template, renderer_type: "procedural_stickman", duration: sc.duration, visual_description: p.title, captions: { on: false }, render_configuration: { template: p.template, accent: p.accent, title: p.title, mindsets: p.mindsets, ending: p.ending } }],
  });
}

// a Story-pictures plan (il.cleanPlan output: { title, style, bible, scenes:[{ n, sentence, text, prompt, card?, move? }], aspect }) -> a project of illustrations
function fromIllus(plan, { id = "", narrated = true, voice = "" } = {}) {
  const scenes = (plan.scenes || []).map((s, i) => ({
    scene_id: "p" + (s.n || i + 1), story_beat_id: "sentence-" + (s.sentence ?? i), narration_text: s.text, renderer_type: "generated_illustration", visual_style: plan.style,
    visual_description: s.prompt || "", render_configuration: { prompt: s.prompt || s.text || "", image_ref: s.image || undefined }, explanation_card: s.card || null,
    camera: { move: il.MOVES.includes(s.move) ? ({ in: "push", out: "pull", left: "pan", right: "pan", up: "vertical", down: "vertical", still: "static" })[s.move] : "static", amount: 0.15 },
  }));
  return manifestLib.normalise({ project_id: id ? "illus-" + id : "", title: plan.title, aspect: plan.aspect === "9:16" ? "9:16" : "16:9", style: plan.style, approach: "illustrated", narration: { enabled: narrated, voice }, audio: { mode: narrated ? "both" : "effects" }, legacy: { kind: "illus", id }, scenes });
}

module.exports = { fromInk, fromIllus };
