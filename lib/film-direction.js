// Film direction (Nova Film Director blueprint, Phase 2): the pre-production parts a director decides before anything is
// paid for, worked out from the plan itself. Free: plain rules, no AI call, nothing in the plan is rewritten. Four jobs:
//   brief(input)        the brief record: objective, audience, feeling, platform, aspect, length, deliverables, constraints.
//                       What is missing is filled with a stated assumption, not asked; one question at most, and only when a
//                       wrong guess would waste money (an ad with no product to show).
//   directions(brief)   up to four creative directions scored against the brief (emotional, premium, fast social,
//                       documentary); the best is recommended with two alternatives, each with its reason.
//   spec(shot, plan)    every shot's production specification: purpose, subject and action, camera, size, lens look,
//                       light, start and end frame, performance, what it depends on, what QC must see, and why it exists.
//   check(plan)         before Approval B: shots with no purpose or no checks, coverage gaps (no establishing shot for a
//                       new place, no reverse angles or close-ups for a conversation, no insert for a product), a broken
//                       screen direction, two same-framed shots in a row, and a costume that changes with no story reason.

const clean = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const lower = (v) => clean(v, 2000).toLowerCase();

// ---- the brief ----
const PLATFORMS = { tiktok: "9:16", reels: "9:16", instagram: "9:16", shorts: "9:16", youtube: "16:9", tv: "16:9", web: "16:9", feed: "1:1" };
function brief(input = {}) {
  const text = lower([input.text, input.idea, input.script].filter(Boolean).join(" "));
  const assumptions = [];
  const pick = (v, fallback, why) => { const c = clean(v, 200); if (c) return c; assumptions.push(why); return fallback; };
  const kind = input.kind === "ad" || /\b(ad|advert|commercial|promo|product)\b/.test(text) ? "ad" : "film";
  const platformWord = Object.keys(PLATFORMS).find((p) => new RegExp(`\\b${p}\\b`).test(text));
  const platform = pick(input.platform || platformWord, "tiktok", "Platform not given: made for TikTok, Reels and Shorts first.");
  const aspect = ["9:16", "16:9", "1:1"].includes(input.aspect) ? input.aspect : (assumptions.push(`Aspect not given: ${PLATFORMS[platform] || "9:16"} for ${platform}.`), PLATFORMS[platform] || "9:16");
  const sec = Math.round(Number(input.seconds) || Number((text.match(/\b(\d{1,3})\s*(?:s|sec|secs|seconds?)\b/) || [])[1]) || 0);
  const seconds = sec >= 6 && sec <= 180 ? sec : (assumptions.push(`Length not given: ${kind === "ad" ? 30 : 45} seconds.`), kind === "ad" ? 30 : 45);
  const objective = pick(input.objective, kind === "ad" ? "Make people want the product and know what it does" : "Tell one clear story that holds attention to the end",
    "Objective not given: " + (kind === "ad" ? "desire for the product and a clear idea of what it does." : "one clear story that holds attention."));
  const audience = pick(input.audience, kind === "ad" ? "People who would buy this product" : "Short-form viewers, 18 to 35", "Audience not given: " + (kind === "ad" ? "the people who buy this kind of product." : "short-form viewers, 18 to 35."));
  const feelWords = (text.match(/\b(ambition|precision|timeless|calm|joy|trust|luxury|premium|fun|playful|bold|warm|nostalgi\w*|inspir\w*|confiden\w*|fresh|energetic|emotional)\b/g) || []);
  const feeling = input.feeling ? clean(input.feeling, 120) : feelWords.length ? [...new Set(feelWords)].slice(0, 4).join(", ") : (assumptions.push("Feeling not given: curiosity, then satisfaction."), "curiosity, then satisfaction");
  const product = clean(input.product || input.link, 300);
  const questions = [];
  if (kind === "ad" && !product && !input.photo) questions.push("Which product is this for? Paste its link or a photo.");
  return {
    kind, objective, audience, feeling, platform, aspect, seconds, product: product || null,
    deliverables: Array.isArray(input.deliverables) && input.deliverables.length ? input.deliverables.slice(0, 6).map((d) => clean(d, 40)) : ["master " + aspect, "captions", "thumbnail"],
    constraints: Array.isArray(input.constraints) ? input.constraints.slice(0, 8).map((c) => clean(c, 160)) : [],
    assumptions, questions: questions.slice(0, 1),
  };
}

