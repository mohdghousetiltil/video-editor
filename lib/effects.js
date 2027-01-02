// Effects: a book of named, tested recipes (a model, a prompt, a camera move, a length and a check), picked by Core from what
// the owner says ("make my shoe explode"), never from a menu. Each effect is one clip made through /api/generate, so the usual
// spending caps, history, intelligence records and the finished-clip check (lib/clipcheck.js) all apply; the camera move comes
// from lib/camera.js, so the check can tell whether the clip really did "zoom out to space".
// The runner (createEffectMaker) gets the start picture (a product link, a photo sent in the chat, or one of the owner's own
// influencers), prices the clip first, keeps it inside one budget and remakes it once when the camera did not do the move.
const crypto = require("crypto");
const { persistentMap } = require("./store");
const activity = require("./agent-activity");
const { isPublicUrl } = require("./fetchlink");
const camera = require("./camera");
const router = require("./intelligence/model-router");
const money = require("./money");
const adMaker = require("./ad-maker");

// models in the order each kind of effect is best made by (the best first, never the cheapest first); the first live one that can do it is used
const PHYSICS = ["bytedance/seedance-2.5", "kwaivgi/kling-v3.0-pro", "bytedance/seedance-2.0", "kwaivgi/kling-v3.0-turbo"];
const CAMERA = ["google/veo-3.1-fast", "bytedance/seedance-2.5", "kwaivgi/kling-v3.0-pro", "kwaivgi/kling-v3.0-turbo"];
const TURN = ["kwaivgi/kling-v3.0-pro", "bytedance/seedance-2.5", "bytedance/seedance-2.0", "kwaivgi/kling-v3.0-turbo"];
const PEOPLE = ["google/veo-3.1-fast", "kwaivgi/kling-v3.0-pro", "bytedance/seedance-2.5", "kwaivgi/kling-v3.0-turbo"];
const CHANGE = ["kwaivgi/kling-v3.0-pro", "bytedance/seedance-2.5", "google/veo-3.1-fast", "kwaivgi/kling-v3.0-turbo"];

const KEEP_THING = "The {thing} is the exact object from the first frame: same shape, proportions, colours, materials, logo and label, crisp and correctly spelled whenever it is whole on screen.";
const KEEP_PERSON = "The person is exactly the person in the first frame: same face, features, hair, skin tone and body, real skin texture with pores, natural expressions.";
const ONE_SHOT = "One continuous vertical 9:16 shot, no cuts, no text, captions or watermark. High-end commercial finish: photoreal, true-to-life materials, accurate reflections, clean colour grade, gentle film grain, sharp focus on the subject.";
// what makes a clip look like AI slop; it also goes to the model as the negative prompt where it takes one
const AVOID = "warped, melted or bending shapes, misspelled or garbled logos and text, extra or missing parts, duplicated objects, objects passing through each other, plastic or waxy skin, extra fingers, faces that change, flicker, jitter, cartoon or CGI look, oversaturated colours, cheap lens flares, blurry subject";

