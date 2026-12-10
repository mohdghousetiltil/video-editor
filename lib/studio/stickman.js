"use strict";
// Procedural stickman engine for the Illustrated & Motion Studio. Characters are the same two-bone skeleton Ink Motion uses
// (figure, ik) posed by reusable actions, not by one hard-coded film, and a scene is drawn at any aspect ratio: positions are
// fractions of the frame, and the whole stage is scaled by the short side. Everything is a pure function of time and the seed,
// so the same configuration always draws the same frames (nothing unseeded is ever used).
const ink = require("../formats/ink");

const ACTIONS = ["idle", "walk", "run", "sit", "stand", "talk", "think", "point", "wave", "climb", "fall", "jump", "look", "raise", "carry", "push", "pull", "slip", "celebrate", "react", "interact"];
const ITEMS = ["banner", "wall", "ladder", "platform", "stairs", "door", "window", "chair", "table", "tree", "cloud", "sun", "water", "ice", "mountain", "building", "sign", "object"];
const KINDS = { room: ["#15151c", "#1d1d27"], outdoor: ["#10243a", "#1b3a2c"], street: ["#14141b", "#23232b"], void: ["#08080b", "#13131a"] };
const COLORS = ["#ffffff", "#ffd54a", "#4fc3f7", "#ff7a90", "#7be0a4", "#c9a7ff", "#ffb066", "#9fb4ff"];
const ACCESSORIES = ["none", "hat", "glasses", "scarf"];
const EXPRESSIONS = ["neutral", "happy", "sad", "surprised"];
const SEEN_EVENTS = new Set(["step", "land", "slip", "whoosh", "rung", "ding", "hit", "gasp", "splash", "collapse", "scrape"]);
const LIMITS = { actors: 4, track: 24, items: 24, sceneSec: 40 };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, u) => a + (b - a) * u;
const smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
const num = (v) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
const txt = (v, n) => String(v ?? "").replace(/[^A-Za-z0-9 %.,!?:'\/+\-]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const f1 = (n) => (Math.round(n * 10) / 10).toString();
// a repeatable "random" for anything that varies (the same value for the same n and seed, always)
const rnd = (n, seed = 1) => { const x = Math.sin((n + seed * 17.13) * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// a validated configuration, or the errors that say why not. Nothing the model or the user typed reaches the renderer unchecked.
function clean(c, characterIds = []) {
  const errors = [], cfg = { accent: /^#[0-9a-f]{6}$/i.test(c.accent) ? c.accent : "#ffd54a", environment: { kind: "room", floor: 0.78, items: [] }, actors: [] };
  const env = c.environment && typeof c.environment === "object" ? c.environment : {};
  cfg.environment.kind = KINDS[env.kind] ? env.kind : "room";
  if (Number.isFinite(num(env.floor))) cfg.environment.floor = clamp(num(env.floor), 0.5, 0.92);
  (Array.isArray(env.items) ? env.items : []).slice(0, LIMITS.items).forEach((it, i) => {
    if (!ITEMS.includes(it && it.type)) return errors.push(`Environment item ${i + 1}: unknown type "${txt(it && it.type, 16)}". Use ${ITEMS.join(", ")}.`);
    const o = { type: it.type, x: clamp(num(it.x) || 0.5, -0.2, 1.2), y: clamp(num(it.y) || 0, -0.5, 1), w: clamp(Number.isFinite(num(it.w)) ? num(it.w) : 0.2, 0.02, 1.5), h: clamp(Number.isFinite(num(it.h)) ? num(it.h) : 0.2, 0.02, 1.5) };
    if (it.type === "sign" || it.type === "object" || it.type === "banner") o.text = txt(it.text, 24).toUpperCase();
    cfg.environment.items.push(o);
  });
  const actors = Array.isArray(c.actors) ? c.actors : [];
  if (!actors.length) errors.push("A stickman scene needs at least one actor.");
  if (actors.length > LIMITS.actors) errors.push(`At most ${LIMITS.actors} actors in a scene.`);
  actors.slice(0, LIMITS.actors).forEach((a, i) => {
    const id = txt(a && a.character_id, 32);
    if (characterIds.length && !characterIds.includes(id)) errors.push(`Actor ${i + 1}: "${id}" is not one of the project's characters.`);
    const track = [];
    (Array.isArray(a && a.track) ? a.track : []).slice(0, LIMITS.track).forEach((s, k) => {
      if (!ACTIONS.includes(s && s.action)) return errors.push(`Actor ${i + 1}, step ${k + 1}: unknown action "${txt(s && s.action, 16)}". Use ${ACTIONS.join(", ")}.`);
      const t = num(s.t), step = { t: Number.isFinite(t) ? clamp(t, 0, LIMITS.sceneSec) : 0, action: s.action, x: clamp(Number.isFinite(num(s.x)) ? num(s.x) : 0.5, -0.3, 1.3) };
      if (Number.isFinite(num(s.to))) step.to = clamp(num(s.to), -0.3, 1.3);
      if (Number.isFinite(num(s.y))) step.y = clamp(num(s.y), -0.5, 1);
      if (Number.isFinite(num(s.toY))) step.toY = clamp(num(s.toY), -0.5, 1);
      if (s.dir === -1 || s.dir === 1) step.dir = s.dir;
      if (s.face) step.face = txt(s.face, 32);
      if (EXPRESSIONS.includes(s.expression)) step.expression = EXPRESSIONS.indexOf(s.expression) >= 0 ? s.expression : "neutral";
      track.push(step);
    });
    if (!track.length) errors.push(`Actor ${i + 1} needs at least one step in its track.`);
    track.sort((p, q) => p.t - q.t);
    cfg.actors.push({ character_id: id, track });
  });
  return { config: cfg, errors };
}

// ---- actions: a pose from where the hip is, which way the figure faces and how far into the action we are ----
// hip [hx, hy] stands LEG above `floor`; shoulder sits LT above the hip when the figure is upright
const LT = 150, HIP = 170;
function pose(action, k) {
  const { hx, floor, dir, ph, dur, u } = k, hy0 = floor - HIP, sy = hy0 - LT, s = Math.sin, c = Math.cos, TAU = Math.PI * 2;
  const feet0 = [[hx - 16 * dir, floor], [hx + 16 * dir, floor]];
  const hang = [[hx + dir * 14, sy + 135], [hx - dir * 10, sy + 135]];
  const base = { hip: [hx, hy0], dir, lean: 0, tilt: 0, feet: feet0, hands: hang };
  switch (action) {
    case "walk": { const p = ph * 1.1; return { ...base, hip: [hx, hy0 + Math.abs(s(p * TAU)) * -5], lean: 0.06, feet: ink_walk(hx, floor, dir, p, 46, 30), hands: [[hx + dir * s(p * TAU) * 38, sy + 125], [hx - dir * s(p * TAU) * 38, sy + 125]] }; }
    case "run": { const p = ph * 2.2; return { ...base, hip: [hx, hy0 + Math.abs(s(p * TAU)) * -12], lean: 0.28, feet: ink_walk(hx, floor, dir, p, 84, 58), hands: [[hx + dir * (40 + s(p * TAU) * 60), sy + 90], [hx + dir * (20 - s(p * TAU) * 60), sy + 100]] }; }
    case "sit": return { ...base, hip: [hx, floor - 78], lean: 0.05, feet: [[hx + dir * 78, floor], [hx + dir * 104, floor]], hands: [[hx + dir * 80, floor - 100], [hx + dir * 60, floor - 96]] };
    case "stand": return { ...base, hip: [hx, hy0 + s(ph * 2) * 1.5] };
    case "idle": return { ...base, hip: [hx, hy0 + s(ph * 1.8) * 3], tilt: s(ph * 0.9) * 0.05, hands: [[hx + dir * 14, sy + 135 + s(ph * 1.8) * 4], [hx - dir * 10, sy + 135 + s(ph * 1.8) * 4]] };
    case "talk": return { ...base, tilt: s(ph * 7) * 0.04, hands: [[hx + dir * (70 + s(ph * 6) * 40), sy + 80 + s(ph * 5) * 25], [hx - dir * 10, sy + 135]] };
    case "think": return { ...base, tilt: -0.12, hands: [[hx + dir * 24, hy0 - 196], [hx - dir * 6, sy + 110]] };
    case "point": { const e = smooth(ph / 0.35); return { ...base, lean: 0.04, hands: [[lerp(hx + dir * 14, hx + dir * 150, e), lerp(sy + 135, sy + 6, e)], [hx - dir * 10, sy + 135]] }; }
    case "wave": return { ...base, tilt: s(ph * 3) * 0.05, hands: [[hx + dir * (36 + s(ph * 9) * 30), hy0 - 250], [hx - dir * 10, sy + 135]] };
    case "climb": { const p = ph * 1.4; return { ...base, lean: 0.1, tilt: -0.3, hands: [0, 1].map((i) => [hx + dir * 46, sy - 70 - 64 * Math.max(0, s(p * TAU + i * Math.PI))]), feet: [0, 1].map((i) => [hx + dir * 12, floor - 50 * Math.max(0, s(p * TAU + Math.PI + i * Math.PI)) - 4]) }; }
    case "fall": return { ...base, lean: -0.5 + s(ph * 14) * 0.08, tilt: 0.3, hands: [[hx + dir * 60, sy - 80], [hx - dir * 80, sy - 60]], feet: [[hx + dir * 70, floor - 50 + s(ph * 20) * 12], [hx - dir * 60, floor - 30]] };
    case "jump": { const e = clamp(ph / dur, 0, 1), up = s(e * Math.PI) * 130; return { ...base, hip: [hx, hy0 - up], lean: 0.04, hands: [[hx + dir * 50, sy - up - 120 * s(e * Math.PI)], [hx - dir * 50, sy - up - 100 * s(e * Math.PI)]], feet: [[hx - 16 * dir, floor - up * 0.9 + 30 * s(e * Math.PI)], [hx + 20 * dir, floor - up * 0.8 + 50 * s(e * Math.PI)]] }; }
    case "look": return { ...base, tilt: s(ph * 1.4) * 0.38 };
    case "raise": return { ...base, hands: [[hx + dir * 46, hy0 - 300], [hx - dir * 46, hy0 - 300]] };
    case "carry": return { ...base, lean: -0.04, hands: [[hx + dir * 70, sy + 110], [hx + dir * 70, sy + 150]], holding: [hx + dir * 92, sy + 128], feet: dur && ph ? ink_walk(hx, floor, dir, ph * 0.9, 34, 22) : feet0 };
    case "push": return { ...base, lean: 0.36, hands: [[hx + dir * 140, sy + 70], [hx + dir * 140, sy + 100]], feet: [[hx - dir * 62, floor], [hx + dir * 28 + s(ph * 4) * 10, floor]] };
    case "pull": return { ...base, lean: -0.26, hands: [[hx + dir * 112, sy + 64], [hx + dir * 104, sy + 98]], feet: [[hx + dir * 50, floor], [hx - dir * 40, floor]] };
    case "slip": { const e = smooth(ph / 0.45); return { ...base, hip: [hx, lerp(hy0, floor - 60, e)], lean: lerp(0, -0.6, e), tilt: 0.2 * e, feet: [[hx + dir * lerp(16, 100, e), lerp(floor, floor - 34, e)], [hx + dir * lerp(-16, 150, e), lerp(floor, floor - 14, e)]], hands: [[hx + dir * 70 * e, sy - 60 * e + 135 * (1 - e)], [hx - dir * 70 * e, sy - 40 * e + 135 * (1 - e)]] }; }
    case "celebrate": { const b = Math.abs(s(ph * 5)); return { ...base, hip: [hx, hy0 - b * 46], hands: [[hx + dir * 50, hy0 - 280 - b * 40], [hx - dir * 50, hy0 - 280 - b * 40]], feet: [[hx - 16 * dir, floor - b * 40], [hx + 16 * dir, floor - b * 36]] }; }
    case "react": { const e = smooth(ph / 0.25); return { ...base, hip: [hx - dir * 20 * e, hy0], lean: -0.2 * e, tilt: s(ph * 18) * 0.05 * e, hands: [[hx + dir * lerp(14, 70, e), sy + lerp(135, 20, e)], [hx + dir * lerp(-10, 50, e), sy + lerp(135, 30, e)]] }; }
    case "interact": return { ...base, tilt: s(ph * 3) * 0.05, hands: [[hx + dir * (60 + s(ph * 4) * 30), sy + 70 + s(ph * 3) * 20], [hx - dir * 10, sy + 135]] };
    default: return base;
  }
}
const ink_walk = (hx, floor, dir, phase, stride, lift) => [0, 0.5].map((o) => { const ph = phase + o; return [hx + dir * stride * Math.sin(ph * 2 * Math.PI), floor - Math.max(0, Math.cos(ph * 2 * Math.PI)) * lift]; });

// ---- environment pieces, in stage units; (x, floor) is where it stands ----
function item(it, x, floor, accent, t) {
  const w = it.w * 1000, h = it.h * 1000, top = floor - it.y * 1000 - h, line = "#8c8c9a", fill = "#23232b";
  switch (it.type) {
    case "wall": return `<rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="${f1(h)}" fill="${fill}" stroke="${accent}" stroke-width="4"/>` + [1, 2, 3].map((r) => `<line x1="${f1(x - w / 2)}" y1="${f1(top + (h * r) / 4)}" x2="${f1(x + w / 2)}" y2="${f1(top + (h * r) / 4)}" stroke="#ffffff" stroke-width="2" opacity="0.08"/>`).join("");
    case "ladder": return `<line x1="${f1(x - 50)}" y1="${f1(top)}" x2="${f1(x - 50)}" y2="${f1(top + h)}" stroke="${line}" stroke-width="10" stroke-linecap="round"/><line x1="${f1(x + 50)}" y1="${f1(top)}" x2="${f1(x + 50)}" y2="${f1(top + h)}" stroke="${line}" stroke-width="10" stroke-linecap="round"/>` + Array.from({ length: Math.max(2, Math.floor(h / 70)) }, (_, r) => `<line x1="${f1(x - 50)}" y1="${f1(top + 30 + r * 70)}" x2="${f1(x + 50)}" y2="${f1(top + 30 + r * 70)}" stroke="#b9b9c6" stroke-width="8" stroke-linecap="round"/>`).join("");
    case "platform": return `<rect x="${f1(x - w / 2)}" y="${f1(top + h - 26)}" width="${f1(w)}" height="26" fill="${fill}" stroke="${accent}" stroke-width="3"/>`;
    case "stairs": return Array.from({ length: 5 }, (_, r) => `<rect x="${f1(x - w / 2 + (r * w) / 5)}" y="${f1(floor - ((r + 1) * h) / 5 - it.y * 1000)}" width="${f1(w / 5 + 1)}" height="${f1(((r + 1) * h) / 5)}" fill="${fill}" stroke="${line}" stroke-width="2"/>`).join("");
    case "door": return `<rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="${f1(h)}" fill="#1a1a22" stroke="${line}" stroke-width="5" rx="6"/><circle cx="${f1(x + w / 2 - 22)}" cy="${f1(top + h / 2)}" r="7" fill="${accent}"/>`;
    case "window": return `<rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="${f1(h)}" fill="#0e1a2b" stroke="${line}" stroke-width="5"/><line x1="${f1(x)}" y1="${f1(top)}" x2="${f1(x)}" y2="${f1(top + h)}" stroke="${line}" stroke-width="3"/><line x1="${f1(x - w / 2)}" y1="${f1(top + h / 2)}" x2="${f1(x + w / 2)}" y2="${f1(top + h / 2)}" stroke="${line}" stroke-width="3"/>`;
    case "chair": return `<polyline points="${f1(x - 40)},${f1(floor - 150 - it.y * 1000)} ${f1(x - 40)},${f1(floor - 78 - it.y * 1000)} ${f1(x + 40)},${f1(floor - 78 - it.y * 1000)} ${f1(x + 40)},${f1(floor - it.y * 1000)}" fill="none" stroke="${line}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><line x1="${f1(x - 40)}" y1="${f1(floor - 78 - it.y * 1000)}" x2="${f1(x - 40)}" y2="${f1(floor - it.y * 1000)}" stroke="${line}" stroke-width="8" stroke-linecap="round"/>`;
    case "table": return `<rect x="${f1(x - w / 2)}" y="${f1(floor - 120 - it.y * 1000)}" width="${f1(w)}" height="14" fill="${line}"/><line x1="${f1(x - w / 2 + 14)}" y1="${f1(floor - 106 - it.y * 1000)}" x2="${f1(x - w / 2 + 14)}" y2="${f1(floor - it.y * 1000)}" stroke="${line}" stroke-width="8"/><line x1="${f1(x + w / 2 - 14)}" y1="${f1(floor - 106 - it.y * 1000)}" x2="${f1(x + w / 2 - 14)}" y2="${f1(floor - it.y * 1000)}" stroke="${line}" stroke-width="8"/>`;
    case "tree": return `<line x1="${f1(x)}" y1="${f1(floor - it.y * 1000)}" x2="${f1(x)}" y2="${f1(top + h * 0.35)}" stroke="#6b5a45" stroke-width="16" stroke-linecap="round"/><circle cx="${f1(x)}" cy="${f1(top + h * 0.28)}" r="${f1(h * 0.3)}" fill="#1f4a35" stroke="#2f7a55" stroke-width="4"/>`;
    case "cloud": return `<g fill="#ffffff" opacity="0.14"><ellipse cx="${f1(x + Math.sin(t * 0.3 + x) * 20)}" cy="${f1(top)}" rx="${f1(w / 2)}" ry="${f1(h / 3)}"/><ellipse cx="${f1(x - w / 4 + Math.sin(t * 0.3 + x) * 20)}" cy="${f1(top + 10)}" rx="${f1(w / 3)}" ry="${f1(h / 3.6)}"/></g>`;
    case "sun": return `<circle cx="${f1(x)}" cy="${f1(top + h / 2)}" r="${f1(Math.min(w, h) / 2)}" fill="${accent}" opacity="0.9"/><circle cx="${f1(x)}" cy="${f1(top + h / 2)}" r="${f1(Math.min(w, h) / 1.6)}" fill="${accent}" opacity="0.15"/>`;
    case "water": return `<rect x="${f1(x - w / 2)}" y="${f1(floor - it.y * 1000 - 8)}" width="${f1(w)}" height="${f1(h)}" fill="#0f3a5e" opacity="0.85"/><path d="${Array.from({ length: 12 }, (_, i) => `M${f1(x - w / 2 + (i * w) / 12)} ${f1(floor - it.y * 1000 + 8 + Math.sin(t * 2 + i) * 3)} l${f1(w / 24)} -4`).join(" ")}" stroke="#7fc6ff" stroke-width="3" fill="none"/>`;
    case "ice": return `<polygon points="${f1(x - w / 2)},${f1(floor - it.y * 1000)} ${f1(x - w / 2 + 30)},${f1(floor - it.y * 1000 - 30)} ${f1(x + w / 2 - 30)},${f1(floor - it.y * 1000 - 30)} ${f1(x + w / 2)},${f1(floor - it.y * 1000)}" fill="#bfe8ff" stroke="#e8f8ff" stroke-width="4" opacity="0.9"/>`;
    case "mountain": return `<polygon points="${f1(x - w / 2)},${f1(floor - it.y * 1000)} ${f1(x)},${f1(top)} ${f1(x + w / 2)},${f1(floor - it.y * 1000)}" fill="#1b2336" stroke="#33405e" stroke-width="3"/>`;
    case "building": return `<rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="${f1(h)}" fill="#171722" stroke="#33334a" stroke-width="3"/>` + Array.from({ length: Math.floor(h / 70) * 3 }, (_, i) => `<rect x="${f1(x - w / 2 + 20 + (i % 3) * (w / 3.2))}" y="${f1(top + 20 + Math.floor(i / 3) * 70)}" width="${f1(w / 7)}" height="34" fill="${rnd(i) > 0.55 ? accent : "#262636"}" opacity="0.8"/>`).join("");
    case "banner": return `<text x="${f1(x)}" y="${f1(floor - it.y * 1000)}" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="900" font-size="${f1(Math.min(64, (it.w * 1000) / Math.max(4, (it.text || "").length * 0.62)))}" fill="#ffffff" text-anchor="middle">${it.text || ""}</text><rect x="${f1(x - 50)}" y="${f1(floor - it.y * 1000 + 16)}" width="100" height="6" rx="3" fill="${accent}"/>`;
    case "sign": return `<line x1="${f1(x)}" y1="${f1(floor - it.y * 1000)}" x2="${f1(x)}" y2="${f1(top + 60)}" stroke="${line}" stroke-width="8"/><rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="64" fill="#1a1a22" stroke="${accent}" stroke-width="4"/><text x="${f1(x)}" y="${f1(top + 44)}" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="${f1(Math.min(28, (w - 16) / Math.max(4, (it.text || "").length * 0.66)))}" fill="#fff" text-anchor="middle">${it.text || ""}</text>`;
    default: return `<rect x="${f1(x - 36)}" y="${f1(floor - it.y * 1000 - 72)}" width="72" height="72" fill="#3a2f20" stroke="${accent}" stroke-width="4"/>` + (it.text ? `<text x="${f1(x)}" y="${f1(floor - it.y * 1000 - 28)}" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="22" fill="#fff" text-anchor="middle">${it.text}</text>` : "");
  }
}

// ---- the camera: where the stage sits at time t ----
function camera(move, amount, t, dur, follow) {
  const u = clamp(t / Math.max(0.001, dur), 0, 1), e = smooth(u);
  switch (move) {
    case "pan": return { s: 1 + amount * 0.3, tx: (0.5 - e) * amount * 600, ty: 0 };
    case "zoom": case "push": return { s: 1 + amount * e, tx: 0, ty: 0 };
    case "pull": return { s: 1 + amount * (1 - e), tx: 0, ty: 0 };
    case "vertical": return { s: 1 + amount * 0.2, tx: 0, ty: (0.5 - e) * amount * 500 };
    case "track": return { s: 1 + amount * 0.3, tx: follow ? -(follow - 500) * 0.5 : 0, ty: 0 };
    case "parallax": return { s: 1 + amount * 0.15, tx: (0.5 - e) * amount * 400, ty: 0, par: true };
    default: return { s: 1, tx: 0, ty: 0 };
  }
}

// config -> { duration, events, frame(t) -> svg inner markup for a W x H canvas }
// a small tile of paper grain, made once (white speckle with soft alpha); the same tile is used in every frame
let GRAIN = null;
function grainUri() {
  if (GRAIN) return GRAIN;
  const { deflateSync } = require("zlib"), n = 256, raw = Buffer.alloc(n * (n * 4 + 1)); let x = 12345;
  for (let y = 0; y < n; y++) { raw[y * (n * 4 + 1)] = 0; for (let c = 0; c < n; c++) { x = (x * 1103515245 + 12345) & 0x7fffffff; const v = (x >> 8) & 255, o = y * (n * 4 + 1) + 1 + c * 4; raw[o] = raw[o + 1] = raw[o + 2] = 255; raw[o + 3] = v > 215 ? (v - 215) * 3 : 0; } }
  const crc = (b) => { let c, r = 0xffffffff; for (let i = 0; i < b.length; i++) { c = (r ^ b[i]) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; r = (r >>> 8) ^ c; } return (r ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]), cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 6;
  GRAIN = "data:image/png;base64," + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
  return GRAIN;
}

function build(config, { W, H, seed = 1, duration = 6, characters = [], camera: cam = { move: "static", amount: 0.15 } } = {}) {
  const u = Math.min(W, H) / 1080 * 0.9, SW = W / u, SH = H / u; // the stage is drawn in these units, then scaled to the canvas
  const floor = config.environment.floor * SH, [skyA, groundC] = KINDS[config.environment.kind], acc = config.accent;
  const events = [];
  const byId = Object.fromEntries(characters.map((c) => [c.id, c]));
  const actors = config.actors.map((a, i) => {
    const ch = byId[a.character_id] || { color: COLORS[i % COLORS.length], accessory: "none" };
    return { ...a, color: ch.color, accessory: ch.accessory, i };
  });
  // where an actor is at time t (the step it is in, how far through it, and its position)
  const stateAt = (a, t) => {
    let k = 0; for (let i = 0; i < a.track.length; i++) if (a.track[i].t <= t) k = i;
    const st = a.track[k], end = a.track[k + 1] ? a.track[k + 1].t : duration, len = Math.max(0.001, end - st.t), e = smooth((t - st.t) / len);
    const x = (st.to != null ? lerp(st.x, st.to, e) : st.x) * SW, rise = (st.toY != null ? lerp(st.y || 0, st.toY, e) : st.y || 0) * 1000; // like the items, a height is in stage units of 1/1000
    return { st, ph: t - st.t, len, x, rise, moving: st.to != null && Math.abs(st.to - st.x) > 0.001 };
  };
  const facing = (a, s, t) => {
    if (s.st.face) { const o = actors.find((q) => q.character_id === s.st.face); if (o) return stateAt(o, t).x >= s.x ? 1 : -1; }
    if (s.st.dir) return s.st.dir;
    return s.st.to != null && s.st.to < s.st.x ? -1 : 1;
  };
  // sound that follows the action, from the same timeline the picture uses
  for (const a of actors) a.track.forEach((st, k) => {
    const end = a.track[k + 1] ? a.track[k + 1].t : duration, len = end - st.t;
    if (st.action === "walk" || st.action === "run") { const per = st.action === "run" ? 0.22 : 0.45; for (let q = st.t + 0.2; q < end; q += per) events.push({ t: +q.toFixed(3), type: "step" }); }
    else if (st.action === "jump") events.push({ t: +(st.t + len).toFixed(3), type: "land" });
    else if (st.action === "slip") events.push({ t: +st.t.toFixed(3), type: "slip" });
    else if (st.action === "fall") events.push({ t: +(st.t + Math.min(len, 0.9)).toFixed(3), type: "land" });
    else if (st.action === "climb") for (let q = st.t + 0.2; q < end; q += 0.7) events.push({ t: +q.toFixed(3), type: "rung" });
    else if (st.action === "celebrate") events.push({ t: +st.t.toFixed(3), type: "ding" });
    else if (st.action === "react") events.push({ t: +st.t.toFixed(3), type: "gasp" });
    else if (st.action === "push" || st.action === "pull") events.push({ t: +st.t.toFixed(3), type: "scrape" });
  });
  events.sort((p, q) => p.t - q.t);

  function face(fig, color, exp, accessory) {
    const [x, y] = fig.head, r = 36, e = (dx) => `<circle cx="${f1(x + dx)}" cy="${f1(y - 6)}" r="${exp === "surprised" ? 6 : 4.5}" fill="${color}"/>`;
    const mouth = exp === "happy" ? `<path d="M${f1(x - 12)} ${f1(y + 12)} Q${f1(x)} ${f1(y + 26)} ${f1(x + 12)} ${f1(y + 12)}" stroke="${color}" stroke-width="4" fill="none" stroke-linecap="round"/>`
      : exp === "sad" ? `<path d="M${f1(x - 12)} ${f1(y + 20)} Q${f1(x)} ${f1(y + 8)} ${f1(x + 12)} ${f1(y + 20)}" stroke="${color}" stroke-width="4" fill="none" stroke-linecap="round"/>`
      : exp === "surprised" ? `<circle cx="${f1(x)}" cy="${f1(y + 16)}" r="6" fill="none" stroke="${color}" stroke-width="3.5"/>` : `<line x1="${f1(x - 9)}" y1="${f1(y + 16)}" x2="${f1(x + 9)}" y2="${f1(y + 16)}" stroke="${color}" stroke-width="4" stroke-linecap="round"/>`;
    const acc2 = accessory === "hat" ? `<rect x="${f1(x - 30)}" y="${f1(y - r - 8)}" width="60" height="10" fill="${color}"/><rect x="${f1(x - 20)}" y="${f1(y - r - 34)}" width="40" height="28" fill="${color}"/>`
      : accessory === "glasses" ? `<circle cx="${f1(x - 12)}" cy="${f1(y - 6)}" r="10" fill="none" stroke="${color}" stroke-width="3"/><circle cx="${f1(x + 12)}" cy="${f1(y - 6)}" r="10" fill="none" stroke="${color}" stroke-width="3"/>`
      : accessory === "scarf" ? `<path d="M${f1(x - 24)} ${f1(y + 34)} q24 14 48 0" stroke="${color}" stroke-width="9" fill="none" stroke-linecap="round"/>` : "";
    return `<g>${e(-12)}${e(12)}${mouth}${acc2}</g>`;
  }

  function frame(t) {
    const follow = actors.length ? stateAt(actors[0], t).x : 0, cm = camera(cam.move, cam.amount, t, duration, follow);
    const far = [], near = [];
    config.environment.items.forEach((it) => (["cloud", "sun", "mountain"].includes(it.type) ? far : near).push(it));
    // hand-drawn texture, cheap enough to draw a whole film: the scenery, the props and each figure shift a hair (a pixel or two, a fraction
    // of a degree) about eight times a second, each on its own beat (the "boiling line" of hand-drawn animation); the paper has a fine grain
    // and the corners are darker. Deterministic: the shift comes from the frame time, never from chance.
    const beat = Math.floor(t * 8), tex = config.texture !== "clean";
    const shake = (k) => { if (!tex) return ""; const r = rnd(beat * 31 + k * 7, seed), q = rnd(beat * 17 + k * 13, seed + 3), w = rnd(beat * 11 + k * 5, seed + 9); return ` transform="translate(${f1((r - 0.5) * 3.2)} ${f1((q - 0.5) * 3.2)}) rotate(${((w - 0.5) * 0.5).toFixed(2)} ${f1(SW / 2)} ${f1(SH / 2)})"`; };
    let s = `<defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${skyA}"/><stop offset="1" stop-color="#050507"/></linearGradient>`
      + (tex ? `<radialGradient id="vig" cx="50%" cy="50%" r="75%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/></radialGradient><pattern id="grain" width="256" height="256" patternUnits="userSpaceOnUse"><image href="${grainUri()}" width="256" height="256"/></pattern>` : "")
      + `</defs><rect width="${W}" height="${H}" fill="url(#sk)"/>`;
    s += `<g transform="translate(${f1(W / 2 + cm.tx * u)} ${f1(H / 2 + cm.ty * u)}) scale(${(u * cm.s).toFixed(4)}) translate(${f1(-SW / 2)} ${f1(-SH / 2)})">`;
    const par = cm.par ? 0.5 : 1;
    s += `<g transform="translate(${f1(cm.par ? -cm.tx * 0.5 : 0)} 0)"><g${shake(1)}>` + far.map((it) => item(it, it.x * SW, floor, acc, t)).join("") + `</g></g>`;
    s += `<rect x="${f1(-SW)}" y="${f1(floor)}" width="${f1(SW * 3)}" height="${f1(SH)}" fill="${groundC}"/><line x1="${f1(-SW)}" y1="${f1(floor)}" x2="${f1(SW * 2)}" y2="${f1(floor)}" stroke="#4a4a5e" stroke-width="4"/>`;
    s += `<g${shake(2)}>` + near.map((it) => item(it, it.x * SW, floor, acc, t)).join("") + `</g>`;
    // the actors, back to front by their order in the list
    for (const a of actors) {
      const st = stateAt(a, t), dir = facing(a, st, t), fl = floor - st.rise;
      const p = pose(st.st.action, { hx: st.x, floor: fl, dir, ph: st.ph, dur: st.len, u: st.ph / st.len });
      p.floor = floor; // the shadow stays on the ground while the figure leaves it
      const fig = ink.figure(p, a.color, acc);
      const held = p.holding ? `<rect x="${f1(p.holding[0] - 30)}" y="${f1(p.holding[1] - 30)}" width="60" height="60" fill="#3a2f20" stroke="${acc}" stroke-width="4"/>` : "";
      s += `<g${shake(3 + actors.indexOf(a))}>` + fig.svg + held + face(fig, a.color, st.st.expression || (st.st.action === "celebrate" ? "happy" : st.st.action === "react" || st.st.action === "fall" ? "surprised" : "neutral"), a.accessory) + `</g>`;
    }
    s += `</g>`;
    if (tex) s += `<rect width="${W}" height="${H}" filter="url(#grain)" opacity="0.35"/><rect width="${W}" height="${H}" fill="url(#vig)"/>`;
    return s;
  }
  return { duration, events, frame };
}

const stageW = (W, H) => W / (Math.min(W, H) / 1080 * 0.9);
module.exports = { camera, stageW, ACTIONS, ITEMS, KINDS, COLORS, ACCESSORIES, EXPRESSIONS, clean, build, pose, rnd, LIMITS };
