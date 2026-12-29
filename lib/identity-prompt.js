// Prompts for making new pictures of the SAME person from reference pictures: the body profiles ("poses"), the
// Realistic look and the Shorts cameo. Identity comes first: the reference is the source of truth, nothing is beautified, redesigned or invented.
// Written gender-neutral, and they keep the reference's medium: a photo stays an authentic photo, a 3D / anime / illustrated
// character stays in exactly that style (the identity rules apply to both).

// The wording comes from the owner's prompts, word for word (lib/prompt-library.js).
const house = require("./prompt-library");

// Who the subject is and what must not change.
const IDENTITY = [house.HEAD, house.INTERPRETATION, house.RECONSTRUCTION, house.OUTPUT].join("\n\n");

// Work out what the reference actually shows before drawing a new angle (selfies, mirror shots, sitting, side-on, partly hidden).
const ADAPTIVE = house.ADAPTIVE;

// How it must look: an authentic photograph for a photo, the same style for a drawn or 3D character.
const REALISM = [house.PHOTO_REALISM, house.KEEP_MEDIUM].join("\n\n");

// The eleven poses (full body front, both sides and back, three face close-ups, the face in side profile from both sides, the back of the head, half body): the camera angle and framing for each (they become the influencer's character sheet).
const VIEW_SHOT = {
  front:
    "REQUESTED VIEW: front portrait, head and upper chest. The person faces the camera straight on and looks into the lens, both ears equally visible, " +
    "neutral relaxed expression, natural upright posture. Preserve the exact facial identity, hairline and hairstyle.",
  // the face close-ups are turned only slightly: a true 90-degree profile made the model change the face's structure
  left:
    "REQUESTED VIEW: face close-up, head and upper chest, the head turned about 30 degrees towards screen-LEFT (a gentle three-quarter angle, NOT a side profile): " +
    "both eyes, both eyebrows and the full mouth stay clearly visible, the eyes look into the lens. Natural relaxed expression. " +
    "Keep the exact same face shape, jawline, nose, eyes, lips, skin tone, hairline and hairstyle as the reference; do not reshape any feature for the angle.",
  right:
    "REQUESTED VIEW: face close-up, head and upper chest, the head turned about 30 degrees towards screen-RIGHT (a gentle three-quarter angle, NOT a side profile): " +
    "both eyes, both eyebrows and the full mouth stay clearly visible, the eyes look into the lens. Natural relaxed expression. " +
    "Keep the exact same face shape, jawline, nose, eyes, lips, skin tone, hairline and hairstyle as the reference; do not reshape any feature for the angle.",
  // the side view is full body, so the face is small: it shows the body's depth without redrawing the face up close
  side:
    "REQUESTED VIEW: full-body side view framed head to toe, the whole body turned 90 degrees so it faces screen-RIGHT, standing naturally with relaxed arms, " +
    "feet fully visible. Keep the body's natural proportions, posture and the exact same hair, outfit and shoes. Camera at waist height with a natural perspective.",
  // the other full-body side: a video turns either way, so both sides are on the sheet
  side_left:
    "REQUESTED VIEW: full-body side view framed head to toe, the whole body turned 90 degrees so it faces screen-LEFT, standing naturally with relaxed arms, " +
    "feet fully visible. Keep the body's natural proportions, posture and the exact same hair, outfit and shoes. Camera at waist height with a natural perspective. " +
    "This is the other side of the same person, never a mirror image: the hair parting, any marks, moles or freckles and anything worn on one side stay on the same side of the head and body as in the reference. ",
  back: house.BACK + "\n\nREQUESTED VIEW: framed head to toe. The face must NOT turn towards the camera.",
  half:
    "REQUESTED VIEW: half-body portrait from the waist up, facing the camera, standing naturally with relaxed shoulders, both arms relaxed and both hands visible " +
    "and anatomically correct. Camera at chest height with a natural perspective. Preserve the exact facial identity, hairstyle, skin tone, shoulder width and upper-body proportions.",
  full: house.FULL,
  // a true side profile, as on a model's character sheet: kept as its own pose, so the slight-angle close-ups above stay as they are
  profile:
    "REQUESTED VIEW: face close-up in TRUE SIDE PROFILE, head and shoulders, the head and body turned 90 degrees so the face looks towards screen-LEFT: " +
    "only one eye is seen, the nose, lips and chin make a clean outline against the background, the ear is visible, the eyes look straight ahead (not at the camera). Calm relaxed expression. " +
    "It is the same person seen from the side: keep the exact nose shape and bridge, lip shape, chin, jawline, cheekbone, brow, skin tone, freckles or marks, hairline and hairstyle of the reference; " +
    "do not slim, lengthen or reshape any feature for the angle.",
  // the face's other side in true profile, so a head turn either way has its own reference
  profile_right:
    "REQUESTED VIEW: face close-up in TRUE SIDE PROFILE, head and shoulders, the head and body turned 90 degrees so the face looks towards screen-RIGHT: " +
    "only one eye is seen, the nose, lips and chin make a clean outline against the background, the ear is visible, the eyes look straight ahead (not at the camera). Calm relaxed expression. " +
    "It is the same person seen from the side: keep the exact nose shape and bridge, lip shape, chin, jawline, cheekbone, brow, skin tone, freckles or marks, hairline and hairstyle of the reference; " +
    "do not slim, lengthen or reshape any feature for the angle. This is the other side of the same person, never a mirror image: the hair parting, any marks, moles or freckles and anything worn on one side stay on the same side of the head and body as in the reference. ",
  // the hair from behind, close: how it is tied, its length and colour, so a shot from behind never changes the hairstyle
  backhead:
    "REQUESTED VIEW: close-up from directly BEHIND, the back of the head, neck and shoulders, framed like a head-and-shoulders portrait. The face is NOT seen and does not turn towards the camera. " +
    "Show exactly how the hair is worn (tied, loose, parted, its length, colour, texture and any strands), the back of the outfit at the shoulders and any necklace clasp or earrings that would show from behind.",
};

