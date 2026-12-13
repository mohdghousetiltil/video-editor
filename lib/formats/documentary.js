// Documentary film, a look of the 2.5D page: the approved script becomes one beat per sentence, each either a short generated
// footage shot (dark, cinematic, a reconstruction) or a paper card drawn free from the archive kit (map, name badge, flip clock,
// callout drawing). assets/archive/doc_render.py cuts them together over the ElevenLabs narration, 16:9.
// Paid parts: this plan (one text request), the narration, and the footage clips (one video request each, only on the user's yes).
const md = require("./mapdoc"); // the same narration voices, sentence splitting, moods and price rule as the Map film
const archive = require("./archive");

const MAX_BEATS = 14;
const MAX_FOOTAGE = 8;                          // the cost stays bounded: the rest are cards
const FOOTAGE_MODEL = "x-ai/grok-imagine-video-1.5-lite";
const FOOTAGE_RES = "720p";
const FOOTAGE_RATE = 0.03;                      // dollars per second at 720p, from lib/models.js
const CARDS = ["map", "badge", "clock", "callout", "mood"];
const SECS_PER_WORD = 0.39;                     // narration pace, about 2.6 words a second

const coord = (v, lim) => { const n = Number(v); return v !== null && v !== "" && Number.isFinite(n) && Math.abs(n) <= lim ? +n.toFixed(2) : null; }; // a place the renderer can draw, or none
const text = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).trim();
const list = (v) => (Array.isArray(v) ? v : []);

// how long a beat's clip is asked to be: the spoken line plus a breath, within what the model makes cheaply
const clipSeconds = (line) => Math.max(3, Math.min(8, Math.ceil(String(line).split(/\s+/).filter(Boolean).length * SECS_PER_WORD + 0.6)));

function scriptPrompt(base, { seconds }) {
  const n = Math.max(6, Math.min(MAX_BEATS, Math.round(seconds / 5)));
  return {
    ...base,
    system: [
      "THIS FILM IS A DOCUMENTARY: dark cinematic reconstruction footage cut with paper graphics (a map, a name badge, a clock, a labelled drawing). Each sentence is one shot or one graphic, so every sentence must be easy to picture: a place, a person by name or role, a number of hours or days, a mechanism.",
      "Tell ONE true, checkable story with real stakes, a turning point, and an ending that changes what the first line meant. Name the place and the year or the time elapsed where the sources give it.",
      `Write about ${n} sentences (never more than ${MAX_BEATS}), one claim or one turn each, in short spoken sentences with precise verbs. Open with a specific image or a moment of danger, never a greeting or "Did you know". Close with the verified consequence, not a moral.`,
      "Only state what the sources support. Where accounts differ, say so briefly. Never invent quotes, numbers, feelings or motives. Never write camera or picture directions.",
      "",
      base.system,
    ].join("\n"),
  };
}

function planPrompt({ title, lines }) {
  const system = `You plan a documentary told with footage shots and paper cards. One beat per numbered narration line, same order, same count.
Answer with JSON only:
{"title": "short hook, max 28 characters, must not give away the ending",
 "mood": "${md.MOODS.join("|")}",
 "beats": [{"title": "max 34 characters, what this beat is about",
   "kind": "footage" or "card",
   "shot": "footage only: ONE continuous cinematic shot in one sentence, what the camera sees and how it moves; dark, moody, realistic; no text, no logos, nobody recognisable as a real person",
   "card": null or one of
     {"type":"map","place":"max 24 characters","lon":number,"lat":number,"to":"empty, or the end of a journey (max 24 characters)","lon2":number or null,"lat2":number or null,"caption":"max 26 characters","tag":"max 18 characters"}   // the line names a real place on Earth, or a journey from one place to another; lon and lat are decimal degrees (east and north positive) and are used to draw the real coastline and a route line; no vessels, no made-up places
     {"type":"badge","name":"max 26 characters","role":"max 28 characters"}                                // the line introduces a named person and what they do
     {"type":"clock","number":"digits only","unit":"max 22 characters, like hours earlier or days later"}   // the line states an elapsed time or a count
     {"type":"callout","text":"max 56 characters, the one key fact of the line in plain words","tag":"max 22 characters"}    // the line states a fact worth reading on screen; the card shows exactly this text
 }]}
Rules: about ${Math.round(lines.length * 0.55)} beats are footage and the rest cards, alternating so no more than two footage beats in a row. Beat 1 is footage. At most ${MAX_FOOTAGE} footage beats. Use a card only when its line states the facts the card shows; never put a fact on a card that is not in the narration. Every card type may be used more than once but never twice in a row. A "shot" describes what a viewer would plausibly see for that line, as a reconstruction, never a claim about what the real footage looked like.`;
  const user = `Title: ${title}\n` + lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
  return { system, user };
}

