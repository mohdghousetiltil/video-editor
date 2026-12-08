// Restyle filters: one or more videos become one video with a chosen FILTER, with the ORIGINAL SOUND kept, and optional soft background
// music at about 15-20% of the original sound that rises in quiet parts and drops under voices. Local ffmpeg only: nothing is paid for.
// These are filters, not AI restyling (see lib/restyle-profiles.js for the difference).
//
// What "merge intelligently" means here (so the page can say it honestly):
//   - every clip is fitted to one picture size (a blurred copy of the clip fills the bars, nothing is cropped away unless the shape already matches),
//   - every clip gets the same filter, and the join between two clips uses a transition that suits it,
//   - sound is crossfaded with the picture; loudness is only evened out between clips when asked,
//   - a clip with no sound stays silent instead of breaking the join.
// What "music knows where to rise and fall" means: the original sound is measured every 0.1 s; where a voice or loud sound is
// present the music sits at `level` (default 18%) of it, in real gaps it rises (up to 3 x, never above 60%), it drops quickly when
// sound starts and comes back slowly (with a short hold, so short pauses between words do not make it pump).
const fs = require("fs");
const path = require("path");
const filters = require("./filters");
const G = require("./grade");

const { FILTERS } = require("./restyle-profiles");
// per filter: the join that suits it, and the music it gets when "match" is chosen
const TRANS = { none: ["fade", "soft"], pixelate: ["pixelize", "soft"], mosaic: ["pixelize", "soft"], poster: ["smoothleft", "lofi"], print: ["wipeleft", "energetic"], grade: ["fadeblack", "cinematic"], vhs: ["fadeblack", "lofi"], grain: ["fade", "soft"], sepia: ["dissolve", "ambient"], mono: ["dissolve", "ambient"], glitch: ["hlslice", "energetic"] };
const LOOKS = Object.fromEntries(Object.entries(FILTERS).map(([k, p]) => [k, { label: p.label, transition: TRANS[k][0], music: TRANS[k][1] }]));
const ASPECTS = { "9:16": [9, 16], "16:9": [16, 9], "1:1": [1, 1] };
const MAX_CLIPS = 8, MAX_CLIP_SECS = 15 * 60, MAX_TOTAL_SECS = 25 * 60;
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

// size of the picture: `size` is the short side; auto follows the first clip
function canvas(aspect, size, first) {
  const key = ASPECTS[aspect] ? aspect : first && first.h > first.w ? "9:16" : "16:9";
  const [a, b] = ASPECTS[key];
  return { key, W: even(a >= b ? (size * a) / b : size), H: even(a >= b ? size : (size * b) / a) };
}

// fit one input into the picture; a blurred copy of itself fills the bars when the shape differs
function fitChain(i, c, W, H, fps) {
  const near = Math.abs(c.w / c.h - W / H) / (W / H) < 0.06;
  return near
    ? `[${i}:v]fps=${fps},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,setpts=PTS-STARTPTS[fit${i}]`
    : `[${i}:v]fps=${fps},split[bs${i}][fg${i}];[bs${i}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=24,eq=brightness=-0.12:saturation=0.9[bg${i}];` +
      `[fg${i}]scale=${W}:${H}:force_original_aspect_ratio=decrease[fr${i}];[bg${i}][fr${i}]overlay=(W-w)/2:(H-h)/2,setsar=1,setpts=PTS-STARTPTS[fit${i}]`;
}
// the finished video keeps the first clip's frame rate (30 when it is unknown)
const frameRate = (c) => { const r = +(c && c.fps); return r >= 10 && r <= 60 ? r : 30; };

// ---------- music that follows the sound ----------
const HOP = 0.1; // seconds per measurement
const dbOf = (x) => 20 * Math.log10(Math.max(x, 1e-6));
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : -120; };

// RMS level in dB of every 0.1 s window of mono samples
function levelsDb(samples, sr) {
  const win = Math.max(1, Math.round(sr * HOP)), n = Math.floor(samples.length / win), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * win, e = j + win; j < e; j++) s += samples[j] * samples[j];
    out[i] = dbOf(Math.sqrt(s / win));
  }
  return out;
}

