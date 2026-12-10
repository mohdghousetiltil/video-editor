"use strict";
// One film from one manifest. Order of work (the same as the Explainer Studio's, so its sound and quality checks are reused):
//   narrate (optional, the only paid step, only when the caller says it was approved) -> fit each scene to its voice ->
//   draw every scene (a finished scene is kept by its content hash and never drawn twice) -> join the scenes ->
//   mix narration, music and the effects the action makes -> captions -> the file.
// A scene whose renderer cannot run here (a generated picture, a card, a code graphic) stops the film with a plain message that
// names the scene: nothing is ever swapped for another renderer, and nothing paid starts from this file except the narration.
const motionQC = require("./motion-qc");
const fs = require("fs");
const path = require("path");
const manifestLib = require("./manifest");
const R = require("./renderers");
const ink = require("../formats/ink");
const audio = require("../estudio/audio");

const LOCAL = new Set(["procedural_stickman", "explanation_card"]); // drawn here with no outside help
const cards = require("./cards");
const uses = (s, t) => s.renderer_type === t || (s.renderer_type === "composite_scene" && s.render_configuration.layers.some((l) => l.renderer_type === t));

// the Explainer Studio's audio functions read { aspect, scenes:[{ dur, narration }] }; this is the same film in that shape
const view = (m) => ({ aspect: m.aspect, fps: m.fps, scenes: m.scenes.map((s) => ({ id: s.scene_id, type: s.renderer_type, dur: s.duration, narration: m.narration.enabled ? s.narration_text : "", data: { title: s.visual_description || s.scene_id } })) });

// scenes that cannot be made right now -> [{ scene, id, renderer, why }]. caps: { image: a picture provider is configured, graphic: the chart/map engine can run }
function blockers(m, caps = {}) {
  const out = [];
  m.scenes.forEach((s, i) => {
    const why = (uses(s, "generated_illustration") && !caps.image) ? "no image provider is configured (an image model and its key are needed to draw pictures)"
      : ((s.renderer_type === "code_graphic" || s.renderer_type === "animated_diagram") && !caps.graphic) ? "this server has no Chrome to draw charts, maps and diagrams with"
      : (s.renderer_type === "composite_scene" && s.render_configuration.layers.some((l) => l.role === "background" && l.renderer_type !== "generated_illustration")) ? "only a generated picture can sit behind stickman actors for now" : null;
    if (why) out.push({ scene: i + 1, id: s.scene_id, renderer: s.renderer_type, why });
  });
  return out;
}

// the pictures this film still has to buy, and the ones it already has: [{ scene, key, prompt, cached }]
function pictureList(m, dir) {
  const out = [];
  m.scenes.forEach((s, i) => {
    if (!uses(s, "generated_illustration")) return;
    const bg = s.renderer_type === "composite_scene" ? { ...s, renderer_type: "generated_illustration", render_configuration: s.render_configuration.layers.find((l) => l.role === "background").render_configuration } : s;
    const key = R.imageKey(bg, m), have = ["png", "jpg", "jpeg", "webp"].map((e) => path.join(dir || "", `${key}.${e}`)).find((f) => dir && fs.existsSync(f));
    out.push({ scene: i + 1, key, prompt: R.stylePrompt(bg, m), cached: !!have, file: have || null });
  });
  return out;
}
const cuts = (list) => { const seen = new Set(); return list.filter((x) => !x.cached && !seen.has(x.key) && seen.add(x.key)); };

// a dip in and out over the first and last third of a second (never to full black, which the film check rightly calls a fault), and (when nobody is narrating) the scene's text as captions
function dressed(d, scene, manifest) {
  const card = scene.explanation_card && scene.renderer_type !== "explanation_card" ? scene.explanation_card : null;
  const [W, H] = [d.W, d.H], FADE = 0.3, cap = !manifest.narration.enabled && scene.captions.on && scene.narration_text ? scene.narration_text : "";
  const lines = cap ? require("../formats/illus-cards").wrap(cap, W < H ? 26 : 44).slice(0, 3) : [];
  const fs0 = W < H ? 56 : 46, y0 = H - (W < H ? 220 : 90) - (lines.length - 1) * fs0 * 1.25;
  const captions = lines.length ? `<rect x="${(W * 0.05).toFixed(0)}" y="${(y0 - fs0).toFixed(0)}" width="${(W * 0.9).toFixed(0)}" height="${(lines.length * fs0 * 1.25 + 16).toFixed(0)}" rx="10" fill="#000" opacity="0.55"/>` + lines.map((l, i) => `<text x="${W / 2}" y="${(y0 + i * fs0 * 1.25).toFixed(0)}" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="${fs0}" fill="#fff" text-anchor="middle">${l.replace(/[<&>]/g, " ")}</text>`).join("") : "";
  return { ...d, frame: (t) => {
    const a = scene.transition_in === "cut" ? 1 : Math.min(1, t / FADE), b = scene.transition_out === "cut" ? 1 : Math.min(1, (d.duration - t) / FADE), k = Math.max(0, Math.min(a, b));
    return d.frame(t) + (card ? (scene.renderer_type === "procedural_stickman" ? `<g transform="translate(0 ${(-d.H * 0.28).toFixed(1)})">` + cards.draw(card, t, d.duration, d.W, d.H) + "</g>" : cards.draw(card, t, d.duration, d.W, d.H)) : "") + captions + (k < 1 ? `<rect width="${W}" height="${H}" fill="#000" opacity="${((1 - k) * 0.6).toFixed(3)}"/>` : "");
  } };
}

