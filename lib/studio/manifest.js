"use strict";
// Illustrated & Motion Studio: the one project manifest. It extends the Explainer Studio manifest (which keeps validating the
// code-drawn graphic scenes) with what the unified pipeline needs: a renderer per scene, characters, environments, camera,
// captions, cards, sound effects, transitions and a status. Everything a renderer reads passes through normalise(); text is
// cleaned (it is drawn, never inserted as HTML), numbers must be finite, and every list is capped.
const crypto = require("crypto");
const estudio = require("../estudio/manifest");
const cards = require("../formats/illus-cards");
const il = require("../formats/illus");
const ink = require("../formats/ink");
const sk = require("./stickman");

const VERSION = 3;
const FPS = 30;
const RENDERERS = ["procedural_stickman", "generated_illustration", "code_graphic", "animated_diagram", "explanation_card", "composite_scene"];
const PAID = new Set(["generated_illustration"]); // the only renderer that spends money (a picture from the image model)
const ASPECTS = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] };
const STYLES = Object.keys(il.STYLES).concat(["infographic", "educational"]).filter((v, i, a) => a.indexOf(v) === i);
const APPROACHES = ["auto", "illustrated", "procedural", "hybrid"];
const AUDIO = ["narration", "effects", "both", "full", "silent"];
const CAMERA = ["static", "pan", "zoom", "push", "pull", "track", "vertical", "parallax", "follow", "medium", "close", "wide", "low", "reveal", "dolly"];
const TRANSITIONS = ["cut", "fade", "slide", "zoom"];
const GRAPHIC = { code_graphic: ["chart", "money"], animated_diagram: ["arch", "timeline", "map"] };
const LIMITS = { scenes: il.MAX_SCENES, images: il.MAX_IMAGES, sceneSec: [1.5, 40], filmSec: 240, characters: 8, items: 24, effects: 12 };
const WPS = il.WPS; // spoken words a second, the same figure Story pictures times by
const PAUSE = il.PAUSE;

const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).trim();
const num = (v) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/i;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

// how long a scene lasts: its narration when there is one, otherwise the text on screen (the "silent" fallback)
function seconds(text, narrated) {
  const words = String(text || "").split(/\s+/).filter(Boolean).length;
  if (!words) return 4;
  return narrated ? words / WPS + PAUSE : Math.max(3, words / 3 + 1.2); // a reader takes about 3 words a second
}

// ---- one validator per renderer: what it returns is the only thing that renderer will ever see ----
const CONFIG = {
  procedural_stickman(c, e, ctx) {
    if (c.template) {
      if (!ink.TEMPLATES.includes(c.template)) { e.push(`Unknown stickman template "${clean(c.template, 20)}". Use ${ink.TEMPLATES.join(", ")}.`); return {}; }
      const p = ink.cleanPlan({ template: c.template, accent: c.accent, title: c.title, mindsets: c.mindsets, ending: c.ending });
      return { template: p.template, accent: p.accent, title: p.title, mindsets: p.mindsets, ending: p.ending };
    }
    const r = sk.clean(c, ctx.characterIds);
    r.errors.forEach((x) => e.push(x));
    return r.config;
  },
  generated_illustration(c, e) {
    const prompt = clean(c.prompt, 600);
    if (!prompt) e.push("A generated illustration needs a prompt that says what the picture shows.");
    const out = { prompt };
    if (c.image_ref) out.image_ref = clean(c.image_ref, 80).replace(/[^\w.\-]/g, "");
    return out;
  },
  code_graphic(c, e, ctx) { return graphic("code_graphic", c, e, ctx); },
  animated_diagram(c, e, ctx) { return graphic("animated_diagram", c, e, ctx); },
  explanation_card(c, e, ctx) {
    const card = cards.cleanCard(c.card, ctx.narration);
    if (!card) e.push("The card is not valid, or it shows a number the narration never says.");
    return { card };
  },
  composite_scene(c, e, ctx) {
    const layers = Array.isArray(c.layers) ? c.layers : [], out = [], seen = {};
    layers.slice(0, 3).forEach((l, i) => {
      const role = ["background", "actors", "overlay"].includes(l && l.role) ? l.role : null, type = l && l.renderer_type;
      if (!role) return e.push(`Layer ${i + 1}: role must be background, actors or overlay.`);
      if (seen[role]) return e.push(`A composite has one ${role} layer at most.`);
      seen[role] = 1;
      const allowed = role === "background" ? ["generated_illustration", "code_graphic", "animated_diagram"] : role === "actors" ? ["procedural_stickman"] : ["explanation_card"];
      if (!allowed.includes(type)) return e.push(`Layer ${i + 1} (${role}): use ${allowed.join(" or ")}.`);
      const errs = [], cfg = CONFIG[type](l.render_configuration && typeof l.render_configuration === "object" ? l.render_configuration : {}, errs, ctx);
      errs.forEach((x) => e.push(`Layer ${i + 1} (${role}): ${x}`));
      if (role === "actors" && cfg.template) e.push("The ready-made templates fill the whole frame; they cannot sit over a background.");
      out.push({ role, renderer_type: type, render_configuration: cfg });
    });
    if (!seen.background || !seen.actors) e.push("A composite needs a background and an actors layer. Hybrid scenes are limited to a picture or graphic behind stickman actors, with an optional card.");
    return { layers: out };
  },
};
function graphic(kind, c, e) {
  const type = c.type;
  if (!GRAPHIC[kind].includes(type)) { e.push(`${kind}: type must be ${GRAPHIC[kind].join(" or ")}.`); return {}; }
  const n = estudio.normalise({ scenes: [{ type, dur: 6, data: c.data }] });
  n.errors.forEach((x) => e.push(x));
  return n.ok ? { type, data: n.manifest.scenes[0].data } : {};
}

