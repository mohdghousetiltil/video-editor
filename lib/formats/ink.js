"use strict";
// Ink Motion: short vertical stickman films drawn entirely in code. A skeleton with two-bone limbs is posed
// frame by frame by a small scene (a comfort zone that melts, two mindsets against one wall, a ladder with a
// slip), rasterised from SVG and encoded with FFmpeg, with sound effects synthesised locally. No image or
// video model is used, so a film costs nothing; only the optional planner (one text call) does.
const { text } = require("./ink-font");

const W = 1080, H = 1920, FPS = 30;
const TEMPLATES = ["comfort", "wall", "climb"];
const ACCENTS = { gold: "#f5b800", blue: "#2f8cff", red: "#ff3b4a", green: "#18c98a", orange: "#ff7a1a", cyan: "#27d3e6", purple: "#9a6bff" };

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, u) => a + (b - a) * u;
const smooth = (u) => { u = clamp(u); return u * u * (3 - 2 * u); };
const easeIn = (u) => clamp(u) ** 2;
const easeOut = (u) => 1 - (1 - clamp(u)) ** 2;
const seg = (t, a, b) => clamp((t - a) / (b - a)); // 0..1 across [a, b]
const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }; // a repeatable "random"
const f1 = (n) => (Math.round(n * 10) / 10).toString();

// ---------- the skeleton ----------
const LT = 150, LA = 78, LB = 78, LH = 92, LS = 92, HEAD = 36;
function ik(rx, ry, tx, ty, l1, l2, bend) {
  let dx = tx - rx, dy = ty - ry, d = Math.hypot(dx, dy) || 1e-6;
  const dd = Math.min(d, l1 + l2 - 0.5), base = Math.atan2(dy, dx);
  const a = Math.acos(clamp((l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd), -1, 1));
  const mx = rx + l1 * Math.cos(base + bend * a), my = ry + l1 * Math.sin(base + bend * a);
  return { mid: [mx, my], end: [rx + (dx / d) * dd, ry + (dy / d) * dd] };
}
// p: hip [x, y], dir (+1 faces right), lean (radians, forward positive), tilt (head), hands [[x,y],[x,y]], feet [[x,y],[x,y]]
function figure(p, color, glow) {
  const [hx, hy] = p.hip, dir = p.dir || 1, lean = p.lean || 0, tilt = p.tilt || 0;
  const sx = hx + dir * Math.sin(lean) * LT, sy = hy - Math.cos(lean) * LT;
  const hx2 = sx + dir * Math.sin(lean + tilt) * (HEAD + 12), hy2 = sy - Math.cos(lean + tilt) * (HEAD + 12);
  const limbs = [];
  const feet = p.feet || [[hx - dir * 18, hy + 170], [hx + dir * 18, hy + 170]];
  const hands = p.hands || [[sx + dir * 20, sy + 140], [sx - dir * 10, sy + 140]];
  feet.forEach((f) => { const r = ik(hx, hy, f[0], f[1], LH, LS, -dir); limbs.push([[hx, hy], r.mid, r.end]); });
  hands.forEach((h) => { const r = ik(sx, sy, h[0], h[1], LA, LB, dir); limbs.push([[sx, sy], r.mid, r.end]); });
  const pts = (l) => l.map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" ");
  const body = `<polyline points="${pts([[hx, hy], [sx, sy]])}"/>` + limbs.map((l) => `<polyline points="${pts(l)}"/>`).join("");
  const head = `<circle cx="${hx2.toFixed(1)}" cy="${hy2.toFixed(1)}" r="${HEAD}" fill="#0b0b0e"/>`;
  const stroke = (c, w, op = 1) => `<g fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}">${body}<circle cx="${hx2.toFixed(1)}" cy="${hy2.toFixed(1)}" r="${HEAD}"/></g>`;
  const shadow = p.floor != null ? `<ellipse cx="${hx.toFixed(1)}" cy="${(p.floor + 6).toFixed(1)}" rx="${(95 - clamp((p.floor - Math.max(...feet.map((f) => f[1]))) / 8, 0, 60)).toFixed(0)}" ry="13" fill="#000" opacity="0.5"/>` : "";
  return { svg: `${shadow}${stroke(glow, 34, 0.14)}${stroke(glow, 24, 0.28)}${head}${stroke(color, 15)}`, hand: p.hands, head: [hx2, hy2], shoulder: [sx, sy], body, shadow };
}
// feet for a walk at hip x, `phase` cycles, stride length; the ground is at `floor`
function walkFeet(hx, floor, dir, phase, stride, lift = 38) {
  return [0, 0.5].map((o) => { const ph = phase + o, s = Math.sin(ph * 2 * Math.PI), c = Math.cos(ph * 2 * Math.PI); return [hx + dir * stride * s, floor - Math.max(0, c) * lift]; });
}