// a drawn scene is kept under this name: what it draws (manifest.sceneHash) plus what only this film adds around it
const sceneKey = (film, s) => require("crypto").createHash("sha256").update(manifestLib.sceneHash(film, s) + "|" + [film.narration.enabled, s.captions.on, film.narration.enabled ? "" : s.narration_text, s.transition_in, s.transition_out, JSON.stringify(s.explanation_card)].join("|")).digest("hex").slice(0, 40);

// opts: { dir, ffmpeg, run, duration, tts, voice, approvedVoice, music, captions, onProgress(0..1), onStep(text), signal }
// -> { file, scenes:[{ id, hash, cached }], seconds, voiced, srt, warnings, notes }
async function assemble(manifest, o) {
  let spentPictures = 0;
  const { dir, run } = o, onStep = o.onStep || (() => {}), onProgress = o.onProgress || (() => {}), warnings = [], notes = [];
  fs.mkdirSync(path.join(dir, "clips"), { recursive: true });
  const stop = blockers(manifest, { image: !!(o.pictures && o.pictures.fetch), graphic: !!o.graphic });
  if (stop.length) throw Object.assign(new Error(`Scene ${stop[0].scene} (${stop[0].renderer.replace("_", " ")}) cannot be made: ${stop[0].why}.${stop.length > 1 ? ` ${stop.length - 1} more scene(s) are in the same position.` : ""}`), { status: 422, blockers: stop });
  // pictures: kept by what they show; a missing one is bought only when the caller says the price was accepted
  const assets = {}, want = pictureList(manifest, o.pictures && o.pictures.dir), toBuy = cuts(want);
  if (toBuy.length) {
    const per = o.pictures.price ?? 0.02;
    if (!o.pictures.approved) throw Object.assign(new Error(`${toBuy.length} picture(s) must be drawn by the image model, about $${(toBuy.length * per).toFixed(2)}. Approve the price first.`), { status: 402, pictures: toBuy.length, cost: +(toBuy.length * per).toFixed(3) });
    fs.mkdirSync(o.pictures.dir, { recursive: true });
    for (let i = 0; i < toBuy.length; i++) {
      if (o.signal && o.signal.aborted) throw Object.assign(new Error("cancelled"), { cancelled: true });
      onStep(`Drawing picture ${i + 1} of ${toBuy.length}`);
      const file = await o.pictures.fetch({ key: toBuy[i].key, prompt: toBuy[i].prompt, aspect: manifest.aspect, dir: o.pictures.dir });
      toBuy[i].file = file; toBuy[i].cached = false; spentPictures++;
    }
  }
  const sharp = require("sharp"), sz = manifestLib.ASPECTS[manifest.aspect];
  for (const w of want) { const f = w.file || (toBuy.find((x) => x.key === w.key) || {}).file; if (f && !assets[w.key]) assets[w.key] = "data:image/jpeg;base64," + (await sharp(f).resize(sz[0], sz[1], { fit: "cover" }).jpeg({ quality: 88 }).toBuffer()).toString("base64"); }
  let film = manifest, tracks = [];
  if (manifest.narration.enabled) {
    if (!o.approvedVoice) throw Object.assign(new Error("The narration costs money. Approve its price first."), { status: 402 });
    onStep("Recording the narration");
    const v = view(manifest);
    tracks = await audio.narrate(v, { tts: o.tts, voice: o.voice || audio.DEFAULT_VOICE, dir, duration: o.duration, signal: o.signal });
    const fitted = audio.fitToAudio(v, tracks);
    film = JSON.parse(JSON.stringify(manifest)); // the picture waits for the voice: the scene takes the longer of its own time and the voice
    let at = 0; film.scenes.forEach((s, i) => { s.duration = fitted.scenes[i].dur; s.narration_start = +at.toFixed(3); at += s.duration; s.narration_end = +at.toFixed(3); });
  }
  const done = [], events = []; let at = 0;
  for (let i = 0; i < film.scenes.length; i++) {
    if (o.signal && o.signal.aborted) throw Object.assign(new Error("cancelled"), { cancelled: true });
    const s = film.scenes[i], hash = sceneKey(film, s);
    const file = path.join(dir, "clips", hash + ".mp4"), cached = fs.existsSync(file);
    onStep(`Drawing scene ${i + 1} of ${film.scenes.length}${cached ? " (already drawn)" : ""}`);
    let d;
    if (s.renderer_type === "code_graphic" || s.renderer_type === "animated_diagram") {
      d = { events: [] };
      if (!cached) { const raw = await o.graphic(s, film, dir); await run(["-y", "-i", raw, "-t", String(s.duration), "-an", "-r", String(film.fps), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", file + ".part.mp4"], dir); fs.renameSync(file + ".part.mp4", file); }
    } else {
      d = R.prepare(s, film, assets);
      if (s.renderer_type === "procedural_stickman") for (const x of motionQC.checkScene(s, d, film).issues) warnings.push(`Scene ${i + 1} (${x.kind.replace("_", " ")}): ${x.msg}.`);
      if (!cached) await R.renderClip(dressed({ ...d, duration: s.duration }, s, film), { file: file + ".part.mp4", fps: film.fps }).then(() => fs.renameSync(file + ".part.mp4", file));
    }
    for (const e of d.events || []) if (e.t < s.duration) events.push({ t: +(at + e.t).toFixed(3), type: e.type });
    for (const e of s.sound_effects) events.push({ t: +(at + e.t).toFixed(3), type: e.type });
    done.push({ id: s.scene_id, hash, cached, file });
    at += s.duration; onProgress(0.8 * (i + 1) / film.scenes.length);
  }
  for (const s of film.scenes) if (s.transition_in === "slide" || s.transition_in === "zoom" || s.transition_out === "slide" || s.transition_out === "zoom") { notes.push("The slide and zoom transitions are drawn as a fade for now."); break; }
  // join the scenes (they share one codec, so nothing is re-encoded)
  onStep("Joining the scenes");
  const list = path.join(dir, "list.txt"), silent = path.join(dir, "silent.mp4");
  fs.writeFileSync(list, done.map((c) => `file '${c.file.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
  await run(["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", silent], dir);
  // the sound: narration and music through the Explainer Studio's mix, then the action's own effects on top
  onStep(tracks.length || o.music ? "Mixing the sound" : "Finishing");
  const mode = film.audio.mode, effectsOn = mode !== "silent" && mode !== "narration", voiced = tracks.length > 0;
  const base = path.join(dir, effectsOn ? "base.mp4" : "final.mp4");
  const out = await audio.assemble({ video: silent, manifest: view(film), tracks, music: o.music || null, captions: voiced && o.captions !== "none" ? (o.captions || "burn") : "none", out: base, dir, run, duration: o.duration, fontsDir: o.fontsDir });
  warnings.push(...out.warnings);
  const total = film.scenes.reduce((a, s) => a + s.duration, 0);
  if (effectsOn && events.length) {
    const wav = path.join(dir, "effects.wav"); fs.writeFileSync(wav, ink.synth(events.sort((p, q) => p.t - q.t), total));
    const had = voiced || !!o.music;
    await run(had ? ["-y", "-i", base, "-i", wav, "-filter_complex", `[1:a]volume=0.7,aresample=48000[fx];[0:a][fx]amix=inputs=2:normalize=0:duration=first[a]`, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", path.join(dir, "final.mp4")]
      : ["-y", "-i", base, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", path.join(dir, "final.mp4")], dir);
    fs.rmSync(base, { force: true });
  } else if (effectsOn) fs.renameSync(base, path.join(dir, "final.mp4"));
  fs.rmSync(silent, { force: true });
  onProgress(1);
  return { file: path.join(dir, "final.mp4"), scenes: done.map(({ id, hash, cached }) => ({ id, hash, cached })), pictures: { drawn: spentPictures, reused: want.length - spentPictures, list: want.map((w) => ({ scene: w.scene, key: w.key })) }, seconds: total, voiced, srt: out.srt, warnings, notes, film };
}

module.exports = { sceneKey, pictureList, cuts, assemble, blockers, view, dressed, LOCAL };