// ---- creative directions ----
const DIRECTIONS = [
  { id: "emotional", name: "Emotional cinematic story", pace: "slow", fits: /\b(story|emotion\w*|family|journey|dream|ambition|nostalgi\w*|inspir\w*|timeless|warm)\b/, why: "A character's moment makes the viewer feel it before the product or point is shown." },
  { id: "premium", name: "Premium luxury commercial", pace: "slow", fits: /\b(luxury|premium|watch|perfume|jewel\w*|precision|craft\w*|elegan\w*|timeless|gold)\b/, why: "Controlled light, macro detail and space let the product look worth its price." },
  { id: "social", name: "Fast social ad", pace: "fast", fits: /\b(tiktok|reels|shorts|viral|fun|playful|bold|energetic|gen ?z|trend\w*|hook)\b/, why: "A hook in the first second and quick cuts hold a scrolling viewer." },
  { id: "documentary", name: "Documentary authenticity", pace: "medium", fits: /\b(real|honest|authentic|review|testimonial|ugc|everyday|trust|behind)\b/, why: "A real-feeling person in a real place earns trust faster than polish." },
];
function directions(b = {}) {
  // an assumed platform is not a signal of taste: only what the owner said is scored
  const platformSaid = !(b.assumptions || []).some((a) => /^Platform not given/.test(a));
  const text = lower([b.objective, b.audience, b.feeling, platformSaid ? b.platform : "", b.product, ...(b.constraints || [])].join(" "));
  const scored = DIRECTIONS.map((d) => {
    let score = 50 + (d.fits.test(text) ? 30 : 0);
    if (Number(b.seconds) <= 15 && d.pace === "slow") score -= 15; // a slow direction has no room in a very short film
    if (Number(b.seconds) >= 45 && d.pace === "fast") score -= 10;
    if (b.kind === "ad" && d.id === "emotional" && !/\b(story|emotion|family|journey)\b/.test(text)) score -= 5;
    if (platformSaid && b.aspect === "9:16" && d.id === "social") score += 5;
    return { id: d.id, name: d.name, pace: d.pace, why: d.why, score };
  }).sort((x, y) => y.score - x.score);
  return { recommended: scored[0], alternatives: scored.slice(1, 3), all: scored };
}

// ---- the shot specification ----
const SIZE = { establishing: "extreme wide", wide: "wide", two: "medium two-shot", medium: "medium", ots: "over-the-shoulder", closeup: "close-up", extreme: "extreme close-up", pov: "point of view", tracking: "medium, moving", pushin: "medium to close", reaction: "close-up", insert: "insert close-up" };
const MOVE = { tracking: "tracking alongside the subject", pushin: "slow push-in", establishing: "slow drift or locked off", pov: "handheld, as the character moves" };
const LENS = { establishing: "wide lens, deep focus", wide: "wide lens, deep focus", two: "normal lens", medium: "normal lens", ots: "portrait lens, shallow focus on the speaker", closeup: "portrait lens, shallow depth of field", extreme: "macro look, very shallow focus", pov: "wide lens at eye height", tracking: "normal lens", pushin: "portrait lens, focus held on the subject", reaction: "portrait lens, shallow depth of field", insert: "macro look, shallow focus on the object" };
const WHY = { establishing: "shows where we are and where everyone stands before we go closer", wide: "shows the whole action and the body", two: "keeps both people and their relationship in one frame", medium: "holds the character and what they do with their hands", ots: "puts us with the listener while we watch the speaker", closeup: "lets the audience read the feeling on the face", extreme: "makes one detail matter", pov: "puts the audience in the character's eyes", tracking: "carries us along with the movement", pushin: "builds tension or realisation as we move in", reaction: "shows what the words did to the listener", insert: "shows the object or hand that the story turns on" };
const FEEL = { hook: "curious", incident: "surprised", discovery: "intrigued", turn: "surprised", payoff: "satisfied", resolution: "settled", escalation: "tense", goal: "invested", situation: "oriented", experiment: "hopeful", production: "engaged" };

