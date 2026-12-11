"use strict";
// A stickman character sheet: the same bare, big-headed figure seen from 8 angles (0 front, 90 right profile, 180 back, 270 left profile).
// It is drawn from a small 3D skeleton turned about the vertical axis and flattened to the screen, so every angle agrees with the others
// and the face only shows on the side that faces the viewer. Free: no model call.
const f1 = (n) => (Math.round(n * 10) / 10).toString();
const INK = "#3a2616", SKIN = "#e6b88c", ROPE = ["#4a3a28", "#c8a77a", "#f0d9a8"];
const VIEWS = [[0, "0° - FRONT"], [45, "45° - FRONT-RIGHT 3/4"], [90, "90° - RIGHT PROFILE"], [135, "135° - REAR-RIGHT 3/4"],
  [180, "180° - REAR / BACK"], [225, "225° - REAR-LEFT 3/4"], [270, "270° - LEFT PROFILE"], [315, "315° - FRONT-LEFT 3/4"]];

// one figure at a yaw (degrees); returns SVG centred on (0,0), about 330 high (feet at y=+160)
function figure(yaw, o = {}) {
  const th = (yaw * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), skin = o.skin || SKIN, mood = o.mood || "angry";
  const P = ([X, Y, Z]) => ({ x: X * c + Z * s, y: Y, d: Z * c - X * s }); // screen x and depth (bigger = nearer the viewer)
  const seg = (a, b, w, col) => `<line x1="${f1(a.x)}" y1="${f1(a.y)}" x2="${f1(b.x)}" y2="${f1(b.y)}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`;
  const limb = (pts, w) => { const q = pts.map(P), d = "M" + q.map((p) => `${f1(p.x)} ${f1(p.y)}`).join(" L");
    const path = (col, ww, op = 1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${ww}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`;
    return { d: q[q.length - 1].d, svg: path(INK, w + 9) + path(skin, w) + path("#fff", Math.max(3, w * 0.22), 0.22) }; };
  const lean = 12, hip = [0, 58, 0], head = [0, -74, lean];
  const sh = (side) => [side * 19, -20, lean * 0.6];
  const parts = [], legs = [];
  // legs: a braced stance, one foot forward, one back
  legs.push(limb([[-11, 62, 0], [-14, 108, 24], [-16, 156, 44]], 27));
  legs.push(limb([[11, 62, 0], [14, 110, -22], [16, 156, -46]], 27));
  // arms: elbows out, both hands gripping the rope at the chest
  const handL = [-6, 4, 30 + lean], handR = [12, -6, 32 + lean];
  parts.push(limb([sh(-1), [-31, 18, 10 + lean], handL], 23));
  parts.push(limb([sh(1), [31, 20, 12 + lean], handR], 23));
  // the trunk is one thick bean from hips to shoulders
  const a = P(hip), b = P([0, -18, lean * 0.6]), tw = 40 + 24 * Math.abs(c);
  const trunk = { d: 0, svg: seg(a, b, tw + 9, INK) + seg(a, b, tw, skin) + seg(P([-6, 56, 0]), P([-6, -14, lean * 0.6]), 9, "#fff").replace('stroke-linecap="round"', 'stroke-linecap="round" opacity="0.2"') };
  // the rope: across the chest (left shoulder to right hip), up to the hands and trailing behind
  const rp = (pts) => { const q = pts.map(P), d = "M" + q.map((p) => `${f1(p.x)} ${f1(p.y)}`).join(" L");
    return `<path d="${d}" fill="none" stroke="${ROPE[0]}" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${ROPE[1]}" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${ROPE[2]}" stroke-width="2.5" stroke-dasharray="8 9" stroke-linecap="round" opacity="0.75"/>`; };
  const ropeFront = rp([[-24, -24, 22 + lean * 0.6], [-4, 8, 32 + lean], handR, [30, 40, 12 + lean * 0.5], [34, 66, 4]]);
  const ropeBack = rp([[-24, -20, -18], [14, 22, -26], [30, 46, -14]]);
  const ropeTail = rp([[-6, 6, 30 + lean], [-4, 40, 12], [-4, 78, -60], [-6, 104, -190]]);
  // head: a big smooth sphere, the face drawn on it in 3D and shown only when it turns towards us
  const H = P(head), R = 49, hr = (X, Y) => { const dx = X, dy = Y; const Z = Math.sqrt(Math.max(0, R * R - dx * dx - dy * dy)); return [X, head[1] + Y, head[2] + Z * 0.8]; };
  let face = "";
  const vis = (pt) => P(pt).d - H.d > -3;
  const eye = (side) => { const pt = hr(side * 16, -2), q = P(pt); if (!vis(pt)) return ""; const k = Math.max(0.3, (q.d - head[2]) / R + 0.0);
    return `<ellipse cx="${f1(q.x)}" cy="${f1(q.y)}" rx="${f1(5.6 * Math.max(0.8, Math.abs(c) + 0.3))}" ry="7" fill="${INK}"/>`; };
  const brow = (side) => { const p1 = hr(side * 6, -17), p2 = hr(side * 28, -26 + (mood === "angry" ? -2 : 4)); if (!vis(p1) && !vis(p2)) return "";
    const q1 = P(p1), q2 = P(hr(side * 28, -26)); const y1 = q1.y + (mood === "angry" ? 7 : 0), y2 = q2.y - (mood === "angry" ? 7 : 0);
    return `<line x1="${f1(q1.x)}" y1="${f1(y1)}" x2="${f1(q2.x)}" y2="${f1(y2)}" stroke="${INK}" stroke-width="5.5" stroke-linecap="round"/>`; };
  const mouthPts = [[-11, 26], [-4, 21], [4, 21], [11, 26]].map(([X, Y]) => hr(X, Y)), mq = mouthPts.map(P);
  const mouth = vis(mouthPts[1]) || vis(mouthPts[2]) ? `<path d="M${mq.map((p) => `${f1(p.x)} ${f1(p.y)}`).join(" L")}" fill="none" stroke="${INK}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>` : "";
  face = eye(-1) + eye(1) + brow(-1) + brow(1) + mouth;
  const sweat = [[-62, -58, 0], [-70, -20, 1], [64, -78, 2], [-48, -96, 3]].map(([dx, dy, k]) => `<path d="M${f1(H.x + dx)} ${f1(H.y + dy)} q-6 11 0 17 q6 -6 0 -17z" fill="#bfe8ff" stroke="#6aa8d8" stroke-width="1.6" opacity="0.92"/>`).join("");
  const headSvg = `<circle cx="${f1(H.x)}" cy="${f1(H.y)}" r="${R + 4}" fill="${INK}"/><circle cx="${f1(H.x)}" cy="${f1(H.y)}" r="${R}" fill="${skin}"/><ellipse cx="${f1(H.x - 14)}" cy="${f1(H.y - 20)}" rx="17" ry="9" fill="#fff" opacity="0.26"/>` + face + (Math.abs(c) < 0.9 ? "" : "");
  // draw far things first, near last
  const all = [...parts]; all.sort((p, q) => p.d - q.d);
  const farLimbs = all.filter((p) => p.d < 0), nearLimbs = all.filter((p) => p.d >= 0);
  return `<g>` + `<ellipse cx="0" cy="162" rx="78" ry="10" fill="#000" opacity="0.35"/>` + (c < 0 ? ropeBack : "") + farLimbs.map((p) => p.svg).join("") + ropeTail + legs.sort((p, q) => p.d - q.d).map((p) => p.svg).join("") + trunk.svg + (c >= 0 ? ropeFront : ropeBack) + nearLimbs.map((p) => p.svg).join("") + headSvg + sweat + `</g>`;
}

// the whole sheet, 1344x756 like a model sheet
function sheet(o = {}) {
  const W = 1344, Hh = 756, cols = 4, cell = W / cols, r = 118;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d3a63"/><stop offset="1" stop-color="#112642"/></linearGradient>`
    + `<linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d2552"/><stop offset="1" stop-color="#27508a"/></linearGradient><pattern id="grid" width="42" height="42" patternUnits="userSpaceOnUse"><path d="M42 0H0V42" fill="none" stroke="#8fb3e8" stroke-opacity="0.12"/></pattern>`;
  VIEWS.forEach((_, i) => { const cx = (i % cols) * cell + cell / 2, cy = i < cols ? 238 : 566; s += `<clipPath id="k${i}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`; });
  s += `</defs><rect width="${W}" height="${Hh}" fill="url(#bg)"/><rect width="${W}" height="${Hh}" fill="url(#grid)"/><rect x="12" y="12" width="${W - 24}" height="${Hh - 24}" fill="none" stroke="#bcd3f5" stroke-opacity="0.5" stroke-width="2"/>`
    + `<text x="${W / 2}" y="82" text-anchor="middle" font-family="Impact, Arial Black, sans-serif" font-size="52" fill="#fff" stroke="#0b1a33" stroke-width="7" paint-order="stroke">STICKMAN - 360° PROFILE TURNAROUND</text>`;
  VIEWS.forEach(([yaw, label], i) => {
    const cx = (i % cols) * cell + cell / 2, cy = i < cols ? 238 : 566, sq = Math.sin((yaw * Math.PI) / 180) ** 2, sc = 1.05 - 0.45 * sq;
    s += `<circle cx="${cx}" cy="${cy}" r="${r + 7}" fill="#e8f0ff" stroke="#35507a" stroke-width="3"/><g clip-path="url(#k${i})"><rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" fill="url(#night)"/>`
      + `<path d="M${cx - r} ${cy + 40} q60 -60 130 -20 t130 -10 V${cy + r} H${cx - r}z" fill="#1c3f78" opacity="0.8"/><g fill="#fff" opacity="0.7"><circle cx="${cx - 70}" cy="${cy - 80}" r="1.6"/><circle cx="${cx + 50}" cy="${cy - 90}" r="1.4"/><circle cx="${cx + 90}" cy="${cy - 40}" r="1.2"/></g>`
      + `<g transform="translate(${cx} ${cy + 48 - 58 * sq}) scale(${sc.toFixed(3)})">${figure(yaw, o)}</g></g>`
      + `<text x="${cx}" y="${cy + r + 40}" text-anchor="middle" font-family="Arial Narrow, Arial, sans-serif" font-weight="bold" font-size="22" fill="#fff" stroke="#0b1a33" stroke-width="4" paint-order="stroke">${label}</text>`;
  });
  return s + `</svg>`;
}

module.exports = { figure, sheet, VIEWS };
