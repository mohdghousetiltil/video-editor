// The shot layer: a film is scenes (one place and moment), and a scene is one or more shots (one generated clip each).
// This file turns the planner's shots into checked production specs: framing, blocking (where each shot starts and
// ends), the performance of whoever speaks, how the others react, and when each line is said. It also does the
// coverage speech needs (one speaker per shot) and writes what the video model is told about the shot,
// so creative intent reaches the clip instead of staying in the plan. Pure functions, no network.

const SHOT_TYPES = {
  establishing: "Establishing wide shot showing the whole place and where everyone stands",
  wide: "Wide shot with the full body visible",
  two: "Two-person shot with both characters in frame, facing each other",
  medium: "Medium shot from the waist up",
  ots: "Over-the-shoulder shot: past the listener's shoulder onto the speaker's face",
  closeup: "Close-up on the face",
  extreme: "Extreme close-up on a single detail",
  pov: "Point-of-view shot, seen through the character's eyes",
  tracking: "Tracking shot that travels alongside the moving subject",
  pushin: "Slow dolly push-in toward the subject",
  reaction: "Reaction close-up of the listener, mouth closed",
  insert: "Insert shot of an object or a hand",
};
const ENERGY = {
  calm: "Movement is gentle and unhurried, but the action is still carried through to its end.",
  natural: "",
  high: "Movement is fast, big and physical, with the whole body committed to the action.",
};
const WPS = 2.4, LEAD = 0.15, GAP = 0.3, TAIL = 0.35;
const MAX_SHOT = 15, MIN_SPLIT = 4; // most models can't make a clip under 4 s

const clean = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const words = (t) => String(t || "").trim().split(/\s+/).filter(Boolean).length;
const lineSeconds = (t) => (words(t) ? words(t) / WPS + 0.25 : 0);
const speakersOf = (s) => [...new Set((s.lines || []).map((l) => l.who))];

