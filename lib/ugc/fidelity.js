// The product fidelity check: a made picture (another angle of the product, or a scene with the creator using it) is compared
// with the real product photo by a vision model before anything is filmed from it. A picture whose product has a different
// shape, colour, logo or label text, or garbled words, is rejected: it is made once more, and if it fails again it is not
// used (the shot falls back to a picture that keeps the real product). A missing or failing checker never blocks the ad.
const clean = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

const ASK = "You check product fidelity for an advertisement. Image 1 is the REAL product photo. Image 2 is a picture made by AI that must show the exact same product. " +
  "Compare only the product itself: its shape and proportions, colours, material, logo, and every printed word on it. " +
  "It FAILS when the product in image 2 is a different or redesigned item, the logo changed, label words are invented, misspelled, garbled or mirrored, or parts were added or removed. " +
  "A different angle, light, background, crop, or a side of the label that image 1 does not show is NOT a failure; words too small to read in image 2 are not a failure if what is readable matches. " +
  "SIZE: when what image 2 should show gives the product's TRUE SIZE, it FAILS if the product is clearly bigger or smaller than that next to the hand and face (a small item drawn as long as the hand, or held so close it looks huge). " +
  "If image 2 should show no product and shows none, it passes. " +
  "Image 2 must be ONE natural photograph: it FAILS when it is a collage, a split screen, a double exposure, a frame inside the frame, or shows the product photo pasted flat on top of a scene. When what image 2 should show says hands only, it FAILS if any face is visible. " +
  'Reply with ONLY JSON: {"ok":true|false,"score":0-10,"why":"one short sentence: what differs, or empty"}';

function messages(real, made, note = "") {
  return [{ role: "user", content: [{ type: "text", text: ASK + (note ? " What image 2 should show: " + clean(note, 300) : "") }, { type: "image_url", image_url: { url: real } }, { type: "image_url", image_url: { url: made } }] }];
}
/** -> { ok, score, why } or null when the answer cannot be read */
function parse(text) {
  let j;
  try { const s = String(text); j = JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)); } catch { return null; }
  if (!j || typeof j.ok !== "boolean") return null;
  const score = Math.max(0, Math.min(10, Number(j.score) || 0));
  return { ok: j.ok && score >= 6, score, why: clean(j.why, 200) };
}
// look: ({messages}) -> {text, cost}. -> { ok, score, why, cost } ; ok is true when no checker could judge (never blocks)
async function check(look, real, made, note = "") {
  if (!look) return { ok: true, unchecked: true, cost: 0 };
  try {
    const r = await look({ messages: messages(real, made, note) });
    const v = parse(r.text);
    return v ? { ...v, cost: Number(r.cost) || 0 } : { ok: true, unchecked: true, cost: Number(r.cost) || 0 };
  } catch { return { ok: true, unchecked: true, cost: 0 }; }
}

// the same check for the creator: a scene picture must show the same person as their photo, or the ad has a stranger in it
const FACE_ASK = "You check that an advertisement keeps the same person. Image 1 is the REAL photo of the creator. Image 2 is a picture made by AI that must show exactly the same person. " +
  "Compare the face: face shape, eyes, eyebrows, nose, lips, jawline, skin tone and hairline, and the hair. " +
  "It FAILS when the person in image 2 could be someone else, when the face is turned away, in full side profile or hidden so you cannot tell it is the same person, or when there are two people who both look like the creator. " +
  "A different expression, pose, light, place or a three-quarter view of the same face is NOT a failure. " +
  'Reply with ONLY JSON: {"ok":true|false,"score":0-10,"why":"one short sentence: what differs, or empty"}';
async function checkFace(look, real, made) {
  if (!look || !real) return { ok: true, unchecked: true, cost: 0 };
  try {
    const r = await look({ messages: [{ role: "user", content: [{ type: "text", text: FACE_ASK }, { type: "image_url", image_url: { url: real } }, { type: "image_url", image_url: { url: made } }] }] });
    const v = parse(r.text);
    return v ? { ...v, cost: Number(r.cost) || 0 } : { ok: true, unchecked: true, cost: Number(r.cost) || 0 };
  } catch { return { ok: true, unchecked: true, cost: 0 }; }
}

module.exports = { ASK, FACE_ASK, messages, parse, check, checkFace };
