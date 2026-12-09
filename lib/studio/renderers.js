"use strict";
// The renderer registry. Every scene names one renderer; each renderer answers the same questions: does it spend money,
// what does it cost, and how is this scene drawn. Local renderers hand back a drawable ({ duration, events, W, H, frame(t) -> svg });
// the ones that need something else (a picture from the image model, the Explainer Studio's canvas engine) say so and name it,
// so the assembler never has to guess and nothing paid can start from here.
const manifestLib = require("./manifest");
const sk = require("./stickman");
const ink = require("../formats/ink");
const il = require("../formats/illus");

const size = (m) => manifestLib.ASPECTS[m.aspect] || manifestLib.ASPECTS["16:9"];
const svg = (W, H, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
const charsOf = (m, scene) => m.characters.filter((c) => !scene.character_ids.length || scene.character_ids.includes(c.id));

// a ready-made Ink Motion film is drawn for a tall 1080x1920 frame; in any other shape it sits centred, uncropped, on the stage
function legacy(c, m) {
  const sc = ink.scene({ template: c.template, accent: c.accent, title: c.title, mindsets: c.mindsets, ending: c.ending });
  const [W, H] = size(m);
  if (W === ink.W && H === ink.H) return { W, H, duration: sc.duration, events: sc.events, native: true, frame: (t) => sc.frame(t) };
  const k = Math.min(W / ink.W, H / ink.H), w = ink.W * k, h = ink.H * k;
  return { W, H, duration: sc.duration, events: sc.events, native: false, frame: (t) => `<rect width="${W}" height="${H}" fill="#070709"/><svg x="${((W - w) / 2).toFixed(1)}" y="${((H - h) / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" viewBox="0 0 ${ink.W} ${ink.H}">${sc.frame(t)}</svg>` };
}

const REGISTRY = {
  procedural_stickman: {
    paid: false,
    cost: () => 0,
    prepare(scene, m) {
      const c = scene.render_configuration, [W, H] = size(m);
      if (c.template) { const d = legacy(c, m); return { ...d, duration: scene.duration }; }
      const d = sk.build(c, { W, H, seed: m.seed, duration: scene.duration, characters: charsOf(m, scene), camera: scene.camera });
      return { W, H, ...d };
    },
  },
  generated_illustration: {
    paid: true,
    cost: (scene) => (scene.render_configuration.image_ref ? 0 : il.IMAGE_EST),
    prepare(scene, m) { const c = scene.render_configuration; return { needs: "image", prompt: c.prompt, style: scene.visual_style, image_ref: c.image_ref || null, aspect: m.aspect, duration: scene.duration }; },
  },
  code_graphic: { paid: false, cost: () => 0, prepare: (scene, m) => ({ needs: "estudio", scene: { type: scene.render_configuration.type, dur: scene.duration, data: scene.render_configuration.data }, aspect: m.aspect, duration: scene.duration }) },
  animated_diagram: { paid: false, cost: () => 0, prepare: (scene, m) => ({ needs: "estudio", scene: { type: scene.render_configuration.type, dur: scene.duration, data: scene.render_configuration.data }, aspect: m.aspect, duration: scene.duration }) },
  explanation_card: { paid: false, cost: () => 0, prepare: (scene, m) => ({ needs: "card", card: scene.render_configuration.card, aspect: m.aspect, duration: scene.duration }) },
  composite_scene: {
    paid: false, // a composite is paid only when its background is a generated picture: ask costOf()
    cost(scene) { return scene.render_configuration.layers.some((l) => l.renderer_type === "generated_illustration" && !l.render_configuration.image_ref) ? il.IMAGE_EST : 0; },
    prepare(scene, m, assets = {}) {
      const L = Object.fromEntries(scene.render_configuration.layers.map((l) => [l.role, l])), [W, H] = size(m);
      const bg = L.background, actors = REGISTRY.procedural_stickman.prepare({ ...scene, render_configuration: L.actors.render_configuration }, m);
      const ready = bg.renderer_type !== "generated_illustration" || !!assets[bg.render_configuration.image_ref];
      const back = bg.renderer_type === "generated_illustration" ? (assets[bg.render_configuration.image_ref] ? `<image href="${assets[bg.render_configuration.image_ref]}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>` : `<rect width="${W}" height="${H}" fill="#111119"/>`) : `<rect width="${W}" height="${H}" fill="#0b0b12"/>`;
      return { W, H, duration: scene.duration, events: actors.events, ready, background: bg.renderer_type, card: L.overlay ? L.overlay.render_configuration.card : null, frame: (t) => back + actors.frame(t).replace(/^<defs>.*?<\/defs><rect[^>]*\/>/, "") };
    },
  },
};

const get = (type) => { const r = REGISTRY[type]; if (!r) throw new Error(`No renderer "${type}".`); return r; };
const prepare = (scene, manifest, assets) => get(scene.renderer_type).prepare(scene, manifest, assets);
const costOf = (scene) => get(scene.renderer_type).cost(scene);
const isPaid = (scene) => costOf(scene) > 0;

// svg frame -> one still picture (a test, a preview thumbnail)
async function still(drawable, t, file) {
  const sharp = require("sharp");
  await sharp(Buffer.from(svg(drawable.W, drawable.H, drawable.frame(t))), { limitInputPixels: false }).png().toFile(file);
}
// a local drawable -> a silent H.264 clip (sound is mixed once, for the whole film, not per clip)
async function renderClip(drawable, { file, ffmpeg = "ffmpeg", fps = 30, onProgress = () => {} }) {
  const sharp = require("sharp"), { spawn } = require("child_process"), frames = Math.round(drawable.duration * fps);
  const ff = spawn(ffmpeg, ["-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${drawable.W}x${drawable.H}`, "-r", String(fps), "-i", "-", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", file], { stdio: ["pipe", "ignore", "pipe"] });
  let err = ""; ff.stderr.on("data", (d) => { err = (err + d).slice(-1500); });
  const closed = new Promise((res, rej) => { ff.on("close", (c) => (c === 0 ? res() : rej(new Error("ffmpeg failed: " + err.slice(-300))))); ff.on("error", rej); });
  closed.catch(() => {});
  for (let i = 0; i < frames; i++) {
    const raw = await sharp(Buffer.from(svg(drawable.W, drawable.H, drawable.frame(i / fps))), { limitInputPixels: false }).removeAlpha().raw().toBuffer();
    if (!ff.stdin.write(raw)) await new Promise((r) => ff.stdin.once("drain", r));
    if (i % 15 === 0) onProgress(i / frames);
  }
  ff.stdin.end(); await closed; onProgress(1);
  return { frames };
}

module.exports = { REGISTRY, prepare, costOf, isPaid, still, renderClip, svg };