// seconds the shot needs for everything said in it
function speechSeconds(s) {
  const parts = [s.narration, ...(s.lines || []).map((l) => l.text)].map(lineSeconds).filter(Boolean);
  return parts.length ? LEAD + parts.reduce((a, b) => a + b, 0) + GAP * (parts.length - 1) + TAIL : 0;
}
// estimated start/end of every spoken part inside the shot (narration first, then the lines, as the stitcher lays them)
function timing(s) {
  let t = LEAD;
  return [...(clean(s.narration, 600) ? [{ who: "narrator", text: clean(s.narration, 600) }] : []), ...(s.lines || [])].map((l) => {
    const start = t, end = t + lineSeconds(l.text);
    t = end + GAP;
    return { who: l.who, text: l.text, start: +start.toFixed(2), end: +end.toFixed(2) };
  });
}
function guessType(s) {
  const p = String(s.prompt || "").slice(0, 120).toLowerCase();
  if (/over[- ]the[- ]shoulder/.test(p)) return "ots";
  if (/extreme close/.test(p)) return "extreme";
  if (/close-?up/.test(p)) return "closeup";
  if (/establishing/.test(p)) return "establishing";
  if (/two[- ](person )?shot/.test(p)) return "two";
  if (/tracking/.test(p)) return "tracking";
  if (/point[- ]of[- ]view|\bpov\b/.test(p)) return "pov";
  if (/wide/.test(p)) return "wide";
  return "medium";
}
// the planner writes the framing at the start of the prompt; when the shot type is changed that clause is replaced
const FRAMING = /^\s*(an?\s+)?((extreme|medium|tight|slow|wide|full)[ -])*(establishing|wide|medium|close-?up|two[- ]shot|two[- ]person|over[- ]the[- ]shoulder|tracking|point[- ]of[- ]view|pov|insert|reaction|dolly)[^,.:]*[,.:]\s*/i;
function reframe(prompt, type) {
  const rest = String(prompt || "").replace(FRAMING, "");
  return `${SHOT_TYPES[type]}. ${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
}

function normalizeShot(s, i, prevScene) {
  s.shot = SHOT_TYPES[s.shot] ? s.shot : guessType(s);
  const n = Math.round(Number(s.scene));
  s.scene = n >= 1 ? Math.max(prevScene || 1, n) : i === 0 ? 1 : s.continues ? prevScene : prevScene + 1;
  s.from = clean(s.from, 200); s.to = clean(s.to, 200); s.reaction = clean(s.reaction, 200);
  s.energy = ENERGY[s.energy] !== undefined ? s.energy : "natural";
  for (const l of s.lines || []) { l.feel = clean(l.feel, 60); l.face = clean(l.face, 120); l.body = clean(l.body, 120); }
  return s;
}

// one speaker per shot: a shot with two or more speakers becomes shot / reverse shot, one shot per turn
function splitShot(s) {
  if (speakersOf(s).length < 2) return [s];
  const turns = [];
  for (const l of s.lines) { const t = turns[turns.length - 1]; if (t && t[0].who === l.who) t.push(l); else turns.push([l]); }
  const everyone = speakersOf(s);
  const need = turns.map((t, k) => speechSeconds({ lines: t, narration: k === 0 ? s.narration : "" }));
  const sum = need.reduce((a, b) => a + b, 0), total = Number(s.seconds) || 0;
  const setting = String(s.prompt || "").replace(FRAMING, "");
  return turns.map((t, k) => {
    const who = t[0].who, others = everyone.filter((x) => x !== who);
    const type = k % 2 ? "closeup" : "ots";
    const seconds = Math.min(MAX_SHOT, Math.max(MIN_SPLIT, Math.ceil(need[k]), Math.round((total * need[k]) / sum)));
    return {
      ...s, lines: t, shot: type, seconds,
      prompt: `${SHOT_TYPES[type]}. This shot is on ${who} alone, speaking to ${others.join(" and ")}, who ${others.length > 1 ? "are" : "is"} off to the side with ${others.length > 1 ? "their backs" : "their back"} partly to the camera. The moment and place: ${setting}`,
      title: `${s.title || "Conversation"} (${who})`,
      narration: k === 0 ? s.narration : "",
      from: k === 0 ? s.from : "", to: k === turns.length - 1 ? s.to : "",
      // a reverse angle must not start from the previous speaker's last frame, or the framing never changes
      continues: k === 0 ? s.continues : false,
      transition: k === 0 ? s.transition : "cut",
      text: k === 0 ? s.text : "", textStyle: k === 0 ? s.textStyle : "none",
      sfx: k === 0 ? s.sfx : [], key: s.key,
    };
  });
}

// a spoken line quoted inside the picture's description makes video models burn it in as a subtitle: the words
// belong to the line, so the description only says that it is spoken
function unquote(s) {
  const key = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
  const said = (s.lines || []).map((l) => key(l.text)).filter(Boolean);
  if (said.length) s.prompt = String(s.prompt || "").replace(/,?\s*["“]([^"“”]{1,260})["”]/g, (all, q) => (key(q) && said.some((t) => t.includes(key(q))) ? " the line" : all));
  return s;
}

// A video model easily moves the wrong mouth, so in a story with more than one person a
// shot where someone speaks shows only the speaker's face: a close-up, or past the back of the listener's head.
const SOLO = ["closeup", "ots"];
const ONLY = "Only one face is visible in this shot:";
function soloSpeakers(shots, cast) {
  const reframed = [];
  shots.forEach((s, i) => {
    const who = speakersOf(s)[0];
    const others = cast.filter((n) => n !== who);
    if (speakersOf(s).length !== 1 || !others.length || String(s.prompt || "").includes(ONLY)) return;
    const p = shots[i - 1];
    if (!SOLO.includes(s.shot)) {
      s.shot = p && p.shot === "closeup" ? "ots" : "closeup";
      reframed.push(i + 1);
    }
    // it can't carry on from the last frame of a different view
    if (p && p.shot !== s.shot) s.continues = false;
    const hidden = s.shot === "ots" ? `${others.join(" and ")} ${others.length > 1 ? "are" : "is"} seen only from behind, face turned away from the camera` : `${others.join(" and ")} ${others.length > 1 ? "are" : "is"} completely out of frame`;
    // the old camera words come off, whether they are ours or the planner's
    const own = Object.values(SHOT_TYPES).find((t) => String(s.prompt || "").startsWith(t));
    const rest = own ? s.prompt.slice(own.length).replace(/^[.:,]?\s*/, "") : String(s.prompt || "").replace(FRAMING, "");
    s.prompt = `${SHOT_TYPES[s.shot]}. ${ONLY} ${who}'s. ${hidden}. ${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
    if (s.shot === "closeup") s.reaction = ""; // a listener who is out of frame can't be seen reacting
  });
  return reframed;
}

