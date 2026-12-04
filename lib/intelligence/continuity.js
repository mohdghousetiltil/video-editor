// The scene graph and continuity: what each scene is, what state it starts and ends in, and what carries from one shot
// into the next of the SAME scene (never across a change of scene). Also the story-logic checks. Rules over the plan's
// own words, no AI call; it only knows what the plan says, so it stays quiet rather than guess.
const motion = require("./motion-director");
const { SHOT_TYPES, speakersOf } = require("../shots");

const TIMES = [["dawn", /\b(dawn|sunrise|first light)\b/i], ["morning", /\bmorning\b/i], ["afternoon", /\b(noon|midday|afternoon)\b/i], ["sunset", /\b(sunset|golden hour|dusk|twilight)\b/i], ["evening", /\bevening\b/i], ["night", /\b(night|midnight|moonlit|moonlight)\b/i]];
const WEATHER = [["rain", /\brain(s|y|ing|fall)?\b/i], ["snow", /\bsnow(y|ing|fall)?\b/i], ["fog", /\b(fog(gy)?|mist(y)?)\b/i], ["storm", /\bstorm(y)?\b|\bthunder\b/i]];
const PLACES = /\b(?:in|inside|at|on|outside|through|into)\s+((?:the|a|an|her|his|their)\s+(?:[a-z'-]+\s+){0,3}?(?:room|kitchen|bedroom|office|street|market|house|home|garden|park|station|school|classroom|shop|cafe|café|temple|beach|forest|field|rooftop|balcony|hallway|corridor|car|bus|train|village|city|courtyard|hospital|library|restaurant|bridge|river|mountain|studio|gym|stage))\b/i;
const TAKE = /\b(picks? up|picking up|grabs?|takes?|lifts?|is holding|holds|holding|carries|carrying)\s+(?:the|a|an|his|her|their)\s+((?:[a-z-]+\s){0,2}?(?:cup|glass|phone|letter|book|bag|key|keys|box|bottle|umbrella|lamp|photo|photograph|envelope|ball|flower|flowers|bouquet|ring|knife|plate|pen|notebook|laptop|torch|lantern|toy|doll|gift|parcel|suitcase))\b/i;
const DROP = /\b(puts? down|places?|sets? down|drops?|hands? over|throws?|gives? away|releases?)\s+(?:the|a|an|his|her|their)\s+(?:[a-z-]+\s){0,2}?(cup|glass|phone|letter|book|bag|key|keys|box|bottle|umbrella|lamp|photo|photograph|envelope|ball|flower|flowers|bouquet|ring|knife|plate|pen|notebook|laptop|torch|lantern|toy|doll|gift|parcel|suitcase)\b/i;
const ANGLE = [["low angle", /\blow[- ]angle\b/i], ["high angle", /\bhigh[- ]angle\b/i], ["overhead", /\b(overhead|top[- ]down|bird'?s[- ]eye)\b/i], ["over the shoulder", /\bover[- ]the[- ]shoulder\b/i], ["point of view", /\b(point[- ]of[- ]view|pov)\b/i]];
const LIGHT = /[^.;]*\b(light|lit|lamp|sun|glow|neon|shadows?|backlit|moonlight)\b[^.;]*/i;
const COMPOSE = /[^.;]*\b(foreground|background|centre|center|rule of thirds|framed|silhouette|depth of field|symmetr)\w*[^.;]*/i;
const PURPOSE = { establishing: "show the place and who is where", wide: "show the whole action", two: "show the two people together", medium: "follow the action", ots: "a reply, seen past the listener", closeup: "show the face and its feeling",
  extreme: "stress one detail", pov: "show what the character sees", tracking: "travel with the moving subject", pushin: "a realisation", reaction: "the listener's response", insert: "show an object or clue" };

const clean = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const find = (list, t) => (list.find(([, re]) => re.test(t)) || [null])[0];
const text = (s) => `${s.prompt || ""} ${s.from || ""} ${s.to || ""}`;
const namesIn = (t, cast) => cast.filter((n) => new RegExp("\\b" + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(t));
const sceneNo = (s, i) => Number(s.scene) || i + 1;

// who is holding what after a shot. Only counted when one named person is in the sentence, or the story has one person.
function hands(state, shot, cast) {
  for (const sentence of String(shot.prompt || "").split(/(?<=[.!?;])\s+/)) {
    const here = namesIn(sentence, cast), who = here[0] || (cast.length === 1 ? cast[0] : null);
    const drop = sentence.match(DROP);
    if (drop) for (const [n, thing] of Object.entries(state)) if (thing.split(" ").pop() === drop[2].toLowerCase() && (!here.length || here.includes(n))) delete state[n];
    const take = sentence.match(TAKE);
    if (take && who && !drop) state[who] = take[2].toLowerCase();
  }
  return state;
}

// the continuity sentence for a shot, from the shots before it in the same scene
function carry(previous, shot, cast = []) {
  const n = sceneNo(shot, previous.length), same = previous.filter((p, i) => sceneNo(p, i) === n);
  if (!same.length) return { note: "", state: null };
  const before = same.map(text).join(" "), own = text(shot);
  const state = { timeOfDay: null, weather: null, holding: {}, end: clean(same[same.length - 1].to) };
  for (const p of same) { state.timeOfDay = find(TIMES, text(p)) || state.timeOfDay; state.weather = find(WEATHER, text(p)) || state.weather; hands(state.holding, p, cast); }
  const parts = [];
  if (state.timeOfDay && !find(TIMES, own)) parts.push(`still ${state.timeOfDay}`);
  if (state.weather && !find(WEATHER, own)) parts.push(`the same ${state.weather}`);
  for (const [who, thing] of Object.entries(state.holding)) {
    const word = thing.split(" ").pop();
    // only for someone in this shot, and only when this shot doesn't already deal with the thing
    if ((cast.length === 1 || namesIn(own, [who]).length) && !new RegExp("\\b" + word + "\\b", "i").test(own)) parts.push(`${who} still has the ${thing}`);
  }
  const place = (before.match(PLACES) || [])[1];
  if (place && !PLACES.test(own)) parts.push(`the same place (${place.replace(/^(a|an) /i, "the ")})`);
  return { note: parts.length ? `Continuity from the previous shot: ${parts.join("; ")}.` : "", state };
}

function sceneGraph(plan) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [], cast = (plan.characters || []).map((c) => c.name).filter(Boolean);
  const bible = String(plan.bible || "").split(/(?<=\.)\s+/);
  const scenes = [], rows = [], holding = {};
  shots.forEach((s, i) => {
    const no = sceneNo(s, i);
    let sc = scenes.find((x) => x.number === no);
    if (!sc) {
      const prev = scenes[scenes.length - 1];
      sc = { id: "scene-" + no, number: no, shots: [], location: null, timeOfDay: null, weather: null, characters: [], positions: {}, appearance: {}, props: [], objective: clean(s.title, 80), emotion: [], actions: [], dialogue: [], startState: clean(s.from), endState: "", dependsOn: s.continues && prev ? [prev.id] : [] };
      scenes.push(sc);
      for (const k of Object.keys(holding)) delete holding[k]; // a new scene starts clean
    }
    const t = text(s), here = [...new Set([...namesIn(t, cast), ...speakersOf(s)])], spec = motion.spec({ prompt: s.prompt, shot: s, seconds: s.seconds });
    sc.shots.push(i);
    sc.location = sc.location || (t.match(PLACES) || [])[1] || null;
    sc.timeOfDay = sc.timeOfDay || find(TIMES, t); sc.weather = sc.weather || find(WEATHER, t);
    for (const n of here) if (!sc.characters.includes(n)) { sc.characters.push(n); sc.appearance[n] = clean(bible.find((b) => namesIn(b, [n]).length) || "", 240); }
    for (const n of here) if (s.to && namesIn(s.to, [n]).length) sc.positions[n] = clean(s.to);
    hands(holding, s, cast);
    for (const thing of Object.values(holding)) if (!sc.props.includes(thing)) sc.props.push(thing);
    sc.emotion.push(...(s.lines || []).map((l) => l.feel).filter(Boolean));
    sc.actions.push(...spec.subject);
    sc.dialogue.push(...(s.lines || []).map((l) => ({ who: l.who, text: l.text })));
    sc.endState = clean(s.to) || sc.endState;
    rows.push({ index: i, sceneId: sc.id, purpose: PURPOSE[s.shot] || "carry the story forward", size: SHOT_TYPES[s.shot] || "", angle: find(ANGLE, t) || "eye level unless the prompt says otherwise",
      movement: spec.camera.type, placement: clean(s.from), actions: spec.subject, motionDirection: spec.direction, lighting: clean((String(s.prompt || "").match(LIGHT) || [""])[0], 160),
      composition: clean((String(s.prompt || "").match(COMPOSE) || [""])[0], 160), startFrame: clean(s.from), endFrame: clean(s.to), duration: s.seconds || null, transition: s.transition || "cut",
      dialogue: (s.lines || []).map((l) => `${l.who}: ${l.text}`), holding: { ...holding } });
  });
  return { scenes, shots: rows };
}

// story logic: things the plan itself shows to be out of order or missing. Each is a question for the user, not a fix.
function check(plan) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [], cast = (plan.characters || []).map((c) => c.name).filter(Boolean), out = [];
  const add = (shot, kind, message) => out.push({ shot: shot + 1, kind, message });
  if (!shots.length) return out;
  const seen = new Map(); // scene number -> { time, weather }
  const taken = new Set();
  shots.forEach((s, i) => {
    const no = sceneNo(s, i), t = text(s), time = find(TIMES, t), weather = find(WEATHER, t), was = seen.get(no) || {};
    if (time && was.time && time !== was.time && !(was.time === "sunset" && time === "evening") && !(was.time === "evening" && time === "night")) add(i, "time", `The time of day changes from ${was.time} to ${time} inside one scene.`);
    if (weather && was.weather && weather !== was.weather && ![weather, was.weather].includes("storm")) add(i, "weather", `The weather changes from ${was.weather} to ${weather} inside one scene.`);
    seen.set(no, { time: time || was.time, weather: weather || was.weather });
    const take = String(s.prompt || "").match(TAKE), drop = String(s.prompt || "").match(DROP);
    if (take) taken.add(take[2].toLowerCase().split(" ").pop());
    if (drop && !taken.has(drop[2].toLowerCase()) && !shots.slice(0, i).some((p) => new RegExp("\\b" + drop[2] + "\\b", "i").test(text(p))) && !take) add(i, "prop", `The ${drop[2].toLowerCase()} is put down or handed over, but nothing before shows it.`);
    const spec = motion.spec({ prompt: s.prompt, shot: s, seconds: s.seconds });
    if (spec.mode === "action" && !s.to) add(i, "ending", "The action has no stated end: say where it finishes.");
    if (spec.mode === "action" && spec.subject.length > 3) add(i, "crowded", "More than three actions in one shot: the model is likely to drop some.");
    for (const who of speakersOf(s)) if (cast.length && !cast.includes(who)) add(i, "cast", `${who} speaks but is not in the cast.`);
  });
  const first = shots[0];
  if (first.shot === "reaction" || /\breacts?\b|\bin (shock|response) to\b/i.test(first.prompt || "")) add(0, "order", "The story opens on a reaction before anything has happened.");
  const last = shots[shots.length - 1];
  if (shots.length > 2 && ["reaction", "insert", "extreme"].includes(last.shot) && !motion.beatsOf(last.prompt).length) add(shots.length - 1, "consequence", "The film ends on a held detail or reaction: the final consequence may not be shown.");
  return out.slice(0, 20);
}

module.exports = { sceneGraph, check, carry };
