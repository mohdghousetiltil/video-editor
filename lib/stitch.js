// Joining the scene clips into one film, frame-exact, and checking the result before it is ever called finished.
//
// Why this exists (the blank-video bug): "cut" used to be a 0.04 s cross-fade (xfade). One frame at 24 fps lasts
// 0.0417 s, so when no frame fell inside that window ffmpeg's xfade got stuck at the first cut: the video stopped or went
// black for the rest of the film while the sound carried on. xfade also outputs 4:4:4 colour, which many phones and
// apps show as blank. So now:
//   - cuts are real concatenations; xfade is used only for real transitions, with whole-frame lengths and offsets;
//   - clip lengths are counted in video frames (not the container length, which a longer sound track can stretch);
//   - every input is normalised (24 fps, same time base, audio exactly as long as its picture); output is yuv420p;
//   - the finished file is measured (checkFinal); a bad render is redone safely or reported as failed.
const { spawn } = require("child_process");
const { TRANSITIONS } = require("./orchestrator");

const FPS = 24;
const FADE_OUT = 0.45, FADE_IN = 0.5;
const secs = (frames, fps = FPS) => (frames / fps).toFixed(6);

function ff(FFMPEG, args) {
  return new Promise((resolve) => {
    let err = "";
    const p = spawn(FFMPEG, args, { windowsHide: true });
    p.stderr.on("data", (d) => { err += d; if (err.length > 4e6) err = err.slice(-2e6); });
    p.on("error", () => resolve({ code: 1, err }));
    p.on("close", (code) => resolve({ code, err }));
  });
}

// the number of video frames really in a file (0 = no video stream or unreadable)
async function videoFrames(file, FFMPEG = "ffmpeg") {
  const r = await ff(FFMPEG, ["-hide_banner", "-i", file, "-map", "0:v:0", "-c", "copy", "-f", "null", "-"]);
  const all = [...r.err.matchAll(/frame=\s*(\d+)/g)];
  return r.code === 0 && all.length ? Number(all[all.length - 1][1]) : 0;
}

// frames: per clip; trans: per clip, how we arrive in it. Returns the filter graph pieces and the timeline.
function planJoin(frames, trans = [], fps = FPS) { // fps: 24, or the rate a production format delivers
  const parts = [], at = [0], joins = [];
  frames.forEach((n, i) => {
    parts.push(`[${i}:v]fps=${fps},trim=end_frame=${n},setpts=PTS-STARTPTS,format=yuv420p,settb=AVTB[cv${i}]`);
    parts.push(`[${i}:a]aresample=44100,aformat=channel_layouts=stereo,apad,atrim=0:${secs(n, fps)},asetpts=PTS-STARTPTS[ca${i}]`);
  });
  let v = "[cv0]", a = "[ca0]", len = frames[0];
  for (let k = 1; k < frames.length; k++) {
    const T = TRANSITIONS[trans[k]];
    // a real transition: whole frames, at least 6, never more than 40% of either clip; anything shorter is a cut
    const d = trans[k] && trans[k] !== "cut" && T ? Math.min(Math.round(T.d * fps), Math.floor(frames[k - 1] * 0.4), Math.floor(frames[k] * 0.4)) : 0;
    if (d >= 6) {
      const off = len - d;
      // a whip also gets a directional motion blur, only while it swings (whole frames, so no frame is touched outside the join)
      const blur = T.blur ? `,dblur=angle=${T.blur.angle}:radius=${T.blur.radius}:enable='between(t,${secs(off, fps)},${secs(off + d, fps)})'` : "";
      parts.push(`${v}[cv${k}]xfade=transition=${T.xfade}:duration=${secs(d, fps)}:offset=${secs(off, fps)}${blur},format=yuv420p,settb=AVTB[v${k}]`);
      parts.push(`${a}[ca${k}]acrossfade=d=${secs(d, fps)}:c1=tri:c2=tri[a${k}]`);
      at[k] = off / fps; len = off + frames[k]; joins.push({ k, type: trans[k], t: off / fps, d: d / fps });
    } else {
      parts.push(`${v}[cv${k}]concat=n=2:v=1:a=0,fps=${fps},settb=AVTB[v${k}]`);
      parts.push(`${a}[ca${k}]concat=n=2:v=0:a=1[a${k}]`);
      at[k] = len / fps; len += frames[k]; joins.push({ k, type: "cut", t: at[k], d: 0 });
    }
    v = `[v${k}]`; a = `[a${k}]`;
  }
  return { parts, v, a, at, joins, frames: len, total: len / fps, fadeIn: trans[0] === "fade" };
}

