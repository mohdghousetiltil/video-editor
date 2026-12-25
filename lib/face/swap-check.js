// Face swap by measurement (no AI judgement, no fee): what lib/face/face_track.py reports about the source video and the swapped
// result is turned into three decisions.
//   1. which frame the new face is built on: eyes most open, face toward the camera, never a frame behind sunglasses
//   2. how good the swap is: the new face in every frame against the face picture, how steady it stays, whether the glasses or the
//      face change between frames, and whether the mouth and head movements still follow the original
//   3. whether one remake is worth it: only when the identity fails on many frames, never for a small wobble
//
// Numbers measured on real clips (SFace cosine, 0.363 = SFace's own "same person" line):
//   a real-looking clip keeps its face at about 0.93 against its own average (worst frame 0.83); the swap that prompted this kept
//   0.83 (worst 0.71) and changed face once, while its sunglasses read as covered in every frame.
const SAME = 0.363;
const STEADY = 0.86; // a face below this against its own average through the clip is wobbling between looks
const CHANGE_LIMIT = 2; // more sudden face or glasses changes than this and the swap is called unsteady

const ok = (f) => f && f.found;
const median = (xs) => { const a = xs.filter((x) => Number.isFinite(x)).sort((p, q) => p - q); return a.length ? a[Math.floor(a.length / 2)] : null; };
const round = (x, d = 3) => (x == null ? null : +x.toFixed(d));

// the frame number the swap model counts in (1-based, at 24 frames a second) for a time in the video
const frameAt = (t, fps = 24) => Math.max(1, Math.round(t * fps) + 1);

/** -> ranked frames to build the new face on, best first, with what the source shows (sunglasses, eyes that can't be trusted). */
function keyframes(track, { fps = 24 } = {}) {
  const frames = (track && track.frames) || [];
  const found = frames.filter(ok);
  if (!found.length) return { frames: [], sunglasses: false, eyesUnsure: true, measured: false };
  const covered = found.filter((f) => f.covered).length / found.length;
  const n = frames.length;
  const ranked = found.filter((f) => !f.covered && f.open != null).map((f) => {
    const straight = 1 - Math.min(1, Math.abs(f.turn || 0) / 0.35);
    const level = 1 - Math.min(1, Math.abs(f.roll || 0) / 25);
    const edge = frames.indexOf(f) < 1 || frames.indexOf(f) > n - 2 ? 0.1 : 0; // the first and last frames are often blurred
    return { frame: frameAt(f.t, fps), t: f.t, open: f.open, score: round(f.open * 0.6 + straight * 0.25 + level * 0.1 + (f.score || 0) * 0.05 - edge) };
  }).sort((a, b) => b.score - a.score);
  const bestOpen = ranked.length ? Math.max(...ranked.map((r) => r.open)) : 0;
  return { frames: ranked.slice(0, 5), sunglasses: covered >= 0.6, covered: round(covered), eyesUnsure: covered < 0.6 && bestOpen < 0.3, measured: true };
}

/** the next frame to try for a remake: the best one at least `gap` seconds away from the frame already used */
function nextKeyframe(kf, usedFrame, { fps = 24, gap = 0.4 } = {}) {
  const usedT = (usedFrame - 1) / fps;
  return (kf.frames || []).find((f) => Math.abs(f.t - usedT) >= gap) || null;
}

function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 6) return null;
  const ma = a.slice(0, n).reduce((x, y) => x + y, 0) / n, mb = b.slice(0, n).reduce((x, y) => x + y, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da > 1e-6 && db > 1e-6 ? num / Math.sqrt(da * db) : null; // a part that never moves says nothing about copying
}
// how closely a movement in the swap follows the same movement in the source, frame by frame (matched by time)
function follows(src, out, key) {
  const s = src.filter(ok), o = out.filter(ok);
  if (!s.length || !o.length) return null;
  const a = [], b = [];
  for (const f of o) {
    const m = s.reduce((best, x) => (Math.abs(x.t - f.t) < Math.abs(best.t - f.t) ? x : best), s[0]);
    if (Math.abs(m.t - f.t) <= 0.1 && Number.isFinite(m[key]) && Number.isFinite(f[key])) { a.push(m[key]); b.push(f[key]); }
  }
  return pearson(a, b);
}

