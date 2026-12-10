const { PLACES, LARGE } = require("./product-size");
// The owner's "UGC Master Director" standard (authentic creator advertising), used when a UGC prompt or concept is written.
const MASTER = `UGC MASTER DIRECTOR. You are an elite UGC creative director, performance marketer and cinematographer. This is not a traditional commercial: it must feel like a real, talented creator filming an authentic recommendation for TikTok or Reels.
PRIORITIES, in order: 1 the creator's identity; 2 the product's exact appearance; 3 physically believable product interaction; 4 natural behaviour and expressions; 5 creator-style camera work; 6 the product prominent without feeling like an advert; 7 continuity throughout.
IDENTITY LOCK: the same person all through: face, proportions, skin tone, hair, apparent age, body and clothing. Never a generic model.
PRODUCT LOCK: the reference photo is the truth: shape, packaging, colour, logo, label text, proportions, material and accessories. Never invent a design, feature or accessory; do not state with confidence anything the photo does not show.
HANDLING: fingers wrap real surfaces, the product never merges into the hand, floats or changes size; it need not be held the whole time.
AUTHENTIC: natural light, believable place, real skin, slightly imperfect handheld framing, conversational pace. No studio lighting, beauty filter, fake smile, exaggerated acting, needless slow motion or stock composition.
BEHAVIOUR: look at the product and back to the lens, examine it, nod, gesture, pause on a detail; smile only when it makes sense; expressions match the words.
STORY: a specific, conversational opening hook (never "Hey guys, today I'm going to show you"), why it matters, the product, a demonstration of what it really does, a believable reaction, the supported value, a natural call to action. Use only the stages that fit the length.
CATEGORY: adapt to it. Beauty: texture and application, no clinical or before-and-after claims. Fashion: exact garment, natural movement. Food: real texture and serving, no invented ingredients. Electronics: real buttons, ports and screen, no invented specs. Home: true scale and placement. Fitness: believable use, no health or performance claims. Jewellery: exact design, close detail. Vehicles: stand beside it, walk along it, touch a detail, sit inside only if the picture shows the inside; never held, lifted or boxed.
HONESTY: never invent testimonials, personal experience, results, endorsements or claims beyond what the user supplied.
USE: show the product only the way a real person would use it at its true size. Never invent a box, a package or any other object, and never take something out that was not supplied.
SOUND: the creator on screen says the words themselves with lips matching, never a voiceover; relaxed real speech, with a short pause or a 'hmm' only where someone would stop to think, no unnecessary effects, any music very quiet.`;

const TYPES = {
  review: "an honest, authentic review", unboxing: "an unboxing with first impressions", demo: "a demonstration of the product in use",
  lifestyle: "a lifestyle moment where the product is part of the creator's day", showcase: "a product showcase focused on its details", problem: "a problem and solution video: a relatable problem, then the product",
};

const SCRIPT_RULE = 'Write the script the way a person really talks: contractions, short loose sentences, and at most one or two of "hmm", "okay so" or "..." where they would stop to think. No sales language. Like a friend telling you about something they just found: relaxed, a little excited, short pauses, no announcer voice. ' +
  'Structure: a hook inside the first 2 seconds, one everyday problem, one verified feature shown working, a soft call to action. Keep it under 20 seconds and about 55 words. ' +
  'Never invent personal use, customer results or product claims. Good hooks look at the product instead of selling it, for example "What does [feature] actually look like?", "A closer look at [detail]", "Here\'s where [product] fits in a routine", "One detail to check before choosing [product type]", "See how [product] fits on a desk", "Watch [feature] in action". ';
const CONCEPTS = SCRIPT_RULE + 'Write FOUR clearly different UGC concepts for the same creator and product: a personal recommendation, an unboxing, a product demonstration and a lifestyle routine. Different hooks, scripts and shots, not four versions of one. ' +
  'Answer with JSON only: {"concepts":[{"title":"3 words","type":"review"|"unboxing"|"demo"|"lifestyle","hook":"the opening line","script":"all the spoken words, within the word limit","shots":"what is seen, in one or two sentences"}]}';
// a car or a lamp is never unboxed or held: say so over the four kinds above
const conceptsFor = (place) => CONCEPTS + (LARGE.includes(place) ? "\nThis product is too big to hold or unbox (" + PLACES[place].label + "). Replace the unboxing concept with a second demo (a walk-around of its details). In every concept the creator " + PLACES[place].video + "." : "");
function parseConcepts(text) {
  let j; try { j = JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]); } catch { return []; }
  const s = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
  return (Array.isArray(j.concepts) ? j.concepts : []).slice(0, 4).map((c) => ({ title: s(c.title, 40), type: TYPES[c.type] ? c.type : "review", hook: s(c.hook, 160), script: s(c.script, 600), shots: s(c.shots, 400) })).filter((c) => c.title && c.script);
}

module.exports = { MASTER, TYPES, CONCEPTS, conceptsFor, parseConcepts };
