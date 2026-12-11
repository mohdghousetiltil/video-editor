"use strict";
// Procedural stickman engine for the Illustrated & Motion Studio. Characters are the same two-bone skeleton Ink Motion uses
// (figure, ik) posed by reusable actions, not by one hard-coded film, and a scene is drawn at any aspect ratio: positions are
// fractions of the frame, and the whole stage is scaled by the short side. Everything is a pure function of time and the seed,
// so the same configuration always draws the same frames (nothing unseeded is ever used).
const ink = require("../formats/ink");

const ACTIONS = ["idle", "walk", "run", "sit", "stand", "talk", "think", "point", "wave", "climb", "fall", "jump", "look", "raise", "carry", "push", "pull", "drag", "grab", "brace", "exhaust", "flex", "slip", "celebrate", "react", "interact"];
const ITEMS = ["banner", "wall", "ladder", "platform", "stairs", "door", "window", "chair", "table", "tree", "cloud", "sun", "water", "ice", "mountain", "building", "sign", "object", "beam", "flag", "block", "peaks", "stars", "confetti", "flash", "dunes"];
const KINDS = { room: ["#15151c", "#1d1d27"], outdoor: ["#10243a", "#1b3a2c"], street: ["#14141b", "#23232b"], void: ["#08080b", "#13131a"] };
const COLORS = ["#ffffff", "#ffd54a", "#4fc3f7", "#ff7a90", "#7be0a4", "#c9a7ff", "#ffb066", "#9fb4ff"];
const ACCESSORIES = ["none", "hat", "glasses", "scarf"];
const EXPRESSIONS = ["neutral", "happy", "sad", "surprised", "determined", "afraid", "frustrated", "confused", "exhausted", "confident", "relieved"];
const SEEN_EVENTS = new Set(["step", "land", "slip", "whoosh", "rung", "ding", "hit", "gasp", "splash", "collapse", "scrape"]);
const LIMITS = { actors: 4, track: 24, items: 24, sceneSec: 40, segments: 8 };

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
  const errors = [], cfg = { look: c.look === "line" ? "line" : "toon", shirt: /^#[0-9a-f]{6}$/i.test(c.shirt) ? c.shirt : "",  accent: /^#[0-9a-f]{6}$/i.test(c.accent) ? c.accent : "#ffd54a", environment: { kind: "room", floor: 0.78, items: [] }, actors: [] };
  const env = c.environment && typeof c.environment === "object" ? c.environment : {};
  cfg.environment.kind = KINDS[env.kind] ? env.kind : "room";
  if (Number.isFinite(num(env.floor))) cfg.environment.floor = clamp(num(env.floor), 0.5, 0.92);
  (Array.isArray(env.items) ? env.items : []).slice(0, LIMITS.items).forEach((it, i) => {
    if (!ITEMS.includes(it && it.type)) return errors.push(`Environment item ${i + 1}: unknown type "${txt(it && it.type, 16)}". Use ${ITEMS.join(", ")}.`);
    const o = { type: it.type, x: clamp(num(it.x) || 0.5, -0.2, 1.2), y: clamp(num(it.y) || 0, -0.5, 1), w: clamp(Number.isFinite(num(it.w)) ? num(it.w) : 0.2, 0.02, 1.5), h: clamp(Number.isFinite(num(it.h)) ? num(it.h) : 0.2, 0.02, 1.5) };
    if (/^#[0-9a-f]{6}$/i.test(it.color)) o.color = it.color;
    if (Number.isFinite(num(it.t0))) o.t0 = clamp(num(it.t0), 0, LIMITS.sceneSec);
    if (it.type === "sign" || it.type === "object" || it.type === "banner") o.text = txt(it.text, 24).toUpperCase();
    cfg.environment.items.push(o);
  });
  // a pulled load: a block tied by a rope to the figure. Its motion is simulated from these segments (stick, then slip), and every figure
  // holding the rope is placed from it, so the load resists and the figure moves only when the load does
  if (c.pull && typeof c.pull === "object") {
    const pl = c.pull, n = (v, d, a, b) => (Number.isFinite(num(v)) ? clamp(num(v), a, b) : d);
    cfg.pull = { x0: n(pl.x0, 0.2, -0.3, 1.3), L: n(pl.L, 320, 160, 700), dir: pl.dir === -1 ? -1 : 1, segs: [] };
    (Array.isArray(pl.segs) ? pl.segs : []).slice(0, LIMITS.segments).forEach((g) => {
      const t0 = n(g && g.t0, 0, 0, LIMITS.sceneSec), t1 = n(g && g.t1, t0 + 1, t0 + 0.2, LIMITS.sceneSec);
      cfg.pull.segs.push({ t0, t1, dx: n(g && g.dx, 0.05, -0.5, 0.5), res: n(g && g.res, 0.8, 0, t1 - t0) });
    });
    cfg.pull.segs.sort((p, q) => p.t0 - q.t0);
  }
  if (c.chapter) cfg.chapter = txt(c.chapter, 22).toUpperCase();
  if (c.kicker) cfg.kicker = txt(c.kicker, 24).toUpperCase();
  if (c.endText) cfg.endText = txt(c.endText, 40).toUpperCase();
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
      if (EXPRESSIONS.includes(s.expression)) step.expression = s.expression;
      if (s.hold === true) step.hold = true;
      if (Number.isFinite(num(s.slack))) step.slack = clamp(num(s.slack), 0, 0.7);
      if (Number.isFinite(num(s.slackTo))) step.slackTo = clamp(num(s.slackTo), 0, 0.7);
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
  const { hx, floor, dir, ph, dur, u, v = 0, strain = 0 } = k, hy0 = floor - HIP, sy = hy0 - LT, s = Math.sin, c = Math.cos, TAU = Math.PI * 2;
  const feet0 = [[hx - 16 * dir, floor], [hx + 16 * dir, floor]];
  const hang = [[hx + dir * 14, sy + 135], [hx - dir * 10, sy + 135]];
  const base = { hip: [hx, hy0], dir, lean: 0, tilt: 0, feet: feet0, hands: hang };
  switch (action) {
    case "walk": { const p = ph * 1.1, sd = v > 1 ? clamp(v / (TAU * 1.1), 18, 80) : 46; return { ...base, hip: [hx, hy0 + Math.abs(s(p * TAU)) * -5], lean: 0.06, feet: ink_walk(hx, floor, dir, p, sd, 30), hands: [[hx + dir * s(p * TAU) * 38, sy + 125], [hx - dir * s(p * TAU) * 38, sy + 125]] }; }
    case "run": { const p = ph * 2.2, sd = v > 1 ? clamp(v / (TAU * 2.2), 30, 120) : 84; return { ...base, hip: [hx, hy0 + Math.abs(s(p * TAU)) * -12], lean: 0.28, feet: ink_walk(hx, floor, dir, p, sd, 58), hands: [[hx + dir * (40 + s(p * TAU) * 60), sy + 90], [hx + dir * (20 - s(p * TAU) * 60), sy + 100]] }; }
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
    // pulling a load that is tied behind: the hands hold the rope low behind the hip, the body leans into it and the feet either dig in (the load
    // holds) or step (the load moves). `strain` (0..1) is how hard the load resists, `v` how fast the figure is travelling.
    case "drag": { const mv = smooth((v - 28) / 40), p = ph * 0.9, sd = clamp(v / (TAU * 0.9), 12, 64), st = ink_walk(hx, floor, dir, p, sd, 20), planted = [[hx - dir * 88, floor], [hx + dir * 22, floor]];
      const lean = 0.26 + 0.4 * strain - 0.06 * mv, bob = Math.abs(s(p * TAU)) * 5 * mv;
      return { ...base, lean, tilt: 0.06 + 0.16 * strain, hip: [hx, hy0 + 10 + 30 * strain - bob], feet: [0, 1].map((i) => [lerp(planted[i][0], st[i][0], mv), lerp(planted[i][1], st[i][1], mv)]), hands: [[hx - dir * 62, sy + 150 + 40 * strain], [hx - dir * 84, sy + 168 + 40 * strain]] }; }
    case "grab": { const e = smooth(ph / 0.7); return { ...base, lean: lerp(0.1, 0.62, e), tilt: 0.2 * e, hip: [hx, hy0 + 42 * e], feet: [[hx - dir * 50, floor], [hx + dir * 36, floor]], hands: [[hx + dir * lerp(14, 38, e), lerp(sy + 135, floor - 36, e)], [hx + dir * lerp(-10, 22, e), lerp(sy + 135, floor - 24, e)]] }; }
    case "brace": { const e = smooth(ph / 0.6); return { ...base, lean: lerp(0.62, 0.3, e), tilt: 0.14, hip: [hx - dir * 6 * e, hy0 + lerp(42, 26, e)], feet: [[hx - dir * lerp(50, 92, e), floor], [hx + dir * 24, floor]], hands: [[hx - dir * lerp(-20, 62, e), lerp(floor - 40, sy + 160, e)], [hx - dir * lerp(-20, 84, e), lerp(floor - 30, sy + 178, e)]] }; }
    case "exhaust": { const b = s(ph * 3.2); return { ...base, lean: 0.52 + b * 0.04, tilt: 0.34 + b * 0.03, hip: [hx + dir * 8, hy0 + 46 + b * 3], feet: [[hx - dir * 36, floor], [hx + dir * 30, floor]], hands: [[hx + dir * 40, hy0 + 78], [hx + dir * 28, hy0 + 96]] }; }
    case "flex": { const b = s(ph * 2.4), e = smooth(ph / 0.5); return { ...base, lean: -0.1 * e, tilt: -0.12 * e, hip: [hx, hy0 - 4 * Math.abs(b)], hands: [[hx + dir * lerp(14, 60, e), lerp(sy + 135, sy + 40 - b * 6, e)], [hx - dir * lerp(10, 64, e), lerp(sy + 135, sy + 44 + b * 6, e)]], feet: [[hx - dir * 34, floor], [hx + dir * 34, floor]] }; }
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
function item(it, x, floor, accent, t, ctx = {}) {
  const w = it.w * 1000, h = it.h * 1000, top = floor - it.y * 1000 - h, line = "#8c8c9a", fill = "#23232b";
  switch (it.type) {
    case "beam": { const c = it.color || accent; return `<defs><linearGradient id="bm${f1(x)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="0.75"/><stop offset="1" stop-color="${c}" stop-opacity="0.12"/></linearGradient></defs><polygon points="${f1(x + w * 0.1 + 500)},${f1(top - 900)} ${f1(x + w * 0.45 + 500)},${f1(top - 900)} ${f1(x - w * 0.55)},${f1(floor)} ${f1(x - w * 0.95)},${f1(floor)}" fill="url(#bm${f1(x)})" opacity="${Math.min(1, 0.82 + Math.sin(t * 1.3) * 0.08 + 0.14 * (ctx.strain || 0)).toFixed(2)}"/>`; }
    case "flag": { const c = it.color || "#ffc23d", ft = top + 20, cols = 12, rows = 3, fw = 170, cw = fw / cols, rh = 28, wv = (cx, cy) => Math.sin(t * 4 + cx * 0.55 - cy * 0.2) * (2 + cx * 0.9) + Math.sin(t * 2.3 + cx * 0.3) * cx * 0.3;
      let cloth = ""; for (let cx = 0; cx < cols; cx++) { const a = wv(cx, 0), b = wv(cx + 1, 0), a2 = wv(cx, rows), b2 = wv(cx + 1, rows), X = x + 6 + cx * cw, sh = Math.cos(t * 4 + cx * 0.55) * 0.5; for (let cy = 0; cy < rows; cy++) { const f = (k) => cy + k, ya = a + (a2 - a) * (cy / rows), yb = b + (b2 - b) * (cy / rows), ya2 = a + (a2 - a) * ((cy + 1) / rows), yb2 = b + (b2 - b) * ((cy + 1) / rows), Y = ft + cy * rh; cloth += `<polygon points="${f1(X)},${f1(Y + ya)} ${f1(X + cw + 0.6)},${f1(Y + yb)} ${f1(X + cw + 0.6)},${f1(Y + rh + yb2)} ${f1(X)},${f1(Y + rh + ya2)}" fill="${((cx >> 1) + cy) % 2 ? "#15151c" : "#f2f2f2"}"/>`; }
        cloth += `<polygon points="${f1(X)},${f1(ft + a)} ${f1(X + cw + 0.6)},${f1(ft + b)} ${f1(X + cw + 0.6)},${f1(ft + rh * rows + b2)} ${f1(X)},${f1(ft + rh * rows + a2)}" fill="${sh > 0 ? "#fff" : "#000"}" opacity="${(Math.abs(sh) * 0.18).toFixed(2)}"/>`; }
      const gl = ctx.prog || 0; return `<ellipse cx="${f1(x)}" cy="${f1(floor)}" rx="${f1(130 + 170 * gl)}" ry="${f1(13 + 16 * gl)}" fill="${c}" opacity="${(0.3 + 0.35 * gl + Math.sin(t * 2) * 0.06).toFixed(2)}"/><circle cx="${f1(x + 80)}" cy="${f1(ft + 40)}" r="${f1(120 + 240 * gl)}" fill="${c}" opacity="${(0.05 + 0.16 * gl).toFixed(2)}"/><line x1="${f1(x)}" y1="${f1(floor)}" x2="${f1(x)}" y2="${f1(ft - 6)}" stroke="${c}" stroke-width="12" stroke-linecap="round"/><line x1="${f1(x - 2)}" y1="${f1(floor)}" x2="${f1(x - 2)}" y2="${f1(ft - 6)}" stroke="#fff3c4" stroke-width="3"/>` + cloth + `<circle cx="${f1(x)}" cy="${f1(ft - 8)}" r="10" fill="${c}"/><circle cx="${f1(x - 3)}" cy="${f1(ft - 11)}" r="3.5" fill="#fff" opacity="0.6"/>`; }
    case "peaks": { const c = it.color || "#3a3f66"; return [0, 1, 2].map((k) => { const base = floor - 10 - k * 6, hh = 330 - k * 90, ww = w * 2.6, pts = Array.from({ length: 21 }, (_, i) => `${f1(x - ww / 2 + (i * ww) / 20)},${f1(base - hh * (0.35 + 0.65 * rnd(i * 3 + k * 11, 5)) * (i % 2 ? 0.7 : 1))}`).join(" "); return `<polygon points="${f1(x - ww / 2)},${f1(base + 40)} ${pts} ${f1(x + ww / 2)},${f1(base + 40)}" fill="${c}" opacity="${(0.9 - k * 0.2).toFixed(2)}"/>`; }).join(""); }
    case "stars": return `<g fill="#fff" opacity="${(0.6 + 0.25 * Math.sin(t * 1.5)).toFixed(2)}">` + Array.from({ length: 36 }, (_, i) => `<circle cx="${f1(x - w / 2 + rnd(i, 2) * w)}" cy="${f1(top + rnd(i, 3) * h)}" r="${(1 + rnd(i, 4) * 2 + (i % 5 === Math.floor(t * 2) % 5 ? 1 : 0)).toFixed(1)}"/>`).join("") + "</g>";
    case "block": return "";
    case "dunes": { const c = it.color || "#6a3a2a"; return [0, 1, 2].map((k) => { const base = floor - 6 - k * 4, amp = 120 - k * 30, ww = w * 2.6; let d = `M${f1(x - ww / 2)} ${f1(base + 40)}`; for (let i = 0; i <= 40; i++) { const px = x - ww / 2 + (i * ww) / 40; d += ` L${f1(px)} ${f1(base - amp * (0.55 + 0.45 * Math.sin(px * 0.0042 + k * 2.1)) - 40 * Math.sin(px * 0.011 + k))}`; } return `<path d="${d} L${f1(x + ww / 2)} ${f1(base + 40)}Z" fill="${c}" opacity="${(0.92 - k * 0.22).toFixed(2)}"/>`; }).join(""); }
    case "confetti": { const st0 = it.t0 || 0, q = t - st0; if (q < 0 || q > 3.4) return ""; const cols = [accent, "#ffd54a", "#ffffff", "#ff4d8d", "#4fc3f7"], oy = floor - it.y * 1000; let g = ""; for (let i = 0; i < 64; i++) { const vx = (rnd(i, 61) - 0.5) * 760, vy = -(260 + rnd(i, 62) * 560), px = x + vx * q * (1 - q * 0.12), py = oy + vy * q + 0.5 * 980 * q * q, rot = rnd(i, 63) * 360 + q * (180 + rnd(i, 64) * 520), op = Math.min(1, (3.4 - q) / 0.8); g += `<rect x="-6" y="-3.5" width="12" height="7" rx="1.5" fill="${cols[i % 5]}" opacity="${op.toFixed(2)}" transform="translate(${f1(px)} ${f1(py)}) rotate(${f1(rot)}) scale(1 ${f1(Math.abs(Math.cos(q * 6 + i)))})"/>`; } return g; }
    case "flash": { let g = ""; for (let k = 0; k < 6; k++) { const per = 0.9 + k * 0.23, n = Math.floor((t + k * 0.41) / per), q = ((t + k * 0.41) % per) / per; if (q > 0.16) continue; const sz = Math.sin((q / 0.16) * Math.PI), px = x + (rnd(n * 7 + k, 71) - 0.5) * w, py = floor - 120 - rnd(n * 5 + k, 72) * h; g += `<circle cx="${f1(px)}" cy="${f1(py)}" r="${f1(46 * sz)}" fill="#fff" opacity="${(0.34 * sz).toFixed(2)}"/><path d="M${f1(px - 70 * sz)} ${f1(py)}H${f1(px + 70 * sz)}M${f1(px)} ${f1(py - 70 * sz)}V${f1(py + 70 * sz)}M${f1(px - 38 * sz)} ${f1(py - 38 * sz)}L${f1(px + 38 * sz)} ${f1(py + 38 * sz)}M${f1(px + 38 * sz)} ${f1(py - 38 * sz)}L${f1(px - 38 * sz)} ${f1(py + 38 * sz)}" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity="${sz.toFixed(2)}"/>`; } return g; }
    case "wall": return `<rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="${f1(h)}" fill="${fill}" stroke="${accent}" stroke-width="4"/>` + [1, 2, 3].map((r) => `<line x1="${f1(x - w / 2)}" y1="${f1(top + (h * r) / 4)}" x2="${f1(x + w / 2)}" y2="${f1(top + (h * r) / 4)}" stroke="#ffffff" stroke-width="2" opacity="0.08"/>`).join("");
    case "ladder": return `<line x1="${f1(x - 50)}" y1="${f1(top)}" x2="${f1(x - 50)}" y2="${f1(top + h)}" stroke="${line}" stroke-width="10" stroke-linecap="round"/><line x1="${f1(x + 50)}" y1="${f1(top)}" x2="${f1(x + 50)}" y2="${f1(top + h)}" stroke="${line}" stroke-width="10" stroke-linecap="round"/>` + Array.from({ length: Math.max(2, Math.floor(h / 70)) }, (_, r) => `<line x1="${f1(x - 50)}" y1="${f1(top + 30 + r * 70)}" x2="${f1(x + 50)}" y2="${f1(top + 30 + r * 70)}" stroke="#b9b9c6" stroke-width="8" stroke-linecap="round"/>`).join("");
    case "platform": return `<rect x="${f1(x - w / 2)}" y="${f1(top + h - 26)}" width="${f1(w)}" height="26" fill="${fill}" stroke="${accent}" stroke-width="3"/>`;
    case "stairs": return Array.from({ length: 5 }, (_, r) => `<rect x="${f1(x - w / 2 + (r * w) / 5)}" y="${f1(floor - ((r + 1) * h) / 5 - it.y * 1000)}" width="${f1(w / 5 + 1)}" height="${f1(((r + 1) * h) / 5)}" fill="${fill}" stroke="${line}" stroke-width="2"/>`).join("");
    case "door": return `<rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="${f1(h)}" fill="#1a1a22" stroke="${line}" stroke-width="5" rx="6"/><circle cx="${f1(x + w / 2 - 22)}" cy="${f1(top + h / 2)}" r="7" fill="${accent}"/>`;
    case "window": return `<rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="${f1(h)}" fill="#0e1a2b" stroke="${line}" stroke-width="5"/><line x1="${f1(x)}" y1="${f1(top)}" x2="${f1(x)}" y2="${f1(top + h)}" stroke="${line}" stroke-width="3"/><line x1="${f1(x - w / 2)}" y1="${f1(top + h / 2)}" x2="${f1(x + w / 2)}" y2="${f1(top + h / 2)}" stroke="${line}" stroke-width="3"/>`;
    case "chair": return `<polyline points="${f1(x - 40)},${f1(floor - 150 - it.y * 1000)} ${f1(x - 40)},${f1(floor - 78 - it.y * 1000)} ${f1(x + 40)},${f1(floor - 78 - it.y * 1000)} ${f1(x + 40)},${f1(floor - it.y * 1000)}" fill="none" stroke="${line}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><line x1="${f1(x - 40)}" y1="${f1(floor - 78 - it.y * 1000)}" x2="${f1(x - 40)}" y2="${f1(floor - it.y * 1000)}" stroke="${line}" stroke-width="8" stroke-linecap="round"/>`;
    case "table": return `<rect x="${f1(x - w / 2)}" y="${f1(floor - 120 - it.y * 1000)}" width="${f1(w)}" height="14" fill="${line}"/><line x1="${f1(x - w / 2 + 14)}" y1="${f1(floor - 106 - it.y * 1000)}" x2="${f1(x - w / 2 + 14)}" y2="${f1(floor - it.y * 1000)}" stroke="${line}" stroke-width="8"/><line x1="${f1(x + w / 2 - 14)}" y1="${f1(floor - 106 - it.y * 1000)}" x2="${f1(x + w / 2 - 14)}" y2="${f1(floor - it.y * 1000)}" stroke="${line}" stroke-width="8"/>`;
    case "tree": { const gx = f1(x), gy = floor - it.y * 1000, sway = Math.sin(t * 1.1 + x * 0.01) * 7, ty = top + h * 0.3, R = h * 0.3; return `<path d="M${gx} ${f1(gy)} Q${f1(x + sway * 0.4)} ${f1(gy - h * 0.3)} ${f1(x + sway)} ${f1(top + h * 0.4)}" stroke="#4a3a2a" stroke-width="18" stroke-linecap="round" fill="none"/><path d="M${gx} ${f1(gy)} Q${f1(x + sway * 0.4)} ${f1(gy - h * 0.3)} ${f1(x + sway)} ${f1(top + h * 0.4)}" stroke="#6b5a45" stroke-width="8" stroke-linecap="round" fill="none"/>` + [[-0.55, 0.2, 0.62, "#173a2a"], [0.55, 0.15, 0.6, "#1b4431"], [0, -0.15, 0.78, "#1f4a35"], [-0.2, 0.05, 0.5, "#2a6a48"], [0.3, -0.1, 0.45, "#2f7a55"]].map(([dx, dy, k, c], i) => `<circle cx="${f1(x + sway * 1.3 + dx * R + Math.sin(t * 1.6 + i) * 3)}" cy="${f1(ty + dy * R)}" r="${f1(R * k)}" fill="${c}"/>`).join(""); }
    case "cloud": { const dx = Math.sin(t * 0.3 + x) * 24; return `<g fill="#ffffff">` + [[0, 0, 0.5, 0.33], [-0.28, 0.08, 0.34, 0.28], [0.3, 0.07, 0.36, 0.27], [-0.08, -0.12, 0.3, 0.26], [0.12, -0.1, 0.26, 0.22]].map(([ox, oy, rx, ry], i) => `<ellipse cx="${f1(x + dx + ox * w)}" cy="${f1(top + oy * h * 2)}" rx="${f1(rx * w)}" ry="${f1(ry * h)}" opacity="${i ? 0.1 : 0.14}"/>`).join("") + `</g><ellipse cx="${f1(x + dx)}" cy="${f1(top + h * 0.5)}" rx="${f1(w * 0.45)}" ry="${f1(h * 0.1)}" fill="#7fa0d8" opacity="0.07"/>`; }
    case "sun": { const cx = x, cy = top + h / 2, r = Math.min(w, h) / 2; return `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r * 2.1)}" fill="${accent}" opacity="${(0.07 + Math.sin(t * 1.4) * 0.02).toFixed(3)}"/><circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r * 1.5)}" fill="${accent}" opacity="0.12"/>` + Array.from({ length: 14 }, (_, i) => { const a = t * 0.2 + (i * Math.PI * 2) / 14, r1 = r * 1.25, r2 = r * (1.55 + 0.2 * Math.sin(t * 2 + i * 2)); return `<line x1="${f1(cx + Math.cos(a) * r1)}" y1="${f1(cy + Math.sin(a) * r1)}" x2="${f1(cx + Math.cos(a) * r2)}" y2="${f1(cy + Math.sin(a) * r2)}" stroke="${accent}" stroke-width="5" stroke-linecap="round" opacity="0.55"/>`; }).join("") + `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="${accent}" opacity="0.95"/><circle cx="${f1(cx - r * 0.3)}" cy="${f1(cy - r * 0.3)}" r="${f1(r * 0.4)}" fill="#fff" opacity="0.25"/>`; }
    case "water": { const sy0 = floor - it.y * 1000 - 8, x0 = x - w / 2, n = Math.max(12, Math.round(w / 40)), wave = (k, amp, sp) => { let d = ""; for (let i = 0; i <= n; i++) { const px = x0 + (i * w) / n; d += (i ? "L" : "M") + f1(px) + " " + f1(sy0 + k * 14 + Math.sin(px * 0.018 + t * sp + k * 2) * amp + Math.sin(px * 0.047 - t * sp * 1.3) * amp * 0.4) + " "; } return d; };
      return `<defs><linearGradient id="wt${f1(x)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b6a9c"/><stop offset="1" stop-color="#08203a"/></linearGradient></defs><path d="${wave(0, 6, 1.6)}L${f1(x0 + w)} ${f1(sy0 + h)} L${f1(x0)} ${f1(sy0 + h)}Z" fill="url(#wt${f1(x)})" opacity="0.92"/>`
        + [1, 2, 3].map((k) => `<path d="${wave(k, 5 - k, 1.2 + k * 0.3)}" stroke="#9fd8ff" stroke-width="${4 - k * 0.6}" fill="none" opacity="${(0.55 - k * 0.12).toFixed(2)}" stroke-linecap="round"/>`).join("")
        + `<path d="${wave(0, 6, 1.6)}" stroke="#e8f8ff" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.8"/>`
        + Array.from({ length: Math.round(w / 90) }, (_, i) => { const px = x0 + rnd(i, 8) * w, ph = Math.sin(t * 2.2 + i * 1.7); return ph > 0.2 ? `<ellipse cx="${f1(px)}" cy="${f1(sy0 + 6 + rnd(i, 9) * (h * 0.3))}" rx="${f1(10 + ph * 12)}" ry="3" fill="#fff" opacity="${(ph * 0.5).toFixed(2)}"/>` : ""; }).join(""); }
    case "ice": { const by = floor - it.y * 1000 + Math.sin(t * 1.4 + x) * 4, x0 = x - w / 2, x1 = x + w / 2; return `<polygon points="${f1(x0 + 10)},${f1(by + 26)} ${f1(x0)},${f1(by)} ${f1(x0 + 30)},${f1(by - 30)} ${f1(x1 - 30)},${f1(by - 30)} ${f1(x1)},${f1(by)} ${f1(x1 - 10)},${f1(by + 26)}" fill="#8fcdee" stroke="#e8f8ff" stroke-width="4"/><polygon points="${f1(x0 + 30)},${f1(by - 30)} ${f1(x1 - 30)},${f1(by - 30)} ${f1(x1)},${f1(by)} ${f1(x0)},${f1(by)}" fill="#d8f3ff"/><path d="M${f1(x0 + w * 0.25)} ${f1(by - 22)} l${f1(w * 0.12)} 14 M${f1(x0 + w * 0.6)} ${f1(by - 20)} l${f1(w * 0.1)} 10" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity="0.7"/><ellipse cx="${f1(x)}" cy="${f1(by + 34)}" rx="${f1(w * 0.55)}" ry="6" fill="#e8f8ff" opacity="${(0.35 + Math.sin(t * 2) * 0.1).toFixed(2)}"/>`; }
    case "mountain": return `<polygon points="${f1(x - w / 2)},${f1(floor - it.y * 1000)} ${f1(x)},${f1(top)} ${f1(x + w / 2)},${f1(floor - it.y * 1000)}" fill="#1b2336" stroke="#33405e" stroke-width="3"/>`;
    case "building": return `<rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="${f1(h)}" fill="#171722" stroke="#33334a" stroke-width="3"/>` + Array.from({ length: Math.floor(h / 70) * 3 }, (_, i) => `<rect x="${f1(x - w / 2 + 20 + (i % 3) * (w / 3.2))}" y="${f1(top + 20 + Math.floor(i / 3) * 70)}" width="${f1(w / 7)}" height="34" fill="${rnd(i) > 0.55 ? accent : "#262636"}" opacity="0.8"/>`).join("");
    case "banner": return `<text x="${f1(x)}" y="${f1(floor - it.y * 1000)}" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="900" font-size="${f1(Math.min(64, (it.w * 1000) / Math.max(4, (it.text || "").length * 0.62)))}" fill="#ffffff" text-anchor="middle">${it.text || ""}</text><rect x="${f1(x - 50)}" y="${f1(floor - it.y * 1000 + 16)}" width="100" height="6" rx="3" fill="${accent}"/>`;
    case "sign": return `<line x1="${f1(x)}" y1="${f1(floor - it.y * 1000)}" x2="${f1(x)}" y2="${f1(top + 60)}" stroke="${line}" stroke-width="8"/><rect x="${f1(x - w / 2)}" y="${f1(top)}" width="${f1(w)}" height="64" fill="#1a1a22" stroke="${accent}" stroke-width="4"/><text x="${f1(x)}" y="${f1(top + 44)}" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="${f1(Math.min(28, (w - 16) / Math.max(4, (it.text || "").length * 0.66)))}" fill="#fff" text-anchor="middle">${it.text || ""}</text>`;
    default: return `<rect x="${f1(x - 36)}" y="${f1(floor - it.y * 1000 - 72)}" width="72" height="72" fill="#3a2f20" stroke="${accent}" stroke-width="4"/>` + (it.text ? `<text x="${f1(x)}" y="${f1(floor - it.y * 1000 - 28)}" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="22" fill="#fff" text-anchor="middle">${it.text}</text>` : "");
  }
}

// ---- story-motivated camera shots: each frames something, and the move is the reason for the shot ----
// F: { SW, SH, floor, fx (the actor), headY, dir, goalX, blockX }. Returns the same {s, tx, ty} the older moves return.
const SHOTS = ["follow", "medium", "close", "wide", "low", "reveal", "dolly"];
function shot(move, amount, t, dur, F) {
  const e = smooth(t / Math.max(0.001, dur)), { SW, SH, floor, fx, headY, dir, goalX, blockX } = F;
  let s = 1, cx = SW / 2, cy = SH / 2;
  switch (move) {
    // with a load tied to the figure, "follow" frames both of them (so the pull is always readable), as close as that allows
    case "follow": { const span = Math.abs(fx - blockX) + 560, fit = clamp((SW * 0.9) / span, 0.85, 1.5); s = Math.min(fit + amount * e, Math.max(0.6, (SW * 0.94) / (Math.abs(fx - blockX) + 400))); cx = blockX !== fx ? (fx + blockX) / 2 + dir * 0.04 * SW : fx + dir * 0.09 * SW; cy = floor - 250; break; }
    case "medium": s = 1.4; cx = fx; cy = floor - 250; break;
    case "close": s = lerp(1.55, 1.55 + 0.5 * Math.max(0.3, amount * 4), e); cx = fx + dir * 22; cy = headY + 34; break;
    case "wide": s = lerp(0.95, 0.95 - amount, e); cx = (fx + goalX) / 2; cy = floor - 330; break;
    case "low": s = 1.3 + amount * e; cx = fx; cy = floor - 400 - 40 * e; break;
    case "reveal": { const r = smooth(clamp((t / Math.max(0.001, dur) - 0.15) / 0.7, 0, 1)); s = lerp(2.15, 0.95, r); cx = lerp(fx + dir * 22, (fx + goalX) / 2, r); cy = lerp(headY + 34, floor - 330, r); break; }
    case "dolly": { const span = Math.abs(fx - blockX) + 560, fit = clamp((SW * 0.9) / span, 0.85, 1.4); s = Math.min(lerp(fit, fit + 0.25 + amount * 2, e), Math.max(0.6, (SW * 0.94) / (Math.abs(fx - blockX) + 400))); cx = blockX !== fx ? lerp((fx + blockX) / 2, fx, e * 0.2) : fx; cy = floor - 250 - 30 * e; break; }
  }
  return { s, tx: (SW / 2 - cx) * s, ty: (SH / 2 - cy) * s, cx, cy };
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
  // the pulled load, simulated: it holds still while the pull builds (the figure strains, the block only creeps), then breaks free with a
  // jolt and slides to a stop. Everything holding the rope is placed from this, so the figure moves only when the load does.
  const pull = config.pull, blk = config.environment.items.find((q) => q.type === "block"), bw = ((blk && blk.w) || 0.2) * 1000, bh = ((blk && blk.h) || 0.2) * 1000;
  const pullTotal = pull ? pull.segs.reduce((q, g) => q + g.dx * SW, 0) : 0;
  const blockAt = (t) => {
    if (!pull) return null;
    let x = pull.x0 * SW, strain = 0, moving = 0;
    for (const g of pull.segs) {
      if (t < g.t0) break;
      const d = g.t1 - g.t0, res = Math.min(g.res, d * 0.8), full = g.dx * SW, creep = Math.sign(full) * Math.min(10, Math.abs(full) * 0.15);
      if (t >= g.t1) { x += full; continue; }
      const lc = t - g.t0;
      if (lc < res) { const r = smooth(lc / Math.max(0.001, res)); strain = 0.45 + 0.55 * r; x += creep * r; }
      else { const m = (lc - res) / Math.max(0.001, d - res), e = 1 - Math.pow(1 - m, 3); x += creep + (full - creep) * e; strain = lerp(1, 0.5, m); moving = 1; }
      break;
    }
    return { x, strain, moving, prog: pullTotal ? clamp((x - pull.x0 * SW) / pullTotal, 0, 1) : 0 };
  };
  // where an actor is at time t (the step it is in, how far through it, and its position)
  const stateAt = (a, t) => {
    let k = 0; for (let i = 0; i < a.track.length; i++) if (a.track[i].t <= t) k = i;
    const st = a.track[k], end = a.track[k + 1] ? a.track[k + 1].t : duration, len = Math.max(0.001, end - st.t), e = smooth((t - st.t) / len);
    let x = (st.to != null ? lerp(st.x, st.to, e) : st.x) * SW; const rise = (st.toY != null ? lerp(st.y || 0, st.toY, e) : st.y || 0) * 1000; // like the items, a height is in stage units of 1/1000
    const hold = !!pull && (st.hold || st.action === "drag");
    if (hold) { const b = blockAt(t), sl = lerp(st.slack || 0, st.slackTo != null ? st.slackTo : st.slack || 0, e); x = b.x + pull.dir * pull.L * (1 - sl); }
    return { st, ph: t - st.t, len, x, rise, hold, moving: hold || (st.to != null && Math.abs(st.to - st.x) > 0.001) };
  };
  const speedAt = (a, t) => Math.abs(stateAt(a, Math.min(duration, t + 0.03)).x - stateAt(a, Math.max(0, t - 0.03)).x) / 0.06;
  const facing = (a, s, t) => {
    if (s.st.face) { const o = actors.find((q) => q.character_id === s.st.face); if (o) return stateAt(o, t).x >= s.x ? 1 : -1; }
    if (s.st.dir) return s.st.dir;
    return s.st.to != null && s.st.to < s.st.x ? -1 : 1;
  };
  // sound that follows the action, from the same timeline the picture uses
  for (const a of actors) a.track.forEach((st, k) => {
    const end = a.track[k + 1] ? a.track[k + 1].t : duration, len = end - st.t;
    if (st.action === "walk" || st.action === "run") { const per = st.action === "run" ? 0.22 : 0.45; void per; /* no footstep sounds: they read as hitting a wall */ }
    else if (st.action === "jump") events.push({ t: +(st.t + len).toFixed(3), type: "land" });
    else if (st.action === "slip") events.push({ t: +st.t.toFixed(3), type: "slip" });
    else if (st.action === "fall") events.push({ t: +(st.t + Math.min(len, 0.9)).toFixed(3), type: "land" });
    else if (st.action === "climb") for (let q = st.t + 0.2; q < end; q += 0.7) events.push({ t: +q.toFixed(3), type: "rung" });
    else if (st.action === "celebrate") events.push({ t: +st.t.toFixed(3), type: "ding" });
    else if (st.action === "react") events.push({ t: +st.t.toFixed(3), type: "gasp" });
    else if (st.action === "push" || st.action === "pull") events.push({ t: +st.t.toFixed(3), type: "scrape" });
  });
  events.sort((p, q) => p.t - q.t);

  // the "toon" look: round limbs with a dark outline and a lighter edge, a skin-coloured head with brows, eyes, a mouth and a shine.
  // Expressions are brows (inner and outer height), eye opening and a mouth; body language comes from the pose itself.
  const FACE = {
    neutral: { bi: 0, bo: 0, ry: 6, mouth: "flat" }, happy: { bi: -4, bo: -6, ry: 6, mouth: "smile" }, sad: { bi: -8, bo: 3, ry: 6, mouth: "frown" },
    surprised: { bi: -11, bo: -9, ry: 8, rx: 6, mouth: "o" }, determined: { bi: 6, bo: -3, ry: 4, mouth: "grit" }, afraid: { bi: -10, bo: -2, ry: 8, mouth: "wobble" },
    frustrated: { bi: 10, bo: -4, ry: 3.4, mouth: "grit" }, confused: { bi: -6, bo: 2, ry: 6, mouth: "wavy", asym: true }, exhausted: { bi: -3, bo: 5, ry: 2.4, mouth: "pant" },
    confident: { bi: -5, bo: -1, ry: 5, mouth: "smirk", asym: true }, relieved: { bi: -4, bo: -1, ry: 0, mouth: "smile" },
  };
  function toonFigure(fig, color, exp, action, t, p, shirt, strain, dir) {
    const yaw = (dir < 0 ? -1 : 1) * 0.87; // the head is turned three-quarters towards where the figure faces, like the turnaround sheet
    const rim = config.accent, f = FACE[exp] || FACE.neutral;
    const [x, y] = fig.head, blink = f.ry > 0 && (t * 0.9 + (p.hip[0] % 7)) % 3.1 < 0.12, ink = "#3a2616", lim = (c, w, o = 1) => `<g fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o}">${fig.body}</g>`;
    const brow = (d) => { const lift = f.asym && d > 0 ? -5 : 0; return `<path d="M${f1(x + d * 7)} ${f1(y - 17 + f.bi + lift)} L${f1(x + d * 24)} ${f1(y - 17 + f.bo + lift)}" stroke="${ink}" stroke-width="7" stroke-linecap="round"/>`; };
    const eye = (d) => f.ry === 0 ? `<path d="M${f1(x + d * 13 - 6)} ${f1(y - 2)} q6 -7 12 0" stroke="${ink}" stroke-width="3.5" fill="none" stroke-linecap="round"/>` : `<ellipse cx="${f1(x + d * 13)}" cy="${f1(y - 4)}" rx="${f.rx || 5.6}" ry="${blink ? 1.2 : f.ry}" fill="${ink}"/>`;
    const M = { flat: `<line x1="${f1(x - 9)}" y1="${f1(y + 16)}" x2="${f1(x + 9)}" y2="${f1(y + 16)}" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`,
      smile: `<path d="M${f1(x - 11)} ${f1(y + 13)} Q${f1(x)} ${f1(y + 27)} ${f1(x + 11)} ${f1(y + 13)}" stroke="${ink}" stroke-width="4" fill="none" stroke-linecap="round"/>`,
      smirk: `<path d="M${f1(x - 9)} ${f1(y + 16)} Q${f1(x + 2)} ${f1(y + 20)} ${f1(x + 12)} ${f1(y + 10)}" stroke="${ink}" stroke-width="4" fill="none" stroke-linecap="round"/>`,
      frown: `<path d="M${f1(x - 11)} ${f1(y + 21)} Q${f1(x)} ${f1(y + 9)} ${f1(x + 11)} ${f1(y + 21)}" stroke="${ink}" stroke-width="4" fill="none" stroke-linecap="round"/>`,
      o: `<ellipse cx="${f1(x)}" cy="${f1(y + 17)}" rx="6" ry="8" fill="${ink}"/>`,
      wobble: `<path d="M${f1(x - 12)} ${f1(y + 18)} q4 -6 8 0 t8 0 t8 0" stroke="${ink}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`,
      wavy: `<path d="M${f1(x - 12)} ${f1(y + 17)} q6 -7 12 0 t12 0" stroke="${ink}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`,
      pant: `<ellipse cx="${f1(x)}" cy="${f1(y + 18 + Math.sin(t * 6) * 1.5)}" rx="7" ry="${(5 + Math.abs(Math.sin(t * 3)) * 3).toFixed(1)}" fill="${ink}"/>`,
      grit: `<rect x="${f1(x - 12)}" y="${f1(y + 12)}" width="24" height="11" rx="3" fill="#fff" stroke="${ink}" stroke-width="3"/><path d="M${f1(x - 4)} ${f1(y + 12)}v11M${f1(x + 4)} ${f1(y + 12)}v11" stroke="${ink}" stroke-width="2"/>` }[f.mouth];
    // sweat runs when the body is working hard or the mind is afraid, tired or angry
    const sweaty = strain > 0.35 || exp === "exhausted" || exp === "afraid" || exp === "frustrated";
    let drops = ""; if (sweaty) for (let k = 0; k < 4; k++) { const q = (t * 0.9 + k / 4) % 1; drops += `<path d="M${f1(x + 44 + k * 10)} ${f1(y - 30 + q * 90)} q-11 18 0 29 q11 -11 0 -29z" fill="#bfe8ff" stroke="#6aa8d8" stroke-width="1.5" opacity="${(1 - q).toFixed(2)}"/>`; }
    const [hx, hy] = p.hip, [sx, sy] = fig.shoulder, vx = sx - hx, vy = sy - hy, vl = Math.hypot(vx, vy) || 1, ux = vx / vl, uy = vy / vl, nx = -uy, ny = ux, tone = shirt || color;
    const pt = (px, py, k, w) => `${f1(px + nx * k * w)},${f1(py + ny * k * w)}`, poly = [pt(sx + ux * 8, sy + uy * 8, 1, 47), pt(sx + ux * 8, sy + uy * 8, -1, 47), pt(hx, hy, -1, 35), pt(hx, hy, 1, 35)].join(" ");
    const bean = `<polygon points="${poly}" fill="${ink}" stroke="${ink}" stroke-width="22" stroke-linejoin="round"/><polygon points="${poly}" fill="${tone}" stroke="${tone}" stroke-width="12" stroke-linejoin="round"/><line x1="${f1(hx - 10)}" y1="${f1(hy - 6)}" x2="${f1(sx - 10)}" y2="${f1(sy + 8)}" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity="0.2"/>`;
    return fig.shadow + bean + lim(ink, 34) + lim(color, 25) + lim("#fff", 6, 0.2) + `<g transform="translate(-3 -3)" opacity="0.28">${lim(rim, 3)}</g>`
      + `<circle cx="${f1(x)}" cy="${f1(y)}" r="52" fill="${ink}"/><circle cx="${f1(x)}" cy="${f1(y)}" r="48" fill="${color}"/><ellipse cx="${f1(x - 12)}" cy="${f1(y - 16)}" rx="14" ry="8" fill="#fff" opacity="0.28"/>`
      + `<g transform="translate(${f1(x + Math.sin(yaw) * 34)} 0) scale(${Math.max(0.55, Math.cos(yaw)).toFixed(3)} 1) translate(${f1(-x)} 0)">` + eye(-1) + eye(1) + brow(-1) + brow(1) + M + `</g>` + drops;
  }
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

  // an actor's pose at t: the action's pose, eased from the previous step's end for a third of a second, plus a slow breath
  const flagItem = config.environment.items.find((q) => q.type === "flag"), goalX = flagItem ? flagItem.x * SW : SW * 0.5;
  const HOLDING = new Set(["grab", "brace", "drag"]);
  const poseOf = (a, t) => {
    const st = stateAt(a, t), dir = facing(a, st, t), fl = floor - st.rise, bs = blockAt(t), strain = bs && (st.hold || st.st.action === "drag" || st.st.action === "brace") ? bs.strain : 0;
    let p = pose(st.st.action, { hx: st.x, floor: fl, dir, ph: st.ph, dur: st.len, u: st.ph / st.len, v: speedAt(a, t), strain });
    const BL = 0.32, k0 = a.track.indexOf(st.st);
    if (k0 > 0 && st.ph < BL) {
      const tp = st.st.t - 0.001, ps = stateAt(a, tp), bp = blockAt(tp), sp = bp && (ps.hold || ps.st.action === "drag" || ps.st.action === "brace") ? bp.strain : 0;
      const pp = pose(ps.st.action, { hx: ps.x, floor: floor - ps.rise, dir, ph: ps.ph, dur: ps.len, u: ps.ph / ps.len, v: speedAt(a, tp), strain: sp });
      const e = smooth(st.ph / BL), mix = (A, B) => (Array.isArray(A) && Array.isArray(B) ? A.map((v, i) => (Array.isArray(v) ? mix(v, B[i] || v) : lerp(B[i] != null ? B[i] : v, v, e))) : A);
      // the hip follows the current step's x (the position is already continuous), only its height, lean and limbs are eased
      p = { ...p, hip: [p.hip[0], lerp(pp.hip[1], p.hip[1], e)], feet: mix(p.feet, pp.feet.map((f, i) => [f[0] - pp.hip[0] + p.hip[0], f[1]])), hands: mix(p.hands, pp.hands.map((h) => [h[0] - pp.hip[0] + p.hip[0], h[1]])), lean: lerp(pp.lean || 0, p.lean || 0, e), tilt: lerp(pp.tilt || 0, p.tilt || 0, e) };
    }
    p = { ...p, hip: [p.hip[0], p.hip[1] + Math.sin(t * 2.2 + a.i) * 2.5], tilt: (p.tilt || 0) + Math.sin(t * 1.1 + a.i * 2) * 0.02 };
    p.floor = floor;
    return { st, dir, p, strain, bs };
  };
  const expressionOf = (st, strain) => st.st.expression || (st.st.action === "celebrate" ? "happy" : st.st.action === "react" || st.st.action === "fall" ? "surprised" : HOLDING.has(st.st.action) || strain > 0.5 ? "determined" : "neutral");
  // the camera for t: a story shot (framed on the lead actor) or one of the older moves
  const cameraAt = (t) => {
    const a0 = actors[0], st = a0 ? stateAt(a0, t) : null, fx = st ? st.x : SW / 2, bs = blockAt(t), dir = st ? facing(a0, st, t) : 1;
    if (SHOTS.includes(cam.move)) return shot(cam.move, cam.amount, t, duration, { SW, SH, floor, fx, headY: floor - (st ? st.rise : 0) - 330, dir, goalX, blockX: bs ? bs.x : fx });
    const cm = camera(cam.move, cam.amount, t, duration, fx); return { ...cm, cx: SW / 2 - cm.tx / cm.s, cy: SH / 2 - cm.ty / cm.s };
  };
  // numbers for the quality checks: where things are, from the same functions the picture uses
  function probe(t) {
    const cm = cameraAt(t), bs = blockAt(t);
    return { t, camera: { s: cm.s, cx: cm.cx, cy: cm.cy }, block: bs ? { x: bs.x, strain: bs.strain, moving: bs.moving, prog: bs.prog } : null, goalX, floor, SW, SH,
      actors: actors.map((a) => { const o = poseOf(a, t), fig = ink.figure(o.p, a.color, acc); return { action: o.st.st.action, expression: expressionOf(o.st, o.strain), x: o.st.x, head: fig.head, hands: o.p.hands, feet: o.p.feet, hip: o.p.hip, lean: o.p.lean || 0, hold: o.st.hold, strain: o.strain }; }) };
  }
  const FAR = { stars: 0.92, sun: 0.85, cloud: 0.8, mountain: 0.6, peaks: 0.6, dunes: 0.6 };

  function frame(t) {
    const cm = cameraAt(t), bs = blockAt(t), tex = config.texture !== "clean", ctx = { strain: bs ? bs.strain : 0, prog: bs ? bs.prog : 0 };
    const far = [], near = [];
    config.environment.items.forEach((it) => (FAR[it.type] ? far : near).push(it));
    let s = `<defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${skyA}"/><stop offset="1" stop-color="#050507"/></linearGradient>`
      + (tex ? `<linearGradient id="gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${groundC}"/><stop offset="0.25" stop-color="${groundC}" stop-opacity="0.92"/><stop offset="1" stop-color="#020204"/></linearGradient><radialGradient id="hz"><stop offset="0" stop-color="${acc}" stop-opacity="0.32"/><stop offset="1" stop-color="${acc}" stop-opacity="0"/></radialGradient><radialGradient id="fg"><stop offset="0" stop-color="#cfd8ff" stop-opacity="0.16"/><stop offset="1" stop-color="#cfd8ff" stop-opacity="0"/></radialGradient><radialGradient id="vig" cx="50%" cy="50%" r="75%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/></radialGradient><linearGradient id="blk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#555864"/><stop offset="1" stop-color="#2a2c34"/></linearGradient><pattern id="grain" width="256" height="256" patternUnits="userSpaceOnUse"><image href="${grainUri()}" width="256" height="256"/></pattern>` : "")
      + `<radialGradient id="fl"><stop offset="0" stop-color="${acc}" stop-opacity="0.34"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.07"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#sk)"/>`;
    s += `<g transform="translate(${f1(W / 2 + cm.tx * u)} ${f1(H / 2 + cm.ty * u - (H > W * 1.2 ? H * 0.1 : 0))}) scale(${(u * cm.s).toFixed(4)}) translate(${f1(-SW / 2)} ${f1(-SH / 2)})">`;
    // depth: far layers follow the camera part of the way, so they slide more slowly than the ground and the figure
    for (const it of far) s += `<g transform="translate(${f1((cm.cx - SW / 2) * FAR[it.type])} 0)">` + item(it, it.x * SW, floor, acc, t, ctx) + `</g>`;
    s += `<rect x="${f1(-SW)}" y="${f1(floor)}" width="${f1(SW * 3)}" height="${f1(SH)}" fill="${tex ? "url(#gr)" : groundC}"/><line x1="${f1(-SW)}" y1="${f1(floor)}" x2="${f1(SW * 2)}" y2="${f1(floor)}" stroke="#4a4a5e" stroke-width="4"/>`;
    if (tex) { // the ground, seen up close: pebbles, cracks, a haze at the horizon and light pooling where the accent colour falls
      let g = `<ellipse cx="${f1(SW * 0.5)}" cy="${f1(floor + 4)}" rx="${f1(SW * 0.62)}" ry="46" fill="url(#hz)"/><g fill="#000" opacity="0.42">`;
      for (let i = 0; i < 46; i++) { const py = floor + 14 + Math.pow(rnd(i, 31), 1.6) * (SH - floor - 20), sc = 0.5 + (py - floor) / (SH - floor) * 1.8; g += `<ellipse cx="${f1(-SW * 0.2 + rnd(i, 32) * SW * 1.4)}" cy="${f1(py)}" rx="${f1((5 + rnd(i, 33) * 10) * sc)}" ry="${f1((2 + rnd(i, 34) * 3) * sc)}"/>`; }
      g += `</g><g stroke="#000" stroke-width="2.5" fill="none" opacity="0.3" stroke-linecap="round">`;
      for (let i = 0; i < 7; i++) { const cx0 = rnd(i, 41) * SW, cy0 = floor + 30 + rnd(i, 42) * (SH - floor - 50); g += `<path d="M${f1(cx0)} ${f1(cy0)} l${f1(30 + rnd(i, 43) * 40)} ${f1(rnd(i, 44) * 10 - 4)} l${f1(18 + rnd(i, 45) * 20)} ${f1(rnd(i, 46) * 14)}"/>`; }
      s += g + `</g>`;
    }
    s += near.map((it) => item(it, it.x * SW, floor, acc, t, ctx)).join("");
    // the load: a furrow where it has been dragged, its shadow, the block itself (it tips into the pull) and the dust it throws
    if (pull && blk) {
      const bx = bs.x, spd = Math.abs(blockAt(t + 0.03).x - blockAt(t - 0.03).x) / 0.06, d = pull.dir;
      if (Math.abs(bx - pull.x0 * SW) > 4) s += `<path d="M${f1(pull.x0 * SW)} ${f1(floor + 12)} L${f1(bx)} ${f1(floor + 12)}" stroke="#000" stroke-width="22" stroke-linecap="round" opacity="0.34"/><path d="M${f1(pull.x0 * SW)} ${f1(floor + 6)} L${f1(bx)} ${f1(floor + 6)}" stroke="#8b7a62" stroke-width="3" opacity="0.25"/>`;
      s += `<ellipse cx="${f1(bx)}" cy="${f1(floor + 4)}" rx="${f1(bw * 0.62)}" ry="14" fill="#000" opacity="0.5"/>`;
      s += `<g transform="rotate(${(d * 2.6 * bs.strain).toFixed(2)} ${f1(bx + d * bw / 2)} ${f1(floor)})"><rect x="${f1(bx - bw / 2)}" y="${f1(floor - bh)}" width="${f1(bw)}" height="${f1(bh)}" rx="14" fill="${tex ? "url(#blk)" : "#3b3d46"}" stroke="#1d1e24" stroke-width="6"/><rect x="${f1(bx - bw / 2 + 14)}" y="${f1(floor - bh + 14)}" width="${f1(bw - 28)}" height="${f1(bh - 28)}" rx="8" fill="none" stroke="#6a6d7a" stroke-width="3" opacity="0.8"/><path d="M${f1(bx - bw / 4)} ${f1(floor - bh * 0.8)} l${f1(bw * 0.12)} ${f1(bh * 0.28)} l${f1(-bw * 0.08)} ${f1(bh * 0.22)}" stroke="#1d1e24" stroke-width="4" fill="none" opacity="0.7"/>` + [[0.16, 0.16], [0.84, 0.16], [0.16, 0.84], [0.84, 0.84]].map(([a1, b1]) => `<circle cx="${f1(bx - bw / 2 + bw * a1)}" cy="${f1(floor - bh + bh * b1)}" r="6" fill="#7b7e8c"/>`).join("") + `<rect x="${f1(bx + d * bw / 2 - (d > 0 ? 10 : 0))}" y="${f1(floor - bh * 0.46)}" width="10" height="22" rx="3" fill="#8b6a3a" stroke="#1d1e24" stroke-width="3"/></g>`;
      const dust = clamp(spd / 140, 0, 1);
      if (dust > 0.02) for (let k = 0; k < 7; k++) { const q = (t * 1.5 + k / 7) % 1; s += `<circle cx="${f1(bx - d * (bw / 2 + 10 + q * 120))}" cy="${f1(floor - 6 - q * 46)}" r="${f1(10 + q * 24)}" fill="#a89478" opacity="${(0.55 * dust * (1 - q)).toFixed(2)}"/>`; }
    }
    // the actors, back to front by their order in the list
    for (const a of actors) {
      const { st, dir, p, strain } = poseOf(a, t), fig = ink.figure(p, a.color, acc);
      const held = p.holding ? `<rect x="${f1(p.holding[0] - 30)}" y="${f1(p.holding[1] - 30)}" width="60" height="60" fill="#3a2f20" stroke="${acc}" stroke-width="4"/>` : "";
      let extra = "";
      const water = config.environment.items.find((q) => q.type === "water");
      if (water) for (const ev of events) if ((ev.type === "land" || ev.type === "splash") && t >= ev.t && t < ev.t + 1) {
        const q = t - ev.t, sy1 = floor - water.y * 1000 - 8;
        for (let k = 0; k < 14; k++) { const ang = -Math.PI * (0.15 + 0.7 * rnd(k, 21)), v = 260 + 380 * rnd(k, 22), px = st.x + Math.cos(ang) * v * q, py = sy1 + Math.sin(ang) * v * q + 900 * q * q; extra += `<circle cx="${f1(px)}" cy="${f1(py)}" r="${(3 + rnd(k, 23) * 5).toFixed(1)}" fill="#bfe8ff" opacity="${(1 - q).toFixed(2)}"/>`; }
        extra += `<ellipse cx="${f1(st.x)}" cy="${f1(sy1 + 8)}" rx="${f1(30 + q * 190)}" ry="${f1(6 + q * 14)}" fill="none" stroke="#e8f8ff" stroke-width="4" opacity="${(0.9 - q * 0.9).toFixed(2)}"/>`;
      }
      // the rope joins the block's tie to the hand holding it (when it is held), sags when slack and runs straight when taut
      if (pull && blk && a === actors[0]) {
        const d = pull.dir, P0 = [bs.x + d * bw / 2, floor - bh * 0.4 + 0], holding = (st.hold || HOLDING.has(st.st.action)) && st.st.action !== "celebrate", P1 = holding ? p.hands[0] : [st.x - d * 70, floor - 8];
        const dist = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]), Lr = pull.L - bw / 2 - 60, drop = dist < Lr ? 0.9 * Math.sqrt(Lr * Lr - dist * dist) / 2 : 0, mx = (P0[0] + P1[0]) / 2, my = (P0[1] + P1[1]) / 2, cy = Math.min(my + 2 * drop, floor - 3 + (floor - 3 - my));
        const path = `M${f1(P0[0])} ${f1(P0[1])} Q${f1(mx)} ${f1(Math.min(cy, floor + 20))} ${f1(P1[0])} ${f1(P1[1])}`;
        extra += `<path d="${path}" stroke="#4a3a28" stroke-width="12" fill="none" stroke-linecap="round"/><path d="${path}" stroke="#c8a77a" stroke-width="7.5" fill="none" stroke-linecap="round"/><path d="${path}" stroke="#f0d9a8" stroke-width="2" fill="none" stroke-linecap="round" stroke-dasharray="7 9" opacity="0.7"/>`;
      }
      if (st.st.action === "drag" && strain > 0.6 && speedAt(a, t) < 20) for (let k = 0; k < 4; k++) { const q = ((t * 1.1 + k / 4) % 1); extra += `<circle cx="${f1(p.feet[0][0] - dir * (10 + q * 50))}" cy="${f1(floor - 4 - q * 26)}" r="${f1(6 + q * 12)}" fill="#a89478" opacity="${(0.4 * (1 - q)).toFixed(2)}"/>`; }
      if (config.look === "toon") { s += `<g>` + `<circle cx="${f1(p.hip[0])}" cy="${f1(p.hip[1] - 150)}" r="330" fill="url(#fl)"/>` + extra + toonFigure(fig, /^#f{3}(f{3})?$/i.test(a.color) ? "#f0c49a" : a.color, expressionOf(st, strain), st.st.action, t, p, config.shirt || "", strain, dir) + held + `</g>`; continue; }
      s += `<g>` + extra + fig.svg + held + face(fig, a.color, st.st.expression || (st.st.action === "celebrate" ? "happy" : st.st.action === "react" || st.st.action === "fall" ? "surprised" : "neutral"), a.accessory) + `</g>`;
    }
    s += `</g>`;
    if (tex) { // the air: drifting fog, light motes, a bloom of the accent colour, a grade, grain and darker corners
      let air = "";
      for (let k = 0; k < 3; k++) air += `<ellipse cx="${f1(((t * (10 + k * 6) + k * 700) % (W * 1.6)) - W * 0.1)}" cy="${f1(H * (0.5 + k * 0.1))}" rx="${f1(W * 0.45)}" ry="${f1(H * 0.07)}" fill="url(#fg)"/>`;
      air += `<g fill="#fff">`;
      for (let i = 0; i < 34; i++) { const sp = 6 + rnd(i, 51) * 14, px = (rnd(i, 52) * W + t * sp * 3) % W, py = (rnd(i, 53) * H - t * sp + H * 2) % H; air += `<circle cx="${f1(px)}" cy="${f1(py)}" r="${(1.2 + rnd(i, 54) * 2.6).toFixed(1)}" opacity="${(0.15 + 0.35 * Math.abs(Math.sin(t * 1.3 + i))).toFixed(2)}"/>`; }
      air += `</g><rect width="${W}" height="${H}" fill="${acc}" opacity="0.045"/>`;
      s += air + `<rect width="${W}" height="${H}" fill="url(#grain)" opacity="0.32"/><rect width="${W}" height="${H}" fill="url(#vig)"/>`;
    }
    return s + titles(t);
  }
  // chapter heading and closing line: drawn on the screen (not in the world), inside safe margins, sized to fit, eased in and out
  function titles(t) {
    let o = "";
    const fit = (text, maxPx, cap) => Math.min(cap, (W * 0.82) / Math.max(4, text.length * 0.64), maxPx);
    const draw = (text, size, y, alpha, slide, fill, w900 = true) => { const a = clamp(alpha, 0, 1); if (a <= 0.01 || !text) return ""; const yy = f1(y + slide); return `<g opacity="${a.toFixed(2)}"><text x="${f1(W / 2)}" y="${yy}" text-anchor="middle" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="${w900 ? 900 : 700}" font-size="${f1(size)}" fill="none" stroke="#000" stroke-width="${f1(size * 0.16)}" stroke-linejoin="round" opacity="0.8">${text}</text><text x="${f1(W / 2)}" y="${yy}" text-anchor="middle" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="${w900 ? 900 : 700}" font-size="${f1(size)}" fill="${fill}">${text}</text></g>`; };
    if (config.chapter) {
      const hold = Math.min(duration - 0.7, 2.7), a = Math.min(smooth((t - 0.15) / 0.5), 1 - smooth((t - hold) / 0.5));
      const sz = fit(config.chapter, H * 0.075, 150), top = Math.max(H * 0.14, sz * 1.3);
      if (config.kicker) o += draw(config.kicker, sz * 0.3, top - sz * 1.05, a, (1 - smooth((t - 0.15) / 0.5)) * -14, acc, false);
      o += draw(config.chapter, sz, top, a, (1 - smooth((t - 0.15) / 0.5)) * 24, "#ffffff");
      const uw = sz * 1.8 * smooth((t - 0.3) / 0.6); o += `<rect x="${f1(W / 2 - uw / 2)}" y="${f1(top + sz * 0.22)}" width="${f1(uw)}" height="${f1(Math.max(4, sz * 0.07))}" rx="3" fill="${acc}" opacity="${a.toFixed(2)}"/>`;
    }
    if (config.endText) { const at = duration - 1.9, a = smooth((t - at) / 0.6), sz = fit(config.endText, H * 0.05, 110); o += draw(config.endText, sz, H * 0.8, a, (1 - a) * 18, "#ffffff"); }
    return o;
  }
  return { duration, events, frame, probe };
}

const stageW = (W, H) => W / (Math.min(W, H) / 1080 * 0.9);
module.exports = { camera, shot, SHOTS, stageW, ACTIONS, ITEMS, KINDS, COLORS, ACCESSORIES, EXPRESSIONS, clean, build, pose, rnd, LIMITS };
