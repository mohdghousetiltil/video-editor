// Builds the extra lines a shot's prompt gets: the user's approved lessons for this model and kind of shot, what carries
// over from the shot before, and the motion plan. The user's own story and dialogue are never rewritten. Short, without
// repeats or contradictions, and versioned so results can be compared later.
const crypto = require("crypto");

const TEMPLATE = "pe-2";
const MOVES_VIEW = /\b(camera (moves?|follows?|pans?|tilts?|orbits?|push\w*|pull\w*|travels?)|pans? (left|right|across)|dolly|zoom\w* (in|out)|push-?in|pull-?(back|out)|orbit\w*|crane (up|down|shot)|tracking shot|handheld)\b/i;
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
const hash = (s) => crypto.createHash("sha1").update(String(s || "")).digest("hex").slice(0, 12);

// lessons: rules from lessons.retrieve; continuity: one sentence; motionLines: from motion-director (text, or { key,
// text }); omit: instructions the evidence says to leave out for this model (profiles.omissions)
function build({ base = "", lessons = [], continuity = "", motionLines = [], omit = [], cameraFixed = true, energy = "natural", max = 520 }) {
  const parts = [], dropped = [], have = norm(base);
  const candidates = [...(continuity ? [{ kind: "continuity", text: continuity }] : []), ...lessons.map((l) => ({ kind: "lesson", id: l.id, text: l.advice })), ...motionLines.map((t) => ({ kind: "motion", ...(typeof t === "string" ? { text: t } : t) }))];
  let used = 0;
  for (const c of candidates) {
    const t = String(c.text || "").trim(), n = norm(t);
    const left = c.key && omit.find((o) => o.key === c.key);
    const why = !n ? "empty"
      : left ? left.why
      : cameraFixed && MOVES_VIEW.test(t) ? "would move a fixed camera"
      : have.includes(n) || parts.some((p) => norm(p.text) === n) ? "already said"
      : energy === "calm" && /\b(fast|rapid|vigorous)\b/i.test(t) ? "contradicts a calm shot"
      : energy === "high" && /\b(slow|unhurried|gentle)\b/i.test(t) ? "contradicts a fast shot"
      : used + t.length + 1 > max ? "over the length allowed" : null;
    if (why) { dropped.push({ ...c, why }); continue; }
    parts.push(c); used += t.length + 1;
  }
  return { notes: parts.map((p) => p.text).join(" "), parts, dropped, lessonIds: parts.filter((p) => p.kind === "lesson").map((p) => p.id),
    keys: parts.filter((p) => p.kind === "motion" && p.key).map((p) => p.key), template: parts.length ? TEMPLATE : null };
}
const version = (finalPrompt, template) => ({ template: template || null, version: hash(finalPrompt) });

module.exports = { build, version, hash, TEMPLATE, MOVES_VIEW };
