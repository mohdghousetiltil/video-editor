// Life content: the creator talks to their audience, shows their day, works out, gets ready. No product is needed.
// Rules only, no AI: formats, a bank of places, the writer's brief, the shot plan and the shot prompt. The same
// script always gives the same shots, and editing them costs nothing. Product videos stay in director.js.
const { speakingSeconds, DEFAULT_WPS, DURATIONS, LOOKS, PERFORMANCE, split, TALK_DIRECTION, WRITE_RULES, FLOW_DIRECTION, FLOW_RULES } = require("./director");

// what a place looks and sounds like, so every shot in it agrees. `scene` is what the model is told to draw.
const PLACES = {
  bedroom: { label: "Bedroom", scene: "a tidy bedroom with an unmade-bed corner, a wardrobe and a small lamp", light: "soft window light, a warm lamp in the corner", sound: "quiet room tone" },
  kitchen: { label: "Kitchen", scene: "a bright home kitchen with a counter, a kettle and a fruit bowl", light: "bright daylight from a window beside the counter", sound: "kettle, cups, soft room tone" },
  living_room: { label: "Living room", scene: "a lived-in living room with a sofa, cushions and a plant", light: "warm lamp light and daylight through curtains", sound: "quiet room tone" },
  bathroom_mirror: { label: "Mirror", scene: "a bathroom or hallway mirror selfie spot with a clean wall behind", light: "even soft light from above and the side", sound: "quiet room tone" },
  desk: { label: "Desk", scene: "a work desk with a laptop, a notebook and a mug", light: "soft daylight from the side, a small desk lamp", sound: "keyboard taps, quiet room tone" },
  cafe: { label: "Cafe", scene: "a busy cafe with small tables, a counter and people blurred in the background", light: "warm, mixed cafe light", sound: "cafe chatter and cups" },
  street: { label: "Street", scene: "a city street with shop fronts and people walking past, out of focus", light: "open daylight, soft shade", sound: "traffic, footsteps" },
  park: { label: "Park", scene: "a park path with trees, grass and a bench", light: "open natural light through leaves", sound: "birds, wind, distant voices" },
  car: { label: "Car", scene: "the driver's seat of a parked car, seatbelt on, trees through the window", light: "soft daylight through the windscreen", sound: "closed-car quiet" },
  gym: { label: "Gym", scene: "a large dark commercial gym with machines, dumbbell racks and a few distant people", light: "warm spotlights and white LED strips, deep shadows", sound: "gym music at a distance, weights, ventilation hum" },
  locker_room: { label: "Locker room", scene: "a gym locker room with wood-panelled lockers, a long mirror and a marble counter", light: "soft warm ceiling light, no flash", sound: "echoing room tone, a distant hair dryer" },
  studio: { label: "Home studio", scene: "a small home studio corner with a ring light, a plain wall and a plant", light: "soft even key light from the front", sound: "very quiet room tone" },
  beach: { label: "Beach", scene: "a beach with sand, low waves and a wide sky", light: "open golden daylight, a soft breeze", sound: "waves and wind" },
  travel: { label: "On the move", scene: "a station platform or airport lounge with a suitcase beside the creator", light: "bright mixed indoor light", sound: "announcements and wheels, far away" },
  shop: { label: "Shopping", scene: "a clothing shop aisle with rails of clothes and a fitting-room door", light: "bright shop light", sound: "shop music at a distance" },
};

