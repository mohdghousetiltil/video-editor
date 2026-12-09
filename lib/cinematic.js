// Zelva Cinematic: a story-wide camera plan. Deterministic code, no AI call, no cost.
// The numbers behind it (camera moving almost all the time, sideways tracks most often, a crane up at the end, a visual change about every
// 1.8 s, a few fast whips) come from one author's study of 14 videos. They are starting points you can change, not rules, and the plan
// gives way to the story: a conversation, a pause or a reveal can ask for something else.
const camera = require("./camera");

const DEFAULTS = { intensity: "balanced", rhythm: "balanced", tracking: "balanced", whip: "balanced", framing: "normal", pushInLimit: 2, opening: "auto", ending: "auto", useReference: false };
const CHOICES = { intensity: ["calm", "balanced", "energetic"], rhythm: ["calm", "balanced", "fast"], tracking: ["low", "balanced", "high"], whip: ["off", "light", "balanced", "strong"],
  framing: ["loose", "normal", "strict"], opening: ["auto", "track", "push", "crane"], ending: ["auto", "crane_up", "pull_out", "static", "reveal"] };
const RHYTHM_SECONDS = { calm: 3.5, balanced: 2.5, fast: 1.8 }; // a meaningful change of picture about this often
const WHIP_EVERY = { light: 6, balanced: 4, strong: 3 }; // one whip for about this many cuts
const SPEEDS = ["slow", "medium", "fast"];

function settings(x = {}) {
  const out = { ...DEFAULTS };
  for (const [k, list] of Object.entries(CHOICES)) if (list.includes(x[k])) out[k] = x[k];
  out.pushInLimit = Math.min(3, Math.max(1.2, Number(x.pushInLimit) || DEFAULTS.pushInLimit));
  out.useReference = x.useReference === true;
  return out;
}

// the story's own beat kinds (lib/narrative.js) as camera purposes
const FROM_BEAT = { hook: "hook", situation: "environment reveal", goal: "introduction", incident: "tension", discovery: "discovery", turn: "twist", experiment: "action", production: "action", escalation: "tension", payoff: "emotional reveal", resolution: "closing" };

// what each purpose may use, best first; the plan picks the first one that fits the rules and was not just used
const CHOICE = {
  hook: ["track_right", "dramatic_push_in", "crane_up", "track_left"],
  introduction: ["follow_subject", "track_right", "track_forward", "lead_subject"],
  "environment reveal": ["crane_reveal", "track_right", "pull_out", "track_left"],
  discovery: ["push_in", "dolly_in", "track_forward"],
  tension: ["track_forward", "push_in", "dolly_in"],
  action: ["rapid_tracking", "track_left", "track_right", "follow_subject"],
  "emotional reveal": ["emotional_push_in", "push_in", "dolly_in"],
  "important object": ["push_in", "dolly_in", "orbit_right"],
  twist: ["dramatic_push_in", "pull_out", "crane_up"],
  dialogue: ["drift", "emotional_push_in"],
  transition: ["track_right", "track_left"],
  closing: ["crane_up", "pull_out", "crane_reveal"],
};
const IN = new Set(["push_in", "dolly_in", "emotional_push_in", "dramatic_push_in", "track_forward"]);
const BACK = new Set(["pull_out", "dolly_out", "track_back", "crane_down"]);
const TRACK = new Set(["track_left", "track_right", "follow_subject", "lead_subject", "rapid_tracking", "parallel_track"]);

// how much bigger the picture gets over the shot (1 = no change). The measure's own scale: log-rate a second, from lib/camera.js
const zoomFactor = (move, speed, seconds) => (camera.MOVES[move]?.axes.d === "in" ? Math.exp((camera.SPEED[speed || "medium"].zoom || 0) * (Number(seconds) || 5)) : 1);
// the fastest speed that stays inside the limit; null when even slow goes past it
function fitSpeed(move, speed, seconds, limit) {
  for (let i = SPEEDS.indexOf(speed || "medium"); i >= 0; i--) if (zoomFactor(move, SPEEDS[i], seconds) <= limit) return SPEEDS[i];
  return null;
}
const step = (speed, by) => SPEEDS[Math.min(2, Math.max(0, SPEEDS.indexOf(speed || "medium") + by))];

