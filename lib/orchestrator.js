// The Orchestrator: one AI brain that plans the whole production from the idea or script, the way a director, editor,
// sound designer and motion designer would together. It runs as Story's planner (/api/plan) and adds the post-production
// plan on top of the scenes: a better title and hook, the transition into every shot, on-screen titles and captions,
// several timed sound effects per scene, the music mood and the ambience. The Director (lib/director.js) then picks the
// video model, length and resolution for each scene within the budget, and the stitcher carries the edit out.
// Everything the brain says is checked here against what the app can really do, so a bad answer can't break a render.

// transitions the stitcher can make (ffmpeg xfade), with how long each one takes
const TRANSITIONS = {
  cut: { xfade: "fade", d: 0.04, help: "a straight cut (the default, most cuts)" },
  fade: { xfade: "fade", d: 0.4, help: "a soft cross-fade, calm moments" },
  dissolve: { xfade: "dissolve", d: 0.6, help: "a slow dissolve, time passing, memories" },
  whip: { xfade: "smoothleft", d: 0.3, help: "a fast whip pan, energy, a change of place" },
  // directional whips: the camera swings the way the name says (whip_right: the picture streaks to the left), with a motion blur over the swing (lib/stitch.js)
  whip_right: { xfade: "smoothleft", d: 0.33, blur: { angle: 0, radius: 26 }, help: "a whip pan to the right, between two shots that move right" },
  whip_left: { xfade: "smoothright", d: 0.33, blur: { angle: 0, radius: 26 }, help: "a whip pan to the left" },
  whip_up: { xfade: "smoothdown", d: 0.33, blur: { angle: 90, radius: 26 }, help: "a whip tilt up, after a crane or tilt up" },
  whip_down: { xfade: "smoothup", d: 0.33, blur: { angle: 90, radius: 26 }, help: "a whip tilt down" },
  zoom: { xfade: "zoomin", d: 0.45, help: "a punch-in zoom, into a detail or a realisation" },
  flash: { xfade: "fadewhite", d: 0.3, help: "a white flash, a shock, a memory, a camera flash" },
  dip: { xfade: "fadeblack", d: 0.6, help: "a dip to black, the end of a chapter, a big time jump" },
  glitch: { xfade: "pixelize", d: 0.35, help: "a digital glitch, tech, a twist, brain rot" },
};
const TEXT_STYLES = ["none", "title", "caption"];
const AT = ["cut", "mid", "end"];

// the post-production section added to the planner's instructions
// (kept short on purpose: this model bills about one token per 1.2 characters, so every word here is paid on each plan)
function brief({ effects, moods, ambiences }) {
  return [
    "You are also the ORCHESTRATOR: editor, sound designer and motion designer. The finished video must feel made by a top short-form studio.",
    "HOOK: a punchy title (max 6 words); scene 1 is the most intriguing image or moment of the story.",
    "EDIT \"tr\" (how we arrive in the scene): " + Object.entries(TRANSITIONS).map(([k, v]) => `${k} (${v.help.replace(/^an? /, "")})`).join(", ") +
      ". Mostly cuts; special ones only for real moments (max 1 in 4), never twice in a row; scene 1 is cut. Never fade or dissolve between different places or people (use cut, or dip for a big time jump).",
    "TEXT \"ts\" title|caption with \"tx\" (max 5 words on screen): a title once for the hook or a chapter ('TEN MINUTES LATER'), captions only to stress a key word or number at a big moment. Most scenes have none; never repeat the narration.",
    "SOUND \"fx\": 0-1 effect per scene, only where a sound really helps the moment (they are added to the finished film, never to single shots), each \"name\" (on the cut) or \"name@mid\" / \"name@end\" (just before the next cut). Names: " + effects.join(", ") +
      " (riser, tension-riser, reverse-cymbal and drum-roll build up and end on their moment; boom, braam, impact and bass-drop hit on reveals; whoosh, swoosh and swipe on moves and text; pop, ding and notification on things appearing). Real sounds exactly where the action makes them. Most scenes have none; never the same effect in two scenes in a row.",
    `MUSIC: "music" ${moods.join("|")}|none, chosen from the story's vibe and mood: suspense (tension, mystery, horror), cinematic (drama, big emotion), epic (action, triumph), chill (warm, everyday, romance), lofi (calm, nostalgia, rain, late night), upbeat (energy, products, success), funny (comedy, memes). Films have music: "none" only when the script asks for silence. AMBIENCE: "amb" ${ambiences.join("|")}|none, the sound of the main place.`,
  ].join("\n");
}