// ---------- the sets ----------
function backdrop(accent, t) {
  return `<defs>
    <filter id="blur6" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7"/></filter>
    <filter id="blur18" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="22"/></filter>
    <radialGradient id="spot" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="${accent}" stop-opacity="0.2"/><stop offset="0.55" stop-color="#16161c" stop-opacity="0.6"/><stop offset="1" stop-color="#050507" stop-opacity="1"/></radialGradient>
    <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.12"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="#070709"/><rect width="${W}" height="${H}" fill="url(#spot)"/>
  <polygon points="${W / 2 - 80},0 ${W / 2 + 80},0 ${W / 2 + 520},${H * 0.8} ${W / 2 - 520},${H * 0.8}" fill="url(#beam)" opacity="${(0.55 + 0.05 * Math.sin(t * 1.3)).toFixed(2)}"/>`;
}
function hud(title, accent, label, value, t, dur) {
  const fade = Math.min(1, t / 0.6);
  let s = `<defs><linearGradient id="topfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050507" stop-opacity="0.92"/><stop offset="1" stop-color="#050507" stop-opacity="0"/></linearGradient></defs><rect width="${W}" height="380" fill="url(#topfade)"/>` + text(title, W / 2, 150, 15, "#ffffff", { anchor: "middle", opacity: fade });
  s += `<rect x="${W / 2 - 60}" y="236" width="120" height="6" rx="3" fill="${accent}" opacity="${fade}"/>`;
  if (label) s += text(label, 90, 300, 8, accent, { opacity: fade * 0.95 });
  if (value != null) s += text(String(value), W - 90, 280, 20, "#ffffff", { anchor: "end", opacity: fade });
  return s;
}
function endCard(lines, accent, t, from, dur) {
  const u = seg(t, from, from + 0.6); if (u <= 0) return "";
  const lineH = 128, y0 = 1560 - ((lines.length - 1) * lineH) / 2;
  return `<rect x="0" y="${y0 - 90}" width="${W}" height="${lines.length * lineH + 70}" fill="#050507" opacity="${(0.72 * u).toFixed(2)}"/>` +
    lines.map((l, i) => text(l, W / 2, y0 + i * lineH, i === 0 ? 13 : 11, i === 0 ? "#ffffff" : accent, { anchor: "middle", opacity: smooth(seg(t, from + i * 0.7, from + i * 0.7 + 0.5)) })).join("");
}
function particles(list, t, color) {
  return list.map((q) => {
    const a = t - q.t0; if (a < 0 || a > q.life) return "";
    const x = q.x + q.vx * a, y = q.y + q.vy * a + 0.5 * 1400 * a * a, o = 1 - a / q.life;
    return `<rect x="${(x - q.s / 2).toFixed(1)}" y="${(y - q.s / 2).toFixed(1)}" width="${q.s}" height="${q.s}" fill="${q.c || color}" opacity="${o.toFixed(2)}" transform="rotate(${(q.rot * a * 6).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }).join("");
}
function burst(t0, x, y, n, seed, spread = 1) {
  return Array.from({ length: n }, (_, i) => ({ t0, x, y, vx: (60 + rnd(seed + i) * 240) * spread, vy: -140 - rnd(seed + i + 50) * 360, s: 8 + Math.floor(rnd(seed + i + 9) * 12), life: 0.55 + rnd(seed + i + 3) * 0.5, rot: rnd(seed + i + 7) * 20 - 10 }));
}

// ---------- scene 1: the comfort zone that melts ----------
function comfort(P) {
  const D = 22, cx = 330, floorY = 1060, shoreX = 790, shoreTop = 1170;
  const wAt = (t) => 540 - 330 * smooth(t / 16) - 210 * smooth(seg(t, 18, 21.5));
  const edge = (t) => cx + wAt(t) / 2;
  const events = [{ t: 0.1, type: "drone" }, { t: 10.2, type: "splash" }, { t: 11.2, type: "gasp" }, { t: 14.55, type: "whoosh" }, { t: 15.6, type: "land" }, { t: 16.9, type: "scrape" }, { t: 19.2, type: "ding" }];
  for (let i = 0; i < 6; i++) events.push({ t: 12.2 + i * 0.26, type: "step" });
  const dots = [];
  function frame(t) {
    const acc = P.accent, w = wAt(t), pct = Math.round((w / 540) * 100);
    let s = "";
    // water
    s += `<rect x="0" y="${floorY + 20}" width="${W}" height="${H - floorY - 20}" fill="#0a1a2b"/>`;
    for (let k = 0; k < 7; k++) { const y = floorY + 50 + k * 70 + Math.sin(t * 1.4 + k) * 6; s += `<path d="M0 ${y.toFixed(1)} Q 135 ${(y - 14 + Math.sin(t * 2 + k) * 4).toFixed(1)} 270 ${y.toFixed(1)} T 540 ${y.toFixed(1)} T 810 ${y.toFixed(1)} T 1080 ${y.toFixed(1)}" fill="none" stroke="#3f7fb8" stroke-width="3" opacity="${(0.55 - k * 0.06).toFixed(2)}"/>`; }
    // the far shore
    s += `<polygon points="${shoreX},${shoreTop} ${W},${shoreTop} ${W},${floorY + 40} ${shoreX - 30},${floorY + 40}" fill="#23232b" stroke="#4a4a58" stroke-width="5"/>`;
    for (let k = 0; k < 5; k++) s += `<polygon points="${shoreX + 40 + k * 55},${shoreTop} ${shoreX + 70 + k * 55},${shoreTop - 26} ${shoreX + 98 + k * 55},${shoreTop}" fill="#2c2c36"/>`;
    // the floe
    const top = floorY - 6, bottom = floorY + 60 + (w / 540) * 20;
    s += `<polygon points="${cx - w / 2},${top} ${cx + w / 2},${top} ${cx + w / 2 - 26},${bottom} ${cx - w / 2 + 26},${bottom}" fill="#bfe3f5" stroke="#eaf8ff" stroke-width="5" opacity="0.92"/>`;
    s += `<polygon points="${cx - w / 2 + 26},${bottom - 6} ${cx + w / 2 - 26},${bottom - 6} ${cx + w / 2 - 40},${bottom + 26} ${cx - w / 2 + 40},${bottom + 26}" fill="#6fb2d4" opacity="0.55"/>`;
    // the cushion
    const cushX = cx - 10;
    if (t < 19.5) s += `<rect x="${cushX - 120}" y="${top - 26}" width="240" height="30" rx="15" fill="${acc}" opacity="0.9"/><rect x="${cushX - 120}" y="${top - 26}" width="240" height="8" rx="4" fill="#fff" opacity="0.25"/>`;
    // the stickman
    let p = { dir: 1, floor: floorY - 6 };
    const fy = floorY - 6;
    if (t < 10.4) { // asleep on the cushion, knees up, hands behind the head
      const br = Math.sin(t * 1.8) * 3;
      p = { dir: 1, hip: [cushX - 60, top - 26 - 22 + br], lean: 1.45, tilt: -0.25, feet: [[cushX - 150, top - 26], [cushX - 105, top - 26 - 70]], hands: [[cushX + 82, top - 26 - 36], [cushX + 100, top - 26 - 22]], floor: top - 26 };
      for (let k = 0; k < 3; k++) { const a = (t * 0.6 + k / 3) % 1; s += text("Z", cushX + 140 + a * 70, top - 120 - a * 150, 9 + k * 3, "#ffffff", { opacity: (1 - a) * 0.7 }); }
    } else if (t < 12.0) { // wakes and sits up
      const u = smooth(seg(t, 10.4, 11.6));
      p = { dir: 1, hip: [cushX - 60 + 30 * u, top - 26 - 22 - 50 * u], lean: lerp(1.45, 0.12, u), tilt: Math.sin(t * 9) * 0.06, feet: [[cushX - 150 + 90 * u, top - 26], [cushX - 105 + 150 * u, top - 26]], hands: [[cushX - 20 + 60 * u, top - 26 - 20], [cushX + 40 + 20 * u, top - 26 - 12]], floor: top - 26 };
      if (t > 10.3 && t < 11.0) s += `<ellipse cx="${cushX}" cy="${top + 10}" rx="${(60 + (t - 10.3) * 260).toFixed(0)}" ry="10" fill="none" stroke="#9fdcff" stroke-width="4" opacity="${(1 - (t - 10.3) / 0.7).toFixed(2)}"/>`;
    } else if (t < 13.4) { // walks to the edge
      const u = seg(t, 12.0, 13.4), x = lerp(cushX + 20, edge(t) - 70, easeOut(u) * 0.6 + u * 0.4), ph = (t - 12) * 1.9;
      p = { dir: 1, hip: [x, fy - 172 + Math.abs(Math.sin(ph * Math.PI)) * 5], lean: 0.12, tilt: -0.1, feet: walkFeet(x, fy, 1, ph, 30), hands: [[x + 40 + Math.sin(ph * 6.28) * 30, fy - 150], [x + 10 - Math.sin(ph * 6.28) * 30, fy - 140]], floor: fy };
    } else if (t < 14.6) { // looks at the gap, crouches, arms back
      const u = smooth(seg(t, 13.4, 14.5)), x = edge(t) - 70 + 34 * u * 0.4;
      p = { dir: 1, hip: [x, fy - 172 + 58 * u], lean: 0.12 + 0.48 * u, tilt: -0.2 + 0.2 * u, feet: [[x + 36, fy], [x - 24, fy]], hands: [[x - 80 * u, fy - 120 + 10 * u], [x - 60 * u, fy - 110]], floor: fy };
      if (t < 14.0) p.tilt = -0.25 - Math.sin((t - 13.4) * 8) * 0.12; // a nervous glance
    } else if (t < 15.6) { // the jump
      const u = seg(t, 14.6, 15.6), x0 = edge(14.6) - 46, x1 = shoreX + 36, x = lerp(x0, x1, u), arc = 4 * 270 * u * (1 - u);
      const hipY = fy - 172 + 58 * (1 - easeOut(seg(u, 0, 0.18))) - arc - (u > 0.85 ? -40 * seg(u, 0.85, 1) : 0);
      p = { dir: 1, hip: [x, hipY], lean: 0.3 - 0.2 * Math.sin(u * 3.14), tilt: 0, feet: [[x + 10, hipY + 120 - 50 * Math.sin(u * 3.14)], [x - 28, hipY + 110 - 40 * Math.sin(u * 3.14)]], hands: [[x + 120, hipY - 190], [x + 90, hipY - 200]], floor: shoreTop };
      if (u < 0.18) { p.feet = [[x + 36, fy], [x - 24, fy]]; p.hands = [[x + 60, fy - 200], [x + 40, fy - 210]]; }
    } else { // lands on the edge, windmills, steps clear, turns to the floe, shoulders drop
      const u = seg(t, 15.6, 17.6), x = shoreX + 36 + 50 * smooth(seg(t, 16.2, 18.0));
      const wob = Math.sin(u * 14) * (1 - u) * 0.35, fyL = shoreTop;
      const ang = u < 0.7 ? t * 14 : 0;
      p = { dir: 1, hip: [x, fyL - 172 + 50 * (1 - smooth(seg(t, 15.6, 16.0))) + 0], lean: 0.25 * (1 - u) - wob * 0.3, tilt: 0, feet: [[x + 20, fyL], [x - 30, fyL]], hands: u < 0.7 ? [[x + Math.cos(ang) * 110, fyL - 270 + Math.sin(ang) * 100], [x - Math.cos(ang) * 110, fyL - 270 - Math.sin(ang) * 100]] : [[x + 30, fyL - 130], [x + 8, fyL - 120]], floor: fyL };
      if (t > 18.4) { p.dir = -1; p.lean = 0.05; p.hands = [[x - 24, fyL - 120], [x - 4, fyL - 120]]; p.tilt = 0.1; }
      if (t > 15.6 && t < 16.0) s += particles(burst(15.6, x, shoreTop, 8, 40, 0.8), t, "#8a8a98");
    }
    const fig = figure(p, "#ffffff", acc);
    s += fig.svg;
    s = backdrop(acc, t) + s;
    s += hud(P.title, acc, "FLOE", pct + "%", t, D);
    s += endCard(P.ending, acc, t, 18.6, D);
    return s;
  }
  return { duration: D, events, frame };
}

// ---------- scene 2: two mindsets, one wall each ----------
function wallSet(kind, win) {
  const hits = []; // {t, dmg, T}
  if (kind === "burst") {
    let t = 1.0;
    for (let k = 0; k < 6; k++) { const T = 0.8 + 0.24 * k; hits.push({ t: t + T * 0.74, dmg: Math.max(3, 11 - k * 1.1), T, start: t }); t += T; }
    if (!win) { hits.push({ t: 16.4 + 0.74 * 1.9, dmg: 2.2, T: 1.9, start: 16.4 }); }
  } else {
    const n = 12, step = 1.45;
    for (let k = 0; k < n; k++) hits.push({ t: 1.2 + k * step + step * 0.74, dmg: 100 / n, T: step, start: 1.2 + k * step });
  }
  return hits;
}
function wall(P) {
  const D = 22, panels = [{ y0: 290, kind: "burst", label: P.mindsets[0], color: ACCENTS.red }, { y0: 900, kind: "steady", label: P.mindsets[1], color: ACCENTS.blue }];
  const sets = [wallSet("burst", false), wallSet("steady", true)];
  const hpAt = (i, t) => 100 - sets[i].filter((h) => h.t <= t).reduce((a, h) => a + h.dmg, 0);
  const breakT = sets[1].length ? sets[1][sets[1].length - 1].t : 20;
  const events = [{ t: 0.1, type: "drone" }, { t: breakT, type: "collapse" }, { t: breakT + 1.3, type: "ding" }];
  sets.forEach((hs, i) => hs.forEach((h) => { events.push({ t: h.start + h.T * 0.45, type: "whoosh" }); events.push({ t: h.t, type: "hit" }); }));
  const debris = [[], []];
  sets.forEach((hs, i) => hs.forEach((h, k) => debris[i].push(...burst(h.t, 585, panels[i].y0 + 530 - 150, 7, i * 100 + k * 11))));
  const theta = (u) => { // 0..1 of one swing: wind up, hold, strike, recover (radians; -150deg is back over the head)
    const back = -2.62, front = -0.1;
    if (u < 0.5) return lerp(front, back, easeOut(u / 0.5));
    if (u < 0.62) return back + Math.sin(u * 90) * 0.03;
    if (u < 0.74) return lerp(back, front + 0.05, easeIn((u - 0.62) / 0.12));
    return lerp(front + 0.05, front, smooth((u - 0.74) / 0.26));
  };
  function panel(i, t) {
    const pn = panels[i], hs = sets[i], fl = pn.y0 + 530, hp = Math.max(0, hpAt(i, t));
    let s = `<g>`;
    s += `<rect x="0" y="${fl}" width="${W}" height="${i ? 12 : 12}" fill="#1b1b22"/><line x1="0" y1="${fl}" x2="${W}" y2="${fl}" stroke="#44444f" stroke-width="4"/>`;
    // the wall: bricks that crack as it takes damage, then fall
    const last = hs[hs.length - 1], broken = hp <= 0.01 && i === 1, since = broken ? t - breakT : 0;
    const shake = hs.reduce((a, h) => a + (t > h.t && t < h.t + 0.25 ? Math.sin((t - h.t) * 70) * 6 * (1 - (t - h.t) / 0.25) : 0), 0);
    const wx = 585, ww = 120, wh = 330, bh = 55;
    if (!broken) {
      s += `<g transform="translate(${(shake).toFixed(1)} 0)"><rect x="${wx}" y="${fl - wh}" width="${ww}" height="${wh}" fill="#2a2a33" stroke="#585868" stroke-width="5"/>`;
      for (let r = 1; r < 6; r++) s += `<line x1="${wx}" y1="${fl - wh + r * bh}" x2="${wx + ww}" y2="${fl - wh + r * bh}" stroke="#3b3b47" stroke-width="3"/>`;
      const dmg = (100 - hp) / 100;
      for (let c = 0; c < Math.floor(dmg * 9); c++) { const y = fl - wh + 20 + rnd(i * 9 + c) * (wh - 40), x = wx + 8 + rnd(i * 9 + c + 4) * (ww - 30); s += `<polyline points="${f1(x)},${f1(y)} ${f1(x + 14)},${f1(y + 16)} ${f1(x + 5)},${f1(y + 30)} ${f1(x + 22)},${f1(y + 48)}" fill="none" stroke="${pn.color}" stroke-width="3.5" opacity="0.85"/>`; }
      s += `</g>`;
    } else {
      for (let b = 0; b < 12; b++) { const r = Math.floor(b / 2), c = b % 2, bx = wx + c * 60, by = fl - wh + r * bh; const a = since, vx = (rnd(b + 3) * 280 + 40), vy = -rnd(b + 8) * 340, x = bx + vx * a, y = Math.min(fl - bh, by + vy * a + 0.5 * 1500 * a * a); const rest = y >= fl - bh - 1; s += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="58" height="${bh - 2}" fill="#2a2a33" stroke="#585868" stroke-width="4" transform="rotate(${(rest ? 0 : a * 90 * (rnd(b) - 0.5) * 6).toFixed(0)} ${(x + 29).toFixed(1)} ${(y + 27).toFixed(1)})"/>`; }
      s += `<ellipse cx="${wx + 120}" cy="${fl - 60}" rx="${(80 + since * 160).toFixed(0)}" ry="${(40 + since * 50).toFixed(0)}" fill="#8a8a98" opacity="${Math.max(0, 0.35 - since * 0.18).toFixed(2)}"/>`;
    }
    s += particles(debris[i], t, "#9a9aa8");
    // the swing: which swing are we in?
    let cur = hs.find((h) => t >= h.start && t < h.start + h.T);
    const hx = 330, fy = fl;
    let pose, hammerA = null, tired = 0;
    const done = broken ? t > breakT + 0.2 : t > hs[hs.length - 1].start + hs[hs.length - 1].T;
    if (i === 0) tired = clamp((t - 7) / 3);
    if (cur && !done) {
      const u = (t - cur.start) / cur.T, th = theta(u), lean = 0.15 + 0.42 * smooth(seg(u, 0.5, 0.74)) - 0.1 * smooth(seg(u, 0.1, 0.5));
      const shx = hx + Math.sin(lean) * LT, shy = fy - 175 - Math.cos(lean) * LT + 175 * 0 - 0;
      const hipY = fy - 172 + 10 * smooth(seg(u, 0.6, 0.74)), sh2 = [hx + Math.sin(lean) * LT, hipY - Math.cos(lean) * LT];
      const g = [sh2[0] + 78 * Math.cos(th), sh2[1] + 78 * Math.sin(th)], g2 = [g[0] - 14 * Math.sin(th), g[1] + 14 * Math.cos(th)];
      pose = { dir: 1, hip: [hx, hipY], lean, tilt: 0.05, feet: [[hx + 46, fy], [hx - 36, fy]], hands: [g, g2], floor: fy };
      hammerA = { g, th };
    } else if (i === 0 && !broken && t > 10 && t < 16.4) { // out of breath: sits against the floor, head down
      const u = smooth(seg(t, 10, 10.9)) - smooth(seg(t, 15.7, 16.4));
      pose = { dir: 1, hip: [hx - 30, fy - 172 + 118 * u], lean: 0.1 + 0.45 * u, tilt: 0.3 * u, feet: [[hx + 70 - 10 * u, fy], [hx + 20 - 10 * u, fy]], hands: [[hx + 20, fy - 80 + 50 * u], [hx - 20, fy - 74 + 44 * u]], floor: fy };
      if (u > 0.7) { pose.hip[1] = fy - 56; pose.feet = [[hx + 110, fy], [hx + 70, fy]]; pose.hands = [[hx + 70, fy - 50], [hx + 30, fy - 30]]; pose.lean = 0.5; }
    } else if (i === 1 && broken) { // arms up, jumps once
      const j = Math.max(0, Math.sin(seg(t, breakT + 0.6, breakT + 1.4) * Math.PI)) * 60;
      pose = { dir: 1, hip: [hx, fy - 172 - j], lean: 0, tilt: -0.15, feet: [[hx + 40, fy - j * 0.9], [hx - 40, fy - j * 0.9]], hands: [[hx + 60, fy - 172 - j - 215], [hx - 60, fy - 172 - j - 215]], floor: fy };
    } else {
      const br = Math.sin(t * 2.2) * 3;
      pose = { dir: 1, hip: [hx, fy - 172 + br], lean: 0.1 + tired * 0.15, tilt: 0.1, feet: [[hx + 46, fy], [hx - 36, fy]], hands: [[hx + 70, fy - 150], [hx + 40, fy - 140]], floor: fy };
      const th = theta(0.02), shx = hx + Math.sin(pose.lean) * LT, shy = fy - 172 - Math.cos(pose.lean) * LT + br;
      const g = [shx + 78 * Math.cos(th), shy + 78 * Math.sin(th)]; pose.hands = [g, [g[0] - 14 * Math.sin(th), g[1] + 14 * Math.cos(th)]]; hammerA = { g, th };
    }
    const fig = figure(pose, "#ffffff", pn.color);
    s += fig.svg;
    if (hammerA && !(i === 1 && broken)) { const { g, th } = hammerA, e = [g[0] + 128 * Math.cos(th), g[1] + 128 * Math.sin(th)]; s += `<line x1="${f1(g[0])}" y1="${f1(g[1])}" x2="${f1(e[0])}" y2="${f1(e[1])}" stroke="#c9c9d4" stroke-width="12" stroke-linecap="round"/><g transform="translate(${f1(e[0])} ${f1(e[1])}) rotate(${(th * 180 / Math.PI).toFixed(0)})"><rect x="-18" y="-34" width="52" height="68" rx="6" fill="#d9d9e2" stroke="${pn.color}" stroke-width="5"/></g>`; }
    // counters
    s += text(pn.label, 90, pn.y0 - 8, 9, pn.color) + text("WALL " + Math.round(hp) + "%", W - 90, pn.y0 - 8, 9, "#ffffff", { anchor: "end" });
    s += `<rect x="90" y="${pn.y0 + 52}" width="${W - 180}" height="14" rx="7" fill="#1d1d25"/><rect x="90" y="${pn.y0 + 52}" width="${((W - 180) * hp / 100).toFixed(1)}" height="14" rx="7" fill="${pn.color}"/>`;
    return s + "</g>";
  }
  function frame(t) {
    let s = backdrop(ACCENTS.blue, t);
    s += `<line x1="60" y1="${panels[1].y0 - 30}" x2="${W - 60}" y2="${panels[1].y0 - 30}" stroke="#2c2c36" stroke-width="3"/>`;
    s += panel(0, t) + panel(1, t);
    s += hud(P.title, P.accent, "", null, t, D);
    s += endCard(P.ending, P.accent, t, breakT + 2.2, D);
    return s;
  }
  return { duration: D, events, frame };
}

