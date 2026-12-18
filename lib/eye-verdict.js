// Are the eyes shown open, and how sure is the check? The two numbers come from a picture model (0 to 1 each); this turns them into a
// decision. Below the threshold the swap does not trust the eyes and hides them behind sunglasses instead.
const OPEN = () => Number(process.env.SWAP_EYE_OPEN || 0.7);   // how open counts as open
const CONF = () => Number(process.env.SWAP_EYE_CONF || 0.75);  // how sure the check must be

const unit = (x) => { x = Number(x); return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0; };

// one reading: { openness, confidence } -> true when the eyes are open and the check is sure of it
function confident(e, open = OPEN(), conf = CONF()) {
  return !!e && unit(e.openness) >= open && unit(e.confidence) >= conf;
}

// readings for several frames: [{ frame (1-based), openness, confidence }] -> the best frame to build the face on.
// A frame that is open but unsure never beats one that is open and sure, because openness is weighted by confidence.
function bestFrame(list, count, open = OPEN(), conf = CONF()) {
  let best = null;
  for (const e of Array.isArray(list) ? list : []) {
    const frame = Math.round(Number(e && e.frame));
    if (!(frame >= 1 && frame <= count)) continue;
    const r = { frame, openness: unit(e.openness), confidence: unit(e.confidence) };
    r.score = r.openness * r.confidence;
    if (!best || r.score > best.score) best = r;
  }
  if (!best) return { frame: 0, openness: 0, confidence: 0, score: 0, confident: false };
  return { ...best, confident: confident(best, open, conf) };
}

module.exports = { confident, bestFrame, unit, OPEN, CONF };