// the compact JSON the brain answers with: short keys, and anything at its default left out (it is billed per token)
const SHAPE = '{"title":"...","idea":"what the story is really about","look":"<look id>","len":38,"vo":"<none|pov|narrator>","narrator":"neutral","cast":[{"n":"Mira","g":"female","a":"30","vs":"warm, quiet","rl":"Dev\'s older sister, hurt but hopeful"}],"bible":"...","ds":{"sh":"a smiling face with two curved eyes and a wide arc mouth","co":"deep indigo blue on cream","or":"upright, facing the viewer","sz":"palm-width on a shirt chest","po":"centred on the chest","dt":"thick uneven ink edges"},"bt":[{"pu":"hook","ev":"what visibly happens","mo":"why the character does it","ac":"what they physically do","cs":["the stool catches his sandal","his hip knocks the table","the inked block slides to the edge","it falls face down onto the cream cloth","a blue mark spreads"],"ob":"key prop","in":"what the audience learns","em":"curious to delighted","fr":"how it follows the last beat","nx":"what it sets up","dp":[],"vi":"what the camera must show for the audience to see it happen","op":0,"cm":0,"ch":[{"it":"cloth","b":"plain cream cloth","a":"cloth with a blue inked mark"}]}],"music":"<mood>","amb":"night","sc":[{"sn":1,"b":1,"bs":[],"st":"establishing","h":"shot title","p":"prompt","s":7,"a":"Mira stands at the door, bag in hand","z":"Mira sits across from Dev","v":"narration","k":1,"tr":"fade","ts":"title","tx":"THE RULE","fx":["footsteps-wood@mid","riser@end"],"dl":[{"w":"Mira","t":"You came back.","e":"surprised","f":"eyes widening","b":"stops mid-step"}],"rx":"Dev looks down and grips the cup"},{"sn":1,"st":"closeup","h":"...","p":"...","s":4,"c":1}]}' +
  ". Keys: idea, ds the one printed or visible DESIGN the story is about, described once and reused unchanged (sh shape, co colour, or orientation, sz size, po position on the object, dt distinctive details; omit when the story has no such design), bt = the story beats in order (pu hook|situation|goal|incident|discovery|turn|experiment|production|escalation|payoff|resolution (incident = the accident itself; discovery = noticing and inspecting what it made; turn = deciding to use it; experiment = the first deliberate try; production = making many; payoff = the finished result shown), ev the visible event, mo the character's motivation, ac their action, cs for an incident, discovery or experiment the 3 to 6 PHYSICAL STEPS in order from cause to visible result (what touches what), ob the prop that matters, in what the audience learns, em the emotional change, fr how it follows the previous beat, nx what it sets up, dp the beat numbers that must have been SHOWN before this one can happen (its causes; [] for the first), vi the visual evidence: what the camera must show for this event to count, op 1 only for an optional beat the story could lose without breaking (leave 0 for any beat in the chain of cause and effect), cm 1 only if this beat can be told inside the same shot as a neighbouring beat, fb 1 only for a deliberate flashback or flash-forward, ch objects that change in this beat: it item, b before, a after), len total seconds, vo none|pov|narrator, cast (n name, g female|male, a age, vs voice style, rl relationship), sc is the list of SHOTS: sn scene number, b the beat number this shot tells, bs other beat numbers this same shot also tells (only beats marked cm), st shot type, h title, p prompt, s seconds, a where bodies are when it starts, z where they are when it ends, v narration, dl dialogue lines (w speaker, t exact words, e emotion in the voice, f facial expression, b body language), rx what the listener does, k 1 = key shot, c 1 = continues the previous shot without a cut. Leave out v, dl, rx, k, c, tr (cut), ts, tx and fx when they are not used.";

