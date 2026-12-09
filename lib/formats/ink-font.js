"use strict";
// A small stroke font for the Ink Motion films: uppercase letters, digits and a few marks as polylines on a
// 2 x 4 grid. Drawn as SVG paths, so no font has to be installed on the server and every frame is identical.

const G = {
  A: "0,4 0,1 1,0 2,1 2,4;0,2 2,2",
  B: "0,0 0,4 1.6,4 2,3.6 2,2.4 1.6,2 0,2;1.6,2 2,1.6 2,0.4 1.6,0 0,0",
  C: "2,0.6 1.6,0 0.4,0 0,0.6 0,3.4 0.4,4 1.6,4 2,3.4",
  D: "0,0 0,4 1.4,4 2,3.4 2,0.6 1.4,0 0,0",
  E: "2,0 0,0 0,4 2,4;0,2 1.5,2",
  F: "2,0 0,0 0,4;0,2 1.5,2",
  G: "2,0.6 1.6,0 0.4,0 0,0.6 0,3.4 0.4,4 1.6,4 2,3.4 2,2 1,2",
  H: "0,0 0,4;2,0 2,4;0,2 2,2",
  I: "0.3,0 1.7,0;1,0 1,4;0.3,4 1.7,4",
  J: "2,0 2,3.4 1.6,4 0.4,4 0,3.4",
  K: "0,0 0,4;2,0 0,2.2;0.6,1.7 2,4",
  L: "0,0 0,4 2,4",
  M: "0,4 0,0 1,2 2,0 2,4",
  N: "0,4 0,0 2,4 2,0",
  O: "0.4,0 1.6,0 2,0.6 2,3.4 1.6,4 0.4,4 0,3.4 0,0.6 0.4,0",
  P: "0,4 0,0 1.6,0 2,0.5 2,1.5 1.6,2 0,2",
  Q: "0.4,0 1.6,0 2,0.6 2,3.4 1.6,4 0.4,4 0,3.4 0,0.6 0.4,0;1.2,3 2,4.2",
  R: "0,4 0,0 1.6,0 2,0.5 2,1.5 1.6,2 0,2;0.9,2 2,4",
  S: "2,0.6 1.6,0 0.4,0 0,0.6 0,1.5 0.4,2 1.6,2 2,2.5 2,3.4 1.6,4 0.4,4 0,3.4",
  T: "0,0 2,0;1,0 1,4",
  U: "0,0 0,3.4 0.4,4 1.6,4 2,3.4 2,0",
  V: "0,0 1,4 2,0",
  W: "0,0 0.5,4 1,2 1.5,4 2,0",
  X: "0,0 2,4;2,0 0,4",
  Y: "0,0 1,2 2,0;1,2 1,4",
  Z: "0,0 2,0 0,4 2,4",
  0: "0.4,0 1.6,0 2,0.6 2,3.4 1.6,4 0.4,4 0,3.4 0,0.6 0.4,0",
  1: "0.3,0.8 1,0 1,4;0.3,4 1.7,4",
  2: "0,0.6 0.4,0 1.6,0 2,0.6 2,1.4 0,4 2,4",
  3: "0,0.4 0.4,0 1.6,0 2,0.5 2,1.5 1.5,2 0.8,2;1.5,2 2,2.5 2,3.5 1.6,4 0.4,4 0,3.6",
  4: "1.6,4 1.6,0 0,2.8 2,2.8",
  5: "2,0 0.2,0 0,2 1.4,1.8 2,2.4 2,3.4 1.6,4 0.4,4 0,3.6",
  6: "1.8,0.2 1,0 0.4,0 0,0.6 0,3.4 0.4,4 1.6,4 2,3.4 2,2.4 1.6,2 0.4,2 0,2.4",
  7: "0,0 2,0 0.8,4",
  8: "0.4,2 0,1.5 0,0.6 0.4,0 1.6,0 2,0.6 2,1.5 1.6,2 0.4,2 0,2.5 0,3.4 0.4,4 1.6,4 2,3.4 2,2.5 1.6,2",
  9: "2,1.6 1.6,2 0.4,2 0,1.6 0,0.6 0.4,0 1.6,0 2,0.6 2,3.4 1.6,4 0.4,4 0,3.8",
  "%": "0,4 2,0;0,0 0.7,0 0.7,1 0,1 0,0;1.3,3 2,3 2,4 1.3,4 1.3,3",
  ".": "1,3.95 1,4",
  ",": "1,3.8 0.7,4.6",
  "!": "1,0 1,2.7;1,3.95 1,4",
  "?": "0,0.6 0.4,0 1.6,0 2,0.6 2,1.4 1,2.2 1,2.8;1,3.95 1,4",
  ":": "1,1.2 1,1.25;1,3 1,3.05",
  "-": "0.2,2 1.8,2",
  "'": "1,0 1,1",
  "/": "0,4 2,0",
  "+": "0,2 2,2;1,1 1,3",
};
const PARTS = Object.fromEntries(Object.entries(G).map(([k, v]) => [k, v.split(";").map((p) => p.split(" ").map((q) => q.split(",").map(Number)))]));

// the width of a text of `size` (the height of a letter is 4 units; a character advances 3 units)
const width = (s, size) => Math.max(0, String(s).length * 3 - 1) * size / 1;

// an SVG <path> for the text; (x, y) is the top left, or the middle/right when anchor says so
function text(str, x, y, size, color, { anchor = "start", opacity = 1, weight = 0.5 } = {}) {
  const s = String(str).toUpperCase();
  const w = (s.length * 3 - 1) * size;
  const x0 = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
  let d = "";
  [...s].forEach((ch, i) => {
    const parts = PARTS[ch];
    if (!parts) return;
    parts.forEach((pl) => pl.forEach(([px, py], k) => { d += (k ? "L" : "M") + (x0 + i * 3 * size + px * size).toFixed(1) + " " + (y + py * size).toFixed(1); }));
  });
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${(size * weight * 1.1).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;
}

module.exports = { text, width, PARTS };