// shots: [{ seconds, beat (a narrative beat kind), speaking, continues, scene, tight (a close-up), hasStartFrame }]
function plan(shots, opt = {}) {
  const S = settings(opt), out = [], notes = [];
  const used = [];
  let dir = 1; // alternates the sideways direction; kept inside one scene
  shots.forEach((s, i) => {
    const last = i === shots.length - 1, seconds = Number(s.seconds) || 5;
    let purpose = i === 0 ? "hook" : last ? "closing" : s.speaking ? "dialogue" : FROM_BEAT[s.beat] || "introduction";
    const why = [];
    let list = (CHOICE[purpose] || CHOICE.introduction).slice();
    // opening and ending asked for
    if (i === 0 && S.opening !== "auto") list = [{ track: "track_right", push: "dramatic_push_in", crane: "crane_up" }[S.opening], ...list];
    if (last && S.ending !== "auto") list = [{ crane_up: "crane_up", pull_out: "pull_out", static: "static", reveal: "crane_reveal" }[S.ending], ...list];
    // tracking preference moves sideways tracks up or down the list
    if (S.tracking === "high") list.sort((a, b) => TRACK.has(b) - TRACK.has(a));
    if (S.tracking === "low") list.sort((a, b) => TRACK.has(a) - TRACK.has(b));
    // a tight close-up has no room to pull back; a shot with a start frame needs room for what the camera will show
    const noRoom = (m) => (s.tight || (S.framing === "strict" && s.hasStartFrame)) && BACK.has(m);
    // not the same move as the last two shots, unless the scene carries on
    const repeats = (m) => !s.continues && used.slice(-2).includes(m);
    let pick = list.find((m) => !noRoom(m) && !repeats(m)) || list.find((m) => !noRoom(m)) || list[0];
    if (S.intensity === "calm" && purpose === "dialogue") pick = "static";
    let move = pick, speed = camera.recommend({ purpose, seconds }).camera.speed || camera.MOVES[move].speed || "medium";
    speed = S.intensity === "energetic" ? step(speed, 1) : S.intensity === "calm" ? step(speed, -1) : speed;
    if (s.continues && i > 0 && out[i - 1] && TRACK.has(move) && TRACK.has(out[i - 1].move)) move = out[i - 1].move; // same scene: keep the direction
    if (move === "track_left" || move === "track_right") { if (!s.continues) dir = -dir; move = dir > 0 ? "track_right" : "track_left"; if (i === 0) { move = "track_right"; dir = 1; } }
    const entry = { move, speed: move === "static" ? undefined : speed, purpose: camera.PURPOSES.includes(purpose) ? purpose : undefined, seconds };
    // push-in limit
    const f = zoomFactor(move, entry.speed, seconds);
    if (f > S.pushInLimit) {
      const fit = fitSpeed(move, entry.speed, seconds, S.pushInLimit);
      if (fit) { entry.speed = fit; why.push(`slowed so the push-in stays within ${S.pushInLimit}x`); }
      else { notes.push({ shot: i + 1, level: "warning", text: `a ${seconds}s ${move.replace(/_/g, " ")} goes past ${S.pushInLimit}x even at the slowest speed (about ${zoomFactor(move, "slow", seconds).toFixed(1)}x): shorten the shot or accept the exception` }); }
    }
    const parsed = camera.parse({ ...entry });
    if (parsed.error) { notes.push({ shot: i + 1, level: "warning", text: parsed.error }); out.push({ move: "drift", camera: camera.parse({ move: "drift", seconds }).camera, why: "plan fell back to a drift" }); used.push("drift"); return; }
    used.push(move);
    why.unshift(`${purpose}: ${camera.MOVES[move].label.toLowerCase()}`);
    if (S.rhythm && seconds > RHYTHM_SECONDS[S.rhythm] * 3) notes.push({ shot: i + 1, level: "note", text: `${seconds}s is long for a "${S.rhythm}" rhythm (a new picture about every ${RHYTHM_SECONDS[S.rhythm]}s): give it foreground action, or split it` });
    out.push({ move, camera: parsed.camera, why: why.join("; "), purpose });
  });
  // whips: only between shots that are both moving, never across a scene that carries on, never between dialogue shots
  if (S.whip !== "off") {
    const every = WHIP_EVERY[S.whip], eligible = [];
    for (let i = 0; i < shots.length - 1; i++) {
      const a = out[i], b = shots[i + 1];
      if (!a || a.move === "static" || b.continues || shots[i].speaking || b.speaking || i === 0) continue;
      eligible.push(i);
    }
    eligible.filter((_, k) => k % every === every - 1).forEach((i) => {
      const m = out[i].move, d = m === "track_left" ? "left" : m === "track_right" ? "right" : camera.MOVES[m].axes.v === "up" ? "up" : camera.MOVES[m].axes.v === "down" ? "down" : (i % 2 ? "left" : "right");
      out[i].whipAfter = { direction: d, why: d === "left" || d === "right" ? "continues the sideways direction of this shot" : "continues the vertical move" };
    });
  }
  const moving = out.filter((o) => o.move !== "static").length, kinds = {};
  for (const o of out) kinds[o.move] = (kinds[o.move] || 0) + 1;
  const mostUsed = Math.max(0, ...Object.values(kinds));
  if (out.length >= 5 && mostUsed / out.length > 0.5) notes.push({ shot: 0, level: "note", text: "more than half the shots use the same move: the story may want more variety" });
  return { settings: S, shots: out, notes, summary: { shots: out.length, moving, still: out.length - moving, whips: out.filter((o) => o.whipAfter).length, moves: kinds, seconds: +shots.reduce((a, s) => a + (Number(s.seconds) || 0), 0).toFixed(1) } };
}

module.exports = { DEFAULTS, CHOICES, settings, plan, zoomFactor, fitSpeed, FROM_BEAT, RHYTHM_SECONDS };