// a compact answer becomes the full plan the app uses (a full-shape answer passes through)
function expand(plan) {
  if (!Array.isArray(plan.sc)) return plan;
  return {
    title: plan.title, idea: plan.idea, look: plan.look, len: plan.len, voiceover: plan.vo, narrator: plan.narrator,
    characters: (Array.isArray(plan.cast) ? plan.cast : []).map((c) => ({ name: c.n || c.name, gender: c.g || c.gender, age: c.a || c.age, voiceStyle: c.vs || c.voiceStyle, relationship: c.rl || c.relationship })), bible: plan.bible, sound: { music: plan.music, ambience: plan.amb },
    beats: plan.bt, design: plan.ds,
    scenes: plan.sc.map((x) => ({
      ...(x.b ? { beat: Number(x.b) || undefined } : {}), ...(Array.isArray(x.bs) && x.bs.length ? { also: x.bs.map(Number).filter((n) => n >= 1) } : {}), ...(x.sn ? { scene: x.sn } : {}), ...(x.st ? { shot: x.st } : {}), ...(x.a ? { from: x.a } : {}), ...(x.z ? { to: x.z } : {}), ...(x.rx ? { reaction: x.rx } : {}),
      title: x.h || "", prompt: x.p || "", seconds: x.s, narration: x.v || "", key: !!x.k, continues: !!x.c,
      transition: x.tr || "cut", textStyle: x.ts || "none", text: x.tx || "",
      lines: (Array.isArray(x.dl) ? x.dl : []).map((l) => ({ who: l.w || l.who, text: l.t || l.text, feel: l.e || l.feel, face: l.f || l.face, body: l.b || l.body })),
      sfx: (Array.isArray(x.fx) ? x.fx : []).map((e) => { const [fx, at] = String(e).split("@"); return { fx: fx.trim(), at: (at || "cut").trim() }; }),
    })),
  };
}

// clean one plan: everything unknown becomes a safe default
function validate(plan, { effects, moods, ambiences }) {
  const s = plan.sound || {};
  plan.sound = { music: moods.includes(s.music) ? s.music : "none", ambience: ambiences.includes(s.ambience) ? s.ambience : "none" };
  plan.title = String(plan.title || "").replace(/\s+/g, " ").trim().slice(0, 60);
  let prev = "", lastFx = "";
  plan.scenes.forEach((sc, i) => {
    let tr = TRANSITIONS[sc.transition] ? sc.transition : "cut";
    if (i === 0) tr = "cut"; // the film opens on a picture, not on black
    // a cross-fade between two different places or people reads as a ghosted double exposure: only within one scene
    if ((tr === "fade" || tr === "dissolve") && !sc.continues) tr = "cut";
    if (tr !== "cut" && tr === prev) tr = "cut"; // never the same special transition twice in a row
    sc.transition = prev = tr;
    sc.textStyle = TEXT_STYLES.includes(sc.textStyle) ? sc.textStyle : "none";
    sc.text = sc.textStyle === "none" ? "" : String(sc.text || "").replace(/\s+/g, " ").trim().split(" ").slice(0, 6).join(" ").slice(0, 40);
    if (!sc.text) sc.textStyle = "none";
    // sfx: a list of {fx, at}; an old plan's single name still works
    const raw = Array.isArray(sc.sfx) ? sc.sfx : sc.sfx && sc.sfx !== "none" ? [{ fx: sc.sfx, at: "cut" }] : [];
    sc.sfx = raw.map((e) => (typeof e === "string" ? { fx: e, at: "cut" } : e)).filter((e) => e && effects.includes(e.fx))
      .map((e) => ({ fx: e.fx, at: AT.includes(e.at) ? e.at : "cut" })).slice(0, 1);
    if (sc.sfx[0] && sc.sfx[0].fx === lastFx) sc.sfx = []; // the same effect twice in a row is noise
    if (sc.sfx[0]) lastFx = sc.sfx[0].fx;
  });
  return plan;
}

// The music a film gets. The planner's pick stands; when it picked nothing, the mood is read from the story's own words.
const MOOD_WORDS = {
  funny: /funny|comedy|comic|meme|brain ?rot|prank|silly|laugh|joke/g,
  suspense: /myster|horror|ghost|murder|secret|scream|dark|fear|scared|police|stranger|thriller|missing|knock/g,
  epic: /battle|\bwar\b|fight|chase|warrior|victory|dragon|\brace\b|explo/g,
  chill: /love|wedding|family|home|mother|father|friend|romance|village|garden|tea\b/g,
  lofi: /lofi|lo-fi|rain|study|midnight|nostalg|memory|memories|quiet night/g,
  upbeat: /product|launch|workout|gym|dance|party|success|business|brand|celebrat/g,
};
const NO_MUSIC = /\b(no|without)( any)?( background)? music\b/i;
function score(plan, script, moods) {
  if (NO_MUSIC.test(String(script || ""))) return "none";
  const picked = plan.sound && plan.sound.music;
  if (moods.includes(picked)) return picked;
  const text = [script, plan.idea, plan.title].join(" ").toLowerCase();
  const best = Object.entries(MOOD_WORDS).map(([m, re]) => [m, (text.match(re) || []).length])
    .filter(([m, n]) => n && moods.includes(m)).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : moods.includes("cinematic") ? "cinematic" : "none";
}

