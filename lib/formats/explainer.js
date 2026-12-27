// Production format "2.5D Story Explainer": a narrator-led short with flat 2D characters inside detailed, 3D-looking
// worlds. This file is the planning side: the story brief, the numbered script, source records, character / world /
// hero-object identities, the shot plan, and the words each picture and video model is given. Pure functions, no network.
//
// How it is made with API models (and what it is not): every picture is drawn by the image model from approved reference
// pictures, and the video model animates that one picture. There is no 3D geometry, no separate character layer and no
// rig. Camera push-ins, pull-outs and pans, and cuts to a closer framing, are made at stitch time (explainer-edit.js).

const audio = require("./explainer-sound");
const styles = require("./explainer-styles"); // the art style each film is drawn in, picked from its topic
const gfx = () => require("./explainer-graphics"); // (it reads the framings from here, so it is looked up when used)

const FORMAT = "explainer";
const DEFAULTS = { aspect: "9:16", width: 1080, height: 1920, fps: 30, seconds: 65, wps: 2.45, shotsPerClip: 2, captions: "phrase", research: false, music: "auto", sound: audio.DEFAULT_MODE, direction: "balanced" };
const LIMITS = { seconds: [20, 120], shot: [1.5, 6], clip: 8, environments: 5, cast: 5, shots: 60 };

const CHARACTER_STYLE = "VD0 house character design: flat 2D cartoon, slightly bean-shaped head, small solid eyes with expressive brows, thick even ink-navy outline, flat solid colours with one warm accent, simplified limbs, a readable silhouette; no realistic skin shading, no gradients, no textures";
const WORLD_STYLE = "richly detailed cinematic 3D-rendered environment: real materials with wear and imperfections, warm practical light from windows, lamps, candles or torches, atmospheric depth, distinct foreground, middle ground and background, gentle depth of field, a strong sense of scale";
const BLEND = "The flat 2D characters stand inside the 3D-looking world with a soft contact shadow and stay flat 2D drawings: never repainted as 3D or as real people";
const AVOID = "photorealistic people, 3D-rendered characters, shaded skin, gradient or empty background, cluttered noise, text, captions, logos, watermark, morphing, extra limbs, idle bouncing, constant waving, camera drift, dropping in from above, flying, floating, jumping, teleporting, popping in";

// curated starting points; the user's own idea always works as well. They are prompts to research, not claims.
const TOPICS = [
  { category: "ancient invention", title: "The Antikythera mechanism: a computer from a shipwreck" },
  { category: "scientific discovery", title: "How a forgotten culture dish led to penicillin" },
  { category: "engineering", title: "Why some Roman concrete has lasted two thousand years" },
  { category: "science", title: "How Eratosthenes measured the Earth with a shadow" },
  { category: "unusual true event", title: "The day a wave of molasses flooded Boston" },
  { category: "ancient invention", title: "The Iron Pillar of Delhi that barely rusts" },
  { category: "how it works", title: "How a mechanical clock keeps time without electricity" },
  { category: "history", title: "How Indian mathematicians gave zero its rules" },
];
const CATEGORIES = ["history", "scientific discovery", "ancient invention", "engineering", "unusual true event", "how it works", "science", "other"];

const clean = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const list = (v) => (Array.isArray(v) ? v : []);
const words = (t) => String(t || "").trim().split(/\s+/).filter(Boolean);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = (v) => Math.round(v * 10) / 10;

function options(raw = {}) {
  const o = { ...DEFAULTS };
  const secs = Number(raw.seconds);
  if (secs) o.seconds = clamp(Math.round(secs), ...LIMITS.seconds);
  if (raw.height === 1280 || raw.height === 720) { o.width = 720; o.height = 1280; }
  if (raw.fps === 24 || raw.fps === 30) o.fps = raw.fps;
  o.shotsPerClip = clamp(Math.round(Number(raw.shotsPerClip)) || DEFAULTS.shotsPerClip, 1, 3);
  o.captions = ["phrase", "short", "off"].includes(raw.captions) ? raw.captions : DEFAULTS.captions;
  o.research = raw.research === true;
  o.sound = audio.mode(raw.sound);
  o.direction = gfx().direction(raw.direction);
  return o;
}
// spoken words that fill the length: about 150-170 for 65 seconds
const wordTarget = (seconds) => ({ min: Math.round(seconds * 2.3), max: Math.round(seconds * 2.62) });

// ---------------- 1. the script ----------------
function scriptPrompt({ idea, seconds, research, hinglish }) {
  const t = wordTarget(seconds);
  return {
    system: [
      "You write original narrator-led scripts for short animated explainers about true stories: history, discoveries, inventions, engineering, unusual events, how things work.",
      "Choose a story with a surprising fact and one strong central object, discovery, invention or event that can be SHOWN.",
      "Shape: a hook whose first sentence creates curiosity; context (what it is and why it matters); development revealed step by step; a turn (a surprising detail); a payoff that answers the opening. Bend the shape when the story needs it. The last line pays off the first.",
      `LENGTH: ${t.min} to ${t.max} spoken words (about ${seconds} seconds). Short spoken sentences, natural pauses, one narrator, no stage directions, no headings.`,
      "TRUTH: never invent dates, names, quotations, numbers or discoveries. When something is debated or uncertain, say so in the words (\"many historians think\"). Leave out anything you are not reasonably sure of.",
      research ? "SOURCES: use the web results you are given. For every factual claim give the page it comes from in \"url\", copied exactly from a result, and a short \"note\" of what that page says. A claim no result supports gets an empty url."
        : "SOURCES: you have no web access here. Never write a URL. In \"where\" name the kind of source a person should check (a museum, an encyclopedia entry, a named book only if you are sure it exists).",
      "If the user gave their own script, keep their words and only list its claims.",
      ...(hinglish ? ["Write the narration in natural Hinglish; titles and claims in English."] : []),
      'Reply with ONLY JSON: {"title":"...","category":"' + CATEGORIES.join("|") + '","hook":"first sentence","script":"the full narration","claims":[{"claim":"one factual statement made in the script","title":"source title","url":"","where":"","note":"","certain":true}],"payoff":"how the end answers the hook"}',
    ].join("\n"),
    user: `TARGET: ${seconds} seconds.\n\nIDEA OR SCRIPT:\n${clean(idea, 6000)}`,
  };
}

