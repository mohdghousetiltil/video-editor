// Word-by-word captions (Zelva Yellow Kinetic Captions): short groups of 1 to 4 words, the spoken word in yellow, drawn low on the picture
// with libass. Free: no model call. Timing:
//   - when a cue carries real word times (from a speech-alignment tool such as Whisper), those are used, exactly;
//   - otherwise the words are spread over the time the line is heard (measured from the voice file), by word length, with a pause after
//     punctuation, and the caption is labelled "estimated". Nothing here pretends an estimate is a measurement.
const fs = require("fs"), path = require("path");

const FONT = path.join(__dirname, "..", "fonts", "Anton-Regular.ttf");
const STYLE = { yellow: "FFD84A", white: "FFFFFF", outline: "000000", font: "Anton", maxWords: 4, minShow: 0.35, size: { "9:16": 0.062, "16:9": 0.058, "1:1": 0.06 }, y: { "9:16": 0.78, "16:9": 0.84, "1:1": 0.82 } };
const PAUSE = { ",": 0.12, ";": 0.15, ":": 0.15, ".": 0.3, "!": 0.3, "?": 0.3, "…": 0.3 };

const tokens = (text) => String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
const clean = (w) => w.replace(/[{}\\]/g, "");

// words with times for one spoken line. cue: { text, start, end, words?: [{ w, start, end }] } (seconds on the film's clock)
function words(cue) {
  if (Array.isArray(cue.words) && cue.words.length) return { timing: "measured", words: cue.words.filter((x) => x && x.w).map((x) => ({ w: String(x.w), start: +x.start, end: +x.end })) };
  const list = tokens(cue.text), span = Math.max(0, cue.end - cue.start);
  if (!list.length || !(span > 0)) return { timing: "estimated", words: [] };
  const weight = list.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, "").length)), pause = list.map((w) => PAUSE[w.slice(-1)] || 0);
  // the pauses come out of the line's time first (never more than a third of it), the rest is shared by word length
  const pauses = Math.min(pause.reduce((a, b) => a + b, 0), span / 3), scale = pauses / (pause.reduce((a, b) => a + b, 0) || 1), speech = span - pauses, total = weight.reduce((a, b) => a + b, 0);
  let t = cue.start; const out = [];
  list.forEach((w, i) => { const len = (weight[i] / total) * speech; out.push({ w, start: +t.toFixed(3), end: +(t + len).toFixed(3) }); t += len + pause[i] * scale; });
  return { timing: "estimated", words: out };
}

// groups of 1 to 4 words, never across a sentence end, preferring to break after a comma; a word is never split
function group(ws, { maxWords = STYLE.maxWords } = {}) {
  const groups = []; let cur = [];
  const flush = () => { if (cur.length) { groups.push(cur); cur = []; } };
  ws.forEach((x, i) => {
    cur.push(x);
    const end = /[.!?…]["')\]]*$/.test(x.w), soft = /[,;:]["')\]]*$/.test(x.w);
    const room = cur.length >= maxWords, nextLong = ws[i + 1] && cur.join(" ").length + ws[i + 1].w.length > 22;
    if (end || room || (soft && cur.length >= 2) || nextLong) flush();
  });
  flush();
  return groups;
}

const ts = (t) => { const s = Math.max(0, t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s - h * 3600 - m * 60; return `${h}:${String(m).padStart(2, "0")}:${x.toFixed(2).padStart(5, "0")}`; };
const bgr = (hex) => hex.slice(4, 6) + hex.slice(2, 4) + hex.slice(0, 2); // ASS colours are blue-green-red

// the ASS file. cues: [{ text, start, end, words? }]; aspect "9:16" | "16:9" | "1:1"; y overrides the vertical place (0..1);
// avoid: bands of the picture [[from, to]] (0..1) a caption must stay out of (a face, a graphic): it moves above the band, or below if there is no room
function ass(cues, { W, H, aspect = "9:16", y, avoid = [], style = STYLE } = {}) {
  const size = Math.round(H * (style.size[aspect] || 0.06)), at = y ?? style.y[aspect] ?? 0.8, events = [], report = [];
  const place = (frac) => { // top of the caption block, as a fraction; moved out of any band it touches
    const half = (size * 1.25) / H / 2;
    let f = frac;
    for (const [a, b] of avoid) if (f + half > a && f - half < b) f = a - half >= 0.05 ? a - half - 0.01 : Math.min(0.95, b + half + 0.01);
    return f;
  };
  const all = [];
  for (const cue of cues) { const w = words(cue); if (w.words.length) { all.push(...w.words.map((x) => ({ ...x, timing: w.timing }))); report.push({ text: cue.text, timing: w.timing, words: w.words.length }); } }
  const groups = group(all, { maxWords: style.maxWords });
  groups.forEach((g, gi) => {
    const next = groups[gi + 1], start = g[0].start;
    // shown at least a readable moment, but never into the next group's time
    let end = Math.max(g[g.length - 1].end + 0.05, start + style.minShow);
    if (next) end = Math.min(end, next[0].start);
    const f = place(at), px = Math.round(W / 2), py = Math.round(f * H);
    g.forEach((x, k) => {
      const from = k === 0 ? start : x.start, to = k === g.length - 1 ? end : Math.min(g[k + 1].start, end);
      if (!(to > from)) return;
      const text = g.map((y, j) => `{\\c&H${bgr(j === k ? style.yellow : style.white)}&}${clean(y.w).toUpperCase()}`).join(" ");
      events.push(`Dialogue: 0,${ts(from)},${ts(to)},Cap,,0,0,0,,{\\an2\\pos(${px},${py})}${text}`);
    });
  });
  const head = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n` +
    `Style: Cap,${style.font},${size},&H${bgr(style.white)},&H${bgr(style.white)},&H${bgr(style.outline)},&H80000000,0,0,0,0,100,100,1,0,1,${Math.max(3, Math.round(size / 9))},2,2,40,40,40,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  return { text: head + events.join("\n") + "\n", groups: groups.length, events: events.length, timing: report.every((r) => r.timing === "measured") ? "measured" : "estimated", cues: report };
}

// burn the captions into a video (the picture is re-encoded once; the sound is copied)
async function draw({ cues, W, H, aspect, y, avoid, style, run, dir, input, output }) {
  const made = ass(cues, { W, H, aspect, y, avoid, ...(style ? { style } : {}) });
  if (!made.events) return made;
  fs.mkdirSync(path.join(dir, "capfont"), { recursive: true });
  fs.copyFileSync(FONT, path.join(dir, "capfont", "Anton.ttf"));
  fs.writeFileSync(path.join(dir, "captions.ass"), made.text);
  try { await run(["-y", "-i", input, "-vf", "ass=captions.ass:fontsdir=capfont,format=yuv420p", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "19", "-c:a", "copy", "-movflags", "+faststart", output], dir); }
  finally { fs.rmSync(path.join(dir, "captions.ass"), { force: true }); fs.rmSync(path.join(dir, "capfont"), { recursive: true, force: true }); }
  return made;
}

module.exports = { STYLE, words, group, ass, draw };
