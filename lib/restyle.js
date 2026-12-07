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
const { glitchFilter } = require("../glitch");

const { FILTERS } = require("./restyle-profiles");
// per filter: the join that suits it, and the music it gets when "match" is chosen
const TRANS = { pixelate: ["pixelize", "soft"], mosaic: ["pixelize", "soft"], poster: ["smoothleft", "lofi"], print: ["wipeleft", "energetic"], grade: ["fadeblack", "cinematic"], vhs: ["fadeblack", "lofi"], grain: ["fade", "soft"], sepia: ["dissolve", "ambient"], mono: ["dissolve", "ambient"], glitch: ["hlslice", "energetic"] };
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

// the look as a filter chain: `inp` and `out` are labels like [f0]; W x H is the picture, dur the clip's length
function lookChain(look, inp, out, W, H, dur, seed = 3) {
  const mn = Math.min(W, H);
  if (look === "glitch") return glitchFilter(inp, out, W, H, dur, seed);
  if (look === "pixelate") {
    const c = Math.max(4, Math.round(mn / 72));
    return `${inp}scale=${Math.ceil(W / c)}:${Math.ceil(H / c)}:flags=area,eq=saturation=1.3:contrast=1.1,format=rgb24,` +
      `lutrgb=r='trunc(val/40)*40+20':g='trunc(val/40)*40+20':b='trunc(val/40)*40+20',scale=${W}:${H}:flags=neighbor,format=yuv420p${out}`;
  }
  if (look === "mosaic") {
    const c = Math.max(8, Math.round(mn / 40));
    return `${inp}scale=${Math.ceil(W / c)}:${Math.ceil(H / c)}:flags=area,eq=saturation=1.45:contrast=1.12:gamma_g=1.04,format=rgb24,` +
      `lutrgb=r='trunc(val/52)*52+26':g='trunc(val/52)*52+26':b='trunc(val/52)*52+26',scale=${W}:${H}:flags=neighbor,` +
      `drawgrid=w=${c}:h=${c}:t=2:c=black@0.2,drawgrid=w=${c}:h=${c}:t=1:c=white@0.07,format=yuv420p${out}`;
  }
  if (look === "grade") { // a game cut-scene grade: teal shadows, warm highlights, bloom, sharper, vignette
    return `${inp}eq=contrast=1.14:saturation=1.22:gamma=0.97,colorbalance=rs=-0.06:bs=0.1:rh=0.1:bh=-0.08,unsharp=5:5:0.8:5:5:0,split[ci0][ci1];` +
      `[ci1]gblur=sigma=${Math.max(8, Math.round(mn / 50))}[ci2];[ci0][ci2]blend=c0_mode=screen:c0_opacity=0.25:c1_mode=normal:c1_opacity=0:c2_mode=normal:c2_opacity=0,vignette=PI/5,format=yuv420p${out}`;
  }
  if (look === "poster") { // flat colour areas (worked on at half size, where it is also faster) with dark ink lines on top
    const w = even(W / 2), h = even(H / 2);
    return `${inp}scale=${w}:${h}:flags=area,bilateral=sigmaS=6:sigmaR=0.14,eq=saturation=1.55:contrast=1.08:brightness=0.03,` +
      `lutyuv=y='trunc(val/22)*22+11',format=yuv420p,split[an0][an1];` +
      `[an1]edgedetect=mode=wires:low=0.06:high=0.18,negate,format=yuv420p[an2];` +
      `[an0][an2]blend=c0_mode=multiply:c1_mode=normal:c2_mode=normal,scale=${W}:${H}:flags=bicubic,format=yuv420p${out}`;
  }
  if (look === "vhs") { // a camcorder tape: faded colour, colour smear, grain, scanlines, a blinking REC dot
    const g = Math.max(2, Math.round(mn / 360)), r = Math.max(12, Math.round(mn / 45));
    return `${inp}eq=saturation=0.78:contrast=1.08:gamma_r=1.05:gamma_b=0.95,curves=preset=vintage,rgbashift=rh=${g * 2}:bh=-${g * 2},gblur=sigma=${(0.5 + g * 0.3).toFixed(2)},` +
      `noise=alls=16:allf=t+u,drawgrid=w=iw:h=${g * 3}:t=1:c=black@0.18,vignette=PI/4,` +
      `drawbox=x=${Math.round(W * 0.06)}:y=${Math.round(H * 0.05)}:w=${r}:h=${r}:color=red@0.95:t=fill:enable='lt(mod(t,1.2),0.7)',format=yuv420p${out}`;
  }
  if (look === "print") { // few flat colour bands, thick ink, a faint print-dot pattern
    const w = even(W / 2), h = even(H / 2), d = Math.max(6, Math.round(mn / 90));
    return `${inp}scale=${w}:${h}:flags=area,bilateral=sigmaS=5:sigmaR=0.1,eq=saturation=1.8:contrast=1.2,lutyuv=y='trunc(val/42)*42+21',format=yuv420p,split[cm0][cm1];` +
      `[cm1]edgedetect=mode=wires:low=0.05:high=0.15,format=gray,dilation,negate,format=yuv420p[cm2];` +
      `[cm0][cm2]blend=c0_mode=multiply:c1_mode=normal:c2_mode=normal,scale=${W}:${H}:flags=bicubic,drawgrid=w=${d}:h=${d}:t=${Math.max(1, Math.round(d / 4))}:c=black@0.1,format=yuv420p${out}`;
  }
  if (look === "grain") return `${inp}eq=contrast=1.06:saturation=0.95,noise=alls=12:allf=t+u,format=yuv420p${out}`;
  if (look === "sepia") return `${inp}format=rgb24,colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131,format=yuv420p${out}`;
  if (look === "mono") return `${inp}hue=s=0,eq=contrast=1.1,format=yuv420p${out}`;
  return `${inp}null${out}`;
}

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
async function render({ run, dir, clips, look, aspect = "auto", size = 1080, transition = "auto", joins = null, music = null, level = 0.18, keepOriginal = true, origVolume = 1, matchLevels = false, duck = true, finalGainDb = 0, onStep = () => {} }) {
  if (!LOOKS[look]) throw new Error("Choose a filter.");
  if (!clips.length) throw new Error("Add at least one video.");
  if (clips.length > MAX_CLIPS) throw new Error(`Up to ${MAX_CLIPS} videos at a time.`);
  const cs = clips.map((c) => { const st = Math.max(0, +c.start || 0), end = Math.min(c.end || c.duration, c.duration, st + MAX_CLIP_SECS); return { ...c, st, d: Math.max(0.5, end - st), audio: c.audio && keepOriginal }; });
  if (cs.reduce((a, c) => a + c.d, 0) > MAX_TOTAL_SECS) throw new Error(`Together the videos are longer than ${MAX_TOTAL_SECS / 60} minutes. Use fewer or shorter ones.`);
  const { W, H, key } = canvas(aspect, size, cs[0]);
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

  const f = [];
  cs.forEach((c, i) => {
    const near = Math.abs(c.w / c.h - W / H) / (W / H) < 0.06;
    f.push(near
      ? `[${i}:v]fps=30,scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,setpts=PTS-STARTPTS[fit${i}]`
      : `[${i}:v]fps=30,split[bs${i}][fg${i}];[bs${i}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=24,eq=brightness=-0.12:saturation=0.9[bg${i}];` +
        `[fg${i}]scale=${W}:${H}:force_original_aspect_ratio=decrease[fr${i}];[bg${i}][fr${i}]overlay=(W-w)/2:(H-h)/2,setsar=1,setpts=PTS-STARTPTS[fit${i}]`);
    f.push(lookChain(look, `[fit${i}]`, `[lk${i}]`, W, H, c.d, 3 + i));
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
  const enc = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart"];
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
  return { file: "short.mp4", width: W, height: H, aspect: key, seconds: +total.toFixed(2), look, transition: tr, fade: +fade.toFixed(2), joins: J.slice(1).map((j) => ({ type: j.type, seconds: +j.d.toFixed(2) })), clips: n, music: mres, notes,
    keepOriginal, origVolume, finalGainDb, matchLevels, matched: cs.filter((c) => c.gain).map((c) => ({ name: c.name || c.file, gainDb: c.gain })) };
}

module.exports = { LOOKS, ASPECTS, MAX_CLIPS, MAX_CLIP_SECS, MAX_TOTAL_SECS, canvas, lookChain, levelsDb, plan, envelopeBuffer, musicScale, render };
