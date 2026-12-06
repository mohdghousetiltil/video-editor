// Why a shot succeeded or failed, from evidence already there: the free checks, the provider's answer, what the user
// said and did, and the AI judge's verdict when one was asked for (lib/ai-judge.js). Rules only, no AI call here. A clean
// technical check is not "success": only the user (a rating, a kept film) or a model that looked at the shot can say
// that, and the user's word wins. Likely causes are possibilities to look at, not proven ones.

const CATEGORIES = {
  "weak-motion": { label: "Weak or incomplete motion", cause: "The action was described as a pose, was too much for the clip's length, or the model moves little.", advice: "Carry the action through to the end: every step happens on screen and the final second shows the finished result." },
  "frozen-subject": { label: "Frozen subject", cause: "Only the camera or the background moved; the subject's own action was not performed.", advice: "The subject's own body performs the action with visible steps, arm and weight movement; moving scenery does not count as the action." },
  "unnatural-motion": { label: "Unnatural body movement", cause: "Too many actions at once, or contact with the ground and objects was not described.", advice: "Feet stay in contact with the ground, weight shifts before each step, and hands touch objects before they move." },
  "wrong-character": { label: "Wrong character appearance", cause: "No reference picture, or the description was too short or competed with other people.", advice: "The face, hair, age and build stay exactly as described from the first frame to the last." },
  "wrong-clothing": { label: "Clothing inconsistency", cause: "Clothing and colours were not repeated in this shot.", advice: "Clothing and its colours stay exactly as described for the whole clip." },
  "wrong-environment": { label: "Wrong environment", cause: "The place was described too loosely or differently from the previous shot.", advice: "The place, time of day and weather are exactly as described and do not change during the clip." },
  "wrong-action": { label: "Wrong action", cause: "The model read the sentence differently, or several actions competed.", advice: "One main action, performed exactly as written, by the person named." },
  "missing-event": { label: "Missing story event", cause: "More events than the clip's length could hold.", advice: "The main event of this shot happens clearly on screen before the clip ends." },
  "camera": { label: "Poor camera movement", cause: "Camera wording conflicted with itself or with the model's habits.", advice: "Follow exactly the framing stated for this shot, steady and unhurried, and nothing else." },
  "repeated-frames": { label: "Repeated or frozen frames", cause: "The model ran out of movement, or the clip was longer than the action.", advice: "Movement continues until the last frame; nothing holds still or repeats." },
  "artefacts": { label: "Visual artefacts", cause: "A model limitation, often with hands, fast movement or crowds.", advice: "Hands, faces and objects keep a natural shape; no morphing or extra limbs." },
  "wrong-dialogue": { label: "Wrong or missing dialogue", cause: "Lines too long for the shot, or more than one speaker in frame.", advice: "Only the named speaker moves their mouth, and the line is complete." },
  "poor-audio": { label: "Poor audio", cause: "The model's own sound was weak or missing.", advice: "Clear, natural sound throughout the clip." },
  "wrong-transition": { label: "Wrong transition", cause: "The shot did not start where the previous one ended.", advice: "The first frame matches where the previous shot ended: same positions, light and clothing." },
  "model-limitation": { label: "Model limitation", cause: "The provider did not deliver the length, size or frame rate asked for.", advice: null },
  "prompt-interpretation": { label: "Prompt misread", cause: "The instruction was ambiguous or too long.", advice: "Read the action literally; add nothing that is not described." },
  "generation-failed": { label: "Generation failed", cause: "The provider refused or could not make the clip.", advice: null },
  "unspecified": { label: "Unsatisfactory (no reason given)", cause: "Not known.", advice: null },
};

const QC_CODE = { static: "weak-motion", stall: "weak-motion", "camera-only": "frozen-subject", duplicates: "repeated-frames", frozen: "repeated-frames", repeat: "repeated-frames",
  black: "artefacts", damaged: "artefacts", unreadable: "artefacts", "edge-black": "artefacts", noaudio: "poor-audio", silent: "poor-audio", clipping: "poor-audio",
  duration: "model-limitation", resolution: "model-limitation", aspect: "model-limitation", fps: "model-limitation", jump: "wrong-transition", lighting: "wrong-transition", colour: "wrong-transition", order: "wrong-transition" };

