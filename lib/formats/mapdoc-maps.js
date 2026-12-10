// Map choice for a map film: ready-made regions plus a small list of countries, so "Egypt and Iran" or "Silk Road" becomes a map
// area without any request. Pure data and lookup: free, and the same words always give the same map.
// bbox is [lon0, lon1, lat0, lat1]; a country is its middle point and a rough radius in degrees (used to colour it in).
const PRESETS = {
  world: { name: "The world", bbox: [-170, 180, -55, 80], alias: ["world", "global", "earth"] },
  europe: { name: "Europe", bbox: [-12, 45, 34, 66], alias: ["europe", "european"] },
  mediterranean: { name: "The Mediterranean", bbox: [-10, 38, 29, 46], alias: ["mediterranean", "med sea"] },
  middle_east: { name: "The Middle East", bbox: [25, 65, 12, 42], alias: ["middle east", "arabia", "persia", "mesopotamia", "levant"] },
  south_asia: { name: "South Asia", bbox: [60, 95, 5, 38], alias: ["south asia", "subcontinent", "indian subcontinent"] },
  india: { name: "India", bbox: [67, 98, 6, 37], alias: [] },
  central_asia: { name: "The Silk Road", bbox: [30, 125, 15, 50], alias: ["silk road", "central asia", "steppe"] },
  east_asia: { name: "East Asia", bbox: [95, 146, 18, 52], alias: ["east asia", "far east"] },
  se_asia: { name: "South-East Asia", bbox: [92, 125, -11, 24], alias: ["southeast asia", "south-east asia", "indochina"] },
  africa: { name: "Africa", bbox: [-20, 52, -35, 37], alias: ["africa", "african"] },
  north_america: { name: "North America", bbox: [-130, -60, 14, 55], alias: ["north america", "usa", "america"] },
  south_america: { name: "South America", bbox: [-82, -34, -56, 13], alias: ["south america", "latin america"] },
  indian_ocean: { name: "The Indian Ocean", bbox: [30, 110, -40, 30], alias: ["indian ocean", "spice route", "monsoon"] },
  atlantic: { name: "The Atlantic", bbox: [-80, 20, -40, 60], alias: ["atlantic"] },
  oceania: { name: "Australia and the Pacific", bbox: [110, 180, -48, -8], alias: ["oceania", "pacific", "australia"] },
};

const COUNTRIES = {
  india: ["India", 79, 22, 7], pakistan: ["Pakistan", 70, 30, 4.5], afghanistan: ["Afghanistan", 66, 34, 4], iran: ["Iran", 54, 32, 6], iraq: ["Iraq", 44, 33, 3.5],
  turkey: ["Turkey", 35, 39, 5], egypt: ["Egypt", 30, 27, 4.5], "saudi arabia": ["Saudi Arabia", 44, 24, 7], israel: ["Israel", 35, 31, 1], syria: ["Syria", 38, 35, 2.5],
  greece: ["Greece", 22, 39, 2.5], italy: ["Italy", 12.5, 42.5, 3.5], spain: ["Spain", -3.7, 40, 4], portugal: ["Portugal", -8, 39.6, 1.8], france: ["France", 2.5, 46.5, 4],
  germany: ["Germany", 10.4, 51, 3.5], england: ["England", -1.5, 52.5, 2.5], britain: ["Britain", -2, 54, 4], ireland: ["Ireland", -8, 53, 1.8], russia: ["Russia", 60, 58, 14],
  poland: ["Poland", 19, 52, 3], ukraine: ["Ukraine", 31, 49, 4], china: ["China", 104, 35, 12], japan: ["Japan", 138, 37, 4], korea: ["Korea", 127.8, 36.5, 2.6],
  mongolia: ["Mongolia", 103, 46.8, 7], nepal: ["Nepal", 84, 28.4, 2.4], "sri lanka": ["Sri Lanka", 80.7, 7.8, 1.5], bangladesh: ["Bangladesh", 90, 23.8, 2], myanmar: ["Myanmar", 96, 21, 4],
  thailand: ["Thailand", 101, 15, 3.5], vietnam: ["Vietnam", 106, 16, 3.5], indonesia: ["Indonesia", 115, -2, 10], philippines: ["Philippines", 122, 12, 4], australia: ["Australia", 134, -25, 14],
  ethiopia: ["Ethiopia", 39.5, 8.5, 5], kenya: ["Kenya", 37.9, 0.2, 3.5], nigeria: ["Nigeria", 8, 9.5, 4.5], mali: ["Mali", -3, 17, 6], morocco: ["Morocco", -6.5, 32, 4],
  "south africa": ["South Africa", 25, -29, 6], brazil: ["Brazil", -52, -10, 12], argentina: ["Argentina", -64, -35, 8], peru: ["Peru", -75, -10, 5], mexico: ["Mexico", -102, 23.5, 7],
  "united states": ["United States", -98, 39, 14], canada: ["Canada", -100, 58, 14], cuba: ["Cuba", -79, 21.7, 3],
};

