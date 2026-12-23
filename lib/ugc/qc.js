// UGC quality control. The technical part is QC V2 (free measurements, same score and severities). The UGC part only
// reports what the records actually show; what would need someone (or an AI) to watch is listed as not checked.
// It never changes or remakes anything.
const clipcheck = require("../clipcheck");
const qcreport = require("../qcreport");
const stitch = require("../stitch");
const { checkClaims } = require("./product");
const { speakingSeconds } = require("./director");
const storyCheck = require("./story-check");

const NOT_CHECKED = [
  "Whether the face matches the approved creator in every frame",
  "Whether the performance looks natural and the lips match",
  "Whether the packaging, logo and label text are reproduced correctly",
  "Whether hands and product interaction look real",
];

async function technical({ file, render, FFMPEG, cacheDir }) {
  const clips = [];
  for (const [i, s] of render.shots.entries()) {
    const q = await clipcheck.checkClip(s.segment, { FFMPEG, cacheDir, expect: { seconds: s.length, aspect: aspectOf(render), audio: !!s.needsAudio, still: !!s.still } });
    clips.push(qcreport.clipRow(i, s.name, q));
  }
  const last = await stitch.checkFinal(file, { FFMPEG, width: render.width, height: render.height, duration: render.seconds });
  const m = await clipcheck.measureCached(file, { FFMPEG, cacheDir });
  const film = qcreport.filmIssues({ last, m, shots: render.shots.map((s) => ({ start: s.start, length: s.length })), size: [render.width, render.height], duration: render.seconds, still: render.shots.map((s) => !!s.still) })
    // QC V2 expects the 24 fps of Story films; a UGC export keeps its sources' own rate
    .filter((x) => !(/expected 24$/.test(x.problem) && Math.abs(last.info.fps - render.fps) < 0.5));
  return { report: qcreport.build({ clips, film }), info: last.info };
}
const aspectOf = (r) => { const g = (a, b) => (b ? g(b, a % b) : a), d = g(r.width, r.height); return `${r.width / d}:${r.height / d}`; };

function ugc({ project, product, creatorState, render }) {
  const out = [];
  const add = (area, severity, code, problem, fix, shot) => out.push({ key: [code, shot || ""].join(":"), area, severity, problem, fix, ...(shot ? { shot } : {}) });
  const shots = project.plan?.shots || [];
  if (creatorState !== "approved") add("creator", "fail", "creator", creatorState === "changed" ? "The creator's original picture changed after approval." : "The creator is not approved.", "Check the creator and approve again.");
  for (const s of shots) {
    const text = s.dialogue || s.narration;
    if (text && s.source === "video" && speakingSeconds(text, project.brief.wps) > s.duration + 0.5) add("performance", "warning", "rushed", "The line is longer than the shot at your speaking rate, so it may sound rushed or be cut off.", "Shorten the line or lengthen the shot.", s.id);
    if (s.speech === "voiceover" && s.narration && !project.voice?.[s.id]) add("audio", "fail", "novoice", "The voiceover for this shot has not been made.", "Make the voice in Production.", s.id);
    if (s.speech === "voiceover" && project.voice?.[s.id] && project.voice[s.id].text !== s.narration) add("audio", "warning", "oldvoice", "The voice was made from an earlier wording.", "Make the voice again.", s.id);
  }
  const said = shots.map((s) => s.dialogue || s.narration).filter(Boolean).join(" ");
  const life = project.production === "life"; // a life video has no product: no product claims, photo or call to action
  for (const [i, c] of (life ? [] : checkClaims(said, product, { experience: project.brief.experience })).entries()) if (c.severity !== "info") add("product", c.severity, "claim" + i, `"${c.sentence}": ${c.why}`, "Edit the line, or add the verified fact to the product.");
  if (life) { /* nothing about a product */ } else if (!product.images.length) add("product", "warning", "nophoto", "There is no real product photo.", "Add photos in the Product stage.");
  else if (!shots.some((s) => s.source === "photo" || s.insert)) add("product", "info", "noreal", "The real packaging is never shown as photographed.", "Add a product detail shot or switch on a product insert.");
  if (!life && project.script?.lines?.length) { // the free story and hook check (lib/ugc/story-check.js): advice, never a block
    const st = storyCheck.check(project.script);
    for (const i of st.items) if (i.severity !== "info") add("storytelling", "warning", "story-" + i.code, i.problem, i.fix, i.line != null ? i.line + 1 : undefined);
  }
  const hook = shots[0];
  if (hook && !(hook.dialogue || hook.narration)) add("storytelling", "warning", "nohook", "The first shot has no spoken hook.", "Give the first shot a line.");
  if (hook && hook.duration > 6) add("storytelling", "info", "slowhook", "The first shot is longer than 6 s.", "A shorter opening usually holds attention better.");
  if (!life && shots.length && !shots.some((s) => s.type === "cta" || (s.type === "endcard" && (s.sub || s.title)))) add("storytelling", "warning", "nocta", "There is no call-to-action shot.", "Set the last shot to Call to action.");
  if (render) {
    for (const [i, n] of render.notes.entries()) add("audio", "warning", "render" + i, n, "Adjust the shot and assemble again.");
    if (project.post?.captions?.on !== false && said && !render.captions.count) add("audio", "warning", "nocaptions", "Captions are on but none were made.", "Assemble again.");
    const fast = render.captions.events.filter((e) => e.text.length / Math.max(0.1, e.to - e.from) > 28);
    if (fast.length) add("audio", "warning", "fastcaptions", `${fast.length} caption(s) are on screen too briefly to read.`, "Slow the line or lengthen the shot.");
    const limit = render.maxSeconds;
    if (limit && render.seconds > limit) add("storytelling", "warning", "toolong", `Longer than the ${limit} s this preset allows.`, "Cut a shot or pick another preset.");
  }
  return { items: out, notChecked: NOT_CHECKED };
}

module.exports = { technical, ugc, NOT_CHECKED };
