// 3D guide (Story mode, second mode): a free 3D animation drawn in the browser gives a few guide pictures; an image model turns each into a
// detailed cinematic still; you approve the stills; a video model makes the film from them. Nothing here calls a paid service: this file only
// builds the requests and the price estimates, so it can be tested without spending.

const STILL_MODEL = "google/gemini-3.1-flash-image";
const STILL_COST = 0.07; // measured: $0.0684 a still

// one fixed description is used in every still and in the video prompt, so the horse and rider do not change between shots
const SCENES = {
  dunes: {
    id: "dunes",
    name: "Rider in the dune valley",
    place: "a winding valley of golden sand dunes at sunset",
    subject: "One dark bay horse with a black mane and a long braided black tail, a brown leather saddle and bridle. One rider in a dark charcoal long robe with a brown leather vest, a red turban and a long red scarf streaming in the wind.",
    shots: [
      { id: "s1", label: "Low side tracking" },
      { id: "s2", label: "Close side view" },
      { id: "s3", label: "From behind" },
      { id: "s4", label: "High wide reveal" },
    ],
    story: "The camera tracks low beside the galloping horse, swings round behind the rider, then rises and pulls back into a high wide reveal of the valley.",
  },
};

// the two video models that were tried on real renders. Wan takes a first and a last picture; Muse takes up to four reference pictures.
const MODELS = {
  wan: { id: "alibaba/wan-3.0", name: "Wan 3.0", resolution: "480p", perSecond: 0.05, needs: ["s1", "s4"], note: "Starts on the first picture and ends on the last. Cheapest.", cheapest: true },
  muse: { id: "meta/muse-video-2", name: "Muse Video 2", resolution: "720p", perSecond: 0.08, needs: ["s1", "s2", "s3", "s4"], note: "The four pictures steer the look. Sharper, costs more." },
};
const SECONDS = [5, 8, 10];
const DEFAULT_SECONDS = 5;

const BASE_STILL = "Photorealistic high-detail cinematic film still, shot on an anamorphic lens, 35mm film grain, golden-hour light. Keep the exact composition, camera angle, pose and landscape shapes of the reference picture, and make everything in it look real.";
const ONE_ONLY = "There is exactly one horse and exactly one rider in the whole picture: no other horses, no other riders, no copies, no reflections.";

function scene(id) { return SCENES[id] || null; }

function cleanSubject(text, fallback) {
  const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 500);
  return t || fallback;
}

// the prompt for one still. The reference sent with it is ONLY that shot's own render frame: sending another still as well made the model paste
// that horse into the picture (a second horse in the frame), so consistency comes from the shared subject text instead.
function stillPrompt(sceneId, shotId, subject) {
  const sc = scene(sceneId); if (!sc) return null;
  const shot = require("./guide3d-shots")[sceneId]?.[shotId];
  if (!shot) return null;
  return [BASE_STILL, `${shot} The scene: ${sc.place}.`, cleanSubject(subject, sc.subject), ONE_ONLY,
    "Realistic anatomy, muscles, tack and fabric folds, sand ripples, dust in warm backlight, long soft shadows, hazy sky. No text, no watermark."].join(" ");
}

function videoPrompt(sceneId, subject) {
  const sc = scene(sceneId); if (!sc) return null;
  return [`Cinematic film, one continuous take, ${sc.place}.`, cleanSubject(subject, sc.subject), sc.story,
    "Use the pictures for the exact look of the horse, the rider and the land. Exactly one horse and one rider in every shot, never a second one.",
    "Realistic gallop, flying dust in warm backlight, long shadows, anamorphic lens, film grain, wind and hoofbeats."].join(" ");
}

function estimate(modelKey, seconds, stills = 0) {
  const m = MODELS[modelKey]; if (!m) return null;
  const s = SECONDS.includes(Number(seconds)) ? Number(seconds) : DEFAULT_SECONDS;
  const video = +(m.perSecond * s).toFixed(2), pictures = +(stills * STILL_COST).toFixed(2);
  return { seconds: s, video, stills: pictures, total: +(video + pictures).toFixed(2) };
}

const isPicture = (u) => typeof u === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(u) && u.length < 8e6;

// the OpenRouter video request, or { error } when a picture the model needs is missing
function videoRequest(modelKey, sceneId, seconds, subject, stills = {}) {
  const m = MODELS[modelKey], sc = scene(sceneId);
  if (!m || !sc) return { error: "Pick a video model and a scene." };
  const missing = m.needs.filter((id) => !isPicture(stills[id]));
  if (missing.length) return { error: `${m.name} needs the approved pictures for ${missing.join(", ")}. Make those pictures first.` };
  const img = (id) => ({ type: "image_url", image_url: { url: stills[id] } });
  const dur = SECONDS.includes(Number(seconds)) ? Number(seconds) : DEFAULT_SECONDS;
  const body = { model: m.id, prompt: videoPrompt(sceneId, subject), duration: dur, resolution: m.resolution, aspect_ratio: "16:9", generate_audio: true };
  // Wan refuses reference pictures next to first and last pictures, so each model gets only the form it accepts
  if (modelKey === "wan") body.frame_images = [{ ...img(m.needs[0]), frame_type: "first_frame" }, { ...img(m.needs[1]), frame_type: "last_frame" }];
  else { body.task = "generate"; body.input_references = m.needs.map(img); }
  return { body, ...estimate(modelKey, dur) };
}

module.exports = { STILL_MODEL, STILL_COST, SCENES, MODELS, SECONDS, DEFAULT_SECONDS, scene, cleanSubject, stillPrompt, videoPrompt, estimate, videoRequest, isPicture };