const norm = (s) => ` ${String(s || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim()} `;
const has = (hay, needle) => hay.includes(` ${needle} `);

function fromBox(name, box, highlight = []) {
  const [a, b, c, d] = box.map(Number);
  return { name, bbox: [a, b, c, d], highlight };
}

// what the user picked or typed -> { name, bbox, highlight } or null when nothing matches
function resolveMap(input) {
  if (!input) return null;
  if (typeof input === "object" && input.preset) {
    const p = PRESETS[input.preset];
    return p ? fromBox(p.name, p.bbox) : null;
  }
  const text = norm(typeof input === "object" ? input.text : input);
  if (text.trim().length < 2) return null;
  const found = Object.entries(COUNTRIES).filter(([k]) => has(text, k));
  if (found.length) {
    const lon0 = Math.min(...found.map(([, c]) => c[1] - c[3] * 1.6)), lon1 = Math.max(...found.map(([, c]) => c[1] + c[3] * 1.6));
    const lat0 = Math.min(...found.map(([, c]) => c[2] - c[3])), lat1 = Math.max(...found.map(([, c]) => c[2] + c[3]));
    const box = [Math.max(-179, lon0), Math.min(179, lon1), Math.max(-70, lat0), Math.min(78, lat1)];
    return fromBox(found.map(([, c]) => c[0]).join(", ").slice(0, 60), box, found.map(([, c]) => ({ name: c[0], lon: c[1], lat: c[2], radius: Math.min(8, c[3] * .75) })));
  }
  const hit = Object.values(PRESETS).find((p) => p.alias.some((a) => has(text, a)));
  return hit ? fromBox(hit.name, hit.bbox) : null;
}

// the map block of a plan, whatever shape it arrives in: numbers clamped, the box never tiny or upside down
function cleanMap(m) {
  if (!m || typeof m !== "object" || !Array.isArray(m.bbox) || m.bbox.length !== 4) return null;
  const n = m.bbox.map(Number);
  if (n.some((v) => !Number.isFinite(v))) return null;
  let [lon0, lon1, lat0, lat1] = [Math.max(-180, Math.min(n[0], n[1])), Math.min(180, Math.max(n[0], n[1])), Math.max(-80, Math.min(n[2], n[3])), Math.min(80, Math.max(n[2], n[3]))];
  if (lon1 - lon0 < 6) { const c = (lon0 + lon1) / 2; lon0 = c - 3; lon1 = c + 3; }
  if (lat1 - lat0 < 4) { const c = (lat0 + lat1) / 2; lat0 = c - 2; lat1 = c + 2; }
  const name = String(m.name || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  const highlight = (Array.isArray(m.highlight) ? m.highlight : []).slice(0, 6).map((h) => ({
    name: String(h?.name || "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 30), lon: Number(h?.lon), lat: Number(h?.lat), radius: Math.max(.5, Math.min(8, Number(h?.radius) || 2)),
  })).filter((h) => Number.isFinite(h.lon) && Number.isFinite(h.lat) && h.lon >= -180 && h.lon <= 180 && h.lat >= -80 && h.lat <= 80);
  return { name: name || "Map", bbox: [lon0, lon1, lat0, lat1], highlight };
}

const choices = () => Object.entries(PRESETS).map(([key, p]) => ({ key, name: p.name }));

module.exports = { PRESETS, COUNTRIES, resolveMap, cleanMap, choices };
