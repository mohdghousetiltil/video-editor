// Technical quality control: a generated clip is not "good" just because the provider said "completed". It is measured
// with ffmpeg (no AI, no cost) in one decode pass:
//   motion  - average change between frames (luma difference on a small copy): real clips measured 2.1 (a man standing
//             still, an "animated photo") to 14.8 (a real change of action); below 3.0 reads as static
//   tail    - the same over the second half, so a clip that moves at first and then stops is caught
//   frozen  - seconds with no change at all (freezedetect), black - seconds of black frames (blackdetect)
//   dup     - share of frames that repeat the one before
//   damage  - decoding errors ffmpeg reports on the way through
//   audio   - peak, full-scale samples, loudness and silent stretches
//   subject - a second small pass: how much is left moving once a pan or zoom is taken out (camera movement against
//             movement in the picture; an estimate), and short stops in the middle of a movement
// Three severities: "fail" is critical (broken or unusable), "warning" is noticeable but may be fine, "info" is only
// worth knowing. A shot that is meant to be quiet (expect.still) is not marked down for it.
// plus three tiny frames (start, middle, end) used to compare neighbouring clips.
// QC ONLY REPORTS. Nothing here calls a video model, and no caller may remake or replace a clip because of a result:
// remaking is always the user's own click.
const fs = require("fs");
const path = require("path");
const camera = require("./camera");
const crypto = require("crypto");
const { spawn } = require("child_process");

// KEY is part of every content hash, including those the paid AI checks are kept under: never raise it, or finished
// films would be paid for again. A changed motion measurement raises MOTION and only the free pass is repeated.
const KEY = 2, MOTION = 2;
const LIMITS = { motion: 3.0, tail: 2.2, frozen: 0.8, black: 0.4, dup: 0.45, fps: 20, silentDb: -60, gap: 2.5,
  samePicture: 4, jump: 40, lighting: 55, colour: 45,
  camera: 3, residue: 0.4, lively: 7, stall: 0.35, stillPair: 0.15 };
// shot types that are quiet on purpose
const STILL_SHOTS = ["establishing", "insert", "extreme", "closeup", "reaction"];
const TW = 18, TH = 32, TBYTES = TW * TH * 3;

function ff(FFMPEG, args, binary) {
  return new Promise((resolve) => {
    const out = [], err = [];
    const p = spawn(FFMPEG, args, { windowsHide: true });
    p.stdout.on("data", (d) => out.push(d)); p.stderr.on("data", (d) => err.push(d));
    const done = (code, spawned = true) => resolve({ code, spawned, out: binary ? Buffer.concat(out) : Buffer.concat(out).toString(), err: Buffer.concat(err).toString() });
    p.on("error", () => done(1, false)); p.on("close", (code) => done(code));
  });
}
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const r2 = (x) => +Number(x || 0).toFixed(2);

// [start, end] stretches from ffmpeg's log; one that is still open at the end of the file lasts to the end
function spans(log, startRe, endRe, dur) {
  const starts = [...log.matchAll(startRe)].map((m) => +m[1]), ends = [...log.matchAll(endRe)].map((m) => +m[1]);
  return starts.map((s, i) => [r2(Math.max(0, s)), r2(ends[i] ?? dur)]).filter(([s, e]) => e > s);
}
const total = (list) => list.reduce((a, [s, e]) => a + e - s, 0);

