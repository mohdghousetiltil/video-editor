// The Quality Control report of a stitched film: the per-clip results, neighbouring clips, the finished file and (only
// when switched on) the AI's opinion, put together. Technical results are measured; AI observations are kept apart and
// are never more than a warning. It only reports: nothing is remade, replaced or dropped because of it.
// The technical score (0-100) comes from measurements alone; the AI's opinion never changes it.
const clipcheck = require("./clipcheck");

const AREAS = { technical: "Technical quality", continuity: "Visual continuity", audio: "Audio quality", story: "Story consistency" };
// what the technical score is made of (points add up to 100)
const PARTS = { integrity: ["Video integrity", 25], motion: ["Motion", 15], picture: ["No black or frozen picture", 15],
  repeats: ["No repeated frames or shots", 10], audio: ["Audio", 15], transitions: ["Scene transitions", 10], rendering: ["Rendering of the film", 10] };
const PART_OF = { unreadable: "integrity", damaged: "integrity", duration: "integrity", aspect: "integrity", resolution: "integrity", fps: "integrity",
  static: "motion", stall: "motion", "camera-only": "motion", black: "picture", frozen: "picture", "edge-black": "picture",
  duplicates: "repeats", repeat: "repeats", noaudio: "audio", silent: "audio", clipping: "audio", jump: "transitions", lighting: "transitions", colour: "transitions", order: "transitions" };

// A part loses most of its points to a critical issue and some to a warning, more the more shots it touches.
// Information costs nothing. A film with anything critical can't score above 59.
function score(issues, shots) {
  const n = Math.max(1, shots);
  const parts = Object.entries(PARTS).map(([key, [name, max]]) => {
    const mine = issues.filter((x) => x.part === key);
    const lose = (list, base, spread) => {
      if (!list.length) return 0;
      const share = list.some((x) => !x.shot) ? 0.5 : new Set(list.map((x) => x.shot)).size / n;
      return base + spread * share;
    };
    const lost = Math.min(1, lose(mine.filter((x) => x.severity === "fail"), 0.6, 0.4) + lose(mine.filter((x) => x.severity === "warning"), 0.25, 0.5));
    return { key, name, max, points: Math.round(max * (1 - lost)) };
  });
  const sum = parts.reduce((a, p) => a + p.points, 0);
  return { score: issues.some((x) => x.severity === "fail") ? Math.min(59, sum) : sum, parts };
}

function clipRow(i, name, q) {
  return { n: i + 1, name: String(name || `Scene ${i + 1}`).slice(0, 80), status: q.status, duration: q.duration || null,
    width: q.width || null, height: q.height || null, fps: q.fps || null, motion: q.motionStatus, audio: q.audioStatus,
    ...(q.cameraAdherence != null ? { camera: { planned: q.cameraPlanned || null, score: q.cameraAdherence, saw: q.cameraSaw || null } } : {}),
    issues: q.issues.map(({ code, severity, problem }) => ({ code, severity, problem })), action: q.action, cached: !!q.cached };
}

