// Explainer Studio scene manifest: the one editable description of a film. Everything that reaches the engine passes through
// normalise(): strings are cleaned (they are drawn on a canvas, never inserted as HTML), numbers must be finite, counts and
// lengths are capped. A scene's cache key is a hash of what it draws, so moving a scene never re-renders it.
const crypto = require("crypto");
const engine = require("./engine");

const FPS = 30;
const LIMITS = { places: 8, nodes: 10, links: 16, scenes: 60, sceneSec: [2, 40], filmSec: 900, items: { bar: 12, column: 10, line: 40, versus: 3, stack: 8 }, events: 8, rank: 8, steps: 6, points: 4, donut: 6 };
const ASPECTS = Object.keys(engine.SIZES);
const THEMES = Object.keys(engine.THEMES);
const TYPES = engine.SCENES;

const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).trim();
const num = (v) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
const stable = (v) => (v && typeof v === "object" ? (Array.isArray(v) ? "[" + v.map(stable).join(",") + "]" : "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}") : JSON.stringify(v));
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
// a film with no look of its own gets one from its title: the look whose mood words the title shares, otherwise a steady
// pick from the title, so different films look different and the same film always looks the same
const STOP = new Set("with from that this what when where which they them their there have been were will would could should about into over under explained explain story stories facts things thing every first most more than your just really".split(" "));
function pickTheme(title) {
  const words = (String(title || "").toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !STOP.has(w));
  let best = null, top = 0;
  for (const [id, mood] of Object.entries(engine.MOODS)) {
    const text = (id + " " + mood).toLowerCase(), n = words.filter((w) => text.includes(w.length > 4 ? w.slice(0, 4) : w)).length;
    if (n > top) { top = n; best = id; }
  }
  if (best) return best;
  if (!words.length) return "midnight";
  return THEMES[parseInt(sha(words.join(" ")).slice(0, 8), 16) % THEMES.length];
}

