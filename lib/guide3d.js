// 3D guide (Story mode, second mode): a free 3D animation drawn in the browser gives a few guide pictures; an image model turns each into a
// detailed cinematic still; you approve the stills; a video model makes the film from them. Nothing here calls a paid service: this file only
// builds the requests and the price estimates, so it can be tested without spending.

const STILL_MODEL = "google/gemini-3.1-flash-image";
const STILL_COST = 0.07; // measured: $0.0684 a still
// a cheap picture check runs after every still in the automatic flow (about a tenth of a cent): one horse, one rider, sound anatomy, sharp
const CHECK_MODEL = "google/gemini-3.5-flash";
const CHECK_COST = 0.002;
const CHECK_PROMPT = 'You are checking one film still before it is used to make a video. Count carefully. Answer ONLY with JSON: {"horses":n,"riders":n,"ok":true|false,"problems":"short text"}. ok is true only if there is exactly one horse and exactly one rider, the horse has a normal body with four legs and one head, the rider has one head, two arms and sits on the horse, nothing looks melted, ghostly or doubled, and the picture is sharp and detailed. If a reference photo of the intended rider is attached as a second picture, also add "face":true|false saying whether the rider in the first picture is clearly the same person (true if the face is too small or turned away to judge), and ok must be false when face is false. If not ok, say in "problems" what to fix.';

const CHECK_PROMPT_WORLD = 'You are checking one film still before it is used to make a video. Answer ONLY with JSON: {"ok":true|false,"problems":"short text"}. ok is true only if the picture looks like a sharp, real photographed scene (not a 3D render, cartoon or game), the main subject is whole and has a believable shape, nothing important is duplicated, melted or distorted, and there is no text or watermark. problems says in one short sentence what is wrong, or is empty.';
// one fixed description is used in every still and in the video prompt, so the horse and rider do not change between shots
const SCENES = {
  dunes: {
    id: "dunes",
    name: "Rider in the dune valley",
    place: "a winding valley of golden sand dunes at sunset",
    horse: "One dark bay horse with a black mane and a long braided black tail, a brown leather saddle and bridle.",
    outfit: "a dark charcoal long robe with a brown leather vest and a long red scarf streaming in the wind",
    subject: "One dark bay horse with a black mane and a long braided black tail, a brown leather saddle and bridle. One rider in a dark charcoal long robe with a brown leather vest, a red turban and a long red scarf streaming in the wind.",
    shots: [
      { id: "s1", label: "Low side tracking" },
      { id: "s2", label: "Close side view" },
      { id: "s3", label: "From behind" },
      { id: "s4", label: "High wide reveal" },
    ],
    story: "The camera tracks low beside the galloping horse, swings round behind the rider, then rises and pulls back into a high wide reveal of the valley.",
  },
  // a world the AI built from the idea (any place, any subject): nothing about it is fixed, the idea and the 3D guide pictures describe it
  world: {
    id: "world", name: "Your 3D world", generic: true, place: "the place described by the director's idea", subject: "",
    shots: [{ id: "s1", label: "Wide opening" }, { id: "s2", label: "Close tracking" }, { id: "s3", label: "Side angle" }, { id: "s4", label: "High wide reveal" }],
    story: "The camera opens wide on the place, moves in to track the main subject closely, swings to a side angle, then rises into a high wide reveal.",
  },
};