// the finished file. last = stitch.checkFinal's result, m = clipcheck's measurements of it, measured = the director's
// measured issues (motion per shot, repeated picture, each line audible), shots = [{ start, length }],
// expected = per shot { dialogue, narration }, cues = who is heard when
// still: per shot, true when it is meant to be quiet
function filmIssues({ last, m, measured = [], shots = [], expected = [], cues = [], size, duration, still = [] }) {
  const out = [];
  const add = (area, severity, problem, shot, part) => out.push({ area, severity, problem, part: part || (area === "audio" ? "audio" : "rendering"), ...(shot ? { shot } : {}) });
  const quiet = (shot) => (still[shot - 1] ? "info" : "warning");
  const at = (t) => { let k = 0; shots.forEach((s, i) => { if (t >= s.start - 0.05) k = i; }); return k + 1; };
  for (const p of (last && last.problems) || []) add(/sound and picture/.test(p) ? "audio" : "technical", "fail", p);
  const info = (last && last.info) || {};
  if (size && info.size && (info.size[0] !== size[0] || info.size[1] !== size[1])) add("technical", "fail", `size is ${info.size.join("x")}, expected ${size.join("x")}`);
  if (info.fps && Math.abs(info.fps - 24) > 0.5) add("technical", "warning", `the film runs at ${info.fps} frames per second, expected 24`);
  if (duration && m && m.duration && Math.abs(m.duration - duration) > 0.6) add("technical", "warning", `the film lasts ${m.duration.toFixed(1)} s, the edit planned ${duration.toFixed(1)} s`);
  if (m && m.measured) {
    if (m.decoded === false) add("technical", "fail", "the finished file cannot be decoded to the end");
    else if (m.damage) add("technical", "warning", `${m.damage} decoding error(s) in the finished file`);
    for (const [s, e] of m.blackAt || []) add("technical", "warning", `black picture from ${s.toFixed(1)} s to ${e.toFixed(1)} s`, at(s), "picture");
    for (const [s, e] of m.frozenAt || []) if (e - s >= 1.5) add("technical", quiet(at(s + 0.1)), `the picture holds still from ${s.toFixed(1)} s to ${e.toFixed(1)} s`, at(s + 0.1), "picture");
    if (!m.audio) add("audio", "fail", "the film has no sound track");
    else if (m.mean != null && m.mean < clipcheck.LIMITS.silentDb) add("audio", "fail", "the film is silent");
    else {
      if (m.peak != null && m.peak > -0.05 && m.fullScale > 100) add("audio", "warning", "the sound hits full scale and may distort");
      for (const [s, e] of m.silentAt || []) if (e - s >= clipcheck.LIMITS.gap && s < m.duration - 0.6) add("audio", still[at(s) - 1] ? "info" : "warning", `silence from ${s.toFixed(1)} s to ${e.toFixed(1)} s`, at(s));
    }
  }
  expected.forEach((x, i) => {
    for (const kind of ["dialogue", "narration"]) if (x && x[kind] && !cues.some((c) => c.shot === i && c.kind === kind)) add("audio", "fail", `the ${kind} planned for this shot is missing`, i + 1);
  });
  for (const x of measured) {
    if (x.area === "motion") add("technical", quiet(x.scene), x.problem, x.scene, "motion");
    else if (x.area === "camera") add("continuity", "info", x.problem, x.scene, "transitions");
    else if (x.area === "sync") add("audio", /can't be heard/.test(x.problem) ? "fail" : "warning", x.problem, x.scene);
  }
  return out;
}

// clips: rows from clipRow; continuity: clipcheck.continuity(); film: filmIssues() or null (the stitch stopped early);
// ai: { state: "off"|"done"|"reused"|"failed"|"unavailable"|"skipped", scope, method, summary, scores, issues, error };
// cost: spend() below
function build({ technical = true, clips = [], continuity = [], film = null, ai = { state: "off" }, checks = [], cost = null }) {
  const all = [];
  for (const c of clips) for (const x of c.issues) all.push({ area: x.code === "noaudio" || x.code === "silent" || x.code === "clipping" ? "audio" : "technical", severity: x.severity, problem: x.problem, shot: c.n, part: PART_OF[x.code] || "integrity" });
  for (const x of continuity) if (!(x.code === "repeat" && (film || []).some((f) => f.area === "continuity" && f.shot === x.shot))) all.push({ area: "continuity", severity: x.severity, problem: x.problem, shot: x.shot, part: PART_OF[x.code] || "transitions" });
  all.push(...(film || []));
  const aiOn = ai.state === "done" || ai.state === "reused";
  const observed = aiOn ? (ai.issues || []).map((x) => ({ shot: x.scene, area: x.area, problem: x.problem, fix: x.fix })) : [];
  const unchecked = clips.some((c) => c.status === "unchecked");
  const areas = {};
  for (const k of ["technical", "continuity", "audio"]) areas[k] = !technical || !film ? (all.some((x) => x.area === k) ? clipcheck.worst(all.filter((x) => x.area === k)) : "unchecked") : clipcheck.worst(all.filter((x) => x.area === k));
  const story = observed.filter((x) => x.area === "story" || x.area === "action");
  areas.story = aiOn && /story/.test(ai.scope || "") ? (story.length ? "warning" : "pass") : "unchecked";
  const of = (sev) => all.filter((x) => x.severity === sev);
  const critical = of("fail"), warnings = of("warning"), info = of("info");
  const status = critical.length ? "fail" : warnings.length || observed.length ? "warning" : !technical || !film || unchecked ? "unchecked" : "pass";
  // no score without the whole measurement: a number from half the checks would flatter the film
  const marked = technical && film && !unchecked ? score(all, clips.length) : { score: null, parts: [] };
  return { v: 2, t: Date.now(), technical, status, score: marked.score, parts: marked.parts, areas, critical, warnings, info, clips, checks, cost, ai: { ...ai, issues: observed } };
}

// What Quality Control cost for one film. paid: the requests actually made in this stitch, { kind: "transcription" |
// "review", cost: what the provider charged, or null when it didn't say }. reused: answers kept from before, with what
// they cost then; they are never counted as new spending.
function spend({ paid = [], reused = [], clips = 0, clipsReused = 0, cuts = { checked: 0, reused: 0 }, film = false }) {
  const sum = (list) => +list.reduce((a, x) => a + (Number(x.cost) || 0), 0).toFixed(6);
  const of = (kind) => {
    const now = paid.filter((x) => x.kind === kind), old = reused.filter((x) => x.kind === kind);
    return { requests: now.length, cost: sum(now), unreported: now.filter((x) => x.cost == null).length, reused: old.length, saved: sum(old) };
  };
  return { free: { clips, clipsReused, cuts: cuts.checked, cutsReused: cuts.reused, film: !!film }, transcription: of("transcription"), review: of("review"),
    total: sum(paid), unreported: paid.filter((x) => x.cost == null).length };
}

module.exports = { build, clipRow, filmIssues, score, spend, AREAS, PARTS };