// the whole plan: checked shots, coverage for conversations, room for every line, no two identical framings in a row
function direct(plan) {
  const notes = [];
  let prev = 1;
  plan.scenes.forEach((s, i) => { normalizeShot(s, i, prev); prev = s.scene; });
  const out = [];
  for (const s of plan.scenes) {
    const parts = splitShot(s);
    if (parts.length > 1) notes.push(`"${s.title || "A conversation"}" is covered in ${parts.length} shots, one speaker each, so every line belongs to one face.`);
    out.push(...parts);
  }
  out.forEach((s, i) => {
    const need = Math.ceil(speechSeconds(s));
    if (need > (Number(s.seconds) || 0)) {
      s.seconds = Math.min(MAX_SHOT, need);
      if (need > MAX_SHOT) notes.push(`Shot ${i + 1} has more words than a ${MAX_SHOT} s clip holds; the last frame will hold. Shorten the line or split it.`);
    }
    const p = out[i - 1];
    if (p && p.shot === s.shot && !s.continues && ["medium", "wide", "closeup"].includes(s.shot)) {
      s.shot = s.shot === "closeup" ? "medium" : s.shot === "medium" ? "closeup" : "medium";
      s.prompt = reframe(s.prompt, s.shot);
    }
    // blocking carries over: a continuing shot starts where the previous one ended
    if (s.continues && !s.from && p && p.to) s.from = p.to;
  });
  const cast = [...new Set([...(plan.characters || []).map((c) => c.name), ...out.flatMap(speakersOf)])];
  const solo = soloSpeakers(out, cast);
  if (solo.length) notes.push(`Shot${solo.length > 1 ? "s" : ""} ${solo.join(", ")} now show${solo.length > 1 ? "" : "s"} only the speaker's face, so the wrong mouth can't move.`);
  out.forEach(unquote);
  plan.scenes = out;
  plan.notes = notes;
  return plan;
}

// budget coverage: when the shots can't fit the length, extra silent angles are left out (the story's speech, its
// opening, its ending, key shots and narrated shots always stay). Where the dropped shot ended carries into the next.
// a shot that shows the story's incident, discovery, turn or payoff is never "extra"
// (any beat that carries a cause of a later event, or is marked essential, is protected too: the story's chain is never trimmed)
const carriesStory = (plan, s) => [Number(s.beat) || 0, ...(Array.isArray(s.also) ? s.also.map(Number) : [])].filter(Boolean).some((no) => {
  const b = (plan.beats || [])[no - 1]; return !!b && (["incident", "discovery", "turn", "payoff", "resolution"].includes(b.purpose) || b.essential === true && ((b.leads || []).length > 0 || (b.needs || []).length > 0));
});
const EXTRA_FIRST = ["insert", "reaction", "extreme", "pov", "pushin", "wide", "closeup", "medium", "two", "ots", "tracking", "establishing"];
function trimShots(plan, target) {
  const floors = () => plan.scenes.reduce((a, s) => a + Math.max(MIN_SPLIT, Math.ceil(speechSeconds(s))), 0);
  const left = [];
  while (floors() > target) {
    const n = plan.scenes.length;
    const extra = plan.scenes.map((s, i) => ({ s, i }))
      .filter(({ s, i }) => i > 0 && i < n - 1 && !s.key && !(s.lines || []).length && !clean(s.narration, 600) && !carriesStory(plan, s))
      .sort((a, b) => EXTRA_FIRST.indexOf(a.s.shot) - EXTRA_FIRST.indexOf(b.s.shot) || b.i - a.i)[0];
    if (!extra) break;
    plan.scenes.splice(extra.i, 1);
    const next = plan.scenes[extra.i];
    if (extra.s.to) next.from = extra.s.to;
    next.continues = false; // it no longer follows the frame it was written to follow
    left.push(extra.s.title || extra.s.shot);
  }
  if (left.length) (plan.notes || (plan.notes = [])).push(`Budget coverage left out ${left.length} extra shot${left.length > 1 ? "s" : ""} (${left.join(", ")}).`);
  return plan;
}

// shots must add up to the length that was asked for (every second is paid): the longest shots give way first, never
// below their words or below what a model can make. With the length on auto the length follows the shots instead.
function fitLength(plan, total, auto, { budget = false } = {}) {
  const sum = () => plan.scenes.reduce((a, s) => a + (Number(s.seconds) || 0), 0);
  // on auto the length is whatever the story needs (any whole number); the planner's own figure is what to trim toward
  const target = auto ? Math.max(6, Math.min(180, Math.round(Number(plan.len) || sum()))) : total;
  if (budget && !auto) trimShots(plan, target); // on auto the length stretches rather than losing a beat
  const floor = (s) => Math.max(MIN_SPLIT, Math.ceil(speechSeconds(s)));
  // a film only a little over its own plan keeps every shot as timed
  if (sum() > (auto ? target * 1.15 : target)) {
    const own = new Map(plan.scenes.map((s) => [s, s.seconds]));
    for (let guard = 0; guard < 400 && sum() > target; guard++) {
      // take from the shot that has lost the smallest share so far, so long and short shots stay long and short
      const s = plan.scenes.filter((x) => x.seconds > floor(x))
        .sort((a, b) => b.seconds / own.get(b) - a.seconds / own.get(a) || (a.key ? 1 : 0) - (b.key ? 1 : 0) || b.seconds - a.seconds)[0];
      if (!s) break;
      s.seconds--;
    }
  }
  plan.len = auto ? sum() : total;
  if (auto && sum() > 180) (plan.notes || (plan.notes = [])).push(`This film runs ${sum()} s, past the 180 s Auto maximum, because its words need that long. Check the price, or shorten the script or pick a length.`);
  if (!auto && sum() > target * 1.15) (plan.notes || (plan.notes = [])).push(`These ${plan.scenes.length} shots need at least ${sum()} s, more than ${target} s. Remove a shot, or accept the longer film.`);
  return plan;
}

