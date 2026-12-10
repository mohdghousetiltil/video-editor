// Motion behaviours: how the person moves, kept apart from the Look (how the picture is styled). Rules only, no AI call.
// The owner's "Human Motion Director" standard, cut down to what a video model can act on: a starting pose, one action
// with a physical cause, an ending pose, and one camera behaviour. Kept short, because long rule blocks crowd out the
// shot itself.
const { LARGE } = require("./product-size");

const BEHAVIOURS = {
  natural: { label: "Natural presence", start: "relaxed and still, exactly as in the first frame", action: "simply is there: breathes, blinks, lets the eyes move between the lens and the room, makes one small posture adjustment and reacts as if listening to someone, with a slight change of expression", end: "settles back, calm and attentive" },
  talk: { label: "Creator talking", start: "relaxed, looking into the lens, mouth about to open", action: "talks to the camera with lips and jaw in time with the words, a couple of small hand gestures that follow what is said, eyes drifting off briefly while thinking and coming back, and a small listening reaction (a nod, raised brows) before carrying on, with natural blinks and tiny head movements, no camera cuts", end: "finishes the thought with a small natural reaction, lifting the product toward the lens if it is in hand" },
  walk: { label: "Walking", start: "standing in balance, about to take the first step", action: "walks with real alternating steps, weight moving from foot to foot, feet staying on the ground and arms swinging loosely", end: "slows over one last step and settles into a relaxed stance" },
  product: { label: "Product demonstration", start: "beside or holding the product exactly as in the first frame", action: "looks at the product, touches it with fingers resting on its real surfaces, shows one real detail, then looks back to the lens", end: "reacts to it, the product exactly where a real hand would leave it" },
  lifestyle: { label: "Lifestyle interaction", start: "caught mid-moment, relaxed", action: "does one small everyday thing with their surroundings, with natural glances and a changing expression, not staring at the camera", end: "settles into a comfortable pose, still gently alive" },
  fashion: { label: "Fashion movement", start: "standing tall in a relaxed model stance", action: "shows the outfit with one unhurried quarter turn and back, weight shifting from one hip to the other, one hand brushing the fabric or hair, which move with their own weight", end: "holds a confident pose facing the lens" },
  action: { label: "Full-body action", start: "balanced on both feet with the whole body in frame", action: "does one clear whole-body action (turning, sitting down, standing up or reaching for something), preparing it with a weight shift and following through", end: "comes to rest in a stable position" },
  custom: { label: "Custom motion", start: "exactly as in the first frame", action: "makes one small natural movement", end: "settles, still gently alive" },
  // Poses: the action is the pose itself, already in the prompt; this only says how to move into and out of it
  pose: { label: "Pose", start: "exactly as in the first frame, balanced and relaxed", action: "carries out the action described above once, as one smooth movement with the weight shifting naturally and the hands easing into place", end: "holds the finished pose, still breathing and gently alive" },
};
const INTENSITY = {
  low: "Low intensity: breathing, blinking, small eye and posture shifts only.",
  medium: "Medium intensity: natural gestures and head and body movement, nothing exaggerated.",
  high: "High intensity: clear full-body movement, still controlled, with real weight and momentum.",
};
const CAMERA = {
  fixed: "Camera: still, on a tripod.",
  controlled: "Camera: controlled and steady, only a slight smooth follow where the movement needs it.",
  handheld: "Camera: handheld phone with slight natural shake, no zooms or jumps.",
  tracking: "Camera: tracks beside the person at their pace, keeping the same distance and framing. This replaces any other camera instruction.",
  pan: "Camera: one slow smooth pan from a fixed spot, the person staying in frame. This replaces any other camera instruction.",
  tilt: "Camera: one slow smooth tilt from a fixed spot, ending on the face. This replaces any other camera instruction.",
  pushin: "Camera: one slow steady push-in towards the person, no jumps. This replaces any other camera instruction.",
  pullback: "Camera: one slow steady pull-back revealing more of the person and room, no jumps. This replaces any other camera instruction.",
};

// how the footage should look as photography. Identity always comes first; "Off" is for animated or drawn characters
const PHOTO = {
  natural: "Natural phone-camera footage: soft available light, true colour.",
  creator: "Professional creator footage: clean soft key light from one side, tidy background, gentle depth of field.",
  editorial: "Editorial footage: shaped directional light, deliberate composition, 85mm perspective, restrained colour.",
};
const REALISM = "PHOTOREAL: skin with pores and tonal variation; living eyes with pupils, lids, reflections and a steady gaze; separate hair strands, brows and lashes; natural facial asymmetry; correct hands, fingers and ears; light, shadows and reflections that agree. No plastic or smoothed skin, beauty filter, generic AI face, over-sharpening or rendered look.";
const photoRule = (photo) => (Object.hasOwn(PHOTO, photo) ? ` ${PHOTO[photo]} ${REALISM}` : "");
// the extra physics a movement needs
const BODY = " Real balance: weight over the standing foot, heel-to-toe steps, knees, hips and shoulders bending the way joints do, no sliding or floating.";
const HANDS = " Real contact: the hand reaches, touches, closes with fingers wrapping the object, which moves only once gripped and stays put once released.";
const PHYSICS = { walk: BODY, fashion: BODY, action: BODY + HANDS, product: HANDS, pose: BODY, custom: BODY + HANDS };