function characters(src, e) {
  const out = [], seen = new Set();
  (Array.isArray(src) ? src : []).slice(0, LIMITS.characters).forEach((c, i) => {
    const id = clean(c && c.id, 32);
    if (!ID.test(id)) return e.push(`Character ${i + 1} needs an id of letters, digits, - or _.`);
    if (seen.has(id)) return e.push(`Two characters share the id "${id}".`);
    seen.add(id);
    out.push({ id, name: clean(c.name, 24) || id, color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : sk.COLORS[out.length % sk.COLORS.length], accessory: sk.ACCESSORIES.includes(c.accessory) ? c.accessory : "none" });
  });
  return out;
}

// project -> { ok, manifest, errors, warnings }. Never throws on bad input.
function normalise(input) {
  const e = [], w = [], m = input && typeof input === "object" ? input : {};
  const aspect = ASPECTS[m.aspect] ? m.aspect : "16:9";
  const audioMode = AUDIO.includes(m.audio && m.audio.mode) ? m.audio.mode : "both";
  const narrated = audioMode !== "silent" && audioMode !== "effects" && !(m.narration && m.narration.enabled === false);
  const chars = characters(m.characters, e), ids = chars.map((c) => c.id);
  const src = Array.isArray(m.scenes) ? m.scenes : [];
  if (!src.length) e.push("A film needs at least one scene.");
  if (src.length > LIMITS.scenes) e.push(`At most ${LIMITS.scenes} scenes.`);
  let at = 0, pics = 0;
  const scenes = src.slice(0, LIMITS.scenes).map((s, i) => {
    s = s && typeof s === "object" ? s : {};
    const errs = [], type = RENDERERS.includes(s.renderer_type) ? s.renderer_type : null;
    if (!type) errs.push(`unknown renderer "${clean(s.renderer_type, 24)}". Use ${RENDERERS.join(", ")}.`);
    const narration = clean(s.narration_text, 700);
    const cfg0 = s.render_configuration && typeof s.render_configuration === "object" ? s.render_configuration : {};
    const config = type ? CONFIG[type](cfg0, errs, { characterIds: ids, narration }) : {};
    const onScreen = narration || clean(s.visual_description, 200);
    const given = num(s.duration), natural = seconds(onScreen, narrated && !!narration);
    const duration = Math.round(clamp(Number.isFinite(given) ? given : natural, LIMITS.sceneSec[0], LIMITS.sceneSec[1]) * FPS) / FPS;
    if (narrated && narration && Number.isFinite(given) && given + 0.5 < narration.split(/\s+/).length / WPS) w.push(`Scene ${i + 1}: shorter than its narration needs.`);
    const cam = s.camera && typeof s.camera === "object" ? s.camera : {};
    const card = s.explanation_card ? cards.cleanCard(s.explanation_card, narration) : null;
    if (s.explanation_card && !card) w.push(`Scene ${i + 1}: the card was dropped (invalid, or a number the narration never says).`);
    const sceneIds = (Array.isArray(s.character_ids) ? s.character_ids : []).map((x) => clean(x, 32)).filter((x) => ids.includes(x));
    if (type === "generated_illustration" || (type === "composite_scene" && config.layers && config.layers.some((l) => l.renderer_type === "generated_illustration"))) pics++;
    errs.forEach((x) => e.push(`Scene ${i + 1}: ${x}`));
    const scene = {
      scene_id: clean(s.scene_id, 40) || "s" + (i + 1), project_id: clean(m.project_id, 60), scene_order: i + 1, story_beat_id: clean(s.story_beat_id, 40),
      narration_text: narration, narration_start: +at.toFixed(3), narration_end: +(at + duration).toFixed(3), duration,
      visual_description: clean(s.visual_description, 400), visual_style: STYLES.includes(s.visual_style) ? s.visual_style : STYLES.includes(m.style) ? m.style : "stick",
      renderer_type: type, render_configuration: config, character_ids: sceneIds, environment_ids: (Array.isArray(s.environment_ids) ? s.environment_ids : []).map((x) => clean(x, 32)).filter(Boolean).slice(0, 4),
      asset_references: (Array.isArray(s.asset_references) ? s.asset_references : []).map((x) => clean(x, 80).replace(/[^\w.\-]/g, "")).filter(Boolean).slice(0, 6),
      story: s.story && typeof s.story === "object" ? Object.fromEntries(["purpose", "event", "motivation", "action", "interaction", "camera", "environment", "emotion", "progression", "payoff"].map((k) => [k, clean(s.story[k], 160)]).filter((q) => q[1])) : undefined,
      animation: clean(s.animation, 60), camera: { move: CAMERA.includes(cam.move) ? cam.move : "static", amount: clamp(Number.isFinite(num(cam.amount)) ? num(cam.amount) : 0.15, 0, 0.5) },
      captions: { on: !(s.captions && s.captions.on === false) },
      explanation_card: card, sound_effects: (Array.isArray(s.sound_effects) ? s.sound_effects : []).slice(0, LIMITS.effects).map((x) => ({ t: clamp(num(x && x.t) || 0, 0, duration), type: clean(x && x.type, 16) })).filter((x) => /^[a-z]+$/.test(x.type)),
      transition_in: TRANSITIONS.includes(s.transition_in) ? s.transition_in : i === 0 ? "cut" : "fade", transition_out: TRANSITIONS.includes(s.transition_out) ? s.transition_out : "fade",
      qc_status: "pending", render_status: "pending",
    };
    at += duration;
    return scene;
  });
  if (at > LIMITS.filmSec) e.push(`A film is at most ${LIMITS.filmSec} seconds (it came to ${Math.round(at)}).`);
  if (pics > LIMITS.images) e.push(`At most ${LIMITS.images} generated pictures in one film.`);
  const manifest = {
    version: VERSION, project_id: clean(m.project_id, 60), title: clean(m.title, 90), aspect, fps: FPS, seed: Number.isInteger(num(m.seed)) ? num(m.seed) >>> 0 : 1,
    style: STYLES.includes(m.style) ? m.style : "stick", approach: APPROACHES.includes(m.approach) ? m.approach : "auto",
    narration: { enabled: narrated, voice: clean(m.narration && m.narration.voice, 32) }, audio: { mode: audioMode, music: !!(m.audio && m.audio.music) },
    characters: chars, scenes, legacy: m.legacy && typeof m.legacy === "object" ? { kind: clean(m.legacy.kind, 12), id: clean(m.legacy.id, 40) } : undefined,
  };
  if (!manifest.legacy) delete manifest.legacy;
  return { ok: !e.length, manifest, errors: e, warnings: w };
}