function common(d, e) {
  const out = { title: clean(d.title, 90), subtitle: clean(d.subtitle, 140), kicker: clean(d.kicker, 40), source: clean(d.source, 80) };
  if (!out.title) e.push("A scene needs a title.");
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}
function money(d, out, e) {
  out.prefix = clean(d.prefix, 4); out.suffix = clean(d.suffix, 4);
  if (Number.isInteger(num(d.decimals)) && num(d.decimals) >= 0 && num(d.decimals) <= 3) out.decimals = num(d.decimals);
  if (d.locale === "in" || d.locale === "en") out.locale = d.locale;
  for (const k of ["prefix", "suffix"]) if (!out[k]) delete out[k];
}
function items(d, e, min, max, label) {
  const src = Array.isArray(d.items) ? d.items : [], out = [];
  src.slice(0, max).forEach((it, i) => {
    const value = num(it && it.value), lab = clean(it && it.label, 48);
    if (!lab) e.push(`${label}: item ${i + 1} has no label.`);
    if (!Number.isFinite(value) || value < 0) e.push(`${label}: item ${i + 1} needs a number that is zero or more.`);
    out.push({ label: lab, value: Number.isFinite(value) ? value : 0 });
  });
  if (src.length > max) e.push(`${label}: at most ${max} items.`);
  if (out.length < min) e.push(`${label}: needs at least ${min} items.`);
  return out;
}
const ID = /^[a-z0-9][a-z0-9_-]{0,19}$/i;
const CLEAN = {
  map(d, e) {
    const out = common(d, e), src = Array.isArray(d.places) ? d.places : [];
    out.places = src.slice(0, LIMITS.places).map((p, i) => {
      const lat = num(p && p.lat), lon = num(p && p.lon), x = { name: clean(p && p.name, 28), lat, lon, note: clean(p && p.note, 40) };
      if (!x.name) e.push(`Map: place ${i + 1} needs a name.`);
      if (!(lat >= -80 && lat <= 80) || !(lon >= -180 && lon <= 180)) { e.push(`Map: place ${i + 1} needs a latitude (-80 to 80) and a longitude (-180 to 180).`); x.lat = 0; x.lon = 0; }
      if (!x.note) delete x.note;
      return x;
    });
    if (src.length > LIMITS.places) e.push(`Map: at most ${LIMITS.places} places.`);
    if (out.places.length < 2) e.push("Map: needs at least 2 places.");
    if (d.showDistance === false) out.showDistance = false;
    return out;
  },
  arch(d, e) {
    const out = common(d, e), ns = Array.isArray(d.nodes) ? d.nodes : [], ls = Array.isArray(d.links) ? d.links : [], seen = new Set();
    out.nodes = ns.slice(0, LIMITS.nodes).map((n, i) => {
      const x = { id: clean(n && n.id, 20), label: clean(n && n.label, 24), kind: engine.KINDS.includes(n && n.kind) ? n.kind : "service", sub: clean(n && n.sub, 30) };
      if (!ID.test(x.id)) e.push(`Architecture: node ${i + 1} needs an id of letters, digits, - or _.`);
      else if (seen.has(x.id)) e.push(`Architecture: two nodes share the id "${x.id}".`);
      seen.add(x.id);
      if (!x.label) e.push(`Architecture: node ${i + 1} needs a label.`);
      if (!x.sub) delete x.sub;
      return x;
    });
    if (ns.length > LIMITS.nodes) e.push(`Architecture: at most ${LIMITS.nodes} nodes.`);
    if (out.nodes.length < 2) e.push("Architecture: needs at least 2 nodes.");
    out.links = ls.slice(0, LIMITS.links).map((l, i) => {
      const x = { from: clean(l && l.from, 20), to: clean(l && l.to, 20), label: clean(l && l.label, 20) };
      if (!seen.has(x.from) || !seen.has(x.to) || x.from === x.to) e.push(`Architecture: link ${i + 1} must join two different nodes that exist.`);
      if (!x.label) delete x.label;
      return x;
    });
    if (ls.length > LIMITS.links) e.push(`Architecture: at most ${LIMITS.links} links.`);
    if (!out.links.length) e.push("Architecture: needs at least 1 link.");
    return out;
  },
  chart(d, e) {
    const out = common(d, e); money(d, out, e);
    out.kind = ["bar", "column", "line"].includes(d.kind) ? d.kind : "bar";
    out.items = items(d, e, 2, LIMITS.items[out.kind], "Chart");
    if (Number.isInteger(num(d.highlight)) && num(d.highlight) >= 0 && num(d.highlight) < out.items.length) out.highlight = num(d.highlight);
    if (d.zero === false) out.zero = false;
    if (out.kind === "line" && Array.isArray(d.annotations)) out.annotations = d.annotations.slice(0, 4).map((a) => ({ index: num(a && a.index), text: clean(a && a.text, 40) })).filter((a) => Number.isInteger(a.index) && a.index >= 0 && a.index < out.items.length && a.text);
    return out;
  },
  money(d, e) {
    const out = common(d, e); money(d, out, e);
    out.mode = d.mode === "stack" ? "stack" : "versus";
    out.items = items(d, e, 2, LIMITS.items[out.mode], "Money");
    if (out.mode === "stack") { if (Number.isFinite(num(d.total)) && num(d.total) > 0) out.total = num(d.total); if (d.totalLabel) out.totalLabel = clean(d.totalLabel, 32); if (!out.items.some((i) => i.value > 0)) e.push("Money: all values are zero."); }
    return out;
  },
  stat(d, e) {
    const out = common(d, e); money(d, out, e);
    const v = num(d.value);
    if (!Number.isFinite(v)) e.push("Big number: needs a value."); out.value = Number.isFinite(v) ? v : 0;
    out.label = clean(d.label, 60); out.compare = clean(d.compare, 110);
    for (const k of ["label", "compare"]) if (!out[k]) delete out[k];
    return out;
  },
  rank(d, e) {
    const out = common(d, e), src = Array.isArray(d.items) ? d.items : []; money(d, out, e);
    out.items = src.slice(0, LIMITS.rank).map((it, i) => {
      const x = { label: clean(it && it.label, 48) }, v = num(it && it.value);
      if (!x.label) e.push(`Ranking: item ${i + 1} has no label.`);
      if (Number.isFinite(v) && v >= 0) x.value = v;
      return x;
    });
    if (src.length > LIMITS.rank) e.push(`Ranking: at most ${LIMITS.rank} items.`);
    if (out.items.length < 3) e.push("Ranking: needs at least 3 items.");
    return out;
  },
  compare(d, e) {
    const out = common(d, e);
    const side = (x, name) => {
      const pts = (Array.isArray(x && x.points) ? x.points : []).slice(0, LIMITS.points).map((p) => clean(p, 70)).filter(Boolean), label = clean(x && x.label, 32);
      if (!label) e.push(`Compare: the ${name} side needs a label.`);
      if (!pts.length) e.push(`Compare: the ${name} side needs 1 to ${LIMITS.points} points.`);
      return { label, points: pts };
    };
    out.left = side(d.left, "left"); out.right = side(d.right, "right");
    return out;
  },
  steps(d, e) {
    const out = common(d, e), src = Array.isArray(d.steps) ? d.steps : [];
    out.steps = src.slice(0, LIMITS.steps).map((st, i) => {
      const x = { label: clean(st && st.label, 60), detail: clean(st && st.detail, 110) };
      if (!x.label) e.push(`Steps: step ${i + 1} needs a label.`);
      if (!x.detail) delete x.detail;
      return x;
    });
    if (src.length > LIMITS.steps) e.push(`Steps: at most ${LIMITS.steps} steps.`);
    if (out.steps.length < 2) e.push("Steps: needs at least 2 steps.");
    return out;
  },
  quote(d, e) {
    const out = common(d, e);
    out.quote = clean(d.quote, 220); out.by = clean(d.by, 48); out.role = clean(d.role, 60);
    if (!out.quote) e.push("Quote: needs the quote."); if (!out.by) e.push("Quote: needs who said it.");
    if (!out.role) delete out.role;
    return out;
  },
  donut(d, e) {
    const out = common(d, e);
    out.items = items(d, e, 2, LIMITS.donut, "Donut");
    if (!out.items.some((i) => i.value > 0)) e.push("Donut: all values are zero.");
    out.centre = clean(d.centre, 24); if (!out.centre) delete out.centre;
    return out;
  },
  timeline(d, e) {
    const out = common(d, e), src = Array.isArray(d.events) ? d.events : [];
    out.events = src.slice(0, LIMITS.events).map((ev, i) => {
      const x = { date: clean(ev && ev.date, 24), label: clean(ev && ev.label, 60), detail: clean(ev && ev.detail, 110) };
      if (!x.date || !x.label) e.push(`Timeline: event ${i + 1} needs a date and a label.`);
      if (!x.detail) delete x.detail;
      return x;
    });
    if (src.length > LIMITS.events) e.push(`Timeline: at most ${LIMITS.events} events.`);
    if (out.events.length < 2) e.push("Timeline: needs at least 2 events.");
    return out;
  },
};

