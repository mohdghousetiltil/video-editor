// Camera Intelligence: one structured description of how the camera moves in a shot, used to (1) recommend a move
// from the story beat, (2) write the camera part of a video prompt, and (3) compare what a clip really did with what was
// intended. It makes no AI calls and costs nothing. It only describes and measures: nothing here remakes a shot.
//
// How movement is measured (lib/clipcheck.js): the best global shift (dx, dy) and scale (z) that explain how one frame became
// the next. In the 64x64 grid of that check:  dx > 0 = picture moved left = camera moved RIGHT;  dy < 0 = picture moved
// down = camera moved UP;  z < 1 = picture grew = camera moved IN (push or zoom). A sideways track and a pan look the same
// to this measure, as do a dolly-in and a digital zoom; it says which way the camera went, not how it was built.

// ---------- the vocabulary ----------
// h: sideways (left/right), v: up/down, d: in/out. All in terms of where the CAMERA goes.
const MOVES = {
  static: { label: "Deliberate static composition", axes: {} },
  drift: { label: "Slow cinematic drift", axes: { h: "any" }, speed: "slow" },
  track_left: { label: "Track left", axes: { h: "left" } },
  track_right: { label: "Track right", axes: { h: "right" } },
  track_forward: { label: "Forward tracking", axes: { d: "in" } },
  track_back: { label: "Backward tracking", axes: { d: "out" } },
  follow_subject: { label: "Follow the subject", axes: { h: "any" } },
  lead_subject: { label: "Lead the subject", axes: { d: "out" } },
  parallel_track: { label: "Parallel tracking", axes: { h: "any" } },
  dolly_in: { label: "Dolly in", axes: { d: "in" } },
  dolly_out: { label: "Dolly out", axes: { d: "out" } },
  dolly_left: { label: "Dolly left", axes: { h: "left" } },
  dolly_right: { label: "Dolly right", axes: { h: "right" } },
  crane_up: { label: "Crane up", axes: { v: "up" } },
  crane_down: { label: "Crane down", axes: { v: "down" } },
  crane_reveal: { label: "Crane reveal", axes: { v: "up" } },
  elevated_reveal: { label: "Elevated reveal", axes: { v: "up" } },
  push_in: { label: "Push in", axes: { d: "in" } },
  pull_out: { label: "Pull out", axes: { d: "out" } },
  emotional_push_in: { label: "Emotional push-in", axes: { d: "in" }, speed: "slow" },
  dramatic_push_in: { label: "Dramatic reveal push-in", axes: { d: "in" }, speed: "medium" },
  pan_left: { label: "Pan left", axes: { h: "left" } },
  pan_right: { label: "Pan right", axes: { h: "right" } },
  tilt_up: { label: "Tilt up", axes: { v: "up" } },
  tilt_down: { label: "Tilt down", axes: { v: "down" } },
  orbit_left: { label: "Orbit left", axes: { h: "left" } },
  orbit_right: { label: "Orbit right", axes: { h: "right" } },
  whip_pan: { label: "Whip pan", axes: { h: "any" }, speed: "fast" },
  whip_transition: { label: "Whip transition", axes: { h: "any" }, speed: "fast" },
  rapid_tracking: { label: "Rapid tracking", axes: { h: "any" }, speed: "fast" },
  low_angle_follow: { label: "Low-angle follow", axes: { h: "any" }, height: "low" },
  high_angle_reveal: { label: "High-angle reveal", axes: { v: "up" }, height: "high" },
  handheld: { label: "Handheld-style movement", axes: {}, shake: true },
};
// what each move is called when written into a prompt
const WORDS = {
  static: "The camera holds one deliberate, steady composition; only the action in the frame moves.",
  drift: "The camera drifts very slowly and smoothly, barely noticeable, giving the scene gentle life.",
  track_left: "A continuous, smooth sideways tracking movement: the camera travels from right to left.",
  track_right: "A continuous, smooth sideways tracking movement: the camera travels from left to right.",
  track_forward: "The camera tracks steadily forward through the space.",
  track_back: "The camera tracks steadily backward, away from the subject.",
  follow_subject: "The camera follows the subject, keeping the same distance and framing as they move.",
  lead_subject: "The camera moves backward in front of the subject, leading them.",
  parallel_track: "The camera tracks alongside the subject at their pace, in parallel.",
  dolly_in: "The camera dollies steadily towards the subject.",
  dolly_out: "The camera dollies steadily away from the subject.",
  dolly_left: "The camera dollies smoothly to the left.",
  dolly_right: "The camera dollies smoothly to the right.",
  crane_up: "The camera cranes smoothly upward, rising to show more of the scene.",
  crane_down: "The camera cranes smoothly downward.",
  crane_reveal: "The camera cranes up to reveal the wider environment.",
  elevated_reveal: "The camera rises to an elevated viewpoint that reveals the surroundings.",
  push_in: "A smooth push-in: the camera moves steadily closer to the subject.",
  pull_out: "A smooth pull-out: the camera moves steadily back, revealing more of the scene.",
  emotional_push_in: "A very slow, gentle push-in towards the subject's face.",
  dramatic_push_in: "A deliberate push-in that builds towards a dramatic reveal.",
  pan_left: "The camera pans smoothly to the left from a fixed position.",
  pan_right: "The camera pans smoothly to the right from a fixed position.",
  tilt_up: "The camera tilts smoothly upward from a fixed position.",
  tilt_down: "The camera tilts smoothly downward from a fixed position.",
  orbit_left: "The camera orbits around the subject to the left, keeping them in focus.",
  orbit_right: "The camera orbits around the subject to the right, keeping them in focus.",
  whip_pan: "A fast whip pan.",
  whip_transition: "A fast whip movement that carries the picture into the next moment.",
  rapid_tracking: "Rapid sideways tracking, with energy.",
  low_angle_follow: "A low camera follows the subject from below, giving them presence.",
  high_angle_reveal: "A high camera angle reveals the scene from above.",
  handheld: "Natural handheld camera with a slight, believable sway; no sudden jumps.",
};

