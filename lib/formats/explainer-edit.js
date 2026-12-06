// The edit of a 2.5D Story Explainer film, used by the stitcher (routes/story.js): each generated clip is cut into its
// shots (closer framings by cropping, push-ins, pull-outs and pans made here), the narration's phrases are captioned,
// sound events are placed where the shot plan puts the contact, and one frame-based timeline records all of it.
// After the film: a contact sheet, a phone-size sheet and a shot-by-shot report. Nothing here calls a paid model, and
// nothing is ever regenerated.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { FRAMINGS, FOCUS, MOVES, phrases, sourceSummary } = require("./explainer");
const audio = require("./explainer-sound");
const gfx = require("./explainer-graphics");

const LEAD = 0.06, BREATH = 0.18, TAIL = 0.5; // narration offset inside a clip; pause after it; the film's last breath
const { MAX_CROP, MOVE_ZOOM, crop } = gfx;
const clean = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = (v) => +Number(v).toFixed(3);

// what the page sent with the stitch, checked: one entry per clip
function read(raw, clips) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.takes) || raw.takes.length !== clips) return null;
  const takes = raw.takes.map((t) => (Array.isArray(t && t.shots) ? t.shots : []).slice(0, 3).map((s) => ({
    id: clean(s.id, 12), seconds: clamp(Number(s.seconds) || 2, 0.8, 12), narration: clean(s.narration, 600), framing: FRAMINGS[s.framing] ? s.framing : "medium",
    focus: FOCUS[s.focus] ? s.focus : "center", move: MOVES[s.move] ? s.move : "static", why: clean(s.why, 140), direction: clean(s.direction, 60), stress: clean(s.stress, 30),
    title: clean(s.title, 60), idea: clean(s.idea, 200), world: clean(s.world, 40), cast: (Array.isArray(s.cast) ? s.cast : []).slice(0, 3).map((c) => clean(c, 40)), hero: !!s.hero,
    action: (Array.isArray(s.timeline) ? s.timeline : []).slice(0, 6).map((x) => ({ from: Number(x.from) || 0, to: Number(x.to) || 0, what: clean(x.what, 140) })),
    hold: Number(s.acting && s.acting.hold) || 0,
    look: clean(s.look, 120), moves: (Array.isArray(s.moves) ? s.moves : []).slice(0, 2).map((x) => clean(x, 90)).filter(Boolean),
    gesture: s.gesture && s.gesture.kind ? { kind: clean(s.gesture.kind, 12), target: clean(s.gesture.target, 80) } : null,
    marks: (Array.isArray(s.marks) ? s.marks : []).slice(0, 3).map((m, k) => gfx.mark(m, k)).filter(Boolean),
    fx: s.fx && /^[\w-]{1,40}$/.test(s.fx.name || "") ? { name: s.fx.name, at: clamp(Number(s.fx.at) || 0, 0, 12), event: clean(s.fx.event, 120) } : null,
  })));
  if (takes.some((t) => !t.length)) return null;
  // a highlighted word is for emphasis: never on two clips running
  let lit = false;
  for (const t of takes) { if (lit) for (const s of t) s.stress = ""; lit = t.some((s) => s.stress && s.narration.toLowerCase().includes(s.stress.toLowerCase())); }
  return {
    takes, width: raw.height === 1280 ? 720 : 1080, height: raw.height === 1280 ? 1280 : 1920, fps: raw.fps === 24 ? 24 : 30,
    captions: ["phrase", "short", "off"].includes(raw.captions) ? raw.captions : "phrase",
    title: clean(raw.title, 80), category: clean(raw.category, 40),
    sound: audio.mode(raw.sound), music: clean(raw.music, 20),
    // what the user picked in the page's own sound controls; null where they left the choice to the format
    chosen: { music: clean(raw.chosen && raw.chosen.music, 20) || null, ambience: clean(raw.chosen && raw.chosen.ambience, 20) || null, sfx: raw.chosen && raw.chosen.sfx === false ? false : null },
    worlds: (Array.isArray(raw.worlds) ? raw.worlds : []).slice(0, 5).map((w) => ({ id: clean(w.id, 40), text: clean(w.text, 400) })),
    cast: (Array.isArray(raw.cast) ? raw.cast : []).slice(0, 5).map((c) => ({ id: clean(c.id, 40), name: clean(c.name, 80), approved: c.approved === true })),
    sources: (Array.isArray(raw.sources) ? raw.sources : []).slice(0, 30).map((c) => ({ id: clean(c.id, 8), claim: clean(c.claim, 300), title: clean(c.title, 200),
      url: /^https?:\/\//.test(c.url || "") ? clean(c.url, 400) : "", support: clean(c.support, 400), certain: c.certain !== false, status: ["found", "verified"].includes(c.status) ? c.status : "needs-checking" })),
  };
}

// the shots of a clip carry the words they cover; when the narration was edited on the page, the new words are shared
// out over the same shots in the old proportions
function shareWords(shots, line) {
  const said = shots.filter((s) => s.narration), joined = said.map((s) => s.narration).join(" ");
  if (line === undefined || clean(line, 2000) === joined) return shots;
  const w = clean(line, 2000).split(" ").filter(Boolean);
  if (!said.length) return shots.map((s, i) => ({ ...s, narration: i === 0 ? w.join(" ") : "" }));
  const total = joined.length || 1;
  let used = 0, acc = 0;
  return shots.map((s) => {
    if (!s.narration) return s;
    acc += s.narration.length + 1;
    const upto = s === said[said.length - 1] ? w.length : Math.min(w.length, Math.round((w.length * acc) / (total + said.length)));
    const part = w.slice(used, upto).join(" ");
    used = upto;
    return { ...s, narration: part };
  });
}

const planned = (shots) => shots.reduce((a, s) => a + s.seconds, 0);
const silentTail = (shots) => (shots.length && !shots[shots.length - 1].narration && shots.some((s) => s.narration) ? shots[shots.length - 1].seconds : 0);

// how long a clip's scene is, and what happens to the voice and the picture to make it so. The pace follows the voice:
// the scene ends shortly after its line, unless the planned action needs longer. fitScene is the stitcher's own rule
// for a line longer than its clip.
function fit(shots, vd, ad, { fitScene, last = false }) {
  const plan = planned(shots), end = last ? TAIL : 0;
  if (!ad) return { D: Math.min(vd || plan, plan + end), tempo: 1, slow: 1, hold: Math.max(0, plan + end - (vd || plan)) };
  const need = ad + BREATH + silentTail(shots) + end;
  const acted = Math.max(0, ...shots.flatMap((s, i) => s.action.map((x) => shots.slice(0, i).reduce((a, p) => a + p.seconds, 0) + x.to)));
  if (!vd || need <= vd) return { D: Math.min(vd || need, Math.max(need, Math.min(plan, acted + 0.2))), tempo: 1, slow: 1, hold: 0 };
  return fitScene(vd, need - 0.35, false);
}

// the pauses in a voice file, so phrase changes can sit on real ones
function pauses(file, FFMPEG = "ffmpeg") {
  return new Promise((resolve) => {
    let err = "";
    const p = spawn(FFMPEG, ["-hide_banner", "-i", file, "-af", "silencedetect=noise=-35dB:d=0.12", "-f", "null", "-"], { windowsHide: true });
    p.stderr.on("data", (d) => (err += d));
    p.on("error", () => resolve([]));
    p.on("close", () => {
      const a = [...err.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => +m[1]), b = [...err.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
      resolve(a.map((s, i) => (b[i] != null ? (s + b[i]) / 2 : null)).filter((t) => t != null && t > 0.15));
    });
  });
}

// split a stretch of speech between pieces of text by their length, each change moved onto a real pause when one is near
function spread(pieces, from, to, stops = []) {
  const sizes = pieces.map((p) => p.length + 1), all = sizes.reduce((a, b) => a + b, 0) || 1;
  let at = from, acc = 0;
  return pieces.map((text, i) => {
    acc += sizes[i];
    let end = i === pieces.length - 1 ? to : from + ((to - from) * acc) / all;
    let anchored = i === pieces.length - 1;
    if (!anchored) {
      const near = stops.filter((t) => Math.abs(t - end) <= 0.45 && t > at + 0.2).sort((a, b) => Math.abs(a - end) - Math.abs(b - end))[0];
      if (near != null) { end = near; anchored = true; }
    }
    const out = { text, start: at, end: Math.max(at + 0.2, end), anchored };
    at = out.end;
    return out;
  });
}

// where each shot of a clip starts and ends in the finished scene. speech = [start, end] of the voice (or null)
function cuts(shots, D, speech, stops = []) {
  if (speech) {
    const said = shots.filter((s) => s.narration);
    const silent = silentTail(shots);
    const spans = spread(said.map((s) => s.narration), speech[0], speech[1], stops);
    let k = 0, at = 0;
    return shots.map((s, i) => {
      const next = i === shots.length - 1 ? D : s.narration ? (i === shots.length - 2 && silent ? Math.max(spans[k].end + 0.05, D - silent) : spans[k].end) : at + s.seconds;
      if (s.narration) k++;
      const out = { start: at, end: clamp(next, at, D) };
      at = out.end;
      return out;
    });
  }
  const total = planned(shots);
  let at = 0;
  return shots.map((s, i) => { const end = i === shots.length - 1 ? D : Math.min(D, at + (s.seconds * D) / total); const out = { start: at, end }; at = end; return out; });
}

// ---------------- the words on screen ----------------
const CAP = { words: 5, chars: 30, hold: 0.85, line: 18 };
const WEAK = /^(a|an|the|of|to|and|or|in|on|at|is|was|for|with|from|its|his|her)$/i;
// a phrase as short readable pieces, never ending a piece on "the" or "of", never more pieces than there is time to read
function pieces(text, seconds) {
  const w = text.split(" ").filter(Boolean);
  const n = Math.min(Math.max(Math.ceil(w.length / CAP.words), Math.ceil(text.length / CAP.chars)), Math.max(1, Math.floor(seconds / CAP.hold)));
  const out = [];
  let from = 0;
  for (let k = n; k > 1 && from < w.length - 1; k--) {
    // the cut that gives an even share, without ending on a weak word or leaving one word alone
    const share = w.slice(from).join(" ").length / k;
    let to = from + 1, best = Infinity;
    for (let x = from + 1; x < w.length; x++) {
      const cost = Math.abs(w.slice(from, x).join(" ").length - share) + (WEAK.test(w[x - 1]) ? 20 : 0) + (x - from < 2 ? 12 : 0) + (w.length - x < 2 ? 12 : 0);
      if (cost < best) { best = cost; to = x; }
    }
    out.push(w.slice(from, to).join(" "));
    from = to;
  }
  out.push(w.slice(from).join(" "));
  return out.filter(Boolean);
}
// "phrase": short pieces of each phrase, timed by the pauses in the voice. "short": one or two words, their timing
// inside the phrase estimated from length (there are no word timestamps to be had). At most one highlighted word a clip.
function captions(shots, times, speech, stops = [], mode = "phrase") {
  if (mode === "off" || !speech) return [];
  const out = [];
  let lit = false;
  const mark = (text, stress) => { if (lit || !stress || !text.toLowerCase().includes(stress)) return false; lit = true; return stress; };
  shots.forEach((s, i) => {
    if (!s.narration) return;
    const from = Math.max(times[i].start, speech[0]), to = Math.min(times[i].end, speech[1]);
    if (to - from < 0.15) return;
    const stress = String(s.stress || "").toLowerCase();
    for (const p of spread(phrases(s.narration).map((x) => x.text), from, to, stops)) {
      if (mode === "phrase") {
        const timed = [];
        for (const c of spread(pieces(p.text, p.end - p.start), p.start, p.end, stops)) { // a piece that would only flash stays with the one before
          const last = timed[timed.length - 1];
          if (last && c.end - c.start < 0.6 && last.text.length + c.text.length < CAP.chars + 6) Object.assign(last, { text: `${last.text} ${c.text}`, end: c.end, anchored: c.anchored }); else timed.push({ ...c });
        }
        for (const c of timed) out.push({ text: c.text, start: c.start, end: c.end, accent: mark(c.text, stress), timing: c.anchored && p.anchored ? "pause" : "phrase" });
        continue;
      }
      const w = p.text.split(" "), groups = [];
      for (let k = 0; k < w.length; k++) {
        const pair = k + 1 < w.length && w[k].length + w[k + 1].length <= 11 && !(stress && (w[k] + w[k + 1]).toLowerCase().includes(stress));
        groups.push(pair ? w[k] + " " + w[++k] : w[k]);
      }
      for (const g of spread(groups, p.start, p.end)) out.push({ text: g.text, start: g.start, end: g.end, accent: mark(g.text, stress), timing: "estimated" });
    }
  });
  return out.map((c) => ({ ...c, text: c.text.replace(/[.,;:—–]+$/, ""), start: r3(c.start), end: r3(c.end) }));
}
function wrap(text, max = CAP.line) {
  const lines = [""];
  for (const w of text.split(" ")) {
    const l = lines[lines.length - 1];
    if (l && l.length + w.length + 1 > max && lines.length < 3) lines.push(w); else lines[lines.length - 1] = l ? l + " " + w : w;
  }
  return lines;
}
// ---------------- the picture: shots cut out of one clip ----------------
// piecewise expression over zoompan's input time
const piece = (times, values) => values.reduceRight((rest, v, i) => (rest === null ? v : `if(lt(it,${times[i].end.toFixed(3)}),${v},${rest})`), null);
function zoomFilter(shots, times, W, H, fps) {
  const first = shots[0];
  if (shots.every((s) => crop(s, first) === 1 && MOVES[s.move] !== "edit")) return ""; // nothing to move: the clip stays untouched
  const z = [], x = [], y = [];
  shots.forEach((s, i) => {
    const t = times[i], p = `clip((it-${t.start.toFixed(3)})/${Math.max(0.1, t.end - t.start).toFixed(3)},0,1)`;
    let base = crop(s, first), zoom = base.toFixed(4), [fx, fy] = FOCUS[s.focus], px = fx.toFixed(3);
    if (s.move === "push-in") zoom = `${base.toFixed(4)}*(1+${MOVE_ZOOM}*${p})`;
    if (s.move === "pull-out") zoom = `${base.toFixed(4)}*(1+${MOVE_ZOOM}*(1-${p}))`;
    if (s.move === "pan-left" || s.move === "pan-right") { zoom = Math.max(base, 1 + MOVE_ZOOM * 1.5).toFixed(4); px = s.move === "pan-right" ? p : `(1-${p})`; }
    z.push(zoom); x.push(`(iw-iw/zoom)*${px}`); y.push(`(ih-ih/zoom)*${fy.toFixed(3)}`);
  });
  // worked at 1.5x so a slow move doesn't shudder from whole-pixel steps
  return `scale=${Math.round(W * 1.5)}:${Math.round(H * 1.5)}:flags=lanczos,zoompan=z='${piece(times, z)}':x='${piece(times, x)}':y='${piece(times, y)}':d=1:s=${W}x${H}:fps=${fps}`;
}
// A shot that would sit frozen for a few seconds gets a slow push in or pull out, made in the edit (free, the picture is only cropped),
// alternating so two neighbours never drift the same way. Shots the video model moves, or that the planner moved, are left alone.
const DRIFT_FROM = 2.2;
function drift(shots, times) {
  if (shots.some((s) => MOVES[s.move] === "model")) return;
  let last = "";
  shots.forEach((s, i) => {
    const t = times[i];
    if (s.move !== "static" || t.end - t.start < DRIFT_FROM) { last = s.move === "static" ? "" : s.move; return; }
    s.move = last === "push-in" ? "pull-out" : "push-in"; s.why = s.why || "slow drift so the picture is never frozen"; s.drifted = true; last = s.move;
  });
}
// cut one prepared scene (n<i>.mp4) into its shots and caption it; returns what was done, in the scene's own time
async function shape(spec, i, { run, dir, FFMPEG, D, slow = 1, hold = 0, tempo = 1, speech = null, line, fonts, clipAudio = false }) {
  const shots = shareWords(spec.takes[i], line);
  const nar = path.join(dir, `nar${i}.mp3`);
  const stops = speech && fs.existsSync(nar) ? (await pauses(nar, FFMPEG)).map((t) => t / tempo) : [];
  const times = cuts(shots, D, speech, stops);
  drift(shots, times);
  const caps = captions(shots, times, speech, stops, spec.captions);
  const { width: W, height: H, fps } = spec;
  // captions and graphics are one subtitle file per scene, drawn on top of the camera's picture
  const planned = gfx.schedule(shots, times, caps, speech);
  await gfx.track(FFMPEG, path.join(dir, `raw${i}.mp4`), planned, slow); // keeps each graphic on its object as the clip moves
  const drawn = gfx.graphicEvents(shots, times, planned, W, H, fps, slow);
  const events = [...(caps.length ? gfx.scrimEvents(W, H, 0, D) : []), ...gfx.captionEvents(caps, W, H, wrap), ...gfx.scaled(drawn.events)];
  const zoom = zoomFilter(shots, times, W, H, fps), magnify = gfx.magnifyFilter(shots, times, planned, W, H, slow);
  const draw = events.length ? `ass=draw${i}.ass:fontsdir=type` : "";
  // libass reads every file in its font folder, so the font gets a folder of its own
  if (draw) { fs.mkdirSync(path.join(dir, "type"), { recursive: true }); fs.copyFileSync(fonts, path.join(dir, "type", "Anton.ttf")); fs.writeFileSync(path.join(dir, `draw${i}.ass`), gfx.script(W, H, events)); }
  const camera = [zoom, `fps=${fps}`].filter(Boolean).join(","), finish = [draw, "format=yuv420p"].filter(Boolean).join(",");
  const video = magnify ? `[0:v]${camera}[cam];${magnify("cam", "mag")};[mag]${finish}[v]` : `[0:v]${camera},${finish}[v]`;
  const modelCamera = MOVES[shots[0].move] === "model";
  const graphics = planned.map((g) => ({ shot: g.shot, type: g.type, label: g.label, on: g.mark.on, target: g.mark.target, status: g.status, start: g.start, end: g.end, timing: g.timing,
    ...(g.path ? { drift: g.drift, lost: g.lost, modelCamera } : {}) }));
  const motion = await gfx.backgroundMotion(FFMPEG, path.join(dir, `raw${i}.mp4`));
  // sound is made after the merge only; what a clip brought is left out unless the user chose to keep it (then faint)
  const own = audio.MODES[spec.sound || audio.DEFAULT_MODE].clips && clipAudio;
  const sound = own ? `[1:a]${slow > 1.001 ? `atempo=${(1 / slow).toFixed(3)},` : ""}aresample=44100,aformat=channel_layouts=stereo,volume=0.15,afade=t=in:d=0.2,apad=whole_dur=${D.toFixed(3)},atrim=0:${D.toFixed(3)},afade=t=out:st=${Math.max(0, D - 0.25).toFixed(3)}:d=0.25[a]`
    : `anullsrc=r=44100:cl=stereo,atrim=0:${D.toFixed(3)}[a]`;
  await run(["-y", "-i", `n${i}.mp4`, ...(own ? ["-i", `raw${i}.mp4`] : []), "-filter_complex", `${video};${sound}`, "-map", "[v]", "-map", "[a]", "-t", D.toFixed(3),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "19", "-c:a", "aac", "-ar", "44100", "-ac", "2", `s${i}.mp4`], dir);
  fs.renameSync(path.join(dir, `s${i}.mp4`), path.join(dir, `n${i}.mp4`));
  fs.rmSync(path.join(dir, `draw${i}.ass`), { force: true });
  fs.rmSync(path.join(dir, "type"), { recursive: true, force: true });
  return { shots, times, captions: caps, graphics, boxes: drawn.boxes, motion, slow, hold, tempo, crops: shots.map((s) => +crop(s, shots[0]).toFixed(2)) };
}

// ---------------- one timeline for the whole film, in seconds and frames ----------------
function timeline(spec, done, at, total, { nativeFps = [] } = {}) {
  const fr = (t) => Math.round(t * spec.fps), span = (a, b) => ({ start: r3(a), end: r3(b), startFrame: fr(a), endFrame: fr(b) });
  const out = { format: "explainer", title: spec.title, fps: spec.fps, nativeFps, size: [spec.width, spec.height], duration: r3(total), shots: [], narration: [], captions: [], graphics: [], boxes: [], motion: [], direction: [], actions: [], sounds: [], camera: [], transitions: [] };
  done.forEach((d, i) => {
    const base = at[i];
    let planAt = 0;
    d.shots.forEach((s, k) => {
      const t = d.times[k], id = s.id || `clip${i + 1}-${k + 1}`;
      out.shots.push({ id, clip: i + 1, title: s.title, focus: s.focus, ...span(base + t.start, base + t.end), framing: s.framing, world: s.world, cast: s.cast, hero: s.hero });
      out.camera.push({ shot: id, move: s.move, why: s.why, direction: s.direction, drifted: !!s.drifted, made: MOVES[s.move] === "model" ? "asked of the video model" : MOVES[s.move] === "edit" ? "made in the edit" : "static", crop: d.crops[k] });
      // the visual plan of the shot, with what it ended up showing
      out.direction.push({ shot: id, look: s.look, gesture: s.gesture, background: s.moves, camera: s.move, caption: s.narration, transition: "cut" });
      if (s.narration) out.narration.push({ shot: id, text: s.narration, ...span(base + t.start, base + t.end) });
      // actions and contact sounds live in the generated picture's own time (stretched if the clip was slowed)
      for (const a of s.action) out.actions.push({ shot: id, what: a.what, ...span(base + (planAt + a.from) * d.slow, base + (planAt + a.to) * d.slow), timing: "planned" });
      if (s.fx) {
        const when = Math.min(total - 0.05, base + clamp((planAt + s.fx.at) * d.slow, 0, d.times[d.times.length - 1].end - 0.1));
        out.sounds.push({ shot: id, fx: s.fx.name, event: s.fx.event, t: r3(when), frame: fr(when), timing: "planned contact time; check it against the picture" });
      }
      planAt += s.seconds;
    });
    for (const g of d.graphics || []) out.graphics.push({ ...g, clip: i + 1, ...(g.start === undefined ? {} : span(base + g.start, base + g.end)) });
    for (const b of d.boxes || []) out.boxes.push({ ...b, start: r3(base + b.start), end: r3(base + b.end) });
    out.motion.push({ clip: i + 1, share: d.motion ?? null, ...span(base, base + d.times[d.times.length - 1].end) });
    for (const c of d.captions) out.captions.push({ clip: i + 1, text: c.text, accent: c.accent, timing: c.timing, ...span(base + c.start, base + c.end) });
    if (i) out.transitions.push({ into: i + 1, type: "cut", t: r3(base), frame: fr(base) });
  });
  return out;
}

// ---------------- after the film: what to look at, and what to change ----------------
const FIX = [
  [/frozen|still|static|barely|little movement/i, "Remake this clip with the timed action stated more physically (start position, contact, result)."],
  [/black/i, "Remake this clip; the picture goes black."],
  [/damage|decod|read/i, "Remake this clip; the file is damaged."],
  [/repeat|same picture/i, "Change the framing of one of the two neighbouring clips, or remake one with a different composition."],
  [/colour|light/i, "Redraw the first frame with the same location reference and lighting as the neighbouring shot."],
];
const fixFor = (problem) => (FIX.find(([re]) => re.test(problem)) || [null, "Look at it; remake only if it really shows."])[1];
const KEEP = "Keep the approved narration, the character design, the location, the hero object and every other shot.";

// picture, continuity and caption warnings: they explain what to look at; nothing is changed because of them
function warnings(tl, spec) {
  const out = [], warn = (area, from, to, text, change) => out.push({ area, from, to, text, change });
  const key = (s) => [s.world, s.framing, [...s.cast].sort().join("+"), s.hero].join("|");
  tl.shots.forEach((s, i) => {
    const p = tl.shots[i - 1];
    if (p && key(p) === key(s)) warn("composition", p.start, s.end, `Shots ${p.id} and ${s.id} have the same place, framing and subject.`, "Change one framing in the shot plan before remaking that clip.");
  });
  for (const c of (spec && spec.cast) || []) {
    const mine = tl.shots.filter((s) => s.cast.includes(c.id));
    if (mine.length > 1 && !c.approved) warn("continuity", mine[0].start, mine[mine.length - 1].end, `${c.name || "A character"} appears in ${mine.length} shots without an approved reference picture, so the look may drift.`, "Draw and approve the character before remaking clips.");
  }
  for (const s of tl.shots) {
    const caps = tl.captions.filter((c) => c.start >= s.start - 0.01 && c.start < s.end);
    if (caps.length && s.cast.length && (s.framing === "extreme" || s.focus === "bottom" || s.focus === "bottom-left" || s.focus === "bottom-right")) warn("captions", s.start, s.end, `The caption in ${s.id} may cover the subject (${s.focus === "center" ? "very close framing" : "subject placed low"}).`, "Check the phone sheet; move the subject up or switch captions off for a clean take.");
  }
  return out;
}

function report(tl, qc, review = null, spec = null, sound = null) {
  const items = [];
  const add = (shot, severity, problem, change, keep = KEEP) => items.push({ shot: shot.id, clip: shot.clip, from: shot.start, to: shot.end, severity, problem, change, keep });
  // what the free checks found in a clip; a quiet shot that was planned quiet is not a fault
  const quiet = (clip) => tl.camera.filter((c) => tl.shots.find((s) => s.id === c.shot && s.clip === clip)).every((c) => c.move === "static") && !tl.actions.some((a) => tl.shots.find((s) => s.id === a.shot && s.clip === clip));
  for (const f of [...((qc && qc.critical) || []), ...((qc && qc.warnings) || [])]) {
    const mine = tl.shots.filter((s) => s.clip === f.shot);
    if (!mine.length || (quiet(f.shot) && /static|still|little movement|barely/i.test(f.problem))) continue;
    add({ ...mine[0], end: mine[mine.length - 1].end }, f.severity === "fail" ? "critical" : "warning", f.problem, fixFor(f.problem));
  }
  for (const x of (review && review.issues) || []) {
    const mine = tl.shots.filter((s) => s.clip === x.scene);
    if (mine.length) add({ ...mine[0], end: mine[mine.length - 1].end }, "ai review", `${x.area}: ${x.problem}`, x.fix || fixFor(x.problem));
  }
  for (const s of tl.shots) {
    const len = s.end - s.start, cam = tl.camera.find((c) => c.shot === s.id);
    if (len < 1) add(s, "warning", `The shot is on screen for only ${len.toFixed(1)} s.`, "Merge it with its neighbour or give its line more words.");
    if (len > 6) add(s, "note", `The shot lasts ${len.toFixed(1)} s.`, "Split its line over a second shot, unless the action needs the time.");
    if (cam && cam.crop >= 1.7) add(s, "note", `This framing is cropped ${cam.crop}x from its clip, so it may look soft.`, "Plan it as its own clip for a sharp close-up.");
    for (const c of tl.captions.filter((c) => c.clip === s.clip && c.start >= s.start - 0.01 && c.start < s.end)) {
      const cps = c.text.length / Math.max(0.1, c.end - c.start);
      if (cps > 24) add({ ...s, start: c.start, end: c.end }, "warning", `The caption "${c.text}" passes at ${Math.round(cps)} characters a second.`, "Use whole-phrase captions, or shorten the line.");
    }
  }
  const manual = ["Character appearance matches the approved reference in every shot", "Each location and the hero object stay the same", "Each action happens as the words say it",
    "The narration is clear, and any sound effect lands on something you can see",
    "Every arrow, ring and label sits on the thing it names, and gestures match the words", "Captions are readable on the phone sheet and cover nothing important"];
  const extra = [...(sound ? audio.check(sound, tl.duration) : []), ...gfx.check(tl), ...warnings(tl, spec)];
  return { issues: items.sort((a, b) => a.from - b.from), warnings: extra, manual, note: "Free checks only measure the files; likeness and story are judged by you, or by the AI review if you switch it on. Nothing was remade." };
}

async function sheets(run, dir, total, fonts) {
  fs.copyFileSync(fonts, path.join(dir, "font.ttf"));
  const stamp = "drawtext=fontfile=font.ttf:text='%{pts\\:hms}':fontsize=h*0.045:fontcolor=white:box=1:boxcolor=black@0.6:x=6:y=6";
  const made = [];
  for (const [file, every, w, h, cols] of [["contact.jpg", 1, 216, 384, 6], ["phone.jpg", 4, 360, 640, 3]]) {
    const n = Math.max(1, Math.ceil(total / every)), rows = Math.ceil(n / cols);
    try {
      await run(["-y", "-i", "final.mp4", "-vf", `fps=1/${every},scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,${stamp},tile=${cols}x${rows}`, "-frames:v", "1", "-q:v", "4", file], dir);
      made.push(file);
    } catch {}
  }
  fs.rmSync(path.join(dir, "font.ttf"), { force: true });
  return made;
}

// everything worth keeping with the production: the sources and their status, and the timeline
function record(spec, tl, extra = {}) {
  return { title: spec.title, category: spec.category, sources: spec.sources, sourceSummary: sourceSummary(spec.sources), timeline: tl, ...extra };
}

module.exports = { LEAD, BREATH, MAX_CROP, read, shareWords, fit, pauses, spread, cuts, pieces, captions, wrap, zoomFilter, drift, shape, timeline, warnings, report, sheets, record };
