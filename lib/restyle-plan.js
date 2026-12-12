// Restyle: what is in each clip, the proposed edit, and the technical checks on the finished file.
// Everything here is measured with ffmpeg on this server: no AI model is called and nothing is paid for. So "intelligent" means
// measured signals only (black ends, silence, how alike two pictures are, creation dates, whether speech-like sound sits at a join).
// It does not understand what the clips are about, and the page says so.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const clipcheck = require("./clipcheck");
const { levelsDb } = require("./restyle");

const r2 = (x) => +Number(x || 0).toFixed(2);
const ff = (FFMPEG, args) => new Promise((resolve) => {
  const err = []; const p = spawn(FFMPEG, args, { windowsHide: true });
  p.stderr.on("data", (d) => err.push(d)); p.on("error", () => resolve({ ok: false, err: "" }));
  p.on("close", (code) => resolve({ ok: code === 0, err: Buffer.concat(err).toString() }));
});

// the distance between two tiny pictures (18 x 32 x rgb, base64): 0 = the same, 255 = opposite
function distance(a, b) {
  if (!a || !b) return null;
  const x = Buffer.from(a, "base64"), y = Buffer.from(b, "base64");
  if (x.length !== y.length || !x.length) return null;
  let d = 0; for (let i = 0; i < x.length; i++) d += Math.abs(x[i] - y[i]);
  return d / x.length;
}

// everything the edit plan needs about one video file in `dir`
async function analyseClip(file, { dir, FFMPEG = "ffmpeg" }) {
  const full = path.join(dir, file);
  const m = await clipcheck.measure(full, { FFMPEG });
  const head = await ff(FFMPEG, ["-hide_banner", "-i", full]);
  const created = (head.err.match(/creation_time\s*:\s*(\S+)/) || [])[1] || null;
  const out = { file, mono: /Stream #[^\n]*Audio:[^\n]*\bmono\b/.test(head.err), measure: m, created: created && !isNaN(Date.parse(created)) ? Date.parse(created) : null, activeRatio: 0, meanDb: null, speechAtStart: false, speechAtEnd: false };
  if (m.audio) { // 0.1 s loudness map: how much of the clip has sound, and whether sound sits at either end (a join must not cut through it)
    const raw = path.join(dir, "an.raw");
    await ff(FFMPEG, ["-y", "-i", full, "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", raw]);
    try {
      const b = fs.readFileSync(raw), lv = levelsDb(new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)), 8000);
      const active = Array.from(lv).filter((x) => x > -55);
      out.activeRatio = r2(active.length / (lv.length || 1));
      out.meanDb = active.length ? r2(active.reduce((a, x) => a + x, 0) / active.length) : null;
      const on = (a, e) => lv.slice(a, e).filter((x) => x > -50).length > Math.max(1, (e - a) * 0.4);
      out.speechAtStart = on(0, 5); out.speechAtEnd = on(Math.max(0, lv.length - 5), lv.length);
    } catch {} finally { fs.rmSync(raw, { force: true }); }
  }
  return out;
}