// Same backdrop for every pose so the set reads as one character sheet.
const SHEET =
  "Same outfit and accessories as the reference (where part of the outfit is not visible, continue it in the same style and colours). " +
  "Plain light-grey seamless studio background, soft even lighting, sharp focus, exactly ONE person, no text, no logo, no watermark. Vertical 9:16 framing.";

// The hair is taken from the picture only. A written description can be wrong about it (one said "a full fringe" for side-parted hair),
// and the picture model follows the words over the photo, so every face-on pose got a fringe. Sentences about hair are left out of the text.
const HAIR_WORDS = /\b(hair|hairstyle|fringe|bangs|ponytail|braids?|bun|curls?|parting|parted|locks)\b/i;
const withoutHair = (desc) => String(desc || "").split(/(?<=[.!?])\s+/).filter((x) => x.trim() && !HAIR_WORDS.test(x)).join(" ");
const HAIR =
  "HAIR: copy the hair ONLY from the reference picture, exactly: the same parting and side, the same length, waves and colour, and the forehead exactly as the picture shows it. " +
  "If the reference has no fringe or bangs, the forehead stays as uncovered as in the reference: never add a fringe, bangs or curtain bangs, never move the parting. Seen from another angle, it is the same hairstyle.";

/** The prompt for one pose of the character sheet. */
function viewPrompt(view, desc) {
  if (!VIEW_SHOT[view]) throw new Error("unknown view: " + view);
  const known = withoutHair(desc);
  return [
    IDENTITY,
    ADAPTIVE,
    known ? `Known details of this person (use them, but the reference picture wins if they disagree): ${known.slice(0, 600)}` : "",
    HAIR,
    house.forGender(VIEW_SHOT[view], house.genderOf(desc)),
    REALISM,
    SHEET,
    "Generate exactly ONE picture of this same individual from the requested viewpoint.",
  ].filter(Boolean).join("\n\n");
}

/** The Realistic look from your photo: a new photo of exactly you, same rules, nothing beautified. */
function realisticPrompt(extra) {
  return [
    IDENTITY,
    ADAPTIVE,
    extra ? `Extra details from the user: ${String(extra).slice(0, 600)}` : "",
    "REQUESTED VIEW: a natural, candid photo of this same person, head and shoulders, facing the camera and looking into the lens, eyes open, relaxed friendly " +
      "expression with a slight smile, both hands relaxed and out of frame or clearly visible, a new natural pose and framing (not a copy of the reference), " +
      "plain uncluttered background, soft natural daylight. Made to be animated by an AI video model.",
    "It MUST be a real photograph: an authentic phone or camera photo with natural skin texture, pores and any freckles, moles, blemishes or lines the person has. " +
      "No retouching, skin smoothing, slimming, larger eyes, whiter teeth, added make-up, younger look or beauty filter; no plastic or CGI look.",
    "Exactly ONE person, sharp focus, no text, logos or watermark. Vertical 9:16 framing.",
    "Generate exactly ONE photograph of this same individual.",
  ].filter(Boolean).join("\n\n");
}

// Where a line sits in the Short decides how a creator plays it.
const BEAT = {
  hook: "This is the HOOK, the first second of the video: stop the scroll. Lean in close to the lens, eyebrows up, wide intrigued eyes or a knowing half-smile, as if letting the viewer in on a secret.",
  point: "This is a teaching beat: confident and clear, like explaining to a friend who is genuinely curious.",
  payoff: "This is the PAYOFF, the last line: land it. A satisfied nod, a small smile or a 'mind-blown' look, open hands towards the camera, as if saying 'and that's it'.",
};

/**
 * Influencer cameo (Shorts maker, Pictures): the same person presenting one of the user's pictures, framed the way a
 * top short-form creator films an explainer. Images 1..refs are the person, the image after them is the subject being explained.
 * act: the AI's direction for this line (expression, energy, gestures); beat: hook, point or payoff.
 */