// everything that changes what a scene looks like, and nothing else: moving or re-timing a scene does not re-render it
function sceneHash(manifest, scene) {
  return sha(estudio.stable({ v: VERSION + "-toon4", aspect: manifest.aspect, fps: manifest.fps, seed: manifest.seed, style: scene.visual_style, r: scene.renderer_type, c: scene.render_configuration, dur: scene.duration, chars: manifest.characters.filter((c) => scene.character_ids.includes(c.id)), cam: scene.camera }));
}

// what a run will cost before anything is bought (only generated pictures spend money; voice is priced by the caller)
function estimate(manifest) {
  let pictures = 0;
  const uses = (s, t) => s.renderer_type === t || (s.renderer_type === "composite_scene" && s.render_configuration.layers.some((l) => l.renderer_type === t));
  for (const s of manifest.scenes) if (uses(s, "generated_illustration") && !(s.render_configuration.image_ref)) pictures++;
  const free = manifest.scenes.filter((s) => !uses(s, "generated_illustration")).length;
  return { pictures, imageCost: +(pictures * il.IMAGE_EST).toFixed(3), freeScenes: free, scenes: manifest.scenes.length, seconds: +manifest.scenes.reduce((a, s) => a + s.duration, 0).toFixed(1), narrated: manifest.narration.enabled };
}

module.exports = { APPROACHES, VERSION, FPS, RENDERERS, PAID, ASPECTS, STYLES, AUDIO, CAMERA, LIMITS, GRAPHIC, normalise, sceneHash, estimate, seconds, clean };