// where each effect lands in the finished video, from the scene starts and lengths
function cueTimes(sfxPerScene, starts, durs) {
  const out = [];
  (sfxPerScene || []).forEach((list, i) => {
    if (starts[i] == null) return;
    const arr = Array.isArray(list) ? list : list && list !== "none" ? [{ fx: list, at: "cut" }] : [];
    arr.forEach((e, k) => {
      const fx = typeof e === "string" ? e : e && e.fx, at = (e && e.at) || "cut", d = durs[i] || 0;
      if (!fx || fx === "none") return;
      const t = at === "mid" ? starts[i] + d * 0.5 : at === "end" ? starts[i] + Math.max(0, d - 0.35) : starts[i];
      out.push({ fx, t, take: i * 2 + k });
    });
  });
  return out;
}

// Single clip: the Orchestrator turns the idea + the chosen Look + the character + the camera choice into ONE finished
// prompt for the video model, in the background, instead of gluing long generic rule blocks onto the idea.
const COMPOSE_SYS = [
  "You are the ORCHESTRATOR of an AI video studio: director, cinematographer and prompt engineer. Turn the user's idea into ONE prompt for an AI text-to-video model that gives the best possible single shot.",
  "KEEP: exactly what the idea says happens: the same subject, people, action, setting, objects and any quoted words. Never change the story, never add characters, never drop a detail the user gave.",
  "LOOK: the request gives the visual style. Weave it in as concrete visual language for THIS shot: medium (live action, 3D animation, anime...), lighting and time of day, 2-3 named colours, lens and depth of field, texture and grain, quality of motion. Condense it; never paste it whole, never name the style's brand or source.",
  "CHARACTER: if a main character is given, describe them with those exact words.",
  "CAMERA: if the request says FIXED, the camera holds one fixed angle (the action and the surroundings still move). If it says MOVING, give one smooth, motivated camera move that follows the action.",
  "PEOPLE: everyone looks good and natural, true to their ethnicity and age (children cute and age-appropriate).",
  "MOTION (most important): write a COMPLETE ACTION that fills the whole clip, never a pose: 1) the subject, 2) where they start, 3) the primary action step by step, 4) secondary movement (hands, hair, clothes, objects), 5) the surroundings moving, 6) the camera, 7) how it ends, 8) continuity (same face, clothes and objects first to last frame, no morphing or flicker). Whole-body movement, natural speed, real physics; never only blinking or a small head turn. One continuous full-frame shot; no on-screen text, captions or logos unless the idea asks for words on screen.",
  "FORMAT: 100 to 160 words, present tense, plain sentences, no headings, no lists, no quotes around it. Output ONLY the prompt.",
].join("\n");
function composeRequest({ idea, look, character, camera, aspect, seconds, narrate }) {
  return [`IDEA: ${idea}`, look ? `LOOK: ${look}` : "LOOK: none chosen; pick what suits the idea.", character ? `MAIN CHARACTER: ${character}` : "",
    `CAMERA: ${camera === "look" ? "MOVING" : "FIXED"}`, `FRAME: ${aspect || "9:16"}${seconds ? `, ${seconds} seconds` : ""}`,
    // a model with no sound: the clip gets a voiceover afterwards, so write its line too
    narrate ? `NARRATION: this video model makes no sound. After the prompt, add a last line starting "NARRATION:" with one natural voiceover sentence for the clip (at most ${Math.max(6, Math.round((seconds || 6) * 2.2))} words), in the idea's language.` : ""].filter(Boolean).join("\n");
}
// the composer's answer: the prompt, and the narration line when one was asked for
function splitComposed(text) {
  const m = String(text || "").match(/\n?\s*NARRATION:\s*([\s\S]+)$/i);
  return { prompt: (m ? text.slice(0, m.index) : String(text || "")).replace(/^\s*PROMPT:\s*/i, "").trim(), narration: m ? m[1].replace(/^["'\s]+|["'\s]+$/g, "").trim().slice(0, 300) : "" };
}

const NARRATOR_VOICES = {
  "hexgrad/kokoro-82m": { female: "af_heart", male: "am_michael" },
  "elevenlabs/eleven-turbo-v2.5": { female: "sarah", male: "george" },
  "elevenlabs/eleven-v3": { female: "sarah", male: "george" },
};
const narratorGender = (g) => (g === "female" || g === "male" ? g : "neutral");
const voiceFor = (gender, ttsModel) => (NARRATOR_VOICES[ttsModel] || {})[narratorGender(gender)] || null; // null = keep the user's voice

module.exports = { NARRATOR_VOICES, narratorGender, voiceFor, TRANSITIONS, TEXT_STYLES, brief, SHAPE, expand, validate, score, cueTimes, COMPOSE_SYS, composeRequest, splitComposed };