// blinks: the eyes closing well below their usual openness for a moment (eyes behind dark glasses say nothing)
function blinks(frames) {
  const o = frames.filter((f) => ok(f) && !f.covered && Number.isFinite(f.open)).map((f) => f.open);
  if (o.length < 6) return null;
  const usual = median(o);
  if (!(usual > 0.15)) return null;
  let n = 0, shut = false;
  for (const x of o) { if (x < usual * 0.45 && !shut) { n++; shut = true; } else if (x > usual * 0.7) shut = false; }
  return n;
}
// how closely the new face copies the original's expressions: the mouth opening and closing, the smile, the mouth's width, blinks and
// the head turning. Each is the frame-by-frame match (-1..1) of the same measure in both clips; parts that never move are left out.
function expressions(src, out) {
  const parts = { open: follows(src, out, "gap"), smile: follows(src, out, "lift"), mouth: follows(src, out, "mouth"), turn: follows(src, out, "turn") };
  const face = ["open", "smile", "mouth"].map((k) => parts[k]).filter((x) => x != null);
  const b = { original: blinks(src), swap: blinks(out) };
  const lost = [];
  if (parts.open != null && parts.open < 0.3) lost.push("the mouth opening and closing");
  if (parts.smile != null && parts.smile < 0.2) lost.push("the smile");
  if (b.original != null && b.swap != null && b.original >= 2 && b.swap === 0) lost.push("the blinks");
  return { score: face.length ? round(face.reduce((a, x) => a + x, 0) / face.length) : null, open: round(parts.open), smile: round(parts.smile), mouth: round(parts.mouth), turn: round(parts.turn), blinks: b, lost };
}

/**
 * The swap measured. out: the track of the swapped video with the face picture as reference; src: the track of the source video.
 * -> { verdict: "good" | "weak" | "remake" | "unmeasured", identity, steady, changes, follows, worst, notes }
 */
function judge(out, src = null) {
  const of = (out && out.frames) || [];
  const found = of.filter(ok);
  if (!found.length) return { verdict: "unmeasured", notes: [out && out.error ? out.error : "No face was found in the swapped video."] };
  const notes = [];
  const ids = found.map((f) => f.identity).filter((x) => x != null);
  const identity = ids.length ? { median: round(median(ids)), min: round(Math.min(...ids)), low: round(ids.filter((x) => x < SAME).length / ids.length) } : null;
  const selfs = found.map((f) => f.self).filter((x) => x != null);
  const steady = selfs.length ? round(median(selfs)) : null;
  const summary = (out && out.summary) || {};
  const changes = { face: (summary.identityJumps || []).length, glasses: (summary.accessoryDrift || []).length, at: [...new Set([...(summary.identityJumps || []), ...(summary.accessoryDrift || [])])].sort((a, b) => a - b) };
  const srcFound = src && src.frames ? src.frames.filter(ok).length / Math.max(1, src.frames.length) : null;
  const outFound = found.length / Math.max(1, of.length);
  const motion = src ? { mouth: round(follows(src.frames || [], of, "mouth")), head: round(follows(src.frames || [], of, "roll")) } : null;
  const expr = src ? expressions(src.frames || [], of) : null;
  // the frames where the new face is least like the picture (or least like itself, when there is no picture)
  const worst = [...found].sort((a, b) => (a.identity ?? a.self ?? 1) - (b.identity ?? b.self ?? 1)).slice(0, 3).map((f) => ({ t: f.t, identity: f.identity ?? null, self: f.self ?? null }));

  // sunglasses hide the eyes, and the fingerprint then matches far worse even for the right person (a real swap with dark
  // sunglasses measured 0.37 typical and 0.14 at worst while it looked right), so a covered face never earns a paid remake on that alone
  const covered = found.filter((f) => f.covered).length / found.length >= 0.6;
  let verdict = "good";
  if (identity && covered && (identity.low >= 0.35 || identity.median < SAME)) {
    verdict = "weak";
    notes.push("Sunglasses hide the eyes, so the match with the picture can only be judged roughly; not remade for that.");
  } else if (identity && (identity.low >= 0.35 || identity.median < SAME)) {
    verdict = "remake";
    notes.push(`The new face matches the picture on only ${Math.round((1 - identity.low) * 100)}% of the frames (typical match ${identity.median}).`);
  }
  if (srcFound != null && outFound < srcFound * 0.5) {
    verdict = "remake";
    notes.push(`The face is lost on ${Math.round((1 - outFound) * 100)}% of the frames.`);
  }
  if (verdict === "good") {
    if (steady != null && steady < STEADY) { verdict = "weak"; notes.push(`The face wobbles between looks through the clip (steadiness ${steady}, a real face keeps about 0.93).`); }
    if (changes.face >= CHANGE_LIMIT) { verdict = "weak"; notes.push(`The face changes suddenly ${changes.face} times.`); }
    if (changes.glasses >= CHANGE_LIMIT) { verdict = "weak"; notes.push(`The glasses or the area round the eyes change ${changes.glasses} times.`); }
    if (expr && expr.lost.length) { verdict = "weak"; notes.push(`The new face does not copy the original's expressions: ${expr.lost.join(", ")}.`); }
    else if (motion && motion.mouth != null && motion.mouth < 0.3) { verdict = "weak"; notes.push("The mouth does not follow the original's mouth movements closely."); }
    if (identity && identity.low > 0.1 && !covered) { verdict = "weak"; notes.push(`${Math.round(identity.low * 100)}% of the frames look less like the picture.`); }
  }
  if (!notes.length) notes.push("The new face holds through the clip.");
  return { verdict, identity, steady, changes, follows: motion, expressions: expr, found: round(outFound), covered, worst, notes };
}

module.exports = { keyframes, nextKeyframe, judge, follows, pearson, frameAt, blinks, expressions, SAME, STEADY };