// The proposed sequence.
//   mode "order":       the clips stay exactly as the person placed them, nothing is trimmed, nothing is dropped; only the joins are chosen.
//   mode "intelligent": black frames at the very start / end are trimmed (only where the sound there is silent too); a clip that is almost the
//                       same as another one is left out (shown, and can be put back); the order follows creation dates when the files carry
//                       them, otherwise the next clip is the one that looks most like where the last one ended.
// clips: [{ id, name, duration, a: analyseClip result }]; look: the look id (decides the join style)
function buildPlan(clips, { mode = "order", look = "pixelate", defaultJoin = "fade" } = {}) {
  const n = clips.length;
  const trims = clips.map((c) => {
    let start = 0, end = c.duration, why = [];
    if (mode === "intelligent") {
      const m = c.a.measure || {}, black = m.blackAt || [], silent = m.silentAt || [];
      const quiet = (a, b) => !m.audio || silent.some(([s, e]) => s <= a + 0.05 && e >= b - 0.05);
      const lead = black.find(([s]) => s <= 0.1), tail = black.find(([, e]) => e >= c.duration - 0.1);
      if (lead && lead[1] <= 3 && lead[1] - lead[0] >= 0.3 && quiet(0, lead[1])) { start = lead[1]; why.push(`black start trimmed (${(lead[1]).toFixed(1)} s)`); }
      if (tail && c.duration - tail[0] <= 3 && c.duration - tail[0] >= 0.3 && quiet(tail[0], c.duration)) { end = tail[0]; why.push(`black end trimmed (${(c.duration - tail[0]).toFixed(1)} s)`); }
    }
    return { start: r2(start), end: r2(end), why };
  });
  // near duplicates (intelligent mode only drops them; order mode only says so)
  const dup = clips.map(() => null);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const d = distance(clips[i].a.measure?.thumbs?.[1], clips[j].a.measure?.thumbs?.[1]), same = Math.abs(clips[i].duration - clips[j].duration) < 0.6;
    if (d != null && d < 4 && same && dup[j] == null) dup[j] = i;
  }
  let order = clips.map((_, i) => i);
  const dated = clips.filter((c) => c.a.created).length === n && new Set(clips.map((c) => c.a.created)).size > 1;
  let how = "your order";
  if (mode === "intelligent" && n > 1) {
    if (dated) { order.sort((x, y) => clips[x].a.created - clips[y].a.created); how = "recording date"; }
    else { // keep the first clip first, then always the clip that looks most like where the last one ended
      const left = new Set(order.slice(1)), seq = [0];
      while (left.size) {
        const last = clips[seq[seq.length - 1]].a.measure?.thumbs?.[2];
        let best = null, bd = Infinity;
        for (const k of left) { const d = distance(last, clips[k].a.measure?.thumbs?.[0]); const v = d == null ? 999 : d; if (v < bd) { bd = v; best = k; } }
        seq.push(best); left.delete(best);
      }
      order = seq; how = "visual continuity";
    }
  }
  const items = order.map((i, pos) => {
    const c = clips[i], t = trims[i], include = !(mode === "intelligent" && dup[i] != null);
    return { clip: i, id: c.id, name: c.name, start: t.start, end: t.end, duration: r2(t.end - t.start), include,
      why: [...t.why, ...(dup[i] != null ? [`almost the same picture as "${clips[dup[i]].name}"${mode === "intelligent" ? ", left out (tick to put back)" : " (kept, you chose the order)"}`] : [])] };
  });
  addJoins(items, clips, { look, defaultJoin });
  const used = items.filter((x) => x.include);
  return { mode, order: how, items, seconds: lengthOf(items), included: used.length, skipped: items.length - used.length };
}

const lengthOf = (items) => r2(items.filter((x) => x.include).reduce((a, x) => a + x.duration - (x.join ? x.join.duration : 0), 0));

// the join into each included clip, from what sits at the two ends of the neighbouring clips
function addJoins(items, clips, { look = "pixelate", defaultJoin = "fade" } = {}) {
  const used = items.filter((x) => x.include);
  const fadeFor = (a, b) => Math.max(0.15, Math.min(0.6, Math.min(a.duration, b.duration) * 0.3));
  used.forEach((it, k) => {
    if (!k) { it.join = null; return; }
    const prev = used[k - 1], A = clips[prev.clip].a, B = clips[it.clip].a;
    const d = distance(A.measure?.thumbs?.[2], B.measure?.thumbs?.[0]);
    const speech = (A.speechAtEnd && prev.end >= clips[prev.clip].duration - 0.5) || (B.speechAtStart && it.start <= 0.5);
    let type = defaultJoin, dur = fadeFor(prev, it), note;
    if (speech) { type = "fade"; dur = Math.min(dur, 0.25); note = "speech or sound at the join: short crossfade, nothing is cut through"; }
    else if (d != null && d < 18) { type = "dissolve"; note = "the two pictures are alike: a soft dissolve"; }
    else note = "a new scene: the filter's own transition";
    it.join = { type, duration: r2(dur), note, similarity: d == null ? null : Math.round(Math.max(0, 1 - d / 120) * 100) };
  });
  items.filter((x) => !x.include).forEach((x) => { x.join = null; });
  return items;
}