// -> { ok, manifest, errors }. Never throws on bad input.
function normalise(input) {
  const e = [], m = input && typeof input === "object" ? input : {};
  const aspect = ASPECTS.includes(m.aspect) ? m.aspect : "16:9", theme = THEMES.includes(m.theme) ? m.theme : pickTheme(m.title);
  const seed = Number.isInteger(num(m.seed)) ? num(m.seed) >>> 0 : 1;
  const src = Array.isArray(m.scenes) ? m.scenes : [];
  if (!src.length) e.push("A film needs at least one scene.");
  if (src.length > LIMITS.scenes) e.push(`At most ${LIMITS.scenes} scenes.`);
  let total = 0;
  const scenes = src.slice(0, LIMITS.scenes).map((s, i) => {
    const type = TYPES.includes(s && s.type) ? s.type : null, errs = [];
    if (!type) errs.push(`Scene ${i + 1}: unknown type "${clean(s && s.type, 20)}". Use ${TYPES.join(", ")}.`);
    const dur0 = num(s && s.dur), dur = Math.round(clamp(Number.isFinite(dur0) ? dur0 : 6, LIMITS.sceneSec[0], LIMITS.sceneSec[1]) * FPS) / FPS;
    const data = type ? CLEAN[type](s.data && typeof s.data === "object" ? s.data : {}, errs) : {};
    errs.forEach((x) => e.push(type && !x.startsWith("Scene") ? `Scene ${i + 1} (${type}): ${x}` : x));
    total += dur;
    return { id: clean(s && s.id, 40) || "s" + (i + 1), type, dur, data, narration: clean(s && s.narration, 600) };
  });
  if (total > LIMITS.filmSec) e.push(`A film is at most ${LIMITS.filmSec / 60} minutes.`);
  const manifest = { version: 1, title: clean(m.title, 90), aspect, fps: FPS, theme, seed, scenes };
  return { ok: !e.length, manifest, errors: e };
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// what a scene looks like depends on these and nothing else
function sceneHash(manifest, scene) {
  return sha(stable({ engine: engine.VERSION, aspect: manifest.aspect, fps: manifest.fps, theme: manifest.theme, seed: manifest.seed, type: scene.type, dur: scene.dur, data: scene.data }));
}
const sceneSeed = (hash) => parseInt(hash.slice(0, 8), 16) >>> 0;
const frames = (scene) => Math.round(scene.dur * FPS);

module.exports = { FPS, LIMITS, ASPECTS, THEMES, TYPES, pickTheme, normalise, sceneHash, sceneSeed, frames, stable, clean };