// each recipe is a commercial shot brief: what it is called, words that ask for it, what the first frame must show,
// the camera move (lib/camera.js), length, sound, models, and the brief itself: the action in timed beats, the set, the lens
// and the light. {thing} is the product or subject, {target} what something turns into or lands on.
const R = (o) => o;
const RECIPES = {
  // ---- product ----
  explode: R({ name: "Product explosion", group: "product", needs: "product", words: ["explode", "explosion", "blow up", "burst apart", "exploded view", "come apart", "parts fly"],
    camera: { move: "static" }, seconds: 6, sound: "a deep airy whoosh as the parts separate, faint mechanical ticks, a satisfying click as they lock back", models: PHYSICS,
    action: "0-1 s: the {thing} sits perfectly still. 1-3 s: it separates in smooth slow motion into its real component layers and parts, which drift outward in a precise, symmetrical exploded view, each part turning slightly to catch the light. 3-4 s: the parts hang in the air, perfectly ordered. 4-6 s: they glide back and lock together with a crisp click into the whole {thing}, ending exactly as it started.",
    set: "a seamless studio sweep in a deep neutral tone that complements the {thing}", lens: "100mm macro-style product lens at eye level, locked off, deep enough focus to hold every part sharp", light: "large soft key from above-left, crisp white rim lights tracing every edge, subtle reflection on the floor" }),
  spin: R({ name: "360° spin", group: "product", needs: "product", words: ["spin", "360", "rotate", "turntable", "all sides", "every angle", "turn around"],
    camera: { move: "static" }, seconds: 6, sound: "a soft low hum and a faint turntable whir", models: TURN,
    action: "0-6 s: the {thing} turns one full 360 degree rotation on a turntable at a perfectly even speed, showing every side, and stops facing the camera exactly as in the first frame.",
    set: "a round matte plinth on a seamless gradient backdrop", lens: "85mm at product height, locked off", light: "soft overhead key with two strip rim lights so the silhouette reads cleanly as it turns" }),
  freeze_spin: R({ name: "Freeze-frame spin", group: "product", needs: "any", words: ["freeze", "frozen", "freeze frame", "bullet time", "matrix", "time stops", "stop time"],
    camera: { move: "orbit_right", speed: "medium" }, seconds: 6, sound: "the room sound drops away into a low swell as time stops", models: CAMERA,
    action: "0-1 s: the {thing} is caught mid-motion and time stops: dust, droplets and small particles hang perfectly still around it. 1-6 s: the camera glides in a smooth half circle around the frozen {thing}, parallax revealing the suspended particles in depth, while nothing in the scene moves.",
    set: "the {thing}'s natural setting, uncluttered", lens: "35mm on a smooth motion-control rig", light: "a hard directional key that skims across the frozen particles, deep soft shadows" }),
  splash: R({ name: "Splash drop", group: "product", needs: "product", words: ["splash", "water", "drop into", "liquid", "wet", "dive into"],
    camera: { move: "push_in", speed: "slow" }, seconds: 5, sound: "a heavy, close splash, then droplets falling", models: PHYSICS,
    action: "0-1 s: the {thing} falls into frame from above. 1-3 s: it plunges into a shallow pool of crystal-clear water at high-speed-camera slow motion; a clean crown of water and droplets rises around it, each droplet sharp and catching light. 3-5 s: the water settles and the {thing} rests glistening and wet in the centre.",
    set: "a black glossy tray of clear water against a dark background", lens: "100mm macro, high-speed slow motion", light: "backlit through the water with a soft front fill so every droplet glows" }),
  levitate: R({ name: "Levitate and glow", group: "product", needs: "product", words: ["levitate", "float", "hover", "glow", "magic", "anti gravity", "floating"],
    camera: { move: "push_in", speed: "slow" }, seconds: 6, sound: "a soft rising shimmer", models: TURN,
    action: "0-2 s: the {thing} rests on its surface. 2-4 s: it lifts slowly into the air and turns a few degrees, a soft glow blooming along its edges. 4-6 s: it hovers perfectly steady while fine light motes drift upward past it.",
    set: "a minimal dark set with a soft haze in the air", lens: "50mm, slow push-in", light: "a single soft top light and a coloured rim that matches the {thing}'s own colours" }),
  unbox: R({ name: "Unboxing burst", group: "product", needs: "product", words: ["unbox", "unboxing", "box opens", "reveal", "gift", "surprise"],
    camera: { move: "push_in", speed: "medium" }, seconds: 6, sound: "a cardboard pop and a bright, short shimmer", models: PHYSICS,
    action: "0-1 s: a plain closed box sits on a table. 1-3 s: the lid pops open on its own and warm light spills out. 3-6 s: the {thing} rises out of the box into the centre of the frame and settles, fully lit, as the box falls away below frame.",
    set: "a clean tabletop with a soft blurred background", lens: "50mm at table height, gentle push-in", light: "warm light from inside the box, soft key from the front" }),
  // the quick example: one short, clean shot of the product on its own, to see how it looks on video before a whole ad is made
  showcase: R({ name: "Product example shot", group: "product", needs: "product", words: ["example shot", "sample shot", "test shot", "hero shot", "product shot", "quick shot", "4 second", "4 sec", "4s shot", "example clip", "sample clip", "short shot", "one shot"],
    camera: { move: "push_in", speed: "slow" }, seconds: 4, sound: "a quiet, clean room tone with a soft airy swell", models: CAMERA,
    action: "0-4 s: the {thing} stands on its own in the centre of the frame, still and perfectly presented, while the camera eases gently closer; the light slides softly across it to bring out its shape, finish and label.",
    set: "a clean, premium surface with a soft blurred backdrop in a tone that suits the {thing}", lens: "65mm at product height, slow steady push-in, the product sharp end to end", light: "soft key from one side, a gentle rim light tracing its edges, a faint reflection on the surface" }),
  macro: R({ name: "Macro sweep", group: "product", needs: "product", words: ["macro", "close up", "close-up", "texture", "details", "detail"],
    camera: { move: "track_right", speed: "slow" }, seconds: 6, sound: "a quiet, close room tone", models: CAMERA,
    action: "0-6 s: an extreme macro glide across the surface of the {thing}: texture, stitching, finish and fine details pass in sharp focus with a shallow depth of field, ending on its logo or most recognisable detail, which is crisp and correct.",
    set: "the {thing} only, filling the frame", lens: "100mm macro on a slider, very shallow depth of field", light: "low raking light across the surface to reveal texture" }),
  pour: R({ name: "Slow-motion pour", group: "product", needs: "product", words: ["pour", "pouring", "drink", "liquid gold", "slow motion pour"],
    camera: { move: "crane_down", speed: "slow" }, seconds: 5, sound: "a rich, close liquid pour", models: PHYSICS,
    action: "0-3 s: in slow motion a glossy ribbon of the {thing}'s own contents pours and folds through the air, catching highlights. 3-5 s: the camera follows it down to the {thing} standing upright and finished.",
    set: "a dark textured surface with a soft background", lens: "85mm, high-speed slow motion", light: "backlight through the liquid for glow, soft front fill" }),
  shrink: R({ name: "Shrink into hand", group: "product", needs: "product", words: ["shrink", "tiny", "giant", "huge", "in hand", "palm"],
    camera: { move: "pull_out", speed: "medium" }, seconds: 5, sound: "a playful descending whoosh", models: TURN,
    action: "0-1 s: the {thing} fills the frame like a giant monument. 1-5 s: it shrinks smoothly as the camera pulls back, until it rests at its real size in an open palm.",
    set: "a soft daylight interior", lens: "35mm pulling back", light: "soft window daylight" }),
  dissolve: R({ name: "Dissolve into particles", group: "product", needs: "any", words: ["dissolve", "disintegrate", "dust", "particles", "sand", "vanish", "thanos"],
    camera: { move: "static" }, seconds: 6, sound: "a soft rushing sand sound", models: PHYSICS,
    action: "0-1 s: the {thing} stands whole. 1-3 s: it breaks apart from one edge into fine glowing particles that drift away on a breeze. 3-6 s: the particles swirl back and rebuild the {thing} whole, exactly as it started.",
    set: "a dark seamless backdrop", lens: "85mm locked off", light: "a single side light so each particle glints" }),
  // ---- camera ----
  zoom_space: R({ name: "Zoom out to space", group: "camera", needs: "any", words: ["space", "zoom out", "earth", "planet", "orbit view", "satellite", "universe"],
    camera: { move: "pull_out", speed: "fast" }, seconds: 8, sound: "a rising whoosh that fades into the silence of space", models: CAMERA,
    action: "0-1 s: close on the {thing}. 1-8 s: one continuous, accelerating pull straight back and up, with no cut: the room, the roof of the building, the street, the city grid, the coastline, the country, until the camera is in orbit looking down at the curve of the Earth with the sun on the horizon.",
    set: "the {thing}'s real surroundings, then real satellite-quality views of the Earth", lens: "wide, continuous pull-back", light: "natural daylight all the way to orbit" }),
  crash_zoom: R({ name: "Crash zoom", group: "camera", needs: "any", words: ["crash zoom", "zoom in fast", "snap zoom", "punch in", "zoom in"],
    camera: { move: "push_in", speed: "fast" }, seconds: 4, sound: "a sharp whoosh ending in a hit", models: CAMERA,
    action: "0-1 s: a wide view of the scene. 1-2 s: a fast, hard crash zoom onto the {thing}. 2-4 s: it stops dead in a tight, sharp close-up that holds.",
    set: "the {thing}'s natural setting", lens: "zoom lens from wide to tight", light: "natural, contrasty" }),
  crane_reveal: R({ name: "Crane up reveal", group: "camera", needs: "any", words: ["crane", "rise up", "drone", "aerial", "from above", "reveal the place"],
    camera: { move: "crane_reveal", speed: "slow" }, seconds: 6, sound: "a wide swelling ambience", models: CAMERA,
    action: "0-1 s: eye level on the {thing}. 1-6 s: the camera rises smoothly up and back like a crane, revealing the whole place around it, ending high above with the {thing} small and centred.",
    set: "a beautiful, real location that suits the {thing}", lens: "24mm on a crane", light: "golden hour" }),
  whip: R({ name: "Whip transition", group: "camera", needs: "any", words: ["whip", "swish", "transition", "whip pan"],
    camera: { move: "whip_transition", speed: "fast" }, seconds: 4, sound: "a fast swish", models: CAMERA,
    action: "0-1.5 s: the camera holds on the {thing}. 1.5-2.5 s: it whips sideways so fast the frame streaks into motion blur. 2.5-4 s: it lands sharp and steady on {target}.",
    set: "real locations", lens: "35mm handheld-stabilised", light: "natural" }),
  vertigo: R({ name: "Dolly zoom", group: "camera", needs: "any", words: ["dolly zoom", "vertigo", "hitchcock", "background stretches", "warp"],
    camera: { move: "dramatic_push_in", speed: "medium" }, seconds: 5, sound: "a tense rising drone", models: CAMERA,
    action: "0-5 s: a dolly zoom: the {thing} stays the same size in the centre while the background behind it stretches away dramatically, as the camera pushes in and the lens widens at the same time.",
    set: "a long corridor or street with strong lines behind the {thing}", lens: "zoom from 50mm to 24mm on a dolly", light: "moody, directional" }),
  orbit: R({ name: "Hero orbit", group: "camera", needs: "any", words: ["orbit", "circle around", "around it", "hero shot", "360 camera"],
    camera: { move: "orbit_left", speed: "medium" }, seconds: 6, sound: "an epic low swell", models: CAMERA,
    action: "0-6 s: the camera circles the {thing} in a smooth low hero angle, a full half orbit, the background sliding past with parallax and light sweeping across it.",
    set: "a striking real location", lens: "35mm low angle", light: "backlight with a warm flare at the edge of frame" }),
  // ---- change ----
  morph: R({ name: "Morph", group: "change", needs: "any", words: ["morph", "turn into", "transform", "becomes", "change into", "shapeshift"],
    camera: { move: "static" }, seconds: 5, sound: "a smooth, liquid shimmer", models: CHANGE,
    action: "0-1 s: the {thing} holds. 1-4 s: it transforms smoothly and continuously into {target}: forms flow into each other with no cut, no fade and no flicker. 4-5 s: {target} holds, fully formed and real.",
    set: "a clean seamless backdrop", lens: "85mm locked off", light: "soft, even studio light" }),
  outfit: R({ name: "Outfit swap", group: "change", needs: "person", words: ["outfit", "clothes", "change clothes", "outfit change", "dress up", "transition outfit"],
    camera: { move: "static" }, seconds: 5, sound: "a quick fabric swish", models: PEOPLE,
    action: "0-1 s: the person stands facing the camera. 1-3 s: they spin once on the spot and mid-spin their outfit becomes {target}. 3-5 s: they stop facing the camera and strike a relaxed pose. Only the clothes change, and the person is fully dressed at every moment: never nude, topless, bare or see-through; the same face, hair and hairline throughout.",
    set: "a bright minimal room", lens: "35mm full body, locked off", light: "soft daylight" }),
  before_after: R({ name: "Before and after", group: "change", needs: "any", words: ["before and after", "before after", "difference", "wipe"],
    camera: { move: "static" }, seconds: 5, sound: "a clean swipe", models: CHANGE,
    action: "0-1.5 s: the {thing} as it is before. 1.5-3.5 s: a thin bright line sweeps across the frame left to right, and behind it everything is the after: {target}. 3.5-5 s: the after holds.",
    set: "the same framing before and after", lens: "50mm locked off", light: "identical light before and after" }),
  day_night: R({ name: "Day to night", group: "change", needs: "any", words: ["day to night", "night", "sunset", "time lapse", "timelapse"],
    camera: { move: "drift", speed: "slow" }, seconds: 6, sound: "the day's sounds fading into evening quiet", models: CHANGE,
    action: "0-6 s: a time-lapse: the light around the {thing} moves from bright midday through golden sunset to blue night, shadows sweeping, windows and street lights switching on behind it, while the {thing} stays exactly in place.",
    set: "the {thing}'s real outdoor setting", lens: "35mm, barely drifting", light: "real sun, then real city lights" }),
  // ---- people (only the owner's own influencers) ----
  walk_in: R({ name: "Hero walk-in", group: "people", needs: "person", words: ["walk in", "walks in", "entrance", "hero walk", "walk towards"],
    camera: { move: "track_back", speed: "slow" }, seconds: 5, sound: "confident footsteps and a light breeze", models: PEOPLE,
    action: "0-5 s: the person walks confidently towards the camera in gentle slow motion, natural arm swing, the camera gliding back ahead of them, a light breeze moving their hair.",
    set: "a real street or hallway softly out of focus behind them", lens: "85mm, shallow depth of field", light: "golden hour backlight with a soft fill on the face" }),
  hair_flip: R({ name: "Slow-motion hair flip", group: "people", needs: "person", words: ["hair flip", "hair", "flip"],
    camera: { move: "push_in", speed: "slow" }, seconds: 4, sound: "a soft whoosh", models: PEOPLE,
    action: "0-3 s: in smooth slow motion the person flips their hair over one shoulder; it fans out naturally, strand by strand, catching the light. 3-4 s: they settle and look straight into the lens with a small, natural smile.",
    set: "a clean bright background", lens: "85mm portrait, shallow depth of field", light: "soft beauty key with a warm hair light" }),
  look_push: R({ name: "Look and push-in", group: "people", needs: "person", words: ["look at camera", "stare", "push in on face", "dramatic look"],
    camera: { move: "emotional_push_in", speed: "slow" }, seconds: 4, sound: "a low cinematic swell", models: PEOPLE,
    action: "0-1 s: the person looks off to the side. 1-4 s: they turn their head and look straight into the lens as the camera pushes slowly in to a close-up of their face.",
    set: "a softly lit interior", lens: "50mm to a close-up, shallow depth of field", light: "soft side key with a gentle rim" }),
};
// a person keeps their face in every people effect; a product keeps its exact look in every product effect
for (const [id, r] of Object.entries(RECIPES)) r.keep = r.needs === "person" || r.group === "people" ? KEEP_PERSON : id === "zoom_space" ? "" : KEEP_THING;

