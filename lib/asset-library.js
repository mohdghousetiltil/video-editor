// The CC0 asset library (tools/asset-library/index.json): about 4,300 ready 3D models (Grab3D and Poly Haven scans), all GLB at real-world size in metres.
// pick(idea) finds the models that fit a story idea with a free keyword search, so the AI that writes the 3D world can place real models instead of boxes.
// The files are served from the free Cloudflare Pages site vd0-assets (or from the local copy of the library when it is on this machine).
const fs = require("fs"), path = require("path");

const LOCAL = path.join(__dirname, "..", "public", "tests", "assets", "library");
const INDEX_FILES = [path.join(__dirname, "..", "tools", "asset-library", "index.json"), path.join(LOCAL, "index.json"), path.join(__dirname, "..", "..", "..", "tools", "asset-library", "index.json")];
const BASE = process.env.ASSET_BASE || (fs.existsSync(path.join(LOCAL, "index.json")) ? "/tests/assets/library/" : "https://vd0-assets.pages.dev/");

// words that say little about what to show
const STOP = new Set("the and with for from into onto over under that this then than are was were its his her their they them who what when where which while one two three some very more most make made makes making film video story scene shot shots camera cinematic slowly slow fast short long sec second seconds clip about around through across along back front side near far like just also only each every there here have has had being been will would could should can may might into upon walk walks walking run runs running ride rides riding rode drive drives driving drove glowing shining burning flickering quiet windy rainy snowy sunny dusty foggy misty stormy calm empty busy lonely rocky sandy grassy wooden stone small big large old young tiny huge tall chase chases chasing sit sits sitting stand stands look looks go goes come comes old young big small little past toward towards sunset sunrise morning evening dusk dawn golden-hour day daytime afternoon beautiful golden wooden wood metallic plastic painted carved red blue green yellow white black orange pink purple brown grey gray dark bright".split(" "));
// a story word -> words the model names use
const ALSO = {
  dog: "retriever labrador dachshund husky pug terrier shepherd poodle corgi beagle bulldog puppy", puppy: "dog", cat: "kitten coon tabby siamese persian", kitten: "cat",
  car: "sedan coupe hatchback taxi police suv pickup van jeep convertible roadster wagon", vintage: "classic retro antique roadster", retro: "classic vintage", classic: "vintage retro", cactus: "saguaro succulent", cacti: "cactus", cars: "car", vehicle: "car truck van bus", truck: "pickup lorry", bus: "coach",
  person: "villager man woman character", people: "villager man woman character", man: "villager character", woman: "villager character", boy: "kid child", girl: "woman kid child", teen: "woman", teenage: "woman", child: "kid", children: "kid",
  kid: "child", soldier: "marine knight", police: "officer cop", doctor: "nurse", farmer: "farm",
  house: "cottage home cabin villa hut", home: "house cottage", building: "house shop store tower office", city: "building street shop lamp road", town: "house shop street", village: "cottage hut house",
  tree: "pine oak palm birch bush", forest: "tree pine oak fern bush log stump", jungle: "palm fern tropical", garden: "flower bush bench fence", park: "bench tree lamp fountain",
  sea: "boat ship rock coast", ocean: "boat ship coast", beach: "palm umbrella chair coast", river: "boat bridge rock", lake: "boat rock dock", harbour: "boat ship pier dock", harbor: "boat ship pier dock",
  ship: "boat sail", boat: "ship canoe", plane: "airplane aircraft jet", airplane: "plane aircraft", rocket: "spaceship", space: "spaceship planet astronaut rocket", horse: "pony stallion mare", bird: "eagle parrot owl crow pigeon",
  kitchen: "stove fridge table chair cup plate", office: "desk chair computer", bedroom: "bed lamp wardrobe", room: "chair table sofa lamp", school: "desk teacher book",
  family: "man woman child kid", couple: "man woman", friends: "man woman", crowd: "man woman", lady: "woman", guy: "man", mother: "woman", mum: "woman", mom: "woman", father: "man", dad: "man", baby: "baby pram",
  businesswoman: "business woman", businessman: "businessman", grandma: "elderly woman grandma", grandmother: "elderly woman grandma", grandpa: "elderly man grandpa", grandfather: "elderly man grandpa",
  old: "elderly grandpa grandma antique", elderly: "old", picnic: "blanket basket", sailing: "sail sailboat boat", sailboat: "boat sail ship", cyclist: "bicycle bike", fishing: "fisherman rod",
  food: "bread fruit cake pizza burger", desert: "cactus camel rock", snow: "pine winter sled", night: "lamp lantern", fire: "campfire lantern", camp: "tent campfire log", castle: "tower wall knight",
  train: "locomotive wagon boxcar flatcar hopper tender passenger railway track", locomotive: "train wagon tender boxcar", freight: "wagon boxcar flatcar hopper tender container", carriage: "wagon passenger boxcar", carriages: "wagon passenger boxcar", wagons: "wagon", railway: "track train locomotive wagon", railroad: "railway", tracks: "track",
};
const cozy = (m) => m.e.style === "cozy stylised";
// words that only describe (an old man, a vintage taxi, a red kite): they help choose between models of the named thing but never bring in a model on their own (no vintage oil lamp for a vintage taxi)
const ADJ = new Set("old young little big small large tiny huge giant calm quiet rainy sunny snowy foggy misty stormy windy cloudy dark bright red orange yellow green blue purple pink white black brown grey gray golden silver wooden wood stone metal iron glass vintage retro classic modern ancient antique elderly new busy empty lonely happy sad beautiful pretty warm cold hot wet dry tall short narrow wide deep shallow distant nearby lush autumn summer winter spring evening morning afternoon sunset dawn dusk night".split(" "));
// outdoor ideas do not get things that only belong indoors (a desk lamp in a park)
const PLACE = /^(mountain|hill|valley|meadow|field|lake|sea|ocean|river|sky|desert|beach|forest|jungle|snow|countryside|landscape|coast|shore|island)$/;
const INDOORY = /\b(ceiling|desk|interior|chandelier|nightstand|bedside|office|kitchen|bathroom|sofa|bed|wardrobe|toilet|sink)\b/i;
const OUTDOOR = /\b(park|street|road|beach|sea|ocean|lake|river|forest|field|meadow|garden|city|town|village|pier|harbou?r|mountain|desert|snow|outside|outdoors?|yard|countryside|valley|hill|farm|jungle|island|coast|cliff|bridge)s?\b/i;
// the head noun of a model's name: the thing it is (a bench vice is a vice, a coffee table is a table, a man in a t-shirt is a man)
const headOf = (m) => { const n = String(m.e.name || "").toLowerCase().split(/\b(?:in|with|of|on|for)\b/)[0].split(/[^a-z]+/).filter((x) => x.length > 1 && !/^(small|medium|large|big|tall|short|low|poly|base|character|set|model|stylised|stylized|cozy|cosy|realistic|detailed)$/.test(x)); return stem(n[n.length - 1] || ""); };
const stem = (w) => w.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1");
const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && (!STOP.has(w) || ADJ.has(w))).map(stem); /* describing words are kept: they choose between models (ADJ) */