// the kinds of life video. `places` are suggested for the format; `shape` tells the writer how the video is built;
// `behaviour` is the motion style the movement plan uses; `copyMotion` marks the formats that gain from a motion clip.
const FORMATS = {
  hi_guys: { label: "Hi guys", blurb: "A short hello and one thing on your mind, straight to the camera", places: ["bedroom", "studio"], seconds: "10-15", behaviour: "talk", copyMotion: false,
    shape: "One person, one place, straight to the camera. A warm greeting in the first sentence, one thing they want to say, one small question or invitation to the audience at the end. No more than one place." },
  chat: { label: "Talk to the audience", blurb: "An update, an opinion or advice, like a voice note to friends", places: ["desk", "living_room", "car"], seconds: "20-30", behaviour: "talk", copyMotion: false,
    shape: "A hook that names the topic in the first 2 seconds, two or three short points told like a friend, and a closing line that asks the audience something. One or two places." },
  day_in_life: { label: "Explain my day", blurb: "Morning to night in a few places, with a voiceover", places: ["bedroom", "kitchen", "street", "cafe", "desk", "park"], seconds: "30-45", behaviour: "lifestyle", copyMotion: false,
    shape: "A hook, then one short scene per part of the day (each in its own place), each with what they do and one honest line about it, ending on the evening or a small reflection. Alternate the creator speaking with the creator doing something while the voice carries on." },
  gym: { label: "Gym and workout", blurb: "A training moment, with the effort, the machine and a few words", places: ["locker_room", "gym"], seconds: "10-15", behaviour: "action", copyMotion: true,
    shape: "Open already in the effort. Use short breathy lines or a short voiceover, never a lecture. One clear exercise per shot, a hold, a rest, a small reaction at the end. No medical, body or results claims." },
  grwm: { label: "Get ready with me", blurb: "Getting ready for a day or an evening, step by step", places: ["bathroom_mirror", "bedroom"], seconds: "20-30", behaviour: "natural", copyMotion: false,
    shape: "A hook that names where they are going, then each step of getting ready as its own shot with one friendly line, ending with a final look at the mirror. Never name or praise any product." },
  showcase: { label: "Showcase my life", blurb: "A mood piece: places, small moments, a line or two over it", places: ["cafe", "street", "park", "travel", "beach", "shop"], seconds: "20-30", behaviour: "lifestyle", copyMotion: false,
    shape: "Mostly pictures and a calm voiceover: a few places, each a small moment (a coffee, a walk, a window), with one reflective sentence per place. The creator speaks to the camera once at most." },
  storytime: { label: "Storytime", blurb: "Tell something that happened, with a beginning, a twist and a close", places: ["living_room", "car", "cafe"], seconds: "30-45", behaviour: "talk", copyMotion: false,
    shape: "A hook that teases the twist, the set-up, the turn, the ending and one line of what it taught them. Told to the camera in one or two places. Only invent harmless everyday stories; never real people, brands or events." },
};

const LIFE_ROLES = ["opening", "explaining", "activity", "closing"];
const placeIds = () => Object.keys(PLACES);
const isLifeFormat = (f) => Object.hasOwn(FORMATS, f);
const cleanPlaces = (x) => [...new Set((Array.isArray(x) ? x : []).filter((k) => Object.hasOwn(PLACES, k)))].slice(0, 6);
// the places a video uses: the ones chosen, else the format's own suggestion
const placesFor = (brief = {}) => { const own = cleanPlaces(brief.places); return own.length ? own : FORMATS[brief.format]?.places || ["bedroom"]; };