// ---- the Motion Director: a reasoning model plans one clip's movement; the user can edit it before anything is made ----
const PLAN_PROMPT = "You are a human motion director. Plan the movement of ONE person in ONE continuous shot that starts from their photograph. " +
  "One primary action with small coordinated secondary movements; if the request asks for more than the seconds can show, keep the most important action and drop the rest. " +
  "Every movement has a physical reason, hands touch things before moving them, and each phase flows from the one before. " +
  'Answer with JSON only: {"phases":[{"from":seconds,"to":seconds,"what":"body, hands, eyes and expression in this phase, one plain sentence"}],"note":"anything you simplified, or empty"}. ' +
  "Hands move at an easy pace and settle gently, never dropping or snapping to a new position. Walking, turning, sitting, standing and reaching start with a weight shift and keep balance; a hand closes on an object before it moves. Use 2 to 5 phases that cover the whole clip.";

// quoted words need real time to be said: about 0.4 s a word, plus a beat for each "..." or "hmm"
function speechRule(action, seconds) {
  const said = [...String(action || "").matchAll(/["“]([^"“”]+)["”]/g)].map((m) => m[1]).join(" ");
  const words = said.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  if (!words) return "";
  const d = Math.max(2, Math.min(15, Number(seconds) || 6));
  const need = +(words * 0.4 + (said.match(/\.\.\.|…|\bh+m+\b/gi) || []).length * 0.3).toFixed(1);
  const start = +Math.max(0, d - need - 0.4).toFixed(1);
  return ` SPEECH TIMING: the ${words} spoken words take about ${need} s. Speaking starts no later than ${start} s and runs on as one flowing line; any gesture happens WHILE they talk, not before. Never leave the end of the line to the last half second.` +
    (need > d - 0.4 ? " The line is too long for this clip: say so in the note." : "");
}

// phases in order, inside the clip, without gaps; null when there is nothing usable
function cleanPhases(list, seconds) {
  const d = Math.max(2, Math.min(15, Number(seconds) || 6));
  const out = (Array.isArray(list) ? list : []).slice(0, 6).map((p) => ({ to: +Number(p?.to).toFixed(1), what: String(p?.what || "").replace(/\s+/g, " ").trim().replace(/[.;]+$/, "").slice(0, 200) })).filter((p) => p.what);
  if (!out.length) return null;
  let at = 0;
  return out.map((p, i) => {
    const left = out.length - 1 - i;
    const to = !left ? d : +Math.min(d - left * 0.5, Math.max(at + 0.5, p.to > at ? p.to : at + (d - at) / (left + 1))).toFixed(1);
    const phase = { from: at, to, what: p.what };
    at = to;
    return phase;
  });
}
function parsePlan(text, seconds) {
  let j; try { j = JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]); } catch { return null; }
  const phases = cleanPhases(j.phases, seconds);
  return phases && { phases, note: String(j.note || "").slice(0, 300) };
}

// the motion plan and photographic standard for one clip, as prompt text; "" when neither was chosen
function motionPlan({ behaviour, intensity = "medium", camera = "controlled", seconds = 6, place = "", phases = null, custom = "", photo = "" } = {}) {
  const planned = cleanPhases(phases, seconds); // the user's approved plan replaces the preset steps
  const b = Object.hasOwn(BEHAVIOURS, behaviour) ? BEHAVIOURS[behaviour] : planned ? { label: "Planned", start: "", action: "", end: "" } : null;
  if (!b) return photoRule(photo);
  const d = Math.max(2, Math.min(15, Number(seconds) || 6)), t = (f) => +(d * f).toFixed(1);
  // something too big to pick up is never gripped
  const large = behaviour === "product" && LARGE.includes(place);
  const own = behaviour === "custom" ? String(custom || "").replace(/\s+/g, " ").trim().replace(/[.;]+$/, "").slice(0, 300) : "";
  const action = large ? "looks at the product, rests one hand on a real part of it without lifting or moving it, then looks back to the lens" : own || b.action;
  const start = large ? "standing beside the product as in the first frame" : b.start;
  const steps = planned ? planned.map((p) => `${p.from}-${p.to}s ${p.what}`).join("; ") : `0-${t(0.15)}s ${start}; ${t(0.15)}-${t(0.8)}s ${action}; ${t(0.8)}-${d}s ${b.end}`;
  return ` MOTION PLAN (${b.label}): ${steps}. ` +
    `${INTENSITY[intensity] || INTENSITY.medium} ${CAMERA[camera] || CAMERA.controlled} ` +
    "A real filmed person, never an animated photograph: breathing, irregular blinks, small eye movements and posture adjustments, weight and inertia in every movement." +
    (large ? "" : PHYSICS[behaviour] || "") +
    " Same face, body proportions, hair, clothes and accessories in every frame; natural hands, no stretched or extra limbs; background and objects stay put. If a movement would risk the face or hands, make it simpler." +
    photoRule(photo);
}

module.exports = { BEHAVIOURS, INTENSITY, CAMERA, PHOTO, PLAN_PROMPT, speechRule, cleanPhases, parsePlan, motionPlan };