const SPEEDS = ["slow", "medium", "fast"];
const INTENSITY = ["subtle", "moderate", "strong"];
const DISTANCE = ["extreme close", "close", "medium", "wide", "extreme wide"];
const HEIGHT = ["low", "eye level", "high", "overhead"];
const ANGLE = ["level", "low angle", "high angle", "dutch"];
const TRACKING = ["none", "keeps subject framed", "subject leaves frame"];
const PURPOSES = ["hook", "introduction", "discovery", "tension", "action", "emotional reveal", "important object", "environment reveal", "twist", "dialogue", "transition", "closing"];
// speed -> how far the picture moves: grid units per second (sideways/up/down), log-scale per second (in/out)
const SPEED = { slow: { shift: 1.2, zoom: 0.02 }, medium: { shift: 3.5, zoom: 0.05 }, fast: { shift: 8, zoom: 0.12 } };

const pick = (v, list, d) => (list.includes(v) ? v : d);
const text = (v, n = 160) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

// ---------- the structured camera description of a shot ----------
// Returns { camera } (cleaned, with every field present) or { error } naming what is wrong. Unknown fields are dropped.
function parse(input) {
  const c = input && typeof input === "object" ? input : null;
  if (!c) return { error: "no camera direction" };
  if (!MOVES[c.move]) return { error: `unknown camera movement "${text(c.move, 40)}"` };
  const m = MOVES[c.move], speed = c.speed == null ? m.speed || "medium" : c.speed;
  if (!SPEEDS.includes(speed)) return { error: `speed must be ${SPEEDS.join(", ")}` };
  const seconds = c.seconds == null ? null : Number(c.seconds);
  if (seconds != null && !(seconds > 0 && seconds <= 60)) return { error: "duration must be between 0 and 60 seconds" };
  // a still shot cannot also be asked to move at speed
  if (c.move === "static" && c.speed && c.speed !== "slow" && c.speed !== "medium") return { error: "a static composition has no speed" };
  return { camera: {
    move: c.move, speed: c.move === "static" ? null : speed, intensity: pick(c.intensity, INTENSITY, "moderate"),
    distance: pick(c.distance, DISTANCE, "medium"), height: pick(c.height, HEIGHT, m.height || "eye level"), angle: pick(c.angle, ANGLE, "level"),
    framing: text(c.framing), subject: text(c.subject, 120), tracking: pick(c.tracking, TRACKING, "keeps subject framed"),
    foreground: text(c.foreground), background: text(c.background), depth: text(c.depth),
    seconds, start: text(c.start), end: text(c.end), purpose: pick(c.purpose, PURPOSES, null), lens: text(c.lens, 40),
  } };
}