// what is in the file: no expectations, no judgement (so the result can be kept by the file's hash)
async function measure(file, { FFMPEG = "ffmpeg" } = {}) {
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return { measured: true, exists: false, video: false, frames: 0 }; }
  // what the provider delivered, read from ffmpeg's own description of the file (the server has no ffprobe)
  const h = await ff(FFMPEG, ["-hide_banner", "-i", file]);
  if (!h.spawned) return { measured: false, error: "ffmpeg could not be started" };
  const head = h.err;
  const dm = head.match(/Duration: (\d+):(\d+):([\d.]+)/), dur = dm ? +dm[1] * 3600 + +dm[2] * 60 + +dm[3] : 0;
  const vl = (head.match(/Stream #[^\n]*Video:[^\n]*/) || [""])[0], sz = vl.match(/, (\d{2,5})x(\d{2,5})/), fm = vl.match(/([\d.]+) fps/);
  const audio = /Stream #[^\n]*Audio:/.test(head);
  const base = { measured: true, exists: true, size, video: !!vl, duration: r2(dur), width: sz ? +sz[1] : null, height: sz ? +sz[2] : null, fps: fm ? r2(fm[1]) : null, audio, frames: 0 };
  if (!vl) return base;
  const r = await ff(FFMPEG, ["-hide_banner", "-nostats", "-v", "info", "-i", file, "-filter_complex",
    "[0:v:0]split=2[a][b];[a]scale=160:-2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-[m];" +
    "[b]freezedetect=n=0.003:d=0.8,blackdetect=d=0.3:pix_th=0.1[f]",
    "-map", "[m]", "-f", "null", "-", "-map", "[f]", "-f", "null", "-",
    ...(audio ? ["-map", "0:a:0", "-af", `volumedetect,silencedetect=n=-50dB:d=1`, "-f", "null", "-"] : [])]);
  const diffs = [...r.out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
  const log = r.err;
  const damage = (log.match(/error while decoding|Invalid NAL unit|concealing \d+|corrupt(ed)? (decoded )?frame|Invalid data found when processing input|partial file|Error submitting packet to decoder/gi) || []).length;
  const frozenAt = spans(log, /freeze_start: ([\d.]+)/g, /freeze_end: ([\d.]+)/g, dur);
  const blackAt = [...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [r2(m[1]), r2(m[2])]);
  const motion = avg(diffs), tail = avg(diffs.slice(Math.floor(diffs.length / 2)));
  const out = { ...base, frames: diffs.length ? diffs.length + 1 : 0, decoded: r.code === 0, damage,
    motion: r2(motion), tail: r2(tail), dup: diffs.length ? r2(diffs.filter((x) => x < 0.05).length / diffs.length) : 0,
    frozen: r2(total(frozenAt)), black: r2(total(blackAt)), frozenAt, blackAt };
  if (audio) {
    const num = (re) => { const m = log.match(re); return m ? (m[1] === "-inf" ? -91 : Number(m[1])) : null; };
    out.peak = num(/max_volume: (-?[\d.]+|-inf) dB/); out.mean = num(/mean_volume: (-?[\d.]+|-inf) dB/);
    out.fullScale = Number((log.match(/histogram_0db: (\d+)/) || [])[1] || 0);
    out.silentAt = spans(log, /silence_start: (-?[\d.]+)/g, /silence_end: ([\d.]+)/g, dur);
  }
  out.thumbs = [];
  for (const at of [["-ss", "0"], ["-ss", (dur / 2).toFixed(3)], ["-sseof", "-0.15"]]) {
    const t = await ff(FFMPEG, ["-v", "error", ...at, "-i", file, "-frames:v", "1", "-vf", `scale=${TW}:${TH},format=rgb24`, "-f", "rawvideo", "-"], true);
    out.thumbs.push(t.out.length === TBYTES ? t.out.toString("base64") : null);
  }
  return out;
}

// ---------- camera movement against movement in the picture ----------
const CUT_FLOOR = 18; // a step this different, with no pan or zoom explaining it, is a cut
const SIDE = 64, FPS = 12, STEP = 3; // frames compared for movement are a quarter of a second apart
// the difference left in each of 64 blocks after the earlier picture is shifted by (dx, dy) and scaled by z
function blocks(a, b, dx, dy, z) {
  const out = new Float64Array(64), count = new Float64Array(64), mid = (SIDE - 1) / 2;
  for (let y = 4; y < SIDE - 4; y++) for (let x = 4; x < SIDE - 4; x++) {
    const sx = Math.min(SIDE - 1.001, Math.max(0, mid + (x - mid) * z + dx)), sy = Math.min(SIDE - 1.001, Math.max(0, mid + (y - mid) * z + dy));
    const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, p = y0 * SIDE + x0;
    const v = (a[p] * (1 - fx) + a[p + 1] * fx) * (1 - fy) + (a[p + SIDE] * (1 - fx) + a[p + SIDE + 1] * fx) * fy;
    const k = (y >> 3) * 8 + (x >> 3);
    out[k] += Math.abs(b[y * SIDE + x] - v); count[k]++;
  }
  for (let k = 0; k < 64; k++) out[k] /= count[k] || 1;
  return out;
}
const mean = (b) => b.reduce((s, x) => s + x, 0) / b.length;
const busiest = (b) => avg([...b].sort((x, y) => y - x).slice(0, 6));
// raw: the change between two pictures; left: what remains once the best pan / zoom is taken out
function pairMotion(a, b) {
  const still = blocks(a, b, 0, 0, 1);
  let best = { v: mean(still), dx: 0, dy: 0, z: 1, b: still };
  const tryAt = (dx, dy, z) => { const x = blocks(a, b, dx, dy, z), v = mean(x); if (v < best.v) best = { v, dx, dy, z, b: x }; };
  if (best.v > 0.3) {
    for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) tryAt(dx, dy, 1);
    for (const step of [1, 0.5, 0.25]) { const { dx, dy } = best; for (const y of [-step, 0, step]) for (const x of [-step, 0, step]) tryAt(dx + x, dy + y, best.z); }
    for (const z of [0.9, 0.93, 0.95, 0.97, 0.985, 0.995, 1.005, 1.015, 1.03, 1.05, 1.07, 1.1]) tryAt(best.dx, best.dy, z);
  }
  return { raw: mean(still), left: best.v, busy: busiest(best.b), dx: best.dx, dy: best.dy, z: best.z };
}
// where the camera went over the whole clip: the shifts and scale of every step added up (see lib/camera.js for the signs)
function cameraPath(pairs) {
  if (!pairs.length) return null;
  const seconds = (pairs.length * STEP) / FPS;
  // a step where nothing global explains the change, but a lot changed, is a cut (or a flash), not a movement
  const med = [...pairs].map((p) => p.left).sort((a, b) => a - b)[pairs.length >> 1];
  const cuts = pairs.flatMap((p, i) => (p.left > Math.max(CUT_FLOOR, med * 4) && p.raw > CUT_FLOOR ? [r2(((i + 1) * STEP) / FPS)] : []));
  const moving = pairs.filter((_, i) => !cuts.includes(r2(((i + 1) * STEP) / FPS)));
  const sum = (k) => moving.reduce((a, p) => a + (k === "z" ? Math.log(p.z) : p[k]), 0);
  const dx = sum("dx"), dy = sum("dy"), zoom = sum("z");
  const agree = (k) => { const v = moving.map((p) => (k === "z" ? Math.log(p.z) : p[k])).filter((x) => Math.abs(x) > 1e-6); if (!v.length) return 1; const sign = Math.sign(v.reduce((a, x) => a + x, 0)); return v.filter((x) => Math.sign(x) === sign).length / v.length; };
  // shake: how much the sideways and vertical shift changes from one step to the next, per second
  const jitter = moving.slice(1).reduce((a, p, i) => a + Math.abs(p.dx - moving[i].dx) + Math.abs(p.dy - moving[i].dy), 0) / Math.max(1, moving.length - 1) / (STEP / FPS);
  return { seconds: r2(seconds), dx: r2(dx), dy: r2(dy), zoom: +zoom.toFixed(4), agree: r2(Math.min(...["dx", "dy", "z"].map(agree).filter((_, i) => [Math.abs(dx) > 1, Math.abs(dy) > 1, Math.abs(zoom) > 0.02][i]).concat(1))), shake: r2(jitter), cuts };
}
function motionOf(frames) {
  const pairs = [];
  for (let i = STEP; i < frames.length; i += STEP) pairs.push(pairMotion(frames[i - STEP], frames[i]));
  const steps = frames.slice(1).map((f, i) => { let d = 0; for (let k = 0; k < f.length; k++) d += Math.abs(f[k] - frames[i][k]); return d / f.length; });
  // a short stop in the middle of a movement (longer ones are a freeze, which is measured separately)
  const stalls = [];
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] >= LIMITS.stillPair) continue;
    let j = i; while (j < steps.length && steps[j] < LIMITS.stillPair) j++;
    const len = (j - i) / FPS, before = steps.slice(Math.max(0, i - 6), i), after = steps.slice(j, j + 6);
    if (len >= LIMITS.stall && len < LIMITS.frozen && before.length >= 4 && after.length >= 4 && avg(before) > 1 && avg(after) > 1) stalls.push([r2(i / FPS), r2(j / FPS)]);
    i = j;
  }
  return { motionV: MOTION, camera: r2(avg(pairs.map((p) => p.raw))), subject: r2(avg(pairs.map((p) => p.left))), busy: r2(avg(pairs.map((p) => p.busy))), stalls, path: cameraPath(pairs) };
}
async function measureMotion(file, FFMPEG) {
  const r = await ff(FFMPEG, ["-v", "error", "-i", file, "-an", "-vf", `fps=${FPS},scale=${SIDE}:${SIDE},format=gray`, "-f", "rawvideo", "-"], true);
  const size = SIDE * SIDE, frames = [];
  for (let at = 0; at + size <= r.out.length && frames.length < FPS * 30; at += size) frames.push(r.out.subarray(at, at + size));
  return frames.length > STEP ? motionOf(frames) : { motionV: MOTION };
}