let MODELS = null;
function load() {
  if (MODELS) return MODELS;
  const f = INDEX_FILES.find((p) => fs.existsSync(p));
  if (!f) return (MODELS = []);
  try {
    MODELS = JSON.parse(fs.readFileSync(f, "utf8")).filter((e) => e.kind === "model" && /\.glb$/i.test(e.file || "")).map((e) => {
      const name = words(e.name), tags = words([...(e.tags || []), ...(e.cats || [])].join(" ")), notes = words(String(e.notes || "").slice(0, 240));
      return { e, name: new Set(name), tags: new Set(tags), notes: new Set(notes) };
    });
  } catch (err) { console.error("asset library:", err.message); MODELS = []; }
  return MODELS;
}

// a short description for the AI: what it is and how big, in a few words
function describe(e) {
  const r = (v) => +v.toFixed(v >= 1 ? 1 : 2); // exact to 10 cm, so pieces lined up end to end leave no gaps
  // dims are [x, y, z] of the file; the kit turns the file's front (+z) to face +x, so z is the length along the way it faces
  const dims = e.dims ? " " + r(e.dims[2]) + " m long, " + r(e.dims[0]) + " m wide, " + r(e.dims[1]) + " m tall" : "";
  const look = e.src === "polyhaven" ? ", real scan" : e.style === "cozy stylised" ? ", cosy stylised" : "";
  const clips = e.clips && e.clips.length ? ", animated (clips: " + e.clips.slice(0, 8).join(", ") + ")" : "";
  const kit = /\bmodular\b|\bkit\b|\bset\b|\bpack\b/i.test(e.name) ? ", a set of separate pieces laid out apart (place it whole as scenery, never tile or walk on it)" : "";
  // a road, track or path piece: which way it runs once placed (the kit turns the file's x to the scene's z), so copies are lined up along the road, not side by side
  const runs = e.run && e.dims && /\b(road|street|lane|rail|railway|track|path|walkway|sidewalk|pavement|bridge|fence|curb|kerb|canal)\b/i.test(e.name)
    ? ", its road or track runs along the scene's " + (e.run === "x" ? "z" : "x") + " axis (line copies up along " + (e.run === "x" ? "z" : "x") + ", " + r(e.run === "x" ? e.dims[0] : e.dims[2]) + " m apart)" : "";
  return e.name.replace(/\s+/g, " ").trim() + dims + look + clips + kit + runs;
}

