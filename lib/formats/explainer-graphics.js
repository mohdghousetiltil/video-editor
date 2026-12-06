// The graphics of a 2.5D Story Explainer: arrows, rings, labels, measure lines, paths, magnified windows, titles,
// counting numbers and animated captions, drawn on the finished picture by ffmpeg's libass (no other renderer, no paid
// service). They are separate from what the video model draws: a graphic that points at something is drawn only where
// someone has put it on the picture, because nothing here can see inside a generated clip. Timing comes from the
// narration's words, estimated from the caption timing (there are no word timestamps).
const { spawn } = require("child_process");
const { FRAMINGS, FOCUS } = require("./explainer");

// points: how many places on the picture a type needs (0 = it sits in its own area and points at nothing)
const TYPES = {
  circle: { label: "Circle a detail", points: 1 }, arrow: { label: "Arrow", points: 1 }, label: { label: "Label on an object", points: 1 },
  number: { label: "Numbered marker", points: 1 }, magnify: { label: "Magnified window", points: 1 },
  box: { label: "Outline an area", points: 2 }, measure: { label: "Measurement line", points: 2 }, connect: { label: "Connecting line", points: 2 },
  path: { label: "Path or route", points: 2 }, compare: { label: "Compare two things", points: 2 },
  title: { label: "Short title", points: 0 }, count: { label: "Counting number", points: 0 }, steps: { label: "Step diagram", points: 0 },
  // schematic diagrams in a panel of their own: they show an idea moving and point at nothing. `spot` = the panel may be moved.
  gears: { label: "Gears turning together", points: 0, diagram: true, spot: true, items: [2, 3] }, orbit: { label: "Orbits", points: 0, diagram: true, spot: true, items: [2, 3] },
  timeline: { label: "Timeline", points: 0, diagram: true, spot: true, items: [2, 4] },
};
const DIAGRAMS = Object.keys(TYPES).filter((k) => TYPES[k].diagram);
// how much the film explains with graphics. It never changes how many shots or clips there are.
const DIRECTIONS = {
  balanced: { label: "Balanced", perShot: 1, share: 0.6, brief: "Balance environments and explanation: graphics on roughly every second shot, only where they help." },
  cinematic: { label: "Cinematic", perShot: 1, share: 0.25, brief: "Let environments and the camera tell it: graphics only for the few things that cannot be understood without them." },
  educational: { label: "Educational", perShot: 2, share: 1.4, brief: "Explain actively: pointing, labels and diagrams wherever a named thing or idea can be shown, at most two graphics a shot." },
};
const direction = (d) => (DIRECTIONS[d] ? d : "balanced");