// ---------- scene 3: the ladder with a slip ----------
function climb(P) {
  const D = 22, cx = 480, Y0 = 1700, RUNG = 120, CMAX = 9, slipT = 10.2, SLIP = 2.2, hold = 1.0, speed = 0.62;
  const cAt = (t) => { const base = clamp(speed * (t - hold), 0, CMAX + SLIP); return Math.min(CMAX, base - SLIP * smooth(seg(t, slipT, slipT + 0.5))); };
  const topT = hold + (CMAX + SLIP) / speed;
  const events = [{ t: 0.1, type: "drone" }, { t: slipT, type: "slip" }, { t: topT, type: "ding" }, { t: slipT + 0.5, type: "land" }];
  for (let k = 0; k < 14; k++) events.push({ t: hold + (k * 0.5 + 0.2) / speed, type: "rung" });
  const handY = (c, i) => { const m = c + 2.5 + 0.5 * i, k = Math.floor(m), f = m - k; return Y0 - RUNG * (k + smooth(f / 0.35)); };
  const footY = (c, i) => { const m = c - 0.5 + 0.5 * i, k = Math.floor(m), f = m - k; return Y0 - RUNG * (k + smooth(f / 0.35)); };
  function frame(t) {
    const c = cAt(t), acc = P.accent, sl = seg(t, slipT, slipT + 0.55), fall = t > slipT && t < slipT + 0.9;
    const hipW = Y0 - RUNG * (c - 0.25) - 140 + (fall ? Math.sin(seg(t, slipT, slipT + 0.9) * Math.PI) * -16 : 0), ty = 1000 - hipW;
    let s = backdrop(acc, t);
    s += `<g transform="translate(0 ${ty.toFixed(1)})">`;
    // height marks that scroll past
    for (let k = 0; k <= CMAX + 4; k++) { const y = Y0 - RUNG * k; s += `<line x1="70" y1="${y}" x2="${W - 70}" y2="${y}" stroke="#ffffff" stroke-width="2" opacity="0.07"/>` + (k % 2 === 0 ? text(String(k * 5) + "M", 90, y - 34, 7, "#ffffff", { opacity: 0.25 }) : ""); }
    // the ladder
    const top = Y0 - RUNG * (CMAX + 2.2);
    s += `<line x1="${cx - 70}" y1="${Y0 + 60}" x2="${cx - 70}" y2="${top}" stroke="#8c8c9a" stroke-width="14" stroke-linecap="round"/><line x1="${cx + 70}" y1="${Y0 + 60}" x2="${cx + 70}" y2="${top}" stroke="#8c8c9a" stroke-width="14" stroke-linecap="round"/>`;
    for (let k = 0; k <= CMAX + 2; k++) s += `<line x1="${cx - 70}" y1="${Y0 - RUNG * k}" x2="${cx + 70}" y2="${Y0 - RUNG * k}" stroke="#b9b9c6" stroke-width="10" stroke-linecap="round"/>`;
    // the ledge at the top and the ground at the bottom
    s += `<rect x="${cx + 70}" y="${top}" width="${W}" height="30" fill="#23232b" stroke="${acc}" stroke-width="4"/><rect x="0" y="${Y0 + 60}" width="${W}" height="400" fill="#13131a"/><line x1="0" y1="${Y0 + 60}" x2="${W}" y2="${Y0 + 60}" stroke="#44444f" stroke-width="4"/>`;
    // the climber, seen from the side, facing the ladder (right of him is the ladder face)
    const hx = cx - 48, sway = Math.sin(t * 3) * 3;
    const hands = [0, 1].map((i) => [cx - 6 + i * 4, handY(c, i)]), feet = [0, 1].map((i) => [cx - 10 - i * 4, footY(c, i)]);
    let pose = { dir: 1, hip: [hx + sway, hipW], lean: 0.1, tilt: -0.35, hands, feet };
    const topped = t > topT;
    if (topped) { const u = smooth(seg(t, topT, topT + 0.7)); pose.hands = [[cx + 40, lerp(handY(CMAX, 0), top - 250, u)], [cx - 6, handY(CMAX, 1)]]; pose.lean = 0.02; pose.tilt = -0.2 * u; }
    if (fall) pose.feet = [[cx - 40 + Math.sin(t * 38) * 24, footY(c, 0) + 14], [cx - 90, footY(c, 1) + 40]];
    const fig = figure(pose, "#ffffff", acc);
    s += fig.svg + `</g>`;
    if (t > slipT && t < slipT + 0.7) s += `<rect width="${W}" height="${H}" fill="${acc}" opacity="${(0.18 * (1 - (t - slipT) / 0.7)).toFixed(2)}"/>`;
    const pct = Math.round((c / CMAX) * 100);
    s += hud(P.title, acc, "CLIMB", pct + "%", t, D);
    s += endCard(P.ending, acc, t, topT + 1.0, D);
    return s;
  }
  return { duration: D, events, frame };
}

