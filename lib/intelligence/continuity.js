// The scene graph and continuity: what each scene is, what state it starts and ends in, and what carries from one shot
// into the next of the SAME scene (never across a change of scene): time, weather, place, held objects, posture and
// changed clothing. Also the story-logic and continuity questions. Rules over the plan's own words (English, Hindi and
// Hinglish), no AI call and no translation; the plan is only read, never changed. It only knows what the plan says, so
// it stays quiet rather than guess.
const motion = require("./motion-director");
const actions = require("./actions");
const { SHOT_TYPES, speakersOf } = require("../shots");
const { HINDI } = require("../hinglish");

// Hinglish words for the things tracked here (the Devanagari ones are in lib/hinglish.js), read as their English name in
// a copy used only for matching
const LEXICON = {
  dawn: "", morning: "subah savera", afternoon: "dopahar dopahari", evening: "shaam", night: "raat",
  rain: "baarish barish barsaat", snow: "barf", fog: "kohra dhundh", storm: "toofan tufaan aandhi",
  kitchen: "rasoi", garden: "bagicha bagiche", home: "ghar", room: "kamra kamre", market: "bazaar bazar", school: "", rooftop: "chhat", temple: "mandir",
  book: "kitab kitaab", letter: "chitthi chithi", key: "chabi chaabi", umbrella: "chhata chhatri", phone: "", bag: "thaila", cup: "pyala", glass: "gilas", flowers: "phool",
  saree: "sari saari", kurta: "", shirt: "kameez", dupatta: "", jacket: "", dress: "",
  red: "laal lal", blue: "neela neeli nila nili", green: "hara hari", yellow: "peela peeli pila pili", black: "kaala kaali kala kali", white: "safed", pink: "gulabi",
};
const WORDS = new Map();
for (const table of [LEXICON, HINDI.words]) for (const [en, list] of Object.entries(table)) for (const w of list.split(" ")) if (w) WORDS.set(actions.flatten(w), en);
const lex = (s) => actions.flatten(s).replace(/[\p{L}\p{M}]+/gu, (w) => WORDS.get(w.toLowerCase()) || w);