// -> per 0.1 s: the music's level as a fraction of the original sound's level.
// `level` is the share while sound is present (0.15-0.20 is the brief); in gaps it rises to min(0.6, 3 x level).
function plan(origDb, { level = 0.18, duck = true } = {}) {
  level = Math.max(0.04, Math.min(0.5, level));
  // quiet speech still counts as sound (down to -70 dB); only a file with practically nothing in it is treated as silent
  const active = Array.from(origDb).filter((x) => x > -70);
  const silentSource = active.length < Math.max(5, origDb.length * 0.04) || pct(active, 0.9) < -62;
  // sound that never stops and hardly changes is most likely music already: add much less on top of it
  const sd = (() => { const m = active.reduce((a, x) => a + x, 0) / (active.length || 1); return Math.sqrt(active.reduce((a, x) => a + (x - m) ** 2, 0) / (active.length || 1)); })();
  const continuous = !silentSource && active.length > origDb.length * 0.92 && sd < 4;
  if (continuous) level = Math.max(0.03, level * 0.35);
  const n = origDb.length, boost = duck ? Math.min(0.6, level * 3) : level, target = new Float32Array(n);
  const ref = silentSource ? -20 : pct(active, 0.9);
  for (let i = 0; i < n; i++) {
    if (silentSource) { target[i] = 1; continue; }
    if (!duck) { target[i] = level; continue; }
    const p = Math.max(0, Math.min(1, (origDb[i] - ref + 30) / 16)); // below -30 dB under the loud parts: a gap; above -14: sound
    target[i] = Math.exp(Math.log(boost) * (1 - p) + Math.log(level) * p) * (origDb[i] > ref - 3 ? 0.85 : 1); // a little lower again in loud speech
  }
  // hold: a pause shorter than 0.6 s does not bring the music back up; and it ducks 0.1 s before a sound lands
  const held = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = Infinity; for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 1); k++) m = Math.min(m, target[k]); held[i] = m; }
  // fast down, slow up
  const down = 1 - Math.exp(-HOP / 0.12), up = 1 - Math.exp(-HOP / 0.45), gains = new Float32Array(n);
  let prev = n ? held[0] : level;
  for (let i = 0; i < n; i++) { prev += (held[i] - prev) * (held[i] < prev ? down : up); gains[i] = prev; }
  let gap = 0;
  for (let i = 0; i < n; i++) if (gains[i] > (level + boost) / 2) gap++;
  return { gains, refDb: ref, silentSource, continuous, level, boost, gapSeconds: duck ? +(gap * HOP).toFixed(1) : 0 };
}

// the gain curve as 2000 Hz stereo float samples (what ffmpeg multiplies the music by).
// scale: the music's own loudness fixed so that gain 1.0 = the original sound's level; fades in 1 s, out 2 s
function envelopeBuffer(gains, { scale = 1, seconds, rate = 2000 } = {}) {
  const n = Math.max(1, Math.ceil(seconds * rate)), buf = Buffer.alloc(n * 8);
  for (let j = 0; j < n; j++) {
    const t = j / rate, pos = t / HOP - 0.5, i = Math.max(0, Math.min(gains.length - 1, Math.floor(pos))), k = Math.min(gains.length - 1, i + 1);
    const f = Math.max(0, Math.min(1, pos - i)), g = gains.length ? gains[i] * (1 - f) + gains[k] * f : 1;
    const fade = Math.max(0, Math.min(1, t / 1, (seconds - t) / 2));
    const v = Math.min(6, g * scale * fade);
    buf.writeFloatLE(v, j * 8); buf.writeFloatLE(v, j * 8 + 4);
  }
  return buf;
}

// How loud the music has to be made so that gain 1.0 sits at the original sound's level
function musicScale(musicDb, plan0) {
  const rms = Math.pow(10, pct(Array.from(musicDb).filter((x) => x > -60), 0.9) / 20) || 0.1;
  const target = plan0.silentSource ? 0.12 : Math.pow(10, plan0.refDb / 20); // no sound in the video: music alone, at a comfortable level
  return Math.max(0.05, Math.min(12, target / rms));
}

// ---------- the render ----------
const readRaw = (file) => { const b = fs.readFileSync(file); return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)); };
const sec = (n) => n.toFixed(3);