const BUILD = { comfort, wall, climb };

// ---------- the plan ----------
const clean = (s, n) => String(s == null ? "" : s).replace(/[^A-Za-z0-9 %.,!?:'\/+\-]/g, " ").replace(/\s+/g, " ").trim().toUpperCase().slice(0, n);
function cleanPlan(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const template = TEMPLATES.includes(r.template) ? r.template : "comfort";
  const accent = ACCENTS[r.accent] ? r.accent : { comfort: "orange", wall: "blue", climb: "gold" }[template];
  const ending = (Array.isArray(r.ending) ? r.ending : String(r.ending || "").split("|")).map((x) => clean(x, 22)).filter(Boolean).slice(0, 3);
  const m = (Array.isArray(r.mindsets) ? r.mindsets : []).map((x) => clean(x, 14));
  return {
    template,
    title: clean(r.title, 24) || { comfort: "COZY ICE", wall: "THE WALL", climb: "THE LADDER" }[template],
    accent,
    mindsets: [m[0] || "BURST", m[1] || "STEADY"],
    ending: ending.length ? ending : { comfort: ["COMFORT ISN'T SAFE.", "MOVE WHILE YOU CAN."], wall: ["SHOW UP EVERY DAY.", "THE WALL FALLS."], climb: ["YOU SLIP.", "YOU KEEP CLIMBING."] }[template],
  };
}
function planPrompt(topic) {
  return {
    system: `You choose and label one minimalist stickman animation for a vertical short. The animation is drawn by code from a fixed set of scenes, so you only choose the scene and its words. Scenes:
- "comfort": a stickman naps on a floe of ice that melts; he wakes late and must jump to a rocky shore. For comfort zones, procrastination, waiting too long.
- "wall": two stickmen hit identical walls, one in bursts and then tires, one steadily until it falls. For discipline versus motivation, consistency, patience. Give two mindset labels.
- "climb": a stickman climbs a ladder, slips and loses height, then keeps climbing to the top. For persistence, failure, recovery, resilience.
Answer with JSON only: {"template": "comfort|wall|climb", "title": "max 22 characters, a short powerful title in capitals", "accent": "gold|blue|red|green|orange|cyan|purple", "mindsets": ["max 12 characters", "max 12 characters"], "ending": ["line 1, max 20 characters", "line 2, max 20 characters"]}. The ending lines say the life lesson in plain words. Use only letters, numbers and . , ! ? ' - characters.`,
    user: `Topic: ${String(topic || "").slice(0, 200)}`,
  };
}

// ---------- sound ----------
const SR = 44100;
function synth(events, duration) {
  const n = Math.round(duration * SR), out = new Float32Array(n);
  const add = (t, len, gain, fn) => { const a = Math.round(t * SR); for (let i = 0; i < Math.round(len * SR) && a + i < n; i++) { const u = i / SR; out[a + i] += fn(u, i) * gain; } };
  let seed = 7; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823 - 1; };
  const lp = (k) => { let y = 0; return (x) => (y += k * (x - y)); };
  for (const e of events) {
    const t = e.t;
    if (e.type === "drone") { add(0, duration, 0.05, (u) => Math.sin(2 * Math.PI * 55 * u) * 0.6 + Math.sin(2 * Math.PI * 82.4 * u) * 0.3); }
    else if (e.type === "hit") { const f = lp(0.12); add(t, 0.5, 0.9, (u) => (Math.sin(2 * Math.PI * (70 - 30 * u) * u) * Math.exp(-u * 9) + f(noise()) * Math.exp(-u * 14) * 1.4 + noise() * Math.exp(-u * 60) * 0.5)); }
    else if (e.type === "whoosh") { const f = lp(0.08); add(t, 0.45, 0.28, (u) => f(noise()) * Math.sin(Math.PI * Math.min(1, u / 0.45)) * 3); }
    else if (e.type === "collapse") { const f = lp(0.2); add(t, 1.6, 0.8, (u) => f(noise()) * Math.exp(-u * 2.6) * 2.2 + Math.sin(2 * Math.PI * 48 * u) * Math.exp(-u * 4)); for (let k = 0; k < 8; k++) add(t + 0.2 + k * 0.13, 0.2, 0.4, (u) => noise() * Math.exp(-u * 30)); }
    else if (e.type === "step") { const f = lp(0.1); add(t, 0.06, 0.12, (u) => f(noise()) * Math.exp(-u * 60) * 1.5); }
    else if (e.type === "rung") { add(t, 0.12, 0.35, (u) => Math.sin(2 * Math.PI * 640 * u) * Math.exp(-u * 40) + noise() * Math.exp(-u * 70) * 0.5); }
    else if (e.type === "splash") { const f = lp(0.25); add(t, 0.9, 0.6, (u) => f(noise()) * Math.exp(-u * 4) * (0.5 + 0.5 * Math.sin(u * 40))); }
    else if (e.type === "gasp") { const f = lp(0.1); add(t, 0.4, 0.25, (u) => f(noise()) * Math.sin(Math.PI * Math.min(1, u / 0.4)) * 2); }
    else if (e.type === "land") { const f = lp(0.1); add(t, 0.4, 0.8, (u) => Math.sin(2 * Math.PI * 60 * u) * Math.exp(-u * 12) + f(noise()) * Math.exp(-u * 25) * 1.5); }
    else if (e.type === "scrape") { const f = lp(0.3); add(t, 0.5, 0.25, (u) => f(noise()) * Math.sin(Math.PI * Math.min(1, u / 0.5)) * 1.5); }
    else if (e.type === "slip") { const f = lp(0.35); add(t, 0.55, 0.45, (u) => f(noise()) * Math.exp(-u * 5) * 2 + Math.sin(2 * Math.PI * (500 - 600 * u) * u) * Math.exp(-u * 8) * 0.4); }
    else if (e.type === "ding") { add(t, 1.4, 0.35, (u) => (Math.sin(2 * Math.PI * 880 * u) + 0.6 * Math.sin(2 * Math.PI * 1320 * u) + 0.3 * Math.sin(2 * Math.PI * 1760 * u)) * Math.exp(-u * 3.2) * 0.4); }
  }
  let peak = 0.0001; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const k = Math.min(1, 0.85 / peak), buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(clamp(out[i] * k, -1, 1) * 32000), 44 + i * 2);
  return buf;
}

