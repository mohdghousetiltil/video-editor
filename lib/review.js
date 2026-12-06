// The Director's quality review of the finished film, in two parts.
//  1. Measured (ffmpeg, free): does each shot keep moving from beginning to end, do two shots look like the same
//     picture, is every spoken line audible and inside its shot, does the sound clip.
//  2. Watched (optional, off unless switched on in Settings; one vision request per film, never more): the film judged
//     shot by shot against what was planned. A model that takes video gets the whole film with its sound; any other
//     gets five frames per shot, and the report says so. The answer is kept by the clips and the plan, so a new sound
//     mix does not pay for a new review.
// It never regenerates anything by itself: the report names the shots, and the user decides which one to remake.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

const AREAS = ["characters", "continuity", "motion", "action", "performance", "sync", "camera", "transitions", "story", "rendering"];
const SYS = [
  "You are the director and editor reviewing a finished short film made of AI-generated shots. You get the film itself (or frames in time order), and for every shot its time range, what it was meant to show, where bodies should start and end, and who should be speaking which line when.",
  "Judge the WHOLE film as one production, over time: the same characters (face, hair, clothes, body) unless the story explains a change; places, screen direction and positions that connect; characters who appear without being introduced; each action carried out and completed (compare the start and the end of the shot); shots that repeat each other or barely move; the RIGHT character visibly speaking when a line is heard, with a living face, while others keep their mouths closed and react (the voices are added afterwards, so do not report mouth shapes that merely differ from the words); voice cut off or heard over the wrong person; speech that cannot be understood; ghosted or broken frames; an ending that concludes the story.",
  "Report only real problems a viewer would notice, and only what you can actually perceive in what you were given. Reply with ONLY JSON: {\"verdict\":\"good\"|\"fix\",\"summary\":\"one sentence\",\"scores\":{\"characters\":1-10,\"continuity\":1-10,\"motion\":1-10,\"action\":1-10,\"performance\":1-10,\"sync\":1-10,\"camera\":1-10,\"transitions\":1-10,\"story\":1-10,\"rendering\":1-10},\"issues\":[{\"scene\":1,\"area\":\"motion\",\"problem\":\"short\",\"fix\":\"a sentence to add to that shot's prompt\"}]}. \"scene\" is the shot number. Leave out a score you cannot judge. At most 6 issues, most important first; verdict \"fix\" only when a shot clearly needs remaking. A motion fix describes a complete physical action, never just blinking or a head tilt.",
].join(" ");

function ff(FFMPEG, args, binary) {
  return new Promise((resolve) => {
    const out = [], err = [];
    const p = spawn(FFMPEG, args, { windowsHide: true });
    p.stdout.on("data", (d) => out.push(d)); p.stderr.on("data", (d) => err.push(d));
    const done = () => resolve({ out: binary ? Buffer.concat(out) : Buffer.concat(out).toString(), err: Buffer.concat(err).toString() });
    p.on("error", done); p.on("close", done);
  });
}
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const RATE = 12;          // frames per second looked at
const STILL_PART = 0.6;   // mean frame-to-frame change below this over a third of a shot reads as stopped
const SAME_PICTURE = 4;   // mean difference of two tiny grey copies below this reads as the same picture
const SILENT_DB = -45;