const TIMES = [["dawn", /\b(dawn|sunrise|first light)\b/i], ["morning", /\bmorning\b/i], ["afternoon", /\b(noon|midday|afternoon)\b/i], ["sunset", /\b(sunset|golden hour|dusk|twilight)\b/i], ["evening", /\bevening\b/i], ["night", /\b(night|midnight|moonlit|moonlight)\b/i]];
const WEATHER = [["rain", /\brain(s|y|ing|fall)?\b/i], ["snow", /\bsnow(y|ing|fall)?\b/i], ["fog", /\b(fog(gy)?|mist(y)?)\b/i], ["storm", /\bstorm(y)?\b|\bthunder\b/i]];
const PLACE = "(?:room|kitchen|bedroom|office|street|market|house|home|garden|park|station|school|classroom|shop|cafe|café|temple|beach|forest|field|rooftop|balcony|hallway|corridor|car|bus|train|village|city|courtyard|hospital|library|restaurant|bridge|river|mountain|studio|gym|stage)";
const PLACES = new RegExp("\\b(?:in|inside|at|on|outside|through|into)\\s+((?:the|a|an|her|his|their)\\s+(?:[a-z'-]+\\s+){0,3}?" + PLACE + ")\\b", "i");
const PLACE_AFTER = new RegExp(`\\b(kitchen|garden|home|room|market|school|rooftop|temple)\\s+(?:${HINDI.at}|mein|me|par)(?![\\p{L}\\p{M}])`, "iu");
const THINGS = "cup|glass|phone|letter|book|bag|key|keys|box|bottle|umbrella|lamp|photo|photograph|envelope|ball|flower|flowers|bouquet|ring|knife|plate|pen|notebook|laptop|torch|lantern|toy|doll|gift|parcel|suitcase";
const TAKE = new RegExp("\\b(picks? up|picking up|grabs?|takes?|lifts?|is holding|holds|holding|carries|carrying)\\s+(?:the|a|an|his|her|their)\\s+((?:[a-z-]+\\s){0,2}?(?:" + THINGS + "))\\b", "i");
const DROP = new RegExp("\\b(puts? down|places?|sets? down|drops?|hands? over|throws?|gives? away|releases?)\\s+(?:the|a|an|his|her|their)\\s+(?:[a-z-]+\\s){0,2}?(" + THINGS + ")\\b", "i");
// in Hindi and Hinglish the object comes before the verb
const TAKE_AFTER = new RegExp("\\b(" + THINGS + ")\\s+(?:[\\p{L}\\p{M}]+\\s+){0,2}?(utha\\w*|pakad\\w*|" + HINDI.take + ")", "iu");
const DROP_AFTER = new RegExp("\\b(" + THINGS + ")\\s+(?:[\\p{L}\\p{M}]+\\s+){0,2}?(rakh\\s*(?:det|diy|d[ei])\\w*|phe[n]?k\\w*|" + HINDI.drop + ")", "iu");
const GARMENT = "saree|shirt|t-shirt|kurta|dress|jacket|suit|jeans|hoodie|coat|lehenga|uniform|sweater|dupatta|scarf|hat|cap|trousers|pants|skirt|sherwani|salwar|blouse|shawl|gown|apron|vest";
const WEARS = new RegExp("\\b(?:wearing|wears?|dressed in|in|puts? on|changes? into|changed into|takes? off)\\s+(?:a |an |the |his |her |their )?((?:[a-z-]+\\s+){0,3}?(?:" + GARMENT + "))\\b", "i");
const CHANGE = new RegExp("\\b(puts? on|changes? into|changed into|takes? off|now (wearing|dressed))\\b|\\bpehen\\s*(let|liy)\\w*|\\butaar\\w*|" + HINDI.change, "i");
const OFF = new RegExp("\\btakes? off\\b|utaar|" + HINDI.off, "i");
const COLOURS = /\b(red|blue|green|yellow|black|white|pink|purple|orange|brown|grey|gray|maroon|golden|silver|cream|beige|teal|navy)\b/i;
// words that say a change is meant: time has passed, or the story moves on
const MEANT = new RegExp("\\b(later|next (day|morning|evening|night)|hours? (later|pass\\w*)|time passes|days? (later|pass\\w*)|years? (ago|later)|flashback|meanwhile|by (morning|evening|night)|as (the )?(night|evening) falls|(night|evening) falls|(rain|storm|snow) (begins|starts|stops|clears|arrives))\\b|\\b(baad (mein|me)|agle din|raat ho (gayi|jati)|shaam ho (gayi|jati))\\b|" + HINDI.meant, "i");
const MOVES = /\b(walks?|runs?|steps?|goes|moves?|enters?|leaves?|arrives?|returns?|rushes|heads?|drives?|rides?|travels?|climbs?|crosses)\b[^.;]{0,30}\b(in|into|inside|out|outside|to|onto|through|from)\b|\b(later|next|meanwhile|arrives?|enters?)\b/i;
const ORIENT = /\b(facing [^,.;]{2,40}|(with )?(his|her|their) back to [^,.;]{2,30}|in profile|looking (at|towards?|out of?|away from) [^,.;]{2,30})/i;
const ANGLE = [["low angle", /\blow[- ]angle\b/i], ["high angle", /\bhigh[- ]angle\b/i], ["overhead", /\b(overhead|top[- ]down|bird'?s[- ]eye)\b/i], ["over the shoulder", /\bover[- ]the[- ]shoulder\b/i], ["point of view", /\b(point[- ]of[- ]view|pov)\b/i]];
const LIGHT = /[^.;]*\b(light|lit|lamp|sun|glow|neon|shadows?|backlit|moonlight)\b[^.;]*/i;
const MOOD = /\b(calm|tense|quiet|eerie|warm|cold|gloomy|joyful|festive|lonely|peaceful|ominous|romantic|melanchol\w*|hopeful|chaotic|serene)\b/gi;
const COMPOSE = /[^.;]*\b(foreground|background|centre|center|rule of thirds|framed|silhouette|depth of field|symmetr)\w*[^.;]*/i;
const PURPOSE = { establishing: "show the place and who is where", wide: "show the whole action", two: "show the two people together", medium: "follow the action", ots: "a reply, seen past the listener", closeup: "show the face and its feeling",
  extreme: "stress one detail", pov: "show what the character sees", tracking: "travel with the moving subject", pushin: "a realisation", reaction: "the listener's response", insert: "show an object or clue" };

const clean = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const find = (list, t) => { const l = lex(t); return (list.find(([, re]) => re.test(l)) || [null])[0]; };
const text = (s) => `${s.prompt || ""} ${s.from || ""} ${s.to || ""}`;
const esc = (n) => String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const namesIn = (t, cast) => { const f = actions.flatten(t); return cast.filter((n) => new RegExp("(^|[^\\p{L}\\p{M}])" + esc(actions.flatten(n)) + "($|[^\\p{L}\\p{M}])", "iu").test(f)); };
const sceneNo = (s, i) => Number(s.scene) || i + 1;
const SENTENCE = new RegExp(`(?<=[.!?;${HINDI.stop}])\\s+`), BIBLE = new RegExp(`(?<=[.${HINDI.stop}])\\s+`);
const sentences = (p) => String(p || "").split(SENTENCE).filter(Boolean);
// the one person a sentence is about: the only one named in it, or the story's only character
const subjectOf = (sentence, cast) => { const here = namesIn(sentence, cast); return here.length === 1 ? here[0] : cast.length === 1 ? cast[0] : null; };
const placeIn = (t) => { const en = (String(t).match(PLACES) || [])[1]; if (en) return en; const m = lex(t).match(PLACE_AFTER); return m ? "the " + m[1].toLowerCase() : null; };
const placeWord = (p) => { const w = String(p || "").toLowerCase().split(" ").pop(); return w === "house" ? "home" : w; };

function takeDrop(sentence) {
  const l = lex(sentence);
  const d = l.match(DROP) || null, da = d ? null : l.match(DROP_AFTER);
  const drop = d ? d[2].toLowerCase() : da ? da[1].toLowerCase() : null;
  const t = drop ? null : l.match(TAKE), ta = drop || t ? null : l.match(TAKE_AFTER);
  return { drop, take: t ? t[2].toLowerCase() : ta ? ta[1].toLowerCase() : null };
}

// who is holding what after a shot. Only counted when one named person is in the sentence, or the story has one person.
function hands(state, shot, cast) {
  for (const sentence of sentences(shot.prompt)) {
    const here = namesIn(sentence, cast), who = here[0] || (cast.length === 1 ? cast[0] : null), { take, drop } = takeDrop(sentence);
    if (drop) for (const [n, thing] of Object.entries(state)) if (thing.split(" ").pop() === drop && (!here.length || here.includes(n))) delete state[n];
    if (take && who) state[who] = take;
  }
  return state;
}

// what a piece of text does to someone's posture, in the order said
function postureIn(sentence) {
  const found = actions.ids(sentence), out = [];
  if (found.includes("stand-up")) out.push("rises");
  if (found.includes("sit-down") || /\b(seated|sitting)\b/i.test(sentence)) out.push("sits");
  if (found.includes("walk") || found.includes("run")) out.push("travels");
  if (/\bstanding\b/i.test(sentence) && !out.length) out.push("stands");
  return out;
}
function posture(state, shot, cast) {
  for (const sentence of [...sentences(shot.prompt), ...sentences(shot.to)]) {
    const who = subjectOf(sentence, cast), p = postureIn(sentence);
    if (who && p.length) state[who] = p.includes("sits") ? "sitting" : "standing";
  }
  return state;
}

// clothing named for someone: { who, garment, noun, colour, changed, off, sentence }
function clothingIn(shot, cast) {
  const out = [];
  for (const sentence of [...sentences(shot.prompt), ...sentences(shot.from), ...sentences(shot.to)]) {
    const l = lex(sentence), m = l.match(WEARS), who = subjectOf(sentence, cast);
    if (!m || !who) continue;
    const garment = m[1].toLowerCase().trim();
    out.push({ who, garment, noun: garment.split(" ").pop(), colour: ((garment.match(COLOURS) || [])[1] || "").toLowerCase() || null,
      changed: CHANGE.test(sentence) || CHANGE.test(actions.flatten(sentence)) || MEANT.test(sentence), off: OFF.test(sentence), sentence: clean(sentence, 160) });
  }
  return out;
}
const bibleSentences = (plan) => String(plan.bible || "").split(BIBLE).filter(Boolean);
function bibleClothes(plan, cast) {
  const out = {};
  for (const s of bibleSentences(plan)) { const m = lex(s).match(WEARS), who = namesIn(s, cast); if (m && who.length === 1 && !out[who[0]]) out[who[0]] = m[1].toLowerCase().trim(); }
  return out;
}

// the continuity sentence for a shot, from the shots before it in the same scene
function carry(previous, shot, cast = []) {
  const n = sceneNo(shot, previous.length), same = previous.filter((p, i) => sceneNo(p, i) === n);
  if (!same.length) return { note: "", state: null };
  const before = same.map(text).join(" "), own = text(shot);
  const state = { timeOfDay: null, weather: null, holding: {}, posture: {}, wearing: {}, end: clean(same[same.length - 1].to) };
  for (const p of same) {
    state.timeOfDay = find(TIMES, text(p)) || state.timeOfDay; state.weather = find(WEATHER, text(p)) || state.weather;
    hands(state.holding, p, cast); posture(state.posture, p, cast);
    for (const c of clothingIn(p, cast)) if (c.changed) { if (c.off) delete state.wearing[c.who]; else state.wearing[c.who] = c.garment; }
  }
  const parts = [], meant = MEANT.test(own);
  const present = (who) => cast.length === 1 || namesIn(own, [who]).length > 0;
  if (state.timeOfDay && !find(TIMES, own) && !meant) parts.push(`still ${state.timeOfDay}`);
  if (state.weather && !find(WEATHER, own) && !meant) parts.push(`the same ${state.weather}`);
  for (const [who, thing] of Object.entries(state.holding)) {
    const word = thing.split(" ").pop();
    // only for someone in this shot, and only when this shot doesn't already deal with the thing
    if (present(who) && !new RegExp("\\b" + word + "\\b", "i").test(lex(own))) parts.push(`${who} still has the ${thing}`);
  }
  // only when this shot says nothing about getting up, sitting or moving
  for (const [who, how] of Object.entries(state.posture)) if (how === "sitting" && present(who) && !meant && !postureIn(own).length) parts.push(`${who} is still sitting`);
  for (const [who, garment] of Object.entries(state.wearing)) if (present(who) && !clothingIn(shot, cast).some((c) => c.who === who)) parts.push(`${who} is still wearing the ${garment}`);
  const place = placeIn(before);
  if (place && !placeIn(own) && !meant) parts.push(`the same place (${place.replace(/^(a|an) /i, "the ")})`);
  return { note: parts.length ? `Continuity from the previous shot: ${parts.join("; ")}.` : "", state };
}

// every shot knows its scene, who is in it and how they stand, and what is just before and after it. Dialogue and
// narration are copied exactly as written.
function sceneGraph(plan) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [], cast = (plan.characters || []).map((c) => c.name).filter(Boolean);
  const bible = bibleSentences(plan), dressed = bibleClothes(plan, cast);
  const scenes = [], rows = [], holding = {}, stance = {}, wearing = {};
  shots.forEach((s, i) => {
    const no = sceneNo(s, i);
    let sc = scenes.find((x) => x.number === no);
    const newScene = !sc;
    if (!sc) {
      const prev = scenes[scenes.length - 1];
      sc = { id: "scene-" + no, number: no, shots: [], location: null, timeOfDay: null, weather: null, lighting: "", atmosphere: [], characters: [], positions: {}, orientation: {}, appearance: {}, wardrobe: {}, props: [], objects: {},
        objective: clean(s.title, 80), purpose: PURPOSE[s.shot] || "carry the story forward", emotion: [], actions: [], progression: [], dialogue: [], narration: [], transitions: [], startState: clean(s.from), endState: "", dependsOn: s.continues && prev ? [prev.id] : [] };
      scenes.push(sc);
      for (const m of [holding, stance, wearing]) for (const k of Object.keys(m)) delete m[k]; // a new scene starts clean
    }
    const t = text(s), here = [...new Set([...namesIn(t, cast), ...speakersOf(s)])], spec = motion.spec({ prompt: s.prompt, shot: s, seconds: s.seconds });
    const light = clean((String(s.prompt || "").match(LIGHT) || [""])[0], 160);
    sc.shots.push(i);
    sc.location = sc.location || placeIn(t);
    sc.timeOfDay = sc.timeOfDay || find(TIMES, t); sc.weather = sc.weather || find(WEATHER, t);
    sc.lighting = sc.lighting || light;
    for (const w of t.match(MOOD) || []) if (!sc.atmosphere.includes(w.toLowerCase())) sc.atmosphere.push(w.toLowerCase());
    for (const n of here) {
      if (!sc.characters.includes(n)) { sc.characters.push(n); sc.appearance[n] = clean(bible.find((b) => namesIn(b, [n]).length) || "", 240); if (dressed[n]) sc.wardrobe[n] = dressed[n]; }
    }
    for (const c of clothingIn(s, cast)) { if (c.off) delete wearing[c.who]; else wearing[c.who] = c.garment; sc.wardrobe[c.who] = c.off ? null : c.garment; }
    for (const n of here) if (s.to && namesIn(s.to, [n]).length) sc.positions[n] = clean(s.to);
    for (const sentence of sentences(t)) { const who = subjectOf(sentence, cast), m = sentence.match(ORIENT); if (who && m) sc.orientation[who] = clean(m[0], 60); }
    const startsWith = { holding: { ...holding }, posture: { ...stance } };
    hands(holding, s, cast); posture(stance, s, cast);
    for (const thing of Object.values(holding)) if (!sc.props.includes(thing)) sc.props.push(thing);
    for (const sentence of sentences(s.prompt)) { const { take, drop } = takeDrop(sentence); if (take) sc.objects[take.split(" ").pop()] = { heldBy: subjectOf(sentence, cast), shot: i }; if (drop) sc.objects[drop] = { heldBy: null, shot: i, where: clean(sentence, 120) }; }
    sc.emotion.push(...(s.lines || []).map((l) => l.feel).filter(Boolean));
    sc.actions.push(...spec.subject);
    if (spec.subject.length) sc.progression.push({ shot: i, steps: spec.subject });
    sc.dialogue.push(...(s.lines || []).map((l) => ({ who: l.who, text: l.text })));
    if (s.narration) sc.narration.push({ shot: i, text: s.narration });
    sc.transitions.push({ shot: i, transition: s.transition || "cut" });
    sc.endState = clean(s.to) || sc.endState;
    const prior = shots[i - 1], next = shots[i + 1];
    const pick = (m) => Object.fromEntries(here.filter((n) => m[n]).map((n) => [n, m[n]]));
    rows.push({ index: i, sceneId: sc.id, purpose: PURPOSE[s.shot] || "carry the story forward", size: SHOT_TYPES[s.shot] || "", angle: find(ANGLE, t) || "eye level unless the prompt says otherwise",
      movement: spec.camera.type, placement: clean(s.from), actions: spec.subject, motionDirection: spec.direction, lighting: light || sc.lighting,
      composition: clean((String(s.prompt || "").match(COMPOSE) || [""])[0], 160), startFrame: clean(s.from), endFrame: clean(s.to), duration: s.seconds || null, transition: s.transition || "cut",
      dialogue: (s.lines || []).map((l) => `${l.who}: ${l.text}`), narration: s.narration || "", holding: { ...holding },
      characters: here, appearance: pick(sc.appearance), wardrobe: pick({ ...sc.wardrobe, ...wearing }), orientation: pick(sc.orientation), startsWith, endsWith: { holding: { ...holding }, posture: { ...stance } },
      before: prior ? { index: i - 1, sameScene: !newScene, ends: clean(prior.to) || null } : null, after: next ? { index: i + 1, sameScene: sceneNo(next, i + 1) === no, begins: clean(next.from) || null } : null,
      dependsOn: prior && (s.continues || !newScene) ? [i - 1] : [], inherits: carry(shots.slice(0, i), s, cast).note });
  });
  return { scenes, shots: rows };
}

// story logic and continuity: things the plan itself shows to be out of order, missing or contradicted. Each is a
// question for the user with the shots and words it rests on, never a fix. A change the plan says is meant is left alone.
function check(plan) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [], cast = (plan.characters || []).map((c) => c.name).filter(Boolean), out = [];
  const quote = (i) => `Shot ${i + 1}: "${clean(text(shots[i]), 160)}"`;
  const add = (shot, kind, message, from) => out.push({ shot: shot + 1, kind, message, shots: (from == null ? [shot] : [from, shot]).map((i) => i + 1), evidence: (from == null ? [shot] : [from, shot]).map(quote) });
  if (!shots.length) return out;
  const dressed = bibleClothes(plan, cast);
  let scene = null, was = {}, holding = {}, stance = {}, wearing = {};
  const taken = new Set();
  shots.forEach((s, i) => {
    const no = sceneNo(s, i), t = text(s), time = find(TIMES, t), weather = find(WEATHER, t), meant = MEANT.test(t), place = placeIn(t);
    if (no !== scene) {
      scene = no; was = {}; holding = {}; stance = {};
      wearing = Object.fromEntries(Object.entries(dressed).map(([n, g]) => [n, { garment: g, shot: null }]));
    }
    if (!meant) {
      if (time && was.time && time !== was.time.v && !(was.time.v === "sunset" && time === "evening") && !(was.time.v === "evening" && time === "night")) add(i, "time", `The time of day changes from ${was.time.v} to ${time} inside one scene.`, was.time.i);
      if (weather && was.weather && weather !== was.weather.v && ![weather, was.weather.v].includes("storm")) add(i, "weather", `The weather changes from ${was.weather.v} to ${weather} inside one scene.`, was.weather.i);
      if (place && was.place && placeWord(place) !== placeWord(was.place.v) && !MOVES.test(t)) add(i, "place", `The place changes from ${was.place.v} to ${place} inside one scene, and nothing shows anyone moving there.`, was.place.i);
    }
    if (time) was.time = { v: time, i }; if (weather) was.weather = { v: weather, i }; if (place) was.place = { v: place, i };
    for (const c of clothingIn(s, cast)) {
      const old = wearing[c.who];
      if (old && !c.changed && c.colour) {
        const colour = (old.garment.match(COLOURS) || [])[1];
        if (colour && old.garment.split(" ").pop() === c.noun && colour.toLowerCase() !== c.colour) add(i, "clothing", `${c.who}'s ${c.noun} is ${c.colour} here and ${colour.toLowerCase()} ${old.shot == null ? "in the character bible" : "before"}, with no change shown.`, old.shot ?? undefined);
      }
      wearing[c.who] = { garment: c.garment, shot: i };
    }
    const nowHeld = { ...holding };
    for (const sentence of sentences(s.prompt)) {
      const { take, drop } = takeDrop(sentence), who = subjectOf(sentence, cast), noun = take && take.split(" ").pop();
      if (drop) for (const [n, h] of Object.entries(nowHeld)) if (h.thing === drop) delete nowHeld[n];
      if (noun && who) {
        const other = Object.entries(nowHeld).find(([n, h]) => n !== who && h.thing === noun && h.shot !== i);
        if (other && !meant) { add(i, "prop", `${who} has the ${noun} here, but ${other[0]} had it and was not shown handing it over.`, other[1].shot); delete nowHeld[other[0]]; }
        nowHeld[who] = { thing: noun, shot: i };
      }
    }
    holding = nowHeld;
    for (const sentence of [...sentences(s.prompt), ...sentences(s.to)]) {
      const who = subjectOf(sentence, cast), p = postureIn(sentence);
      if (!who || !p.length) continue;
      const old = stance[who];
      if (old && old.v === "sitting" && old.shot !== i && p[0] === "travels" && !meant) add(i, "posture", `${who} was sitting and now moves off without getting up.`, old.shot);
      stance[who] = { v: p.includes("sits") ? "sitting" : "standing", shot: i };
    }
    const first = takeDrop(String(s.prompt || ""));
    for (const sentence of sentences(s.prompt)) { const { take } = takeDrop(sentence); if (take) taken.add(take.split(" ").pop()); }
    if (first.drop && !taken.has(first.drop) && !shots.slice(0, i).some((p) => new RegExp("\\b" + first.drop + "\\b", "i").test(lex(text(p))))) add(i, "prop", `The ${first.drop} is put down or handed over, but nothing before shows it.`);
    const spec = motion.spec({ prompt: s.prompt, shot: s, seconds: s.seconds });
    if (spec.mode === "action" && !s.to) add(i, "ending", "The action has no stated end: say where it finishes.");
    if (spec.mode === "action" && spec.subject.length > 3) add(i, "crowded", "More than three actions in one shot: the model is likely to drop some.");
    for (const who of speakersOf(s)) if (cast.length && !cast.includes(who)) add(i, "cast", `${who} speaks but is not in the cast.`);
  });
  const opening = shots[0];
  if (opening.shot === "reaction" || /\breacts?\b|\bin (shock|response) to\b/i.test(opening.prompt || "")) add(0, "order", "The story opens on a reaction before anything has happened.");
  const last = shots[shots.length - 1];
  if (shots.length > 2 && ["reaction", "insert", "extreme"].includes(last.shot) && !motion.beatsOf(last.prompt).length) add(shots.length - 1, "consequence", "The film ends on a held detail or reaction: the final consequence may not be shown.");
  return out.slice(0, 20);
}

module.exports = { sceneGraph, check, carry };
