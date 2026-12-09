// Free layout check for Explainer Studio: reads the text registry the engine records for sampled frames (screen-space boxes)
// and reports text that is cut off, overlapping, too small for a phone, or inside the area reserved for captions.
// It measures only; it never changes or remakes anything.
const engine = require("./engine");

const area = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
function overlap(a, b) {
  // boxes are shrunk a little in height: line boxes are taller than the glyphs
  const sh = (r) => ({ x0: r.x0, x1: r.x1, y0: r.y0 + (r.y1 - r.y0) * 0.14, y1: r.y1 - (r.y1 - r.y0) * 0.14 });
  const A = sh(a), B = sh(b), iw = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), ih = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
  if (iw <= 0 || ih <= 0) return 0;
  return (iw * ih) / Math.max(1, Math.min(area(A), area(B)));
}

// samples: [{ t, reg }]  -> issues [{ severity: "fail"|"warning", code, t, text, msg }]
function analyse(samples, aspect, { minSize = 21 } = {}) {
  const L = engine.layoutOf(aspect), out = [], seen = new Set();
  const push = (severity, code, t, text, msg) => { const k = code + "|" + text; if (seen.has(k)) return; seen.add(k); out.push({ severity, code, t: +t.toFixed(2), text: String(text).slice(0, 40), msg }); };
  for (const { t, reg } of samples) {
    const live = reg.filter((r) => r.alpha >= 0.6);
    for (const r of live) {
      const q = `"${r.text.slice(0, 28)}"`;
      if (r.x0 < 14 || r.x1 > L.W - 14 || r.y0 < 14 || r.y1 > L.H - 14) push("fail", "text-out-of-frame", t, r.text, `${q} is cut off by the edge of the picture at ${t.toFixed(1)}s.`);
      else if (r.x0 < L.safe.x0 - 36 || r.x1 > L.safe.x1 + 36) push("warning", "text-outside-safe", t, r.text, `${q} is outside the safe margin at ${t.toFixed(1)}s.`);
      if (r.role !== "footnote" && r.y1 > L.safe.y1 + 14) push("warning", "text-in-caption-area", t, r.text, `${q} sits where captions go at ${t.toFixed(1)}s.`);
      if (r.size < minSize) push("warning", "text-small", t, r.text, `${q} is only ${Math.round(r.size)}px tall, hard to read on a phone.`);
    }
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const k = overlap(live[i], live[j]);
      if (k > 0.2) push(k > 0.5 ? "fail" : "warning", "text-overlap", t, live[i].text + " / " + live[j].text, `"${live[i].text.slice(0, 22)}" overlaps "${live[j].text.slice(0, 22)}" (${Math.round(k * 100)}%) at ${t.toFixed(1)}s.`);
    }
  }
  return out;
}
// frames whose hashes are all identical: nothing moves
const frozen = (hashes) => hashes.length > 2 && new Set(hashes).size === 1;

module.exports = { analyse, overlap, frozen };