// the end of the graph: the picture stays fully visible until its last frame (no fade to black); only the sound fades
// out, starting exactly before the real end. A fade in only when a plan asks for it; titles; plain yuv420p
function finishJoin(plan, extraVideo = "") {
  const st = Math.max(0, plan.total - FADE_OUT).toFixed(3);
  const vf = (plan.fadeIn ? `fade=t=in:st=0:d=${FADE_IN}` : "null") + extraVideo + ",format=yuv420p";
  return [...plan.parts, `${plan.v}${vf}[vo]`, `${plan.a}afade=t=out:st=${st}:d=${FADE_OUT}[ao]`];
}

// A short black frame at each hard cut (UGC ads: a clean beat between shots). Drawn over the first frames of the next shot,
// so the timeline, the sound and the captions keep their times exactly. Whole frames: 0.1 s is 2 frames at 24 fps, 3 at 30.
function cutBlack(plan, fps = FPS, secsLong = 0.1) {
  const n = Math.max(1, Math.round(secsLong * fps));
  const at = (plan.joins || []).filter((j) => j.type === "cut").map((j) => Math.round(j.t * fps));
  if (!at.length) return "";
  return `,drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='${at.map((f) => `between(n,${f},${f + n - 1})`).join("+")}'`;
}

// where black is on purpose (an asked-for fade in, dip-to-black transitions)
function allowedBlack(plan) {
  const w = [];
  if (plan.fadeIn) w.push([-1, FADE_IN]);
  for (const j of plan.joins || []) if (j.type === "dip") w.push([j.t - 0.1, j.t + j.d + 0.1]);
  return w;
}

// windows that touch are one window: two black neighbours are one black stretch in the finished film
function mergeWindows(list) {
  const out = [];
  for (const [s, e] of [...list].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && s <= last[1] + 0.05) last[1] = Math.max(last[1], e); else out.push([s, e]);
  }
  return out;
}

// Is the finished file a usable video? Returns { ok, problems, info }.
async function checkFinal(file, { FFMPEG = "ffmpeg", width, height, duration, allow = [] } = {}) {
  const head = (await ff(FFMPEG, ["-hide_banner", "-i", file])).err;
  const dm = head.match(/Duration: (\d+):(\d+):([\d.]+)/), vl = (head.match(/Stream #[^\n]*Video:[^\n]*/) || [""])[0];
  const info = {
    duration: dm ? +dm[1] * 3600 + +dm[2] * 60 + +dm[3] : 0,
    pix: (vl.match(/\b(yuv[a-z0-9]+|gbrp\w*|rgb\w+)\b/) || [])[1] || null,
    size: (vl.match(/, (\d{2,5})x(\d{2,5})/) || []).slice(1, 3).map(Number),
    fps: Number((vl.match(/([\d.]+) fps/) || [])[1]) || 0,
    audio: /Stream #[^\n]*Audio:/.test(head),
    frames: vl ? await videoFrames(file, FFMPEG) : 0,
  };
  const problems = [];
  if (!vl) return { ok: false, problems: ["there is no video stream"], info };
  if (!info.frames) problems.push("no frames can be decoded");
  if (info.pix && !/^yuvj?420p/.test(info.pix)) problems.push(`colour format ${info.pix} will not play on phones`);
  if (width && (info.size[0] !== width || info.size[1] !== height)) problems.push(`size is ${info.size.join("x")}, expected ${width}x${height}`);
  const videoSecs = info.fps ? info.frames / info.fps : 0;
  if (duration && Math.abs(videoSecs - duration) > 0.5) problems.push(`the picture lasts ${videoSecs.toFixed(1)} s, expected ${duration.toFixed(1)} s`);
  if (info.audio && Math.abs(info.duration - videoSecs) > 0.6) problems.push(`sound and picture differ by ${Math.abs(info.duration - videoSecs).toFixed(1)} s`);
  // pure-black stretches that were not asked for (pix_th is low: a dark night scene is not "black")
  const b = await ff(FFMPEG, ["-v", "info", "-i", file, "-vf", "blackdetect=d=0.3:pix_th=0.04", "-an", "-f", "null", "-"]);
  if (b.code !== 0) problems.push("the file cannot be decoded to the end");
  for (const m of b.err.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)) {
    const s = +m[1], e = +m[2];
    if (!allow.some(([x, y]) => s >= x - 0.05 && e <= y + 0.05)) problems.push(`black picture from ${s.toFixed(1)} s to ${e.toFixed(1)} s`);
  }
  return { ok: !problems.length, problems, info };
}

module.exports = { FPS, videoFrames, planJoin, finishJoin, cutBlack, allowedBlack, mergeWindows, checkFinal };