const MAX_CROP = 1.9, MOVE_ZOOM = 0.12;
const clean = (v, n) => String(v ?? "").replace(/[{}\\]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const list = (v) => (Array.isArray(v) ? v : []);
// a diagram label is a few words: cut at a word, never in the middle of one ("Sun in the middl")
const shorten = (v, n) => { const t = clean(v, 80); if (t.length <= n) return t; const w = t.split(" "); let o = ""; for (const x of w) { if ((o + " " + x).trim().length > n) break; o = (o + " " + x).trim(); } return o || t.slice(0, n); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = (v) => +Number(v).toFixed(3);
const bare = (w) => String(w).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const saidAt = (text, on) => { // where in the line the trigger word(s) start, as a character position; -1 if not said
  const words = String(text || "").split(/\s+/).filter(Boolean), want = String(on || "").split(/\s+/).map(bare).filter(Boolean);
  if (!want.length) return -1;
  let at = 0;
  for (let i = 0; i < words.length; i++) {
    if (want.every((w, k) => words[i + k] !== undefined && bare(words[i + k]) === w)) return at;
    at += words[i].length + 1;
  }
  return -1;
};

// ---------------- the marks of a shot ----------------
const unit = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : +clamp(Number(v), 0, 1).toFixed(4));
// one mark, cleaned. A place counts only when all the places its type needs are there.
function mark(m, i = 0) {
  if (!m || !TYPES[m.type]) return null;
  const out = { id: /^[\w-]{1,20}$/.test(m.id || "") ? m.id : "m" + (i + 1), type: m.type, on: clean(m.on, 40), label: clean(m.label, 32), target: clean(m.target, 80),
    x: unit(m.x), y: unit(m.y), x2: unit(m.x2), y2: unit(m.y2),
    at: Number.isFinite(Number(m.at)) ? +clamp(Number(m.at), 0, 30).toFixed(2) : 0 }; // the clip's moment the places were put on
  if (m.type === "count") { const n = Number(String(m.value ?? "").replace(/,/g, "")); if (!Number.isFinite(n) || n < 0 || n > 1e12) return null; out.value = Math.round(n); }
  if (m.type === "steps" || TYPES[m.type].diagram) {
    const [lo, hi] = TYPES[m.type].items || [2, 4];
    out.items = list(m.items).map((x) => (TYPES[m.type].diagram ? shorten(x, 11) : clean(x, 22))).filter(Boolean).slice(0, hi);
    if (out.items.length < lo) return null;
  }
  if ((m.type === "title" || m.type === "label") && !out.label) return null;
  return out;
}
const placed = (m) => { const n = TYPES[m.type].points; return n === 0 || (m.x !== null && m.y !== null && (n === 1 || (m.x2 !== null && m.y2 !== null))); };

// what the planner proposed, held to the rules: a spoken trigger word, a named target, no invented numbers, and no more
// graphics than the chosen direction wants. Places are never taken from the planner: it has not seen the picture.
function planMarks(rawShots, shots, dir) {
  const d = DIRECTIONS[direction(dir)], notes = [];
  let left = Math.max(1, Math.round(shots.length * d.share)), dropped = 0;
  shots.forEach((s, i) => {
    const kept = [];
    for (const [k, r] of list(rawShots[i]).entries()) {
      const m = mark(r, k);
      const ok = m && s.narration && saidAt(s.narration, m.on) >= 0 && (TYPES[m.type].points === 0 || m.target) &&
        (!TYPES[m.type]?.diagram || m.items.some((it) => saidAt(s.narration, it.split(/\s+/)[0]) >= 0 || (m.label && saidAt(s.narration, m.label.split(/\s+/)[0]) >= 0))) &&
        (m.type !== "count" || s.narration.replace(/,/g, "").includes(String(m.value)));
      if (!ok || kept.length >= d.perShot || left <= 0) { dropped++; continue; }
      kept.push({ ...m, id: `${s.id}-${kept.length + 1}`, x: null, y: null, x2: null, y2: null, at: 0 });
      left--;
    }
    s.marks = kept;
  });
  if (dropped) notes.push(`${dropped} proposed graphic(s) were left out: no matching spoken word or target, or more than the ${d.label.toLowerCase()} direction uses.`);
  return notes;
}
// free suggestions for a plan that has none (made before graphics existed): only things the narration itself says
function suggest(shot, hero) {
  const text = shot.narration || "", out = [];
  const year = text.match(/\b(?:around |about |circa )?(\d{1,4}\s?(?:BCE|BC|CE|AD))\b/i) || text.match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  const count = !year && text.match(/\b(\d[\d,]{1,})\s+([A-Za-z]+)/);
  if (year) out.push({ type: "title", on: year[1].split(/\s/)[0], label: year[1] });
  else if (count) out.push({ type: "count", on: count[1], value: count[1], label: count[2] });
  const named = shot.hero && hero && hero.name.split(/\s+/).find((w) => bare(w).length > 3 && saidAt(text, w) >= 0);
  if (named && !out.length) out.push({ type: "label", on: named, label: hero.name.slice(0, 32), target: hero.name });
  return out.map((m, i) => mark({ ...m, id: `${shot.id}-${i + 1}` }, i)).filter(Boolean);
}

// ---------------- the camera of the edit (the same sums as explainer-edit's zoom) ----------------
const crop = (s, first) => clamp(FRAMINGS[s.framing].size / FRAMINGS[first.framing].size, 1, MAX_CROP);
function camera(s, first, p) {
  const base = crop(s, first), [fx, fy] = FOCUS[s.focus] || FOCUS.center;
  let z = base, px = fx;
  if (s.move === "push-in") z = base * (1 + MOVE_ZOOM * p);
  if (s.move === "pull-out") z = base * (1 + MOVE_ZOOM * (1 - p));
  if (s.move === "pan-left" || s.move === "pan-right") { z = Math.max(base, 1 + MOVE_ZOOM * 1.5); px = s.move === "pan-right" ? p : 1 - p; }
  return { z, px, py: fy };
}
// a place on the clip's own picture -> where it is on screen after that camera
const onScreen = (u, v, c) => [(u - (1 - 1 / c.z) * c.px) * c.z, (v - (1 - 1 / c.z) * c.py) * c.z];
const inside = ([u, v]) => u > 0.02 && u < 0.98 && v > 0.02 && v < 0.98;

// ---------------- when each mark comes and goes, in the scene's own time ----------------
function schedule(shots, times, captions, speech) {
  const out = [];
  shots.forEach((s, i) => {
    const t = times[i], mine = [];
    for (const m of list(s.marks)) {
      const at = saidAt(s.narration, m.on), base = { shot: s.id, k: i, mark: m, type: m.type, label: m.label };
      if (at < 0) { out.push({ ...base, status: "its word is no longer said" }); continue; }
      let when = null;
      const word = bare(String(m.on).split(/\s+/)[0]);
      const cap = captions.find((c) => c.start >= t.start - 0.05 && c.start < t.end && c.text.split(/\s+/).some((w) => bare(w) === word));
      if (cap) when = cap.start + (Math.max(0, saidAt(cap.text, String(m.on).split(/\s+/)[0])) / Math.max(1, cap.text.length)) * (cap.end - cap.start);
      else if (speech) { const a = Math.max(t.start, speech[0]), b = Math.min(t.end, speech[1]); when = a + (at / Math.max(1, s.narration.length)) * Math.max(0, b - a); }
      else when = t.start + (at / Math.max(1, s.narration.length)) * (t.end - t.start);
      const end = Math.max(t.start + 0.3, t.end - 0.05); // gone before the next idea
      const start = clamp(when - 0.1, t.start + 0.05, Math.max(t.start + 0.05, end - 1.2));
      // each part of a diagram appears when its own word is said
      const at2 = (word) => { const k = saidAt(s.narration, word); if (k < 0) return null; const a = Math.max(t.start, speech ? speech[0] : t.start), b = Math.min(t.end, speech ? speech[1] : t.end); return a + (k / Math.max(1, s.narration.length)) * Math.max(0, b - a); };
      const reveal = TYPES[m.type].diagram ? m.items.map((it) => { const x = at2(it.split(/\s+/)[0]); return x === null ? null : r3(Math.max(0, x - start - 0.1)); }) : null;
      mine.push({ ...base, reveal, start: r3(start), end: r3(Math.min(end, start + (TYPES[m.type].diagram ? 7 : 3.5))), spoken: r3(when), timing: "estimated from the narration's caption timing",
        status: placed(m) ? "drawn" : "needs placing" });
    }
    // two that share the title area follow each other
    const top = mine.filter((g) => TYPES[g.type].points === 0).sort((a, b) => a.start - b.start);
    top.forEach((g, n) => { if (top[n + 1]) g.end = r3(Math.max(g.start + 0.5, Math.min(g.end, top[n + 1].start))); });
    for (const g of mine) {
      if (g.status === "drawn" && TYPES[g.type].points) {
        const first = shots[0], mid = clamp(((g.start + g.end) / 2 - t.start) / Math.max(0.1, t.end - t.start), 0, 1), c = camera(s, first, mid);
        const pts = [onScreen(g.mark.x, g.mark.y, c), ...(TYPES[g.type].points === 2 ? [onScreen(g.mark.x2, g.mark.y2, c)] : [])];
        if (!pts.every(inside)) g.status = "outside this framing";
      }
      out.push(g);
    }
  });
  return out;
}

// ---------------- drawing, as libass events ----------------
const GOLD = "&H4AD5FF&", WHITE = "&HFFFFFF&", INK = "&H141414&";
const n1 = (v) => Math.round(v * 10) / 10;
const poly = (pts) => `m ${n1(pts[0][0])} ${n1(pts[0][1])} l ${pts.slice(1).map((p) => `${n1(p[0])} ${n1(p[1])}`).join(" ")}`;
// a line through points, as a filled shape of the given width
function stroke(pts, w) {
  if (pts.length < 2) return "";
  const side = (sign) => pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - (sign * (b[1] - a[1]) * w) / 2 / len, p[1] + (sign * (b[0] - a[0]) * w) / 2 / len];
  });
  return poly([...side(1), ...side(-1).reverse()]);
}
function arc(cx, cy, r, from, to, steps = 48) {
  const n = Math.max(2, Math.ceil((steps * Math.abs(to - from)) / (Math.PI * 2)) + 1);
  return Array.from({ length: n }, (_, i) => { const q = from + ((to - from) * i) / (n - 1); return [cx + r * Math.cos(q), cy + r * Math.sin(q)]; });
}
const disc = (cx, cy, r) => poly(arc(cx, cy, r, 0, Math.PI * 2, 32));
const along = (a, b, p) => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p];
const ease = (p) => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
const hex = (a) => Math.round(clamp(1 - a, 0, 1) * 255).toString(16).padStart(2, "0").toUpperCase();
const shapeEv = (d, color, a, W) => (d ? `{\\an7\\pos(0,0)\\bord${n1(W * 0.003)}\\shad0\\1c${color}\\3c&H000000&\\1a&H${hex(a)}&\\3a&H${hex(a * 0.75)}&\\p1}${d}` : null);
const textEv = (text, x, y, size, color, a, an = 5) => `{\\an${an}\\pos(${n1(x)},${n1(y)})\\fs${Math.round(size)}\\1c${color}\\1a&H${hex(a)}&\\3a&H${hex(a)}&\\4a&H${hex(a * 0.5)}&}${text}`;
const textWidth = (text, size) => text.length * size * 0.39;
// where a label goes: above its target when there is room, else below; always inside the margins and clear of captions
function labelSpot(text, tx, ty, W, H, size, gap) {
  const half = textWidth(text, size) / 2 + size * 0.3;
  const x = clamp(tx + (tx < W / 2 ? 1 : -1) * W * 0.08, W * 0.06 + half, W * 0.94 - half);
  let y = ty - gap;
  if (y < H * 0.1) y = ty + gap;
  y = clamp(y, H * 0.1, H * 0.6);
  return { x, y, half, h: size * 1.2 };
}