// ---------- a move from the story beat (deterministic; the Director may override) ----------
const BY_PURPOSE = {
  hook: { move: "track_right", speed: "fast" }, introduction: { move: "follow_subject", speed: "medium" }, discovery: { move: "push_in", speed: "slow" },
  tension: { move: "track_forward", speed: "slow" }, action: { move: "rapid_tracking", speed: "fast" }, "emotional reveal": { move: "emotional_push_in", speed: "slow" },
  "important object": { move: "push_in", speed: "medium" }, "environment reveal": { move: "crane_reveal", speed: "medium" }, twist: { move: "dramatic_push_in", speed: "medium" },
  dialogue: { move: "static", speed: null }, transition: { move: "whip_transition", speed: "fast" }, closing: { move: "crane_up", speed: "slow" },
};
function recommend({ purpose, seconds } = {}) {
  const r = BY_PURPOSE[purpose] || { move: "drift", speed: "slow" };
  // a very short shot cannot carry a slow move
  const speed = r.speed && seconds && seconds < 3 && r.speed === "slow" ? "medium" : r.speed;
  return { camera: parse({ move: r.move, speed, purpose: PURPOSES.includes(purpose) ? purpose : undefined, seconds }).camera,
    why: BY_PURPOSE[purpose] ? `${purpose}: ${MOVES[r.move].label.toLowerCase()}` : "no clear beat: a gentle drift" };
}

// ---------- what a model can do ----------
// caps: a lib/capability.js describe() result. A camera reference is used only when the model's capability is proven.
const proven = (x) => !!x && x.value === true && (x.source === "measured" || x.source === "listed");
function referenceUsable(caps) {
  const cam = caps?.cameraReference;
  if (!proven(cam)) return { ok: false, why: `${caps?.name || "this model"} has no proven camera-reference support (${cam?.source || "unverified"}); the written camera direction is used instead` };
  return { ok: true };
}

// ---------- the camera part of a prompt ----------
// ctx: { caps, referenceClip: bool, hasStartFrame: bool }. Returns { text, fallback, notes }. One movement sentence only.
function prompt(camera, ctx = {}) {
  const { camera: c, error } = parse(camera);
  if (error) return { text: "", fallback: false, notes: [error] };
  const notes = [], out = [];
  // a move chosen for this one shot overrides any other camera words the prompt already carries
  if (ctx.replaces) out.push("CAMERA (this replaces any other camera instruction in this prompt):");
  out.push(ctx.hasStartFrame
    ? "Keep the approved character identity, clothing, facial appearance and environment exactly as in the starting frame."
    : "Keep the characters, clothing and environment consistent throughout the shot.");
  out.push(WORDS[c.move]);
  if (c.move !== "static") {
    out.push(`Speed: ${c.speed}${c.intensity !== "moderate" ? `, ${c.intensity} intensity` : ""}.`);
    if (c.tracking === "keeps subject framed") out.push("The main subject stays consistently framed.");
    if (c.foreground) out.push(`Foreground: ${c.foreground}, passing close to the lens, which gives real depth and parallax.`);
    else if (c.depth) out.push(`Depth: ${c.depth}.`);
    out.push("The camera keeps moving through the whole shot.");
  }
  if (c.background) out.push(`Background: ${c.background}.`);
  if (c.distance !== "medium" || c.framing) out.push(`Framing: ${[c.distance !== "medium" ? c.distance : "", c.framing].filter(Boolean).join(", ")}.`);
  if (c.height !== "eye level" && !(MOVES[c.move].height === c.height)) out.push(`Camera height: ${c.height}.`);
  if (c.angle !== "level") out.push(`Camera angle: ${c.angle}.`);
  let fallback = false;
  if (ctx.referenceClip) {
    const use = referenceUsable(ctx.caps);
    if (use.ok) out.push("A reference video is supplied ONLY to show how the camera moves. Copy its camera movement and nothing else: no people, faces, characters, clothing, props, places, architecture, colours, text, logos or watermarks from it.");
    else { fallback = true; notes.push(use.why); }
  }
  out.push("Do not introduce new characters, change clothing, distort faces, replace objects, morph the environment or cut to another camera angle.");
  if (c.move !== "static" && /leaves? the frame|exits?/i.test(c.subject)) notes.push("A character leaving the frame is often deleted by the model: keep them in shot.");
  return { text: out.join(" "), fallback, notes };
}

