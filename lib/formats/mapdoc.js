// Map Documentary, a look of the 2.5D page: the approved script becomes one beat per sentence on an engraved paper map.
// No video model is used; assets/mapdoc/render.py draws the film. The paid parts are this plan (one text request) and the
// ElevenLabs narration.
const ART = ["king", "man", "woman", "child", "soldier", "gem", "crown", "ship", "treaty", "castle", "throne", "sword", "coins", "temple", "mountain", "book",
  "queen", "emperor", "merchant", "sailor", "monk", "general", "scholar", "narrator"];
// 60 more cut-out pictures: vehicles, sky, notes, pointing hands and everyday objects. A beat can show up to two of them.
const OBJECTS = ["caravel", "galleon", "steamship", "canoe", "train", "car", "truck", "plane", "biplane", "helicopter", "bicycle", "wagon", "chariot", "camel", "horse", "elephant", "tank", "submarine", "rocket", "balloon",
  "cloud", "storm", "sun", "moon", "stars", "lightning", "scroll", "letter", "sticky", "newspaper", "passport", "seal", "key", "lock", "ticket", "mapscroll",
  "hand", "arrow", "pin", "magnifier", "target", "bubble", "compass", "telescope", "hourglass", "lantern", "anchor", "trophy", "shield", "bow", "barrel", "chest",
  "bell", "clock", "bulb", "tree", "palm", "cactus", "torch", "bomb"];
ART.push(...OBJECTS);
// the people a film can use as prop avatars (cut-out drawings, no photos, nothing to pay)
const PEOPLE = ["king", "queen", "emperor", "general", "soldier", "merchant", "sailor", "monk", "scholar", "man", "woman", "child", "narrator"];
const MODEL = "elevenlabs/eleven-turbo-v2.5";
const VOICES = ["george", "brian", "daniel", "adam", "bill", "sarah", "alice", "lily"];
const MAX_BEATS = 16;
const maps = require("./mapdoc-maps");
const TERRAIN = ["forest", "mountain", "river", "desert", "lake"];
const ZOOMS = ["none", "in", "close"];

// the writer is asked for "a payoff that answers the hook" and sometimes says so out loud: that part is never narrated
const unmeta = (s) => String(s || "").replace(/,?\s*(?:(?:thus|and so|so)\s+)?\b(?:answering|resolving|closing|paying off|which answers|and that answers)\s+(?:the|our)\s+(?:opening\s+)?(?:hook|opening question)\b[^.!?,;]*/gi, "");