const REASONS = [
  ["frozen-subject", /\b(only (the )?(camera|background)( \w+)?|frozen|statue|did ?n[o'’]?t move|not moving|stood still)\b/i],
  ["unnatural-motion", /\b(unnatural\w*|float\w*|slid\w*|teleport\w*|robotic|jerky|glid\w*|weird (walk|movement|motion))\b/i],
  ["weak-motion", /\b(weak|little|no|barely|slow|incomplete|half) (motion|movement|moving|action)\b|\b(still|static)\b|\bnot finish\w*/i],
  ["wrong-clothing", /\b(cloth\w*|dress|shirt|outfit|saree|sari|jacket|costume)\b/i],
  ["wrong-character", /\b(face|identity|different (person|man|woman|girl|boy)|does ?n[o'’]?t look like|wrong (person|character)|age|hair)\b/i],
  ["wrong-environment", /\b(background is wrong|wrong (background|place|room|setting|location|weather)|environment)\b/i],
  ["missing-event", /\b(missing|skipped|never happen\w*|did ?n[o'’]?t happen|left out)\b/i],
  ["wrong-action", /\bwrong action\b|\bdid ?n[o'’]?t (do|perform)\b|\bdoes the wrong\b/i],
  ["camera", /\b(camera (move\w*|angle|shak\w*)|zoom\w*|pann?(ed|ing)|wrong angle|shaky)\b/i],
  ["artefacts", /\b(extra (finger|hand|arm|leg)s?|fingers?|artefacts?|artifacts?|glitch\w*|distort\w*|morph\w*|melt\w*|deform\w*|blur\w*)\b/i],
  ["repeated-frames", /\b(repeat\w*|loop\w*|freez\w*)\b/i],
  ["wrong-dialogue", /\b(lines?|dialogue|words|speech|lips?|mouth)\b/i],
  ["poor-audio", /\b(audio|sound|voice|noise|music|volume)\b/i],
  ["wrong-transition", /\b(transition|jump ?cut|continuity)\b/i],
  ["prompt-interpretation", /\b(ignored|misunderst\w*|prompt|instruction)\b/i],
];
const RATINGS = { excellent: "Excellent", acceptable: "Acceptable", needs: "Needs improvement", incorrect: "Incorrect result" };

const fromReason = (reason) => REASONS.filter(([, re]) => re.test(String(reason || ""))).map(([c]) => c);

// -> { outcome: "success" | "failed" | "flagged" | "unrated", failures: [{ category, source, severity, detail }] }
function judge(x) {
  const failures = [];
  const add = (category, source, severity, detail) => { if (!failures.some((f) => f.category === category && f.source === source)) failures.push({ category, source, severity, detail: String(detail || "").slice(0, 200) }); };
  if (x.status === "failed") add("generation-failed", "provider", "fail", x.error);
  for (const i of [...(x.qc?.issues || []), ...(x.filmIssues || [])]) {
    const category = i.category || QC_CODE[i.code];
    if (!category) continue;
    // a camera move is never evidence that the subject did the action
    if (i.code === "camera-only") { if (x.task === "action") add(category, "qc", "warning", i.problem); continue; }
    if (i.severity === "info") continue;
    add(category, i.film ? "film" : "qc", i.severity, i.problem);
  }
  const f = x.feedback, bad = f && (f.rating === "needs" || f.rating === "incorrect"), good = f && (f.rating === "excellent" || f.rating === "acceptable");
  if (bad) {
    const cats = fromReason(f.reason);
    for (const c of cats.length ? cats : ["unspecified"]) add(c, "user", f.rating === "incorrect" ? "fail" : "warning", f.reason);
  }
  for (const i of x.ai?.issues || []) if (CATEGORIES[i.category]) add(i.category, "ai", i.severity, i.reason);
  // a low film rating blames no shot: the cause may be the sound mix, the edit or one other shot
  const s = x.signals || {};
  let outcome;
  if (good) outcome = "success";
  else if (bad || x.status === "failed" || s.remade) outcome = "failed";
  else if (s.accepted || s.filmRating >= 4) outcome = "success";
  else if (failures.some((v) => v.severity === "fail")) outcome = "failed";
  else if (x.ai?.verdict === "good") outcome = "success";
  else if (failures.length) outcome = "flagged";
  else outcome = "unrated";
  return { outcome, failures };
}

module.exports = { CATEGORIES, RATINGS, QC_CODE, judge, fromReason };