// the two video models that were tried on real renders. Wan takes a first and a last picture; Muse takes up to four reference pictures.
const MODELS = {
  wan: { id: "alibaba/wan-3.0", name: "Wan 3.0", resolution: "480p", perSecond: 0.05, needs: ["s1", "s4"], note: "Starts on the first picture and ends on the last. Cheapest.", cheapest: true },
  muse: { id: "meta/muse-video-2", name: "Muse Video 2", resolution: "720p", perSecond: 0.08, needs: ["s1", "s2", "s3", "s4"], note: "The four pictures steer the look. Sharper, costs more." },
};
const SECONDS = [4, 5, 6, 7, 8, 9, 10];
const DEFAULT_SECONDS = 10; // asked for nothing: 10 s. "5 sec" in the idea (or the length picked) makes it that long
// the length the idea asks for ("make it 5 sec", "8 seconds"), kept to what the film can be; null when it asks for none
function secondsFromIdea(text) {
  const m = String(text || "").match(/\b(\d{1,2})\s*(?:-\s*)?(?:sec(?:ond)?s?|s)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= SECONDS[0] ? Math.min(n, SECONDS[SECONDS.length - 1]) : SECONDS[0];
}

const BASE_STILL = "Photorealistic ultra-detailed cinematic film still, 8K, razor-sharp focus on the horse and rider, shot on an anamorphic lens, 35mm film grain, golden-hour light, individual hairs, skin pores, fabric weave and sand grains visible. Keep the exact composition, camera angle, pose and landscape shapes of the reference picture, and make everything in it look real.";
const ONE_ONLY = "There is exactly one horse and exactly one rider in the whole picture: no other horses, no other riders, no copies, no reflections.";

// Cameo: one of the user's saved influencers is the rider. The first reference sent with a still is its own render frame (camera and pose); the
// rest are that person's pictures (face and look). The words fix the rest of the description.
const cleanCameo = (c) => (c && typeof c === "object" && String(c.name || "").trim()) ? { name: String(c.name).replace(/\s+/g, " ").trim().slice(0, 60), desc: String(c.desc || "").replace(/\s+/g, " ").trim().slice(0, 240) } : null;
function riderText(sc, cameo, subject) {
  const c = cleanCameo(cameo);
  if (!c) return cleanSubject(subject, sc.subject);
  return `${sc.horse} One rider: ${c.name}${c.desc ? ", " + c.desc : ""}. The rider is exactly the person shown in the cameo reference pictures: the same face, skin tone, eyes, eyebrows, nose, lips, hair and build, drawn sharp and fully detailed down to skin texture, pores and individual hairs. Wearing ${sc.outfit}.`;
}

function scene(id) { return SCENES[id] || null; }

function cleanSubject(text, fallback) {
  const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 500);
  return t || fallback;
}

// the prompt for one still. The reference sent with it is ONLY that shot's own render frame: sending another still as well made the model paste
// that horse into the picture (a second horse in the frame), so consistency comes from the shared subject text instead.
// the user's own idea for the film (mood, time of day, story); the 3D guide still sets the camera and the pose
const cleanIdea = (t, max = 300) => String(t || "").replace(/\s+/g, " ").trim().slice(0, max);
// the look is always real, cinematic live-action footage, unless the idea itself asks for another style (cartoon, anime, painting...)
// the core turns a short idea into one detailed scene (a cheap text model, a fraction of a cent); the user reads and approves it before any picture is made
const SCENE_COST = 0.002;
function scenePrompt(idea, cameo) {
  const c = cleanCameo(cameo), i = cleanIdea(idea);
  return [
    "You write the scene for one short photorealistic cinematic film. Turn the director's idea into ONE detailed scene description, 90 to 140 words, plain flowing sentences, no list, no heading, no quotes.",
    "The land is a desert dune valley (if the idea names another place, bring its mood and colours into the dunes). Exactly one horse and exactly one rider, never more.",
    "Describe: the sky and weather, the direction and colour of the light, dust and wind, the colours of the land, the horse's coat and tack, the rider's clothing, the mood, and how the film feels. Real live-action look, never a cartoon" + (wantsOtherStyle(i) ? " (unless the idea asks for another style: then follow that style)" : "") + ".",
    "Do not mention seconds, shots, cuts, camera names, text or logos. Keep every detail the director gave, and invent the rest to fit.",
    c ? "The rider is " + c.name + (c.desc ? ", " + c.desc : "") + ". Keep that." : "",
    "Return only the scene description.",
    "The director's idea: " + (i || "a lone rider gallops through a dune valley at golden hour") + "."].filter(Boolean).join(" ");
}
const cleanScene = (t) => cleanIdea(t, 900);

