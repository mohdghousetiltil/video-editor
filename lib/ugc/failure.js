// Why a shot failed, in one of a few classes, so each gets the right answer (Commercial Director audit, step 1.4):
//   refused_person  the model will not draw a generated person's face or likeness (a limit of that model, e.g. Veo's person
//                   generation setting). Another model that can draw people may make the same shot.
//   refused_policy  the model refused what the shot shows. It stops here: another model is never used to get round a
//                   safety block, and the owner is told.
//   budget          a cap or the credit bank said no. Nothing else is tried.
//   timeout         no answer in time. The take is not resent by itself (it may still be charged).
//   outage          the service is down or overloaded (the OpenRouter layer already falls back to the same model elsewhere).
//   failed          anything else.
// Rules only, no network.
const SAFETY = /\b(child|children|minor|kid|underage|teen|sexual|nudity|nude|explicit|violen|gore|weapon|hate|harass|self[- ]?harm|suicide|drug|terror|extremis)/i;
const PERSON = /person generation|persongeneration|refused this person|real person|(a |the )?person'?s? (face|likeness)|\bfaces?\b|likeness|celebrit|public figure|famous (person|people)|identifiable (person|people)/i;
const POLICY = /safety|content (polic|filter|moderat)|moderat|prohibit|violat|responsible ai|\brai\b|support code|not allowed|blocked|filtered|policy|guideline|sensitive|can.?t (be )?(process|generat)|refus/i;
const BUDGET = /\bcap\b|budget|spending limit|credit|insufficient (funds|balance)|payment required|quota/i;
const TIMEOUT = /time[d ]? ?out|timeout|took too long|deadline/i;
const OUTAGE = /\b(502|503|504|529)\b|unavailable|overloaded|bad gateway|service (is )?down|econnreset|econnrefused|enotfound|socket hang up|network error|fetch failed/i;

function classify(message, status) {
  const m = String(message || "");
  if (status === 402 || BUDGET.test(m) && !POLICY.test(m)) return "budget";
  if (SAFETY.test(m)) return POLICY.test(m) || /refus/i.test(m) ? "refused_policy" : "failed";
  if (PERSON.test(m) && (POLICY.test(m) || /refus|reject|denied|stopped|won.?t|can.?t|cannot|unable|not (be )?(made|generated|drawn)/i.test(m))) return "refused_person";
  if (POLICY.test(m)) return "refused_policy";
  if (status === 408 || TIMEOUT.test(m)) return "timeout";
  if ([502, 503, 504, 529].includes(status) || OUTAGE.test(m)) return "outage";
  return "failed";
}

// what the owner is told for a class that is not moved to another model
const SAY = {
  refused_policy: "The model refused what this shot shows. It was not sent to another model: change the shot's words or picture, or make it with your own clip (Upload).",
  budget: "Stopped by your spending limit or credits. Nothing else was tried.",
  timeout: "The model did not answer in time. It was not sent again by itself, as it may still be charged: check History first.",
  outage: "The video service was down or busy. Try this shot again in a few minutes.",
};

module.exports = { classify, SAY };