// the performance specification of one shot: who is seen speaking, how, who listens, and when
function performance(s, { voices = {} } = {}) {
  const who = speakersOf(s), lines = s.lines || [];
  const speaker = who.length === 1 ? who[0] : null;
  const first = lines[0] || {};
  return {
    shot: s.shot, scene: s.scene, speaker, speakers: who, voice: speaker ? voices[speaker] || null : null,
    emotion: first.feel || "", face: first.face || "", body: first.body || "",
    mouth: who.length ? `${who.join(" and ")} only` : "closed",
    reaction: s.reaction || "", from: s.from || "", to: s.to || "",
    timing: timing(s),
  };
}

// Fixed shot: the two shot types that are camera moves become still framings, in the shot and at the start of its prompt
const STILL = { tracking: "medium", pushin: "closeup" };
function still(shot, prompt) {
  const to = STILL[shot && shot.shot];
  if (!to) return { shot, prompt };
  const text = String(prompt || "");
  const rest = (text.startsWith(SHOT_TYPES[shot.shot]) ? text.slice(SHOT_TYPES[shot.shot].length) : text.replace(FRAMING, "")).replace(/^[.:,]?\s*/, "");
  return { shot: { ...shot, shot: to }, prompt: `${SHOT_TYPES[to]}. ${rest.charAt(0).toUpperCase()}${rest.slice(1)}` };
}

// what the video model is told about this shot. native = the model speaks the words itself, so it gets them exactly;
// otherwise the voice is added afterwards and the model only needs to perform the delivery
function direction(s, { native = false, narrated = false } = {}) {
  const out = [];
  const type = SHOT_TYPES[s.shot];
  if (type && !String(s.prompt || "").startsWith(type)) out.push(`Framing: ${type.charAt(0).toLowerCase()}${type.slice(1)}.`);
  if (s.from) out.push(`Starts: ${s.from.replace(/\.$/, "")}.`);
  if (s.to) out.push(`Ends, after the action is completed: ${s.to.replace(/\.$/, "")}.`);
  if (ENERGY[s.energy]) out.push(ENERGY[s.energy]);
  const lines = s.lines || [], who = speakersOf(s);
  if (lines.length) {
    for (const l of lines) {
      const how = [l.feel && `voice and emotion ${l.feel}`, l.face && `face ${l.face}`, l.body && `body ${l.body}`].filter(Boolean).join("; ");
      const sound = clean(l.sound, 160);
      out.push(native
        ? `${l.who}${sound ? `, whose voice is always the same (${sound.replace(/\.$/, "")}),` : ""} says, clearly and on camera: "${l.text}"${how ? ` (${how})` : ""}.`
        : `${l.who} speaks on camera for about ${Math.max(1, Math.round(lineSeconds(l.text)))} seconds, mouth and jaw moving with the words, face clearly visible${how ? `; ${how}` : ""}.`);
    }
    if (s.reaction) out.push(`Listening: ${s.reaction.replace(/\.$/, "")}, mouth closed.`);
    else out.push("Anyone else listens and reacts with their face and body, mouth closed.");
    if (who.length > 1) out.push("They speak in turn, never at the same time.");
    if (native) out.push("No other voices, no narrator, no music, no sound effects: only the spoken words.");
  } else {
    if (s.reaction) out.push(`${s.reaction.replace(/\.$/, "")}.`);
    if (narrated) out.push("No one speaks: no dialogue, no talking, no voices; no music and no sound effects.");
  }
  return out.join(" ");
}

// the clip's full prompt within the generator's limit: the action and the performance are never cut off; the
// character bible is what gets shortened when something has to give
function clipPrompt({ bible = "", prompt = "", shot, native = false, narrated = false, boost = "", notes = "", max = 2500 }) {
  const body = [clean(prompt, 1400), direction({ ...shot, prompt }, { native, narrated }), clean(boost, 400), clean(notes, 1000)].filter(Boolean).join(" ").slice(0, max);
  const room = max - body.length - 1;
  const b = clean(bible, 4000);
  return (room > 80 && b ? b.slice(0, room) + " " : "") + body;
}

module.exports = { SHOT_TYPES, ENERGY, speakersOf, lineSeconds, speechSeconds, timing, reframe, trimShots, fitLength, direct, still, splitShot, performance, direction, clipPrompt };
