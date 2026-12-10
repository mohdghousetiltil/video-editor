"use strict";
// Explanation cards drawn as SVG for the Studio timeline: title, big number, key points, steps, comparison, definition. Text is wrapped to
// the width of the frame for each aspect ratio, and animates in (a slide and fade, line by line) and out. A card is validated by
// illus-cards.cleanCard before it gets here, which is where "a number must be said in the narration" is enforced.
const wrap = require("../formats/illus-cards").wrap;

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ease = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const FONT = 'font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="900"';

// card -> svg inner markup at time t (0..dur) for a W x H frame. `over` = drawn over a picture (a panel behind), otherwise full frame.
function draw(card, t, dur, W, H, { accent = "#ffd54a", over = true } = {}) {
  if (!card) return "";
  const tall = H > W, k = Math.min(W, H) / 1080, pw = W * (tall ? 0.88 : 0.74), px = (W - pw) / 2;
  const inn = ease(t / 0.5), out = ease((dur - t) / 0.4), a = Math.min(inn, out);
  if (a <= 0) return "";
  const lineW = Math.floor((pw - 80 * k) / (34 * k * 0.58));
  const rows = [];
  const text = (s, size, y, fill = "#fff", delay = 0, anchor = "start") => {
    const u = ease((t - delay) / 0.4) * out;
    rows.push(`<text x="${(anchor === "middle" ? W / 2 : px + 40 * k).toFixed(1)}" y="${(y + (1 - u) * 18 * k).toFixed(1)}" ${FONT} font-size="${(size * k).toFixed(1)}" fill="${fill}" text-anchor="${anchor}" opacity="${u.toFixed(3)}">${esc(s)}</text>`);
  };
  let y = 0, h;
  const lines = (arr, size, gap, fill, d0) => arr.forEach((l, i) => wrap(l, Math.max(10, Math.floor(lineW * 34 / size))).forEach((w, j) => { text(w, size, y, fill, d0 + i * 0.25); y += gap * k; }));
  if (card.type === "stat") {
    h = (card.head ? 150 : 110) * k + 130 * k; y = (H - h) / 2 + 150 * k;
    text(card.value, 150, y, accent, 0.1, "middle"); y += 60 * k; if (card.head) text(card.head.toUpperCase(), 34, y, "#fff", 0.3, "middle");
    return panel(px, (H - h) / 2, pw, h, a, over) + rows.join("");
  }
  if (card.type === "title") {
    h = 190 * k; y = (H - h) / 2 + 110 * k;
    text(card.head.toUpperCase(), Math.min(76, Math.floor(pw / (card.head.length * 0.62 * k)) ), y, "#fff", 0.1, "middle");
    return panel(px, (H - h) / 2, pw, h, a, over) + `<rect x="${W / 2 - 60 * k}" y="${(H - h) / 2 + 140 * k}" width="${120 * k}" height="${6 * k}" fill="${accent}" opacity="${a}"/>` + rows.join("");
  }
  const body = card.lines || [], n = body.length;
  if (card.type === "definition") {
    const w = wrap(body[0] || "", Math.floor(lineW * 1.1));
    h = (130 + w.length * 46) * k; const top = (H - h) / 2; y = top + 80 * k;
    text(card.head.toUpperCase(), 40, y, accent, 0.1); y += 62 * k; w.forEach((l, i) => { text(l, 32, y, "#fff", 0.3 + i * 0.15); y += 46 * k; });
    return panel(px, top, pw, h, a, over) + rows.join("");
  }
  const size = card.type === "compare" ? 40 : 36, per = 64;
  h = (card.head ? 110 : 40) * k + n * per * k + 40 * k; const top = (H - h) / 2; y = top + 80 * k;
  if (card.head) { text(card.head.toUpperCase(), 40, y, accent, 0.1); y += 70 * k; }
  body.forEach((l, i) => {
    const mark = card.type === "steps" ? `${i + 1}  ` : card.type === "compare" ? (i === 0 ? "A  " : "B  ") : "•  ";
    wrap(mark + l, Math.max(10, Math.floor(lineW * 34 / size))).slice(0, 2).forEach((w) => { text(w, size, y, i % 2 && card.type === "compare" ? accent : "#fff", 0.3 + i * 0.25); y += per * k * 0.7; });
    y += per * k * 0.3;
  });
  return panel(px, top, pw, Math.max(h, y - top + 20 * k), a, over) + rows.join("");
}
const panel = (x, y, w, h, a, over) => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="10" fill="${over ? "#070a14" : "#0b0e1a"}" opacity="${(0.86 * a).toFixed(3)}"/><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(6).toFixed(0)}" height="${h.toFixed(1)}" fill="#ffd54a" opacity="${a.toFixed(3)}"/>`;

module.exports = { draw };
