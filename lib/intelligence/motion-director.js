// The Motion Director: from a shot's own words it works out who moves, how the body does it, when, and what the camera
// does (kept apart: a camera move is never the subject's action). Rules only, no AI call. Shots that are meant to be
// still, and speaking shots, are not given movement they did not ask for. Hindi and Hinglish actions are read through
// the local normaliser (actions.js); the words themselves are kept as written.
const actions = require("./actions");
const { HINDI } = require("../hinglish");

// family -> [verbs that make it, how a body really does it]
const FAMILIES = {
  locomotion: [/\b(walk|run|step|climb|enter|approach|rush|stride|jog|chase|march|hurr(y|ie))(s|es|ed|ing|ning)?\b|\b(cross)(es|ing) /i, "weight shifts from foot to foot, feet stay on the ground and the arms swing naturally"],
  posture: [/\b(sit(s|ting)? down|stand(s|ing)? up|kneel(s|ing)?|r(ises|ising)|crouch(es|ing)?|bend(s|ing)? (down|over)|lie(s)? down)\b/i, "the hips and knees lead the change of posture, with hands steadying where needed"],
  hands: [/\b(pick(s|ed|ing)? up|grab(s|bed|bing)?|take(s|n)? |taking |lift(s|ed|ing)?|pour(s|ed|ing)?|opens?|opening|closes|closing|write(s)?|writing|type(s)?|typing|cook(s|ing)?|stir(s|ring)?|cut(s|ting)? |throw(s|ing)?|catch(es|ing)?|pull(s|ed|ing)? (the|a|an|her|his|their|out|open)|push(es|ed|ing)? (the|a|an|her|his|their|open)|tie(s)? |wipe(s|d)?|fold(s|ed|ing)?|put(s|ting)? (down|on|the|a)|place(s|d)? (the|a|an|her|his)|hand(s|ed)? (over|the|her|him|it)|gives?|point(s|ing)? (at|to)|wave(s|d)?|waving|paint(s|ing)?)\b/i, "the hand reaches, makes contact and grips before the object moves; objects never float"],
  dance: [/\b(danc(e|es|ed|ing)|spin(s|ning)?|twirl(s|ing)?)\b/i, "the whole body keeps the rhythm, hips and shoulders turning with the feet"],
  contact: [/\b(hug(s|ging|ged)?|embrac(e|es|ing)|kiss(es|ing)?|shak(es|ing) hands|pat(s|ting)?)\b/i, "the two bodies close the distance and make real contact without passing through each other"],
  impact: [/\b(jump(s|ed|ing)?|leap(s|ing)?|fight(s|ing)?|punch(es|ing)?|kick(s|ed|ing)?|fall(s|ing) |slip(s|ped|ping)?|dive(s)?|diving)\b/i, "a wind-up, the movement and a landing that carries the weight"],
  vehicle: [/\b(driv(es|ing)|rid(es|ing)|cycl(es|ing)|row(s|ing)|sail(s|ing))\b/i, "the vehicle and the rider move together, wheels or oars working in step with the speed"],
};
const FACE = /\b(smil\w+|laugh\w*|cr(y|ies|ying)|frown\w*|gasp\w*|glar\w+|blink\w*|nod(s|ding)?|grin\w*|sob\w*|tears?)\b/i;
const HEAD = /\b(turn(s|ing|ed)?|look(s|ing|ed)? (up|down|at|back|around|over)|glanc\w+|star(es|ing))\b/i;
const SECONDARY = /\b(hair|dupatta|scarf|saree|sari|dress|cloth(es|ing)|curtains?|leaves|smoke|steam|dust|water|flames?|paper)\b/i;
const ENVIRONMENT = /\b(rain\w*|wind\w*|snow\w*|traffic|crowd|waves?|fog|storm\w*|birds?|lights? flicker\w*|petals|sparks)\b/i;
const STILL_TYPES = ["insert", "extreme", "reaction", "establishing"];
const CAMERA = [["pull-out", /\b(pull(s|ing)?[- ]?(back|out)|pull-?out)\b/i], ["push-in", /\bpush(es|ing)?[- ]?in\b|\bpush-in\b/i], ["orbit", /\borbit\w*|circles around\b/i], ["crane", /\bcrane\b/i],
  ["handheld", /\bhandheld\b/i], ["tracking", /\btrack(s|ing)\b|\bfollows? (alongside|behind)\b/i], ["dolly", /\bdolly\b/i], ["pan", /\bpan(s|ning)\b|\bslow pan\b/i], ["tilt", /\btilt(s|ing)? (up|down)\b/i]];