function writerMessages(brief, profile = {}) {
  const f = FORMATS[brief.format] || FORMATS.hi_guys;
  const [lo, hi] = DURATIONS[brief.duration] || DURATIONS[f.seconds] || DURATIONS["20-30"];
  const wps = brief.wps || DEFAULT_WPS, places = placesFor(brief);
  const sys = "You write short vertical videos where a person shares their own life with their audience, in the way real creators do: contractions, short loose sentences, small honest details, no announcer voice and no sales language. " +
    "It should sound like a voice note to a friend: short sentences, a filler word or two (okay, so, honestly), no superlatives. Hooks are under 12 words and each takes a different angle: a confession, a question, a small complaint, a surprise, a \"nobody told me\". " +
    "There is NO product in these videos: never sell, name or praise a product, brand, price, offer or discount. " +
    "Invent only ordinary, harmless, everyday details. Never invent medical, fitness-result, body, income or health claims, never name real people or real brands, and never claim an event really happened to a real person; the speaker is a clearly fictional creator. " +
    `The video is: ${f.label}. ${f.shape} ` +
    "Every line has a role: opening (the hook, spoken to the camera), explaining (spoken to the camera), activity (the creator is DOING something in that place while a short voiceover or nothing is said) or closing (the last line). " +
    'Answer with JSON only: {"concept":"one sentence","audience":"who it is for","hooks":["5 opening lines, one for each angle"],' +
    '"scripts":[{"title":"3 words","angle":"one sentence","lines":[{"role":"opening"|"explaining"|"activity"|"closing","place":"one of the place ids given","text":"one or two spoken sentences","visual":"what is seen, one plain sentence"}],"music":"upbeat"|"chill"|"lofi"|"ambient"|"cinematic"}]}. ' +
    "Give exactly three scripts that differ in angle, structure and first line, not in wording only. Use only the place ids given, and never more places than the format calls for. " + WRITE_RULES + " " + FLOW_RULES;
  const user = [`PLACES YOU MAY USE (id: description): ${places.map((k) => `${k}: ${PLACES[k].label}, ${PLACES[k].scene}`).join("; ")}.`,
    brief.topic ? `TOPIC FROM THE CREATOR: ${brief.topic}` : "TOPIC: choose a fresh, relatable one that suits the format.",
    "The speaker is a clearly fictional AI creator.", `LOOK: ${(LOOKS[brief.look] || LOOKS.natural_daylight).label}.`,
    `LENGTH: ${lo} to ${hi} seconds of speech at about ${wps} words a second (${Math.round(lo * wps)} to ${Math.round(hi * wps)} words).`,
    brief.language ? `LANGUAGE: ${brief.language}.` : "", profile.personality ? `CREATOR PERSONALITY: ${profile.personality}.` : "",
    brief.notes ? `NOTES FROM THE USER: ${brief.notes}` : ""].filter(Boolean).join("\n\n");
  return [{ role: "system", content: sys }, { role: "user", content: user }];
}

const ACTIVITY = { opening: PERFORMANCE.opening, explaining: PERFORMANCE.explaining, closing: { ...PERFORMANCE.closing, gestures: "a small nod or wave to the audience", endPose: "still and calm, looking into the lens" },
  activity: { expression: "natural and absorbed in what they are doing, an occasional glance at the lens", body: "moving with real weight and balance", gestures: "hands doing the task with real contact, nothing floating", camera: "steady handheld at chest height", startPose: "already mid-action", endPose: "settled, a small natural reaction" } };