// shots: [{ start, length }]; cues: [{ shot (0-based), who, kind, start, end }] on the film's timeline;
// speech: the voice track alone (so music can't hide a missing line)
async function measure({ file, speech, shots, cues = [], FFMPEG = "ffmpeg" }) {
  const issues = [], motion = [];
  const add = (i, area, problem, fix = "") => issues.push({ scene: i + 1, area, problem, fix, measured: true });
  const r = await ff(FFMPEG, ["-v", "error", "-i", file, "-vf", `fps=${RATE},scale=96:-2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`, "-an", "-f", "null", "-"]);
  const diffs = [...r.out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
  const thumbs = [];
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    // inside the shot only: the cut itself is a big change that would hide a frozen part
    const part = diffs.slice(Math.ceil((s.start + 0.2) * RATE), Math.max(0, Math.floor((s.start + s.length - 0.2) * RATE)));
    const n = Math.floor(part.length / 3), thirds = n >= 3 ? [avg(part.slice(0, n)), avg(part.slice(n, 2 * n)), avg(part.slice(2 * n))] : [];
    motion.push(thirds.map((x) => +x.toFixed(2)));
    const still = thirds.map((x, k) => x < STILL_PART && ["beginning", "middle", "ending"][k]).filter(Boolean);
    if (still.length) add(i, "motion", `the picture stops moving in its ${still.join(" and ")}`, "The subject keeps moving with their whole body from the first frame to the last and finishes the action.");
    const t = await ff(FFMPEG, ["-v", "error", "-ss", (s.start + s.length / 2).toFixed(3), "-i", file, "-frames:v", "1", "-vf", "scale=18:32,format=gray", "-f", "rawvideo", "-"], true);
    thumbs.push(t.out.length === 576 ? t.out : null);
    for (let j = 0; thumbs[i] && j < i; j++) {
      if (!thumbs[j]) continue;
      let d = 0; for (let k = 0; k < 576; k++) d += Math.abs(thumbs[i][k] - thumbs[j][k]);
      if (d / 576 < SAME_PICTURE) { add(i, "camera", `looks like the same picture as shot ${j + 1}`, "A clearly different camera angle and framing from the earlier shot."); break; }
    }
  }
  for (const c of cues) {
    const s = shots[c.shot];
    if (!s) continue;
    const who = c.kind === "narration" ? "the narration" : `${c.who}'s line`;
    if (c.end > s.start + s.length + 0.15) add(c.shot, "sync", `${who} runs past the end of the shot`);
    if (speech) {
      const v = await ff(FFMPEG, ["-hide_banner", "-ss", c.start.toFixed(3), "-t", Math.max(0.2, c.end - c.start).toFixed(3), "-i", speech, "-vn", "-af", "volumedetect", "-f", "null", "-"]);
      const m = v.err.match(/mean_volume: (-?[\d.]+|-inf) dB/);
      if (m && (m[1] === "-inf" || Number(m[1]) < SILENT_DB)) add(c.shot, "sync", `${who} can't be heard`);
    }
  }
  const v = await ff(FFMPEG, ["-hide_banner", "-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"]);
  const peak = v.err.match(/max_volume: (-?[\d.]+) dB/);
  if (peak && Number(peak[1]) > -0.05) add(0, "rendering", "the sound reaches full scale and may clip");
  return { issues, motion };
}

// five frames per shot, in time order, small (cheap to look at)
async function frames(run, dir, file, scenes) {
  const out = [];
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i], pics = [];
    for (const p of [0.06, 0.28, 0.5, 0.72, 0.94]) {
      const name = `rv${i}_${pics.length}.jpg`;
      await run(["-y", "-ss", Math.max(0, s.start + s.length * p).toFixed(3), "-i", file, "-frames:v", "1", "-vf", "scale=256:-2", "-q:v", "5", name], dir);
      const f = path.join(dir, name);
      if (fs.existsSync(f)) { pics.push("data:image/jpeg;base64," + fs.readFileSync(f).toString("base64")); fs.rmSync(f, { force: true }); }
    }
    out.push(pics);
  }
  return out;
}
// a small copy of the film with its sound, for a model that can watch video
async function reviewCopy(run, dir, file) {
  await run(["-y", "-i", file, "-vf", "scale=360:-2,fps=12", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "32", "-c:a", "aac", "-ac", "1", "-ar", "22050", "-b:a", "48k", "-movflags", "+faststart", "review.mp4"], dir);
  const f = path.join(dir, "review.mp4"), buf = fs.readFileSync(f);
  fs.rmSync(f, { force: true });
  if (buf.length > 12e6) throw new Error("review copy too large");
  return "data:video/mp4;base64," + buf.toString("base64");
}