function spec(s, plan = {}, i = 0) {
  const beats = Array.isArray(plan.beats) ? plan.beats : [];
  const b = beats[(Number(s.beat) || 0) - 1] || null;
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [];
  const prev = shots[i - 1];
  const type = s.shot || "medium";
  const lines = (s.lines || []).map((l) => `${l.who}: "${clean(l.text, 80)}"${l.feel ? ` (${l.feel})` : ""}${l.face ? `, face: ${l.face}` : ""}${l.body ? `, body: ${l.body}` : ""}`);
  const purpose = b ? `${b.purpose}: ${clean(b.event || b.action, 160)}` : clean(s.title, 120) ? `shows ${clean(s.title, 120)}` : "";
  const depends = [];
  if (prev && (s.continues || (prev.scene && prev.scene === s.scene))) depends.push(`shot ${i}`);
  if (b) for (const n of b.needs || []) { const at = shots.findIndex((x) => Number(x.beat) === n); if (at >= 0 && at !== i) depends.push(`shot ${at + 1}`); }
  const checks = [];
  if (b && (b.action || b.event)) checks.push(`the audience sees: ${clean(b.action || b.event, 140)}`);
  if (s.lines && s.lines.length) checks.push("every line is heard, from the right face, inside the shot");
  if (s.to) checks.push(`ends on: ${clean(s.to, 120)}`);
  if (b && (b.changes || []).length) checks.push(`the ${b.changes[0].item} changes on screen`);
  if (["insert", "extreme"].includes(type)) checks.push("the object is sharp and correct, with its real shape and text");
  if (!checks.length && clean(s.prompt)) checks.push("the subject and action in the description are shown from start to end");
  return {
    shot: i + 1, scene: Number(s.scene) || null, purpose,
    subject: clean(s.prompt, 200), camera: MOVE[type] || (s.energy === "high" ? "handheld energy" : "steady"), size: SIZE[type] || type, lens: LENS[type] || "normal lens",
    light: clean(plan.lighting || (plan.look && `the "${plan.look}" look`) || "motivated by the scene's own light sources", 120),
    start: clean(s.from, 160) || (prev && prev.to ? clean(prev.to, 160) : ""), end: clean(s.to, 160),
    performance: lines.length ? lines.join("; ") : clean(s.reaction, 160) || "", feel: (b && (b.feeling || FEEL[b.purpose])) || "",
    depends: [...new Set(depends)], checks, why: (WHY[type] || "moves the story on") + (b && b.why ? `, because ${clean(b.why, 120)}` : ""),
    seconds: Number(s.seconds) || null,
  };
}

// ---- checks before Approval B ----
const COLOURS = "black|white|red|blue|green|yellow|pink|purple|orange|brown|grey|gray|beige|navy|cream|gold|silver";
const GARMENTS = "jacket|coat|shirt|t-shirt|tee|dress|hoodie|sweater|jumper|blazer|suit|skirt|jeans|trousers|pants|shorts|cap|hat|scarf|top|blouse|vest";
const WEAR = new RegExp(`\\b(${COLOURS})\\s+(?:[a-z-]+\\s+)?(${GARMENTS})\\b`, "g");
const DIRS = { left: "left", right: "right" };

