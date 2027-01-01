// Failure recovery (Nova Film Director blueprint, Phase 3, capability 4): when a shot fails, say why in one class, pick a fix
// that is DIFFERENT from what was already tried, remake only the part that failed, never let a worse take replace a passed
// one, and hand over to the owner when the per-shot limit, the contingency or a safety refusal says so. Rules only.
//
//   model       the model refused a generated person, was down, or timed out (lib/ugc/failure.js decides which)
//   policy      the model refused what the shot shows: STOP. Another model is never used to get round a safety block.
//   prompt      the shot shows the wrong thing (wrong action, wrong subject, missing event)
//   motion      frozen, warped, melted, a camera that only drifts
//   continuity  the face, costume or prop changed from the bible
//   label       the product's name, label or logo is wrong
//   rendering   the join or export broke
//   audio       a line is missing, cut, clipped or said by the wrong mouth
//   technical   the file itself is unreadable or the wrong size
//   budget      a cap or the credit bank said no: nothing else is tried

const failure = require("./ugc/failure");

const CLASSES = ["model", "policy", "prompt", "motion", "continuity", "label", "rendering", "audio", "technical", "budget"];
// what QC's own words say, in order (the first that fits)
const SIGNS = [
  ["label", /\b(label|logo|brand(ing)?|packag\w*|wordmark|product (name|text)|wrong (text|spelling)|misspel\w*|garbled text)\b/i],
  ["continuity", /\b(identity|face changed|different (person|face|woman|man)|costume|outfit|hair changed|prop (changed|missing)|continuity)\b/i],
  ["audio", /\b(line (is )?missing|missing line|no (audio|sound|voice)|clipp\w*|lip ?sync|wrong mouth|cut off (mid|the line)|silent|muffled|voice)\b/i],
  ["motion", /\b(frozen|freez\w*|warp\w*|melt\w*|morph\w*|jitter\w*|flicker\w*|static|stall\w*|camera[- ]only|extra (finger|limb|arm|hand)s?|broken (hand|finger|limb|face))\b/i],
  ["rendering", /\b(join|stitch|export|render(ing)?|transition|concat\w*)\b/i],
  ["technical", /\b(unreadable|damaged|corrupt\w*|resolution|aspect|fps|duration|file)\b/i],
  ["prompt", /\b(wrong (action|subject|place|shot)|doesn'?t show|does not show|not shown|missing (event|action|product)|off[- ]brief|shows the wrong)\b/i],
];

/** One class for a fault, from a provider error (message, status) or QC's own words. */
function classify({ error = "", status, qc = "" } = {}) {
  if (error || status) {
    const c = failure.classify(error, status);
    if (c === "refused_policy") return "policy";
    if (c === "budget") return "budget";
    if (["refused_person", "timeout", "outage"].includes(c)) return "model";
  }
  const text = String(qc || error || "");
  for (const [cls, re] of SIGNS) if (re.test(text)) return cls;
  return error ? "model" : "prompt";
}

// the fixes for each class, the cheapest and most likely first; each is tried once per shot
const STRATEGIES = {
  model: [
    { fix: "next_model", what: "film it on the next model that can make this shot", remake: "shot" },
    { fix: "shorter", what: "ask for a shorter clip", remake: "shot" },
  ],
  prompt: [
    { fix: "sharper_prompt", what: "say the one action and subject first, in plain words, and drop the rest", remake: "shot" },
    { fix: "start_frame", what: "make the start picture first, then animate it", remake: "shot" },
    { fix: "next_model", what: "film it on the next model", remake: "shot" },
  ],
  motion: [
    { fix: "trim", what: "cut the bad frames off the end, free", remake: "trim", free: true },
    { fix: "steadier_move", what: "a steadier, simpler camera move", remake: "shot" },
    { fix: "shorter", what: "a shorter clip with one action", remake: "shot" },
  ],
  continuity: [
    { fix: "bible_frame", what: "start from the bible's reference picture of the person or prop", remake: "shot" },
    { fix: "sharper_prompt", what: "name the fixed costume and prop words from the bible first", remake: "shot" },
  ],
  label: [
    { fix: "real_photo", what: "use the real product photo as the start picture", remake: "shot" },
    { fix: "hide_text", what: "turn the product so the label is not read, and show the real label in a still insert", remake: "shot" },
  ],
  rendering: [{ fix: "rejoin", what: "join the film again from the same clips, free", remake: "join", free: true }],
  audio: [
    { fix: "revoice_line", what: "voice only that line again", remake: "line" },
    { fix: "retime", what: "move the line so it fits inside its shot, free", remake: "join", free: true },
  ],
  technical: [{ fix: "refetch", what: "fetch the file again, free", remake: "file", free: true }, { fix: "rejoin", what: "join again", remake: "join", free: true }],
  policy: [],
  budget: [],
};
const LIMIT = 2; // remakes per shot before the owner decides, as today

/**
 * The next thing to do for a failed shot.
 * tried: the fixes already used on this shot. remakes: paid remakes so far. room: is there contingency left for a paid fix.
 * Returns { action: "fix", fix, what, remake, free } or { action: "stop" | "escalate", why }.
 */
function next({ cls, tried = [], remakes = 0, room = true, limit = LIMIT } = {}) {
  if (cls === "policy") return { action: "stop", why: "The model refused what this shot shows. VD0 never gets round a safety block with another model; the shot needs changing." };
  if (cls === "budget") return { action: "stop", why: "A spending cap or the credit balance said no. Nothing else is tried." };
  const left = (STRATEGIES[cls] || STRATEGIES.prompt).filter((s) => !tried.includes(s.fix));
  const free = left.find((s) => s.free);
  if (free) return { action: "fix", ...free }; // a free fix is always tried first, and never counts against the limit
  if (remakes >= limit) return { action: "escalate", why: `This shot has had ${remakes} remakes. You decide whether to try again, change it, or keep what there is.` };
  if (!room) return { action: "escalate", why: "The contingency for this production is used up. More needs your OK." };
  if (!left.length) return { action: "escalate", why: "Every fix for this kind of fault has been tried once." };
  return { action: "fix", ...left[0] };
}

/**
 * Which take stays: a new take replaces the kept one only when it passes where the kept one didn't, or both pass and the
 * new one scores higher. A worse take never replaces a passed one. Takes: { id, passed, score }.
 */
function keep(kept, fresh) {
  if (!kept) return fresh;
  if (!fresh) return kept;
  if (fresh.passed && !kept.passed) return fresh;
  if (kept.passed && !fresh.passed) return kept;
  return (Number(fresh.score) || 0) > (Number(kept.score) || 0) ? fresh : kept;
}

/** One line for the production record and the Intelligence store: what failed, why, what was tried, what happened. */
function attempt({ shot, cls, fix, ok, cause = "" }) {
  return { shot, class: cls, fix: fix || null, ok: !!ok, ...(cause ? { cause: String(cause).slice(0, 200) } : {}), lesson: ok && fix ? `${cls} faults: "${fix}" worked` : null };
}

module.exports = { CLASSES, STRATEGIES, LIMIT, classify, next, keep, attempt };
