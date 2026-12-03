// Clip validation: a generated clip is not "good" just because the provider said "completed". After download it is
// measured with ffmpeg (no AI, no cost):
//   motion  - average change between frames (luma difference on a small copy): real clips measured 2.1 (a man standing
//             still, an "animated photo") to 14.8 (a real change of action); below 3.0 reads as static
//   tail    - the same over the second half, so a clip that moves at first and then stops is caught
//   frozen  - seconds with no change at all (freezedetect), black - seconds of black frames (blackdetect)
//   fps, size, audio - what the provider actually delivered
// verdict: "ok", "static", "frozen" or "black". Thresholds are in one place (LIMITS) and were set from real clips.
const { spawn } = require("child_process");

const LIMITS = { motion: 3.0, tail: 2.2, frozen: 0.8, black: 0.4 };

function ff(FFMPEG, args) {
  return new Promise((resolve) => {
    let out = "", err = "";
    const p = spawn(FFMPEG, args, { windowsHide: true });
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("error", () => resolve({ out: "", err: "" })); p.on("close", () => resolve({ out, err }));
  });
}

async function checkClip(file, { FFMPEG = "ffmpeg" } = {}) {
  // what the provider delivered, read from ffmpeg's own description of the file (the server has no ffprobe)
  const head = (await ff(FFMPEG, ["-hide_banner", "-i", file])).err;
  const dm = head.match(/Duration: (\d+):(\d+):([\d.]+)/), dur = dm ? +dm[1] * 3600 + +dm[2] * 60 + +dm[3] : 0;
  const vl = (head.match(/Stream #[^\n]*Video:[^\n]*/) || [""])[0], sz = vl.match(/, (\d{2,5})x(\d{2,5})/), fm = vl.match(/([\d.]+) fps/);
  const v = { width: sz ? +sz[1] : null, height: sz ? +sz[2] : null }, info = { streams: [{ codec_type: "video" }, ...(/Stream #[^\n]*Audio:/.test(head) ? [{ codec_type: "audio" }] : [])] };
  const [n, d] = [fm ? Number(fm[1]) : 0, 1];
  // frame-to-frame difference on a 160 px copy; then freeze and black detection on the full clip
  const [r1, r] = await Promise.all([
    ff(FFMPEG, ["-v", "error", "-i", file, "-vf", "scale=160:-2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-an", "-f", "null", "-"]),
    ff(FFMPEG, ["-v", "info", "-i", file, "-vf", "freezedetect=n=0.003:d=0.8,blackdetect=d=0.3:pix_th=0.1", "-an", "-f", "null", "-"]),
  ]);
  const diffs = [...r1.out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const motion = avg(diffs), tail = avg(diffs.slice(Math.floor(diffs.length / 2)));
  const frozen = [...r.err.matchAll(/freeze_duration: ([\d.]+)/g)].reduce((s, m) => s + Number(m[1]), 0);
  const black = [...r.err.matchAll(/black_duration:([\d.]+)/g)].reduce((s, m) => s + Number(m[1]), 0);
  const q = {
    motion: +motion.toFixed(2), tail: +tail.toFixed(2), frozen: +frozen.toFixed(2), black: +black.toFixed(2),
    fps: d ? +(n / d).toFixed(2) : null, width: v.width || null, height: v.height || null, duration: +dur.toFixed(2),
    audio: (info.streams || []).some((s) => s.codec_type === "audio"), frames: diffs.length + 1,
  };
  q.verdict = !diffs.length ? "ok" // could not measure: never block a clip on a failed measurement
    : black > Math.max(LIMITS.black, dur * 0.15) ? "black"
    : frozen > Math.max(LIMITS.frozen, dur * 0.25) ? "frozen"
    : motion < LIMITS.motion || tail < LIMITS.tail ? "static" : "ok";
  return q;
}

// what to add to a scene prompt when its clip came back too static (one retry, see Story)
const MOTION_BOOST = "MORE MOTION: the previous attempt came out almost still. This time the subject performs the whole action with clear full-body movement from the first frame to the last (walking, turning, reaching, gesturing, shifting weight), the background keeps moving (people, traffic, wind, light, water, smoke as fits the place), and nothing holds still like a photograph.";

module.exports = { checkClip, LIMITS, MOTION_BOOST };