function cameoPrompt({ refs = 1, desc = "", narration = "", act = "", beat = "point" } = {}) {
  const subject = refs + 1;
  return [
    IDENTITY,
    refs > 1 ? `Images 1 to ${refs} all show this one person (image 1 is the main reference and wins if they disagree).` : "",
    ADAPTIVE,
    desc ? `Known details of this person (use them, but the reference pictures win if they disagree): ${String(desc).slice(0, 600)}` : "",
    `Image ${subject} is NOT a picture of the person to draw: it is the subject being explained.`,
    `REQUESTED VIEW: a frame from a professional short-form CONTENT CREATOR's explainer video (the "green screen" format of top TikTok / Reels / Shorts educators). ` +
      `The subject of image ${subject} fills the background like a big screen behind the creator, large, sharp and readable. ` +
      "The person is the creator: in the lower-middle foreground, framed from the waist or chest up, body angled slightly, face turned to the lens with direct eye contact, " +
      "mid-sentence and clearly talking, with a camera-ready, expressive face and a natural creator gesture: pointing at it over the shoulder or to the side, presenting it with an open palm, " +
      "or counting a point on the fingers. One natural, anatomically correct hand in the gesture.",
    BEAT[beat] || BEAT.point,
    act ? `Director's note for this line (show the expression and gesture of its FIRST beat, the moment the line starts): ${String(act).replace(/\s+/g, " ").slice(0, 400)}` : "",
    `FAITHFUL SUBJECT: keep what image ${subject} shows exactly as it is (the same objects, shapes, colours, layout, labels, numbers and text). Do not redraw it as something else, ` +
      "add to it or invent details. If it is a chart, diagram, screenshot or document, show its content unchanged, and do not let the person cover the important parts.",
    narration ? `What is being said at this moment (for the gesture and expression only; do NOT write it in the picture): "${String(narration).replace(/\s+/g, " ").slice(0, 300)}"` : "",
    "Creator lighting: a soft, flattering key light on the face with a small round catchlight in the eyes, a gentle rim light separating them from the background, " +
      "shot on a modern phone front camera, crisp focus on the face.",
    REALISM,
    "Same outfit and accessories as image 1. Exactly ONE instance of this person. Add no text, captions, logos, UI or watermark. " +
      "Vertical 9:16 framing, with the face in the middle band of the picture, clear of the top fifth and the bottom third (captions go there).",
    "Generate exactly ONE picture.",
  ].filter(Boolean).join("\n\n");
}

/**
 * Talking cameo (Shorts maker, Pictures): the cameo picture is the first frame of a short clip in which the same person
 * delivers the line like a full-time short-form creator. Silent: the influencer's voice is laid over it.
 */
function cameoTalkPrompt({ desc = "", narration = "", act = "", beat = "point" } = {}) {
  return [
    "A professional short-form content creator filming a talking-head explainer for TikTok / Reels / Shorts, straight into a phone camera, in one take. " +
      "The person in the first frame is the creator, the picture behind them is what they are explaining.",
    "Creator delivery: locked, direct eye contact with the lens; high, natural energy and punchy pacing; the mouth clearly speaking the whole time; " +
      "an expressive face that changes with the words (eyebrow raises on the surprising part, a quick smile, a knowing look); head nods and small leans toward the lens on the key word; " +
      "beat gestures that hit the emphasis; and illustrative hand gestures that SHOW the idea (counting points on fingers, pointing back at the exact part of the picture being talked about, " +
      "shaping size, movement or a before-and-after with the hands). Every gesture is purposeful and matches the words, never random waving.",
    BEAT[beat] || BEAT.point,
    narration ? `They are saying exactly these words, at a natural speaking pace, starting a quarter of a second in: "${String(narration).replace(/\s+/g, " ").slice(0, 300)}" ` +
      "(do NOT show them as text). Face, head and hands follow the words as they are spoken: each expression and gesture lands on the word it belongs to." : "",
    act ? `Director's timing notes (do each action on the quoted words): ${String(act).replace(/\s+/g, " ").slice(0, 400)}` : "",
    desc ? `The creator: ${String(desc).slice(0, 400)}` : "",
    "Camera: handheld phone feel with a slight natural sway and a subtle slow push-in toward the face, flattering soft key light, the background picture stays sharp. " +
      "Keep exactly the same face, hair, body and clothes as the first frame for the whole clip; anatomically correct hands with five fingers. " +
      "The picture behind keeps its exact content, text and layout. No cuts, no new people, no on-screen text, captions, stickers or logos.",
  ].filter(Boolean).join(" ");
}

module.exports = { IDENTITY, ADAPTIVE, REALISM, VIEW_SHOT, BEAT, viewPrompt, realisticPrompt, cameoPrompt, cameoTalkPrompt };