// clips: [{ file (name inside dir), duration, w, h, audio }]; music: { file } | null
// -> { file: "short.mp4", width, height, seconds, look, transition, music: {...} | null, clips: n, notes: [...] }
// keepOriginal (default true): the original sound stays as it is. origVolume 1 = untouched. matchLevels (default false): even out the loudness
// between clips before the join (a disclosed gain of at most 6 dB). duck (default true): the music follows the sound. finalGainDb: a last volume change.
async function render({ run, dir, clips, look, aspect = "auto", size = 1080, transition = "auto", joins = null, music = null, level = 0.18, keepOriginal = true, origVolume = 1, matchLevels = false, duck = true, finalGainDb = 0, settings = {}, grade = null, quality = "standard", onStep = () => {} }) {
  if (!LOOKS[look]) throw new Error("Choose a filter.");
  if (!clips.length) throw new Error("Add at least one video.");
  if (clips.length > MAX_CLIPS) throw new Error(`Up to ${MAX_CLIPS} videos at a time.`);
  const cs = clips.map((c) => { const st = Math.max(0, +c.start || 0), end = Math.min(c.end || c.duration, c.duration, st + MAX_CLIP_SECS); return { ...c, st, d: Math.max(0.5, end - st), audio: c.audio && keepOriginal }; });
  if (cs.reduce((a, c) => a + c.d, 0) > MAX_TOTAL_SECS) throw new Error(`Together the videos are longer than ${MAX_TOTAL_SECS / 60} minutes. Use fewer or shorter ones.`);
  // "source" quality keeps the first clip's own resolution (up to 2160) and compresses much less
  const { W, H, key } = canvas(aspect, quality === "source" ? even(Math.min(2160, cs[0].w, cs[0].h)) : size, cs[0]);
  const notes = [];
  const n = cs.length, multi = n > 1;

  // sound level of every clip, so the join does not jump (a gentle gain only)
  onStep("Measuring the sound");
  for (const c of cs) {
    c.gain = 0;
    if (!c.audio) continue;
    const log = await run(["-y", "-ss", sec(c.st), "-t", sec(c.d), "-i", c.file, "-vn", "-af", "volumedetect", "-f", "null", "-"], dir).catch(() => "");
    const mean = parseFloat((String(log).match(/mean_volume:\s*(-?[\d.]+) dB/) || [])[1]), peak = parseFloat((String(log).match(/max_volume:\s*(-?[\d.]+) dB/) || [])[1]);
    if (Number.isFinite(peak) && peak < -50) { c.audio = false; notes.push(`${path.basename(c.name || c.file)} has no real sound, so it stays silent.`); continue; }
    // toward an average level of -20 dB, at most 6 dB either way and never pushing the loudest part past -1 dB
    if (matchLevels && multi && Number.isFinite(mean)) { const g = Math.min(Math.max(-6, Math.min(6, -20 - mean)), Number.isFinite(peak) ? -1 - peak : 6); c.gain = Math.abs(g) < 0.8 ? 0 : +g.toFixed(1); }
  }

  // the join into every clip after the first: from the plan (joins[k] = the join into clip k), else one the look suits
  const tr0 = transition === "cut" ? "cut" : transition && transition !== "auto" ? transition : LOOKS[look].transition;
  const minD = Math.min(...cs.map((c) => c.d)), fade0 = Math.max(0.2, Math.min(0.6, minD * 0.3));
  const J = cs.map((c, k) => {
    if (!k) return null;
    const j = joins && joins[k] ? joins[k] : { type: tr0, duration: fade0 };
    const cut = j.type === "cut"; // a cut is a very short fade, so one code path joins picture and sound
    return { type: cut ? "fade" : j.type, d: Math.max(0.05, Math.min(cut ? 0.05 : j.duration, cs[k - 1].d * 0.45, c.d * 0.45)) };
  });
  const tr = J[1] ? J[1].type : "none", fade = J[1] ? J[1].d : 0;

  const fps = frameRate(cs[0]), set = filters.settings(look, settings);
  // what the look needs made first (a palette, a dot screen, a font), and for beat-synced glitch the burst times from the sound
  const assets = [], bursts = [];
  for (const [i, c] of cs.entries()) {
    assets.push(await filters.prepare({ run, dir, look, set, input: c.file, start: c.st, duration: c.d, W, H, id: i }));
    if (look !== "glitch" || set.sync === "steady") { bursts.push(null); continue; }
    let times = i ? [0] : [];
    if (c.audio) {
      await run(["-y", "-ss", sec(c.st), "-t", sec(c.d), "-i", c.file, "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", `beat${i}.raw`], dir);
      times = filters.beatTimes(levelsDb(readRaw(path.join(dir, `beat${i}.raw`)), 8000), { cut: i > 0 });
      fs.rmSync(path.join(dir, `beat${i}.raw`), { force: true });
    }
    if (!times.length) notes.push(`${path.basename(c.name || c.file)}: no beats found in the sound, so the glitch bursts are evenly spread.`);
    bursts.push(times.length ? times : null);
  }

  // colour grading: decided per shot, baked to one LUT each, applied in the same pass as everything else
  let shots = null;
  if (grade?.spec?.on) {
    onStep("Looking at the colours");
    shots = grade.shots || await G.plan({ run, dir, spec: grade.spec, clips: cs.map((c, i) => ({ id: c.id || String(i), name: c.name, file: c.file, start: c.st, duration: c.d })) });
    shots.forEach((sh, i) => { if (sh.graded) fs.writeFileSync(path.join(dir, `grade${i}.cube`), G.bake(grade.spec.params, { strength: grade.spec.strength, match: sh.match, lut: grade.lut })); });
  }

  const f = [];
  cs.forEach((c, i) => {
    f.push(fitChain(i, c, W, H, fps));
    const sh = shots?.[i];
    let from = `[fit${i}]`;
    if (sh?.graded) { f.push(G.chain(from, `[gd${i}]`, { cube: `grade${i}.cube`, params: grade.spec.params, strength: grade.spec.strength, probe: sh.probe, W, H, seed: 7 + i, n: i })); from = `[gd${i}]`; }
    // an ungraded shot beside graded ones still has to end up in the same Rec.709 as the rest
    else if (sh && !sh.probe.hdr && (sh.probe.matrix !== "bt709" || sh.probe.range !== "tv")) { f.push(`${from}scale=in_color_matrix=${sh.probe.matrix}:in_range=${sh.probe.range}:out_color_matrix=bt709:out_range=tv,format=yuv420p[gd${i}]`); from = `[gd${i}]`; }
    f.push(filters.chain(look, from, `[lk${i}]`, { W, H, dur: c.d, fps, seed: 3 + i, set, assets: assets[i], bursts: bursts[i], n: i }));
    f.push(c.audio
      ? `[${i}:a]aresample=48000,${c.mono ? "pan=stereo|c0=c0|c1=c0" : "aformat=sample_fmts=fltp:channel_layouts=stereo"}${c.gain ? `,volume=${c.gain}dB,alimiter=limit=0.97` : ""}${origVolume !== 1 ? `,volume=${origVolume}` : ""},apad,atrim=0:${sec(c.d)},asetpts=PTS-STARTPTS[au${i}]`
      : `anullsrc=r=48000:cl=stereo,atrim=0:${sec(c.d)},asetpts=PTS-STARTPTS[au${i}]`);
  });
  let total;
  if (n === 1) { f.push("[lk0]null[vo]", "[au0]anull[ao]"); total = cs[0].d; }
  else {
    let acc = cs[0].d, vp = "[lk0]", ap = "[au0]";
    for (let i = 1; i < n; i++) {
      const vo = i === n - 1 ? "[vo]" : `[vx${i}]`, ao = i === n - 1 ? "[ao]" : `[ax${i}]`, j = J[i];
      f.push(`${vp}[lk${i}]xfade=transition=${j.type}:duration=${sec(j.d)}:offset=${sec(acc - j.d)}${vo}`, `${ap}[au${i}]acrossfade=d=${sec(j.d)}:c1=tri:c2=tri${ao}`);
      vp = vo; ap = ao; acc += cs[i].d - j.d;
    }
    total = acc;
  }

  const final = music ? "styled.mp4" : "short.mp4";
  onStep(n > 1 ? `Restyling and joining ${n} videos` : "Restyling the video");
  const enc = ["-c:v", "libx264", "-preset", quality === "source" ? "medium" : "veryfast", "-crf", quality === "source" ? "16" : "20", "-pix_fmt", "yuv420p", ...(shots ? G.TAGS : []), "-r", String(fps), "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart"];
  await run(["-y", ...cs.flatMap((c) => ["-ss", sec(c.st), "-t", sec(c.d), "-i", c.file]), "-filter_complex", f.join(";"), "-map", "[vo]", "-map", "[ao]", ...enc, final], dir);

  let mres = null;
  if (music) {
    onStep("Placing the music");
    await run(["-y", "-i", "styled.mp4", "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", "orig.raw"], dir);
    await run(["-y", "-stream_loop", "-1", "-i", music.file, "-t", sec(Math.min(total, 120)), "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", "music.raw"], dir);
    const p = plan(levelsDb(readRaw(path.join(dir, "orig.raw")), 8000), { level, duck });
    const scale = musicScale(levelsDb(readRaw(path.join(dir, "music.raw")), 8000), p);
    fs.writeFileSync(path.join(dir, "env.raw"), envelopeBuffer(p.gains, { scale, seconds: total }));
    await run(["-y", "-i", "styled.mp4", "-stream_loop", "-1", "-i", music.file, "-f", "f32le", "-ar", "2000", "-ac", "2", "-i", "env.raw",
      "-filter_complex", `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${sec(total)},asetpts=PTS-STARTPTS[mu];` +
        `[2:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${sec(total)},asetpts=PTS-STARTPTS[ev];` +
        `[mu][ev]amultiply[mm];[0:a][mm]amix=inputs=2:normalize=0:duration=first${finalGainDb ? `,volume=${finalGainDb}dB` : ""},alimiter=limit=0.97[ao]`,
      "-map", "0:v", "-map", "[ao]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", sec(total), "-movflags", "+faststart", "short.mp4"], dir);
    mres = { level: p.level, gapLevel: duck ? p.boost : p.level, silentSource: p.silentSource, continuous: p.continuous, ducking: duck, gapSeconds: p.gapSeconds, name: music.name || "" };
    for (const x of ["orig.raw", "music.raw", "env.raw", "styled.mp4"]) fs.rmSync(path.join(dir, x), { force: true });
  }
  // measure the finished video shot by shot, so the report is about the real picture
  let graded = null;
  if (shots) {
    onStep("Checking the colours");
    let at = 0;
    for (let i = 0; i < n; i++) {
      const lead = i ? J[i].d : 0, tail = i < n - 1 ? J[i + 1].d : 0;
      if (i) at += cs[i - 1].d - J[i].d;
      if (shots[i].before) shots[i].after = await G.analyse(run, dir, { file: "short.mp4", start: +(at + lead).toFixed(3), duration: +Math.max(0.3, cs[i].d - lead - tail).toFixed(3), probe: { matrix: "bt709" }, tag: "af" + i });
      fs.rmSync(path.join(dir, `grade${i}.cube`), { force: true });
    }
    graded = {
      version: G.VERSION, spec: grade.spec, input: "SDR Rec.709", output: "Rec.709, studio range",
      shots: shots.map((s) => ({ name: s.name, graded: s.graded, note: s.note, correction: s.match })),
      checks: shots.flatMap((s) => (s.graded && s.after ? G.checks(s.before, s.after, s.name) : [])),
      spread: G.spread(shots),
    };
  }
  return { grade: graded, file: "short.mp4", width: W, height: H, aspect: key, fps, settings: set, seconds: +total.toFixed(2), look, transition: tr, fade: +fade.toFixed(2), joins: J.slice(1).map((j) => ({ type: j.type, seconds: +j.d.toFixed(2) })), clips: n, music: mres, notes,
    keepOriginal, origVolume, finalGainDb, matchLevels, matched: cs.filter((c) => c.gain).map((c) => ({ name: c.name || c.file, gainDb: c.gain })) };
}

module.exports = { LOOKS, ASPECTS, MAX_CLIPS, MAX_CLIP_SECS, MAX_TOTAL_SECS, canvas, fitChain, frameRate, levelsDb, plan, envelopeBuffer, musicScale, render };