function hashFile(file) {
  return crypto.createHash("sha1").update(String(KEY)).update(fs.readFileSync(file)).digest("hex");
}
// measurements are kept by the clip's content: an unchanged clip is never measured again
async function measureCached(file, { FFMPEG = "ffmpeg", cacheDir } = {}) {
  let hash = null;
  try { hash = hashFile(file); } catch {}
  const keep = cacheDir && hash && path.join(cacheDir, hash + ".json");
  const store = (m) => { if (keep && m.measured && m.video) try { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(keep, JSON.stringify(m)); } catch {} };
  let m = null, cached = false;
  if (keep) try { m = JSON.parse(fs.readFileSync(keep, "utf8")); cached = true; } catch {}
  if (!m) m = await measure(file, { FFMPEG });
  if (m.measured && m.video && m.frames && m.motionV !== MOTION) { m = { ...m, ...(await measureMotion(file, FFMPEG)) }; store(m); }
  else if (!cached) store(m);
  return { ...m, hash, cached };
}

const REMAKE = "Watch the clip; if it bothers you, use Remake this shot.";
const worst = (issues) => (issues.some((x) => x.severity === "fail") ? "fail" : issues.some((x) => x.severity !== "info") ? "warning" : "pass");

// judge the measurements. expect: { seconds, aspect: "9:16", resolution: "720p", audio: true when sound is needed,
// still: true for a shot that is quiet on purpose (an establishing shot, an insert, a close-up, dialogue) }
function assess(m, expect = {}) {
  const issues = [];
  const add = (code, severity, problem, action = REMAKE) => issues.push({ code, severity, problem, action });
  if (!m.measured) return { ...m, status: "unchecked", verdict: "ok", issues, motionStatus: "not measured", audioStatus: "not measured", action: "The check could not run; watch the clip yourself." };
  const unreadable = !m.exists || !m.video || !m.frames;
  if (unreadable) add("unreadable", "fail", !m.exists ? "the clip file is missing" : !m.video ? "there is no readable video stream" : "no frames can be decoded", "This file can't be stitched safely. Remake this shot, or use an earlier take.");
  const dur = m.duration || 0;
  let motionStatus = "not measured", audioStatus = m.audio ? "present" : "no sound";
  let verdict = unreadable ? "unreadable" : "ok";
  if (!unreadable) {
    if (m.decoded === false) add("damaged", "fail", "the file cannot be decoded to the end");
    else if (m.damage) add("damaged", "warning", `${m.damage} decoding error${m.damage > 1 ? "s" : ""}: parts of the picture may be broken`);
    motionStatus = "moving";
    if (m.black > Math.max(LIMITS.black, dur * 0.15)) { verdict = "black"; motionStatus = "black"; add("black", m.black > dur * 0.8 ? "fail" : "warning", `${m.black.toFixed(1)} s of black picture`); }
    else if (m.frozen > Math.max(LIMITS.frozen, dur * 0.25)) { verdict = "frozen"; motionStatus = "frozen"; add("frozen", m.frozen > dur * 0.6 ? "fail" : "warning", `the picture is frozen for ${m.frozen.toFixed(1)} s`); }
    else {
      const low = m.motion < LIMITS.motion || m.tail < LIMITS.tail;
      const how = m.motion < LIMITS.motion ? "very little movement" : "the movement stops in the second half";
      const cameraOnly = m.camera >= LIMITS.camera && m.subject <= m.camera * LIMITS.residue;
      if (expect.still) { if (low) { motionStatus = "quiet, as expected"; add("static", "info", `${how} (expected for this kind of shot)`); } }
      else if (cameraOnly) { motionStatus = "mostly camera"; add("camera-only", "info", "the movement looks like the camera's: little else seems to move (an estimate)"); }
      // something in the frame is clearly moving by itself (a mouth, a hand)
      else if (low && m.busy >= LIMITS.lively) { motionStatus = "quiet"; add("static", "info", `${how}, but part of the picture is moving`); }
      else if (low) { verdict = "static"; motionStatus = "almost still"; add("static", "warning", how); }
    }
    if (verdict !== "black" && verdict !== "frozen") {
      if (m.dup > LIMITS.dup) add("duplicates", "warning", `${Math.round(m.dup * 100)}% of the frames repeat the one before (it may stutter)`);
      for (const [s, e] of (m.stalls || []).slice(0, 2)) add("stall", expect.still ? "info" : "warning", `movement stops for ${(e - s).toFixed(1)} s at ${s.toFixed(1)} s, then carries on`);
    }
    if (expect.seconds > 0 && dur) {
      if (dur < expect.seconds * 0.5) add("duration", "fail", `lasts ${dur.toFixed(1)} s, ${expect.seconds} s was asked for`);
      else if (Math.abs(dur - expect.seconds) > Math.max(0.75, expect.seconds * 0.15)) add("duration", Math.abs(dur - expect.seconds) > expect.seconds * 0.3 ? "warning" : "info", `lasts ${dur.toFixed(1)} s, ${expect.seconds} s was asked for`);
    }
    const ar = String(expect.aspect || "").match(/^(\d+):(\d+)$/);
    if (ar && m.width && m.height && Math.abs(m.width / m.height / (ar[1] / ar[2]) - 1) > 0.08) add("aspect", "warning", `shape is ${m.width}x${m.height}, ${expect.aspect} was asked for`);
    const res = parseInt(expect.resolution, 10);
    if (res && m.width && m.height && Math.min(m.width, m.height) < res * 0.85) add("resolution", "warning", `${m.width}x${m.height} is below the ${res}p asked for`);
    if (m.fps && m.fps < LIMITS.fps) add("fps", m.fps < 15 ? "warning" : "info", `only ${m.fps} frames per second`);
    if (expect.audio && !m.audio) { audioStatus = "missing"; add("noaudio", "fail", "sound was expected, but the clip has none"); }
    else if (m.audio && m.mean != null && m.mean < LIMITS.silentDb) { audioStatus = "silent"; if (expect.audio) add("silent", "fail", "sound was expected, but the track is silent"); }
    else if (m.audio && m.peak != null && m.peak > -0.05 && m.fullScale > 100) { audioStatus = "clipping"; add("clipping", "warning", "the sound hits full scale and may distort"); }
  }
  // a planned camera move (a lib/camera.js description) against what the clip's camera did: reported, never acted on
  let cameraAdherence = null, cameraPlanned = null, cameraSaw = null;
  if (!unreadable && expect.camera && m.path) {
    const r = camera.adherence(expect.camera, m.path);
    cameraAdherence = r.adherence; cameraPlanned = camera.MOVES[expect.camera.move]?.label || expect.camera.move; cameraSaw = camera.describePath(m.path);
    for (const f of r.findings) add(f.code, f.severity, `${f.problem} (${f.confidence} confidence; ${f.evidence})`);
  }
  const status = worst(issues);
  return { ...m, cameraAdherence, cameraPlanned, cameraSaw, verdict, status, issues, motionStatus, audioStatus,
    action: status === "pass" ? "Nothing to do." : (issues.find((x) => x.severity === "fail") || issues.find((x) => x.severity === "warning")).action };
}