// ---------- technical checks on the finished file (creative quality is not judged here) ----------
// expect: { seconds, width, height, hadSound (any source had sound and it is kept), music, clips }
async function qc(file, { FFMPEG = "ffmpeg", expect }) {
  const m = await clipcheck.measure(file, { FFMPEG });
  const checks = [], add = (id, label, level, detail) => checks.push({ id, label, level, detail });
  add("readable", "Video readable", m.video && m.decoded !== false && !m.damage ? "pass" : "fail", m.video ? (m.damage ? `${m.damage} decoding errors` : `${m.width}×${m.height}`) : "No video stream");
  add("size", "Resolution", m.width === expect.width && m.height === expect.height ? "pass" : "warning", `${m.width}×${m.height}, expected ${expect.width}×${expect.height}`);
  add("fps", "Frame rate", m.fps && Math.abs(m.fps - (expect.fps || 30)) < 1 ? "pass" : "warning", m.fps ? `${m.fps} fps` : "unknown");
  add("duration", "Duration", Math.abs(m.duration - expect.seconds) <= 0.5 ? "pass" : "fail", `${m.duration} s, plan ${expect.seconds} s`);
  add("black", "Black frames", m.black > 0.4 ? "warning" : "pass", m.black > 0.4 ? `${m.black} s of black` : "none");
  add("frozen", "Frozen frames", m.frozen > 0.8 ? "warning" : "pass", m.frozen > 0.8 ? `${m.frozen} s frozen (may be in the source)` : "none");
  // flicker: how much the average brightness jumps from one frame to the next (first minute, a few hundred frames). A strong look can do this on purpose, so it is a warning at most
  try {
    const r = await ff(FFMPEG, ["-hide_banner", "-t", "60", "-i", file, "-an", "-vf", "scale=160:-2,format=gray,signalstats,metadata=print:key=lavfi.signalstats.YAVG", "-f", "null", "-"]);
    const y = [...r.err.matchAll(/YAVG=([\d.]+)/g)].map((x) => +x[1]);
    let jump = 0; for (let i = 1; i < y.length; i++) jump = Math.max(jump, Math.abs(y[i] - y[i - 1]));
    if (y.length > 2) add("flicker", "Brightness flicker", jump > 25 ? "warning" : "pass", jump > 25 ? `brightness jumps by ${r2(jump)} (of 255) between two frames: check the settings (may be in the source or intended)` : `largest jump ${r2(jump)} of 255`);
  } catch { /* an unreadable file is already reported above */ }
  if (expect.hadSound || expect.music) {
    add("audio", "Audio present", m.audio ? "pass" : "fail", m.audio ? "yes" : "missing");
    if (m.audio) {
      add("silent", "Not silent", m.peak != null && m.peak > -50 ? "pass" : "fail", m.peak != null ? `peak ${m.peak} dB` : "unknown");
      add("clipping", "No clipping", (m.fullScale || 0) > 0 || (m.peak != null && m.peak >= -0.1) ? "warning" : "pass", m.peak != null ? `peak ${m.peak} dB` : "unknown");
      // do sound and picture end together? (decode each on its own and read the end time ffmpeg reports)
      const t = async (a) => { const r = await ff(FFMPEG, ["-hide_banner", "-stats", "-i", file, ...a, "-f", "null", "-"]); const all = [...r.err.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop(); return all ? +all[1] * 3600 + +all[2] * 60 + +all[3] : null; };
      const [v, a] = [await t(["-an"]), await t(["-vn"])];
      if (v != null && a != null) add("sync", "Audio and video end together", Math.abs(v - a) <= 0.15 ? "pass" : "warning", `video ${r2(v)} s, audio ${r2(a)} s`);
    }
  } else add("audio", "Audio", "info", m.audio ? "present" : "none (the source had none and no music was added)");
  add("order", "Clip order", "info", `${expect.clips} clip${expect.clips > 1 ? "s" : ""} joined as planned (checked from the plan's lengths, not by comparing pictures)`);
  return { checks, worst: checks.some((c) => c.level === "fail") ? "fail" : checks.some((c) => c.level === "warning") ? "warning" : "pass", measured: { duration: m.duration, peak: m.peak ?? null, fps: m.fps } };
}

module.exports = { analyseClip, buildPlan, addJoins, lengthOf, qc, distance };