// everything one mark draws at a moment: age = seconds since it appeared, a = opacity, pts = its places on screen
function drawMark(g, pts, age, a, W, H, index) {
  if (TYPES[g.mark.type].diagram) return drawDiagram(g, age, a, W, H);
  const m = g.mark, p = ease(age / 0.45), q = ease((age - 0.3) / 0.3), w = W * 0.009, size = W * 0.056, out = [], boxes = [];
  const [t, u] = pts.map(([x, y]) => [x * W, y * H]);
  const say = (text, spot, shift = 0) => { if (!text || q <= 0) return; boxes.push(spot); out.push(textEv(text, spot.x + shift * (1 - q), spot.y, size, WHITE, a * q)); };
  const leader = (from, spot) => { const end = [spot.x, spot.y + (spot.y < from[1] ? spot.h / 2 : -spot.h / 2)]; out.push(shapeEv(stroke([from, along(from, end, p)], w * 0.55), GOLD, a, W)); };
  if (m.type === "circle") {
    const r = W * 0.095;
    out.push(shapeEv(stroke(arc(t[0], t[1], r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p * 0.999), w), GOLD, a, W));
    if (m.label) { const s = labelSpot(m.label, t[0], t[1], W, H, size, r + size * 1.4); leader([t[0], t[1] + (s.y < t[1] ? -r : r)], s); say(m.label, s, -24); }
  } else if (m.type === "arrow") {
    const dx = t[0] < W / 2 ? 1 : -1, dy = t[1] > H * 0.32 ? -1 : 1;
    const tail = [t[0] + dx * W * 0.2, t[1] + dy * W * 0.2], tip = [t[0] + dx * W * 0.025, t[1] + dy * W * 0.025], head = along(tail, tip, p);
    const ang = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]), wing = (s) => [head[0] - Math.cos(ang + s) * W * 0.045, head[1] - Math.sin(ang + s) * W * 0.045];
    out.push(shapeEv(stroke([tail, along(tail, head, 0.92)], w), GOLD, a, W), shapeEv(poly([head, wing(0.5), wing(-0.5)]), GOLD, a, W));
    if (m.label) say(m.label, labelSpot(m.label, tail[0], tail[1], W, H, size, size * 0.9 * (dy < 0 ? 1 : -1)), dx * 24);
  } else if (m.type === "label") {
    const s = labelSpot(m.label, t[0], t[1], W, H, size, W * 0.17);
    out.push(shapeEv(disc(t[0], t[1], W * 0.013 * Math.min(1, p * 1.5)), GOLD, a, W)); leader(t, s); say(m.label, s, -24);
  } else if (m.type === "number") {
    const r = W * 0.042 * p;
    out.push(shapeEv(disc(t[0], t[1], r), GOLD, a, W), `{\\an5\\pos(${n1(t[0])},${n1(t[1])})\\fs${Math.round(size)}\\bord0\\shad0\\1c${INK}\\1a&H${hex(a * q)}&}${index}`);
    if (m.label) say(m.label, labelSpot(m.label, t[0], t[1], W, H, size, r + size), -24);
  } else if (m.type === "magnify") {
    out.push(shapeEv(stroke(arc(t[0], t[1], W * 0.07, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p * 0.999), w * 0.8), GOLD, a, W));
    const win = magnifyWindow(t[0], t[1], W, H), corners = [[win.x, win.y], [win.x + win.side, win.y], [win.x + win.side, win.y + win.side], [win.x, win.y + win.side], [win.x, win.y]];
    out.push(...corners.slice(1).map((c, i) => shapeEv(stroke([corners[i], c], w), GOLD, a, W)));
    if (m.label) say(m.label, { x: win.x + win.side / 2, y: win.y + win.side + size, half: textWidth(m.label, size) / 2, h: size * 1.2 });
  } else if (m.type === "box") {
    const c = [[t[0], t[1]], [u[0], t[1]], [u[0], u[1]], [t[0], u[1]], [t[0], t[1]]];
    for (let i = 0; i < 4; i++) { const part = clamp(p * 4 - i, 0, 1); if (part > 0) out.push(shapeEv(stroke([c[i], along(c[i], c[i + 1], part)], w), GOLD, a, W)); }
    if (m.label) say(m.label, labelSpot(m.label, (t[0] + u[0]) / 2, Math.min(t[1], u[1]), W, H, size, size));
  } else if (m.type === "measure" || m.type === "connect") {
    const end = along(t, u, p), len = Math.hypot(u[0] - t[0], u[1] - t[1]) || 1, nx = (-(u[1] - t[1]) / len) * W * 0.028, ny = ((u[0] - t[0]) / len) * W * 0.028;
    out.push(shapeEv(stroke([t, end], w * 0.7), GOLD, a, W));
    for (const at of [t, ...(p > 0.98 ? [u] : [])]) out.push(shapeEv(m.type === "measure" ? stroke([[at[0] + nx, at[1] + ny], [at[0] - nx, at[1] - ny]], w * 0.7) : disc(at[0], at[1], W * 0.013), GOLD, a, W));
    if (m.label) say(m.label, labelSpot(m.label, (t[0] + u[0]) / 2, (t[1] + u[1]) / 2, W, H, size, size));
  } else if (m.type === "path") {
    const mid = [(t[0] + u[0]) / 2, (t[1] + u[1]) / 2 - Math.hypot(u[0] - t[0], u[1] - t[1]) * 0.28];
    const at = (k) => along(along(t, mid, k), along(mid, u, k), k), draw = ease(age / 1.1);
    for (let k = 0; k < 16; k++) if (k / 16 < draw) out.push(shapeEv(stroke([at(k / 16), at(Math.min(draw, (k + 0.55) / 16))], w * 0.8), GOLD, a, W));
    out.push(shapeEv(disc(t[0], t[1], W * 0.014), WHITE, a, W), shapeEv(disc(...at(draw), W * 0.018), GOLD, a, W));
    if (m.label) say(m.label, labelSpot(m.label, ...at(0.5), W, H, size, size));
  } else if (m.type === "compare") {
    const [one, two] = m.label.includes("|") ? m.label.split("|").map((x) => x.trim()) : ["A", "B"];
    [[t, one, p], [u, two, q]].forEach(([at, text, k]) => { if (k <= 0) return; out.push(shapeEv(stroke(arc(at[0], at[1], W * 0.065, 0, Math.PI * 2 * k * 0.999), w * 0.8), GOLD, a, W)); const s = labelSpot(text, at[0], at[1], W, H, size, W * 0.065 + size); boxes.push(s); out.push(textEv(text, s.x, s.y, size, WHITE, a * k)); });
  } else if (m.type === "title") {
    const big = W * 0.082, x = W * 0.07, y = H * 0.13, width = Math.min(W * 0.86, textWidth(m.label, big));
    out.push(textEv(m.label, x - W * 0.06 * (1 - p), y, big, WHITE, a * p, 4), shapeEv(stroke([[x, y + big * 0.72], [x + Math.max(1, width * q), y + big * 0.72]], w), GOLD, a * (q > 0 ? 1 : 0), W));
    boxes.push({ x: x + width / 2, y, half: width / 2, h: big * 1.4 });
  } else if (m.type === "count") {
    const big = W * 0.15, shown = Math.round(m.value * ease(age / 0.9)).toLocaleString("en-US");
    out.push(textEv(shown, W / 2, H * 0.14, big, GOLD, a));
    if (m.label) out.push(textEv(m.label, W / 2, H * 0.14 + big * 0.72, size, WHITE, a * q));
    boxes.push({ x: W / 2, y: H * 0.16, half: Math.max(textWidth(shown, big), textWidth(m.label, size)) / 2, h: big * 1.7 });
  } else if (m.type === "steps") {
    m.items.forEach((text, i) => {
      const k = ease((age - i * 0.45) / 0.3), y = H * 0.1 + i * size * 2.2;
      if (k <= 0) return;
      if (i) out.push(shapeEv(stroke([[W * 0.1, y - size * 1.55], [W * 0.1, y - size * 0.75]], w * 0.6), GOLD, a * k, W));
      out.push(shapeEv(disc(W * 0.1, y, size * 0.55), GOLD, a * k, W), `{\\an5\\pos(${n1(W * 0.1)},${n1(y)})\\fs${Math.round(size * 0.8)}\\bord0\\shad0\\1c${INK}\\1a&H${hex(a * k)}&}${i + 1}`, textEv(text, W * 0.17 - 24 * (1 - k), y, size, WHITE, a * k, 4));
      boxes.push({ x: W * 0.17 + textWidth(text, size) / 2, y, half: textWidth(text, size) / 2, h: size * 1.2 });
    });
  }
  return { events: out.filter(Boolean), boxes };
}
// ---------------- schematic diagrams: an idea shown moving, in a panel of its own ----------------
// (they illustrate how a kind of thing works from the labels given; they are not a model of the real object)
const P2 = (cx, cy, r, ang) => [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
function gearShape(cx, cy, r, teeth, rot) {
  const depth = r * 0.17, ri = r - depth, step = (Math.PI * 2) / teeth, pts = [];
  for (let k = 0; k < teeth; k++) { const b = rot + k * step; pts.push(P2(cx, cy, ri, b - 0.29 * step), P2(cx, cy, r, b - 0.16 * step), P2(cx, cy, r, b + 0.16 * step), P2(cx, cy, ri, b + 0.29 * step)); }
  return poly(pts);
}
// the panel sits in the upper picture unless it was moved; returns its box in pixels
function panelBox(m, W, H) {
  const w = Math.round(W * 0.8), h = Math.round(W * 0.5), cx = Number.isFinite(m.x) && m.x !== null ? m.x * W : W / 2, cy = Number.isFinite(m.y) && m.y !== null ? m.y * H : H * 0.2;
  return { x: Math.round(clamp(cx - w / 2, W * 0.05, W * 0.95 - w)), y: Math.round(clamp(cy - h / 2, H * 0.05, H * 0.6 - h)), w, h };
}
function drawDiagram(g, age, a, W, H) {
  const m = g.mark, b = panelBox(m, W, H), p = ease(age / 0.4), q = ease((age - 0.25) / 0.35), size = W * 0.056, out = [], w = W * 0.008;
  const show = (i, dflt) => (g.reveal && Number.isFinite(g.reveal[i]) ? g.reveal[i] : dflt), now = (m.items || []).reduce((best, _, i) => (age >= show(i, i * 0.45) ? i : best), 0), tone = (i) => (i === now ? GOLD : WHITE);
  const item = (text, x, y, k = 1, s = size, lim = 12) => text && k > 0 && out.push(textEv(shorten(text, lim), x, y, s, WHITE, a * k));
  const rect = (x, y, rw, rh) => [[x, y], [x + rw, y], [x + rw, y + rh], [x, y + rh]];
  out.push(shapeEv(poly(rect(b.x, b.y, b.w, b.h)), INK, a * 0.8 * p, W), shapeEv(stroke([[b.x, b.y + w * 0.4], [b.x + b.w * p, b.y + w * 0.4]], w * 0.8), GOLD, a, W));
  const cx = b.x + b.w / 2, cy = b.y + b.h * 0.55, inner = b.h * 0.8;
  if (m.label) item(m.label, cx, b.y + size * 0.95, q, size * 0.85, 32);
  const t = Math.max(0, age - 0.2);
  if (m.type === "gears") {
    const n = m.items.length, radii = [1, 0.74, 0.58].slice(0, n), unitSpan = radii[0] + radii[n - 1] + radii.slice(0, n - 1).reduce((acc, k, i) => acc + (k + radii[i + 1]) * 0.915, 0), r0 = Math.min(inner * 0.34, (b.w * 0.84) / unitSpan), rs = radii.map((k) => r0 * k);
    const teeth = rs.map((r) => Math.max(7, Math.round((Math.PI * 2 * r) / (r0 * 0.4)))), mesh = rs.map((r) => r * 0.915);
    const xs = [0]; for (let i = 1; i < n; i++) xs.push(xs[i - 1] + mesh[i - 1] + mesh[i]);
    const span = xs[n - 1] + rs[0] + rs[n - 1], left = cx - span / 2 + rs[0];
    const spin = t * 1.1, start = [0]; // radians a second for the first gear; each next one turns the other way, in proportion to its teeth
    for (let i = 1; i < n; i++) { // start angles so a tooth meets a gap where two gears touch
      const frac = (((0 - start[i - 1]) * teeth[i - 1]) / (Math.PI * 2)) % 1, target = (((frac % 1) + 1) % 1) + 0.5;
      start.push(Math.PI - (Math.PI * 2 * target) / teeth[i]);
    }
    rs.forEach((r, i) => {
      const gx = left + xs[i], turn = start[i] + (i % 2 ? -1 : 1) * spin * (teeth[0] / teeth[i]), k = ease((age - show(i, i * 0.2)) / 0.35), lk = ease((age - show(i, i * 0.2) - 0.1) / 0.3);
      if (k <= 0) return;
      out.push(shapeEv(gearShape(gx, cy, r * (0.6 + 0.4 * k), teeth[i], turn), tone(i), a * 0.92 * k, W), shapeEv(disc(gx, cy, r * 0.34), INK, a * k, W), shapeEv(disc(gx, cy, r * 0.09), GOLD, a * k, W));
      item(m.items[i], gx, cy + r + size * (i % 2 ? 1.9 : 1.0), lk);
      const dir = i % 2 ? -1 : 1, sweep = arc(gx, cy, r * 1.17, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5, 12), tip = sweep[dir > 0 ? sweep.length - 1 : 0], back = sweep[dir > 0 ? sweep.length - 3 : 2], ang = Math.atan2(tip[1] - back[1], tip[0] - back[0]);
      const wing = (s2) => [tip[0] - Math.cos(ang + s2) * W * 0.022, tip[1] - Math.sin(ang + s2) * W * 0.022];
      out.push(shapeEv(stroke(sweep, w * 0.55), GOLD, a * lk, W), shapeEv(poly([tip, wing(0.55), wing(-0.55)]), GOLD, a * lk, W));
    });
  } else if (m.type === "orbit") {
    const names = m.items, ry = 0.5, R1 = Math.min(b.w * 0.36, inner * 0.7), R2 = R1 * 0.36, sun = R1 * 0.16;
    const ring = (rx, ry_, ox, oy) => stroke(arc(ox, oy, 1, 0, Math.PI * 2, 64).map(([x, y]) => [ox + (x - ox) * rx, oy + (y - oy) * ry_]), w * 0.35);
    out.push(shapeEv(ring(R1, R1 * ry, cx, cy), WHITE, a * 0.45 * q, W), shapeEv(disc(cx, cy, sun * (0.5 + 0.5 * p)), GOLD, a, W));
    const ang1 = -Math.PI / 2 + t * 0.9, pl = [cx + R1 * Math.cos(ang1), cy + R1 * ry * Math.sin(ang1)];
    out.push(shapeEv(disc(pl[0], pl[1], sun * 0.62), WHITE, a * q, W));
    const ok = (i) => ease((age - show(i, 0.25 + i * 0.4)) / 0.3);
    item(names[0], cx, cy + sun + size * 0.95, ok(0));
    if (names[1]) item(names[1], pl[0], pl[1] + (Math.sin(ang1) > 0 ? 1 : -1) * (sun * 0.62 + size * 0.95), ok(1));
    if (names[2]) {
      const ang2 = t * 3.6, mo = [pl[0] + R2 * Math.cos(ang2), pl[1] + R2 * ry * Math.sin(ang2)];
      out.push(shapeEv(ring(R2, R2 * ry, pl[0], pl[1]), WHITE, a * 0.35 * q, W), shapeEv(disc(mo[0], mo[1], sun * 0.32), GOLD, a * q, W));
      item(names[2], mo[0], mo[1] + (Math.sin(ang2) > 0 ? 1 : -1) * (sun * 0.32 + size * 0.95), ok(2));
    }
  } else if (m.type === "timeline") {
    const n = m.items.length, x0 = b.x + b.w * 0.1, x1 = b.x + b.w * 0.9, y = cy + b.h * 0.04, draw = ease(age / (0.45 * n + 0.3));
    out.push(shapeEv(stroke([[x0, y], [x0 + (x1 - x0) * draw, y]], w * 0.8), GOLD, a, W));
    m.items.forEach((text, i) => {
      const at = i / (n - 1), k = ease((age - show(i, 0.3 + 0.45 * i)) / 0.3), x = x0 + (x1 - x0) * at;
      if (k <= 0) return;
      out.push(shapeEv(disc(x, y, W * 0.018 * k * (i === now ? 1.35 : 1)), tone(i), a, W));
      item(text, clamp(x, b.x + textWidth(text, size) / 2 + size * 0.3, b.x + b.w - textWidth(text, size) / 2 - size * 0.3), y + (i % 2 ? 1 : -1) * size * 1.5, k);
    });
  }
  return { events: out.filter(Boolean), boxes: [{ x: b.x + b.w / 2, y: b.y + b.h / 2, half: b.w / 2, h: b.h }] };
}
// the magnified window sits in the upper corner away from its target
const magnifyWindow = (tx, ty, W, H) => { const side = Math.round(W * 0.4); return { side, x: Math.round(tx < W / 2 ? W * 0.94 - side : W * 0.06), y: Math.round(ty > H * 0.4 ? H * 0.1 : H * 0.42) }; };

const stamp = (s) => { const cs = Math.max(0, Math.floor(s * 100 + 1e-6)); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, "0")}:${String(Math.floor(cs / 100) % 60).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`; };
const line = (from, to, layer, text) => `Dialogue: ${layer},${stamp(from)},${stamp(to)},Base,,0,0,0,,${text}`;

// a caption slides up into its one place; its key word is gold. One event per line, so lines sit close together.
function captionEvents(captions, W, H, wrap) {
  const step = Math.round(W * 0.068 * 1.2), x = Math.round(W / 2), rise = Math.round(H * 0.012);
  return captions.flatMap((c) => {
    let lit = false;
    const lines = wrap(clean(c.text, 120));
    return lines.map((l, k) => {
      const text = l.split(" ").map((w) => {
        if (lit || !c.accent || !w.toLowerCase().includes(c.accent)) return w;
        lit = true;
        return `{\\1c${GOLD}}${w}{\\1c${WHITE}}`;
      }).join(" ");
      const y = Math.round(H * 0.8) - (lines.length - 1 - k) * step;
      return line(c.start, c.end, 2, `{\\an2\\move(${x},${y + rise},${x},${y},0,140)\\fad(100,60)}${text}`);
    });
  });
}

// One soft shade under the caption area for the whole scene, the same in every shot: the captions keep one place and
// one look whatever the picture holds. (Strips of rising opacity; libass has no gradient.)
function scrimEvents(W, H, from, to, strips = 16) {
  const top = Math.round(H * 0.6), h = H - top;
  return Array.from({ length: strips }, (_, i) => {
    const y0 = top + Math.round((h * i) / strips), y1 = top + Math.round((h * (i + 1)) / strips), alpha = 0.55 * Math.pow((i + 1) / strips, 1.7);
    return line(from, to, 0, `{\\an7\\pos(0,0)\\bord0\\shad0\\1c&H000000&\\1a&H${hex(alpha)}&\\p1}m 0 ${y0} l ${W} ${y0} l ${W} ${y1} l 0 ${y1}`);
  });
}

// every frame of every graphic that is drawn, with the camera of that frame; unchanged frames are joined
function graphicEvents(shots, times, plan, W, H, fps, slow = 1) {
  const events = [], boxes = [];
  let count = 0;
  for (const g of plan) {
    if (g.status !== "drawn") continue;
    const s = shots[g.k], t = times[g.k], index = g.mark.type === "number" ? ++count : 0;
    const from = Math.round(g.start * fps), to = Math.max(from + 1, Math.round(g.end * fps));
    let held = null, since = from, seen = [];
    const flush = (f) => { if (held) held.forEach((e, layer) => events.push(line(since / fps, f / fps, 3 + layer, e))); };
    for (let f = from; f < to; f++) {
      const now = f / fps, age = now - g.start, a = Math.min(1, (age + 1 / fps) / 0.15, Math.max(0, (g.end - now) / 0.2));
      const c = camera(s, shots[0], clamp((now - t.start) / Math.max(0.1, t.end - t.start), 0, 1));
      const m = g.mark, [du, dv] = offsetAt(g.path, now / slow), n = TYPES[m.type].points;
      const pts = n === 0 ? [] : [onScreen(m.x + du, m.y + dv, c), ...(n === 2 ? [onScreen(m.x2 + du, m.y2 + dv, c)] : [])];
      const d = drawMark(g, pts, age, a, W, H, index);
      if (!held || d.events.join() !== held.join()) { flush(f); held = d.events; since = f; }
      if (d.boxes.length > seen.length) seen = d.boxes;
    }
    flush(to);
    for (const b of seen) boxes.push({ shot: g.shot, type: g.type, start: g.start, end: g.end, left: (b.x - b.half) / W, right: (b.x + b.half) / W, top: (b.y - b.h / 2) / H, bottom: (b.y + b.h / 2) / H });
  }
  return { events, boxes };
}

// the subtitle file of one scene: captions and graphics, drawn by libass
function script(W, H, events) {
  const size = Math.round(W * 0.068);
  return ["[Script Info]", "ScriptType: v4.00+", `PlayResX: ${W}`, `PlayResY: ${H}`, "WrapStyle: 2", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]", "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // libass sizes a font by its line height: 1.5x gives the same letters as drawtext at `size`
    `Style: Base,Anton,${Math.round(size * 1.45)},&H00FFFFFF,&H00FFFFFF,&H26000000,&H80000000,0,0,0,0,100,100,0,0,1,${Math.round(size * 0.1)},${Math.round(size * 0.06)},5,0,0,0,1`, "",
    "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text", ...events, ""].join("\n");
}
// text sizes above are given as cap sizes; libass wants line heights
const scaled = (events) => events.map((e) => e.replace(/\\fs(\d+)/g, (_, n) => `\\fs${Math.round(n * 1.45)}`));

// the magnified windows, as ffmpeg steps between the camera and the subtitles: returns { chain } or ""
function magnifyFilter(shots, times, plan, W, H, slow = 1) {
  const wins = plan.filter((g) => g.status === "drawn" && g.type === "magnify");
  if (!wins.length) return null;
  return (input, output) => {
    let at = input;
    return wins.map((g, i) => {
      const t = times[g.k], c = camera(shots[g.k], shots[0], clamp(((g.start + g.end) / 2 - t.start) / Math.max(0.1, t.end - t.start), 0, 1));
      const [du, dv] = offsetAt(g.path, (g.start + g.end) / 2 / slow), [u, v] = onScreen(g.mark.x + du, g.mark.y + dv, c), win = magnifyWindow(u * W, v * H, W, H), src = Math.round(W * 0.16);
      const x = Math.round(clamp(u * W - src / 2, 0, W - src)), y = Math.round(clamp(v * H - src / 2, 0, H - src)), next = i === wins.length - 1 ? output : `mg${i}`;
      const step = `[${at}]split[mga${i}][mgb${i}];[mgb${i}]crop=${src}:${src}:${x}:${y},scale=${win.side}:${win.side}:flags=lanczos[mgc${i}];[mga${i}][mgc${i}]overlay=${win.x}:${win.y}:enable='between(t,${g.start},${g.end})'[${next}]`;
      at = next;
      return step;
    }).join(";");
  };
}

// ---------------- looking at the generated clips (free) ----------------
function frames(FFMPEG, file, args, bytes, before = []) {
  return new Promise((resolve) => {
    const chunks = [];
    const p = spawn(FFMPEG, ["-nostdin", "-v", "error", ...before, "-i", file, ...args, "-pix_fmt", "gray", "-f", "rawvideo", "-"], { windowsHide: true });
    p.stdout.on("data", (d) => chunks.push(d));
    p.on("error", () => resolve([]));
    p.on("close", () => { const all = Buffer.concat(chunks), out = []; for (let i = 0; i + bytes <= all.length; i += bytes) out.push(all.subarray(i, i + bytes)); resolve(out); });
  });
}
const changed = (a, b, from, to, by) => { let n = 0; for (let i = from; i < to; i++) if (Math.abs(a[i] - b[i]) > by) n++; return n / Math.max(1, to - from); };
// how much of the upper part of the picture (mostly background) changes from moment to moment, 0..1
async function backgroundMotion(FFMPEG, file) {
  const f = await frames(FFMPEG, file, ["-vf", "fps=3,scale=36:64"], 36 * 64);
  if (f.length < 2) return null;
  let all = 0;
  for (let i = 1; i < f.length; i++) all += changed(f[i - 1], f[i], 0, 36 * 28, 4);
  return +(all / (f.length - 1)).toFixed(4);
}
// Follows the patch of picture under a place through the clip, so a graphic stays on its object when the video model
// drifts the camera or the object. u, v = the place put on the clip's frame at `ref` seconds. Returns the offsets over
// time (in picture widths / heights), whether it was lost, and how far it went. Small movements only: this is patch
// matching, not object recognition.
const TW = 270, TH = 480, HALF = 16, REACH = 10, RATE = 10, LOST = 26, PLAIN = 5;
function follow(f, u, v, ref) {
  const r = clamp(Math.round((Number(ref) || 0) * RATE), 0, f.length - 1);
  const cx = clamp(Math.round(u * TW), HALF, TW - HALF), cy = clamp(Math.round(v * TH), HALF, TH - HALF);
  const patch = [];
  for (let y = -HALF; y < HALF; y += 2) for (let x = -HALF; x < HALF; x += 2) patch.push([x, y, f[r][(cy + y) * TW + cx + x]]);
  const mean = patch.reduce((a, p) => a + p[2], 0) / patch.length;
  const flat = patch.reduce((a, p) => a + Math.abs(p[2] - mean), 0) / patch.length < PLAIN; // nothing to hold on to
  const at = new Array(f.length).fill(null);
  at[r] = [0, 0];
  let lost = null;
  for (const dir of [1, -1]) {
    let px = 0, py = 0, gone = false;
    for (let i = r + dir; i >= 0 && i < f.length; i += dir) {
      if (!flat && !gone) {
        let best = Infinity, bx = px, by = py, raw = Infinity;
        for (let dy = -REACH; dy <= REACH; dy++) for (let dx = -REACH; dx <= REACH; dx++) {
          const ox = px + dx, oy = py + dy;
          if (cx + ox - HALF < 0 || cx + ox + HALF > TW || cy + oy - HALF < 0 || cy + oy + HALF > TH) continue;
          let sum = 0;
          for (const [x, y, val] of patch) sum += Math.abs(f[i][(cy + oy + y) * TW + cx + ox + x] - val);
          const cost = sum / patch.length + 0.12 * Math.hypot(dx, dy);
          if (cost < best) { best = cost; raw = sum / patch.length; bx = ox; by = oy; }
        }
        if (raw > LOST) { gone = true; if (lost === null || i / RATE < lost) lost = i / RATE; } else { px = bx; py = by; }
      }
      at[i] = [px, py];
    }
  }
  // evened over three samples, so a graphic never jitters
  const path = at.map((_, i) => { const near = [at[i - 1], at[i], at[i + 1]].filter(Boolean); return [near.reduce((a, p) => a + p[0], 0) / near.length / TW, near.reduce((a, p) => a + p[1], 0) / near.length / TH]; });
  return { path, lost, flat };
}
const offsetAt = (path, t) => {
  if (!path || !path.length) return [0, 0];
  const x = clamp(t * RATE, 0, path.length - 1), i = Math.floor(x), j = Math.min(path.length - 1, i + 1);
  return [path[i][0] + (path[j][0] - path[i][0]) * (x - i), path[i][1] + (path[j][1] - path[i][1]) * (x - i)];
};
// follows every placed graphic of a scene in its raw clip; plan entries get .path, .drift and .lost
async function track(FFMPEG, file, plan, slow = 1) {
  const todo = plan.filter((g) => g.status === "drawn" && TYPES[g.type].points);
  if (!todo.length) return;
  const f = await frames(FFMPEG, file, ["-vf", `fps=${RATE},scale=${TW}:${TH}`], TW * TH);
  if (f.length < 2) return;
  for (const g of todo) {
    const from = g.start / slow, to = g.end / slow, m = g.mark, ref = Number(m.at) || 0, one = follow(f, m.x, m.y, ref);
    g.path = one.path; // (two-point graphics move with their first place)
    const seen = [from, (from + to) / 2, to].map((t) => offsetAt(one.path, t)), still = offsetAt(one.path, ref);
    g.drift = +Math.max(...seen.map(([a, b]) => Math.hypot(a - still[0], b - still[1]))).toFixed(3);
    g.lost = one.lost !== null && one.lost >= from - 0.2 && one.lost <= to;
    g.plain = one.flat;
  }
}

// ---------------- warnings only ----------------
const STILL_BACKGROUND = 0.012, BIG_DRIFT = 0.1;
// What moves in each shot, from the finished timeline: the camera (planned move or the edit's slow drift), a graphic that animates,
// the character's planned action. A shot with none of them is a still picture with a caption on it.
function motionAudit(tl) {
  return (tl.shots || []).map((s, i, all) => {
    const cam = (tl.camera || []).find((c) => c.shot === s.id) || {}, gs = (tl.graphics || []).filter((g) => g.shot === s.id && g.status === "drawn");
    const acts = (tl.actions || []).filter((a) => a.shot === s.id), prev = all[i - 1];
    const moves = [cam.move && cam.move !== "static" ? `camera ${cam.move}${cam.drifted ? " (drift)" : ""}` : null, ...gs.map((g) => `${g.type}${TYPES[g.type] && TYPES[g.type].diagram ? " (animated)" : ""}`), acts.length ? "character action" : null].filter(Boolean);
    const same = prev && prev.world === s.world && prev.framing === s.framing && prev.focus === s.focus && JSON.stringify(prev.cast) === JSON.stringify(s.cast);
    return { shot: s.id, from: s.start, to: s.end, seconds: +(s.end - s.start).toFixed(2), framing: s.framing, moves, still: !moves.length && s.end - s.start >= 2, sameAsPrevious: !!same };
  });
}
// tl.graphics = every planned mark with what happened to it; tl.motion = background movement per clip
function check(tl) {
  const out = [], warn = (area, from, to, text, change) => out.push({ area, from, to, text, change });
  const g = tl.graphics || [], waiting = g.filter((x) => x.status === "needs placing");
  if (waiting.length) warn("graphics", waiting[0].start, waiting[waiting.length - 1].end, `${waiting.length} graphic(s) point at something and have no place on the picture yet, so they are not in the film.`, "Place them under Graphics and stitch again (no new video).");
  for (const x of g) {
    const name = `${TYPES[x.type].label}${x.label ? ` "${x.label}"` : ""}`;
    if (x.status === "outside this framing" || x.status === "its word is no longer said") warn("graphics", x.start ?? 0, x.end ?? 0, `${name} in ${x.shot} is not drawn: ${x.status}.`, "Place it again, or change its shot.");
    if (x.status !== "drawn") continue;
    if (TYPES[x.type].diagram && x.end - x.start >= 0.9 && x.end - x.start < 1.8) warn("timing", x.start, x.end, `${name} is on screen only ${(x.end - x.start).toFixed(1)} s, a short time to follow a diagram.`, "Tie it to an earlier word, or give the shot more of the line.");
    if (x.end - x.start < 0.9) warn("timing", x.start, x.end, `${name} is on screen for only ${(x.end - x.start).toFixed(1)} s.`, "Tie it to an earlier word of the line.");
    if (x.lost) warn("graphics", x.start, x.end, `The picture under ${name} changed too much to be followed, so it may stop pointing at the right thing.`, "Check it; place it at the moment it appears, or tie it to a quieter word.");
    else if (x.drift > BIG_DRIFT) warn("graphics", x.start, x.end, `${name} had to follow a large movement.`, "Check it stays on its object.");
    if (x.modelCamera) warn("graphics", x.start, x.end, `${name} sits on a shot whose camera the video model moves.`, "Use a still camera for shots with graphics.");
  }
  for (const r of motionAudit(tl)) {
    if (r.still) warn("motion", r.from, r.to, `${r.shot} stays a still picture for ${r.seconds} s: no camera move, animated graphic or character action.`, "Give it a camera move or a graphic tied to its line.");
    if (r.sameAsPrevious) warn("composition", r.from, r.to, `${r.shot} repeats the composition of the shot before it.`, "Change its framing or the side the subject sits on.");
  }
  const boxes = tl.boxes || [];
  boxes.forEach((b, i) => {
    if (b.bottom > 0.64 && tl.captions.some((c) => c.start < b.end && c.end > b.start)) warn("captions", b.start, b.end, `A ${TYPES[b.type].label.toLowerCase()} in ${b.shot} reaches into the caption area.`, "Place its target higher.");
    if (boxes.slice(i + 1).some((c) => c.start < b.end && c.end > b.start && c.left < b.right && c.right > b.left && c.top < b.bottom && c.bottom > b.top && c.type !== b.type)) warn("graphics", b.start, b.end, `Two pieces of text overlap in ${b.shot}.`, "Move one target, or remove one graphic.");
  });
  for (const m of tl.motion || []) if (m.share !== null && m.share < STILL_BACKGROUND) warn("background", m.start, m.end, `The background of clip ${m.clip} hardly moves.`, "Remake it only if it really looks frozen; its prompt asks for the movement.");
  return out;
}

module.exports = { TYPES, DIAGRAMS, DIRECTIONS, scrimEvents, MAX_CROP, MOVE_ZOOM, direction, saidAt, mark, placed, planMarks, suggest, crop, camera, onScreen, schedule, stroke, captionEvents, graphicEvents, script, scaled, magnifyFilter, backgroundMotion, follow, offsetAt, track, check, motionAudit };