async function checkClip(file, { FFMPEG = "ffmpeg", cacheDir, expect } = {}) {
  const { thumbs, frozenAt, blackAt, silentAt, stalls, ...q } = assess(await measureCached(file, { FFMPEG, cacheDir }), expect);
  return q;
}

// ---------- neighbouring clips, compared by their tiny frames ----------
const pic = (b64) => (b64 ? Buffer.from(b64, "base64") : null);
function compare(a, b) {
  if (!a || !b) return null;
  let d = 0; const ma = [0, 0, 0], mb = [0, 0, 0];
  for (let k = 0; k < TBYTES; k++) { d += Math.abs(a[k] - b[k]); ma[k % 3] += a[k]; mb[k % 3] += b[k]; }
  const px = TW * TH, luma = (m) => (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / px;
  // colour balance with the brightness taken out
  const tint = (m) => m.map((x) => x / px - luma(m));
  const ta = tint(ma), tb = tint(mb);
  return { diff: d / TBYTES, light: Math.abs(luma(ma) - luma(mb)), colour: Math.max(...ta.map((x, i) => Math.abs(x - tb[i]))) };
}
const brightness = (b) => { if (!b) return null; let s = 0; for (let k = 0; k < b.length; k++) s += b[k]; return s / b.length; };

// one cut, from the shot before into this one. Changes of light and colour are often meant, so they are only noted
function transition(p, c, i) {
  const out = [];
  const add = (code, severity, problem, action = REMAKE) => out.push({ shot: i + 1, code, severity, problem, action });
  if (c.scene && p.scene && c.scene < p.scene) add("order", "info", `belongs to scene ${c.scene} but comes after scene ${p.scene}`, "Check the order of the scenes in the plan.");
  const x = compare(pic(((p.m && p.m.thumbs) || [])[2]), pic(((c.m && c.m.thumbs) || [])[0]));
  if (!x) return out;
  if (c.continues && x.diff > LIMITS.jump) add("jump", "warning", `should carry on from shot ${i}, but starts with a clearly different picture`);
  else if (c.scene && c.scene === p.scene && x.light > LIMITS.lighting) add("lighting", "info", `the light changes sharply from shot ${i} within the same scene`);
  else if (c.scene && c.scene === p.scene && x.colour > LIMITS.colour) add("colour", "info", `the colours change sharply from shot ${i} within the same scene`);
  return out;
}
// a cut is looked at again only when one of its two clips (or what is planned for it) has changed
function transitionCached(p, c, i, cacheDir, stats) {
  const key = cacheDir && p.m && c.m && p.m.hash && c.m.hash && crypto.createHash("sha1").update(JSON.stringify([MOTION, i, p.m.hash, c.m.hash, p.scene, c.scene, !!c.continues])).digest("hex");
  const keep = key && path.join(cacheDir, `cut-${key}.json`);
  if (keep) try { const out = JSON.parse(fs.readFileSync(keep, "utf8")); stats.reused++; return out; } catch {}
  const out = transition(p, c, i);
  stats.checked++;
  if (keep) try { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(keep, JSON.stringify(out)); } catch {}
  return out;
}

// clips: [{ id, m (measurements), scene (scene number), continues }] in film order. stats counts the cuts looked at
function continuity(clips, { cacheDir, stats = { checked: 0, reused: 0 } } = {}) {
  const issues = [];
  const add = (i, code, severity, problem) => issues.push({ shot: i + 1, code, severity, problem, action: REMAKE });
  clips.forEach((c, i) => {
    const t = (c.m && c.m.thumbs) || [], mid = pic(t[1]);
    for (let j = 0; j < i; j++) {
      if (clips[j].id && clips[j].id === c.id) { add(i, "repeat", "warning", `is the same clip as shot ${j + 1}`); break; }
      const x = compare(mid, pic(((clips[j].m && clips[j].m.thumbs) || [])[1]));
      // coming back to the same view within one scene is ordinary editing
      if (x && x.diff < LIMITS.samePicture) { add(i, "repeat", c.scene && c.scene === clips[j].scene ? "info" : "warning", `looks like the same picture as shot ${j + 1}`); break; }
    }
    for (const [k, name] of [[0, "starts"], [2, "ends"]]) {
      const v = brightness(pic(t[k])), outer = (k === 0 && i === 0) || (k === 2 && i === clips.length - 1); // a fade in or out
      if (v != null && v < 8 && !(c.m.black > Math.max(LIMITS.black, c.m.duration * 0.15))) add(i, "edge-black", outer ? "info" : "warning", `${name} on a black frame`);
    }
    if (i) issues.push(...transitionCached(clips[i - 1], c, i, cacheDir, stats));
  });
  return issues;
}

module.exports = { checkClip, measure, measureCached, assess, continuity, motionOf, hashFile, worst, LIMITS, STILL_SHOTS };
