// The Intelligence Core: experience memory, lessons, model history, motion and continuity planning. It knows nothing
// about providers or HTTP; the server tells it what happened and asks what it has learnt. It makes no AI calls and never
// starts, repeats or changes a generation by itself. "Learning" here means remembering and measuring: no third-party
// model is retrained and nothing is sent anywhere.
const { createStore } = require("./store");
const experience = require("./experience");
const evaluation = require("./evaluation");
const lessons = require("./lessons");
const ranking = require("./model-ranking");
const registry = require("./model-capabilities");
const motion = require("./motion-director");
const continuity = require("./continuity");
const engine = require("./prompt-engine");

const WEEK = 7 * 86400000;

function createIntelligence(dir, { db = null, space = "owner", settings = () => ({}), now = Date.now, max, syncMs } = {}) {
  const store = createStore(dir, { db, space, max, syncMs });
  const on = (k) => settings()[k] !== false;
  const all = () => store.all("experience");
  const book = () => store.get("lesson", "rules") || lessons.emptyBook();
  const saveBook = (b) => store.put("lesson", "rules", b);
  const rejudge = (x) => store.put("experience", x.id, { ...x, ...evaluation.judge(x) });
  const get = (id) => store.get("experience", id);

  // before a shot is sent: its kind, its motion plan, and the lines worth adding to its prompt
  function prepare({ prompt = "", shot = null, model, feature = "", cameraMode = "locked", seconds = 5, previous = [], cast = [], refVideos = 0 }) {
    const task = motion.taskFor({ prompt, shot, feature, refVideos });
    const spec = refVideos || feature === "Face swap" ? null : motion.spec({ prompt, shot, cameraMode, seconds });
    const rules = on("intelUse") ? lessons.retrieve(book(), { model, task }) : [];
    const direct = on("intelMotion") && !!shot; // single prompts are the user's own words: only approved lessons are added
    const built = engine.build({ base: [prompt, shot?.from, shot?.to].join(" "), lessons: rules, continuity: direct && previous.length ? continuity.carry(previous, { ...shot, prompt }, cast).note : "",
      motionLines: direct ? motion.promptLines(spec) : [], cameraFixed: cameraMode === "locked", energy: shot?.energy });
    return { task, motion: spec, ...built };
  }

  function record(input) {
    if (!on("intelLearn")) return null;
    const task = input.task || motion.taskFor({ prompt: input.idea || input.prompt, shot: input.shot, feature: input.feature, refVideos: input.refVideos });
    const x = experience.create({ ...input, task, t: now() });
    // the same shot made again means the earlier take was replaced
    const earlier = all().filter((p) => p.id !== x.id && ((x.remakeOf && p.id === x.remakeOf) || (experience.idOf(input.shotId) && p.shotId === x.shotId && p.productionId === x.productionId)));
    const last = earlier.sort((a, b) => b.t - a.t)[0];
    if (last) {
      x.remakeOf = last.id;
      // a take that never arrived was not "replaced": its failure already says it
      if (last.status !== "failed" && last.status !== "cancelled") rejudge({ ...last, signals: { ...last.signals, remade: true,
        editedPrompt: experience.changedPrompt(last.idea || last.prompt, x.idea || x.prompt), changedModel: last.model !== x.model } });
    }
    return rejudge(x);
  }

  // a job ended. fallback describes a job that was never recorded (face swap, or learning switched on midway)
  function finish(jobId, result, fallback) {
    let x = get(jobId);
    if (!x) {
      if (!fallback || !on("intelLearn")) return null;
      x = experience.create({ ...fallback, id: jobId, task: motion.taskFor({ prompt: fallback.prompt, feature: fallback.feature }), t: fallback.t || now() });
    }
    if (x.completedAt && x.status === result.status && (x.qc || !result.quality)) return x; // already known
    return rejudge(experience.complete(x, { ...result, t: now() }));
  }

  // a film was stitched from these clips: what its free checks found in particular shots
  function film({ filmId, ids = [], qc }) {
    const found = qc ? [...(qc.critical || []), ...(qc.warnings || [])] : [];
    ids.forEach((id, i) => {
      const x = get(id);
      if (!x) return;
      // only what the video model can be answerable for: narration, mixing and loudness are made here
      const mine = found.filter((f) => f.shot === i + 1 && (f.part === "motion" || f.part === "transitions"))
        .map((f) => ({ film: true, code: "film", category: f.part === "motion" ? "weak-motion" : "wrong-transition", severity: f.severity, problem: experience.text(f.problem, 200) }));
      rejudge({ ...x, filmId, index: x.index ?? i, filmIssues: mine });
    });
  }

  // the user's word on one shot. rating null takes it back
  function feedback(id, { rating = null, reason = "" } = {}) {
    const x = get(id);
    if (!x) throw Object.assign(new Error("No record of that clip."), { status: 404 });
    if (rating !== null && !evaluation.RATINGS[rating]) throw Object.assign(new Error("Unknown rating."), { status: 400 });
    return rejudge({ ...x, feedback: rating ? { rating, reason: experience.text(reason, 300), t: now() } : null });
  }
  // a 1-5 rating or "kept" on a film or a clip in History
  function rate(ids, { rating, kept }) {
    for (const id of ids) {
      const x = get(id);
      if (x) rejudge({ ...x, signals: { ...x.signals, ...(rating ? { filmRating: rating } : {}), ...(typeof kept === "boolean" ? { accepted: kept } : {}) } });
    }
  }

  const lessonList = () => lessons.list(all(), book());
  function decide(lessonId, action) { return saveBook(lessons.decide(book(), lessonList().find((l) => l.id === lessonId), action)); }
  const rollback = (version) => saveBook(lessons.rollback(book(), Number(version)));

  // archive: keep the records but stop counting them. delete: remove them. Approved rules stay either way.
  function clear(mode) {
    if (mode !== "archive" && mode !== "delete") throw Object.assign(new Error("Choose archive or delete."), { status: 400 });
    let n = 0;
    for (const x of all()) { if (mode === "delete") store.del("experience", x.id); else if (!x.archived) store.put("experience", x.id, { ...x, archived: true }); else continue; n++; }
    return n;
  }

  const adjustments = () => (on("intelUse") ? ranking.nudges(all()) : {});

  function trends(list, weeks = 8) {
    const end = now();
    return Array.from({ length: weeks }, (_, k) => {
      const from = end - (weeks - k) * WEEK, in_ = list.filter((x) => x.t > from && x.t <= from + WEEK), s = ranking.stats(in_);
      return { from, shots: s.shots, judged: s.judged, successRate: s.successRate };
    });
  }
  function summary() {
    const list = all().filter((x) => !x.archived), perf = ranking.performance(list), ls = lessonList(), b = book();
    const count = (o) => list.filter((x) => x.outcome === o).length;
    const categories = {};
    for (const x of list) if (x.outcome !== "success") for (const c of new Set((x.failures || []).map((f) => f.category))) categories[c] = (categories[c] || 0) + 1;
    return {
      switches: { learn: on("intelLearn"), use: on("intelUse"), motion: on("intelMotion") },
      totals: { shots: list.length, archived: all().length - list.length, success: count("success"), failed: count("failed"), flagged: count("flagged"), unrated: count("unrated"), withFeedback: list.filter((x) => x.feedback).length },
      lessons: { pending: ls.filter((l) => l.status === "pending").length, verified: b.active.length, version: b.version },
      categories: Object.entries(categories).sort((a, z) => z[1] - a[1]).map(([id, n]) => ({ id, label: evaluation.CATEGORIES[id]?.label || id, count: n })),
      trends: trends(list), models: perf, bestByTask: ranking.bestByTask(perf), promptVersions: ranking.promptVersions(list), minJudged: ranking.MIN_JUDGED,
      spend: { paidCalls: 0, cost: 0 }, storage: store.status(),
    };
  }

  return { prepare, record, finish, film, feedback, rate, decide, rollback, clear, adjustments, summary, get,
    experiences: ({ limit = 100, outcome, model, task } = {}) => all().filter((x) => (!outcome || x.outcome === outcome) && (!model || x.model === model) && (!task || x.task === task)).sort((a, b) => b.t - a.t).slice(0, Math.max(1, Math.min(500, limit))),
    successes: (q) => lessons.successes(all(), q),
    lessons: lessonList, rules: book, flush: store.flush, sync: store.sync };
}

module.exports = { createIntelligence, registry: registry.registry, motion, continuity, evaluation, RATINGS: evaluation.RATINGS };
