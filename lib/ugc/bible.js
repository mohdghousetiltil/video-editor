// The Production Bible (Commercial Director, release 3). The Character Bible is the Creator Identity Pack (lib/ugc/creator.js) and
// the Product Bible is the product sheet (lib/ugc/product.js); this file adds the two that were missing and the versions:
//   Brand Bible  one record per brand: its colours, logo, personality and the claims it may and may never make. Read from the
//                brand's own page (theme colour, logo); it never invents a brand look. The ad's highlight colour comes from it
//                only when that colour reads well on screen.
//   World Bible  one world per ad: the place, the light, the time of day and the things around, taken from the plan and kept the
//                same in every shot unless a change is made on purpose.
//   Versions     every change says how far it reaches: this shot, the rest of the ad from this shot, or the whole ad. Each is a
//                numbered version, so what a shot was made with can always be traced.
// Pure functions, no network, no cost.

const hex = (v) => { const m = String(v || "").trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i); if (!m) return null; const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]; return "#" + h.toUpperCase(); };
const short = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

/** What the brand's page itself says about its look: theme colours and the logo. Nothing is guessed. */
function brandLook(html, pageUrl = "") {
  html = String(html || "");
  const meta = (name) => { const m = html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']+)["']`, "i")) || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["']${name}["']`, "i")); return m ? m[1] : ""; };
  const colours = [...new Set([meta("theme-color"), meta("msapplication-TileColor")].map(hex).filter(Boolean))];
  let logo = "";
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (n) => { if (!n || typeof n !== "object" || logo) return; if (Array.isArray(n)) return n.forEach(walk); const l = n.logo; if (l) logo = typeof l === "string" ? l : l.url || l.contentUrl || ""; Object.values(n).forEach(walk); };
      walk(JSON.parse(m[1].trim()));
    } catch {}
    if (logo) break;
  }
  if (!logo) { const m = html.match(/<link[^>]+rel=["'](?:apple-touch-icon|icon)["'][^>]*href=["']([^"']+)["']/i); if (m) logo = m[1]; }
  try { logo = logo ? new URL(logo, pageUrl || undefined).href : ""; } catch { logo = ""; }
  return { colours, logo: /^https?:\/\//.test(logo) ? logo : "" };
}

/** A brand record, cleaned. `key` is the brand's name in lower case, so every product of the brand shares one record. */
function cleanBrand(o = {}) {
  const name = short(o.name, 80), list = (v, n, len) => (Array.isArray(v) ? v : []).map((x) => short(x, len)).filter(Boolean).slice(0, n);
  return {
    key: name.toLowerCase(), name,
    colours: [...new Set((Array.isArray(o.colours) ? o.colours : []).map(hex).filter(Boolean))].slice(0, 4),
    logo: /^https?:\/\//.test(String(o.logo || "")) ? String(o.logo).slice(0, 500) : "",
    fonts: list(o.fonts, 2, 40), personality: short(o.personality, 200),
    claims: { approved: list(o.claims && o.claims.approved, 12, 160), never: list(o.claims && o.claims.never, 12, 160) },
    // brand memory (release 7): how this brand's ads went, kept apart from the owner's own taste and from model performance
    memory: (Array.isArray(o.memory) ? o.memory : []).filter((m) => m && m.outcome).map((m) => ({ at: Number(m.at) || Date.now(), outcome: m.outcome === "ready" ? "ready" : "failed", product: short(m.product, 80), concept: short(m.concept, 20), note: short(m.note, 200) })).slice(-20),
    updatedAt: Number(o.updatedAt) || Date.now(),
  };
}
/** A new look read from the page joins what is kept, never wipes it: the owner's own entries stay. */
function mergeBrand(old = {}, add = {}) {
  const a = cleanBrand(old), b = cleanBrand({ ...add, name: add.name || a.name });
  return cleanBrand({ ...a, colours: a.colours.length ? a.colours : b.colours, logo: a.logo || b.logo, fonts: a.fonts.length ? a.fonts : b.fonts, personality: a.personality || b.personality,
    claims: { approved: [...new Set([...a.claims.approved, ...b.claims.approved])], never: [...new Set([...a.claims.never, ...b.claims.never])] }, memory: [...a.memory, ...b.memory], updatedAt: Date.now() });
}
/** What this brand's past ads say, as evidence for the writer (never a rule): which concepts reached ready and which did not. */
function brandLessons(brand) {
  const m = (brand && brand.memory) || [];
  if (m.length < 2) return "";
  const by = {}; for (const x of m) if (x.concept) { const b = by[x.concept] || (by[x.concept] = { ready: 0, failed: 0 }); b[x.outcome]++; }
  const rows = Object.entries(by).filter(([, b]) => b.ready + b.failed >= 2).map(([c, b]) => `${c}: ${b.ready} ready, ${b.failed} not`);
  const notes = m.filter((x) => x.outcome === "failed" && x.note).slice(-2).map((x) => x.note);
  return [rows.length ? `This brand's earlier ads by concept (evidence, not a rule): ${rows.join("; ")}.` : "", notes.length ? `What went wrong before: ${notes.join(" / ")}.` : ""].filter(Boolean).join(" ");
}

// the highlight on captions and the price chip carries dark text and sits over video: only a light, clearly coloured brand colour is used
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lum = (c) => { const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const sat = (c) => { const mx = Math.max(...c), mn = Math.min(...c); return mx === 0 ? 0 : (mx - mn) / mx; };
/** The brand colour to highlight with, or null to keep the default (a dark, grey or washed-out colour would not read). */
function accentFor(brand) {
  for (const h of (brand && brand.colours) || []) { const c = rgb(h); if (lum(c) >= 0.3 && sat(c) >= 0.35) return h; }
  return null;
}

/** The ad's world, from its plan: where it happens, the light, the time of day and what is around. */
function worldOf(plan = {}, brief = {}) {
  const shots = plan.shots || [], first = shots.find((s) => s.environment) || {};
  const time = /\b(morning|sunrise|noon|afternoon|evening|sunset|night)\b/i.exec([brief.environment, first.environment, first.lighting].join(" "));
  return { place: short(brief.environment || first.environment, 200), lighting: short(first.lighting || plan.look, 200), time: time ? time[1].toLowerCase() : "", props: short(brief.props, 200), look: short(plan.look || brief.look, 40) };
}

// what a change may touch on a shot: the world and the person's look, never the words, the length or the model
const FIELDS = { place: "environment", lighting: "lighting", outfit: "wardrobe", props: "props" };
const SCOPES = ["shot", "rest", "all"];
/**
 * A change to the bible: { field, value, scope, shot } where scope is "shot" (only that shot), "rest" (that shot and every one after it)
 * or "all" (the whole ad, and the world itself). Returns the new bible and the shots with the change applied; nothing else moves.
 */
function applyChange(bible = {}, shots = [], { field, value, scope = "all", shot = null } = {}) {
  if (!FIELDS[field]) throw Object.assign(new Error("Only the place, light, outfit or props can be changed this way."), { status: 400 });
  if (!SCOPES.includes(scope)) throw Object.assign(new Error("Say whether the change is for this shot, the rest of the ad or all of it."), { status: 400 });
  const v = short(value, 240);
  if (!v) throw Object.assign(new Error("Say what it should be."), { status: 400 });
  const at = scope === "all" ? 0 : shots.findIndex((s) => s.id === shot);
  if (scope !== "all" && at < 0) throw Object.assign(new Error("That shot is not in this ad."), { status: 400 });
  const out = shots.map((s, i) => (scope === "all" || (scope === "shot" ? i === at : i >= at) ? { ...s, [FIELDS[field]]: v, continuity: scope === "shot" ? `${s.continuity || ""}; only this shot changes its ${field}`.replace(/^; /, "") : s.continuity } : s));
  const versions = [...(bible.versions || [])];
  versions.push({ n: versions.length + 1, at: Date.now(), field, value: v, scope, ...(scope !== "all" ? { shot } : {}), shots: out.filter((s, i) => s !== shots[i]).map((s) => s.id) });
  const world = scope === "all" && (field === "place" || field === "lighting" || field === "props") ? { ...(bible.world || {}), [field]: v } : bible.world || {};
  return { bible: { ...bible, world, versions }, shots: out };
}

module.exports = { brandLessons, brandLook, cleanBrand, mergeBrand, accentFor, worldOf, applyChange, FIELDS, SCOPES };