function parse(text, count) {
  const j = JSON.parse(String(text).slice(String(text).indexOf("{"), String(text).lastIndexOf("}") + 1));
  const scores = {};
  for (const a of AREAS) { const n = Math.round(Number(j.scores && j.scores[a])); if (n >= 1 && n <= 10) scores[a] = n; }
  const issues = (Array.isArray(j.issues) ? j.issues : []).map((x) => ({ scene: Math.round(Number(x.scene)), area: AREAS.includes(x.area) ? x.area : "story",
    problem: String(x.problem || "").slice(0, 200), fix: String(x.fix || "").slice(0, 300) })).filter((x) => x.scene >= 1 && x.scene <= count && x.problem).slice(0, 6);
  // per story event: did the footage itself show it? (only what the reviewer says it perceived; never inferred from labels)
  const seen = (v) => (["yes", "partly", "no"].includes(String(v).toLowerCase()) ? String(v).toLowerCase() : null);
  const events = (Array.isArray(j.events) ? j.events : []).map((e) => ({ beat: Math.round(Number(e.beat)), seen: seen(e.seen), shot: Math.round(Number(e.shot)) || null, at: String(e.at || "").slice(0, 20), evidence: String(e.evidence || "").slice(0, 200), differs: String(e.differs || "").slice(0, 200),
    changes: (Array.isArray(e.changes) ? e.changes : []).map((c) => ({ item: String(c.item || "").slice(0, 40), seen: seen(c.seen) })).filter((c) => c.item && c.seen).slice(0, 4) })).filter((e) => e.beat >= 1 && e.seen).slice(0, 24);
  const dz = j.design && typeof j.design === "object" ? { kept: seen(j.design.kept), evidence: String(j.design.evidence || "").slice(0, 240) } : null;
  return { verdict: j.verdict === "fix" && issues.length ? "fix" : "good", summary: String(j.summary || "").slice(0, 240), scores, issues, ...(events.length ? { events } : {}), ...(dz && dz.kept ? { design: dz } : {}) };
}

// the story events a reviewer is asked to confirm from the footage (a planned event is not proof that it happened)
function eventsBrief(events, design) {
  if (!Array.isArray(events) || !events.length) return "";
  return (design ? `\n\nTHE DESIGN: the printed design in this story is: ${design}. Compare the accidental mark, the test print and the finished shirts.` : "") + "\n\nSTORY EVENTS TO VERIFY. For each, say whether the footage ITSELF visibly shows it happening (not that it was planned, tagged or implied):\n" +
    events.map((e) => `Event ${e.no} (${e.purpose}): ${e.event}${e.evidence ? ` Must be visible: ${e.evidence}` : ""}${(e.changes || []).length ? ` Object changes to see: ${e.changes.map((c) => `${c.item} from "${c.before}" to "${c.after}"`).join("; ")}` : ""}`).join("\n");
}
const DESIGN_REPLY = ' When THE DESIGN is given, also add "design":{"kept":"yes"|"partly"|"no","evidence":"how the pattern looks in the accident, the test and the finished shirts, in your own words"}: "yes" only if the same pattern (shape, colour, orientation, position) is visible in all three stages.';
const EVENTS_REPLY = ' Also add to the JSON "events":[{"beat":1,"seen":"yes"|"partly"|"no","shot":2,"at":"12-15 s","evidence":"what is literally visible in those seconds, in your own words, not the wording of the plan","differs":"anything visible that does NOT match the plan (a different pattern, a missing step, a shorter moment), or empty","changes":[{"item":"cloth","seen":"yes"|"no"}]}] with one entry for every event listed. Be sceptical: judge ONLY the footage, give the seconds where you saw it, answer "no" when it is not clearly shown and "partly" when it is shown only briefly, incompletely or differently from the plan. Never answer yes because the event was planned or because the plan says it happens. A change counts only if the object visibly goes from its before state to its after state on screen.';