// the finished clip is looked at like a commercial director would: is it the same product or person, does it look real, did the effect happen
const JUDGE = "You are a commercial director checking a short effect clip before it goes to a client. You get the START picture, then frames from the clip in time order. " +
  "Fail it for: the product or person not matching the start picture (shape, colours, logo, face), warped or misspelled logos or text, melting or bending shapes, extra or missing parts, duplicated objects, plastic or waxy skin, broken hands, a cartoon or cheap CGI look, or the asked-for effect not happening. " +
  'Answer with JSON only: {"score": 0-10 (10 = ready for a paid ad), "pass": true|false, "problems": ["short, specific"]}. Pass only at 7 or more with no failing problem.';
function verdict(text) {
  try { const j = JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]); const score = Math.max(0, Math.min(10, Number(j.score) || 0));
    return { score, pass: j.pass === true && score >= 7, problems: (Array.isArray(j.problems) ? j.problems : []).map((x) => String(x).slice(0, 140)).slice(0, 4) }; }
  catch { return null; }
}

/** The recipe asked for in the owner's words, or null: the most specific match wins. */
function pick(text) {
  const t = " " + String(text || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ") + " ";
  let best = null, score = 0;
  for (const [id, r] of Object.entries(RECIPES)) for (const w of r.words) {
    if (t.includes(" " + w + " ") || (w.length > 4 && t.includes(w))) { const s = w.length + (w.includes(" ") ? 5 : 0); if (s > score) { score = s; best = id; } }
  }
  if (!best && /\b(turn|turns|turning|change|changes)\b.*\binto\b/.test(t)) best = "morph"; // "turn the bottle into a flower"
  return best;
}

/** The model for a recipe: its own preference order first, then any live model that can do the job; null when none can. */
/** A draft: the model's cheapest priced resolution, for picking the winner before the final is paid. */
function draftPrice(m, recipe) {
  const priced = Object.keys(m.price || {}).filter((r) => (m.res || []).includes(r) || !(m.res || []).length).sort((a, b) => parseInt(a) - parseInt(b));
  const dur = (m.durs || []).filter((d) => d >= recipe.seconds).sort((a, b) => a - b)[0];
  for (const resolution of priced) {
    const p = m.price[resolution], rate = p && (recipe.sound ? p[0] : p[1] ?? p[0]);
    if (dur && rate != null) return { usd: +(dur * rate).toFixed(4), seconds: dur, resolution };
  }
  return null;
}
/**
 * Drafts first when they are cheap: the two best models for this recipe each make a low-resolution draft at the same time, the
 * director picks the better one, and only the winner is made at full quality. Worth it only when both drafts together cost at
 * most half of one final and the budget still holds the final. Returns [{ model, price }] (two) or [] (go straight to the final).
 */
function draftPlan(recipe, models, { startPicture = false, budgetLeft = Infinity, avoid = [], first = null } = {}) {
  const ok = (id) => { const m = models[id]; return m && !avoid.includes(id) && (m.durs || []).some((d) => d >= recipe.seconds) && (!startPicture || (m.frames || []).includes("first_frame")) && (!(m.asp || []).length || m.asp.includes("9:16")); };
  // the router's pick against the model the recipe was tested on, so a cheaper model has to earn the final
  const ids = [...new Set([first, ...(recipe.models || [])].filter(Boolean))].filter(ok).filter((id) => price(models[id], recipe)).slice(0, 2);
  if (ids.length < 2) return [];
  const plan = ids.map((id) => ({ model: id, price: draftPrice(models[id], recipe), final: price(models[id], recipe) }));
  const drafts = plan.reduce((a, d) => a + d.price.usd, 0), final = Math.max(...plan.map((d) => d.final.usd));
  if (plan.some((d) => d.price.resolution === d.final.resolution)) return []; // no cheaper draft than the final itself
  return drafts <= final * 0.5 && drafts + final <= budgetLeft ? plan : [];
}
// how demanding an effect is: physics, transformations and people must look real; a camera move or a turntable is easier
const QUALITY = (recipe) => (recipe.models === CAMERA || recipe.models === TURN ? 70 : 80);
// the cheapest model good enough for this effect (lib/intelligence/model-router.js), with the reason; null when none can
function routeModel(recipe, models, { startPicture = false, avoid = [], resolution = "720p" } = {}) {
  const pool = Object.fromEntries(Object.entries(models).filter(([id, m]) => m && !avoid.includes(id) && (!(m.asp || []).length || m.asp.includes("9:16"))).map(([id, m]) => [id, { name: id, ...m, id }]));
  const need = { category: recipe.needs === "person" ? "character" : recipe.models === CAMERA ? "cinematic" : "product", difficulty: QUALITY(recipe) >= 80 ? "hero" : "complex",
    faces: recipe.needs === "person", motion: recipe.models !== TURN, dialogue: false, cartoon: false, seconds: recipe.seconds, resolution, aspect: "9:16",
    audio: !!recipe.sound, startFrame: !!startPicture, endFrame: false, referenceVideo: false, minQuality: QUALITY(recipe) };
  const r = router.select(pool, need, { prefer: recipe.models || [], available: (m) => m.live !== false });
  return r.status === "selected" ? { id: r.model, why: r.reason, quality: r.quality, premium: r.premium } : null;
}
function chooseModel(recipe, models, opts = {}) {
  const routed = routeModel(recipe, models, opts);
  if (routed && price(models[routed.id], recipe)) return routed.id;
  return chooseByList(recipe, models, opts);
}
// the old way, kept only for when the router finds nothing: the recipe's own list, then the best tier
function chooseByList(recipe, models, { startPicture = false, avoid = [] } = {}) {
  const ok = (id) => {
    const m = models[id];
    if (!m || m.live === false || m.hidden || m.bare || avoid.includes(id)) return false; // avoid: models the Intelligence agent learnt fail at this
    if (!(m.durs || []).some((d) => d >= recipe.seconds)) return false;
    if (startPicture && !(m.frames || []).includes("first_frame")) return false;
    if (!(m.asp || ["9:16"]).includes("9:16")) return false;
    return !!price(m, recipe);
  };
  // past the recipe's own list: the best tier first, never simply the cheapest
  const rank = { hero: 0, regular: 1, draft: 2 };
  const id = recipe.models.find(ok) || Object.keys(models).filter(ok).sort((a, b) => (rank[models[a].tier] ?? 3) - (rank[models[b].tier] ?? 3))[0];
  return id || null;
}
/** The clip's price in dollars: the shortest length the model offers that covers the recipe, at its rate with sound. */
function price(m, recipe) {
  const priced = Object.keys(m.price || {}).filter((r) => (m.res || []).includes(r) || !(m.res || []).length);
  const resolution = (recipe.resolution === "1080p" ? ["1080p", "720p"] : ["720p", "1080p"]).find((r) => priced.includes(r)); // phone finish at 720p, never below; 1080p only when asked
  const dur = (m.durs || []).filter((d) => d >= recipe.seconds).sort((a, b) => a - b)[0];
  const p = resolution ? m.price[resolution] : null;
  const rate = p && (recipe.sound ? p[0] : p[1] ?? p[0]);
  return dur && rate != null ? { usd: +(dur * rate).toFixed(4), seconds: dur, resolution } : null;
}
/** The full prompt for a recipe: the timed action, the set, lens and light, what must stay true, the finish and the sound. */
function promptFor(recipe, { thing = "", target = "" } = {}) {
  const name = String(thing || (recipe.needs === "person" ? "person" : "subject")).replace(/\s+/g, " ").trim().slice(0, 80);
  const into = String(target || "").replace(/\s+/g, " ").trim().slice(0, 160) || (recipe.group === "change" ? "a striking new version of it" : "the next scene");
  const fill = (t) => String(t || "").replace(/\{thing\}/g, name).replace(/\{target\}/g, into);
  return [fill(recipe.action), recipe.needs === "person" ? require("./real-person").REAL_PERSON : "", "Set: " + fill(recipe.set) + ".", "Lens and camera: " + fill(recipe.lens) + ".", "Light: " + fill(recipe.light) + ".", fill(recipe.keep), ONE_SHOT,
    "Sound: " + recipe.sound + "; no music, no speech.", "Avoid: " + AVOID + "."].filter((x) => x && x !== ".").join(" ").replace(/\s+/g, " ").trim();
}
/** A short line for the ad writer: an opening the director may plan as the first shot. */
function adOpening(category = "") {
  const c = String(category).toLowerCase();
  const id = /drink|beverage|coffee|juice|sauce|oil|honey|serum|skincare|lotion/.test(c) ? "pour" : /shoe|sneaker|bag|watch|gadget|phone|headphone|speaker|electronic|tech/.test(c) ? "explode" : /cloth|fashion|apparel|dress|shirt/.test(c) ? "walk_in" : "spin";
  return { id, name: RECIPES[id].name, line: `Open on a ${RECIPES[id].name.toLowerCase()} of the product for the first two seconds as the scroll-stopper, then cut to the creator.` };
}
/** What Core shows before anything is paid. */
function estimate(id, models, opts = {}) {
  const r = RECIPES[id];
  if (!r) return null;
  const model = chooseModel(r, models, opts);
  const p = model && price(models[model], r);
  if (!p) return { id, name: r.name, model: null };
  const credits = money.credits(p.usd), routed = routeModel(r, models, opts);
  return { id, name: r.name, model, why: routed && routed.id === model ? routed.why : null, modelName: models[model].name || model, seconds: p.seconds, estimate: credits, cap: Math.max(30, Math.ceil(credits * 2.2 / 5) * 5) }; // room for one remake
}

// ---------- the run ----------
function createEffectMaker({ file, base, ask = null, frames = null, learning = null, models, notify = async () => {}, fetchImpl = fetch, pollMs = 4000, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)), limits = async () => null }) {
  const jobs = persistentMap(file, { max: 200 });
  const save = (j) => { jobs.set(j.id, j); jobs.flush(); };
  for (const j of jobs.values()) if (j.status === "making") { j.status = "failed"; j.error = "The server restarted while the effect was being made."; jobs.set(j.id, j); }
  const { getPublic, photoFrom } = adMaker.webReader(fetchImpl);
  const view = (j) => ({ id: j.id, status: j.status, step: j.step || "", effect: j.effect, name: j.name, credits: j.credits, spent: Math.ceil((j.spent || 0) * 100 - 1e-6), url: j.url || null, error: j.error || null, note: j.note || "", model: j.modelName || null });
  const end = (j, status, x = {}) => { Object.assign(j, { status, endedAt: now(), step: "" }, x); delete j.photo; save(j); };

  async function start(b, { who, headers = {} }) {
    const recipe = RECIPES[b.effect];
    if (!recipe) throw Object.assign(new Error("Say which effect to make."), { status: 400 });
    const key = /^[\w-]{6,80}$/.test(b.key || "") ? b.key : null;
    const old = key && [...jobs.values()].find((j) => j.who === who && j.key === key); if (old) return view(old);
    const link = String(b.link || "").trim().slice(0, 2000);
    if (link && !isPublicUrl(link)) throw Object.assign(new Error("That link is not a public web address."), { status: 400 });
    const credits = Math.round(Number(b.credits));
    if (!(credits >= 10 && credits <= 1000)) throw Object.assign(new Error("Set a budget between 10 and 1,000 credits."), { status: 400 });
    if ([...jobs.values()].filter((j) => j.who === who && j.status === "making").length >= 3) throw Object.assign(new Error("Three effects are already being made. Wait for one to finish."), { status: 429 });
    const photo = typeof b.photo === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.photo) && b.photo.length < 9e6 ? b.photo : null;
    const j = { id: "e" + crypto.randomBytes(6).toString("hex"), who, key, effect: b.effect, name: recipe.name, link, photo, credits, spent: 0, status: "making", step: "Starting", createdAt: now(),
      thing: String(b.subject || "").slice(0, 80), target: String(b.target || "").slice(0, 160), creator: String(b.creator || "").slice(0, 60) };
    save(j);
    const own = {}; for (const k of ["x-proxy-key", "cookie", "x-vd0-role"]) if (headers[k]) own[k] = String(headers[k]);
    run(j, own).catch((e) => console.error("effects:", e.message));
    return view(j);
  }

  async function run(j, headers) {
    let me = null;
    const recipe = RECIPES[j.effect];
    const step = (t) => { if (me) me.end(); me = activity.begin("director", "working", t); j.step = t; save(j); };
    const call = async (method, p, body) => {
      const r = await fetchImpl(base() + p, { method, headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(200000) });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(String(x.error || p + " answered " + r.status).slice(0, 240)), { status: r.status });
      return x;
    };
    // one of this server's own pictures (an influencer's main picture) as a data URL, for the director's look
    const picture = async (p) => {
      try { const r = await fetchImpl(base() + p, { headers, signal: AbortSignal.timeout(30000) }); const t = (r.headers.get("content-type") || "").split(";")[0];
        return r.ok && /^image\/(jpeg|png|webp)$/.test(t) ? `data:${t};base64,` + Buffer.from(await r.arrayBuffer()).toString("base64") : null; } catch { return null; }
    };
    try {
      const room = await limits().catch(() => null);
      if (room && money.aud(room.usd) * 100 < j.credits) { if (money.aud(room.usd) * 100 < 10) throw new Error(`Your ${room.name} leaves too few credits for an effect. Raise the limit in Settings.`); j.credits = Math.floor(room.usd * 100); }
      const budget = money.usdOf(j.credits);

      // 1. the first frame: the product (a sent photo or the link's photo), one of the owner's own influencers, or none
      step("Getting the picture to start from");
      let frame = j.photo || null, influencer = null, thing = j.thing;
      if (!frame && j.link) {
        let page = { images: [], name: "" };
        try { const g = await getPublic(j.link, { maxBytes: 4 * 1048576, accept: "text/html,application/xhtml+xml" }); page = adMaker.parseProductPage(g.buf.toString("utf8"), g.url); } catch {}
        let web = "";
        if (!page.images.length && ask) { try { const r = await ask({ web: true, messages: [{ role: "system", content: "Find the product at the link. In under 80 words: its name, and a direct link to a clear product photo." }, { role: "user", content: j.link }] }); web = r.text || ""; j.spent += Number(r.cost) || 0; } catch {} }
        const found = (web.match(/https:\/\/[^\s)"'<>\]]+/gi) || []).map((u) => u.replace(/[.,;]+$/, ""));
        frame = await photoFrom([...page.images, ...found].slice(0, 10));
        if (!thing) thing = String(page.name || "").split(/[|:–-]/)[0].trim().slice(0, 60);
      }
      if (recipe.needs === "person" || (!frame && recipe.needs === "any" && j.creator)) {
        const list = (await call("GET", "/api/studio/creators")).creators || [];
        const c = adMaker.pickCreator(list, j.creator);
        if (!c) throw new Error("This effect needs one of your personas, and none has a picture yet. Make one on the Personas page.");
        influencer = c; frame = null; if (!thing) thing = "person";
      }
      if (recipe.needs === "product" && !frame) throw new Error("This effect needs the product. Send its link or a photo of it.");
      if (!thing) thing = recipe.needs === "person" ? "person" : "product";

      // 2. the model and the price, before anything is paid
      const all = await models();
      const avoid = learning ? learning.avoid({ agent: "effects", task: j.effect }) : [];
      const learn = (e) => { try { return learning ? learning.record({ agent: "effects", task: j.effect, ...e }) : null; } catch { return null; } };
      const id = chooseModel(recipe, all, { startPicture: !!(frame || influencer), avoid }) || chooseModel(recipe, all, { startPicture: !!(frame || influencer) });
      j.why = (routeModel(recipe, all, { startPicture: !!(frame || influencer), avoid }) || {}).why || null;
      if (!id) throw new Error("No video model can make this effect right now.");
      const p = price(all[id], recipe);
      j.modelName = all[id].name || id;
      if (j.spent + p.usd > budget) throw new Error(`This effect costs about ${money.credits(p.usd)} credits, more than the ${j.credits} credit budget. Nothing was made.`);
      const body = { title: `${recipe.name}: ${thing}`.slice(0, 80), prompt: promptFor(recipe, { thing, target: j.target }), model: id, duration: p.seconds, resolution: p.resolution, aspect_ratio: "9:16",
        generate_audio: !!recipe.sound, camera_dir: { move: recipe.camera.move, ...(recipe.camera.speed ? { speed: recipe.camera.speed } : {}), subject: thing },
        compose: false, no_theme: true, negative: AVOID, effect: j.effect, ...(frame ? { frame_image: frame } : {}), ...(influencer ? { influencer_id: influencer.id, use_frame: true } : {}) };

      // 3. make it; the finished-clip check says whether the camera did the move; one remake when it clearly did not
      const make = async (n, over = null, cost = p.usd, say = null) => {
        j.spent += cost; save(j);
        step(say || (n ? `Making it again: ${j.remakeWhy || "it was not right"}` : `Making the ${recipe.name.toLowerCase()} with ${j.modelName}`));
        const started = await call("POST", "/api/generate", over ? { ...body, ...over } : body);
        const t0 = now();
        for (;;) {
          await wait(pollMs);
          const s = await call("GET", "/api/jobs/" + started.id).catch((e) => (e.status === 404 ? { status: "failed", error: "The clip was lost." } : { status: "pending" }));
          if (s.status === "completed") return { id: started.id, quality: s.quality || null };
          if (s.status === "failed") throw new Error("The model did not make it: " + String(s.error || "no reason given").slice(0, 200));
          if (now() - t0 > 20 * 60000) throw new Error("The clip took more than 20 minutes. It may still finish in History.");
        }
      };
      const moved = (q) => !q || q.cameraAdherence == null || q.cameraAdherence >= 50;
      const broken = (q) => !!(q && q.status === "fail"); // frozen, black or unreadable (lib/clipcheck.js)
      // the director's look: the start picture and four frames to a vision model (about half a cent); no picture to compare, no look
      const look = async (clipId) => {
        if (!ask || !frames) return null;
        try {
          step("Checking it like a director would");
          const shots = await frames(clipId, 4);
          if (!shots.length) return null;
          const start = frame || (influencer && influencer.image ? await picture(influencer.image) : null);
          const r = await ask({ messages: [{ role: "system", content: JUDGE }, { role: "user", content: [{ type: "text", text: `The effect asked for: ${recipe.name}. ${promptFor(recipe, { thing, target: j.target }).slice(0, 600)}` },
            ...(start ? [{ type: "text", text: "START picture:" }, { type: "image_url", image_url: { url: start } }] : []), { type: "text", text: "Clip frames:" }, ...shots.map((u) => ({ type: "image_url", image_url: { url: u } }))] }] });
          j.spent += Number(r.cost) || 0; save(j);
          return verdict(r.text);
        } catch { return null; }
      };
      // No paid drafts: the owner pays for one clip, made once with the chosen model (draftPlan is kept for the price preview only)
      const plan = [] || draftPlan(recipe, all, { startPicture: !!(frame || influencer), budgetLeft: budget - j.spent, avoid, first: id });
      if (plan.length) {
        const tried = await Promise.all(plan.map(async (d) => {
          try {
            const c = await make(0, { model: d.model, resolution: d.price.resolution, duration: d.price.seconds, title: (body.title + " (draft)").slice(0, 80) }, d.price.usd, `Trying two quick drafts at the same time`);
            const v = await look(c.id);
            const score = broken(c.quality) ? -1 : !moved(c.quality) ? 0 : v ? v.score : 5;
            learn({ model: d.model, ok: score >= 7 || (!v && score === 5), cost: d.price.usd, what: score < 0 ? "the draft froze or broke" : score === 0 ? "the camera move was off" : v && !v.pass ? (v.problems || []).join("; ") || "the director failed it" : null });
            return { ...d, clip: c, seen: v, score };
          } catch { return { ...d, score: -2 }; }
        }));
        const win = tried.sort((a, b) => b.score - a.score)[0];
        if (win.score > -2 && win.model !== id) { // the other model handled this effect better: the final is made with it
          const fp = price(all[win.model], recipe);
          if (fp && j.spent + fp.usd <= budget) { Object.assign(body, { model: win.model, duration: fp.seconds, resolution: fp.resolution }); Object.assign(p, fp); j.modelName = all[win.model].name || win.model; }
        }
        j.drafts = tried.map((d) => ({ model: all[d.model].name || d.model, score: d.score })); save(j);
        step(`${j.modelName} won the drafts. Making it at full quality`);
      }
      if (j.spent + p.usd > budget) throw new Error("The drafts used the room for the final. Try a bigger budget.");
      let clip = await make(0), seen = await look(clip.id), remade = false, why = "";
      const failing = () => (broken(clip.quality) ? "the clip froze or broke" : !moved(clip.quality) ? "the camera move was off" : seen && !seen.pass ? seen.problems[0] || "it did not look real enough" : "");
      why = failing(); // nothing is made again by itself: a second paid clip is never started without a tap
      if (why && broken(clip.quality)) throw new Error("The clip came back broken (" + why + "). Nothing more was charged; try again or pick another model");
      const left = failing();
      { const first = why ? learn({ model: body.model, ok: false, what: why }) : null; // the first take, then the remake as its fix
        learn({ model: body.model, ok: !left, what: left || null, ...(remade && !left && first ? { fixOf: first, fix: "Made again with the same brief on " + j.modelName } : {}) }); }
      const q = clip.quality;
      const checks = [q && q.cameraAdherence != null && moved(q) ? "camera move checked" : "", seen ? `director's score ${seen.score}/10` : ""].filter(Boolean).join(", ");
      end(j, "done", { url: "/api/video/" + clip.id, clip: clip.id, score: seen ? seen.score : null,
        note: [recipe.name, j.modelName, j.drafts ? `picked from ${j.drafts.length} drafts` : "", checks, remade ? `remade once (${why})` : ""].filter(Boolean).join(" · ") + (left ? `. Still not right: ${left}.` : ".") + " Mark it as AI when you post." });
      notify(j.who, { title: "Your effect is ready", body: recipe.name, url: "/scripts" }).catch(() => {});
    } catch (e) {
      const t = String(e.message).slice(0, 300);
      end(j, "failed", { error: t.charAt(0).toUpperCase() + t.slice(1) });
    } finally { if (me) me.end(); }
  }
  const mine = (id, who) => { const j = jobs.get(id); return j && j.who === who ? j : null; };
  return { start, jobs, get: (id, who) => { const j = mine(id, who); return j ? view(j) : null; } };
}

module.exports = { verdict, JUDGE, AVOID, RECIPES, pick, chooseModel, price, draftPrice, draftPlan, promptFor, adOpening, estimate, createEffectMaker };
