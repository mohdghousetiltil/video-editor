"use strict";
// The renderer registry. Every scene names one renderer; each renderer answers the same questions: does it spend money,
// what does it cost, and how is this scene drawn. Local renderers hand back a drawable ({ duration, events, W, H, frame(t) -> svg });
// the ones that need something else (a picture from the image model, the Explainer Studio's canvas engine) say so and name it,
// so the assembler never has to guess and nothing paid can start from here.
const manifestLib = require("./manifest");
const sk = require("./stickman");
const ink = require("../formats/ink");
const il = require("../formats/illus");
const cards = require("./cards");
const crypto = require("crypto");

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

// where a generated picture is kept: what it shows, in which style and shape. The same scene in the same film is never bought twice.
const imageKey = (scene, m, prompt) => crypto.createHash("sha256").update([prompt ?? scene.render_configuration.prompt, scene.visual_style, m.aspect, JSON.stringify(m.characters.filter((c) => scene.character_ids.includes(c.id)).map((c) => [c.name, c.accessory]))].join("|")).digest("hex").slice(0, 32);
const stylePrompt = (scene, m) => `${(il.STYLES[scene.visual_style] || il.STYLES.stick).text} ${scene.render_configuration.prompt}${scene.character_ids.length ? " Recurring characters: " + m.characters.filter((c) => scene.character_ids.includes(c.id)).map((c) => c.name + (c.accessory !== "none" ? " (" + c.accessory + ")" : "")).join(", ") + "." : ""}`.replace(/\s+/g, " ").trim().slice(0, 1400);
// a still picture with its camera move (a drawable); `uri` is the picture as a data URI already cut to the frame
function pictureDrawable(uri, scene, m) {
  const [W, H] = size(m), cam = scene.camera || { move: "static", amount: 0.15 }, u = Math.min(W, H) / 1080 * 0.9, d = scene.duration;
  return { W, H, duration: d, events: [], frame: (t) => { const c = sk.camera(cam.move === "static" ? "static" : cam.move, cam.amount, t, d, 0); return `<g transform="translate(${(W / 2 + c.tx * u).toFixed(1)} ${(H / 2 + c.ty * u).toFixed(1)}) scale(${(c.s).toFixed(4)}) translate(${-W / 2} ${-H / 2})"><image href="${uri}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/></g>`; } };
}
const cardDrawable = (card, scene, m) => { const [W, H] = size(m); return { W, H, duration: scene.duration, events: [], frame: (t) => `<rect width="${W}" height="${H}" fill="#0b0e1a"/>` + cards.draw(card, t, scene.duration, W, H, { over: false }) }; };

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
    // assets: { [imageKey]: data URI }. Without the picture this describes what must be bought; it never buys anything itself.
    prepare(scene, m, assets = {}) {
      const key = imageKey(scene, m), uri = assets[key];
      if (uri) return pictureDrawable(uri, scene, m);
      return { needs: "image", key, prompt: stylePrompt(scene, m), style: scene.visual_style, aspect: m.aspect, duration: scene.duration };
    },
  },
  code_graphic: { paid: false, cost: () => 0, prepare: (scene, m) => ({ needs: "estudio", scene: { type: scene.render_configuration.type, dur: scene.duration, data: scene.render_configuration.data }, aspect: m.aspect, duration: scene.duration }) },
  animated_diagram: { paid: false, cost: () => 0, prepare: (scene, m) => ({ needs: "estudio", scene: { type: scene.render_configuration.type, dur: scene.duration, data: scene.render_configuration.data }, aspect: m.aspect, duration: scene.duration }) },
  explanation_card: { paid: false, cost: () => 0, prepare: (scene, m) => cardDrawable(scene.render_configuration.card, scene, m) },
  composite_scene: {
    paid: false, // a composite is paid only when its background is a generated picture: ask costOf()
    cost(scene) { return scene.render_configuration.layers.some((l) => l.renderer_type === "generated_illustration" && !l.render_configuration.image_ref) ? il.IMAGE_EST : 0; },
    prepare(scene, m, assets = {}) {
      const L = Object.fromEntries(scene.render_configuration.layers.map((l) => [l.role, l])), [W, H] = size(m);
      const actors = REGISTRY.procedural_stickman.prepare({ ...scene, render_configuration: L.actors.render_configuration }, m);
      const bgScene = { ...scene, renderer_type: "generated_illustration", render_configuration: L.background.render_configuration, camera: { move: "static", amount: 0 } };
      const bg = L.background.renderer_type === "generated_illustration" ? REGISTRY.generated_illustration.prepare(bgScene, m, assets) : { needs: "graphic" };
      if (bg.needs) return { ...bg, composite: true };
      const card = L.overlay ? L.overlay.render_configuration.card : null;
      return { W, H, duration: scene.duration, events: actors.events, frame: (t) => bg.frame(t) + actors.frame(t).replace(/^<defs>.*?<\/defs><rect[^>]*\/>/, "") + (card ? cards.draw(card, t, scene.duration, W, H) : "") };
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
  // if FFmpeg dies mid-clip (out of memory) the write fails with EPIPE; without a handler that crashes the whole server
  let pipeErr = null; ff.stdin.on("error", (e) => { pipeErr = e; });
  for (let i = 0; i < frames; i++) {
    if (pipeErr) { ff.kill("SIGKILL"); throw new Error("ffmpeg stopped while the clip was being drawn: " + (err.slice(-200) || pipeErr.code || pipeErr.message)); }
    const raw = await sharp(Buffer.from(svg(drawable.W, drawable.H, drawable.frame(i / fps))), { limitInputPixels: false }).removeAlpha().raw().toBuffer();
    if (!ff.stdin.write(raw)) await Promise.race([new Promise((r) => ff.stdin.once("drain", r)), closed.then(() => null), new Promise((r) => ff.stdin.once("error", r))]);
    if (i % 15 === 0) onProgress(i / frames);
  }
  ff.stdin.end(); await closed; onProgress(1);
  return { frames };
}

module.exports = { imageKey, stylePrompt, REGISTRY, prepare, costOf, isPaid, still, renderClip, svg };