// one sentence per beat; very short ones ride with the one before
function sentences(script) {
  const raw = unmeta(script).replace(/\s+/g, " ").trim().match(/[^.!?]+(?:[.!?]+["'”’)]*(?=\s|$)|$)/g) || [];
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
      "Every word you write is spoken to the viewer. Never talk about the script itself: never say hook, payoff, opening, or that a question has now been answered. The last sentence simply tells the last fact.",
      "Name the towns, sites, rivers or seas, and use the names they had at that time. Name the few people who matter and say who they were.",
      "Never write camera or picture directions, and never refer to the map. The FIRST sentence is a spoken hook: a short question about the most surprising part, starting like \"Do you know...?\", \"What if...?\" or \"Why did...?\". It ends with a question mark, has no date, and does not give away the ending. The story starts with the second sentence.",
      "",
      base.system,
    ].join("\n"),
  };
}

// close-up scenes: the camera dives into one place and the story is explained there, on a paper wall, with the plan and the target drawn on
const SCENES = ["city", "port", "fortress", "camp", "field", "palace", "pyramids", "market", "bridge", "church", "pagoda"];
// the feeling of the whole story: the planner picks it and the music bed follows
const MOODS = ["epic", "mystery", "tense", "calm", "sorrow", "adventure"];

const IDEAS = "You suggest topics for short documentaries told on a map. Each is one true, checkable story that travels between real places (a journey, route, expedition, conquest, trade, migration, search or an object changing hands) and holds one surprise. Reply only as JSON {\"ideas\":[\"...\"]}: five ideas, each one sentence of at most 14 words, phrased as a question or a hook, never a generic subject.";
const AREAS = ["trade routes", "voyages of exploration", "famous treasures that changed hands", "ancient empires", "how a food crossed the world", "expeditions that vanished", "inventions that travelled", "Indian history", "the spread of an idea", "great escapes and rescues", "pirates and navies", "pilgrimage and migration"];

function planPrompt({ title, lines, map }) {
  const system = `You plan a documentary told on an engraved paper map. One beat per numbered narration line, same order, same count.
Answer with JSON only:
{"title": "short question or hook, max 28 characters, must not give away the ending",
 "token": one art name for what the story follows across the map, or null. A thing: gem, ship, treaty, sword, coins, book. A person: their avatar (king, queen, emperor, general, merchant, sailor...). Never a crown or throne standing in for a ruler: use the ruler's avatar,
 "payoff": "2 or 3 words for the last moment, max 12 characters" ,
 "mood": "${MOODS.join("|")}",   // the feeling of the whole story, it chooses the music
 "beats": [{"title": "max 18 characters",
   "places": [{"name": "town or site", "lon": 0, "lat": 0}],   // 1 to 3 real places this line is about, true coordinates
   "regions": [{"name": "country or sea as it was called THEN", "lon": 0, "lat": 0}],   // 0 to 3 names engraved on the map
   "year": {"text": "1739", "word": "word in the line when it appears"} or null,   // only a year the line states
   "figures": [{"art": "avatar", "label": "the person's name, max 24 characters", "word": "their name or title in the line"}],   // 0 to 2: each important person the line names
   "tags": [{"text": "max 18 characters", "word": "word in the line"}],   // 0 to 4, for lists
   "note": {"text": "max 30 characters", "word": "word in the line"} or null,
   "route": [[lon, lat], [lon, lat]] or null,   // only when something travels in this line
   "route_word": "word in the line" or null,
   "region": {"lon": 0, "lat": 0, "radius": 2, "word": "word in the line"} or null,   // an area the line takes or names
   "terrain": [{"kind": "forest|mountain|river|desert|lake", "name": "max 22 characters", "lon": 0, "lat": 0, "radius": 2, "path": [[lon, lat], [lon, lat]] (rivers only, along the water), "word": "word in the line"}],   // 0 to 2: ONLY a forest, mountain range, river, desert or lake the line is set in or crosses
   "props": [{"art": "picture", "word": "word in the line"}],   // 0 to 2 pictures that show something the line names: a vehicle, weather, a document, a pointing hand, an object
   "scene": {"kind": "${SCENES.join("|")}", "place": "the place, max 24 characters", "plan": [{"text": "max 22 characters", "word": "word in the line"}], "target": {"text": "max 22 characters", "word": "word in the line"} or null} or null}]}   // the camera dives INTO one place and the line is explained there
Pictures for "props" and "token": ${OBJECTS.join(", ")} (props are things, never people). Art names for people: ${PEOPLE.join(", ")}. Every named person is shown as a simple cut-out avatar. YOU choose the avatar that fits who they were. Never show the narrator. Never a likeness. Use the whole set: a different avatar for every different person (a king, then a general, a merchant, a monk...), the same one only when it is the same person again.
Beat 1 is the hook (a question): show the place the story starts at and no avatar.
Rules: every beat has at least one thing besides places (year, figure, tag or note). Never state a fact that is not in the narration.
No modern borders or modern country names for old events.
Close-up scenes: when a line is set at ONE specific city, port, fortress, camp, battlefield or palace and explains something there (a siege, an attack, a plan, a target, a meeting, a defence), give it a "scene": the camera zooms into that place and a drawing of it appears. "kind" says what the place is. "plan" is 0 to 3 short steps in order (how it was attacked, defended or done), "target" is what was aimed at (a gate, a wall, a harbour, a person). The kinds: city, port, fortress, camp, field (a battle line), palace, pyramids, market, bridge, church, pagoda. Use a scene for roughly every second or third line, never for a line that only travels.
Also give each beat "zoom": "in" when the camera should fly out and push into a NEW place, "close" to end on a slow close-up of one important place, or "none" when it stays where it is.${map ? `
The film is set on this map: ${map.name} (longitude ${map.bbox[0]} to ${map.bbox[1]}, latitude ${map.bbox[2]} to ${map.bbox[3]}). Keep the places inside it unless the story has to leave it.` : ""}`;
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
const far = (a, b) => !a || Math.abs(a.lon - b.lon) > 6 || Math.abs(a.lat - b.lat) > 5;

// a ruler travelling the map is the ruler, not a crown: when the story follows a crown or throne and a ruler is in the film, the ruler is what moves
const RULERS = ["king", "queen", "emperor"];
function tokenOf(r, rawBeats) {
  if (!ART.includes(r.token)) return null;
  if (r.token !== "crown" && r.token !== "throne") return r.token;
  const ruler = rawBeats.flatMap((b) => list(b?.figures)).map((f) => f?.art).find((a) => RULERS.includes(a));
  return ruler || r.token;
}

// every different person gets their own avatar; the same person keeps theirs. A second "king" becomes the next ruler-like avatar, never a copy.
const LIKE = [["king", "emperor", "general"], ["queen", "woman"], ["general", "soldier", "emperor"], ["soldier", "general", "man"], ["merchant", "sailor", "man"], ["sailor", "merchant", "man"], ["scholar", "monk", "man"], ["monk", "scholar", "man"], ["emperor", "king", "general"], ["woman", "queen"], ["man", "merchant", "sailor", "scholar", "monk", "soldier"], ["child", "man"]];
function spread(beats) {
  const owner = new Map(), used = new Map(); // person -> avatar, avatar -> person
  const key = (f) => (f.label || f.art).toLowerCase();
  for (const b of beats) {
    for (const f of b.figures) {
      const who = key(f);
      if (owner.has(who)) { f.art = owner.get(who); continue; }
      const order = [...(LIKE.find((g) => g[0] === f.art) || [f.art]), ...PEOPLE.filter((p) => p !== "narrator" && !["queen", "woman"].includes(p) === !["queen", "woman"].includes(f.art))];
      const pick = order.find((a) => !used.has(a)) || f.art;
      f.art = pick; owner.set(who, pick); used.set(pick, who);
    }
    if (b.figures.length === 2 && b.figures[0].art === b.figures[1].art) b.figures.pop();
  }
  return beats;
}

function cleanPlan(raw, { title, lines }) {
  const r = raw && typeof raw === "object" ? raw : {};
  const map = maps.cleanMap(r.map);
  let before = null;
  let last = null;
  const first = list(r.beats).flatMap((b) => list(b?.places)).map(point).find(Boolean);
  if (!first) throw Object.assign(new Error("The planner placed nothing on the map. Try again."), { status: 502 });
  const beats = lines.map((line, i) => {
    const b = list(r.beats)[i] || {};
    let places = list(b.places).map((p) => { const at = point(p); return at && { name: text(p.name, 24), ...at }; }).filter((p) => p && p.name).slice(0, 3);
    if (!places.length) places = last || [{ name: text(list(r.beats).flatMap((x) => list(x?.places))[0]?.name, 24) || "Here", ...first }];
    last = places;
    const word = (v) => text(v, 30);
    const terrain = list(b.terrain).filter((t) => t && TERRAIN.includes(t.kind)).map((t) => {
      const at = point(t), path = list(t.path).map(point).filter(Boolean).slice(0, 8).map((p) => [p.lon, p.lat]);
      if (t.kind === "river") return path.length > 1 ? { kind: "river", name: text(t.name, 22), lon: path[0][0], lat: path[0][1], radius: 1, path, word: word(t.word) } : null;
      return at ? { kind: t.kind, name: text(t.name, 22), ...at, radius: num(t.radius, .5, 6) ?? 2, path: null, word: word(t.word) } : null;
    }).filter(Boolean).slice(0, 2);
    const sc = b.scene && typeof b.scene === "object" && SCENES.includes(b.scene.kind) ? b.scene : null;
    const scene = sc && list(r.beats).slice(0, i).filter((x) => x?.scene && SCENES.includes(x.scene.kind)).length < Math.ceil(lines.length / 2) ? {
      kind: sc.kind,
      place: text(sc.place, 24) || places[0].name,
      plan: list(sc.plan).map((p) => ({ text: text(p?.text, 24), word: word(p?.word) })).filter((p) => p.text).slice(0, 3),
      target: sc.target && text(sc.target.text, 24) ? { text: text(sc.target.text, 24), word: word(sc.target.word) } : null,
    } : null;
    const asked = ZOOMS.includes(b.zoom) ? b.zoom : null;
    const zoom = scene ? "in" : asked || (i === 0 || far(before, places[0]) || terrain.length ? "in" : "none");
    before = places[0];
    const route = list(b.route).map(point).filter(Boolean).slice(0, 8).map((p) => [p.lon, p.lat]);
    const region = b.region && point(b.region);
    const year = b.year && text(b.year.text, 6);
    return {
      text: line,
      zoom,
      terrain,
      scene,
      props: list(b.props).filter((p) => p && OBJECTS.includes(p.art)).slice(0, 2).map((p) => ({ art: p.art, word: word(p.word) })),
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
  return { title: text(r.title, 30) || text(title, 30), map, token: tokenOf(r, list(r.beats)), payoff: text(r.payoff, 12), mood: MOODS.includes(r.mood) ? r.mood : "epic", beats: spread(beats) };
}

// narration price (the speech service does not report it): about 15 characters a second
const voiceCost = (lines, perSec) => +((lines.join(" ").length / 15) * perSec).toFixed(4);

module.exports = { OBJECTS, MOODS, SCENES, TERRAIN, PEOPLE, ZOOMS, maps, ART, MODEL, VOICES, MAX_BEATS, IDEAS, AREAS, scriptPrompt, sentences, unmeta, planPrompt, cleanPlan, voiceCost };
