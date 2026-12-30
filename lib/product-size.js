// UGC: how big the advertised product really is decides how the influencer shows it. A vision model looks at the product photo
// (or the user picks), so a large item is not shrunk into someone's hand.
const PLACES = {
  one_hand: { label: "in one hand", frame: "She or he holds it in one hand at chest height, slightly toward the camera.", video: "holds it in one hand" },
  two_hands: { label: "in both hands", frame: "She or he holds it with both hands in front of the torso; it covers a good part of the upper body.", video: "holds it with both hands" },
  table: { label: "on a table", frame: "It stands on a table or counter in front of the person, who sits or stands behind it and gestures to it with one hand resting on it. The person does not lift it.", video: "sits beside it on the table and gestures to it without lifting it" },
  floor: { label: "standing on the floor", frame: "It stands on the floor and the person stands or crouches right next to it, one hand resting on it. The person does not lift it. Frame wide enough to show the whole product next to the person.", video: "stands next to it and gestures to it without lifting it" },
  vehicle: { label: "parked beside them", frame: "It is parked on the ground outdoors, on a driveway or quiet street, at full vehicle size. The person stands right beside it, one hand resting on it, and is clearly much smaller than a car. Frame wide enough to show the whole vehicle. Never a toy, a model or anything held.", video: "stands beside it and gestures to it" },
};
// too big to pick up: shown where it stands, never held or unboxed
const LARGE = ["table", "floor", "vehicle"];
const HAND_CM = 18;
// "she or he" is only wording for the image model; the person in the reference picture decides
const SIZE_PROMPT = "This photo shows a product that is being advertised. Using what the object is and any size printed on its packaging, estimate its real-world size. " +
  'Answer with JSON only: {"name":"short name","height_cm":number,"width_cm":number,"place":"one_hand"|"two_hands"|"table"|"floor"|"vehicle"}. ' +
  "place: one_hand if an adult easily holds it in one hand; two_hands if it needs both; table if it is shown standing on a table (appliances, large boxes); floor for furniture, lamps and anything about knee height or taller; vehicle for cars, motorbikes, scooters and bicycles.";

const cm = (v) => (Number.isFinite(+v) && +v > 0 && +v < 1000 ? Math.round(+v) : null);
function parseSize(text) {
  const m = String(text || "").match(/\{[\s\S]*\}/);
  let j; try { j = JSON.parse(m[0]); } catch { return null; }
  if (!PLACES[j.place]) return null;
  return { place: j.place, height: cm(j.height_cm), width: cm(j.width_cm), name: String(j.name || "").replace(/[^\w .,'&-]/g, "").slice(0, 60) };
}
// the lines the picture model gets: true size first, then how it is shown
function sizeLines(s) {
  const dims = s.height ? `Its real size is about ${s.height} cm tall${s.width ? ` and ${s.width} cm wide` : ""}. ` : "";
  // a small thing held up to the camera is the one most often drawn too big (a real lipstick came out as long as the hand)
  const small = s.height && s.height < HAND_CM && ["one_hand", "two_hands"].includes(s.place)
    ? `It is small: shorter than the hand holding it (an adult hand is about ${HAND_CM} cm long, a face about 20 cm tall), held in the fingers with most of the hand visible, at a natural distance, never brought close to the lens to look bigger and never enlarged to make the label readable. ` : "";
  return `TRUE SIZE: ${dims}Show it at that real size compared with the person's head, hands and body. Never shrink a large product to fit in a hand and never enlarge a small one. ${small}${PLACES[s.place].frame}`;
}

module.exports = { PLACES, LARGE, SIZE_PROMPT, parseSize, sizeLines };
