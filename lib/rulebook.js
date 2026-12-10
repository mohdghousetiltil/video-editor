// The Zelva rulebook as checks on a finished plan: plain code, free, nothing generated. It reads the shots (camera, transition, speech, characters)
// and says what breaks a rule, on which shot and how to fix it. These are starting points from one author's study of 14 videos, not laws:
// a "note" is a suggestion, a "warning" is something likely to look wrong. Nothing here changes a shot; the page shows the list.
const camera = require("./camera"), cinematic = require("./cinematic");

const WHIPS = (t) => /^whip/.test(t || "");
const MOVING = (m) => m && m !== "static";

// shots: [{ seconds, move, speed, speaking, continues, transition (into this shot), cast: [ids], text }]
// opt: { settings, cast: { id: {name, approval, kind} }, captions: "zelva"|"off", captionTiming, startFrame: bool[], combined }
function check(shots = [], opt = {}) {
  const set = cinematic.settings(opt.settings || {});
  const out = [];
  const add = (rule, severity, shot, problem, fix) => out.push({ rule, severity, ...(shot != null ? { shot: shot + 1 } : {}), problem, fix });
  let runMove = 0, runStill = 0, whipRun = 0, cuts = 0, whips = 0;
  shots.forEach((s, i) => {
    const m = camera.MOVES[s.move], sec = Number(s.seconds) || 5, prev = shots[i - 1];
    // 1. the same move again and again reads as a loop, not a camera
    runMove = MOVING(s.move) && prev && prev.move === s.move ? runMove + 1 : 1;
    if (runMove === 3) add("repeat-move", "warning", i, `${m ? m.label : s.move} three shots running`, "change the move on the middle shot or mix a still one in");
    // 2. a still shot that was not asked for by speech or a pause
    runStill = !MOVING(s.move) && !s.speaking ? runStill + 1 : 0;
    if (runStill === 2) add("still-run", "note", i, "two still shots in a row with nobody speaking", "give one of them a slow track or push-in");
    if (!MOVING(s.move) && !s.speaking && sec > 5.5) add("long-still", "note", i, `${sec.toFixed(0)} s with no camera move and nobody speaking`, "a slow drift or track keeps it alive");
    // 3. push-ins past the limit look like a zoom, and a dolly past the limit will not hold
    if (m && m.axes && m.axes.d === "in") {
      const f = cinematic.zoomFactor(s.move, s.speed, sec);
      if (f > set.pushInLimit + 1e-6) add("push-limit", "warning", i, `the push-in grows the picture ${f.toFixed(1)}x, past the limit of ${set.pushInLimit}x`, "slow it down or shorten it: the model may break up the face at that size");
    }
    // 4. big moves under speech pull the eye away from the face
    if (s.speaking && m && (s.speed === "fast" || s.move === "rapid_tracking" || s.move === "whip_pan")) add("speech-move", "warning", i, "a fast camera move under speech", "use a drift or a slow push-in while people talk");
    // 5. whips: never into a continued scene or speech, never back to back, not too many
    const t = s.transition;
    if (i) { cuts++; if (WHIPS(t)) { whips++; whipRun++; } else whipRun = 0; }
    if (i && WHIPS(t) && s.continues) add("whip-continues", "warning", i, "a whip into a shot that carries on the same scene", "use a cut: a whip tells the viewer the place changed");
    if (i && WHIPS(t) && s.speaking) add("whip-speech", "note", i, "a whip into a speaking shot", "the first words may be lost in the blur; cut instead");
    if (whipRun === 2) add("whip-pair", "warning", i, "two whips back to back", "keep whips apart, about one for every few cuts");
  });
  if (cuts >= 4 && whips / cuts > 0.4) add("whip-density", "warning", null, `${whips} whips in ${cuts} cuts`, "a whip works because it is rare; remove some");
  // 6. the characters and places a shot names
  if (opt.cast) shots.forEach((s, i) => {
    for (const id of s.cast || []) {
      const e = opt.cast[id];
      if (!e) add("cast-missing", "warning", i, "a character or place on this shot no longer exists", "untick it or add it again");
      else if (e.approval !== "approved") add("cast-unapproved", "warning", i, `${e.name} is not approved, so its pictures will not be sent`, "look at the pictures and approve them, or untick");
    }
    const named = Object.entries(opt.cast).filter(([id, e]) => e.approval === "approved" && e.kind === "character" && !(s.cast || []).includes(id) && s.text && new RegExp("\\b" + e.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(s.text));
    for (const [, e] of named) add("cast-named", "note", i, `${e.name} is named in this shot but not ticked`, "tick it so its pictures go with the shot");
  });
  // 7. things we cannot promise
  if (opt.captions === "zelva" && opt.captionTiming !== "measured") add("captions-estimated", "note", null, "captions are timed by spreading each line's words over the time it is heard", "exact word timing needs a speech-alignment tool, which is not installed");
  if (opt.combined === "unverified" && (opt.startFrame || []).some(Boolean)) add("combined-unverified", "note", null, "a start frame plus reference pictures or a camera clip has not been measured on this model", "the references are held back unless you allow a test; see the shot's note");
  const w = out.filter((x) => x.severity === "warning").length;
  return { findings: out, summary: { warnings: w, notes: out.length - w, shots: shots.length } };
}
module.exports = { check };