const STYLE = "Cinematic documentary reconstruction, dark teal and amber colour grade, shallow depth of field, natural motion, film grain. No text, no captions, no logos, no watermark, no one recognisable as a real person.";

// whatever the model answered, the renderer only ever gets this shape
function cleanPlan(raw, { title, lines, maxFootage }) {
  const r = raw && typeof raw === "object" ? raw : {};
  let footage = 0, lastCard = null;
  const beats = lines.map((line, i) => {
    const b = list(r.beats)[i] || {};
    const c = b.card && typeof b.card === "object" ? b.card : null;
    let card = null;
    if (c && CARDS.includes(c.type)) {
      if (c.type === "map" && text(c.place, 24)) card = { type: "map", place: text(c.place, 24), lon: coord(c.lon, 180), lat: coord(c.lat, 80), to: text(c.to, 24), lon2: coord(c.lon2, 180), lat2: coord(c.lat2, 80), caption: text(c.caption, 26) || text(c.place, 26), tag: text(c.tag, 18) };
      else if (c.type === "badge" && text(c.name, 26)) card = { type: "badge", name: text(c.name, 26), role: text(c.role, 28) };
      else if (c.type === "clock" && /\d/.test(String(c.number))) card = { type: "clock", number: String(c.number).replace(/\D/g, "").slice(0, 3) || "0", unit: text(c.unit, 22) || "later" };
      else if (c.type === "mood") card = { type: "mood", title: text(c.title, 34) || text(b.title, 34) };
      else if (c.type === "callout" && text(c.text, 56)) card = { type: "callout", text: text(c.text, 56), tag: text(c.tag, 22) || "Look closely" };
    }
    if (card && card.type === lastCard && card.type !== "mood") card = null; // never the same card twice in a row
    let kind = card ? "card" : "footage";
    if (b.kind === "footage" && !card) kind = "footage";
    if (i === 0) { kind = "footage"; card = null; }
    if (kind === "footage" && footage >= MAX_FOOTAGE) { kind = "card"; card = { type: "mood", title: text(b.title, 34) || `Part ${i + 1}` }; }
    if (kind === "footage") footage++;
    lastCard = card ? card.type : null;
    const t = text(b.title, 34) || `Part ${i + 1}`;
    return {
      text: line, title: t, kind, card: kind === "card" ? card : null,
      shot: kind === "footage" ? `${text(String(b.shot || "").replace(STYLE, ""), 400) || `A cinematic shot that fits: ${text(line, 160)}`} ${STYLE}`.slice(0, 700) : null,
    };
  });
  // a smaller footage budget keeps the first shot and spreads the rest evenly; the others become title plates
  const idx = beats.map((b, i) => (b.kind === "footage" ? i : -1)).filter((i) => i >= 0);
  const cap = Number.isFinite(Number(maxFootage)) ? Math.max(1, Math.min(MAX_FOOTAGE, Math.round(Number(maxFootage)))) : MAX_FOOTAGE;
  if (idx.length > cap) {
    const keep = new Set(Array.from({ length: cap }, (_, k) => idx[Math.round((k * (idx.length - 1)) / Math.max(1, cap - 1))]));
    for (const i of idx) if (!keep.has(i) && i > 0) Object.assign(beats[i], { kind: "card", card: { type: "mood", title: beats[i].title }, shot: null });
  }
  return { title: text(r.title, 30) || text(title, 30), mood: md.MOODS.includes(r.mood) ? r.mood : "mystery", beats };
}

// what the film costs besides the plan: the narration and the footage clips (a footage beat that fails is simply not charged)
function footageCost(plan) {
  const shots = plan.beats.filter((b) => b.kind === "footage");
  const seconds = shots.reduce((a, b) => a + clipSeconds(b.text), 0);
  return { clips: shots.length, seconds, cost: +(seconds * FOOTAGE_RATE).toFixed(4) };
}

module.exports = {
  MAX_BEATS, MAX_FOOTAGE, FOOTAGE_MODEL, FOOTAGE_RES, FOOTAGE_RATE, MODEL: md.MODEL, VOICES: md.VOICES, IDEAS: archive.IDEAS, AREAS: archive.AREAS,
  sentences: md.sentences, voiceCost: md.voiceCost, scriptPrompt, planPrompt, cleanPlan, footageCost, clipSeconds,
};