// what the reviewer is told about one shot
function brief(s, i) {
  const said = (s.cues || []).map((c) => `${c.kind === "narration" ? "narrator (off screen)" : c.who} at ${c.start.toFixed(1)}-${c.end.toFixed(1)} s${c.text ? `: "${c.text}"` : ""}`).join("; ");
  return [`SHOT ${i + 1}, ${s.start.toFixed(1)}-${(s.start + s.length).toFixed(1)} s. Meant to show: ${String(s.prompt || "").slice(0, 400)}`,
    s.from && `Should start: ${s.from}`, s.to && `Should end: ${s.to}`, said ? `Speech: ${said}` : "Speech: none (mouths closed)", s.reaction && `Listener: ${s.reaction}`].filter(Boolean).join("\n");
}

// what the two Settings switches ask for
const SCOPES = {
  visual: "Judge ONLY what is seen and heard as a picture: characters, continuity, motion, performance, sync, camera, transitions, rendering. Do not judge the story.",
  story: "Judge ONLY the storytelling: does the film follow the planned story, are the important actions visible and completed, is the dialogue understandable, does the ending feel complete. Use only the areas story and action.",
  "visual+story": "",
};
const IN_SCOPE = { visual: (a) => a !== "story", story: (a) => a === "story" || a === "action" || a === "sync", "visual+story": () => true };

// scenes: shots as { start, length, prompt, from, to, reaction, cues }; call(messages) -> text, called exactly once.
// video: whether the model can be given the film itself
async function watch({ run, dir, file, scenes, call, video = true, scope = "visual+story", events = [], design = "" }) {
  const ask = /story/.test(scope) && Array.isArray(events) && events.length ? events : [];
  const head = { type: "text", text: `The film has ${scenes.length} shots.\n\n` + scenes.map(brief).join("\n\n") + eventsBrief(ask, design) };
  const sys = [SYS, SCOPES[scope] || "", ask.length ? EVENTS_REPLY + (design ? DESIGN_REPLY : "") : ""].filter(Boolean).join(" ");
  let url = null;
  if (video) try { url = await reviewCopy(run, dir, file); } catch (e) { console.error("review copy failed, using frames:", e.message); }
  let out;
  if (url) out = { ...parse(await call([{ role: "system", content: sys }, { role: "user", content: [head, { type: "text", text: "THE FILM:" }, { type: "video_url", video_url: { url } }] }]), scenes.length), method: "watched with sound" };
  else {
    const pics = await frames(run, dir, file, scenes);
    const content = [head];
    scenes.forEach((s, i) => { content.push({ type: "text", text: `Frames of SHOT ${i + 1}, in time order:` }); for (const u of pics[i]) content.push({ type: "image_url", image_url: { url: u } }); });
    out = { ...parse(await call([{ role: "system", content: sys + " You are given still frames only, with no sound: do not score sync." }, { role: "user", content }]), scenes.length), method: "frames only" };
    delete out.scores.sync;
  }
  const ok = IN_SCOPE[scope] || IN_SCOPE["visual+story"];
  out.issues = out.issues.filter((x) => ok(x.area));
  for (const a of Object.keys(out.scores)) if (!ok(a)) delete out.scores[a];
  if (!out.issues.length) out.verdict = "good";
  return out;
}

// what a review depends on: the clips, what was planned and said, the edit. Not music, effects or the voice finish.
function reviewKey(parts) { return crypto.createHash("sha1").update(JSON.stringify(parts)).digest("hex"); }

// the watched review, paid for once per set of clips and plan: { state: "done"|"reused"|"failed", ... }
async function reviewOnce({ cacheDir, key, costOf, ...opts }) {
  const keep = path.join(cacheDir, `review-${key}.json`);
  try { return { ...JSON.parse(fs.readFileSync(keep, "utf8")), state: "reused" }; } catch {}
  try {
    const out = { ...(await watch(opts)), scope: opts.scope };
    out.cost = costOf ? costOf() : null; // kept with the answer, so a later reuse can say what it cost then
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(keep, JSON.stringify(out));
    return { ...out, state: "done" };
  } catch (e) {
    console.error("director review:", e.message);
    return { state: "failed", scope: opts.scope, error: String(e.message).slice(0, 160), issues: [] };
  }
}

module.exports = { watch, reviewOnce, reviewKey, measure, parse, brief, eventsBrief, reviewCopy, frames, AREAS };
