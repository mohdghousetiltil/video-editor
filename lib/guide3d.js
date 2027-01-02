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
  muse: { id: "meta/muse-video-2", name: "Muse Video 2", resolution: "720p", perSecond: 0.08, guidePerSecond: 0.17, needs: ["s1", "s2", "s3", "s4"], note: "The four pictures steer the look. Sharper, costs more." },
};
// film from the 3D guide VIDEO itself (not four pictures): the guide MP4 goes to the model as a reference video.
// Measured on a 4 s test (Dec 2026): Muse kept the guide's camera and layout (0.64 USD), Seedance Mini made a nicer picture but its own camera (0.36 USD).
const GUIDE_MODELS = {
  guided: { id: "meta/muse-video-2", name: "Guided (Muse Video 2)", perSecond: 0.17, preserve: true, note: "Follows the guide's camera and layout." },
  free: { id: "bytedance/seedance-2.0-mini", name: "Free camera (Seedance Mini)", perSecond: 0.1, preserve: false, note: "Cheaper, takes the place and subject but chooses its own camera." },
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
const IDEA_COST = 0.0005;
// the dice: no list of themes. The AI invents a batch of film ideas at a time, each one a different world (place, subject, era, mood),
// told to stay clear of everything handed out lately; the dice gives them out one by one and asks for a new batch when they run out
const IDEA_BATCH = 6;
function ideaPrompt(recent, n = IDEA_BATCH) {
  const avoid = (Array.isArray(recent) ? recent : []).map((x) => cleanIdea(x, 160)).filter(Boolean).slice(-40);
  return "Invent " + n + " completely different ideas for a 10 second cinematic film shot. Each one is a different world: a different place, subject, era and mood from the others"
    + " (anything at all: nature, cities, machines, animals, the past, the future, the tiny, the enormous, the everyday, the impossible). Surprise me: nothing generic, no clichés like a lone traveller at sunset."
    + " Each idea is ONE sentence of 14 to 28 words: who or what is in it and what they do, the place, the time of day and the light or weather. Visual and specific, something a camera can film in one place."
    + " No people's names, no brand names, no quotes, no dialogue."
    + (avoid.length ? " Stay clearly away from these, already used: " + avoid.map((x) => "\"" + x + "\"").join("; ") + "." : "")
    + " Reply with the " + n + " sentences only, one per line, no numbers.";
}
/** The ideas in a reply: one per line, without numbers, bullets or quotes; too short or repeated ones dropped. */
function cleanIdeaList(t) {
  const out = [];
  for (const line of String(t || "").split(/\n/)) {
    const x = cleanIdea(line.replace(/^[\s"'“”*\-•]*(\d+[.):]\s*)?[\s"'“”*]*/, "").replace(/[\s"'“”*]+$/g, "").replace(/\s+/g, " "), 300);
    if (x.length >= 30 && !out.some((y) => sameIdea(x, y))) out.push(x);
  }
  return out;
}
/** Two ideas are the same when most of their meaningful words match. */
function sameIdea(a, b) {
  const w = (t) => new Set(String(t || "").toLowerCase().match(/[a-z]{4,}/g) || []), A = w(a), B = w(b);
  if (!A.size || !B.size) return false;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / Math.min(A.size, B.size) >= 0.6;
}
function cleanIdeaReply(t) { const x = String(t || "").trim().split(/\n/)[0].replace(/^[\s"'“”*-]+|[\s"'“”*]+$/g, "").replace(/\s+/g, " "); return cleanIdea(x, 300); } /* the first line only, without quotes */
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

// ready-made free (CC0) models the AI scenes can place with K.model(name): kind says how it is sized (by its longest side or its height, in metres) and which animations it has
// The old built-in set (Kenney trains and cars, Quaternius people and animals) is gone: every ready-made model now comes from the CC0 library
// (lib/asset-library.js, served from vd0-assets.pages.dev), picked per idea. Kept as an empty list so the catalogue the page receives stays the same shape.
const MODELS3D = [];
// things the idea names that have a library model on offer but the scene code never loads (it built them from shapes instead):
// [{ word, name }] with the model to use. The head noun of a model's name is its last real word (lib-1990s-taxi -> taxi).
const SIZE_WORD = /^(\d+\w*|small|big|large|tall|short|old|new|low|high|lod\d*|v\d+|a|b|c|0\d)$/;
const headNoun = (name) => String(name).replace(/^lib-/, "").split(/[-_]+/).filter((w) => w && !SIZE_WORD.test(w)).pop() || "";
// colours the idea gives library things ("a red umbrella", "the yellow taxi"): a K.tint line for each, added before the scene's last return
const COLOURS = { red: 0xc8161d, blue: 0x1f5fd1, yellow: 0xf2c218, green: 0x2e8b3a, white: 0xf2f2ee, black: 0x161616, pink: 0xe86aa6, purple: 0x6b3fa0, orange: 0xee7a1a, brown: 0x6b4423, grey: 0x7d7d7d, gray: 0x7d7d7d, silver: 0xbfc3c7, gold: 0xd4a52a };
function addTints(idea, code) {
  const text = String(idea || "").toLowerCase(), lines = [];
  for (const name of modelNamesIn(code).filter((x) => x.startsWith("lib-"))) {
    const n = headNoun(name); if (n.length < 3) continue;
    const m = text.match(new RegExp("\\b(" + Object.keys(COLOURS).join("|") + ")\\s+(?:[a-z]+\\s+)?" + n + "(?:s|es)?\\b"));
    if (m) lines.push("K.tint('" + name + "', 0x" + COLOURS[m[1]].toString(16).padStart(6, "0") + ");");
  }
  if (!lines.length) return code;
  const at = [...String(code).matchAll(/\n\s*return\s*\{/g)].pop(); if (!at) return code;
  return code.slice(0, at.index) + "\n" + lines.join("\n") + code.slice(at.index);
}
function missingThings(idea, code, lib) {
  const words = new Set(String(idea || "").toLowerCase().match(/[a-z]+/g) || []), used = new Set(modelNamesIn(code)), out = [];
  const has = (w) => words.has(w) || words.has(w + "s") || words.has(w + "es") || (w.endsWith("y") && words.has(w.slice(0, -1) + "ies"));
  const byNoun = new Map();
  for (const m of lib || []) { const n = headNoun(m.name); if (n.length < 3 || !has(n)) continue; if (!byNoun.has(n)) byNoun.set(n, []); byNoun.get(n).push(m); }
  for (const [word, ms] of byNoun) {
    if (ms.some((m) => used.has(m.name))) continue;
    const best = ms.find((m) => !/cosy|cozy/i.test(m.style || m.what || "")) || ms[0];
    out.push({ word, name: best.name });
  }
  return out;
}
const modelNamesIn = (code) => [...new Set([...String(code || "").matchAll(/K\.model\(\s*["']([\w-]+)["']/g)].map((m) => m[1]))];
// models picked from the CC0 library for this idea (lib/asset-library.js): real-world size, so K.model(name) needs no scale
const libDescribed = (lib) => (lib && lib.length ? " Models picked for this idea from a large library, names start with lib-, already at their real size in metres (K.model(name) with no multiplier; a multiplier only if the idea needs it bigger or smaller), these are realistic and filmic, so ALWAYS use a lib- model for every person, animal, vehicle and object that has one here. They are listed best match first: for each thing take the FIRST lib- model that is that thing (an elderly man for an old man, the realistic one before a cosy stylised one), and give different people different models when there are several: " + lib.map((m) => m.name + " (" + m.what + ")").join(", ") + ". Each gives its real length (along the way it faces), width and height. Prefer real scans and detailed models; the ones marked cosy stylised look cartoonish, so use them only when nothing else fits or the idea asks for a cartoon look. Animated ones list their clips: pose them only with a clip that model lists, for example group.pose('walk', t). Layout rules: to make a long pier, road, fence, wall or track from a piece, line copies up end to end along one straight line, each one exactly the piece's length further on, with no gaps and the same rotation. Stand people, animals and props on whatever is below them with y = K.groundAt(x, z), which finds the top of the terrain, pier deck, rock or floor at that spot (call it inside frame(t) for anything that moves, never guess deck heights. To ride a horse, bicycle, motorbike or camel, put the rider in the same group as the mount at the same x and z, standing at y = 0 of that group (never lift the rider yourself): the renderer seats them astride; use a lib- bicycle or motorbike when one is listed instead of building one), and keep their path clear of props. Keep boats on the water surface. A train is ONE locomotive at the front pulling wagons: put the wagons (boxcar, flatcar, hopper car, tank car, passenger car, train wagon) coupled behind it on the same track, end to end, each exactly its own length further back and with the same rotation, never a second locomotive where a wagon belongs; lay the railway-track pieces under the whole train the same way. Use at most 12 different model names in one scene." : "");

// ---- the 3D world: Three.js code written by an AI for the idea. It runs only in a locked sandbox in the browser and only draws; it is also checked here first.
const WORLD_COST = 0.08; // estimate for one world: the code3d writer (Muse Spark 1.3, lib/intelligence/text-router.js) thinking and writing up to about 16 000 characters
const CODE_JOB = "code3d"; // the text router job that picks the scene writer
const FIX_ROUNDS = 2; // after the first look, at most two fix rounds (three looks), and the best round is kept
const GOOD_SCORE = 8; // a look that scores this (out of 10) with no clear fault ends the checking
// always refused, wherever they appear (these are how code escapes or reaches the network)
const WORLD_ALWAYS = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|import|importScripts|eval|Function|constructor|prototype|__proto__|globalThis|localStorage|sessionStorage|indexedDB|cookie|postMessage|Worker|SharedWorker|require|process|setTimeout|setInterval|requestAnimationFrame|Image|TextureLoader|ImageBitmap|Blob|URL|atob|btoa)\b/;
// refused only as a bare name: as a property they are ordinary (camera.top, shadow.camera.left, light.shadow.camera.top ...)
const WORLD_BARE = /(?<![.\w$])(document|window|parent|top|self|frames|navigator|location|alert|open|close|history|opener)\b/;
const WORLD_FORBIDDEN = { test: (c) => WORLD_ALWAYS.test(c) || WORLD_BARE.test(c) };
// A scene may name its OWN variable "top", "parent", "open"... (the top of a lighthouse). That is harmless, so it is renamed (top -> top_) instead
// of refusing the scene and paying for a second one. Only names the code declares itself are renamed, and the checks still run on the result:
// after the rename the browser's own object can't be reached by that name at all. An object key or shorthand ({ top }) is left for the checks to refuse.
const OWN_NAMES = ["document", "window", "parent", "top", "self", "frames", "navigator", "location", "alert", "open", "close", "history", "opener"];
/* the bare-name check looks only at real code: words inside strings and comments, and object keys ({ top: 2, left: -2 }), are harmless */
function bareCheckText(code) {
  return String(code).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ").replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""').replace(/([{,]\s*)([A-Za-z_$][\w$]*)(\s*:(?!:))/g, "$1k$3");
}
function renameOwnNames(code) {
  let out = String(code);
  for (const n of OWN_NAMES) {
    const declared = new RegExp(`\\b(?:const|let|var|function)\\s+${n}\\b|\\b(?:const|let|var)\\s[^;\\n]*,\\s*${n}\\s*=(?!=)|\\([^()]*\\b${n}\\b[^()]*\\)\\s*=>|\\bfunction\\s*\\w*\\s*\\([^()]*\\b${n}\\b[^()]*\\)`);
    if (!declared.test(out)) continue;
    let fresh = n + "_"; while (new RegExp(`\\b${fresh}\\b`).test(out)) fresh += "_";
    out = out.replace(new RegExp(`(?<![.\\w$])${n}(?![\\w$])`, "g"), (m, at, all) => {
      const before = all.slice(0, at).trimEnd().slice(-1), after = all.slice(at + n.length).trimStart()[0];
      return (before === "{" || before === ",") && (after === ":" || (inBraces(all, at) && (after === "," || after === "}"))) ? m : fresh;
    });
  }
  return out;
}
// is this place directly inside { } (an object or a block), not inside ( ) or [ ]?
function inBraces(code, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) { const c = code[i]; if (c === ")" || c === "]" || c === "}") depth++; else if (c === "(" || c === "[" || c === "{") { if (!depth) return c === "{"; depth--; } }
  return false;
}
// how long the 3D scene runs: "25 sec" in the idea, otherwise 20 s; 10 to 30 s. Its free MP4 is that long (the paid film stays 4 to 10 s)
const SCENE_SECONDS = [10, 30], DEFAULT_SCENE_SECONDS = 20;
function sceneSecondsOf(idea, asked) {
  const n = Number(asked) || (() => { const m = String(idea || "").match(/\b(\d{1,2})\s*(?:-\s*)?(?:sec(?:ond)?s?|s)\b/i); return m ? +m[1] : 0; })();
  return n ? Math.max(SCENE_SECONDS[0], Math.min(SCENE_SECONDS[1], Math.round(n))) : DEFAULT_SCENE_SECONDS;
}
// the season and weather an idea names: the 3D view adds them to the scene by itself (autumn colours and falling leaves, snow on the ground, blossom, rain)
function seasonOf(idea) {
  const t = String(idea || "").toLowerCase();
  const weather = /\b(snow|snowing|snowfall|snowflakes?|blizzard)\b/.test(t) ? "snow" : /\b(rain|rainy|raining|rainfall|drizzle|downpour|monsoon|storm|stormy|thunderstorm)\b/.test(t) ? "rain" : "";
  const season = /\b(autumn|autumnal|fall foliage|fall leaves|in the fall|october|november|falling leaves|harvest)\b/.test(t) ? "autumn"
    : /\b(winter|wintry|snowy|snow-covered|frost|frosty|december|january|christmas|blizzard)\b/.test(t) || weather === "snow" ? "winter"
    : /\b(spring|springtime|blossoms?|cherry blossom|april)\b/.test(t) ? "spring"
    : /\b(summer|summertime|midsummer|july|august|heatwave)\b/.test(t) ? "summer" : "";
  return { season, weather };
}
function worldPrompt(idea, style, lib, secs) {
  const i = cleanIdea(idea, 600), st = styleOf(style), D = sceneSecondsOf(idea, secs), q = +(D / 4).toFixed(1);
  return [
    "You write Three.js code (r187, the global THREE is given) for a deterministic " + D + " second animation." + " Keep it alive the whole time: the subject keeps doing its action from start to end, and other things move too (wind, water, birds, traffic, people in the background)." + " It may be shown as the finished film or used as the camera, layout and look of one, so make it polished: rich believable detail, real materials, a clean readable composition, and the main subject always clear.",
    'Answer in exactly this format and nothing else: first one line LABELS: name1 | name2 | name3 | name4 (four short names, 2 to 4 words, for the four camera shots), then the code alone inside one ```js fenced block. The code is the body of a function with the parameters (THREE, scene, camera, W, H); do not wrap it in a function and do not use JSON.',
    "In code: use the ready-made models listed below first; build only what has no model from built-in geometry (BoxGeometry, CylinderGeometry, SphereGeometry, ConeGeometry, PlaneGeometry, TorusGeometry, ExtrudeGeometry, LatheGeometry, TubeGeometry, Points), with smooth segment counts (32 or more round the curve) and K.rbox for anything boxy, and give every surface you build a K.mat material (below) instead of a plain colour. Start with K.mood(scene, moodName, { area }) which adds a matching sky, fog, sun and fill light that look right (moods: sunset, dawn, day, overcast, storm, night, desert, snow; pick the one that fits the idea and the style; area is half the width in metres of the part the camera sees, 30 to 150). After it never set scene.background or scene.fog and never add your own DirectionalLight or HemisphereLight (small warm PointLights for lamps, fires and windows are fine). For sea, lake or river water use const sea = K.water({ size, y }), scene.add(sea), and call sea.update(t) inside frame(t). K.terrain also takes surface: 'sand', 'cracked', 'grass', 'rock', 'snow', 'dirt', 'mud' or 'asphalt' for real ground detail (ripples, cracks, grain); pick the one that fits. For any pier, jetty, dock or boardwalk use K.boardwalk(length, width, height) (it runs along +x from where you place it, its deck top is at height above that point, posts go down into the water) instead of tiling models, and walk people along it with K.groundAt. K.flag(w, h, color) is a waving cloth flag (scene.add it, call flag.update(t) in frame(t)); K.chrome() is a polished metal material. K.mat(kind, colorHex) is a finished physically based material for anything you build: kind is one of metal, chrome, gold, brushed, carpaint, plastic, glossy, rubber, glass, tinted-glass, water, ceramic, marble, stone, concrete, brick, wood, varnished, fabric, velvet, leather, skin, paper, foliage, bark, ice, neon or screen (neon and screen glow in their colour); use it for every body, wall, floor, furniture and prop you make (K.mat('carpaint', 0xb01020) for a car body, K.mat('glass') for windows, K.mat('wood', 0x8a5a33) for a table). Nothing may float or sink by accident: set every prop, person and animal's y with K.groundAt(x, z) at its spot (never a fixed y = 0 on uneven ground), put things on tables or shelves at that surface's height, and inside frame(t) set y = K.groundAt(x, z) again for anything that moves along the ground; only birds, planes, kites, clouds, hanging lamps and signs are meant to be in the air. People doing things are posed for you: for someone cycling or riding a horse or motorbike, put the person at the bike's or animal's spot (in one group that moves together); for someone driving, put the person at the car's middle (they sit in the driver's seat, hands on the wheel); for someone carrying a cup, phone, bag, basket, book or fishing rod, add that thing to the person's group within half a metre of them about 1 m up (it goes into their hand); for someone pushing a pram, cart or wheelbarrow, put it just in front of them (it moves with them, hands on the handle). Rocks, wrecks or anything placed below the water surface get moving caustic light. The renderer itself adds ambient occlusion, soft shadows, water reflections, dusty fog, light shafts, glow on bright and emissive things and filmic tone mapping: never add your own post-processing, tone mapping or exposure changes. Set receiveShadow on the ground and castShadow on the main subject.",
    "Ready-made modelled objects look MUCH better than boxes, so use them whenever the idea has one of the models listed here: K.model(name, scaleMultiplier = 1) returns a group at its natural size, standing on y = 0, facing +x." + (lib && lib.length ? libDescribed(lib) : " No ready-made model fits this idea, so build everything from shapes.") + " Animated models (marked with their clips) can be posed: group.pose(clipName, seconds) with a clip that model lists (call it inside frame(t), for example man.pose('walk', t)). Use a name exactly as written and place the group yourself with position and rotation.y (rotation.y = 0 faces +x; +Math.PI / 2 faces -z; Math.PI faces -x). Mix them with K.terrain, K.scatter and your own boxes for everything that has no model. Never build a person, animal or vehicle from boxes if a listed model fits.",
    "The names THREE, scene, camera, W, H and K already exist: never declare them again (use other names such as terrainY or hh).",
    "A kit K is given (the sixth parameter after H) with ready-made quality pieces, use them: K.terrain({w,d,seg,height:(x,z)=>y,color:(x,y,z)=>[r,g,b] each 0 to 1}) a coloured ground mesh with real hills (never a flat plane; use K.noise(x*0.02,z*0.02), 0 to 1, for natural shapes; keep the area the subject moves on flat enough); K.sky(topHex,horizonHex,[sunX,sunY,sunZ]) a sky mesh with a sun glow (add it with scene.add); K.rbox(w,h,d,radius,material) a rounded, bevelled box for vehicle bodies, houses and furniture; K.scatter(geometry,material,count,i=>({x,y,z,s,ry})) many trees, rocks or props cheaply (return null to skip one); K.pine(height,leafHex) (a realistic conifer) and K.palm(height) (a realistic palm tree, always use it for palms), K.kite(colorHex, flyerGroup) (a flying kite with a tail and a string to the flyer's hands; always use it for kites, put it 8 to 12 m up and 6 to 10 m behind the flyer and keep it in the shots) and K.rock(size,colorHex) and K.cloud(size) return finished objects; K.rain() adds falling rain and wet shiny ground and K.snowfall() adds falling snow (call one once, before return, whenever the idea has rain, a storm or falling snow; nothing else is needed); you add to the scene (they are NOT geometries, never pass them to K.scatter; give K.scatter a new THREE.ConeGeometry or similar); K.rock(size,colorHex); K.cloud(size). Use K.mat for every surface (MeshStandardMaterial with believable roughness and metalness only when no K.mat kind fits) and K.mat('neon') or a little emissive for lit windows, signs and lamps. Build 25 to 60 meaningful objects that tell the idea: a ground with a few varied patches, the K.mood that fits the idea, 8 or more landmarks or props that make the place recognisable (trees, rocks, rails, buildings, waves, snow drifts, whatever fits), and a main subject made of many parts with clear details (for a train: wheels, windows, chimney, buffers, carriages in two colours; for a boat: hull, cabin, mast, sails) so it looks like what it is. Use two or three colours per object, not one flat colour, and a few small bright accents. No textures, no images, no network, no loading, no DOM, no timers, no random numbers (use sine formulas). Do not use any of these words: fetch, import, eval, Function, document, window, parent, top, self, globalThis, setTimeout, setInterval, requestAnimationFrame, Image, URL, Blob, location, navigator.",
    "End with: return { subject: mainSubjectObject3D, frame(t) { ... } } where subject is the group or mesh of the main subject (the page can then move the camera around it in other styles) and t is seconds from 0 to " + D + ". frame(t) moves what is animated and sets camera.position, camera.fov (between 24 and 50) and calls camera.lookAt(x, y, z) and camera.updateProjectionMatrix(). The same t must always draw the same picture.",
    "The camera makes four shots in order, each about " + q + " s: 1 a wide opening shot of the place, 2 a close tracking shot beside the main subject, 3 a side angle, 4 a high wide reveal. The four labels name them. The main subject must be in view in all four.",
    "K.mood already lights the scene; keep the main subject in the light and the picture readable, even at night.",
    ...(() => { const sw = seasonOf(idea); return sw.season || sw.weather ? ["The season and weather (" + [sw.season, sw.weather].filter(Boolean).join(", ") + ") are added to your scene afterwards by themselves: autumn colours and falling leaves, snow lying on the ground and trees, spring blossom, rain or snow falling. So make trees, bushes and grass plain green and the ground its normal colour, do not make your own falling leaves, and pick the K.mood that fits (overcast or storm for rain, snow for snow)."] : []; })(),
    "Framing: keep a variable for the main subject, and call camera.lookAt on its CURRENT position each frame (the subject moves). Set the camera distance from the subject's real size, never a fixed number: in the close and side shots 2 to 4 times its size (a fox 1 to 2 m away, a person 3 to 6 m, a car 6 to 12 m, a train 15 to 30 m), in the wide opening and the high reveal at most about 10 times its size. The subject fills a third to a half of the picture in the close shots and is clearly visible, never a dot, in the wide ones. Keep the whole world within 400 units.",
    "Real sizes, 1 unit = 1 metre: a person 1.7 m tall, a child 1.2 m, a fox 0.45 m, a dog 0.6 m, a horse 1.6 m, a car 1.5 m tall and 4.5 m long, a train engine 4.3 m tall, a tree 6 to 20 m, a house 6 to 9 m. Shapes you build yourself use these sizes too, so everything stands next to everything else at believable sizes (the page also corrects ready-made models that come out the wrong size).",
    "Living things really move: in frame(t) a walking person, a running fox or a trotting horse travels along its path at a real speed (walk about 1.4 m/s, run 3 to 6 m/s, a horse gallop 8 to 12 m/s) and turns to face where it goes; the page then plays the matching walk or run animation in step, or rocks the body in step when the model has none. Do not leave them sliding while standing still, and do not move them faster than real.",
    "Keep the code under 16000 characters. No comments.",
    ...(st ? [st.world] : []),
    "The director's idea: " + (i || "a quiet landscape at golden hour") + "."].join(" ");
}
// change an existing 3D scene by words: the model gets the current code and the change, and returns the full new code
function worldEditPrompt(idea, code, instruction, style, lib, secs) {
  const ask = String(instruction || "").replace(/\s+/g, " ").trim().slice(0, 400), cur = String(code || "").slice(0, 24000);
  return worldPrompt(idea, style, lib, secs) + " THIS IS AN EDIT of a scene that already exists. Here is its current code: ```js\n" + cur + "\n``` Change it exactly as the director asks and keep everything else the same (same camera shots, same layout, same return { subject, frame }): " + ask + ". Answer in the same format: the LABELS line, then the complete new code in one js fenced block.";
}
// the reply of the model -> { code, labels } or { error }
function cleanWorld(text) {
  const raw = String(text || "");
  let v = null;
  const fence = raw.match(/```(?:js|javascript)?\s*\n([\s\S]*?)```/i) || raw.match(/```(?:js|javascript)?\s*\n([\s\S]*)$/i);
  if (fence) {
    const lab = raw.match(/LABELS\s*:\s*([^\n]+)/i);
    v = { code: fence[1], labels: lab ? lab[1].split("|").map((x) => x.trim()) : [] };
  } else {
    const m = raw.match(/\{[\s\S]*\}/); try { v = JSON.parse(m ? m[0] : raw); } catch (e) { v = null; }
  }
  if (!v) return { error: "The 3D scene came back unreadable." };
  const code = typeof v.code === "string" ? renameOwnNames(v.code.trim()) : "";
  if (code.length < 80 || code.length > 24000) return { error: "The 3D scene code had the wrong size." };
  { const bad = code.match(WORLD_ALWAYS) || bareCheckText(code).match(WORLD_BARE); if (bad) return { error: `The 3D scene code used something that is not allowed (\"${bad[0]}\"); do not use that word.` }; }
  if (!/\breturn\s*\{[\s\S]*frame\b/.test(code)) return { error: "The 3D scene code did not return a frame function." };
  try { new Function("THREE", "scene", "camera", "W", "H", "K", code); } catch (e) { return { error: "The 3D scene code has a mistake: " + String(e.message).slice(0, 120) }; } // only compiled, never run here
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
// visual style presets: ONE choice drives the 3D guide's look (look), the picture prompt (picture) and the film prompt (video), so they never disagree
const STYLES = [
  { id: "real", name: "Cinematic", look: { fog: [0xb9c4d0, 0.004], sat: 1.08, contrast: 1.1, exposure: 0.97 },
    world: "Style: cinematic film. Motivated warm key light (low golden-hour sun or a moody dusk), soft atmospheric haze, rich contrast, clear foreground, middle and background layers for depth, a considered colour palette (warm lights against cool shadows).",
    picture: "Cinematic film still: anamorphic lens look, shallow depth of field, motivated warm key light against cool shadows, atmospheric haze, rich colour grade, fine film grain, real-world scale and detail, shot on a cinema camera.",
    video: "Cinematic film: shot on a cinema camera with anamorphic lenses, motivated warm key light, atmospheric haze, a rich colour grade, subtle film grain, smooth deliberate camera movement, real-world detail and motion. Live action, not animation." },
  { id: "ps2", name: "Retro PS2", look: { fog: [0xb8c0c8, 0.012], sat: 0.8, contrast: 1.05, exposure: 1, pixel: 2.5 },
    world: "Style: retro PS2-era game. Use only low-poly shapes (few segments, flat colours, no fine detail), muted slightly desaturated colours, simple strong directional light, hard-edged limited shadows, a short distance fog.",
    picture: "PS2-era 3D game aesthetic: low-poly models, chunky polygons, low-resolution textures, muted slightly desaturated colours, distance fog, simple lighting, early-2000s video game screenshot. Not photorealistic, not a photograph.",
    video: "Retro PS2-era low-poly game animation: chunky polygons, low-resolution textures, muted colours, distance fog, slightly wide-angle game camera. Not photorealistic live action." },
  { id: "anime", name: "Anime", look: { sat: 1.3, contrast: 1.08, exposure: 1.05 },
    world: "Style: anime. A bright, clean, stylised colour palette (saturated sky, vivid greens and warm lights), clear simple shapes, a soft big sky with clouds, gentle bright lighting.",
    picture: "Anime film look: hand-drawn cel-shaded characters and backgrounds, a stylised colour palette, clean ink outlines, painterly clouds and skies, soft bright lighting, anime environment art. Not photorealistic.",
    video: "Anime film animation: cel-shaded, hand-drawn look, stylised colours, smooth anime camera moves, painterly backgrounds. Not photorealistic live action." },
  { id: "horror", name: "Horror", look: { fog: [0x10141a, 0.03], sat: 0.55, contrast: 1.25, exposure: 0.75 },
    world: "Style: horror. A dark palette, dense atmospheric fog, strong contrast, a weak cold moon or lamp light with deep shadows, no bright daylight.",
    picture: "Horror film look: dark desaturated palette, thick atmospheric fog, harsh contrast, deep shadows, a cold sickly light, unsettling mood, cinematic horror still.",
    video: "Horror film: dark, foggy, high contrast, slow tense camera, cold light, unsettling atmosphere, cinematic live action." },
  { id: "fantasy", name: "Fantasy", look: { fog: [0xc9b8e8, 0.006], sat: 1.25, contrast: 1.1, exposure: 1.05 },
    world: "Style: fantasy. Atmospheric glowing light (golden or violet), rich saturated colours, soft haze, unusual dramatic land (floating rocks, tall spires, strange trees), a huge sky.",
    picture: "High-fantasy film look: atmospheric glowing light, rich saturated colours, soft magical haze, epic unusual environments, painterly cinematic concept-art realism.",
    video: "High-fantasy film: atmospheric glowing light, rich colours, magical haze, epic sweeping camera, cinematic." },
];
const styleOf = (id) => { const x = STYLES.find((y) => y.id === id); return x && x.id !== "real" ? x : null; };
// camera styles: the page moves the 3D camera by these rules (public/guide3d/rig.js); here they are only words for the picture and film prompts
const CAMERAS = [
  { id: "auto", name: "Auto", labels: null, story: "" },
  { id: "chase", name: "Chase", labels: ["Low chase from behind", "Close side tracking", "Low front three-quarter", "High pull-back"], story: "The camera chases the subject: low from behind, then close alongside, then low in front looking back, then rising high and pulling back." },
  { id: "orbit", name: "Orbit", labels: ["Orbit front", "Orbit side", "Orbit back", "Orbit far side"], story: "The camera slowly orbits the subject in one smooth circle, always keeping it in the middle of the frame." },
  { id: "crane", name: "Crane", labels: ["Low ground view", "Rising", "High angle", "Top-down reveal"], story: "A crane move: the camera starts low on the ground and rises steadily to a high top-down reveal of the whole place." },
  { id: "handheld", name: "Handheld", labels: ["Handheld behind", "Handheld close side", "Handheld low front", "Handheld high behind"], story: "Close handheld camera with a slight natural shake, moving around the subject like a documentary operator." },
  { id: "drone", name: "Drone", labels: ["Drone wide", "Drone fly-by", "Drone looking back", "Drone pull-away"], story: "A drone flight: high wide views, a fast fly-by past the subject, then turning back and pulling away into the distance." },
];
const cleanShot = (x) => String(x || "").replace(/[^\w ',-]/g, "").replace(/\s+/g, " ").trim().slice(0, 90);
// the camera: one of the styles above, or the four shots of the take picked on the page from the cinematic shot library (rig.js), sent as their names
const cameraOf = (id) => {
  if (Array.isArray(id)) { const labels = id.slice(0, 4).map(cleanShot); if (labels.length !== 4 || labels.some((x) => x.length < 4)) return null;
    return { id: "take", labels, story: "Four camera shots in this order, each about a quarter of the film, exactly as the 3D reference shows them (follow the angle, the height, the distance and the move of each): " + labels.map((x, i) => (i + 1) + ". " + x).join("; ") + "." }; }
  const c = CAMERAS.find((x) => x.id === id); return c && c.labels ? c : null;
};
// every picture after the first one is drawn (and checked) next to the first accepted picture, so it is the same person, animal or thing in all of them
const LOOK_LINE = "The LAST reference picture is an approved picture from this same film. It shows exactly who and what is in the film: draw the very same main subject (for a person the same face, age, hair, skin and clothes; for an animal or a thing the same kind, shape, colours and markings), in the same place, light and colours. Take only the look from it: the camera angle, the framing and the pose come from the first reference picture.";
const CHECK_LOOK = ' The LAST attached picture is an approved picture from the same film. Also add "same":true|false: is the main subject of the first picture clearly the same one (for a person the same face, hair and clothes; otherwise the same kind, shape and colours)? Use true when it is too small or turned away to judge. Judge "ok" without this. If same is false, say in "problems" what differs.';
function stillPromptWorld(sc, shotId, fix, idea, camera, style, look) {
  const ix = sc.shots.findIndex((x) => x.id === shotId), cam = cameraOf(camera), st = styleOf(style);
  const shot = cam && ix >= 0 ? cam.labels[ix] : (sc.shots[ix] || {}).label; if (!shot) return null;
  const i = cleanIdea(idea, 900);
  return [...(st ? ["Film still, 8K, sharp focus on the main subject.", st.picture] : [wantsOtherStyle(idea) ? BASE_WORLD.replace(/Photorealistic /, "") : BASE_WORLD, styleLineWorld(idea)]), `Camera shot: ${shot}.`, i ? `The scene, from the director's idea: ${i}.` : "",
    "The reference picture is a simple 3D render that only shows the camera angle, the layout of the place and where the subject is. Keep that composition and turn it into a real scene with realistic detail. The 3D reference only uses simple shapes as stand-ins. A plain block, box or blob stands for whatever the director's idea names (a fox, a person, a car, a train): draw that real thing, alive and correctly proportioned, never as a block. No text, no watermark.",
    look ? LOOK_LINE : "",
    fix ? `The last attempt had a problem: ${String(fix).replace(/\s+/g, " ").slice(0, 200)}. Fix exactly that.` : ""].filter(Boolean).join(" ");
}
function stillPrompt(sceneId, shotId, subject, fix, idea, cameo, camera, style, look) {
  const sc = scene(sceneId); if (!sc) return null;
  if (sc.generic) return stillPromptWorld(sc, shotId, fix, idea, camera, style, look);
  let shot = require("./guide3d-shots")[sceneId]?.[shotId];
  if (!shot) return null;
  const cam = cameraOf(camera), ix = sc.shots.findIndex((x) => x.id === shotId);
  if (cam && ix >= 0) shot = `Camera shot: ${cam.labels[ix]}, as the reference picture shows it; the whole horse and rider stay visible.`;
  const st = styleOf(style);
  return [...(st ? ["Film still, 8K, sharp focus.", st.picture] : [wantsOtherStyle(idea) ? BASE_STILL.replace(/Photorealistic /, "") : BASE_STILL, styleLine(idea)]), `${shot} The scene: ${sc.place}.`, riderText(sc, cameo, subject), cleanCameo(cameo) ? "The first reference picture only shows the camera angle, the pose and the land; the other reference pictures show the rider's real face and look, copy that person." : "", ideaLine(idea), ONE_ONLY,
    "Realistic anatomy, muscles, tack and fabric folds, sand ripples, dust in warm backlight, long soft shadows, hazy sky. No text, no watermark.",
    look ? LOOK_LINE : "",
    fix ? `The last attempt had a problem: ${String(fix).replace(/\s+/g, " ").slice(0, 200)}. Fix exactly that.` : ""].filter(Boolean).join(" ");
}

function videoPrompt(sceneId, subject, idea, cameo, camera, style) {
  const sc = scene(sceneId); if (!sc) return null; const st = styleOf(style);
  const cam = cameraOf(camera), camLine = cam ? "Camera style (follow it): " + cam.story : "";
  if (sc.generic) return ["Cinematic film, one continuous take.", st ? st.video : styleLineWorld(idea), camLine || sc.story, cleanIdea(idea, 900) ? `The director's idea, to be followed for the place, the subject, the mood and the story: ${cleanIdea(idea, 900)}.` : "", "The 3D reference only uses simple shapes as stand-ins. A plain block, box or blob stands for whatever the director's idea names (a fox, a person, a car, a train): draw that real thing, alive and correctly proportioned, never as a block. ","Use the pictures for the exact look of the place and the subject (the 3D render only gave the camera moves and the shapes, it is not the look). Keep the same subject in every shot.", "Natural motion, real light, anamorphic lens, film grain, matching sound."].filter(Boolean).join(" ");
  return [`Cinematic film, one continuous take, ${sc.place}.`, st ? st.video : styleLine(idea), riderText(sc, cameo, subject), camLine || sc.story, ideaLine(idea),
    "Use the pictures for the exact look of the horse, the rider and the land (the 3D render only gave the camera moves and the shapes, it is not the look). Exactly one horse and one rider in every shot, never a second one.",
    "Realistic gallop, flying dust in warm backlight, long shadows, anamorphic lens, film grain, wind and hoofbeats."].join(" ");
}

function guideVideoPrompt(preserve, idea, style, camera) {
  const st = styleOf(style), i = cleanIdea(idea, 900);
  const look = st ? st.video : "Real cinematic live-action look: photographed on a real camera with real light. Not a cartoon, not a 3D render, not CGI, not a game.";
  const lead = preserve
    ? "Transform the supplied 3D reference video into a highly detailed cinematic scene. Preserve the original camera trajectory, camera movement, framing, timing, perspective and spatial relationships. Maintain consistent object geometry and positions throughout. Do not introduce new objects that change the composition. Do not change the camera direction or invent additional camera movements."
    : "Turn the supplied 3D reference video into a highly detailed cinematic film. Keep the same place, the same main subject and the same general layout; the camera may move freely and cinematically.";
  const cam = cameraOf(camera);
  return [lead, cam ? cam.story : "", look, "The 3D reference only uses simple shapes as stand-ins. A plain block, box or blob stands for whatever the director's idea names (a fox, a person, a car, a train): draw that real thing, alive and correctly proportioned, never as a block. Replace the basic 3D appearance with richly detailed real materials and textures, natural lighting, atmospheric depth, realistic reflections and cinematic colour grading.", i ? "What the film shows: " + i + "." : "", "It should look like a professionally made sequence, not a rendered 3D preview."].filter(Boolean).join(" ");
}
function guideVideoRequest(key, seconds, guideUrl, idea, style, camera) {
  const m = GUIDE_MODELS[key]; if (!m) return { error: "Pick a guide video model." };
  if (!/^https:\/\//.test(String(guideUrl || ""))) return { error: "The guide video link is missing." };
  const dur = SECONDS.includes(Number(seconds)) ? Number(seconds) : DEFAULT_SECONDS;
  return { body: { model: m.id, prompt: guideVideoPrompt(m.preserve, idea, style, camera), input_references: [{ type: "video_url", video_url: { url: guideUrl } }], duration: dur, resolution: "720p", aspect_ratio: "16:9" }, seconds: dur, video: +(m.perSecond * dur).toFixed(2) };
}
// edit a finished film by words: the film itself goes to the video model as a reference video with the change asked for
const cleanEdit = (t) => String(t || "").replace(/\s+/g, " ").trim().slice(0, 400);
function editVideoRequest(secondsRaw, videoUrl, instruction) {
  const m = GUIDE_MODELS.guided, ask = cleanEdit(instruction);
  if (ask.length < 3) return { error: "Say what to change first." };
  if (!/^https:\/\//.test(String(videoUrl || ""))) return { error: "The film link is missing." };
  const dur = Math.max(4, Math.min(30, Math.round(Number(secondsRaw) || 10)));
  const prompt = "Edit the supplied video. Apply exactly this change: " + ask + ". Keep everything else the same: the camera movement, framing, timing, composition, the place, the lighting and every person or object that the change does not mention. Do not add new camera moves. The result must look like the same film with only that change.";
  return { body: { model: m.id, prompt, input_references: [{ type: "video_url", video_url: { url: videoUrl } }], duration: dur, resolution: "720p", aspect_ratio: "16:9" }, seconds: dur, video: +(m.perSecond * dur).toFixed(2), perSecond: m.perSecond };
}
function estimate(modelKey, seconds, stills = 0) {
  const m = MODELS[modelKey]; if (!m) return null;
  const s = SECONDS.includes(Number(seconds)) ? Number(seconds) : DEFAULT_SECONDS;
  const video = +(m.perSecond * s).toFixed(2), pictures = +(stills * STILL_COST).toFixed(2);
  return { seconds: s, video, stills: pictures, total: +(video + pictures).toFixed(2) };
}

// ---- the look after the render: a vision model sees the four shots of the 3D scene and names clear faults (a train with two engines and no wagons, a named horse nowhere in view)
// so one automatic fix round can follow. It never blocks: a reply that cannot be read counts as "fine".
const REVIEW_COST = 0.01; // one vision look at four pictures (measured: about one cent)
function reviewPrompt(idea, models, errors) {
  const list = (models || []).slice(0, 16).map((m) => m.name + (m.what ? " (" + String(m.what).split(",")[0] + ")" : "")).join(", ");
  return "You check four pictures (four camera shots at different moments) of a 3D animation that was meant to show: \"" + cleanIdea(idea, 400) + "\". " +
    (list ? "The scene loads these ready-made models: " + list + ". " : "") +
    "Look only for CLEAR, VISIBLE faults against that idea: a thing the idea names that is missing or never visible in any picture; the wrong thing in a place (two locomotives where wagons should follow one, a person where an animal was named); things standing in the air, sunk into the ground, overlapping each other or facing the wrong way; a model far too big or too small next to its neighbours. " +
    "Also count as faults what makes it look cheap: the main subject too dark, too small or cut off; a person, animal or vehicle built from plain boxes; flat grey or single-colour surfaces with no material; a bare empty ground; harsh jagged edges. Ignore colour taste and anything that is only a matter of opinion. " +
    (errors && errors.length ? "The scene also reported these errors while it ran; list fixing them first: " + errors.slice(0, 3).map((e) => String(e).slice(0, 160)).join("; ") + ". " : "") +
    'Answer ONLY with JSON: {"ok":true|false,"score":1-10,"problems":["at most 3 short fixes, each written as an instruction to the person who wrote the scene code, for example \"put the horse and the woman close to the camera on the left\""]}. score is how good and finished the four pictures look as a film (10 polished, 5 plain, 1 broken). ok is true when there is no clear fault and problems is then [].';
}
function cleanReview(text) {
  const raw = String(text || ""), m = raw.match(/\{[\s\S]*\}/);
  try {
    const v = JSON.parse(m ? m[0] : raw), list = (Array.isArray(v.problems) ? v.problems : []).map((x) => String(x || "").replace(/\s+/g, " ").trim().slice(0, 160)).filter((x) => x.length > 5).slice(0, 3);
    const sc = Number(v.score), score = Number.isFinite(sc) && sc > 0 ? Math.max(1, Math.min(10, Math.round(sc))) : null;
    return list.length && v.ok !== true ? { ok: false, problems: list, score } : { ok: true, problems: [], score };
  } catch { return { ok: true, problems: [], unchecked: true }; }
}
// the words that ask the scene writer to fix what the look found (the scene, its models and its length stay)
// which of two looked-at rounds to keep: fewer clear faults first, then the higher score (a look with no score counts as 5)
const betterLook = (a, b) => { const n = (x) => (x && x.problems ? x.problems.length : 9), s = (x) => (x && x.score != null ? x.score : 5); return n(a) !== n(b) ? n(a) < n(b) : s(a) > s(b); };
// the checking is done: no clear fault and a good enough score (a look that could not run, or gave no score, also ends it)
const lookDone = (r) => !!r && (!!r.unchecked || (r.ok === true && (r.score == null || r.score >= GOOD_SCORE)));
const reviewEdit = (problems) => "Fix these faults seen in the rendered pictures and keep everything else exactly as it is: " + (problems || []).join("; ") + ".";
const isPicture = (u) => typeof u === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(u) && u.length < 8e6;

// the OpenRouter video request, or { error } when a picture the model needs is missing
// guideUrl: the 3D guide as a video. With it the film follows the guide's camera and movement, and the approved pictures say how everything looks
function videoRequest(modelKey, sceneId, seconds, subject, stills = {}, idea = "", cameo = null, camera = "", style = "", guideUrl = "") {
  const m = MODELS[modelKey], sc = scene(sceneId);
  if (!m || !sc) return { error: "Pick a video model and a scene." };
  const missing = m.needs.filter((id) => !isPicture(stills[id]));
  if (missing.length) return { error: `${m.name} needs the approved pictures for ${missing.join(", ")}. Make those pictures first.` };
  const img = (id) => ({ type: "image_url", image_url: { url: stills[id] } });
  const dur = SECONDS.includes(Number(seconds)) ? Number(seconds) : DEFAULT_SECONDS;
  const body = { model: m.id, prompt: videoPrompt(sceneId, subject, idea, cameo, camera, style), duration: dur, resolution: m.resolution, aspect_ratio: "16:9", generate_audio: true };
  // Wan refuses reference pictures next to first and last pictures, so each model gets only the form it accepts
  if (modelKey === "wan") body.frame_images = [{ ...img(m.needs[0]), frame_type: "first_frame" }, { ...img(m.needs[1]), frame_type: "last_frame" }];
  else { body.task = "generate"; body.input_references = m.needs.map(img); }
  if (guideUrl && m.guidePerSecond) {
    if (!/^https:\/\//.test(String(guideUrl))) return { error: "The guide video link is missing." };
    delete body.task; body.input_references = [{ type: "video_url", video_url: { url: guideUrl } }, ...m.needs.map(img)];
    body.prompt = [guideVideoPrompt(true, idea, style, camera), sc.generic ? "" : riderText(sc, cameo, subject),
      "The reference video sets the camera, the movement and the timing. The reference pictures are approved stills from this film: they set the exact look. Every picture shows the same one main subject, so keep that same face, hair, clothes, shape and colours from the first frame to the last."].filter(Boolean).join(" ");
    const video = +(m.guidePerSecond * dur).toFixed(2);
    return { body, seconds: dur, video, stills: 0, total: video };
  }
  return { body, ...estimate(modelKey, dur) };
}

module.exports = { CODE_JOB, FIX_ROUNDS, GOOD_SCORE, betterLook, lookDone, REVIEW_COST, reviewPrompt, cleanReview, reviewEdit, seasonOf, SCENE_SECONDS, DEFAULT_SCENE_SECONDS, sceneSecondsOf, IDEA_COST, IDEA_BATCH, ideaPrompt, cleanIdeaReply, cleanIdeaList, sameIdea, addTints, missingThings, headNoun, CHECK_LOOK, worldEditPrompt, editVideoRequest, cleanEdit, GUIDE_MODELS, guideVideoRequest, STYLES, styleOf, MODELS3D, modelNamesIn, CAMERAS, cameraOf, CHECK_PROMPT_WORLD, WORLD_COST, worldPrompt, cleanWorld, WORLD_FORBIDDEN, STILL_MODEL, STILL_COST, CHECK_MODEL, CHECK_COST, CHECK_PROMPT, SCENES, MODELS, SECONDS, DEFAULT_SECONDS, scene, cleanSubject, secondsFromIdea, wantsOtherStyle, scenePrompt, cleanScene, SCENE_COST, cleanIdea, cleanCameo, stillPrompt, videoPrompt, estimate, videoRequest, isPicture };