// Source records. Nothing here is ever called verified by the app: a page a web search returned is "found", anything
// else "needs checking"; only the user's own tick makes a claim "verified by you".
function sourceRecords(claims, citations = []) {
  const found = new Map(list(citations).filter((c) => c && /^https?:\/\//.test(c.url || "")).map((c) => [c.url.replace(/\/$/, ""), c]));
  return list(claims).slice(0, 30).map((c, i) => {
    const hit = found.get(clean(c.url, 400).replace(/\/$/, ""));
    return {
      id: "c" + (i + 1), claim: clean(c.claim, 300),
      title: hit ? clean(hit.title || c.title, 200) : clean(c.title || c.where, 200),
      url: hit ? hit.url : "", // a URL the search did not return could be invented, so it is not kept
      support: clean((hit && hit.content) || c.note, 400), certain: c.certain !== false,
      status: hit ? "found" : "needs-checking",
    };
  }).filter((c) => c.claim);
}
const STATUS_LABEL = { found: "Page found by web search, not independently checked", "needs-checking": "Needs checking before publishing", verified: "Verified by you" };
function sourceSummary(records) {
  const n = (s) => records.filter((r) => r.status === s).length;
  return { claims: records.length, found: n("found"), needsChecking: n("needs-checking"), verified: n("verified"), uncertain: records.filter((r) => !r.certain).length,
    ready: records.length > 0 && records.every((r) => r.status === "verified") };
}

// the script as numbered phrases: shots point at the numbers, so the approved words can never be changed by planning
const END = /(?<=[.!?…\u0964])["”']?\s+/;
function phrases(script) {
  const out = [];
  for (const sentence of String(script || "").replace(/\s+/g, " ").trim().split(END).filter(Boolean)) {
    const parts = words(sentence).length > 7 ? sentence.split(/(?<=[,;:—–])\s+/) : [sentence];
    let held = "";
    for (const p of parts) {
      held = held ? `${held} ${p}` : p;
      if (words(held).length >= 3) { out.push(held); held = ""; }
    }
    if (held) { if (out.length) out[out.length - 1] += " " + held; else out.push(held); }
  }
  // a phrase with no break to cut at, and far too long for one picture, is cut at a word boundary
  return out.flatMap((p) => {
    const w = words(p);
    if (w.length <= 14) return [p];
    const n = Math.ceil(w.length / 9), size = Math.ceil(w.length / n);
    return Array.from({ length: n }, (_, k) => w.slice(k * size, (k + 1) * size).join(" ")).filter(Boolean);
  }).map((text, i) => ({ n: i + 1, text, words: words(text).length }));
}
const speechSeconds = (text, wps = DEFAULTS.wps) => words(text).length / wps;

// ---------------- 2. the production plan ----------------
const FRAMINGS = {
  wide: { label: "Wide establishing shot", size: 1, shot: "establishing", scale: "a standing person is about a fifth of the picture height, small in a large room" },
  full: { label: "Full shot, whole body", size: 1.15, shot: "wide", scale: "a standing person is seen head to toe and fills about half of the picture height" },
  medium: { label: "Medium shot", size: 1.5, shot: "medium", scale: "a person is seen from the waist up and fills about two thirds of the picture height" },
  ots: { label: "Over-the-shoulder shot", size: 1.5, shot: "ots", scale: "one person's shoulder and head in the foreground edge, the other person about half the picture height beyond" },
  low: { label: "Low-angle shot", size: 1.3, shot: "medium", scale: "looking up at a person who fills about half of the picture height" },
  high: { label: "High-angle shot", size: 1.3, shot: "wide", scale: "looking down at a person who is about a third of the picture height" },
  closeup: { label: "Close-up", size: 2.1, shot: "closeup", scale: "head and shoulders fill the middle of the picture; the object, if shown, is large" },
  extreme: { label: "Extreme close-up", size: 2.8, shot: "extreme", scale: "only a detail fills the picture" },
};
// static, push, pull and pans are made exactly in the edit; tracking and dolly have to come from the video model
const MOVES = { static: "static", "push-in": "edit", "pull-out": "edit", "pan-left": "edit", "pan-right": "edit", tracking: "model", dolly: "model" };
const FOCUS = { center: [0.5, 0.5], top: [0.5, 0.2], bottom: [0.5, 0.78], left: [0.22, 0.5], right: [0.78, 0.5], "top-left": [0.22, 0.2], "top-right": [0.78, 0.2], "bottom-left": [0.22, 0.78], "bottom-right": [0.78, 0.78] };
const SWOOSHES = /^(whoosh|swoosh|swipe)/;
// why a shot exists: each one moves the picture story on
const PURPOSES = ["establish", "introduce", "reveal", "interaction", "detail", "operate", "significance"];

// what characters can do to explain; most need something to do it to
const GESTURES = {
  point: [true, (t) => `points with one arm extended straight at the ${t}; the ${t} is clearly in view where the finger leads`],
  look: [true, (t) => `looks directly at the ${t}, head and eyes turned to it`],
  hold: [true, (t) => `holds the ${t}, showing it clearly`],
  turn: [true, (t) => `turns towards the ${t}`],
  compare: [true, (t) => `looks from one to the other of the ${t}, comparing them`],
  walk: [true, (t) => `walks towards the ${t}`],
  raise: [false, () => "raises one hand to introduce the idea"],
  react: [false, (t) => (t ? `reacts with surprise to the ${t}` : "reacts to the discovery")],
};
function gesture(g, cast) {
  if (!g || !GESTURES[g.kind] || !cast.length) return null;
  const target = clean(g.target, 80);
  return GESTURES[g.kind][0] && !target ? null : { kind: g.kind, target };
}
// background movement that belongs to a kind of place, used when the planner names none
const ALIVE = [
  [/underwater|seabed|sea bed|ocean floor|wreck/i, ["fine silt particles drifting through the water", "light rays shifting slowly from above"]],
  [/\bspace\b|planet|orbit|galaxy/i, ["distant stars drifting slowly", "a planet turning very slowly"]],
  [/workshop|forge|chamber|temple|study/i, ["lamp or candle flames flickering gently", "a thin thread of smoke curling upwards"]],
  [/museum|library|room|hall|lab|office/i, ["dust motes drifting through the light", "the practical light wavering very slightly"]],
  [/city|street|market|bazaar|harbou?r/i, ["small figures walking far in the distance", "cloth and flags stirring in the breeze"]],
  [/field|forest|garden|mountain|desert|shore|river|sky/i, ["leaves, grass or sand stirred by the wind", "clouds moving slowly"]],
];
function alive(raw, world, direction) {
  const many = direction === "educational" ? 1 : 2; // an explaining film keeps the eye on the explanation
  const own = list(raw).map((x) => clean(x, 90)).filter(Boolean);
  const text = world ? `${world.name} ${world.look}` : "";
  return (own.length ? own : (ALIVE.find(([re]) => re.test(text)) || [null, ["light and shadow shifting gently"]])[1]).slice(0, many);
}

function planPrompt({ title, script, category, seconds, opts, effects, moods, saved = [], style }) {
  const ph = phrases(script), st = styles.artStyle(style);
  return {
    system: [
      (st.id === "house" ? "You are the director of an original 2.5D animated explainer: flat expressive 2D cartoon characters inside detailed cinematic 3D-looking worlds." : `You are the director of an original animated explainer drawn in the "${st.name}" look: flat expressive 2D characters inside ${st.flat ? "a world drawn in the same style" : "detailed cinematic 3D-looking worlds"}.`) + " Plan the production for the approved narration. Do not rewrite the narration.",
      `CHARACTERS (at most ${LIMITS.cast}, only those the story needs): original designs. ${st.character}. Describe each so exactly that it can be redrawn the same: role, head shape, hair (style and colour, always given), body proportions, clothing, colours, face, accessories, 3-5 expressions, what must never change.`,
      `WORLDS: 3 to ${LIMITS.environments} environments, reused across shots. ${st.world}. Give each its materials, light, colours and what must stay the same.`,
      "HERO OBJECT: the central object of the story: identity, shape, material, scale only when known, distinctive details, condition, colour, camera angles it needs. Never replace a specific historical object with a generic prop. null when the story has none.",
      `SHOTS: one clear visual idea each, usually 1.5-3 seconds, longer when an action needs it. Cut only for a new idea, action, reaction, reveal, point of view or a meaningful change of framing. Every narration phrase belongs to exactly one shot, in order ("p": phrase numbers); a silent reaction shot has "p": [] and "s" seconds. Give the hero object its own establishing shot, close-ups and an interaction.`,
      `CLIPS: shots that share "take" are cut from one continuous generated clip: same world, same people, and each later shot the same or CLOSER framing than the first (it is made by cropping). At most ${opts.shotsPerClip} shot${opts.shotsPerClip > 1 ? "s" : ""} per take and about ${LIMITS.clip} s.`,
      "ACTING: every shot with a character has intent (what they think or feel), start (expression), anticipation, action, reaction, end (expression) and hold (seconds held still at the end). Movement communicates something: no bouncing, idle sway, repeated waving, generic smiling.",
      'MOTION: "t" is the timed progression inside the shot as [from,to,what] in seconds: start position, initiation, progression, contact, completion, final position. Say what the body and the object physically do. "world" is what moves in the surroundings.',
      `CAMERA: framing ${Object.keys(FRAMINGS).join("|")}; move ${Object.keys(MOVES).join("|")} with "why" (a move without a reason must be static; most shots are static; never the same move on two shots in a row); "dir" its direction; focus ${Object.keys(FOCUS).join("|")} (where the subject sits in the picture).`,
      `PICTURE STORY: give every shot a "purpose" (${PURPOSES.join("|")}) and let the pictures progress: establish the place, introduce the character, reveal the object, show the interaction, go close on the mechanism, show it working, show why it matters. Never two shots in a row with the same place, framing and people. Use only the framings the story needs.`,
      'GROUNDING: "positions" says where each person stands or sits, on what surface, and how large they are next to the hero object; sizes stay the same all film. Nobody floats, and nobody appears twice.',
      'ENTRANCES AND CONTINUITY: show a character first in a wide or full shot, already in place or walking in along the floor from a side edge, never dropping in from above, flying, jumping or appearing out of nothing. Later shots in the same place keep the person where they were (same side, same spot, same size) unless the timed action walks them somewhere. Closer shots follow wider ones step by step (wide, full, medium, close-up), not wide straight to a huge close-up. Two shots of one place never share the same framing and side of the picture.',
      'PLACES: when the story moves to another place, give that first shot "link": how we get there (the character walks through a door or along a path, the camera follows the object, a shape or colour matches the last picture). The same person arrives walking, in the same clothes.',
      'EXPLAINING: an "operate" shot shows how the thing works while it is being said, with a diagram ("gears", "orbit" or "timeline" in "marks") for what cannot be filmed; a character may point at a part. Every diagram must be what the line says.',
      'ENDING: the last shot is the payoff, and it shows the discovery, not the room again: the hero object seen from a new angle (close, from above, or a detail) while a diagram links what it does to what it predicts (for example gears then orbit), with the big idea said (purpose "significance"), then held. Never end on the framing of the shot before.',
      'VARIETY: three shots in one place must be three different things: establish wide, then a medium with the person acting, then a close or overhead detail of the object. A new shot adds information (a part, a cause, a result); it is never the same picture with a different person size.',
      'MOTION: every shot of two seconds or more has something that moves for a reason: the person walks, turns or points at a named part, a part of the object moves, or a diagram runs. Say it in "gesture" and "moves". Camera moves only when motivated, one at a time; the edit adds a slow drift to anything still.',
      audio.MODES[audio.mode(opts.sound)].sfx === "rich"
        ? `SOUND: the user asked for more sound effects. "fx" for physical events seen in a shot: {"name","at": the second of the contact inside the shot,"event"}. Never a whoosh on a cut. Names: ${effects.join(", ")}.`
        : `SOUND: this is a quiet documentary. Almost every shot has "fx": null, and a whole film with none is good. Only when the picture shows one clear physical event that would really be heard (something breaks, falls, splashes, a door closes): {"name","at": the second of the contact inside the shot,"event": what is seen, in the words of "t"}. Never for cuts, camera moves, reveals, walking, gestures, gears or mechanisms. Names: ${effects.filter((e) => audio.MINIMAL_NAMES.includes(e)).join(", ") || "none"}.`,
      `MUSIC: one mood of ${moods.join("|")} that fits the story, or none.`,
      `VISUAL DIRECTION: ${gfx().DIRECTIONS[gfx().direction(opts.direction)].brief} The direction never changes how many shots or clips there are.`,
      'SHOT DIRECTION: "look" = the one thing the viewer should look at. "moves" = one or two things moving gently in the background that belong to the place and the moment (water, particles, flames, smoke, gears, distant people, flags, clouds, stars); never everything at once.',
      `GESTURE: "gesture" {"kind":"${Object.keys(GESTURES).join("|")}","target"} when a character is explaining; the target must be something visible in that shot. No gesture without a purpose, else null.`,
      `GRAPHICS: "marks" are drawn on the finished picture to explain it, only where they help; most shots may have none. Each: {"type":"${Object.keys(gfx().TYPES).join("|")}","on": the word(s) of this shot's narration at which it appears,"target": the visible thing it points at,"label": 1-4 words}. "count" also has "value", a number said in that narration; "steps" has "items" (2-4 very short steps); "gears" has "items" (2-3 names of the parts that turn together), "orbit" has "items" (what stays in the middle, what circles it, what circles that), "timeline" has "items" (2-4 dates or stages in order), each with an optional short "label" as heading; "compare" labels are "one|two". Never decorative, never about something the line is not saying. Give shots with graphics a still camera.`,
      '"stress": at most one word of the shot\'s narration worth highlighting, only for a few key shots.',
      'Reply with ONLY JSON: {"cast":[{"id":"c1","name":"","role":"","head":"","hair":"","body":"","clothes":"","colours":"","face":"","accessories":"","expressions":["",""],"continuity":""}],"worlds":[{"id":"w1","name":"","look":"","materials":"","light":"","colours":"","continuity":""}],"hero":{"id":"h1","name":"","shape":"","material":"","scale":"","details":"","condition":"","colour":"","angles":[""]},"music":"suspense","shots":[{"p":[1],"take":"a","title":"","world":"w1","cast":["c1"],"hero":false,"purpose":"establish","framing":"wide","focus":"center","move":"static","why":"","dir":"","positions":"","idea":"the one visual idea","acting":{"intent":"","start":"","anticipation":"","action":"","reaction":"","end":"","hold":0.4},"t":[[0,0.5,""]],"ambient":"","light":"","fx":null,"stress":"","look":"","moves":[""],"gesture":null,"link":"","marks":[]}]}',
    ].join("\n"),
    user: `TITLE: ${clean(title, 80)}\nCATEGORY: ${clean(category, 40)}\nTARGET: ${seconds} seconds.` +
      (saved.length ? `\nSAVED CHARACTERS (reuse one exactly, keeping its id, when the story needs such a person): ${JSON.stringify(saved.slice(0, 12).map((c) => ({ id: c.id, name: c.name, role: c.role, clothes: c.clothes })))}` : "") +
      `\n\nNARRATION PHRASES:\n${ph.map((p) => `${p.n}. ${p.text}`).join("\n")}`,
  };
}

const CHAR_FIELDS = ["name", "role", "head", "hair", "body", "clothes", "colours", "face", "accessories", "continuity"];
function character(c, i) {
  const out = { id: /^[\w-]{1,40}$/.test(c.id || "") ? c.id : "c" + (i + 1) };
  for (const f of CHAR_FIELDS) out[f] = clean(c[f], f === "continuity" ? 240 : 160);
  out.name = out.name || "Character " + (i + 1);
  out.expressions = list(c.expressions).map((x) => clean(x, 60)).filter(Boolean).slice(0, 8);
  out.reference = /^[a-f0-9]{16}$/.test(c.reference || "") ? c.reference : null;
  out.approved = !!c.approved && !!out.reference;
  return out;
}
function world(w, i) {
  const out = { id: /^[\w-]{1,40}$/.test(w.id || "") ? w.id : "w" + (i + 1) };
  for (const f of ["name", "look", "materials", "light", "colours", "continuity"]) out[f] = clean(w[f], 240);
  out.name = out.name || "Location " + (i + 1);
  out.reference = /^[a-f0-9]{16}$/.test(w.reference || "") ? w.reference : null;
  out.approved = !!w.approved && !!out.reference;
  return out;
}
function heroObject(h) {
  if (!h || !clean(h.name, 80)) return null;
  const out = { id: "h1" };
  for (const f of ["name", "shape", "material", "scale", "details", "condition", "colour"]) out[f] = clean(h[f], 240);
  out.angles = list(h.angles).map((x) => clean(x, 60)).filter(Boolean).slice(0, 6);
  out.reference = /^[a-f0-9]{16}$/.test(h.reference || "") ? h.reference : null;
  out.approved = !!h.approved && !!out.reference;
  return out;
}

const ACT = ["intent", "start", "anticipation", "action", "reaction", "end"];
function acting(a, seconds) {
  if (!a || typeof a !== "object") return null;
  const out = {};
  for (const f of ACT) out[f] = clean(a[f], 140);
  if (!ACT.some((f) => out[f])) return null;
  out.hold = r1(clamp(Number(a.hold) || 0.3, 0, Math.max(0.3, seconds * 0.5)));
  return out;
}
// the timed progression, kept inside the shot and in order; built from the acting notes when the planner gave none
function motionTimeline(raw, act, seconds) {
  let t = list(raw).map((x) => (Array.isArray(x) ? { from: Number(x[0]), to: Number(x[1]), what: clean(x[2], 140) } : { from: Number(x && x.from), to: Number(x && x.to), what: clean(x && x.what, 140) }))
    .filter((x) => x.what && Number.isFinite(x.from) && Number.isFinite(x.to)).sort((a, b) => a.from - b.from);
  const top = Math.max(0, ...t.map((x) => x.to));
  const scale = top > seconds ? seconds / top : 1; // a plan written for a longer shot is squeezed, not cut off
  let prev = 0;
  t = t.map((x) => { const from = clamp(x.from * scale, prev, seconds), to = clamp(x.to * scale, from, seconds); prev = to; return { from: r1(from), to: r1(to), what: x.what }; }).filter((x) => x.to > x.from).slice(0, 6);
  if (!t.length && act) {
    const end = seconds - act.hold;
    const steps = [["anticipation", 0.3], ["action", 0.45], ["reaction", 0.25]].filter(([k]) => act[k]);
    const all = steps.reduce((a, [, w]) => a + w, 0) || 1;
    let at = 0;
    t = steps.map(([k, w]) => { const from = at, to = at + (end * w) / all; at = to; return { from: r1(from), to: r1(to), what: act[k] }; });
  }
  return t;
}

const composition = (s) => [s.world, s.framing, [...s.cast].sort().join("+"), s.hero].join("|");
// before any picture is paid for: neighbours that would look the same get another framing, and the camera stays calm
function progression(shots, notes, hasHero = false) {
  let reframed = 0, calmed = 0, moving = 0, takeSize = 0, stepped = 0, sided = 0;
  shots.forEach((s, i) => {
    const prev = shots[i - 1], two = shots[i - 2], shares = prev && prev.take === s.take && prev.world === s.world;
    if (!shares) takeSize = 0;
    if (prev && (composition(prev) === composition(s) || (two && two.framing === s.framing && prev.framing === s.framing))) {
      const ideas = s.cast.length ? (s.hero ? ["closeup", "ots", "medium", "extreme"] : ["medium", "closeup", "full"]) : s.hero ? ["closeup", "medium", "extreme"] : ["wide", "medium", "high"];
      const next = ideas.find((f) => f !== prev.framing && (!shares || FRAMINGS[f].size >= takeSize));
      if (next) { s.framing = next; reframed++; }
    }
    // a person never jumps from small in a wide room to huge in a close-up: sizes step by at most about half
    if (prev && prev.world === s.world && prev.cast.length && s.cast.length) {
      const was = FRAMINGS[prev.framing].size, ratio = (f) => Math.max(FRAMINGS[f].size / was, was / FRAMINGS[f].size);
      if (ratio(s.framing) > 1.6) {
        const near = Object.keys(FRAMINGS).filter((f) => ratio(f) <= 1.6 && (!shares || FRAMINGS[f].size >= takeSize)).sort((a, b) => Math.abs(FRAMINGS[a].size - FRAMINGS[s.framing].size) - Math.abs(FRAMINGS[b].size - FRAMINGS[s.framing].size))[0];
        if (near) { s.framing = near; stepped++; }
      }
    }
    // the same place is not shown from the same side twice in a row: the subject moves to the other side of the picture
    if (prev && prev.world === s.world && prev.focus === s.focus && prev.framing === s.framing && !shares) {
      const other = ["left", "right", "center"].find((f) => f !== s.focus);
      if (other) { s.focus = other; sided++; }
    }
    if (!shares) takeSize = FRAMINGS[s.framing].size;
    if (s.move !== "static") {
      const zooms = ["push-in", "pull-out"], again = prev && (prev.move === s.move || (zooms.includes(prev.move) && zooms.includes(s.move)));
      if (again || moving >= Math.ceil(shots.length / 2)) { s.move = "static"; calmed++; } else moving++;
    }
  });
  // the ending is the payoff: the hero object, whole, held calmly
  const last = shots[shots.length - 1];
  if (last && shots.length > 2) {
    if (!last.purpose) last.purpose = "significance";
    if (hasHero) last.hero = true;
  }
  if (stepped) notes.push(`${stepped} shot(s) jumped too far in size from the one before, so their framing was brought closer.`);
  if (sided) notes.push(`${sided} shot(s) showed the same place from the same side as the one before, so the subject moved to the other side.`);
  if (reframed) notes.push(`${reframed} shot(s) repeated the composition before them, so their framing was changed.`);
  if (calmed) notes.push(`${calmed} camera move(s) repeated a neighbour's or crowded the film, so those shots stay still.`);
}
// How a person first shows up in a clip, and how the story gets to a new place. A person who is new to a place walks in
// along the floor from a side edge (sides alternate); one already there stays where they were. Close shots cannot show
// walking, so there the person is simply already in place.
function arrivals(takes) {
  const notes = [];
  let walks = 0, unlinked = 0;
  takes.forEach((t, i) => {
    const first = t.shots[0], prev = i ? takes[i - 1].shots[takes[i - 1].shots.length - 1] : null, same = prev && prev.world === first.world;
    first.entry = null;
    if (first.cast.length) {
      const there = same ? first.cast.filter((id) => prev.cast.includes(id)) : [], fresh = first.cast.filter((id) => !there.includes(id));
      if (!fresh.length) first.entry = { kind: "continues", who: there };
      else if (["closeup", "extreme", "ots"].includes(first.framing)) first.entry = { kind: "present", who: first.cast };
      else first.entry = { kind: "walk-in", side: walks++ % 2 ? "right" : "left", who: fresh };
    }
    if (prev && !same && !first.link) unlinked++;
  });
  if (unlinked) notes.push(`${unlinked} change(s) of place have no stated way of getting there, so they are plain cuts: add a link or let the character walk in.`);
  return notes;
}
// what the quiet-sound rules say about a shot's proposed effect, shown with the plan (the mix decides again)
function judge(s, sound) {
  if (!s.fx) return;
  const v = audio.vet(s.fx, s, sound);
  s.fx = { name: s.fx.name, at: s.fx.at, event: s.fx.event, use: v.use, why: v.why };
}

function validatePlan(raw, { script, seconds, opts = DEFAULTS, effects = [], moods = [], saved = [], style }) {
  const notes = [], ph = phrases(script);
  const cast = list(raw.cast).slice(0, LIMITS.cast).map((c, i) => {
    const keep = saved.find((s) => s.id === c.id); // a saved character comes back exactly as saved
    return keep ? { ...character(keep, i), saved: true } : character(c, i);
  });
  let worlds = list(raw.worlds).slice(0, LIMITS.environments).map(world);
  if (!worlds.length) worlds = [world({ name: "Main location", look: "a detailed place that fits the story" }, 0)];
  const hero = heroObject(raw.hero);
  const wps = clamp(ph.reduce((a, p) => a + p.words, 0) / Math.max(1, seconds), 2.2, 2.7);

  // every phrase exactly once and in order, whatever the planner answered
  let next = 0;
  const shots = [];
  for (const s of list(raw.shots).slice(0, LIMITS.shots)) {
    if (!s || typeof s !== "object") continue;
    const asked = list(s.p).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= ph.length);
    const upto = asked.length ? Math.max(...asked) : 0;
    const mine = upto > next ? ph.slice(next, upto) : [];
    next = Math.max(next, upto);
    if (asked.length && !mine.length) continue; // only repeats phrases already told
    shots.push({ raw: s, mine });
  }
  if (!shots.length) { for (const p of ph) shots.push({ raw: {}, mine: [p] }); next = ph.length; notes.push("The planner gave no usable shots, so one shot was made per phrase."); }
  if (next < ph.length) {
    notes.push(`${ph.length - next} phrase(s) had no shot; shots were added so no narration is lost.`);
    const last = shots[shots.length - 1].raw;
    for (const p of ph.slice(next)) shots.push({ raw: { world: last.world, cast: last.cast, framing: "medium" }, mine: [p] });
  }

  let prevWorld = worlds[0].id, drift = 0;
  const out = shots.map(({ raw: s, mine }, i) => {
    const text = mine.map((p) => p.text).join(" ");
    const need = text ? speechSeconds(text, wps) : 0;
    const seconds_ = r1(clamp(Math.max(need, text ? LIMITS.shot[0] : Number(s.s) || 1.8), LIMITS.shot[0], Math.max(LIMITS.shot[1], need)));
    const w = worlds.some((x) => x.id === s.world) ? s.world : prevWorld;
    prevWorld = w;
    const present = [...new Set(list(s.cast).filter((id) => cast.some((c) => c.id === id)))].slice(0, 3);
    const framing = FRAMINGS[s.framing] ? s.framing : "medium";
    const why = clean(s.why, 140);
    let move = MOVES[s.move] ? s.move : "static";
    if (move !== "static" && !why) { move = "static"; drift++; }
    const act = present.length ? acting(s.acting, seconds_) : null;
    const timeline = motionTimeline(s.t, act, seconds_);
    const fxRaw = s.fx && typeof s.fx === "object" ? s.fx : null;
    const fx = fxRaw && effects.includes(fxRaw.name) && clean(fxRaw.event, 120) && !(SWOOSHES.test(fxRaw.name) && /\b(cut|transition)\b/i.test(fxRaw.event))
      ? { name: fxRaw.name, at: r1(clamp(Number(fxRaw.at) || 0, 0, Math.max(0, seconds_ - 0.1))), event: clean(fxRaw.event, 120) } : null;
    const stress = clean(s.stress, 30).split(" ")[0] || "";
    return {
      id: "sh" + String(i + 1).padStart(2, "0"), take: clean(s.take, 12) || "t" + i, title: clean(s.title, 60) || clean(s.idea, 60) || `Shot ${i + 1}`,
      phrases: mine.map((p) => p.n), narration: text, seconds: seconds_, world: w, cast: present, hero: !!s.hero && !!hero, purpose: PURPOSES.includes(s.purpose) ? s.purpose : "",
      framing, focus: FOCUS[s.focus] ? s.focus : "center", move, why: move === "static" ? why : why, direction: clean(s.dir, 60), positions: clean(s.positions, 200),
      idea: clean(s.idea, 200), acting: act, timeline, ambient: clean(s.ambient, 140), light: clean(s.light, 120), fx, transition: "cut",
      stress: stress && text.toLowerCase().includes(stress.toLowerCase()) ? stress : "",
      look: clean(s.look, 120), moves: alive(s.moves, worlds.find((x) => x.id === w), opts.direction), gesture: gesture(s.gesture, present), marks: [],
      link: clean(s.link, 140), entry: null,
    };
  });
  if (drift) notes.push(`${drift} camera move(s) had no reason, so those shots stay still.`);
  notes.push(...gfx().planMarks(shots.map((x) => x.raw.marks), out, opts.direction));
  progression(out, notes, !!hero);
  for (const s of out) judge(s, opts.sound);

  // clips: shots that share a take stay together only when one generated clip can really give them all
  const takes = [];
  for (const s of out) {
    const t = takes[takes.length - 1], first = t && t.shots[0];
    // (the take's narration is one continuous voice, so a silent shot can only end a take)
    const fits = t && t.key === s.take && first.world === s.world && t.shots.length < opts.shotsPerClip && t.seconds + s.seconds <= LIMITS.clip && !!t.shots[t.shots.length - 1].narration &&
      FRAMINGS[s.framing].size >= FRAMINGS[first.framing].size && s.cast.every((c) => first.cast.includes(c)) && (!s.hero || first.hero) && MOVES[s.move] !== "model";
    if (fits) { t.shots.push(s); t.seconds = r1(t.seconds + s.seconds); }
    else takes.push({ key: s.take, shots: [s], seconds: s.seconds });
  }
  let at = 0;
  takes.forEach((t, i) => {
    t.id = "tk" + String(i + 1).padStart(2, "0");
    delete t.key;
    for (const s of t.shots) { s.take = t.id; s.start = r1(at); at += s.seconds; s.end = r1(at); }
  });
  notes.push(...arrivals(takes));
  const total = r1(at);
  if (Math.abs(total - seconds) > seconds * 0.15) notes.push(`The shots add up to about ${total} s, not ${seconds} s: the narration is ${ph.reduce((a, p) => a + p.words, 0)} words.`);
  const used = new Set(out.map((s) => s.world));
  const music = moods.includes(raw.music) || raw.music === "none" ? raw.music : moods.includes("cinematic") ? "cinematic" : "none";
  // a saved character was drawn in the house style, so a film that brings one back stays in that style
  const look = cast.some((c) => c.saved) ? "house" : styles.artStyle(style).id;
  return { format: FORMAT, direction: gfx().direction(opts.direction), style: look, cast, worlds: worlds.filter((w) => used.has(w.id)), hero, shots: out, takes, seconds: total, music, notes };
}

// a plan sent back by the page (it may have been edited there): every field is cleaned again before it is used
function sanitizePlan(p, sound) {
  if (!p || !Array.isArray(p.takes) || !p.takes.length) return null;
  const cast = list(p.cast).slice(0, LIMITS.cast).map(character), worlds = list(p.worlds).slice(0, LIMITS.environments).map(world), hero = heroObject(p.hero);
  if (!worlds.length) return null;
  const takes = p.takes.slice(0, LIMITS.shots).map((t, i) => {
    const shots = list(t.shots).slice(0, 3).map((s) => {
      const seconds = clamp(Number(s.seconds) || 2, 0.8, 12);
      const act = acting(s.acting, seconds), fx = s.fx && /^[\w-]{1,40}$/.test(s.fx.name || "") ? { name: s.fx.name, at: clamp(Number(s.fx.at) || 0, 0, seconds), event: clean(s.fx.event, 120) } : null;
      return {
        id: clean(s.id, 12), take: "", title: clean(s.title, 60), phrases: list(s.phrases).map(Number).filter(Number.isInteger).slice(0, 12), narration: clean(s.narration, 600), seconds: r1(seconds),
        world: worlds.some((w) => w.id === s.world) ? s.world : worlds[0].id, cast: list(s.cast).filter((id) => cast.some((c) => c.id === id)).slice(0, 3), hero: !!s.hero && !!hero, purpose: PURPOSES.includes(s.purpose) ? s.purpose : "",
        framing: FRAMINGS[s.framing] ? s.framing : "medium", focus: FOCUS[s.focus] ? s.focus : "center", move: MOVES[s.move] ? s.move : "static", why: clean(s.why, 140), direction: clean(s.direction, 60),
        positions: clean(s.positions, 200), idea: clean(s.idea, 200), acting: act, timeline: motionTimeline(s.timeline, act, seconds), ambient: clean(s.ambient, 140), light: clean(s.light, 120), fx,
        transition: "cut", stress: clean(s.stress, 30),
        look: clean(s.look, 120), moves: list(s.moves).map((x) => clean(x, 90)).filter(Boolean).slice(0, 2), gesture: gesture(s.gesture, list(s.cast)),
        marks: list(s.marks).slice(0, 3).map((m, k) => gfx().mark(m, k)).filter(Boolean),
        link: clean(s.link, 140), entry: null,
      };
    });
    return { id: /^tk\d{2,3}$/.test(t.id || "") ? t.id : "tk" + String(i + 1).padStart(2, "0"), shots };
  }).filter((t) => t.shots.length);
  arrivals(takes);
  for (const t of takes) for (const s of t.shots) judge(s, sound);
  let at = 0;
  for (const t of takes) { let own = 0; for (const s of t.shots) { s.take = t.id; s.start = r1(at); at += s.seconds; own += s.seconds; s.end = r1(at); } t.seconds = r1(own); }
  return { format: FORMAT, direction: gfx().direction(p.direction), style: styles.artStyle(p.style).id, cast, worlds, hero, takes, shots: takes.flatMap((t) => t.shots), seconds: r1(at), music: clean(p.music, 20), notes: list(p.notes).map((n) => clean(n, 200)).slice(0, 20) };
}

// ---------------- 3. what the models are told ----------------
const identity = (c) => [c.name, c.head && `${c.head} head`, c.hair && `hair: ${c.hair}`, c.body, c.clothes, c.colours, c.face, c.accessories].filter(Boolean).join(", ");
const worldLine = (w) => [w.name, w.look, w.materials, w.light && `light: ${w.light}`, w.colours].filter(Boolean).join(", ");
const heroLine = (h) => [h.name, h.shape, h.material, h.colour, h.details, h.condition, h.scale && `scale: ${h.scale}`].filter(Boolean).join(", ");

function referencePrompt(kind, item, extra = "", style) {
  const st = styles.artStyle(style);
  const change = clean(extra, 400) ? ` Change only this: ${clean(extra, 400)}.` : "";
  if (kind === "character") return `Character reference sheet of ONE original cartoon character, front view, three-quarter view and side view, full body, plain light-grey background, no text. ${st.character}. Character: ${identity(item)}.${item.expressions.length ? ` A row of head studies: ${item.expressions.join(", ")}.` : ""}${item.continuity ? ` Never changes: ${item.continuity}.` : ""}${change}`;
  if (kind === "world") return `Empty location plate, no people, no characters, vertical composition. ${st.world}. Location: ${worldLine(item)}.${item.continuity ? ` Keep: ${item.continuity}.` : ""} No text.${change}`;
  return `Object reference sheet of one object on a plain dark studio background, shown from ${item.angles.length ? item.angles.join(", ") : "the front, three-quarter and close detail"}, richly detailed, accurate materials and wear. Object: ${heroLine(item)}. No text, no labels.${change}`;
}

const takeOf = (plan, id) => plan.takes.find((t) => t.id === id);
const find = (items, id) => items.find((x) => x.id === id);
// the reference pictures one clip needs, in the order the picture model is told about them
function takeReferences(plan, take) {
  const first = take.shots[0], out = [];
  const w = find(plan.worlds, first.world);
  if (w && w.reference) out.push({ id: w.reference, what: `the location "${w.name}": keep its architecture, materials and light` });
  for (const id of first.cast) { const c = find(plan.cast, id); if (c && c.reference) out.push({ id: c.reference, what: `the character ${c.name}: the same head shape, face, outline, clothes and colours, drawn flat 2D` }); }
  if (first.hero && plan.hero && plan.hero.reference) out.push({ id: plan.hero.reference, what: `the object "${plan.hero.name}": the same shape, material, colour and details` });
  return out;
}
// where a person is in the opening frame, and how they got there
function entryLine(plan, take, s, who) {
  const e = s.entry, names = (e && e.who && e.who.length ? e.who : s.cast).map((id) => find(plan.cast, id)?.name).filter(Boolean).join(" and ") || who[0].name;
  if (e && e.kind === "walk-in") return `${names} stands on the floor close to the ${e.side} edge of the picture, entire body inside the frame, feet on the ground, about to walk into the room.`;
  if (e && e.kind === "continues") { const prev = plan.takes[plan.takes.indexOf(take) - 1], p = prev && prev.shots[prev.shots.length - 1]; return `${names} is exactly where they were in the previous shot${p && p.positions ? " (" + p.positions + ")" : ""}, same side of the picture, same size.`; }
  return `${names} is already in place, feet on the floor.`;
}
function framePrompt(plan, takeId) {
  const st = styles.artStyle(plan.style), take = takeOf(plan, takeId), s = take.shots[0], w = find(plan.worlds, s.world), refs = takeReferences(plan, take);
  const who = s.cast.map((id) => find(plan.cast, id)).filter(Boolean);
  const where = s.focus === "center" ? "in the centre" : "towards the " + s.focus.replace("bottom", "lower middle").replace("-", " ");
  return [
    ...refs.map((r, i) => `Image ${i + 1} is ${r.what}.`),
    `Create the opening frame of one shot, a single full-frame vertical picture. ${FRAMINGS[s.framing].label}; the subject sits ${where}.`,
    `${st.world}. Location: ${worldLine(w)}.`,
    who.length ? `${st.character}. ${who.map(identity).join(". ")}. ${st.flat ? styles.FLAT_BLEND : BLEND}.` : "No characters in this picture.",
    s.hero && plan.hero ? `The important object, clearly visible: ${heroLine(plan.hero)}.` : "",
    who.length ? `Exactly ${who.length === 1 ? "one figure: " + who[0].name + " appears once" : who.length + " figures, each appearing once"}; no copies, insets, bubbles or half figures at the edges, heads fully inside the picture. Standing or seated firmly on a real surface (floor, ground or chair) with a soft contact shadow, hands really touching what they hold, sized believably against the furniture and objects${s.hero && plan.hero ? ` and always the same size relative to the ${plan.hero.name}` : ""}.` : "",
    who.length ? `Scale: ${FRAMINGS[s.framing].scale}. Doors, chairs and tables are sized for an adult.` : "",
    who.length ? entryLine(plan, take, s, who) : "",
    `Integrate figures and objects into one lit scene: the same key light direction and colour as the location, the figures' cast shadows falling the same way, a soft warm or cool rim light on their edges from nearby light sources, the same depth of field and sharpness as the room. The figures stay flat 2D drawings with simple cel shading.`,
    s.gesture && who.length ? `${who[0].name} ${GESTURES[s.gesture.kind][1](s.gesture.target)}.` : "",
    s.look ? `The eye goes first to: ${s.look}.` : "",
    ["wide", "full"].includes(s.framing) ? "Layered depth: a soft out-of-focus foreground element at one edge, the subject in the middle, a detailed background far behind." : "",
    who.length ? "Feet on a floor or ground line in the lower half of the picture: nobody in the sky, on a window ledge or above the furniture unless the story puts them there." : "",
    s.positions ? `Positions: ${s.positions}.` : "", s.idea ? `The picture shows: ${s.idea}.` : "",
    s.acting && s.acting.start ? `Expression: ${s.acting.start}.` : "", s.light ? `Lighting: ${s.light}.` : "",
    "The bottom quarter holds only floor, table edge or soft background, because captions go there: no face, hands or important object in it. No text, no panels, no borders.",
  ].filter(Boolean).join(" ");
}
// what the video model is asked to do with that frame: motion, in time, and nothing that wanders
function videoPrompt(plan, takeId) {
  const take = takeOf(plan, takeId), first = take.shots[0], who = first.cast.map((id) => find(plan.cast, id)).filter(Boolean);
  const model = MOVES[first.move] === "model";
  const out = [`${FRAMINGS[first.framing].label}. Animate this exact picture: ${styles.artStyle(plan.style).id === "house" ? "flat 2D cartoon characters in a detailed 3D-looking world; both styles stay" : `flat 2D characters in the ${styles.artStyle(plan.style).name} look; the drawing style stays`} exactly as drawn.`];
  if (who.length) out.push(`On screen: ${who.map((c) => `${c.name} (${[c.clothes, c.colours].filter(Boolean).join(", ")})`).join("; ")}.`);
  const e = first.entry && who.length ? first.entry : null;
  if (e && e.kind === "walk-in") out.push(`First, ${(e.who || []).map((id) => find(plan.cast, id)?.name).filter(Boolean).join(" and ") || who[0].name} walks calmly in along the floor from the ${e.side} edge, a few natural steps${plan.hero && first.hero ? ` towards the ${plan.hero.name}` : ""}, then the timed action begins.`);
  else if (e && e.kind === "continues") out.push("Everyone is already in place from the previous shot: nobody appears, drops in or jumps.");
  let offset = 0;
  for (const s of take.shots) {
    const a = s.acting;
    const timed = s.timeline.map((x) => `${r1(offset + x.from)}-${r1(offset + x.to)} s: ${x.what}`).join("; ");
    if (a && a.intent) out.push(`Intention: ${a.intent}.`);
    if (timed) out.push(`Timed action: ${timed}.`);
    else out.push(`${r1(offset)}-${r1(offset + s.seconds)} s: ${s.idea || "the scene holds still, only the surroundings move"}.`);
    if (a && a.end) out.push(`Then hold still with ${a.end} for ${a.hold} s.`);
    if (s.gesture && who.length) out.push(`${who[0].name} ${GESTURES[s.gesture.kind][1](s.gesture.target)}.`);
    if (s.ambient) out.push(`Surroundings: ${s.ambient}.`);
    offset += s.seconds;
  }
  const moving = [...new Set(take.shots.flatMap((s) => s.moves || []))].slice(0, 2);
  if (moving.length) out.push(`The background is alive, with gentle real movement the whole clip: ${moving.join("; ")}. The rest of the background holds still.`);
  if (take.shots.some((s) => (s.marks || []).length)) out.push("The objects being explained stay in place and clearly visible.");
  if (first.hero && plan.hero) out.push(`The ${plan.hero.name} keeps exactly its shape, material and details.`);
  out.push(model ? `Camera: one smooth ${first.move} move${first.direction ? " " + first.direction : ""}, to ${first.why.replace(/\.$/, "")}.` : "Camera: completely still, locked off; no pan, zoom or drift.");
  if (who.length) out.push("Feet and objects stay planted where they are unless the timed action moves them: nothing floats or slides, sizes and proportions never change, no new figures or copies appear.");
  if (who.length) out.push("People move only by walking on the floor or by the timed action; they never jump, fly, fall in or appear suddenly.");
  // the closing rules and the list of things to avoid always survive the length limit
  const tail = `No one talks. No idle bouncing, swaying or repeated waving; every movement means something. Avoid: ${AVOID}.`, head = out.join(" ").slice(0, Math.max(0, 1899 - tail.length));
  return (head.length < out.join(" ").length ? head.replace(/\s+\S*$/, "") : head) + " " + tail;
}

// the plan as the Story page's scenes: one scene = one generated clip, its shots travel with it
function toScenes(plan) {
  return plan.takes.map((t, i) => {
    const first = t.shots[0], w = find(plan.worlds, first.world);
    return {
      title: first.title, prompt: videoPrompt(plan, t.id), seconds: Math.min(LIMITS.clip, Math.max(1, Math.ceil(t.seconds))),
      narration: t.shots.map((s) => s.narration).filter(Boolean).join(" "), key: i === 0 || t.shots.some((s) => s.hero), continues: false,
      sfx: [], transition: "cut", text: "", textStyle: "none", lines: [], scene: plan.worlds.indexOf(w) + 1, shot: FRAMINGS[first.framing].shot,
      from: first.positions, to: "", reaction: "", energy: "natural", takeId: t.id,
    };
  });
}
// what Intelligence keeps about a clip of this format
function formatData(plan, takeId, category) {
  const t = takeOf(plan, takeId);
  if (!t) return null;
  const f = t.shots[0], refs = (ids) => ids.filter(Boolean);
  return {
    storyCategory: clean(category, 40), take: t.id, shots: t.shots.length, shotType: f.framing, camera: f.move, cameraDirection: f.direction,
    motion: t.shots.reduce((a, s) => a + s.timeline.length, 0) > 3 ? "complex" : t.shots.some((s) => s.timeline.length) ? "simple" : "still",
    characterRefs: refs(f.cast.map((id) => find(plan.cast, id)?.reference)), environmentRef: find(plan.worlds, f.world)?.reference || null,
    heroRef: f.hero && plan.hero ? plan.hero.reference : null,
  };
}

module.exports = {
  FORMAT, PURPOSES, GESTURES, DEFAULTS, LIMITS, TOPICS, CATEGORIES, CHARACTER_STYLE, WORLD_STYLE, AVOID, FRAMINGS, MOVES, FOCUS, STATUS_LABEL,
  options, wordTarget, scriptPrompt, sourceRecords, sourceSummary, phrases, speechSeconds, planPrompt, validatePlan, sanitizePlan, motionTimeline,
  character, world, heroObject, referencePrompt, pickStyle: styles.pickStyle, artStyle: styles.artStyle, ART_STYLES: styles.STYLES, takeReferences, framePrompt, videoPrompt, toScenes, formatData,
};
