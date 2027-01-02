// The Creative and Performance Director: formats, what the writer is asked, and the shot plan. The plan is worked out
// here without any AI, so the same script always gives the same shots and editing it costs nothing.
const { factSheet } = require("./product");
const creator = require("./creator");
const { PLACES, LARGE } = require("../product-size");

const FORMATS = {
  first_impressions: "First impressions", demo: "Demonstration", problem_solution: "Problem and solution", unboxing: "Unboxing",
  tutorial: "Tutorial", comparison: "Comparison", lifestyle: "Lifestyle", educational: "Educational",
  spokesperson: "Founder or spokesperson", features: "Feature breakdown", hybrid: "Hybrid UGC: a story told over the creator, hands-on demonstration and everyday use", talk: "Talking with the product: one selfie talk with the product by the face, one close look at it working", faq: "FAQ", testimonial: "Testimonial (your supplied experience only)",
};
// the visual look is separate from the format; each is a colour grade used in post
const LOOKS = {
  natural_daylight: { label: "Natural daylight", scene: "natural daylight by a window", params: { contrast: 6, vibrance: 8, shadows: 8, highlights: -10 } },
  warm_lifestyle: { label: "Warm lifestyle", scene: "warm late-afternoon light at home", params: { temperature: 12, vibrance: 12, contrast: 6, highlights: -10, shadows: 10 } },
  clean_commercial: { label: "Clean commercial", scene: "bright, clean, even light in a tidy space", params: { exposure: 6, contrast: 10, whites: 8, vibrance: 8, sharpen: 12 } },
  soft_indoor: { label: "Soft indoor", scene: "soft indoor lamp and window light", params: { contrast: -6, shadows: 14, highlights: -14, temperature: 5 } },
  outdoor_natural: { label: "Outdoor natural", scene: "open shade outdoors", params: { contrast: 8, vibrance: 14, highlights: -14, shadows: 10 } },
  premium_product: { label: "Premium product", scene: "controlled soft light with a calm dark background", params: { contrast: 16, saturation: -4, blacks: -10, highlights: -8, vignette: 16 } },
};
const DURATIONS = { "10-15": [10, 15], "20-30": [20, 30], "30-45": [30, 45], "45-60": [45, 60] };
const SHOT_TYPES = {
  talking_head: "Talking head", demo: "Demonstration", closeup: "Product close-up", broll: "B-roll", detail: "Product detail",
  unboxing: "Unboxing", environment: "Environment", reaction: "Reaction", narration: "Narration over product", cta: "Call to action", activity: "Doing something", endcard: "End card",
};
const DEFAULT_WPS = 2.5;