// ---------- reading a clip's movement ----------
// path: { seconds, dx, dy, zoom (sum of ln z), pairs, agree: share of steps that point the same way, shake, cuts }
function actual(path) {
  if (!path || !(path.seconds > 0)) return null;
  const s = path.seconds, perS = { h: path.dx / s, v: -path.dy / s, d: -path.zoom / s }; // v > 0 = up; d > 0 = in
  const axis = (v, unit, a, b, still) => (Math.abs(v) < still ? null : v > 0 ? a : b);
  // a zoom leaves a small sideways and vertical residue (the centre is never exact): it is not a pan
  const zooming = Math.abs(perS.d) >= 0.012, still = zooming ? 2.5 : 0.8;
  return {
    h: axis(perS.h, "", "right", "left", still), v: axis(perS.v, "", "up", "down", still), d: axis(perS.d, "", "in", "out", 0.012),
    shift: +Math.hypot(perS.h, perS.v).toFixed(2), zoom: +Math.abs(perS.d).toFixed(3),
    shaky: (path.shake || 0) > 1.5, cuts: path.cuts || [], consistent: path.agree ?? 1,
  };
}
const label = (a) => [a.h && `sideways ${a.h}`, a.v && a.v, a.d && (a.d === "in" ? "closer" : "further away")].filter(Boolean).join(" and ") || "no camera movement";

// intended (a parsed camera) against what the clip did. Returns { adherence 0-100 | null, findings: [{code, severity, problem, evidence, confidence}] }
function adherence(camera, path) {
  const { camera: c } = parse(camera);
  const a = actual(path);
  if (!c || !a) return { adherence: null, findings: [] };
  const m = MOVES[c.move], want = m.axes, findings = [];
  const add = (code, severity, problem, confidence) => findings.push({ code, severity, problem, confidence, evidence: `measured: ${label(a)}, about ${a.shift} sideways/vertical units a second, zoom ${a.zoom} a second, ${Math.round(a.consistent * 100)}% of steps agree`, at: [0, +path.seconds.toFixed(1)] });
  for (const t of a.cuts) findings.push({ code: "camera-cut", severity: "warning", problem: `the picture jumps to a different view at ${t.toFixed(1)} s (an unintended cut?)`, confidence: "medium", evidence: "a sudden change that no pan or zoom explains", at: [t, t] });
  const wanted = Object.keys(want).length > 0;
  const speed = SPEED[c.speed || "medium"];
  const moved = a.h || a.v || a.d;
  const conf = a.consistent >= 0.7 ? "high" : "medium";
  if (!wanted) {
    // a deliberate still shot is fine; only a big unasked move is worth a note
    if (c.move === "static" && (a.shift > speed?.shift * 0 + 3 || a.zoom > 0.05)) add("camera-excess", "info", `a static composition was planned but the camera ${label(a)}`, conf);
    return { adherence: c.move === "static" ? (moved ? 40 : 100) : null, findings };
  }
  if (!moved) { add("camera-missing", "warning", `${m.label} was planned but the camera hardly moved`, conf); return { adherence: 0, findings }; }
  let score = 100;
  for (const [ax, dir] of Object.entries(want)) {
    const got = a[ax];
    if (!got) { score -= 50; add("camera-missing", "warning", `${m.label} was planned but there is no movement ${ax === "h" ? "sideways" : ax === "v" ? "up or down" : "in or out"}`, conf); }
    else if (dir !== "any" && got !== dir) { score -= 70; add("camera-direction", "warning", `${m.label} was planned but the camera went ${label(a)}`, conf); }
  }
  if (score > 0 && camera.speed) { // only a speed that was asked for is checked
    const want1 = want.d ? speed.zoom : speed.shift, got1 = want.d ? a.zoom : a.shift;
    if (got1 > want1 * 3) { score -= 20; add("camera-excess", "info", `much faster than the ${c.speed} move that was planned`, "medium"); }
    else if (got1 < want1 / 3) { score -= 15; add("camera-weak", "info", `much gentler than the ${c.speed} move that was planned`, "medium"); }
  }
  if (a.shaky && c.move !== "handheld") { score -= 10; add("camera-shake", "info", "the camera shakes more than a smooth move should", "medium"); }
  return { adherence: Math.max(0, score), findings };
}

const describePath = (p) => { const a = actual(p); return a ? label(a) + (a.shaky ? ", shaky" : "") + (a.cuts.length ? ", with a cut" : "") : null; };
module.exports = { describePath, MOVES, WORDS, SPEEDS, PURPOSES, SPEED, parse, recommend, referenceUsable, prompt, actual, adherence, label };