// ---------- the film ----------
const svgOf = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
function scene(plan) { const b = BUILD[plan.template] || BUILD.comfort; return b({ ...plan, accent: ACCENTS[plan.accent] || ACCENTS.gold }); }

// writes dir/final.mp4; `onProgress(0..1)`; `frameAt` (seconds) lets a test render one still instead of a film
async function render({ plan, dir, onProgress = () => {}, ffmpeg = "ffmpeg", maxSeconds = Infinity }) {
  const sharp = require("sharp"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
  const sc = scene(plan), frames = Math.round(Math.min(sc.duration, maxSeconds) * FPS);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "sound.wav"), synth(sc.events, sc.duration));
  const args = ["-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-", "-i", "sound.wav", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-af", "loudnorm=I=-14:TP=-2:LRA=7", "-ar", "48000", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", "final.mp4"];
  const ff = spawn(ffmpeg, args, { cwd: dir, stdio: ["pipe", "ignore", "pipe"] });
  let err = ""; ff.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
  const closed = new Promise((res, rej) => { ff.on("close", (c) => (c === 0 ? res() : rej(new Error("ffmpeg failed: " + err.slice(-400))))); ff.on("error", rej); });
  closed.catch(() => {});
  for (let i = 0; i < frames; i++) {
    const raw = await sharp(Buffer.from(svgOf(sc.frame(i / FPS))), { limitInputPixels: false }).removeAlpha().raw().toBuffer();
    if (!ff.stdin.write(raw)) await new Promise((r) => ff.stdin.once("drain", r));
    if (i % 15 === 0) onProgress(i / frames);
  }
  ff.stdin.end();
  await closed;
  fs.rmSync(path.join(dir, "sound.wav"), { force: true });
  onProgress(1);
  return { frames, seconds: frames / FPS };
}
async function still(plan, t, file) {
  const sharp = require("sharp");
  await sharp(Buffer.from(svgOf(scene(plan).frame(t)))).png().toFile(file);
}

module.exports = { W, H, FPS, TEMPLATES, ACCENTS, cleanPlan, planPrompt, scene, synth, render, still, ik, figure };
