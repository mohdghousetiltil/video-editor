// Map Documentary, a look of the 2.5D page: the approved script becomes one beat per sentence on an engraved paper map.
// No video model is used; assets/mapdoc/render.py draws the film. The paid parts are this plan (one text request) and the
// ElevenLabs narration.
const ART = ["king", "man", "woman", "child", "soldier", "gem", "crown", "ship", "treaty", "castle", "throne", "sword", "coins", "temple", "mountain", "book"];
const MODEL = "elevenlabs/eleven-turbo-v2.5";
const VOICES = ["george", "brian", "daniel", "adam", "bill", "sarah", "alice", "lily"];
const MAX_BEATS = 16;

// one sentence per beat; very short ones ride with the one before
function sentences(script) {
  const raw = String(script || "").replace(/\s+/g, " ").trim().match(/[^.!?]+(?:[.!?]+["'”’)]*(?=\s|$)|$)/g) || [];
  const out = [];
  for (const s of raw.map((x) => x.trim()).filter(Boolean)) {
    const prev = out[out.length - 1];
    if (prev && (s.split(" ").length < 4 || out.length >= MAX_BEATS)) out[out.length - 1] = prev + " " + s;
    else out.push(s);
  }
  return out;
}

// the script is written for a map: the same reply shape as the 2.5D script, so its sources and approval work unchanged
function scriptPrompt(base, { seconds }) {
  const sentences = Math.max(5, Math.min(14, Math.round(seconds / 5)));
  return {
    ...base,
    system: [
      "THIS FILM IS A MAP DOCUMENTARY: the viewer sees only an engraved paper map with a moving camera, drawn arrows, dates and small cut-outs. These rules override any other advice about what can be shown.",
      "Tell a true story that MOVES ACROSS REAL PLACES: a journey, a route, a conquest, a trade, a migration, a search, or an object changing hands. If the idea has no geography, follow where it happened and where it spread.",
      `Write about ${sentences} sentences (never more than 14). Each sentence is one scene: one event at one named place or between two named places, with the year when it is known.`,
      "Name the towns, sites, rivers or seas, and use the names they had at that time. Name the few people who matter and say who they were.",
      "Never write camera or picture directions, and never refer to the map. Open with a question or surprising fact that does not give away the ending.",
      "",
      base.system,
    ].join("\n"),
  };
}

const IDEAS = "You suggest topics for short documentaries told on a map. Each is one true, checkable story that travels between real places (a journey, route, expedition, conquest, trade, migration, search or an object changing hands) and holds one surprise. Reply only as JSON {\"ideas\":[\"...\"]}: five ideas, each one sentence of at most 14 words, phrased as a question or a hook, never a generic subject.";
const AREAS = ["trade routes", "voyages of exploration", "famous treasures that changed hands", "ancient empires", "how a food crossed the world", "expeditions that vanished", "inventions that travelled", "Indian history", "the spread of an idea", "great escapes and rescues", "pirates and navies", "pilgrimage and migration"];

function planPrompt({ title, lines }) {
  const system = `You plan a documentary told on an engraved paper map. One beat per numbered narration line, same order, same count.
Answer with JSON only:
{"title": "short question or hook, max 28 characters, must not give away the ending",
 "token": one art name for the object the story follows, or null,
 "payoff": "2 or 3 words for the last moment, max 12 characters" ,
 "beats": [{"title": "max 18 characters",
   "places": [{"name": "town or site", "lon": 0, "lat": 0}],   // 1 to 3 real places this line is about, true coordinates
   "regions": [{"name": "country or sea as it was called THEN", "lon": 0, "lat": 0}],   // 0 to 3 names engraved on the map
   "year": {"text": "1739", "word": "word in the line when it appears"} or null,   // only a year the line states
   "figures": [{"art": "name", "label": "max 24 characters", "word": "word in the line"}],   // 0 to 2
   "tags": [{"text": "max 18 characters", "word": "word in the line"}],   // 0 to 4, for lists
   "note": {"text": "max 30 characters", "word": "word in the line"} or null,
   "route": [[lon, lat], [lon, lat]] or null,   // only when something travels in this line
   "route_word": "word in the line" or null,
   "region": {"lon": 0, "lat": 0, "radius": 2, "word": "word in the line"} or null}]}   // an area the line takes or names
Art names: ${ART.join(", ")}. People are generic cartoon figures, never a likeness.
Rules: every beat has at least one thing besides places (year, figure, tag or note). Never state a fact that is not in the narration.
No modern borders or modern country names for old events.`;
  const user = `Title: ${title}\n` + lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
  return { system, user };
}

const text = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).trim();
const num = (v, lo, hi) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : null);
function point(p) {
  const lon = num(p?.lon ?? p?.[0], -179, 179), lat = num(p?.lat ?? p?.[1], -75, 78);
  return lon === null || lat === null ? null : { lon, lat };
}
const list = (v) => (Array.isArray(v) ? v : []);

// whatever the model answered, the renderer only ever gets this shape
function cleanPlan(raw, { title, lines }) {
  const r = raw && typeof raw === "object" ? raw : {};
  let last = null;
  const first = list(r.beats).flatMap((b) => list(b?.places)).map(point).find(Boolean);
  if (!first) throw Object.assign(new Error("The planner placed nothing on the map. Try again."), { status: 502 });
  const beats = lines.map((line, i) => {
    const b = list(r.beats)[i] || {};
    let places = list(b.places).map((p) => { const at = point(p); return at && { name: text(p.name, 24), ...at }; }).filter((p) => p && p.name).slice(0, 3);
    if (!places.length) places = last || [{ name: text(list(r.beats).flatMap((x) => list(x?.places))[0]?.name, 24) || "Here", ...first }];
    last = places;
    const word = (v) => text(v, 30);
    const route = list(b.route).map(point).filter(Boolean).slice(0, 8).map((p) => [p.lon, p.lat]);
    const region = b.region && point(b.region);
    const year = b.year && text(b.year.text, 6);
    return {
      text: line,
      title: text(b.title, 22) || `Part ${i + 1}`,
      places,
      regions: list(b.regions).map((x) => { const at = point(x); return at && { name: text(x.name, 22), ...at }; }).filter((x) => x && x.name).slice(0, 3),
      year: year ? { text: year, word: word(b.year.word) } : null,
      figures: list(b.figures).filter((f) => f && ART.includes(f.art)).slice(0, 2).map((f) => ({ art: f.art, label: text(f.label, 26), word: word(f.word) })),
      tags: list(b.tags).map((t) => ({ text: text(t?.text, 20), word: word(t?.word) })).filter((t) => t.text).slice(0, 4),
      note: b.note && text(b.note.text, 32) ? { text: text(b.note.text, 32), word: word(b.note.word) } : null,
      route: route.length > 1 ? route : null,
      route_word: word(b.route_word) || null,
      region: region ? { ...region, radius: num(b.region.radius, 0.5, 8) ?? 2, word: word(b.region.word) } : null,
    };
  });
  return { title: text(r.title, 30) || text(title, 30), token: ART.includes(r.token) ? r.token : null, payoff: text(r.payoff, 12), beats };
}

// narration price (the speech service does not report it): about 15 characters a second
const voiceCost = (lines, perSec) => +((lines.join(" ").length / 15) * perSec).toFixed(4);

module.exports = { ART, MODEL, VOICES, MAX_BEATS, IDEAS, AREAS, scriptPrompt, sentences, planPrompt, cleanPlan, voiceCost };
