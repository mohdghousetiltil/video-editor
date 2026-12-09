// What kind of work a record is, and for video shots their category, motion complexity, camera movement and number of
// characters, so like is compared with like. Derived by rule from what was recorded; older records are read the same way
// without being rewritten. Something that cannot be known stays null.
const motion = require("./motion-director");
const actions = require("./actions");

const KINDS = ["video", "swap", "still", "clipper", "estudio"];
const CATEGORY_LABELS = { establishing: "Static establishing shot", introduction: "Character introduction", walking: "Full-body walking", running: "Running or fast action",
  interaction: "Character interaction", dialogue: "Dialogue and reaction", tracking: "Tracking shot", "push-pull": "Push-in or pull-out", environment: "Environmental movement",
  object: "Object interaction", complex: "Complex continuous action", action: "Other action", closeup: "Close-up", general: "General", "motion-copy": "Copied motion",
  swap: "Face swap", still: "Still picture", clipper: "Clipper render", estudio: "Explainer Studio film", explainer: "2.5D Story Explainer" };

const kindOf = (x) => (KINDS.includes(x.kind) ? x.kind : x.task === "swap" || x.feature === "Face swap" ? "swap" : x.task === "still" ? "still" : x.task === "clipper" ? "clipper" : "video");
const isVideo = (x) => ["video", "swap"].includes(kindOf(x));

function namesIn(text, cast) { return (cast || []).filter((n) => n && new RegExp("(^|[^\\p{L}])" + String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^\\p{L}])", "iu").test(text)); }

// { prompt, idea, shot, task, camera: { mode, type }, motion: { subject }, cast, index }
function shapeOf(i) {
  const kind = kindOf(i);
  if (kind !== "video") return { category: kind, complexity: null, camera: null, characters: null, actions: [] };
  const words = String(i.idea || i.prompt || ""), shot = i.shot || null;
  const beats = i.motion?.subject?.length ? i.motion.subject : motion.beatsOf(words);
  const found = actions.ids(words), families = motion.familiesIn(beats.join(". "));
  const speakers = [...new Set((shot?.lines || []).map((l) => l.who))];
  const people = i.cast?.length ? new Set([...namesIn(`${words} ${shot?.from || ""} ${shot?.to || ""}`, i.cast), ...speakers]).size : speakers.length || null;
  const camera = i.camera?.type && i.camera.type !== "as the look decides" ? i.camera.type : i.camera?.mode === "locked" ? "static" : null;
  const complexity = !beats.length ? "still" : beats.length >= 3 || families.length >= 3 ? "complex" : beats.length === 2 || families.length === 2 || (people || 0) >= 2 ? "moderate" : "simple";
  const has = (...a) => a.some((v) => found.includes(v));
  const category = i.format === "explainer" ? "explainer"
    : i.task === "motion-copy" ? "motion-copy"
    : i.task === "talking" || speakers.length || shot?.shot === "reaction" ? "dialogue"
    : complexity === "complex" ? "complex"
    : has("run") || families.includes("impact") ? "running"
    : families.includes("contact") || (beats.length && (people || 0) >= 2) ? "interaction"
    : camera === "tracking" || camera === "orbit" || shot?.shot === "tracking" ? "tracking"
    : camera === "push-in" || camera === "pull-out" || shot?.shot === "pushin" ? "push-pull"
    : families.includes("hands") ? "object"
    : has("walk") || families.includes("locomotion") ? "walking"
    : beats.length ? "action"
    : i.index === 0 && people && ["medium", "closeup", "wide"].includes(shot?.shot) ? "introduction"
    : ["establishing", "wide"].includes(shot?.shot) || /\b(establishing|wide shot|skyline|landscape)\b/i.test(words) ? "establishing"
    : i.motion?.environment || /\b(rain\w*|wind\w*|snow\w*|traffic|waves|fog|storm\w*|smoke|flames?)\b/i.test(words) ? "environment"
    : ["closeup", "extreme"].includes(shot?.shot) || /close-?up|portrait/i.test(words) ? "closeup" : "general";
  return { category, complexity, camera, characters: people, actions: found };
}
// the stored shape, or the same reading of an older record
const shape = (x) => x.shape || shapeOf(x);

module.exports = { KINDS, CATEGORY_LABELS, kindOf, isVideo, shapeOf, shape };
