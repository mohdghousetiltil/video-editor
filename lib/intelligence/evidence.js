// How much a finding can be trusted, and where its examples come from. The same thresholds everywhere. These describe
// how many production examples agree, not statistical proof: the shots were not made under controlled conditions.
const LEVELS = ["insufficient", "preliminary", "supported", "strong"];
const LABELS = { insufficient: "Insufficient evidence", preliminary: "Preliminary", supported: "Supported", strong: "Strong evidence" };
const MIN_JUDGED = 5; // nothing is ranked on fewer judged examples than this

// a measured rate (a model's results for a kind of shot): only the number of judged examples counts
const forSample = (judged) => (judged >= 20 ? "strong" : judged >= 10 ? "supported" : judged >= MIN_JUDGED ? "preliminary" : "insufficient");
// a repeated observation (a lesson): n examples for it, `against` similar shots that went the other way
function forPattern({ n, against = 0, byUser = 0 }) {
  const total = n + against, share = total ? n / total : 0;
  if (total >= 12 && n >= 8 && share >= 0.7 && byUser >= 3) return "strong";
  if (total >= MIN_JUDGED && n >= 3 && share >= 0.6) return "supported";
  return n >= 2 ? "preliminary" : "insufficient";
}

// offline results (fixed datasets, rules measured on instructions) are never evidence of how a video came out
const isProduction = (x) => x.origin !== "offline";
const userRated = (x) => !!x.feedback || !!x.signals?.filmRating || x.signals?.accepted === true;
function sourcesOf(x) {
  if (!isProduction(x)) return ["offline"];
  return ["production", userRated(x) && "user", (x.remakeOf || x.signals?.remade) && "remake", (x.filmId || x.signals?.filmRating) && "film", x.ai && "ai-judge"].filter(Boolean);
}

module.exports = { LEVELS, LABELS, MIN_JUDGED, forSample, forPattern, isProduction, userRated, sourcesOf };
