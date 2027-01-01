// The free first pass on a reference video (Nova Film Director blueprint, Phase 5, decision 7): ffmpeg only, no AI, no money.
//   the file       duration, frame rate, resolution, audio
//   the cutting    shot boundaries from ffmpeg's scene filter, cut rate, average shot length, the hook (the first shot)
//   the pictures   a keyframe contact sheet (one frame from the middle of each shot, up to 12)
// The two paid steps come after, each priced first and only with the owner's yes: a timed transcript through the existing
// speech path (about 1 credit a minute) and one vision pass over the keyframes (about 1 to 3 credits a video).

const { spawn } = require("child_process"), fs = require("fs"), path = require("path");

function ff(FFMPEG, args) {
  return new Promise((resolve) => {
    const out = [], err = [];
    const p = spawn(FFMPEG, args, { windowsHide: true });
    p.stdout.on("data", (d) => out.push(d)); p.stderr.on("data", (d) => err.push(d));
    const done = (code, spawned = true) => resolve({ code, spawned, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() });
    p.on("error", () => done(1, false)); p.on("close", (code) => done(code));
  });
}
const r2 = (x) => +Number(x || 0).toFixed(2);

/** The file's facts, read from ffmpeg's own description (the server has no ffprobe). */
async function probe(file, { FFMPEG = "ffmpeg" } = {}) {
  const h = await ff(FFMPEG, ["-hide_banner", "-i", file]);
  if (!h.spawned) throw new Error("ffmpeg could not be started");
  const head = h.err, dm = head.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const vl = (head.match(/Stream #[^\n]*Video:[^\n]*/) || [""])[0], sz = vl.match(/, (\d{2,5})x(\d{2,5})/), fm = vl.match(/([\d.]+) fps/);
  return { duration: dm ? r2(+dm[1] * 3600 + +dm[2] * 60 + +dm[3]) : 0, width: sz ? +sz[1] : null, height: sz ? +sz[2] : null, fps: fm ? r2(fm[1]) : null, audio: /Stream #[^\n]*Audio:/.test(head), video: !!vl };
}

/** Shot boundaries (seconds) from the scene filter. threshold: how big a change counts as a cut (0.3 is ffmpeg's usual). */
async function cuts(file, { FFMPEG = "ffmpeg", threshold = 0.3 } = {}) {
  const r = await ff(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-an", "-vf", `scale=160:-2,select='gt(scene,${threshold})',showinfo`, "-f", "null", "-"]);
  return [...r.err.matchAll(/pts_time:([\d.]+)/g)].map((x) => r2(x[1])).filter((t, i, a) => t > 0.2 && (i === 0 || t - a[i - 1] > 0.2));
}

/** The cutting rhythm from the boundaries. */
function rhythm(boundaries, duration) {
  const edges = [0, ...boundaries.filter((t) => t < duration), duration];
  const shots = edges.slice(1).map((e, i) => ({ start: edges[i], end: e, seconds: r2(e - edges[i]) })).filter((s) => s.seconds > 0);
  const n = shots.length || 1;
  return { shots, count: shots.length, averageShot: r2(duration / n), cutsPerMinute: duration ? r2(((shots.length - 1) / duration) * 60) : 0, hookSeconds: shots.length ? shots[0].seconds : r2(duration),
    pace: duration / n < 1.5 ? "very fast" : duration / n < 3 ? "fast" : duration / n < 6 ? "moderate" : "slow" };
}

/** A contact sheet: one frame from the middle of each shot, up to 12, tiled 4 across. Returns the JPEG path or null. */
async function contactSheet(file, shots, out, { FFMPEG = "ffmpeg" } = {}) {
  const picks = shots.slice(0, 12).map((s) => r2((s.start + s.end) / 2));
  if (!picks.length) return null;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const expr = picks.map((t) => `lt(prev_pts*TB\\,${t})*gte(pts*TB\\,${t})`).join("+");
  const rows = Math.ceil(picks.length / 4);
  const r = await ff(FFMPEG, ["-hide_banner", "-y", "-i", file, "-an", "-vf", `select='${expr}',scale=240:-2,tile=4x${rows}`, "-frames:v", "1", "-q:v", "4", out]);
  return r.code === 0 && fs.existsSync(out) ? out : null;
}

/** The whole free pass. Returns facts, rhythm and the sheet, plus the paid steps and their prices (not run). */
async function analyse(file, { FFMPEG = "ffmpeg", sheet } = {}) {
  const facts = await probe(file, { FFMPEG });
  if (!facts.video) throw new Error("That file has no video in it.");
  const rhy = rhythm(await cuts(file, { FFMPEG }), facts.duration);
  const contact = sheet ? await contactSheet(file, rhy.shots, sheet, { FFMPEG }) : null;
  const minutes = Math.max(1, Math.ceil(facts.duration / 60));
  return {
    facts, rhythm: rhy, sheet: contact, measured: true,
    paid: [
      { step: "transcript", what: "a timed transcript of what is said", credits: facts.audio ? minutes : 0, skip: !facts.audio },
      { step: "vision", what: "framing, movement, light and on-screen text from the keyframes", credits: 3 },
    ],
  };
}

module.exports = { probe, cuts, rhythm, contactSheet, analyse };