// script + brief -> shots. A line spoken to the camera is a talking shot; an activity line is the creator doing it while a voiceover (or silence) carries it.
function buildPlan({ script, brief, model = "", resolution = "720p", maxSeconds = 0, concept = "", audience = "" }) {
  const cap = maxSeconds > 0 ? maxSeconds : 8, wps = brief.wps || DEFAULT_WPS, look = LOOKS[brief.look] || LOOKS.natural_daylight;
  const f = FORMATS[brief.format] || FORMATS.hi_guys, mine = placesFor(brief);
  const lines = split(script.lines, wps, Math.max(2, Math.min(8, cap - 1)));
  let last = mine[0];
  const shots = lines.map((l, i) => {
    const role = LIFE_ROLES.includes(l.role) ? l.role : "explaining";
    const place = Object.hasOwn(PLACES, l.place) ? l.place : mine.includes(last) ? last : mine[0];
    last = place;
    const doing = role === "activity", spoken = !!String(l.text || "").trim();
    const speech = doing ? (spoken ? "voiceover" : "none") : "native";
    const type = doing ? "activity" : "talking_head";
    return { ...ACTIVITY[role], ...(speech === "native" ? { direction: TALK_DIRECTION } : doing ? { direction: FLOW_DIRECTION } : {}), id: "s" + (i + 1), role, type, source: "video", speech, place,
      dialogue: speech === "native" ? l.text : "", narration: speech === "voiceover" ? l.text : "",
      duration: Math.min(cap, doing ? Math.max(5, spoken ? Math.ceil(speakingSeconds(l.text, wps) + 0.6) : 5) : Math.max(2, Math.ceil(speakingSeconds(l.text, wps) + 0.6))), framing: "medium",
      movement: l.visual || "", productInteraction: "", environment: PLACES[place].scene, lighting: PLACES[place].light,
      continuity: i ? "same person, clothes and hair as the shot before" : "sets the person, clothes, place and light",
      creatorRef: "auto", productRef: "none", model, resolution, insert: false, transition: i && place !== lines[i - 1]?.place ? "dissolve" : "cut", copyMotion: false };
  });
  const total = shots.reduce((a, x) => a + x.duration, 0), [lo, hi] = DURATIONS[brief.duration] || DURATIONS[f.seconds];
  return { kind: "life", concept: concept || script.angle, audience: audience || "", hook: lines[0]?.text || "", title: script.title, scenes: [...new Set(shots.map((x) => PLACES[x.place].label))],
    productRequirements: [], camera: "creator-style handheld phone", voice: brief.language || "creator's voice", continuity: "one creator, one outfit, the same hair",
    cta: "", music: script.music || "chill", look: brief.look || "natural_daylight", totalSeconds: total, targetSeconds: [lo, hi], shots,
    warnings: total > hi + 3 ? [`About ${total} s: longer than the ${lo} to ${hi} s asked for. Shorten the script or pick a longer length.`] : total < lo - 3 ? [`About ${total} s: shorter than the ${lo} to ${hi} s asked for.`] : [] };
}

// the prompt for one life shot. With a motion clip, the clip is the movement and timing; the creator's pictures are the identity.
function shotPrompt(shot, { profile = {}, lockText = "", copyMotion = false }) {
  const spoken = (t) => String(t || "").replace(/\[pause\s*[\d.]*\s*s?\]/gi, " ").replace(/\s+/g, " ").trim();
  const place = PLACES[shot.place];
  const parts = [
    "Authentic vertical smartphone video, one continuous take, a real person sharing their life.",
    copyMotion ? "Use the supplied picture for the person's identity only: face, hair, body, clothes. Use the supplied video for the movement, timing, camera position and place only, and discard the person and clothes in the video." : `Starts exactly from the supplied picture. ${lockText}`,
    require("../real-person").REAL_PERSON,
    `Expression: ${shot.expression}. Body: ${shot.body}. Gestures: ${shot.gestures || profile.gestures}. Starts ${shot.startPose}; ends ${shot.endPose}.`,
    shot.movement ? `Action: ${shot.movement}.` : "",
    `Camera: ${shot.camera}. Setting: ${shot.environment || place?.scene || profile.environments}. Light: ${shot.lighting || place?.light || profile.lighting}. ${place ? `Ambient sound: ${place.sound}.` : ""} ${shot.continuity}.`,
    shot.speech === "native" ? `The person says, in their own voice with lips matching every word: "${spoken(shot.dialogue)}" ${profile.voice?.accent ? `Accent: ${profile.voice.accent}.` : ""}` : "Nobody speaks to the camera; no lip movement for speech.",
    shot.direction ? shot.direction : "",
    "Natural skin, no beauty filter, five fingers on each hand, no on-screen text, no captions, no logos or brand names, no products held to the camera, no extra people close to the creator.",
  ];
  return parts.filter(Boolean).join(" ").replace(/\s{2,}/g, " ").slice(0, shot.direction ? 2900 : 2400);
}

module.exports = { PLACES, FORMATS, LIFE_ROLES, placeIds, isLifeFormat, cleanPlaces, placesFor, writerMessages, buildPlan, shotPrompt };