function check(plan = {}) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [];
  const specs = shots.map((s, i) => spec(s, plan, i));
  const problems = [], coverage = [];
  specs.forEach((x) => {
    if (!x.purpose) problems.push({ shot: x.shot, kind: "purpose", note: `Shot ${x.shot} has no story purpose: say what it shows the audience, or cut it.` });
    if (!x.checks.length) problems.push({ shot: x.shot, kind: "checks", note: `Shot ${x.shot} has nothing QC could check it against.` });
  });
  // coverage, scene by scene
  const scenes = new Map();
  shots.forEach((s, i) => { const k = Number(s.scene) || 1; if (!scenes.has(k)) scenes.set(k, []); scenes.get(k).push({ s, i }); });
  const productAd = /\b(ad|product|commercial|brand)\b/i.test(String(plan.idea || plan.title || "")) || !!plan.product;
  let sawInsert = false;
  for (const [k, list] of scenes) {
    const types = list.map((x) => x.s.shot);
    const speakers = [...new Set(list.flatMap((x) => (x.s.lines || []).map((l) => l.who)))];
    if (k === 1 || list[0].s.place !== undefined) {
      if (k === 1 && list.length >= 2 && !types.some((t) => ["establishing", "wide", "tracking"].includes(t))) coverage.push({ scene: k, kind: "establishing", note: `Scene ${k} never shows the whole place: add a wide or establishing shot so the audience knows where they are.` });
    }
    if (speakers.length >= 2) {
      const faced = speakers.filter((n) => list.some((x) => ["closeup", "ots", "medium", "reaction"].includes(x.s.shot) && (x.s.lines || []).some((l) => l.who === n)));
      if (faced.length < speakers.length) coverage.push({ scene: k, kind: "reverse", note: `Scene ${k} is a conversation, but not every speaker gets their own angle: add a reverse or over-the-shoulder shot.` });
      if (!types.includes("reaction") && list.length >= 3) coverage.push({ scene: k, kind: "reaction", note: `Scene ${k} has no reaction shot: the listener is never seen taking the words in.` });
    }
    if (types.some((t) => ["insert", "extreme"].includes(t))) sawInsert = true;
  }
  if (productAd && shots.length >= 3 && !sawInsert) coverage.push({ scene: null, kind: "insert", note: "No insert or detail shot of the product: add one so it is seen clearly and correctly." });
  // two same-framed shots in a row (a jump cut) that are not one continuing shot
  shots.forEach((s, i) => { const p = shots[i - 1]; if (p && p.shot === s.shot && !s.continues && (p.scene === s.scene)) problems.push({ shot: i + 1, kind: "framing", note: `Shots ${i} and ${i + 1} are framed the same way in one scene: change the size or angle, or it reads as a jump.` }); });
  // screen direction inside a scene: leaving to one side, the next shot should not enter from that same side
  shots.forEach((s, i) => {
    const p = shots[i - 1]; if (!p || p.scene !== s.scene) return;
    const exit = (lower(p.to).match(/\b(?:exits?|leaves?|walks?|runs?|moves?|heads?)\b[^.]*?\b(left|right)\b/) || [])[1];
    const enter = (lower(s.from).match(/\b(?:enters?|comes?|arrives?|walks? in)\b[^.]*?\bfrom the (left|right)\b/) || [])[1];
    if (exit && enter && exit === enter) problems.push({ shot: i + 1, kind: "direction", note: `Screen direction breaks between shots ${i} and ${i + 1}: someone who leaves ${DIRS[exit]} should enter the next shot from the ${exit === "left" ? "right" : "left"}.` });
  });
  // costume continuity: the same garment in a different colour, with no beat that changes it
  const changed = new Set((plan.beats || []).flatMap((b) => (b.changes || []).map((c) => lower(c.item))));
  const worn = new Map(); // garment -> { colour, shot }
  shots.forEach((s, i) => {
    for (const m of lower(s.prompt).matchAll(WEAR)) {
      const [, colour, garment] = m, was = worn.get(garment);
      if (was && was.colour !== colour && ![...changed].some((c) => c.includes(garment))) problems.push({ shot: i + 1, kind: "costume", note: `The ${garment} is ${was.colour} in shot ${was.shot} and ${colour} in shot ${i + 1}, with no story reason: keep it ${was.colour}, or add the change to the story.` });
      if (!was) worn.set(garment, { colour, shot: i + 1 });
    }
  });
  return { specs, problems, coverage, ok: !problems.some((p) => ["purpose", "checks"].includes(p.kind)) };
}

/** The notes a plan shows before the owner approves it (Approval B), in plain words. */
function notes(result) {
  return [...result.problems, ...result.coverage].map((p) => p.note).slice(0, 8);
}

module.exports = { brief, directions, DIRECTIONS, spec, check, notes, SIZE, LENS, WHY };