const spoken = (t) => String(t || "").replace(/\[pause\s*([\d.]*)\s*s?\]/gi, " ").replace(/\s+/g, " ").trim();
const wordCount = (t) => (spoken(t).match(/[\p{L}\p{N}']+/gu) || []).length;
const pauseSeconds = (t) => [...String(t || "").matchAll(/\[pause\s*([\d.]*)\s*s?\]/gi)].reduce((a, m) => a + Math.min(3, Number(m[1]) || 0.5), 0);
const speakingSeconds = (text, wps = DEFAULT_WPS) => +(wordCount(text) / Math.max(1, Math.min(4, wps || DEFAULT_WPS)) + pauseSeconds(text)).toFixed(1);

// formats that need something only the user can give
function formatBlock(format, brief = {}) {
  if (!FORMATS[format]) return "Pick a format.";
  if (format === "testimonial" && !String(brief.experience || "").trim()) return "A testimonial needs a real experience that you supply and are authorised to use. Add it in the brief, or pick another format.";
  if (format === "testimonial" && brief.speaker === "fictional") return "A fictional AI creator can't give a testimonial. Set the speaker to authorised spokesperson, or pick another format.";
  return null;
}
const SPEAKER = {
  fictional: "The speaker is a clearly fictional AI creator presenting the product. They are not a customer and have never used it.",
  spokesperson: "The speaker is an authorised spokesperson for the brand and speaks as the brand, not as a customer.",
};

// What real creators sound and look like (measured on real phone videos): the voice carries the emphasis, the face and head stay calm.
// Stored on a talking shot when the plan is built, so clips made before this was added keep matching their shots.
const TALK_DIRECTION = "Voice: engaged and expressive, quick, the small words light and rushed, every sentence a plain statement that falls to a lower pitch on its last word and never rises like a question, crisp consonants, no word mumbled. " +
  "Face: calm and mostly still, eyes steady on the lens, eyebrows level, no smiling on any word; the mouth opens wider only on stressed words. Head: upright and centred, no tilting or leaning, a small quick nod on stressed words. " +
  "Scene: the room is exactly as in the supplied picture for the whole clip, with the same background, the same camera distance and the same light, and nothing is added to or taken out of the room (no ring light, tripod, desk or plant that is not in the picture). " +
  "She starts speaking on the first frame and stops with the mouth closed after the last word. Audio: only the voice, close and dry, no echo, no music.";
const WRITE_RULES = "Spoken-line rules: end every sentence with a real full stop. Never chain sentences with commas, because every comma break then rises like a question. " +
  "No call-to-action lines about the platform (\"like and share\", \"follow me\", \"the algorithm\", \"comment below\"). " +
  "Write it the way it is said: numbers as words, American spelling, an acronym that is really said letter by letter written as letters (\"U G C\"), but a product or brand name always written as the whole word it is said as (SAY THE NAME), never split into letters, and no quote marks inside a line. About 22 to 38 words for every 10 seconds of speech.";
// What makes a clip flow, learned from a clip that did not: it asked for four things in four seconds (hold a notebook, turn away, bend
// to a side table, put it down), the face left the camera and the creator came back as a slightly different person. One action, at a
// calm pace, facing the camera, in a locked frame. Used for shots where nobody speaks to the camera.
const FLOW_DIRECTION = "Flow: ONE simple action only, done at a calm natural pace in a single unbroken motion from the first frame to the last, then a settled still hold for the final second. " +
  "Framed from the knees up so the face stays large and readable. The person stays mostly facing the lens: the head turns no further than a quarter turn and the back is never shown. " +
  "The camera is locked: no pan, no zoom, no drift. The background, furniture, lights and every object that is not being used never move, appear or change. " +
  "Scene: the room is exactly as in the supplied picture for the whole clip, with nothing added to or taken out of it (no ring light, tripod, desk or plant that is not in the picture). " +
  "Everything the person touches is already in the supplied picture, so nothing appears from off-screen. The face, hair and clothes stay exactly as in the picture from start to end.";
const FLOW_RULES = "Action rules for \"visual\": describe ONE simple action that fits the seconds of its shot (about 3 to 4 seconds for each step, so a 4 or 5 second shot has ONE step). " +
  "Never chain steps with 'then' or 'and then'. The person stays facing the camera: no turning away, no walking across the frame, no bending out of view. Keep to one place and use only what is already there. ";
const CTA_PATTERN = /\b(hit (the )?(like|subscribe)|like (and|&) (share|subscribe)|follow (me|for)|smash|the algorithm|comment (below|down|\w+ and)|send this to|share this (video|with))/i;
// words against the clip's length: measured on real creators and on the models, a clip needs about 22 to 38 words for every 10 s
function paceWarning(shot) {
  const n = wordCount(shot.dialogue), secs = Number(shot.duration) || 0;
  if (shot.speech !== "native" || !n || secs < 4) return null;
  const per10 = (n / secs) * 10;
  if (per10 > 38) return `${n} words in ${secs} s is too fast: the last words may be cut off. Shorten the line or make the shot longer (about 22 to 38 words for every 10 s).`;
  if (per10 < 20) return `${n} words in ${secs} s will sound halting, with long gaps. Add words or shorten the shot (about 22 to 38 words for every 10 s).`;
  return null;
}
// how much is asked of a shot with no speech: about three seconds for each step of the action
function actionWarning(shot) {
  const text = String(shot.movement || "").trim(), secs = Number(shot.duration) || 0;
  if (shot.speech === "native" || !text || secs <= 0) return null;
  const steps = text.split(/\s*(?:,|;|\bthen\b|\band then\b|\bafter that\b|\bbefore\b|\bwhile\b)\s*/i).filter((x) => x.split(/\s+/).length > 1).length;
  const room = Math.max(1, Math.floor(secs / 3));
  if (steps > room) return `${steps} actions in ${secs} s won't flow: the video rushes them and the person drifts. Keep ${room === 1 ? "one action" : room + " actions"} for this shot, or make it longer (about 3 s for each step).`;
  if (/\b(turns? (away|around)|back to (the )?camera|walks? (off|away|across)|bends? down|leaves? the frame|off.?screen)\b/i.test(text)) return "The person turns away or leaves the frame here. Keep them facing the camera so the face stays the same and the shot flows.";
  return null;
}
// plain-language notes on a spoken line that a real creator would not say that way (free, advisory)
function scriptWarnings(text) {
  const t = spoken(text), out = [];
  if (!t) return out;
  if (CTA_PATTERN.test(t)) out.push("This line asks for likes, shares or follows. Lines like that make the head tilt and the face over-act. Cut it, or make it a soft close.");
  if (t.split(/(?<=[.!?])\s+/).some((x) => (x.match(/,/g) || []).length >= 3 && x.split(/\s+/).length > 14)) out.push("A long sentence held together with commas will sound like one rising question. Use full stops.");
  if (/["\u201c\u201d]/.test(t)) out.push("Quote marks inside the spoken line can be read aloud or confuse the model. Remove them.");
  return out;
}

// Hybrid UGC, learned from real AI product ads that work: one natural voice tells a small story while the picture cuts every 2 to 4
// seconds between the creator, hands showing a real feature, the product itself and everyday use. Every cut shows the words said over it.
// an exact ad length (the Ad Maker's 10, 15, 20 or 30 s) wins over the Studio range: the voice fills it less the 2 s end card
const spokenRange = (brief) => (brief.seconds > 0 ? [Math.max(5, brief.seconds - 4), brief.seconds - 2] : DURATIONS[brief.duration] || DURATIONS["20-30"]);
const SHORT = 12; // under this the story is four shots: the hook, the reveal, the creator using it, the call to action
// A product ad is ONE complete review, not a set of product statements (learnt from a lipstick ad of four disconnected lines: a hook, the
// name, "it glides on", buy it). Every ad longer than SHORT follows these six beats, timed on the finished video; the 2 s end card closes it
// under the last words, so the spoken beats share the length less those 2 s. Each beat's words fill its seconds at the speaking pace.
const ARC = [
  ["hook", 3, "a relatable problem or a surprising observation the buyer knows, as a moment that can be pictured"],
  ["reveal", 3, "the product shown in hand and named, said exactly as SAY THE NAME gives it"],
  ["demo", 5, "the product really used on camera while this is said: it goes on, opens, works, the way the page describes it, the visual showing it happen"],
  ["review", 5, "what it is really like: texture, finish, feel or the verified benefits from the fact sheet, in plain words"],
  ["result", 2, "the outcome, seen on camera"],
  ["cta", 2, "a natural recommendation and where to get it (the call to action in the fact sheet, or Link below)"],
];
const END_CARD = 2;
/** The six beats for an ad of `seconds`, each with its seconds of speech and words at `wps`; null for a short ad. */
function storyArc(seconds, wps = DEFAULT_WPS) {
  const total = Number(seconds) || 0;
  if (total <= SHORT) return null;
  const spoken = total - END_CARD, scale = spoken / ARC.reduce((a, b) => a + b[1], 0);
  let at = 0;
  // the words leave a breath at the end of each scene (about 10%), so the lines fill the beats without running over
  return ARC.map(([beat, w, what]) => { const secs = +(w * scale).toFixed(1), from = at; at = +(at + secs).toFixed(1); return { beat, from, to: at, secs, words: Math.max(4, Math.round(secs * wps * 0.9)), what }; });
}
function arcBlock(brief = {}) {
  const arc = storyArc(brief.seconds, brief.wps || DEFAULT_WPS);
  if (!arc) return "";
  return `STORY (one complete product review in ${brief.seconds} s, never disconnected statements): write exactly ${arc.length} lines, one for each beat, in this order, each line one or two full sentences with about the words given so it fills its seconds without rushing: ` +
    arc.map((b, i) => `(${i + 1}) ${b.from} to ${b.to} s, ${b.beat}, about ${b.words} words: ${b.what}`).join("; ") +
    `. The last ${END_CARD} s are the product end card under the closing words. The lines read as one story told by one person, each beat leading into the next; never repeat a line or say the same thing twice.`;
}
const HYBRID_SHOTS = ["creator", "product", "hands", "lifestyle", "detail"];
// ---------- three creative concepts (Commercial Director, release 2) ----------
// The three scripts are three genuinely different concepts, not three wordings: emotional storytelling, a premium showcase of the product,
// and a direct-response ad. Each says why it works, the feeling it aims for and how hard it is to film. The Ad Maker keeps the one that fits
// best (or the owner picks, when the run asks for approvals); every concept keeps the facts, the beats and the length rules above.
const CONCEPT_TYPES = {
  emotional: "Emotional story: a small human moment the buyer feels; the product changes how that moment ends",
  premium: "Premium showcase: the product is the hero; slow, beautiful close looks at its finish, texture and details, calm confident words",
  direct: "Direct response: the problem in the first second, the product as the plain answer, one proof shown, a clear reason to act now",
};
const CONCEPT_RULE = "THE THREE SCRIPTS ARE THREE DIFFERENT CONCEPTS, in this order: (1) " + CONCEPT_TYPES.emotional + "; (2) " + CONCEPT_TYPES.premium + "; (3) " + CONCEPT_TYPES.direct +
  ". They differ in story, pictures, feeling and selling approach, not only in wording. Each script also gives \"concept_type\" (\"emotional\", \"premium\" or \"direct\"), " +
  "\"rationale\" (one sentence: why this concept sells this product to this audience), \"emotion\" (the one feeling it aims for, 1 to 3 words) and " +
  "\"complexity\" (\"simple\", \"moderate\" or \"involved\": how hard its shots are to film well). ";
function hybridMessages(product, brief, profile = {}) {
  const [lo, hi] = spokenRange(brief), wps = brief.wps || DEFAULT_WPS, short = brief.seconds > 0 && brief.seconds <= SHORT, arcOn = !!storyArc(brief.seconds, wps);
  const n = short ? [4, 4] : [Math.max(5, Math.round(lo / 2.8)), Math.max(7, Math.round(hi / 2.6))];
  const sys = "You are the creative director of authentic lifestyle UGC product ads: not a talking avatar, not a slideshow, not a flashy commercial. " +
    "The product is the main character, the creator is the storyteller and the edit connects them. One natural voice narrates one small story from start to end while the picture cuts between shots. " +
    "The story, in order: the hook (a relatable everyday problem or moment, said over the creator); the product revealed; a hands-on demonstration of what it really does; the product in everyday use; a close look at one or two verified details; a warm closing line with a clear call to action over a product hero shot. " +
    (arcOn ? `Write the ${storyArc(brief.seconds, wps).length} lines of the STORY below, one beat each; every line gets exactly one shot that shows those words: ` : `Write ${n[0]} to ${n[1]} lines. Each line is ONE short spoken phrase of 4 to 12 words (2 to 4 seconds) and gets exactly one shot that shows those words: `) +
    "PLAN THE STORY BEFORE THE WORDS: every shot is one whole beat with its own small story, a start, the action and where it ends (cap twisted off and set down; cream on the fingertips; smoothed over the cheek until it is gone), and the next shot picks up where it stopped. The beats together fit the length asked, so nothing has to be cut out and no action is stopped half way. " +
    "When the notes give REAL USE steps, the hands and lifestyle shots show those steps in that order, exactly as the page describes them, on the part of the body the page names. When they give a BEAUTY STORY, follow it: the persona opens the pack, takes it onto the fingers, puts it on that area and works it in, then touches the skin after. Say where it is from by name when a shop is given (\"It's the one from Sephora.\"). The feel after is said only in the page's own words. " +
    "\"creator\" (the creator in a natural moment, saying the phrase to the camera), \"product\" (the product alone, slow camera move, clean light), \"hands\" (hands using a real feature of the product, close), " +
    "\"lifestyle\" (the creator using or carrying the product in an everyday moment), \"detail\" (a close look at one verified detail; give its 2 to 4 word \"label\"). " +
    "Start with \"creator\", reveal with \"product\", end with \"creator\" or \"product\". Never two shots of the same kind in a row except hands. " +
    "The hook shows the creator in their own problem moment, reacting with the face towards the camera (no talking: the narrator speaks), and the problem is visible in that moment. Never show another brand's product, logo, computer or phone screen interface (no Windows, app or rival device); an old item of the same kind is plain and unbranded. " +
    "Shape the words like a friend's story, not a spec list: a feeling or moment the buyer recognises; the problem and finding this; the demo (it holding or doing the real things, each one shown as it is said); the benefit felt; one doubt answered (it doesn't look or feel like the usual kind); people notice. A specification is never read out: at most one short spec goes on a \"detail\" shot as its label. Close looks show the material and making (stitching, texture, zip, finish). " +
    "In \"creator\" and \"lifestyle\" shots the person's face stays towards the camera (three-quarter at most): never side profile or from behind, so the viewer always sees it is them. " +
    "\"visual\" says in one or two short sentences exactly what is seen from the start of the shot to its end, and it must show the phrase said over it: if the line says room for a bottle, the hands put the bottle in. Never a random scene. One simple action per shot. " +
    "The words are a voice note to a friend: contractions, plain words, no ad-speak, no superlatives. The phrases read as one flowing story, not a list. " +
    "The hook is specific and can be pictured: a real moment with a place, a time or a feeling (\"Third wash this week and it still feels like straw.\"), under 9 words, never a general statement (\"Dull hair can ruin a good day.\" is too vague). " +
    "When a line is about a problem, the \"visual\" must SHOW that problem plainly (dry, frizzy hair visible; the empty shelf), because a picture that shows no problem makes the line empty. " +
    "Every phrase says something concrete about this product: a fact from the sheet or a moment of use, never filler such as \"give your routine an option\". " +
    "The last line says exactly what to do and where, in plain words: use the call to action in the fact sheet, or \"Link below.\" if there is none. " +
    "Never invent specifications, reviews, results, experiences or claims; state only what the fact sheet allows. The narrator has not bought or used the product unless an authorised experience is given: tell the story as a relatable moment the viewer knows (you, your day), not as a claimed personal result. " +
    'Answer with JSON only: {"concept":"one sentence","audience":"who it is for","hooks":["5 different opening phrases"],' +
    '"scripts":[{"title":"3 words","angle":"one sentence","lines":[{"role":"opening"|"explaining"|"demo"|"closing","shot":"creator"|"product"|"hands"|"lifestyle"|"detail","text":"the spoken phrase","visual":"what is seen","label":"only on detail shots"}],"music":"upbeat"|"chill"|"lofi"|"ambient"|"cinematic"}]}. ' +
    "Give exactly three scripts with different stories and first phrases. " + CONCEPT_RULE + WRITE_RULES.replace(/About 22 to 38 words for every 10 seconds of speech\./, "");
  const user = [factSheet(product, { experience: brief.experience }), SPEAKER[brief.speaker] || SPEAKER.fictional,
    `LENGTH: ${lo} to ${hi} seconds, about ${Math.round(lo * wps)} to ${Math.round(hi * wps)} words in all.`,
    brief.faceless ? 'HANDS ONLY: the face is never seen. Use only "hands" (hands using a real feature, close), "lifestyle" (hands and body from the shoulders down using or carrying it in the moment, no face), "product" and "detail". The product is in the first shot. Never use "creator".' : "",
    short ? (brief.faceless ? 'SHORT AD: exactly 4 lines of 3 to 6 words, shots in this order: "lifestyle" (the hook moment with it), "hands" (the demo), "detail" or "product", and the call to action over "hands" with it.' : 'SHORT AD: exactly 4 lines of 3 to 6 words, shots in this order: "creator" (the hook), "product" (the reveal), "lifestyle" (the creator using it for real), and the call to action over "creator" holding or using it. No "detail" and no "hands" shot.') : "",
    brief.environment ? `SETTING: every shot happens in this one place, the same light and things around: ${brief.environment}. Each "visual" happens there.` : "",
    arcBlock(brief),
    brief.language ? `LANGUAGE: ${brief.language}.` : "", profile.personality ? `CREATOR PERSONALITY: ${profile.personality}.` : "",
    brief.notes ? `NOTES FROM THE USER: ${brief.notes}` : "", showRule(brief)].filter(Boolean).join("\n\n");
  return [{ role: "system", content: sys }, { role: "user", content: user }];
}
// Talking with the product (learned from a real creator's sunscreen Short): one person talks to the front camera with the product
// beside the face for nearly the whole ad, one close look shows it working, the hook calls out the viewer's exact problem, and the last
// line runs back into the first so it loops. The words are the viewer's (you, your skin), never an experience that was not supplied.
function talkMessages(product, brief, profile = {}) {
  const [lo, hi] = spokenRange(brief), wps = brief.wps || DEFAULT_WPS;
  const sys = "You write a creator's selfie talk that sells one product: one person talking straight to the front camera, holding the product beside their face with the label to the camera, in one real place. It sounds like a real person, not an ad: contractions, a loose 'so' or 'like' is fine, no announcer voice, no superlatives. " +
    "In this order: (1) a callout hook that names the viewer's exact problem in the first sentence, as 'If your ... when you ..., I have the fix for you.' (specific, a moment they know); (2) the product and the brand named; (3) who it is made for; (4) one key ingredient or feature and what it does, from the fact sheet; (5) the contrast with the usual kind; (6) the result in plain words, only what the fact sheet allows; (7) one bonus; (8) a short warm last line that runs straight back into the hook so the video loops (no 'link below'). " +
    "Mark exactly one line with role \"demo\": while it is said, a close shot shows the product working (its texture on the back of the hand, it in use); give that line a \"visual\". Every other line's \"visual\" is the person talking with the product by the face. " +
    "Speak to the viewer (you, your ...). The speaker has not used or bought the product unless an authorised experience is given: never say I have, I use, I tried, my skin, it changed my. " +
    `Write 5 to 9 lines of 5 to 14 words. Also give a "header": 3 to 7 words shown at the top of the screen for the whole video, saying who it is for or the problem (\"for skin that burns from sunscreen\"), never a claim or a superlative. ` +
    'Answer with JSON only: {"concept":"one sentence","audience":"who it is for","hooks":["5 different callout openings"],"scripts":[{"title":"3 words","angle":"one sentence","header":"the top text","lines":[{"role":"opening"|"explaining"|"demo"|"closing","text":"the spoken words","visual":"what is seen"}],"music":"chill"|"upbeat"}]} ' +
    "Give exactly three scripts with different callouts. " + CONCEPT_RULE + WRITE_RULES.replace(/About 22 to 38 words for every 10 seconds of speech\./, "");
  const user = [factSheet(product, { experience: brief.experience }), SPEAKER[brief.speaker] || SPEAKER.fictional,
    `LENGTH: ${lo} to ${hi} seconds, about ${Math.round(lo * wps)} to ${Math.round(hi * wps)} words in all.`,
    brief.environment ? `PLACE: ${brief.environment}.` : "", brief.language ? `LANGUAGE: ${brief.language}.` : "", profile.personality ? `CREATOR PERSONALITY: ${profile.personality}.` : "",
    arcBlock(brief),
    brief.notes ? `NOTES FROM THE USER: ${brief.notes}` : "", showRule(brief)].filter(Boolean).join("\n\n");
  return [{ role: "system", content: sys }, { role: "user", content: user }];
}
function writerMessages(product, brief, profile = {}) {
  if (brief.format === "talk") return talkMessages(product, brief, profile);
  if (brief.format === "hybrid") return hybridMessages(product, brief, profile);
  const [lo, hi] = brief.seconds > 0 ? spokenRange(brief) : DURATIONS[brief.duration] || DURATIONS["20-30"]; // an exact ad length: the voice fills it less the end card
  const wps = brief.wps || DEFAULT_WPS;
  const sys = "You are a UGC creative director. Write the way people really talk, like a friend telling you about something they just found: contractions, short loose sentences, no sales language, no announcer voice. " +
    "It should sound like a voice note to a friend: short sentences, a filler word or two (okay, so, honestly), no ad-speak, no superlatives (best, amazing, perfect, game-changer). " +
    "Each script is a small story with a start, a middle and an end, in this order: the hook inside the first 2 seconds; the moment the viewer feels the problem or the need; the product named and shown; one or two verified features, each shown working or held up close; why it matters to the viewer; and an ending that gives one concrete reason and says where to get it. " +
    "Every line moves the story on: never repeat a sentence or say the same thing twice in other words. The last line is a clear, friendly call to action, never a vague maybe. " +
    "\"text\" is ONLY the words said out loud. Never describe the camera, the framing or what the creator is doing (no \"I'm holding it\", \"facing the camera\", \"as you can see\", \"right here in my hand\"): that goes in \"visual\". " +
    "A line that states a product fact also gives \"label\": the fact as 2 to 4 words of on-screen text (for example \"Unsharpened plastic\"), shown as a graphic beside the creator. " +
    "Hooks are under 12 words and each takes a different angle: a confession, a question, a small complaint, a surprise, a \"nobody told me\". " +
    "Never invent specifications, ingredients, reviews, experiences, medical benefits, results, testimonials, certifications or guarantees. State only what the fact sheet allows. " +
    'Answer with JSON only: {"concept":"one sentence","audience":"who it is for","hooks":["5 opening lines, one for each angle"],' +
    '"scripts":[{"title":"3 words","angle":"one sentence","lines":[{"role":"opening"|"explaining"|"demo"|"closing","text":"one or two spoken sentences","visual":"what is seen","label":"2-4 words on screen, only on a line that states a product fact"}],"music":"upbeat"|"chill"|"lofi"|"ambient"|"cinematic"}]}. ' +
    "Give exactly three scripts that differ in angle, structure and first line, not in wording only. " + CONCEPT_RULE + WRITE_RULES + " " + FLOW_RULES;
  const user = [factSheet(product, { experience: brief.experience }), SPEAKER[brief.speaker] || SPEAKER.fictional,
    `FORMAT: ${FORMATS[brief.format] || FORMATS.demo}. LOOK: ${(LOOKS[brief.look] || LOOKS.natural_daylight).label}.`,
    `LENGTH: ${lo} to ${hi} seconds of speech at about ${wps} words a second (${Math.round(lo * wps)} to ${Math.round(hi * wps)} words).`,
    brief.language ? `LANGUAGE: ${brief.language}.` : "", profile.personality ? `CREATOR PERSONALITY: ${profile.personality}.` : "",
    brief.notes ? `NOTES FROM THE USER: ${brief.notes}` : "", showRule(brief), arcBlock(brief)].filter(Boolean).join("\n\n");
  return [{ role: "system", content: sys }, { role: "user", content: user }];
}

const s = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
// the product is shown the way it is really used (lib/ad-maker.js SHOWCASE): every line's "visual" follows the notes' HOW TO SHOW IT, never a person just holding it up
const showRule = (brief = {}) => /HOW TO SHOW IT/.test(brief.notes || "") ? 'SHOWING THE PRODUCT: the "visual" of the lines, in order, carry out HOW TO SHOW IT from the notes (a car seen from every side and from inside; a beauty product put on the skin on screen; decor placed in the room; a toy played with; a book opened and read). Nobody only holds the product up to the camera; trust WHAT IT REALLY IS over the page words. ' +
  'ONE STEP PER LINE: each "visual" shows ONE step of HOW TO SHOW IT, never several (about 3 s for each step; a real 10 s ad filmed a whole face wash in 3 s and it looked rushed, with no foam). ' +
  'When there are more steps than lines, keep the step that proves it works (the foam or texture on the skin, the product doing its job) and leave the others out.' : "";
const ROLES = ["opening", "explaining", "demo", "closing", "activity"];
// words that describe the shot instead of being said: "I am holding it facing the camera now" was spoken in a real ad
const STAGE = /\b(i am|i'm|im) (now )?(holding|showing|facing|pointing|looking at|turning)\b|\b(facing|into|at|to) (the )?(camera|lens)\b|\bin (the )?frame\b|\bas you can see\b|\b(right )?here in my hand\b|\bon screen now\b/i;
function unstage(text) {
  const parts = String(text || "").split(/(?<=[.!?])\s+/), kept = parts.filter((p) => !STAGE.test(p)), dropped = parts.filter((p) => STAGE.test(p));
  return { text: kept.join(" ").trim(), dropped: dropped.join(" ").trim() };
}
function cleanScript(x = {}) {
  const lines = (Array.isArray(x.lines) ? x.lines : []).map((l) => {
    const u = unstage(s(l?.text, 400)), visual = [s(l?.visual, 240), u.dropped].filter(Boolean).join(" ").slice(0, 240);
    return { role: ROLES.includes(l?.role) ? l.role : "explaining", text: u.text, visual, ...(l?.label ? { label: s(l.label, 40).replace(/["“”]/g, "") } : {}), ...(HYBRID_SHOTS.includes(l?.shot) ? { shot: l.shot } : {}), ...(l?.place ? { place: s(l.place, 30) } : {}) };
  }).filter((l) => l.text || (l.role === "activity" && l.visual)).slice(0, 16); // a silent activity shot is only a picture of what is done
  const ct = String(x.concept_type || x.conceptType || "").toLowerCase().trim();
  const concept = CONCEPT_TYPES[ct] ? { type: ct, rationale: s(x.rationale, 240), emotion: s(x.emotion, 40), complexity: ["simple", "moderate", "involved"].includes(x.complexity) ? x.complexity : "" } : null;
  return { title: s(x.title, 60) || "Script", angle: s(x.angle, 200), lines, music: s(x.music, 20), ...(x.header ? { header: s(x.header, 60).replace(/["“”]/g, "") } : {}), ...(concept ? { concept } : {}) };
}
function parseWriting(text) {
  let j; try { j = JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]); } catch { return null; }
  const scripts = (Array.isArray(j.scripts) ? j.scripts : []).map(cleanScript).filter((x) => x.lines.length).slice(0, 3);
  if (!scripts.length) return null;
  const hooks = [...new Set((Array.isArray(j.hooks) ? j.hooks : []).map((h) => s(h, 200)).filter(Boolean))].slice(0, 6);
  return { concept: s(j.concept, 300), audience: s(j.audience, 200), hooks, scripts };
}
// a script the user typed: one line per sentence group, first = opening, last = closing
function scriptFromText(text) {
  const lines = String(text || "").split(/\n+/).map((x) => x.trim()).filter(Boolean);
  return cleanScript({ title: "Your script", lines: lines.map((t, i) => ({ text: t, role: i === 0 ? "opening" : i === lines.length - 1 ? "closing" : "explaining" })) });
}

// ---------- Performance Director ----------
const PERFORMANCE = {
  opening: { expression: "alert and curious, eyes steady on the lens, face calm and mostly still", body: "upright and centred", gestures: "one small hand movement on the key word", camera: "handheld, close, a very slight push in", startPose: "already looking into the lens", endPose: "settled, still facing the lens" },
  explaining: { expression: "relaxed and sincere, natural blinking", body: "upright, small weight shifts", gestures: "open-hand gestures that follow the sentence", camera: "steady handheld at eye level", startPose: "facing the lens", endPose: "glancing at the product" },
  demo: { expression: "focused, then a small satisfied look", body: "angled toward the product", gestures: "slow, deliberate handling; fingers wrap real surfaces", camera: "closer, following the hands", startPose: "product in frame", endPose: "product held still toward the lens" },
  activity: { expression: "natural and absorbed in what they are doing", body: "moving with real weight and balance", gestures: "hands doing the task with real contact", camera: "steady handheld at chest height", startPose: "already mid-action", endPose: "settled, a small natural reaction" },
  closing: { expression: "warm and calm, face mostly still", body: "relaxed, facing the lens", gestures: "a small nod or point toward the product", camera: "steady, slightly wider", startPose: "facing the lens", endPose: "still and calm, product visible" },
};
const FRAMING = { talking_head: "medium", cta: "medium", reaction: "closeup", demo: "holding", unboxing: "holding", broll: "full", environment: "environment", closeup: "closeup", detail: "closeup", narration: "closeup" };
const PRODUCT_ONLY = ["closeup", "detail", "narration", "endcard"];

function shotType(role, i, format) {
  if (role === "opening") return format === "unboxing" ? "unboxing" : "talking_head";
  if (role === "closing") return "cta";
  if (role === "demo") return format === "unboxing" ? "unboxing" : "demo";
  if (format === "lifestyle") return i % 2 ? "broll" : "talking_head";
  if (["features", "comparison", "educational"].includes(format)) return i % 2 ? "narration" : "talking_head";
  return "talking_head";
}

// long lines are cut at sentence ends so no shot is longer than `max` seconds of speech
// one sentence longer than a clip can hold is cut at its commas, then between words, so no clip has to run past its limit
function breakLong(sentence, wps, max) {
  if (speakingSeconds(sentence, wps) <= max) return [sentence];
  const out = []; let buf = "";
  for (const w of sentence.split(/\s+/)) {
    const next = buf ? `${buf} ${w}` : w;
    if (buf && speakingSeconds(next, wps) > max) { out.push(buf); buf = w; }
    else if (buf && /[,;:]$/.test(buf) && speakingSeconds(next, wps) > max * 0.7) { out.push(buf); buf = w; }
    else buf = next;
  }
  if (buf) out.push(buf);
  return out;
}
function split(lines, wps, max) {
  const out = [];
  for (const l of lines) {
    if (!l.text) { out.push(l); continue; }
    let buf = "";
    for (const part of l.text.split(/(?<=[.!?])\s+/).flatMap((x) => breakLong(x, wps, max))) {
      const next = buf ? `${buf} ${part}` : part;
      if (buf && speakingSeconds(next, wps) > max) { out.push({ ...l, text: buf }); buf = part; }
      else buf = next;
    }
    if (buf) out.push({ ...l, text: buf });
  }
  return out;
}

// a product alone never wobbles: the reveal and close looks move like a motorised slider, not a hand
const PRODUCT_CAMERA = "perfectly stable, mounted on a motorised slider or gimbal: one smooth, even glide with zero shake, jitter, wobble or handheld drift, and no sudden speed changes.";
function applyPerformance(shot, role) {
  return { ...shot, role, ...PERFORMANCE[role], tpl: 2, ...(shot.speech === "native" ? { direction: TALK_DIRECTION } : {}) };
}

// script + brief -> shots. hasPhoto: there is a real product picture for free product shots
// Quick Create: the user's own prompt is sent as written, followed by the same identity and product rules a planned shot gets
function quickPrompt(shot, { lockText = "", product, hasPerson = true }) {
  return [String(shot.quickPrompt || "").trim(), shot.movement ? String(shot.movement).trim() : "", hasPerson ? wardrobeRule(shot) : "", hasPerson ? "Starts exactly from the supplied picture. " + lockText : "Starts exactly from the supplied product photo.", hasPerson ? REAL_PERSON : "",
    `The product (${product.name || "the product"}) is a rigid real object: shape, size, colours, logo and label text never change; nothing new is added.`,
    shot.speech === "native" ? "The person speaks in their own voice with lips matching every word; no voiceover." : "Nobody speaks; no voiceover.",
    "Natural skin, no beauty filter, five fingers on each hand, no on-screen text, no captions, no extra people."].filter(Boolean).join(" ").slice(0, 2900);
}
// a label that only repeats the words said over it is left off (the caption already shows them)
// the close look at the product is slow: a steady push-in over one detail, never a fast move, so label and material stay readable
const slowLook = (visual) => "Slow, steady, smooth push-in on one detail of the real product, macro close-up, shallow depth of field, the surface and printed label sharp and readable, no fast motion, no cuts" + (visual && !/\b(fast|quick|whip|spin|shake|snap|zoom|rapid)\w*/i.test(visual) ? ". " + String(visual).replace(/\s+/g, " ").trim().replace(/[.]+$/, "") : "") + ".";
const saidAlready = (label, text) => { const w = (x) => String(x || "").toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter(Boolean), t = new Set(w(text)); return w(label).length > 0 && w(label).every((x) => t.has(x)); };
const REVEAL_MOVE = "the product alone: a slow, smooth 20 degree orbit around it with a soft light sweep across its surface; it stays exactly as in the picture, every printed word and logo unchanged";
function buildHybrid({ script, brief, product, hasPhoto, concept, audience, model, resolution, speaks = false }) {
  const wps = brief.wps || DEFAULT_WPS, look = LOOKS[brief.look] || LOOKS.natural_daylight;
  let revealed = false;
  const lines = script.lines.filter((l) => l.text);
  const kinds = lines.map((l, i) => l.shot || (i === 0 ? "creator" : l.role === "demo" ? "hands" : l.role === "closing" ? "creator" : "lifestyle")).map((k) => (brief.faceless && k === "creator" ? "lifestyle" : k)); // hands only: no face shot
  // the influencer is seen using the product after the reveal, every time: with no creator or lifestyle shot after it, the closing line becomes the creator with it
  const rv = kinds.indexOf("product");
  if (!brief.faceless && rv >= 0 && rv < kinds.length - 1 && !kinds.slice(rv + 1).some((k) => k === "creator" || k === "lifestyle")) kinds[kinds.length - 1] = "creator";
  if (brief.faceless && !kinds.some((k) => k === "hands" || k === "lifestyle")) kinds[kinds.length - 1] = "hands"; // hands only still shows it being used
  const shots = lines.map((l, i) => {
    const kind = kinds[i];
    const last = i === lines.length - 1;
    let type, framing, source = "video", extra = {};
    if (kind === "creator") { type = "talking_head"; framing = last ? "medium" : "closeup"; } // the hook before the product; the closing with it
    else if (kind === "hands") { type = "demo"; framing = "holding"; }
    else if (kind === "lifestyle") { type = "broll"; framing = "full"; }
    // a close look at the product alone is a slow move over the product's own close-up picture (a checked picture of a detail, not the
    // pack photo, which is shown only on the reveal and the end card): free, with the label exact, nothing to pay or fix. Without such a
    // picture it is filmed
    else if (kind === "detail") { const still = hasPhoto && (product.images || []).some((x) => x.kind === "detail"); type = "detail"; framing = "closeup"; source = still ? "photo" : "video"; extra = { ...(still ? { still: "the real product picture, moved slowly, so the label is exact" } : {}), ...(l.label && !saidAlready(l.label, l.text) ? { title: l.label } : {}), movement: slowLook(l.visual) }; } // a moving close shot from the real photo: the pack photo is shown once (the reveal) and once on the end card, never a third time
    else { type = "closeup"; framing = "closeup"; if (hasPhoto && !revealed) extra = { title: s(product.name, 40), movement: REVEAL_MOVE }; } // the reveal is the product animated from its real picture, named (the still photo comes back on the end card)
    if (kind === "product") revealed = true;
    const role = l.role === "opening" || i === 0 ? "opening" : last ? "closing" : kind === "hands" ? "demo" : "explaining";
    const talks = false; // one voice for the whole story: the narrator says every line, matched to the creator; the creator acts each moment without talking, so the voice never changes mid-ad (speaks is kept for other formats)
    // every shot with the person gets its own first picture: this person, in this place, doing this, with the real product in it (scenePictures in service.js),
    // so the ad moves between real moments instead of one table, and the video model never has to draw the label. The hook before the reveal has no product.
    const scene = kind === "product" || kind === "detail" ? null : { text: s([l.visual, brief.environment].filter(Boolean).join(". "), 400), product: brief.faceless || revealed || kind !== "creator" || i > 0, ...(brief.faceless ? { faceless: true } : {}) };
    return applyPerformance({
      id: "s" + (i + 1), type, source, ...(scene ? { scene } : {}), speech: talks ? "native" : "voiceover", dialogue: talks ? l.text : "", narration: talks ? "" : l.text, tight: true,
      duration: Math.max(kind === "hands" || kind === "lifestyle" ? 4 : 2, Math.ceil(speakingSeconds(l.text, wps) + 0.4)), framing, movement: l.visual || "", ...(kind === "hands" || kind === "lifestyle" ? { act: true } : {}), // an action needs about 4 s to start, happen and finish
      productInteraction: kind === "hands" ? (l.visual || (product.place ? PLACES[product.place].video : "hands use the product naturally")) : kind === "lifestyle" || (kind === "creator" && last) ? "carries or uses the product naturally" : "",
      environment: brief.environment || "a believable everyday place", lighting: look.scene,
      continuity: (i ? "same person, clothes and light as the shot before" : "sets the person, clothes and light") + (brief.faceless ? "; only hands and body below the shoulders, the face never in frame" : kind === "product" || kind === "detail" || kind === "hands" ? "" : "; the face stays towards the camera, never turning to full profile"), ...(brief.faceless && kind !== "product" && kind !== "detail" ? { faceless: true } : {}),
      creatorRef: kind === "product" || kind === "detail" ? "none" : "auto", productRef: "auto", model: source === "video" ? model : "", resolution, insert: false, transition: "cut", ...extra,
    }, role);
  });
  if (hasPhoto) shots.push(applyPerformance({ id: "p2", type: "endcard", source: "photo", speech: "none", dialogue: "", narration: "", duration: 2, framing: "closeup", movement: "slow push in on the real product photo", productInteraction: "the real packaging, as photographed", environment: "", lighting: "as photographed", continuity: "end card", creatorRef: "none", productRef: "auto", model: "", resolution, insert: false, transition: "cut",
    title: s(product.name, 40), sub: s(product.cta || "Link below", 40) }, "closing"));
  const [lo, hi] = brief.seconds > 0 ? [brief.seconds - 2, brief.seconds] : DURATIONS[brief.duration] || DURATIONS["20-30"], sum = () => +shots.reduce((a, x) => a + x.duration, 0).toFixed(1), dropped = [];
  const keep = brief.seconds > 0 && brief.seconds <= SHORT ? 3 : 4, isReveal = (x) => !!x.title && x.type === "closeup";
  // over the length asked: only a close look that carries no step of the story may go (a detail shot), never a beat of the use or a line of the story,
  // so the ad is never cut in the middle; the writer plans the beats to fit and the script nearest the length is chosen
  while (sum() > hi + 1 && shots.filter((x) => x.id !== "p2").length > keep) {
    const at = shots.findIndex((x, i) => i > 0 && i < shots.length - 2 && x.id !== "p2" && !isReveal(x) && x.type === "detail");
    if (at < 0) break;
    dropped.push(shots.splice(at, 1)[0].narration || "");
  }
  const total = sum();
  return {
    kind: "hybrid", concept: concept || script.angle, audience: audience || product.audience, hook: lines[0]?.text || "", title: script.title,
    scenes: ["Hook", "The product", "What it does", "Everyday use", "The details", "Call to action"],
    productRequirements: ["exact shape, colours, logo and label as photographed"], camera: "handheld smartphone, natural daylight", voice: brief.language || "one natural voice for the whole story",
    continuity: "one creator, one outfit", cta: product.cta, music: script.music || "chill", look: brief.look || "natural_daylight",
    totalSeconds: total, targetSeconds: [lo, hi], shots,
    warnings: [...(dropped.length ? [`A weaker shot was taken out to keep to ${lo} to ${hi} s.`] : []), ...(total > hi + 1 ? [`About ${total} s: longer than the ${lo} to ${hi} s asked for.`] : total < lo - 4 ? [`About ${total} s: shorter than the ${lo} to ${hi} s asked for.`] : [])],
  };
}
// the plan carries the free story and hook check of its script; its warnings show beside the plan's other warnings
function buildPlan(args) {
  const plan = buildPlanRaw(args);
  try {
    const story = require("./story-check").check(args.script);
    plan.story = { score: story.score, status: story.status, items: story.items };
    plan.warnings = [...(plan.warnings || []), ...story.items.filter((i) => i.severity === "warning").map((i) => i.problem + " " + i.fix)];
  } catch { /* the check is advice only; a plan is never blocked by it */ }
  if (args.brief && args.brief.format === "hybrid") { plan.beats = beatCheck(args.script, args.brief); if (!plan.beats.ok) plan.warnings = [...(plan.warnings || []), ...plan.beats.problems]; }
  return contract(plan);
}

// ---------- the beat check (Commercial Director audit, step 1.2) ----------
// The writer is told the beats; this checks the script really has them, in order, so a story ad is never filmed as loose statements:
// one line per beat (six, or four for a short ad), the hook without the product, the product revealed next, and a closing line last.
// Free, rules only. A plan that fails it is treated like one that does not fit the length (lib/ad-maker.js swaps or rewrites the script).
function beatCheck(script, brief = {}) {
  const lines = ((script && script.lines) || []).filter((l) => String(l.text || "").trim());
  const arc = storyArc(brief.seconds, brief.wps || DEFAULT_WPS), want = arc ? arc.length : brief.seconds > 0 && brief.seconds <= SHORT ? 4 : 0;
  const problems = [];
  if (!want || !lines.length) return { ok: true, want, got: lines.length, problems };
  if (lines.length !== want) problems.push(`The story needs ${want} lines, one for each beat; this script has ${lines.length}.`);
  const kind = (l) => String(l.shot || "").toLowerCase();
  if (["product", "detail"].includes(kind(lines[0]))) problems.push("The hook shows the product before the problem: it should open on the person or the moment.");
  if (lines.length > 1 && !lines.slice(1, 3).some((l) => ["product", "detail", "hands"].includes(kind(l)))) problems.push("The product is not revealed right after the hook.");
  const last = lines[lines.length - 1];
  if (lines.length > 1 && last.role && last.role !== "closing") problems.push("The last line is not the call to action.");
  return { ok: !problems.length, want, got: lines.length, problems };
}

// ---------- the shot contract (Commercial Director audit, step 1.1) ----------
// Every planned shot carries what it is for, the product's state in it and which checks it must pass, in one versioned shape that the
// checks, the ad record and later the product cinematography read. It adds fields; it never changes what a shot shows.
const CONTRACT = 1;
const QC_PROFILE = {
  talking_head: ["identity", "words", "motion"], reaction: ["identity", "motion"], cta: ["identity", "product", "words"],
  demo: ["product", "hands", "motion"], unboxing: ["product", "hands"], activity: ["identity", "motion"],
  closeup: ["product", "label"], detail: ["product", "label"], endcard: ["product", "label"], broll: ["motion"], environment: ["motion"],
};
// camera grammar by kind of shot (release 3): what lens look, angle and focus each kind of shot uses, so the ad's shots vary on purpose
const CAMERA = {
  talking_head: { lens: "portrait", angle: "eye-level", focus: "the face, background softly blurred" },
  reaction: { lens: "portrait", angle: "eye-level", focus: "the eyes and expression" },
  cta: { lens: "portrait", angle: "eye-level", focus: "the face and the product together" },
  demo: { lens: "normal", angle: "slightly high, looking down at the hands", focus: "the hands and the product" },
  unboxing: { lens: "normal", angle: "overhead", focus: "the hands and the pack" },
  closeup: { lens: "macro", angle: "eye-level with the product", focus: "the product's label and surface, shallow depth of field" },
  detail: { lens: "macro", angle: "close and level", focus: "one detail of the product, shallow depth of field" },
  endcard: { lens: "normal", angle: "eye-level with the product", focus: "the whole product, sharp" },
  environment: { lens: "wide", angle: "eye-level", focus: "the whole place" },
  broll: { lens: "wide", angle: "eye-level", focus: "the scene" },
  activity: { lens: "normal", angle: "eye-level", focus: "the person and what they do" },
  default: { lens: "normal", angle: "eye-level", focus: "the subject" },
};
// product cinematography (release 5): a shot of the product alone is one of these classes, each filmed its own way and checked for the
// label. The reveal is the hero shot, a close look is macro (or texture when it is about the finish), a later product shot moves round it,
// and the end card is the hero again. The real photo (or its made studio picture) is always the start, so the label stays the real one.
const CINE = {
  hero: "hero reveal: the product alone in controlled light, a slow push-in or a soft light sweep, every printed word unchanged",
  macro: "macro: one detail of the real product very close, shallow depth of field, the label or surface sharp",
  texture: "texture: the finish, material or what is inside, very close, light raking across the surface",
  orbit: "motion: a slow, smooth orbit or slide round the product, it stays exactly as in the picture",
};
function cineOf(s, before = []) {
  if (s.type === "endcard") return "hero";
  if (s.type === "detail") return /\b(texture|finish|matte|gloss|shine|creamy|liquid|fabric|material|grain|surface|colour|color)\b/i.test([s.title, s.movement, s.narration, s.dialogue].join(" ")) ? "texture" : "macro";
  return before.some((x) => PRODUCT_ONLY.includes(x.type)) ? "orbit" : "hero";
}
function contract(plan) {
  if (!plan || !Array.isArray(plan.shots)) return plan;
  let shown = false;
  plan.shots.forEach((s, i) => {
    const productIn = !!(s.productRef && s.productRef !== "none") || ["closeup", "detail", "demo", "unboxing", "endcard", "cta"].includes(s.type);
    if (productIn) shown = true;
    s.sequence = i + 1;
    s.purpose = s.purpose || (i === 0 ? "hook" : s.type === "endcard" ? "closing product shot" : s.type === "cta" ? "call to action" : ["demo", "unboxing"].includes(s.type) ? "demonstration" : ["closeup", "detail"].includes(s.type) ? "product detail" : SHOT_TYPES[s.type] ? SHOT_TYPES[s.type].toLowerCase() : "story");
    s.productState = s.productState || (!shown ? "not shown yet" : ["demo", "unboxing"].includes(s.type) ? "in use" : productIn ? "shown" : "off screen");
    s.qcProfile = s.qcProfile || QC_PROFILE[s.type] || ["motion"];
    if (PRODUCT_ONLY.includes(s.type) || s.type === "endcard") s.cine = s.cine || cineOf(s, plan.shots.slice(0, i));
    const cam = CAMERA[s.type] || CAMERA.default;
    s.lens = s.lens || cam.lens; s.angle = s.angle || cam.angle; s.focus = s.focus || cam.focus;
  });
  plan.contract = CONTRACT;
  // the storyboard critique (release 6): two shots in a row framed the same way read as one repeated picture
  const same = plan.shots.map((s, i) => i && s.type === plan.shots[i - 1].type && s.lens === plan.shots[i - 1].lens && s.angle === plan.shots[i - 1].angle && s.type !== "talking_head" ? i : 0).filter(Boolean);
  plan.repeats = same.map((i) => [i, i + 1]);
  if (same.length) plan.warnings = [...(plan.warnings || []).filter((w) => !/framed the same way/.test(w)), ...same.map((i) => `Shots ${i} and ${i + 1} are framed the same way, so the picture repeats: change one (a closer detail, a wider moment or another angle).`)];
  return plan;
}
// the talk as few clips as the model allows (each clip is one stretch of talking, cut like a creator's jump cuts), all from one picture of the
// person holding the product by the face; after the demo line, one silent close look at it working. No end card: the last line loops into the hook.
function buildTalk({ script, brief, product, concept, audience, model, resolution, maxSeconds = 8 }) {
  const wps = brief.wps || DEFAULT_WPS, look = LOOKS[brief.look] || LOOKS.natural_daylight, cap = Math.max(4, Number(maxSeconds) || 8);
  const place = s(brief.environment || "a lived-in bedroom in the evening, warm room light", 200);
  const selfie = s(`Talking to the front camera at arm's length, holding the product beside the face with the label to the camera. ${place}`, 400);
  const lines = script.lines.filter((l) => l.text), shots = [];
  let group = [];
  const talk = () => {
    if (!group.length) return;
    const text = group.map((l) => l.text).join(" "), i = shots.length;
    shots.push(applyPerformance({ id: "s" + (i + 1), type: "talking_head", source: "video", scene: { text: selfie, product: true }, speech: "native", dialogue: text, narration: "", tight: true,
      duration: Math.max(3, Math.ceil(speakingSeconds(text, wps) + 0.5)), framing: "closeup", movement: "talks to the camera, holding the product beside the face",
      productInteraction: "holds it beside the face with the label to the camera", environment: place, lighting: look.scene,
      continuity: (i ? "same person, clothes, room and light as the shot before" : "sets the person, clothes, room and light") + "; the face stays towards the camera",
      creatorRef: "auto", productRef: "auto", model, resolution, insert: false, transition: "cut" }, i ? "explaining" : "opening"));
    group = [];
  };
  for (const l of lines) {
    if (group.length && speakingSeconds([...group, l].map((x) => x.text).join(" "), wps) + 0.5 > cap) talk();
    group.push(l);
    if (l.role === "demo") {
      talk();
      shots.push(applyPerformance({ id: "s" + (shots.length + 1), type: "demo", source: "video", scene: { text: s(`${l.visual || "the product's texture on the back of the hand, the product beside it"}. Hands only, close. ${place}`, 400), product: true, faceless: true }, faceless: true,
        speech: "none", dialogue: "", narration: "", tight: true, duration: 2, framing: "holding", movement: s(l.visual || "the product shown working, close", 240),
        productInteraction: s(l.visual || "hands show it working", 240), environment: place, lighting: look.scene, continuity: "same hands, sleeves and light; only the hands, the face never in frame",
        creatorRef: "auto", productRef: "auto", model, resolution, insert: false, transition: "cut" }, "demo"));
    }
  }
  talk();
  const total = +shots.reduce((a, x) => a + x.duration, 0).toFixed(1), [lo, hi] = brief.seconds > 0 ? [brief.seconds - 2, brief.seconds + 1] : DURATIONS[brief.duration] || DURATIONS["20-30"];
  return {
    kind: "talk", concept: concept || script.angle, audience: audience || product.audience, hook: lines[0]?.text || "", title: script.title, header: script.header || "",
    scenes: ["Callout hook", "The product", "Who it is for", "What it does", "The close look", "The loop"],
    productRequirements: ["exact shape, colours, logo and label as photographed"], camera: "front-camera selfie, phone propped", voice: "the creator's own voice, one voice for every clip",
    continuity: "one creator, one outfit, one place", cta: "", music: script.music || "chill", look: brief.look || "natural_daylight",
    totalSeconds: total, targetSeconds: [lo, hi], shots,
    warnings: total > hi + 1 ? [`About ${total} s: longer than the ${lo} to ${hi} s asked for.`] : [],
  };
}
// Lines grouped into scenes: a clip holds one whole moment of the story, not a 2 s scrap of it. Lines join while their speech fits one
// clip of the model (cap); a demo line stays its own scene, because its picture is the product being used.
function scenes(lines, wps, cap) {
  const out = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    const joinable = prev && l.text && prev.text && l.role !== "demo" && prev.role !== "demo" && !prev.shot && !l.shot &&
      speakingSeconds(prev.text + " " + l.text, wps) + 0.6 <= cap;
    if (!joinable) { out.push({ ...l }); continue; }
    prev.text = prev.text + " " + l.text;
    prev.role = prev.role === "opening" || l.role === "closing" ? (l.role === "closing" ? "closing" : "opening") : prev.role;
    if (!prev.visual && l.visual) prev.visual = l.visual;
    if (!prev.label && l.label) prev.label = l.label;
  }
  return out;
}
// the finished video is the length asked: each filmed shot runs between the end of its words and the end of the clip the model makes
// (the clip is longer than the words, so the extra is real footage: a settled reaction), and only when that is not enough is a shot
// made at the model's next length. durs: the lengths the model makes. Returns { total, fits }.
// two shots that say the same words (a take filmed twice and both kept, or a writer repeating itself): the second is a duplicate
const sameWords = (x) => spoken(x).toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
function duplicateLines(shots = []) {
  const seen = new Map(), out = [];
  for (const x of shots) { const w = sameWords(x.dialogue || x.narration); if (!w) continue; if (seen.has(w)) out.push({ id: x.id, same: seen.get(w), text: x.dialogue || x.narration }); else seen.set(w, x.id); }
  return out;
}
// how much longer than the length chosen an ad may run when its script needs it (a 15 s ad may be 17.5 s, a 30 s one 34.5 s):
// the words are never rushed or cut to hit a round number; an ad SHORTER than chosen is still filled or refused
const overBy = (target) => Math.max(2.5, +(target * 0.15).toFixed(1));
function fitLength(shots, target, durs = [], wps = DEFAULT_WPS) {
  const lens = (durs || []).map(Number).filter((d) => d > 0).sort((a, b) => a - b);
  const filmed = shots.filter((x) => x.source === "video");
  // the shortest a shot may be: its words and a breath, never under the 4 s an action needs to start, happen and finish
  const floor = (x) => Math.max(x.act ? 4 : 0, x.speech === "none" || !(x.dialogue || x.narration) ? Math.min(x.duration, 2) : +(speakingSeconds(x.dialogue || x.narration, wps) + 0.3).toFixed(1));
  const made = (x) => (lens.find((d) => d >= x.duration - 0.05) ?? x.duration); // the clip the model makes for this shot
  // a talking shot holds at most about a second after its last word (a settled look, never dead air); a silent shot may use its whole clip
  const top = (x) => (x.speech === "native" && x.dialogue ? Math.min(made(x), floor(x) + 1) : made(x));
  const sum = () => +shots.reduce((a, x) => a + x.duration, 0).toFixed(1);
  const step = 0.1;
  let guard = 2000;
  // too long: give back only the extra pause after the words, longest first, never squeezing a line (each keeps a natural breath);
  // what is still over stays: the ad runs a little longer rather than rushing or cutting the script (overBy below)
  const easy = (x) => (x.speech === "none" || !(x.dialogue || x.narration) ? floor(x) : +(floor(x) + 0.3).toFixed(1));
  while (sum() > target + 0.05 && guard-- > 0) {
    const x = filmed.filter((y) => y.duration - step >= easy(y) - 1e-9).sort((a, b) => (b.duration - easy(b)) - (a.duration - easy(a)))[0];
    if (!x) break;
    x.duration = +(x.duration - step).toFixed(1);
  }
  // too short: use the footage each clip already has, then a longer clip where the model makes one
  while (sum() < target - 0.05 && guard-- > 0) {
    let x = filmed.filter((y) => y.duration + step <= top(y) + 1e-9).sort((a, b) => (top(b) - b.duration) - (top(a) - a.duration))[0];
    if (!x) { x = filmed.filter((y) => y.duration + step <= floor(y) + 1 + 1e-9 && lens.some((d) => d > made(y))).sort((a, b) => a.duration - b.duration)[0]; if (!x) break; }
    x.duration = +(x.duration + step).toFixed(1);
  }
  // the last few tenths go to the end card (1.5 to 2.5 s), so the finished ad is exactly the length asked
  const card = shots.find((x) => x.type === "endcard");
  if (card && Math.abs(sum() - target) <= 0.55) card.duration = +Math.min(2.5, Math.max(1.5, card.duration + (target - sum()))).toFixed(1);
  const total = sum();
  return { total, fits: Math.abs(total - target) <= 0.05 || (!card && Math.abs(total - target) <= 0.5) || (total > target && total - target <= overBy(target)) };
}
// an exact ad length (the Ad Maker's 15, 20 or 30 s): the plan is fitted to it, and says so when it can't be
function fitted(plan, brief, durs) {
  if (!(brief.seconds > 0) || !plan) return plan;
  let f = fitLength(plan.shots, brief.seconds, durs, brief.wps || DEFAULT_WPS);
  // a short ad whose shots can't shrink to its length (each shot has a floor: its words, or 4 s for an action): the 2 s end card goes,
  // and the closing line, said on camera, ends the ad. Cutting words would not help, as the floors, not the words, are what overrun.
  const card = plan.shots.findIndex((x) => x.type === "endcard");
  if (!f.fits && f.total > brief.seconds && card >= 0 && plan.shots.length > 2) {
    const without = plan.shots.filter((_, i) => i !== card);
    const g = fitLength(without, brief.seconds, durs, brief.wps || DEFAULT_WPS);
    if (g.fits) { plan.shots = without; f = g; plan.warnings = [...(plan.warnings || []), "The end card was left out so the ad keeps close to its length; the closing line ends it."]; }
  }
  for (const x of plan.shots) x.exact = true; // the joiner cuts every shot to its planned seconds (lib/ugc/post.js)
  plan.totalSeconds = f.total; plan.targetSeconds = [brief.seconds, +(brief.seconds + overBy(brief.seconds)).toFixed(1)]; plan.fits = f.fits;
  plan.warnings = (plan.warnings || []).filter((w) => !/^About [\d.]+ s:/.test(w));
  if (!f.fits) plan.warnings.push(`About ${f.total} s: the words don't fill the ${brief.seconds} s asked for. The script needs ${f.total > brief.seconds ? "fewer words or fewer shots" : "more words"}.`);
  return plan;
}
function buildPlanRaw(args) {
  const { brief } = args, durs = args.durs || [];
  if (brief.format === "talk") return fitted(buildTalk(args), brief, durs);
  if (brief.format === "hybrid") return fitted(buildHybrid(args), brief, durs);
  return fitted(buildScenes(args), brief, durs);
}
function buildScenes({ script, brief, product, hasPhoto = false, concept = "", audience = "", model = "", resolution = "720p", maxSeconds = 0 }) {
  const cap = maxSeconds > 0 ? maxSeconds : 8; // the longest clip this model can make
  const wps = brief.wps || DEFAULT_WPS, look = LOOKS[brief.look] || LOOKS.natural_daylight, exact = brief.seconds > 0;
  const cut = split(script.lines.filter((l, i, all) => !l.text || all.findIndex((o) => sameWords(o.text) === sameWords(l.text)) === i), wps, Math.max(2, Math.min(8, cap - 1))); // a repeated line is said once; the +0.6 s pad below must still fit the clip
  const lines = exact ? scenes(cut, wps, cap) : cut; // an ad of an exact length: whole scenes, never 4 s scraps
  const large = LARGE.includes(product.place);
  const shots = lines.map((l, i) => {
    let type = shotType(l.role, i, brief.format);
    if (large && type === "unboxing") type = "demo";
    const fromPhoto = hasPhoto && PRODUCT_ONLY.includes(type);
    const speech = PRODUCT_ONLY.includes(type) || ["broll", "environment"].includes(type) ? "voiceover" : "native";
    return applyPerformance({
      id: "s" + (i + 1), type, source: fromPhoto ? "photo" : "video", speech,
      dialogue: speech === "native" ? l.text : "", narration: speech === "voiceover" ? l.text : "",
      duration: exact ? Math.min(cap, Math.max(2, +(speakingSeconds(l.text, wps) + 0.5).toFixed(1))) : Math.min(cap, Math.max(2, Math.ceil(speakingSeconds(l.text, wps) + 0.6))), framing: FRAMING[type] || "medium",
      movement: l.visual || "", productInteraction: type === "demo" ? (product.place ? PLACES[product.place].video : "handles the product naturally") : type === "unboxing" ? "opens only packaging that was supplied" : type === "cta" ? "keeps the product visible" : "",
      environment: brief.environment || "a believable everyday place", lighting: look.scene,
      continuity: i ? "same person, clothes, place and light as the shot before" : "sets the person, clothes, place and light",
      creatorRef: "auto", productRef: "auto", model, resolution, insert: hasPhoto && !PRODUCT_ONLY.includes(type) && !!l.label, ...(l.label ? { card: l.label } : {}), transition: "cut",
    }, l.role);
  });
  // the product named on screen, from the real photo, straight after the hook (free, and the packaging stays exact)
  if (hasPhoto && !exact && !shots.some((x) => x.source === "photo")) { // an exact-length ad names it in the reveal scene instead: a silent photo would cut the talk
    const at = Math.min(1, shots.length);
    shots.splice(at, 0, applyPerformance({ id: "p1", type: "detail", source: "photo", title: s(product.name, 40), speech: "none", dialogue: "", narration: "", duration: 2, framing: "closeup", movement: "slow push in on the real product photo", productInteraction: "the real packaging, as photographed", environment: "", lighting: "as photographed", continuity: "product insert", creatorRef: "none", productRef: "auto", model: "", resolution, insert: false, transition: "cut" }, "demo"));
  }
  // the end card: the real product photo, its name and where to get it, under the last words
  if (hasPhoto && shots.length > 2 && !shots.some((x) => x.type === "endcard"))
    shots.push(applyPerformance({ id: "p2", type: "endcard", source: "photo", speech: "none", dialogue: "", narration: "", duration: 2, framing: "closeup", movement: "slow push in on the real product photo", productInteraction: "the real packaging, as photographed", environment: "", lighting: "as photographed", continuity: "end card", creatorRef: "none", productRef: "auto", model: "", resolution, insert: false, transition: "cut",
      title: s(product.name, 40), sub: s(product.cta || "Link below", 40) }, "closing"));
  const total = shots.reduce((a, x) => a + x.duration, 0);
  const [lo, hi] = DURATIONS[brief.duration] || DURATIONS["20-30"];
  return {
    concept: concept || script.angle, audience: audience || product.audience, hook: lines[0]?.text || "", title: script.title,
    scenes: ["Hook", ...(shots.length > 2 ? ["The product", "What it does"] : []), "Call to action", ...(shots.some((x) => x.type === "endcard") ? ["End card"] : [])],
    productRequirements: [product.packaging && `packaging: ${product.packaging}`, product.place && `shown ${PLACES[product.place].label}`, "exact shape, colours, logo and label as photographed"].filter(Boolean),
    camera: "creator-style handheld phone", voice: brief.language || "creator's voice", continuity: "one creator, one outfit, one place",
    cta: product.cta, music: script.music || "chill", look: brief.look || "natural_daylight",
    totalSeconds: total, targetSeconds: [lo, hi], shots,
    warnings: total > hi + 3 ? [`About ${total} s: longer than the ${lo} to ${hi} s asked for. Shorten the script or pick a longer length.`] : total < lo - 3 ? [`About ${total} s: shorter than the ${lo} to ${hi} s asked for.`] : [],
  };
}

const EDITABLE = ["type", "source", "speech", "dialogue", "narration", "duration", "framing", "movement", "expression", "body", "gestures", "camera", "productInteraction", "environment", "lighting", "startPose", "endPose", "continuity", "creatorRef", "productRef", "model", "resolution", "insert", "card", "title", "sub", "tight", "transition", "place", "copyMotion"];
function editShot(shot, patch = {}) {
  const out = { ...shot };
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    if (k === "duration") out[k] = Math.max(1, Math.min(30, Number(patch[k]) || shot[k]));
    else if (k === "insert" || k === "copyMotion" || k === "tight") out[k] = !!patch[k];
    else out[k] = s(patch[k], 400);
  }
  if (!SHOT_TYPES[out.type]) out.type = shot.type;
  if (!["video", "photo", "upload"].includes(out.source)) out.source = shot.source;
  if (!["native", "voiceover", "none"].includes(out.speech)) out.speech = shot.speech;
  if (!["cut", "fade", "dissolve"].includes(out.transition)) out.transition = "cut";
  return out;
}

// ---------- what the chosen model can really do ----------
function capabilities(m) {
  if (!m) return null;
  const sound = m.audio === true || m.audio === "always";
  return {
    startPicture: (m.frames || []).includes("first_frame"), endPicture: (m.frames || []).includes("last_frame"),
    speaks: sound, audioDrivenLipSync: false, durations: m.durs || [], resolutions: m.res || [], aspects: m.asp || [],
  };
}
// the good model where it shows, a cheaper one where it fits: a b-roll shot (the person moving through a moment, not talking, not the
// product's reveal) -> the cheapest model that starts from the picture, offers its length and size, costs at least 15% less and is at
// most one step below the shot's model in quality; null when none is. The face, the hands with the product and the reveal keep the ad's model.
function cheaperFor(shot, models) {
  if (!shot || shot.type !== "broll" || shot.source !== "video" || shot.speech === "native" || shot.refs) return null;
  const main = models[shot.model], mainPrice = main ? shotPrice(main, shot) : null;
  if (!main || mainPrice == null) return null;
  const floor = (Number(main.q) || 5) - 1;
  const best = Object.entries(models).filter(([id, m]) => id !== shot.model && m.live !== false && (Number(m.q) || 0) >= floor && genSeconds(m, shot.duration) && (m.res || []).includes(shot.resolution) && capabilities(m).startPicture)
    .map(([id, m]) => ({ model: id, price: shotPrice(m, shot) })).filter((x) => x.price != null && x.price < mainPrice * 0.85).sort((a, b) => a.price - b.price)[0];
  return best ? { ...best, saves: +(mainPrice - best.price).toFixed(4) } : null;
}
// the length asked of the model: the shortest it offers that holds the shot
const genSeconds = (m, secs) => (m.durs || []).find((d) => d >= Math.ceil(secs - 0.05)) ?? null;
function shotPrice(m, shot) {
  const d = genSeconds(m, shot.duration);
  const p = (m.price || {})[shot.resolution] || [];
  const rate = p[shot.speech === "native" ? 0 : 1] ?? p[0];
  return d && rate != null ? +(d * rate).toFixed(4) : null;
}
// -> problems that stop this shot from being generated
function validateShot(shot, models, { aspect = "9:16" } = {}) {
  if (shot.source !== "video") return [];
  const m = models[shot.model], out = [];
  if (!m) return [shot.model ? `The model ${shot.model} is not available now. Pick another.` : "Pick a video model."];
  const c = capabilities(m);
  if (!genSeconds(m, shot.duration)) out.push(`${m.name} can't make a ${shot.duration} s shot (longest ${c.durations.at(-1)} s). Split the line or pick another model.`);
  if (c.resolutions.length && !c.resolutions.includes(shot.resolution)) out.push(`${m.name} has no ${shot.resolution}.`);
  if (c.aspects.length && !c.aspects.includes(aspect)) out.push(`${m.name} can't make ${aspect}.`);
  if (!c.startPicture) out.push(`${m.name} can't start from a picture, so it can't keep the creator or the product.`);
  if (shot.speech === "native" && !c.speaks) out.push(`${m.name} makes silent clips, so the person can't speak. Pick a model with sound, or change this shot to voiceover.`);
  if (shot.speech === "native" && !shot.dialogue) out.push("A talking shot needs dialogue.");
  return out;
}

// The phone-video template (from the creator prompt library): say what the picture is for, describe one continuous phone shot,
// give the exact words in quotes with "nothing added", hold still at the end, phone-mic sound, and say what to leave out.
// Shots planned before it (no tpl) keep their old prompt, so clips already made still match their shots.
// a product shot whose line names something done to it (a pump, a pour): the shot shows that, not only a slow turn
const ACTS_ON_PRODUCT = /\b(pumps?|pours?|sprays?|squeezes?|drips?|foams?|lathers?|opens?|clicks?|unscrews?|dispenses?|melts?|fizz\w*|bubbles?)\b/i;
const SELFIE = new Set(["talking_head", "reaction", "cta"]);
// Learnt on a real ad (25 Dec 2026): the video model was never told what the voice-over says, so a "my skin feels tight" shot ended in a smile,
// and a shot asked to "massage foam onto the face, rinse and pat dry" in 3 s rushed it with no foam at all. The mood now follows the line,
// and a shot keeps only the steps its seconds can hold (about 3 s each).
const PROBLEM = /\b(tight|dry|dull|oily|greasy|tired|itch\w*|sore|hurts?|pain|breakouts?|acne|spots?|frizz\w*|messy|stuck|annoy\w*|hate|ugh|struggl\w*|problem|never works?|ruin\w*|worst|can't|cannot|stripped|irritat\w*|sticky|smell\w*|broke|waste)\b/i;
const RESULT = /\b(soft|smooth|fresh|clean|glow\w*|bright|calm|hydrat\w*|finally|love|amazing|better|works?|perfect|easy|comfortable|happy|obsessed|game.?changer|best)\b/i;
const CTA_WORDS = /\b(link|get it|buy|shop|grab|order|try it|tap|below|bio)\b/i;
function moodFor(line) {
  const t = spoken(line).replace(/[.!?]+$/, "");
  if (!t) return "";
  if (PROBLEM.test(t) && !RESULT.test(t)) return `The face shows the problem in this line for the whole clip: "${t}". Bothered and uncomfortable, a small frown; never smiles, not even at the end.`;
  if (CTA_WORDS.test(t)) return `This moment goes with the line "${t}": warm and friendly, a natural small smile at the lens.`;
  if (RESULT.test(t)) return `This moment goes with the line "${t}": relieved and pleased, a soft natural smile.`;
  return `This moment goes with the line "${t}": the face matches those words.`;
}
const ACTION_VERBS = /\b(pumps?|presses?|squeezes?|pours?|sprays?|dabs?|applies|apply|rubs?|massages?|lathers?|rinses?|splashes?|washes?|pats?|dries|dry|wipes?|towels?|opens?|unscrews?|unboxes?|lifts?|shakes?|smooths?|spreads?|blends?|brushes?|combs?|wears?|puts? on|takes? off|sips?|tastes?|bites?|plays?|throws?|places?|hangs?|plugs?|turns? on|switches?|reads?|flips?|looks?|smiles?|shows?)\b/gi;
// keeps the first steps of an action that its seconds can hold (about 3 s each); the setting words after them stay
function fitAction(text, secs) {
  const t = String(text || "").trim(), room = Math.max(1, Math.floor((Number(secs) || 3) / 3));
  const hits = [...t.matchAll(ACTION_VERBS)];
  if (hits.length <= room) return t;
  const cut = hits[room].index;
  return t.slice(0, cut).replace(/[\s,;]*(\b(and|then|and then)\b)?[\s,;]*$/i, "").trim() + " (one unhurried action for the whole clip)";
}
// the product's real size in every clip with it (learnt from a lipstick drawn as long as the hand): cm from the product, compared with a hand
const HAND_CM = 18;
function sizeLine(product = {}) {
  const s = product.size;
  if (!s || !s.height) return "";
  const dims = `about ${s.height} cm tall${s.width ? ` and ${s.width} cm wide` : ""}`;
  return s.height < HAND_CM
    ? `TRUE SIZE: ${product.name || "the product"} is ${dims}, clearly smaller than the hand holding it (an adult hand is about ${HAND_CM} cm long): held in the fingers at that real size, never enlarged, never filling the hand or the frame, even to show the label.`
    : `TRUE SIZE: ${product.name || "the product"} is ${dims}: shown at that real size next to the person, never shrunk or enlarged.`;
}
// every spoken name is one whole word as written ("Macximal"), never letters
// said only for a product whose name is spoken differently from how it is written, so clips of other products keep their prompts
const sayWhole = (product = {}) => { const n = String(product.name || ""); return n && (product.sayAs || require("./say-name").spokenName(n) !== n) ? "Every name is said as one whole word exactly as written, never spelled out letter by letter." : ""; };
function phoneShotPrompt(shot, { profile = {}, product = {}, lockText = "", holding = false }) {
  const who = [profile.face, profile.body, profile.wardrobe, profile.makeup].map((x) => String(x || "").trim()).filter(Boolean).join("; ");
  const name = product.name || "the product", withProduct = holding || ["demo", "unboxing"].includes(shot.type) || !!shot.productInteraction;
  const talks = shot.speech === "native" && spoken(shot.dialogue);
  const act = String(shot.productInteraction || "").trim();
  return [
    shot.faceless ? `Only the hands and the body below the shoulders of the person in @Image 1 are in frame for the whole clip (same skin tone, nails, jewellery and sleeves); the face is never seen. Open on the same framing as @Image 1 and keep the room and light identical.`
      : (`@Image 1 is the exact person${holding ? ` with ${name}` : ""}${who ? `: ${who}` : ""}. Open on the same framing as @Image 1 and keep the person, clothes, room and light identical for the whole clip. ` + lockText).trim(),
    "Realistic smartphone video, vertical 9:16. " + (SELFIE.has(shot.type) && !withProduct
      ? "Front-camera selfie, one continuous handheld shot at arm's length: they hold the phone in one hand for the whole clip, slight natural hand shake and drift."
      : "The phone is propped on a surface, one continuous static shot.") +
      " No cuts, no zoom, no camera moves. Ordinary phone-camera look: mild compression, auto exposure, flat everyday colours, sharp background, no cinematic grading.",
    talks ? "They talk to the lens like sending a voice note to a friend: casual, small pauses, subtle expressions, eye contact with the camera." : "",
    shot.movement ? `Action: ${fitAction(shot.movement, shot.duration)}.` : "",
    wardrobeRule(shot),
    REAL_PERSON,
    talks ? "" : moodFor(shot.narration),
    withProduct ? `${act ? act[0].toUpperCase() + act.slice(1) + ". " : ""}${name} is held with the label ${product.size && product.size.height < HAND_CM ? "turned towards the camera where the hand allows" : "facing the camera"}. It stays one single object: same size, same shape, same colours and label, never changes; nothing new is added. ${sizeLine(product)}`.trim() : "",
    `Setting: ${shot.environment || profile.environments || "the room in the picture"}. Light: ${shot.lighting || profile.lighting || "as in the picture"}.`,
    talks ? `They say exactly this, every word, nothing added:\n"${spoken(shot.dialogue)}"${profile.voice?.accent ? ` Accent: ${profile.voice.accent}.` : ""} ${sayWhole(product)}`.trim() : (shot.faceless ? "Nobody speaks; no voiceover." : "Nobody speaks; the mouth stays relaxed and the face stays towards the camera, reacting to the moment; no voiceover."),
    "Hold still for half a second at the end. " + (talks ? "Audio: natural voice recorded by the phone mic, quiet room tone. " : "Audio: quiet room tone only. ") +
      `No music, no sound effects, no on-screen text, no subtitles, no captions, no logos${withProduct ? " other than the product label" : ""}. Natural skin with texture, no beauty filter, five fingers on each hand, no extra people.`,
    // the learned voice and face notes; scene and sound are already said above
    String(shot.direction || "").replace(/Scene: [^.]*\([^)]*\)\.\s*/, "").replace(/Audio: [^.]*\.\s*/, "").replace(/\bShe starts\b/, "They start").replace(/\bstops\b/, "stop").trim(),
  ].filter(Boolean).join("\n\n").slice(0, 3200);
}
// Clothes changed on camera (trying on a tee, swapping a jacket): never nude, for anyone. The new piece goes on over what they
// wear, or a plain base layer stays on the whole time. A cap or hat on or off keeps the same hair and face, so the
// generation does not reshape them. Said only when the shot really changes clothes or headwear.
const { REAL_PERSON } = require("../real-person");
const DRESSING = /\b((tr(y|ies|ying)|put(s|ting)?|pull(s|ing)?|slip(s|ping)?|throw(s|ing)?) (\w+ ){0,3}(on|over)|(tak(e|es|ing)|pull(s|ing)?|slip(s|ping)?) (\w+ ){0,3}off|remov(e|es|ing)|chang(e|es|ing) (into|clothes|outfits?|tops?|shirts?)|outfit change|swap(s|ping)?|undress\w*|strip\w*|try-?on|layer(s|ing)? (\w+ ){0,2}over)\b/i;
const HEADWEAR = /\b(caps?|hats?|beanies?|hood|bucket hat|snapback|headband|bandana|helmet)\b/i;
const CLOTHES = /\b(tee|t-?shirts?|shirts?|tops?|hoodies?|sweaters?|jumpers?|jackets?|coats?|dress(es)?|skirts?|jeans|trousers|pants|shorts|leggings|blazers?|cardigans?|vests?|outfits?|clothes|sweatshirts?|polos?)\b/i;
// the shot's lens, angle and focus (release 3): they guide the look; a video model is not a real lens, so they are described, not promised
function cameraLine(shot = {}) {
  const bits = [shot.lens && `${shot.lens} look`, shot.angle && `${shot.angle} angle`, shot.focus && `focus on ${shot.focus}`].filter(Boolean);
  return bits.length ? " " + bits.join(", ").replace(/^./, (c) => c.toUpperCase()) + "." : "";
}
function wardrobeRule(shot = {}) {
  const t = [shot.movement, shot.productInteraction, shot.body, shot.gestures, shot.direction, shot.quickPrompt, shot.startPose, shot.endPose].filter(Boolean).join(" ");
  if (!DRESSING.test(t) || !(CLOTHES.test(t) || HEADWEAR.test(t) || /\b(undress\w*|strip\w*|outfit change|try-?on)\b/i.test(t))) return ""; // "puts it on the table" is not a change of clothes
  const out = [];
  if (!HEADWEAR.test(t) || CLOTHES.test(t)) out.push("Clothes change on camera and the person is never nude, topless or bare at any moment: the new piece is pulled on over what they already wear, or, when a piece comes off, a plain fitted base layer stays on the whole time (a tank top, sports bra or undershirt, and shorts or underwear). One quick, modest, natural move; nothing see-through.");
  if (HEADWEAR.test(t)) out.push("The cap or hat goes on or comes off with one smooth hand move: the hair under it keeps exactly the same length, colour, parting and style and settles naturally, and the face shape, hairline, ears and features stay exactly the same.");
  return out.join(" ");
}
function shotPrompt(shot, { profile, product, lockText = "", hasPerson = true, holding = false }) {
  if (shot.tpl === 2 && hasPerson) return phoneShotPrompt(shot, { profile, product, lockText, holding });
  const parts = [
    hasPerson ? `Authentic vertical smartphone video, one continuous take. ${SHOT_TYPES[shot.type]}.` : `Clean vertical product commercial shot, one continuous take. ${SHOT_TYPES[shot.type]}.`,
    hasPerson ? `Starts exactly from the supplied picture. ${lockText}` : "Starts exactly from the supplied product photo.",
    hasPerson ? REAL_PERSON : "",
    hasPerson ? `Expression: ${shot.expression}. Body: ${shot.body}. Gestures: ${shot.gestures || profile.gestures}. Starts ${shot.startPose}; ends ${shot.endPose}.` : "",
    shot.movement ? `Action: ${hasPerson ? fitAction(shot.movement, shot.duration) : shot.movement}.` : "",
    hasPerson ? wardrobeRule(shot) : "",
    !hasPerson && ACTS_ON_PRODUCT.test(spoken(shot.narration)) ? `Show what the voice-over says, as one simple real moment: "${spoken(shot.narration)}" (a hand may come in to do it; the product itself stays exactly the same).` : "",
    hasPerson && shot.speech !== "native" ? moodFor(shot.narration) : "",
    shot.productInteraction ? `Product: ${shot.productInteraction}.` : "",
    hasPerson ? `Camera: ${shot.camera}.${cameraLine(shot)} Setting: ${shot.environment || profile.environments}${shot.props ? `, with ${shot.props}` : ""}. Light: ${shot.lighting || profile.lighting}. ${shot.continuity}.${shot.wardrobe ? ` Outfit: ${shot.wardrobe}, the same from start to end.` : ""}` : `Camera: ${PRODUCT_CAMERA}${cameraLine(shot)} Setting: the background and light of the supplied photo, unchanged.`,
    `The product (${product.name}) is a rigid real object: shape, size, colours, logo and label text never change; nothing new is added.`, sizeLine(product),
    shot.speech === "native" ? `The person says, in their own voice with lips matching every word: "${spoken(shot.dialogue)}" ${profile.voice?.accent ? `Accent: ${profile.voice.accent}.` : ""} ${sayWhole(product)}`.trim() : "Nobody speaks; no voiceover.",
    shot.direction ? shot.direction : "",
    "Natural skin, no beauty filter, five fingers on each hand, no on-screen text, no captions, no extra people.",
  ];
  return parts.filter(Boolean).join(" ").slice(0, shot.direction ? 2900 : 2400); // a shot made before the voice direction existed keeps its old prompt exactly
}

module.exports = { cheaperFor, fitted, CINE, cineOf, CAMERA, cameraLine, CONCEPT_TYPES, CONCEPT_RULE, beatCheck, contract, CONTRACT, sizeLine, HAND_CM, storyArc, arcBlock, fitLength, overBy, scenes, END_CARD, duplicateLines,
  moodFor, fitAction, wardrobeRule,
  FORMATS, LOOKS, DURATIONS, SHOT_TYPES, PERFORMANCE, DEFAULT_WPS, PRODUCT_ONLY, creator,
  TALK_DIRECTION, WRITE_RULES, FLOW_DIRECTION, FLOW_RULES, actionWarning, scriptWarnings, paceWarning, spoken, wordCount, speakingSeconds, pauseSeconds, formatBlock, writerMessages, parseWriting, cleanScript, scriptFromText,
  buildPlan, split, editShot, capabilities, genSeconds, shotPrice, validateShot, shotPrompt, phoneShotPrompt, quickPrompt,
};