const libName = (e) => "lib-" + e.id.replace(/^[a-z0-9]+:/, "").replace(/[^\w-]+/g, "-").slice(0, 60);
const entry = (e) => ({ name: libName(e), what: describe(e), url: BASE + (e.rigged || e.file), natural: true, rigged: !!e.rigged, clips: e.clips || [] });
// the entries for names a scene already uses (an edit keeps its models)
function byName(names) { const want = new Set(names || []); return want.size ? load().filter((m) => want.has(libName(m.e))).map((m) => entry(m.e)) : []; }

// the best models for an idea: up to n, varied (at most 6 from one category), animated versions for living things, smaller files first on a tie
function pick(idea, n = 40) {
  const list = load(); if (!list.length) return [];
  // realistic models first; the cosy stylised kits look cartoonish, so they only lead when the idea asks for that look
  const cartoon = /\b(cartoon|cute|cosy|cozy|toon|kids?|children'?s|pixar|animated|stylised|stylized|low.?poly|game)\b/i.test(String(idea || ''));
  const all = words(idea), girl = /\b(girls?|teen(age)?s?)\b/i.test(String(idea || ''));
  const base = all.filter((w) => !ADJ.has(w)), mods = all.filter((w) => ADJ.has(w)), want = new Map(), mod = new Map();
  for (const w of base) { if (!PLACE.test(w)) want.set(w, 3); for (const x of words(ALSO[w] || "")) if (!want.has(x)) want.set(x, 2); } /* a lake, a meadow or the mountains are the ground and water the kit makes, not a model (no moon rocks for mountains) */
  for (const w of mods) { mod.set(w, 2); for (const x of words(ALSO[w] || "")) if (!mod.has(x) && !want.has(x)) mod.set(x, 1.5); }
  if (!want.size) return [];
  const heads = new Set(want.keys()), outdoor = OUTDOOR.test(String(idea || ""));
  const scored = [];
  for (const m of list) {
    let s = 0;
    for (const [w, k] of want) { if (m.name.has(w)) s += 3 * k; else if (m.tags.has(w)) s += 1.5 * k; else if (m.notes.has(w)) s += 0.6 * k; }
    if (s > 0) { for (const [w, k] of mod) { if (m.name.has(w)) s += 3 * k; else if (m.tags.has(w)) s += 0.8 * k; } /* an elderly man for an old man, a 1950s roadster for a vintage car */
      if (!heads.has(headOf(m))) s *= 0.35; /* it only carries the word: a horse statue, a coffee table, a fisherman's hat */
      if (outdoor && ((m.tags.has("indoor") && !m.tags.has("outdoor")) || (INDOORY.test(m.e.name + " " + (m.e.tags || []).join(" ")) && !INDOORY.test(String(idea || ""))))) s *= 0.3;
      if (String(m.e.name).toLowerCase().split(/[^a-z]+/).some((x) => /^(covered|rusty|overgrown|abandoned|wrecked|wreck|burnt|broken|derelict|sunken|toy|miniature|statue|figurine|gingerbread|moon|lunar|martian|jack)$/.test(x) && !String(idea || "").toLowerCase().includes(x))) s *= 0.4; /* an overgrown lamp or a toy horse only when asked */
      { const said = new Set([...all, ...want.keys(), ...mod.keys()]), extra = String(m.e.name).toLowerCase().split(/[^a-z]+/).filter((x) => x.length > 2 && !/^(small|medium|large|big|tall|short|low|poly|set|model|cozy|cosy|realistic|detailed|stylised|stylized|the|and|with)$/.test(x) && !said.has(stem(x))).length; s -= Math.min(4.5, extra * 1.5); } /* fewest words the idea never said: an elderly man for an old man before a man in a t-shirt */
      if (/\bbase character\b/i.test(m.e.name)) s -= 6; /* a bare mannequin, never the best person */ }
    if (/\bkite\b/i.test(m.e.name) && !/\bshield\b/i.test(String(idea || ''))) continue; /* a kite is the kit's own K.kite (big, flying, on a string); the library has only a flat toy and a shield */
    if (/^teen girl$/i.test(m.e.name)) continue; /* reads as a boy (short hair, hoodie): a girl gets the woman model, a little smaller */
    if (/\bmodular\b/i.test(m.e.name)) continue; /* modular kits are sheets of separate parts laid out apart: placed whole they look scattered, so they are never offered */
    if (s > 0 && girl && /^(woman|woman in sweater)$/i.test(m.e.name)) s += 8;
    if (girl && /^(hoodie teen|teen character)$/i.test(m.e.name)) continue; /* both read as boys */
    if (girl && /\belf\b/i.test(m.e.name) && !/\b(elf|christmas|xmas)\b/i.test(String(idea || ''))) continue; /* a costume, only when asked */
    if (s > 0) scored.push({ m, s: s + (m.e.rigged ? 2 : 0) + (cartoon || !cozy(m) ? 0 : -6) - Math.min(2, (m.e.mb || 0) / 12) });
  }
  scored.sort((a, b) => b.s - a.s);
  { const top = scored.length ? scored[0].s : 0; for (let i = scored.length - 1; i >= 0; i--) if (scored[i].s < Math.max(2, top * 0.12) && !base.includes(headOf(scored[i].m))) scored.splice(i, 1); } /* a thing the idea names is never cut, however plain its model */
  // a realistic idea never gets the cartoon kits when enough realistic models match; the AI is not left to choose between the two looks
  // but a thing the idea names that exists only as a cosy model (a bicycle: the realistic matches are bicycle racks) keeps its best cosy model, better than none
  const nameWords = (m) => String(m.e.name || "").toLowerCase().split(/[^a-z]+/).filter(Boolean), keep = new Set();
  const ACCESSORY = /^(rack|stand|sign|statue|figurine|toy|hat|cover|mask|poster|helmet|lock|pump|parking|shed|bell|lamp|basket)$/;
  /* a realistic model counts as the thing itself when it names it (or a synonym) and is not just an accessory of it: a bicycle rack is not a bicycle, a Dutch ship is a boat */
  const ideaRaw = String(idea || "").toLowerCase(), STATE = /^(covered|rusty|overgrown|abandoned|wrecked|wreck|burnt|broken|derelict|sunken|toy|miniature|model)$/;
  const isThing = (m, ws) => { const n = nameWords(m); if (n.some((x) => STATE.test(x) && !ideaRaw.includes(x))) return false; /* a covered or wrecked car is not "a car" */ return n.map(stem).some((x, i) => ws.includes(x) && (i === n.length - 1 || /^(small|medium|large|big|tall|short|\d+|0\d)$/.test(n[i + 1]))); }; /* the head noun: a police officer is not a car, a bicycle rack is not a bicycle, Dutch Ship Medium is a ship */
  if (!cartoon) for (const w of base) { if (/^(pier|jetty|dock|boardwalk|wharf|quay|street|road|highway|city|town|forest|lake|sea|beach|park|desert|river|field)s?$/.test(w)) continue; /* places are built from road pieces, terrain, water and K.boardwalk */ const ws = [w, ...words(ALSO[w] || "")]; if (scored.some((x) => !cozy(x.m) && isThing(x.m, ws))) continue; const c = scored.filter((x) => { if (!cozy(x.m)) return false; const n = nameWords(x.m), last = stem(n[n.length - 1] || ''); return (last === w || ws.includes(last)) && !n.some((q) => STATE.test(q) || /^(interior|seat|dashboard|engine|tire|wheel|cockpit|mirror)$/.test(q)); })
        .map((x) => { const n = nameWords(x.m).map(stem), last = n.pop(), syn = new Set(words(ALSO[w] || '')), told = (q) => base.includes(q) || base.some((b) => b !== w && words(ALSO[b] || '').includes(q)); return { x, extra: n.filter((q) => q.length > 2 && !told(q)).length + (last === w || told(last) ? 0 : 0.5) }; }).sort((p, q) => p.extra - q.extra || q.x.s - p.x.s).map((o) => o.x)[0]; /* a 1950s roadster for a vintage car, not a police car: fewest words the idea never said */ /* the word names the thing itself: a "bicycle", a gas "station", not "glowing" mushrooms */ if (c) keep.add(c); }
  /* two-word things the idea names ("fishing boat", "street lamp"): when only a cosy model has both words, it is kept, since a galleon is not a fishing boat */
  if (!cartoon) { const toks = String(idea || "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
    for (let i = 0; i + 1 < toks.length; i++) { const pair = [toks[i], toks[i + 1].replace(/s$/, "")]; if (pair[0].length < 3) continue; if (/^(pier|jetty|dock|boardwalk|wharf|quay|tree|pine)$/.test(pair[1])) continue; /* piers are K.boardwalk, trees K.pine / K.tree */ const has = (m) => { const n = nameWords(m).map((x) => x.replace(/s$/, "")); return n.includes(pair[0]) && n[n.length - 1] === pair[1] || n[n.length - 2] === pair[1] && n.includes(pair[0]) && /^(small|large|big|old|\d+)$/.test(n[n.length - 1]); };
      if (scored.some((x) => !cozy(x.m) && has(x.m))) continue; const c = scored.filter((x) => cozy(x.m) && has(x.m)).sort((p, q) => nameWords(p.m).length - nameWords(q.m).length)[0]; if (c) keep.add(c); } }
  if (!cartoon && scored.filter((x) => !cozy(x.m)).length >= 8) for (let i = scored.length - 1; i >= 0; i--) if (cozy(scored[i].m) && !keep.has(scored[i])) scored.splice(i, 1);
  const out = [], seen = new Set(), perCat = {};
  const take = (m) => { if (seen.has(m) || out.length >= n) return; const c = (m.e.cats && m.e.cats[0]) || m.e.src; if ((perCat[c] = (perCat[c] || 0) + 1) > 6) return; seen.add(m); out.push(entry(m.e)); };
  // first the best two for every word the idea itself says (so the fisherman is not crowded out by wooden things), then the rest by score
  const living = (x) => (x.m.e.rigged ? 10 : 0) + (cartoon || !cozy(x.m) ? 0 : -8) + x.s; // a living thing named in the idea is usually its subject, so its animated model comes first
  for (const w of base) { const named = scored.filter((x) => x.m.name.has(w)), own = named.filter((x) => headOf(x.m) === w || words(ALSO[w] || '').includes(headOf(x.m))); (own.length ? own : named).sort((a, b) => living(b) - living(a)).slice(0, 3).forEach((x) => take(x.m)); } /* the thing itself first (a fisherman, not a fisherman's hat) */
  for (const w of base) for (const x of words(ALSO[w] || "")) scored.filter((y) => y.m.name.has(x)).slice(0, 1).forEach((y) => take(y.m));
  for (const { m } of scored) { if (out.length >= n) break; take(m); }
  if (girl) { for (const o of out) if (/^lib-woman(-in-sweater)?$/.test(o.name)) o.what += " (for a girl or teenager use it with multiplier 0.92)"; if (!/\belf\b/i.test(String(idea || ''))) out.sort((a, b) => (/^lib-woman$/.test(b.name) ? 1 : 0) - (/^lib-woman$/.test(a.name) ? 1 : 0)); }
  return out;
}

// the photographed sky that lights the scene (image-based lighting): one of the library's 1,087 HDR skies chosen by the idea's time of day, weather and place.
// Only the light is taken from it (paint and metal reflect a real sky); the visible sky stays the scene's own. Null when nothing fits, then the plain gradient light is used.
let SKIES = null;
function skies() {
  if (SKIES) return SKIES;
  const f = INDEX_FILES.find((p) => fs.existsSync(p)); if (!f) return (SKIES = []);
  try { SKIES = JSON.parse(fs.readFileSync(f, "utf8")).filter((e) => e.kind === "sky" && /\.hdr$/i.test(e.file || "")).map((e) => ({ e, words: new Set(words([e.name, ...(e.tags || []), ...(e.cats || [])].join(" "))), cats: new Set(e.cats || []) })); } catch (err) { console.error("sky library:", err.message); SKIES = []; }
  return SKIES;
}
const MOODS = [ // idea words -> what the sky should be like
  [/\b(dawn|sunrise|daybreak|first light|early morning|morning)\b/i, ["dawn", "sunrise", "morning"], "sunrise-sunset"], [/\b(sunset|dusk|evening|golden hour|twilight)\b/i, ["sunset", "dusk", "evening", "twilight"], "sunrise-sunset"],
  [/\b(night|midnight|moonlit|moonlight|stars?|starry)\b/i, ["night", "moon", "stars"], "night"], [/\b(overcast|rain|rainy|storm|stormy|fog|foggy|mist|misty|grey|gray|cloudy)\b/i, ["overcast", "cloud", "grey"], "overcast"],
  [/\b(snow|snowy|winter|frozen|ice)\b/i, ["snow", "winter"], null], [/\b(noon|midday|sunny|bright day|summer)\b/i, ["midday", "sun", "clear"], "midday"],
];
const PLACES = [[/\b(desert|dunes?|arid|sahara)\b/i, ["desert", "arid", "dune", "sand"]], [/\b(forest|woods?|jungle|trees?)\b/i, ["forest", "tree", "woods"]], [/\b(beach|sea|ocean|coast|shore|harbou?r)\b/i, ["beach", "sea", "ocean", "coast", "shore"]],
  [/\b(mountains?|alps|hills?|valley|meadow|field|grass|countryside|farm)\b/i, ["mountain", "hill", "grass", "field", "meadow", "farm", "hilltop"]], [/\b(city|street|town|urban|downtown|road)\b/i, ["street", "city", "urban", "road"]]];
const INDOOR_IDEA = /\b(room|kitchen|bedroom|office|studio|indoors?|inside|warehouse|garage|church interior)\b/i;
function pickSky(idea) {
  const list = skies(); if (!list.length) return null;
  const text = String(idea || ""), indoor = INDOOR_IDEA.test(text), want = new Map(); let cat = null;
  for (const [re, ws, c] of MOODS) if (re.test(text)) { ws.forEach((w) => want.set(w, (want.get(w) || 0) + 3)); if (c && !cat) cat = c; }
  for (const [re, ws] of PLACES) if (re.test(text)) ws.forEach((w) => want.set(w, (want.get(w) || 0) + 2));
  const best = list.map((m) => { let s = 0; for (const [w, k] of want) if (m.words.has(stem(w))) s += k; if (cat && m.cats.has(cat)) s += 4; if (!indoor) { if (m.cats.has("outdoor")) s += 2; if (m.cats.has("indoor") || m.cats.has("studio")) s -= 8; } else if (m.cats.has("indoor")) s += 2; if (cat !== "night" && m.cats.has("night")) s -= 6; if (m.cats.has("artificial light") && cat !== "night") s -= 2; return { m, s }; })
    .filter((x) => x.s >= 3).sort((a, b) => b.s - a.s || String(a.m.e.id).localeCompare(String(b.m.e.id)))[0];
  return best ? { name: best.m.e.name, url: BASE + best.m.e.file } : null;
}

module.exports = { pick, byName, pickSky, BASE };