// ---- the 3D world: Three.js code written by an AI for the idea. It runs only in a locked sandbox in the browser and only draws; it is also checked here first.
const WORLD_COST = 0.03; // estimate for one world (a text model writing about 5 000 characters of code)
const WORLD_FORBIDDEN = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|import|importScripts|eval|Function|constructor|prototype|__proto__|document|window|parent|top|self|globalThis|frames|localStorage|sessionStorage|indexedDB|cookie|postMessage|navigator|location|Worker|SharedWorker|require|process|setTimeout|setInterval|requestAnimationFrame|Image|TextureLoader|ImageBitmap|Blob|URL|atob|btoa|alert|open|close|history|opener)\b/;
function worldPrompt(idea) {
  const i = cleanIdea(idea, 600);
  return [
    "You write Three.js code (r187, the global THREE is given) for a short deterministic 10 second animation. It is only a camera and layout guide for a film, so it should look rich and clear but stay simple.",
    'Answer ONLY with JSON: {"labels":["...","...","...","..."],"code":"..."}. labels are four short names (2 to 4 words) for the four camera shots. code is the body of a function with the parameters (THREE, scene, camera, W, H).',
    "In code: build the whole world with built-in geometry only (BoxGeometry, CylinderGeometry, SphereGeometry, ConeGeometry, PlaneGeometry, TorusGeometry, ExtrudeGeometry, Points) and standard or basic materials, set scene.background and scene.fog, add lights (one warm or cold key DirectionalLight and a HemisphereLight), no shadows.",
    "Build 10 to 40 meaningful objects that tell the idea (ground, sky colours, landmarks, the main subject made of several parts so it looks like what it is). No textures, no images, no network, no loading, no DOM, no timers, no random numbers (use sine formulas). Do not use any of these words: fetch, import, eval, Function, document, window, parent, top, self, globalThis, setTimeout, setInterval, requestAnimationFrame, Image, URL, Blob, location, navigator.",
    "End with: return { frame(t) { ... } } where t is seconds from 0 to 10. frame(t) moves what is animated and sets camera.position, camera.fov (between 24 and 50) and calls camera.lookAt(x, y, z) and camera.updateProjectionMatrix(). The same t must always draw the same picture.",
    "The camera makes four shots in order, each about 2.5 s: 1 a wide opening shot of the place, 2 a close tracking shot beside the main subject, 3 a side angle, 4 a high wide reveal. The four labels name them. The main subject must be in view in all four.",
    "Keep the code under 9000 characters. No comments.",
    "The director's idea: " + (i || "a quiet landscape at golden hour") + "."].join(" ");
}
// the reply of the model -> { code, labels } or { error }
function cleanWorld(text) {
  const raw = String(text || ""), m = raw.match(/\{[\s\S]*\}/);
  let v; try { v = JSON.parse(m ? m[0] : raw); } catch (e) { return { error: "The 3D scene came back unreadable." }; }
  const code = typeof v.code === "string" ? v.code.trim() : "";
  if (code.length < 80 || code.length > 14000) return { error: "The 3D scene code had the wrong size." };
  if (WORLD_FORBIDDEN.test(code)) return { error: "The 3D scene code used something that is not allowed." };
  if (!/\breturn\s*\{[\s\S]*frame\b/.test(code)) return { error: "The 3D scene code did not return a frame function." };
  try { new Function("THREE", "scene", "camera", "W", "H", code); } catch (e) { return { error: "The 3D scene code has a mistake: " + String(e.message).slice(0, 120) }; } // only compiled, never run here
  const defaults = ["Wide opening", "Close tracking", "Side angle", "High wide reveal"];
  const labels = defaults.map((d, i) => String((Array.isArray(v.labels) && v.labels[i]) || d).replace(/[^\w \-',.]/g, "").trim().slice(0, 40) || d);
  return { code, labels };
}

const OTHER_STYLE = /\b(cartoon|anime|animated|animation|pixar|disney|illustrat\w*|paint(?:ing|ed)|watercolou?r|sketch|comic|claymation|clay|lego|pixel|8[- ]?bit|low[- ]?poly|stylized|stylised|cel[- ]?shad\w*|manga|oil paint\w*|storybook|vector)\b/i;
const wantsOtherStyle = (t) => OTHER_STYLE.test(String(t || ""));
const REAL_LOOK = "Real cinematic live-action look: photographed on a real camera with real light, a real horse and a real rider. Not a cartoon, not animation, not a 3D render, not CGI, not a game, not an illustration.";
const styleLine = (idea) => (wantsOtherStyle(idea) ? "The director asked for a different style in the idea: follow that style." : REAL_LOOK);
const ideaLine = (t) => { const i = cleanIdea(t, 900); return i ? `The director's idea, to be followed for mood, light and story (the horse, the rider and the camera stay as described): ${i}.` : ""; };

const BASE_WORLD = "Photorealistic ultra-detailed cinematic film still, 8K, razor-sharp focus on the main subject, shot on an anamorphic lens, 35mm film grain, natural cinematic light, real materials and textures.";
const REAL_LOOK_WORLD = "Real cinematic live-action look: photographed on a real camera with real light and real places. Not a cartoon, not animation, not a 3D render, not CGI, not a game, not an illustration.";
const styleLineWorld = (idea) => (wantsOtherStyle(idea) ? "The director asked for a different style in the idea: follow that style." : REAL_LOOK_WORLD);
function stillPromptWorld(sc, shotId, fix, idea) {
  const shot = (sc.shots.find((x) => x.id === shotId) || {}).label; if (!shot) return null;
  const i = cleanIdea(idea, 900);
  return [wantsOtherStyle(idea) ? BASE_WORLD.replace(/Photorealistic /, "") : BASE_WORLD, styleLineWorld(idea), `Camera shot: ${shot}.`, i ? `The scene, from the director's idea: ${i}.` : "",
    "The reference picture is a simple 3D render that only shows the camera angle, the layout of the place and where the subject is. Keep that composition and turn it into a real photographed scene with realistic detail. No text, no watermark.",
    fix ? `The last attempt had a problem: ${String(fix).replace(/\s+/g, " ").slice(0, 200)}. Fix exactly that.` : ""].filter(Boolean).join(" ");
}
function stillPrompt(sceneId, shotId, subject, fix, idea, cameo) {
  const sc = scene(sceneId); if (!sc) return null;
  if (sc.generic) return stillPromptWorld(sc, shotId, fix, idea);
  const shot = require("./guide3d-shots")[sceneId]?.[shotId];
  if (!shot) return null;
  return [wantsOtherStyle(idea) ? BASE_STILL.replace(/Photorealistic /, "") : BASE_STILL, styleLine(idea), `${shot} The scene: ${sc.place}.`, riderText(sc, cameo, subject), cleanCameo(cameo) ? "The first reference picture only shows the camera angle, the pose and the land; the other reference pictures show the rider's real face and look, copy that person." : "", ideaLine(idea), ONE_ONLY,
    "Realistic anatomy, muscles, tack and fabric folds, sand ripples, dust in warm backlight, long soft shadows, hazy sky. No text, no watermark.",
    fix ? `The last attempt had a problem: ${String(fix).replace(/\s+/g, " ").slice(0, 200)}. Fix exactly that.` : ""].filter(Boolean).join(" ");
}

function videoPrompt(sceneId, subject, idea, cameo) {
  const sc = scene(sceneId); if (!sc) return null;
  if (sc.generic) return ["Cinematic film, one continuous take.", styleLineWorld(idea), sc.story, cleanIdea(idea, 900) ? `The director's idea, to be followed for the place, the subject, the mood and the story: ${cleanIdea(idea, 900)}.` : "", "Use the pictures for the exact look of the place and the subject (the 3D render only gave the camera moves and the shapes, it is not the look). Keep the same subject in every shot.", "Natural motion, real light, anamorphic lens, film grain, matching sound."].filter(Boolean).join(" ");
  return [`Cinematic film, one continuous take, ${sc.place}.`, styleLine(idea), riderText(sc, cameo, subject), sc.story, ideaLine(idea),
    "Use the pictures for the exact look of the horse, the rider and the land (the 3D render only gave the camera moves and the shapes, it is not the look). Exactly one horse and one rider in every shot, never a second one.",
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
function videoRequest(modelKey, sceneId, seconds, subject, stills = {}, idea = "", cameo = null) {
  const m = MODELS[modelKey], sc = scene(sceneId);
  if (!m || !sc) return { error: "Pick a video model and a scene." };
  const missing = m.needs.filter((id) => !isPicture(stills[id]));
  if (missing.length) return { error: `${m.name} needs the approved pictures for ${missing.join(", ")}. Make those pictures first.` };
  const img = (id) => ({ type: "image_url", image_url: { url: stills[id] } });
  const dur = SECONDS.includes(Number(seconds)) ? Number(seconds) : DEFAULT_SECONDS;
  const body = { model: m.id, prompt: videoPrompt(sceneId, subject, idea, cameo), duration: dur, resolution: m.resolution, aspect_ratio: "16:9", generate_audio: true };
  // Wan refuses reference pictures next to first and last pictures, so each model gets only the form it accepts
  if (modelKey === "wan") body.frame_images = [{ ...img(m.needs[0]), frame_type: "first_frame" }, { ...img(m.needs[1]), frame_type: "last_frame" }];
  else { body.task = "generate"; body.input_references = m.needs.map(img); }
  return { body, ...estimate(modelKey, dur) };
}

module.exports = { CHECK_PROMPT_WORLD, WORLD_COST, worldPrompt, cleanWorld, WORLD_FORBIDDEN, STILL_MODEL, STILL_COST, CHECK_MODEL, CHECK_COST, CHECK_PROMPT, SCENES, MODELS, SECONDS, DEFAULT_SECONDS, scene, cleanSubject, secondsFromIdea, wantsOtherStyle, scenePrompt, cleanScene, SCENE_COST, cleanIdea, cleanCameo, stillPrompt, videoPrompt, estimate, videoRequest, isPicture };