const CAMERA_SENTENCE = /^\s*((the )?camera\b|(extreme |medium |slow |wide )*(establishing|wide|medium|close-?up|two[- ]shot|over[- ]the[- ]shoulder|tracking|point[- ]of[- ]view|insert|reaction)( wide| close-?up)? ?(shot)?[^.]{0,30}$|(shot on|lighting|colour palette|look:|35mm|50mm))/i;
const DIRECTION = /\b(to(wards)? the (left|right|camera|door|window)|left to right|right to left|away from [a-z ]{3,20}?(?=[,.;]|$)|forward|backward|upstairs|downstairs|into the [a-z]+|out of the [a-z]+|across the [a-z]+)\b/i;

const clean = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
// the sentences about what happens (framing and camera sentences say nothing about the subject)
const SENTENCE = new RegExp(`(?<=[.!?;${HINDI.stop}])\\s+`), END = new RegExp(`[.!?;${HINDI.stop}]+$`);
const BEAT = new RegExp(`\\s*(?:,\\s*(?:and\\s+)?then\\s+|\\s+and then\\s+|;\\s*|,\\s*before\\s+|,?\\s+(?:aur\\s+)?phir\\s+|,?\\s+${HINDI.andThen}\\s+)`, "i");
const sentences = (p) => String(p || "").replace(/["“][^"“”]*["”]/g, "").split(SENTENCE).map((s) => s.trim()).filter((s) => s && !CAMERA_SENTENCE.test(s));
// English is read by the families above; other languages by the normaliser, which names the same families
const otherFamilies = (t) => actions.inClause(t).filter((a) => a.family && a.lang !== "en").map((a) => a.family);
const familiesIn = (t) => { const other = otherFamilies(t); return Object.keys(FAMILIES).filter((k) => FAMILIES[k][0].test(t) || other.includes(k)); };
const beatsOf = (prompt) => sentences(prompt).flatMap((s) => s.split(BEAT))
  .map((s) => clean(s.replace(END, ""), 160)).filter((s) => familiesIn(s).length);

function camera(prompt, shot, mode) {
  if (mode === "locked") return { type: "static", direction: "", note: "fixed viewpoint" };
  const type = shot?.shot === "tracking" ? "tracking" : shot?.shot === "pushin" ? "push-in" : (CAMERA.find(([, re]) => re.test(prompt)) || [])[0];
  if (!type) return { type: /\b(static|locked[- ]off|fixed) (camera|shot)\b/i.test(prompt) ? "static" : "as the look decides", direction: "", note: "" };
  const s = String(prompt).split(/(?<=[.!?])\s+/).find((x) => CAMERA.some(([, re]) => re.test(x))) || "";
  return { type, direction: clean((s.match(DIRECTION) || [""])[0], 60), note: "camera movement only" };
}

// the motion specification of one shot
function spec({ prompt = "", shot = null, cameraMode = "locked", seconds = 5 } = {}) {
  const s = shot || {}, lines = Array.isArray(s.lines) ? s.lines : [];
  if (Array.isArray(s.timed)) return planned(s, seconds);
  const beats = beatsOf(prompt), fams = familiesIn(beats.join(". "));
  const mode = lines.length ? "dialogue" : beats.length ? "action" : "still";
  const d = Math.max(1, Number(seconds) || 5), at = (f) => +(d * f).toFixed(1);
  const all = sentences(prompt), pick = (re) => clean(all.find((x) => re.test(x)) || "", 160);
  const from = clean(s.from), to = clean(s.to);
  const timeline = [];
  if (mode === "action") {
    const inner = beats.slice(0, 3), span = 0.65 / inner.length;
    timeline.push({ phase: "opening", from: 0, to: at(0.15), what: from || "in the starting position, the action about to begin" });
    inner.forEach((what, i) => timeline.push({ phase: inner.length === 1 ? "middle" : ["early", "middle", "secondary"][i], from: at(0.15 + span * i), to: at(0.15 + span * (i + 1)), what }));
    timeline.push({ phase: "ending", from: at(0.8), to: d, what: to || "the action is complete and its result is visible" });
  }
  return {
    mode, seconds: d,
    subject: beats.slice(0, 3), families: fams,
    mechanics: mode === "action" ? fams.map((f) => FAMILIES[f][1]) : [],
    face: lines.map((l) => clean(l.face || l.feel, 100)).filter(Boolean)[0] || pick(FACE),
    head: pick(HEAD),
    hands: fams.includes("hands") ? clean(beats.find((b) => FAMILIES.hands[0].test(b))) : "",
    secondary: pick(SECONDARY), environment: pick(ENVIRONMENT),
    camera: camera(prompt, s, cameraMode),
    direction: clean((beats.join(". ").match(DIRECTION) || [""])[0], 60),
    intensity: s.energy || "natural", start: from, end: to, timeline,
    actions: actions.ids(beats.join(". ")), progression: beats.slice(0, 3),
    still: mode === "still" ? (STILL_TYPES.includes(s.shot) ? "meant to be quiet" : "no physical action is described") : null,
  };
}

// A shot that arrives with its own timed plan (a production format's shot planner): taken as written, not read from
// the words again. Its prompt already says all of it, so nothing is added to the prompt.
function planned(s, seconds) {
  const d = Math.max(1, Number(seconds) || 5);
  const timeline = s.timed.slice(0, 18).map((x) => ({ phase: "planned", from: Number(x.from) || 0, to: Number(x.to) || 0, what: clean(x.what, 160) })).filter((x) => x.what && x.to > x.from);
  const subject = timeline.map((x) => x.what).slice(0, 3);
  return { mode: timeline.length ? "action" : "still", planned: true, seconds: d, subject, families: familiesIn(subject.join(". ")), mechanics: [], face: "", head: "", hands: "", secondary: "", environment: clean(s.ambient, 160),
    camera: { type: clean(s.camera, 20) || "static", direction: clean(s.direction, 60), note: clean(s.why, 140) }, direction: "", intensity: "natural", start: clean(s.from), end: clean(s.to), timeline, actions: actions.ids(subject.join(". ")), progression: subject, still: timeline.length ? null : "meant to be quiet" };
}

// What is worth adding to the prompt: only for action shots, short, and never a word about moving the viewpoint. The
// subject, camera, surroundings, starting and ending state are already said by the shot itself, so only what it does not
// say is added. Each line has a key, so results can be compared with and without it (profiles.js).
function promptParts(m) {
  if (!m || m.mode !== "action" || m.planned) return [];
  const out = [];
  if (m.mechanics.length) out.push({ key: "body", text: `Body movement: ${m.mechanics.slice(0, 2).join("; ")}.` });
  if (m.seconds >= 3) out.push({ key: "timing", text: `Timing: the action is under way within the first ${+(m.seconds * 0.15).toFixed(1)} s, and the last ${+(m.seconds * 0.2).toFixed(1)} s show its finished result.` });
  if (m.subject.length > 1) out.push({ key: "order", text: "The steps happen in the order written, each one finished before the next." });
  out.push({ key: "perform", text: "The subject physically performs the whole action on screen." });
  return out;
}
const promptLines = (m) => promptParts(m).map((p) => p.text);

// the kind of shot, used to compare like with like (experiences, lessons and the Director use the same names)
function taskFor({ prompt = "", shot = null, feature = "", refVideos = 0 } = {}) {
  if (feature === "Face swap") return "swap";
  if (refVideos > 0) return "motion-copy";
  if (feature === "UGC" || shot?.speaking || shot?.lines?.length || /["“][^"”]{2,}["”]|\b(says|talks?|speaks?)\b/i.test(prompt)) return "talking";
  if (beatsOf(prompt).length) return "action";
  if (["closeup", "extreme", "reaction"].includes(shot?.shot) || /close-?up|portrait/i.test(prompt)) return "closeup";
  if (["establishing", "wide", "insert"].includes(shot?.shot) || /\b(establishing|wide shot|landscape|skyline)\b/i.test(prompt)) return "scenery";
  return "general";
}

module.exports = { spec, promptParts, promptLines, taskFor, beatsOf, familiesIn, camera, FAMILIES };
