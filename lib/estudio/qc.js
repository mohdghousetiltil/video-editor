// Quality control for an Explainer Studio film, in the same report format as QC V2 (lib/qcreport.js), so the page can show it with
// the same score and wording. Everything here is measured (free): the layout check of every scene, the decoded finished file
// (size, black or missing picture, sound), and the numbers that the brief never mentioned. It only reports; nothing is changed.
const clipcheck = require("../clipcheck");
const qcreport = require("../qcreport");
const stitch = require("../stitch");
const manifestLib = require("./manifest");

// result: renderFilm's { scenes, issues, seconds }; facts: Director warnings ("Scene 2: the number 99.5 is not in the brief...")
async function report({ file, manifest, result, voiced = false, facts = [], FFMPEG = "ffmpeg", cacheDir }) {
  const idx = new Map(manifest.scenes.map((s, i) => [s.id, i + 1])), shots = []; let t = 0;
  for (const s of manifest.scenes) { shots.push({ start: t, length: s.dur }); t += s.dur; }
  const [W, H] = require("./engine").SIZES[manifest.aspect], seconds = t;
  // one row per scene: the engine's own findings for it
  const clips = manifest.scenes.map((s, i) => {
    const mine = (result.issues || []).filter((x) => x.scene === s.id), still = mine.some((x) => x.code === "static");
    const worst = mine.some((x) => x.severity === "fail") ? "fail" : mine.length ? "warning" : "pass";
    return qcreport.clipRow(i, `${s.type}: ${s.data.title || s.id}`, { status: worst, duration: s.dur, width: W, height: H, fps: manifestLib.FPS, motionStatus: still ? "warning" : "pass", audioStatus: voiced && s.narration ? "pass" : "unchecked",
      issues: mine.filter((x) => x.code === "static").map((x) => ({ code: "static", severity: x.severity, problem: x.msg })), action: null, cached: !!(result.scenes && result.scenes[i] && result.scenes[i].cached) });
  });
  const last = await stitch.checkFinal(file, { FFMPEG, width: W, height: H, duration: seconds });
  const m = await clipcheck.measureCached(file, { FFMPEG, cacheDir });
  // a chart that holds its last frame is meant to; the explainer is also 30 fps, not the 24 of Story films
  let film = qcreport.filmIssues({ last, m, shots, size: [W, H], duration: seconds, still: shots.map(() => true) }).filter((x) => !/expected 24$/.test(x.problem));
  if (!voiced) film = film.filter((x) => x.area !== "audio");
  for (const x of result.issues || []) if (x.code !== "static") film.push({ area: "technical", severity: x.severity === "fail" ? "fail" : "warning", part: "rendering", shot: idx.get(x.scene), problem: String(x.msg || x.code).slice(0, 200) });
  for (const f of facts) { const n = /^Scene (\d+)/.exec(f); film.push({ area: "story", severity: "warning", part: "rendering", shot: n ? +n[1] : undefined, problem: f }); }
  const checks = ["Layout of every scene: cut-off, overlapping, too small, outside the safe margin, caption area", "Finished file decodes to the end, right size and length, no black picture",
    voiced ? "Narration is audible and as long as the film" : "Silent film (no voice chosen): sound not checked", `Numbers on screen found in the brief: ${facts.length ? facts.length + " not found" : "all found"}`];
  return qcreport.build({ clips, film, checks });
}

// the short, secret-free summary that goes into Intelligence
function summary(r) { return { status: r.status, score: r.score, critical: r.critical.length, warnings: r.warnings.length, problems: [...r.critical, ...r.warnings].slice(0, 6).map((x) => x.problem) }; }

module.exports = { report, summary };
