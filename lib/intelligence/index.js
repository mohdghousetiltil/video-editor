// The Intelligence Core: experience memory, lessons, model history, motion and continuity planning. It knows nothing
// about providers or HTTP; the server tells it what happened and asks what it has learnt. It makes no AI calls (the
// optional AI judge, lib/ai-judge.js, runs only from its button and hands its verdicts back here) and never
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
const taxonomy = require("./taxonomy");
const profiles = require("./profiles");
const analytics = require("./analytics");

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
  function prepare({ prompt = "", shot = null, model, feature = "", cameraMode = "locked", seconds = 5, previous = [], cast = [], refVideos = 0, index = null, format = null }) {
    // a production format is its own kind of work: its lessons, results and Director nudges are never mixed with others
    const task = format || motion.taskFor({ prompt, shot, feature, refVideos });
    const spec = refVideos || feature === "Face swap" ? null : motion.spec({ prompt, shot, cameraMode, seconds });
    const rules = on("intelUse") ? lessons.retrieve(book(), { model, task }) : [];
    const direct = on("intelMotion") && !!shot && !format; // single prompts are the user's own words: only approved lessons are added
    const shape = taxonomy.shapeOf({ prompt, shot, task, motion: spec, camera: { mode: cameraMode, type: spec?.camera?.type }, cast, index, feature, format });
    const omit = direct && on("intelUse") ? profiles.omissions(all(), { model, category: shape.category }) : [];
    const built = engine.build({ base: [prompt, shot?.from, shot?.to].join(" "), lessons: rules, continuity: direct && previous.length ? continuity.carry(previous, { ...shot, prompt }, cast).note : "",
      motionLines: direct ? motion.promptParts(spec) : [], omit, cameraFixed: cameraMode === "locked", energy: shot?.energy });
    return { task, motion: spec, shape, omitted: omit, ...built };
  }

  function record(input) {
    if (!on("intelLearn")) return null;
    // the same job reported twice is the same record: it is never reset to "submitted"
    if (experience.idOf(input.id) && get(input.id)) return get(input.id);
    const task = input.format || input.task || motion.taskFor({ prompt: input.idea || input.prompt, shot: input.shot, feature: input.feature, refVideos: input.refVideos });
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

  // a piece of work that is reported once it has ended (a still picture, a Clipper render), or reported again after a
  // retry: kept under its own id, so a repeated event updates the record and never adds a second one
  function capture({ result, run = null, latencyMs = null, ...input }) {
    if (!on("intelLearn")) return null;
    const id = experience.idOf(input.id) || experience.newId("x");
    const old = get(id), x = old || record({ ...input, id });
    if (!result) return x;
    // another attempt at the same thing (a retried render) adds what it cost; the same attempt reported again does not
    const again = !!old && !!old.completedAt && run != null && old.run != null && old.run !== run;
    const earlier = again ? (old.cost || 0) + (old.earlierCost || 0) : old?.earlierCost || 0;
    const done = experience.complete({ ...x, ...(input.settings ? { settings: experience.clean(input.settings) } : {}), cost: null, error: null, completedAt: !again && old ? old.completedAt : null }, { ...result, t: now() });
    const cost = Number.isFinite(result.cost) ? +(result.cost + earlier).toFixed(4) : again ? null : x.cost;
    // how long it took is only kept when it was measured
    return rejudge({ ...done, run, earlierCost: earlier, cost, latencyMs: Number.isFinite(latencyMs) ? latencyMs : null,
      params: { ...done.params, duration: input.duration ?? done.params.duration } });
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
      rejudge({ ...x, filmId, index: x.index ?? i, filmIssues: mine, film: qc ? experience.clean({ score: qc.score ?? null, status: qc.status ?? null }) : x.film || null });
    });
  }

  // the user's word on one shot. rating null takes it back
  function feedback(id, { rating = null, reason = "" } = {}) {
    const x = get(id);
    if (!x) throw Object.assign(new Error("No record of that clip."), { status: 404 });
    if (rating !== null && !evaluation.RATINGS[rating]) throw Object.assign(new Error("Unknown rating."), { status: 400 });
    return rejudge({ ...x, feedback: rating ? { rating, reason: experience.text(reason, 300), t: now() } : null });
  }
  // the shots nothing has decided yet, and the AI judge's answer for one of them
  const unjudged = () => all().filter((x) => !x.archived && taxonomy.isVideo(x) && x.status === "completed" && x.outcome === "unrated").sort((a, b) => b.t - a.t);
  function verdict(id, ai) {
    const x = get(id);
    if (!x) throw Object.assign(new Error("No record of that clip."), { status: 404 });
    return rejudge({ ...x, ai: experience.clean(ai) });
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

  // once per calendar day: every lesson that could be approved by hand (seen at least twice) and was not rejected goes into
  // use. Each one is a normal numbered rule version, so it can be removed or rolled back.
  function nightly() {
    if (!on("intelNightly") || !on("intelUse")) return null;
    const day = new Date(now()).toDateString(), last = store.get("lesson", "nightly");
    if (last?.day === day) return null;
    const fresh = lessonList().filter((l) => l.status === "pending" && l.canApprove);
    for (const l of fresh) decide(l.id, "approve");
    // experience: one for each run that really happens at night (12 to 6); a daytime catch-up learns but does not count
    const nights = (last?.nights || 0) + (new Date(now()).getHours() < 6 ? 1 : 0);
    store.put("lesson", "nightly", { day, t: now(), added: fresh.length, nights });
    return fresh.length;
  }

  // archive: keep the records but stop counting them. delete: remove them. Approved rules stay either way.
  function clear(mode) {
    if (mode !== "archive" && mode !== "delete") throw Object.assign(new Error("Choose archive or delete."), { status: 400 });
    let n = 0;
    for (const x of all()) { if (mode === "delete") store.del("experience", x.id); else if (!x.archived) store.put("experience", x.id, { ...x, archived: true }); else continue; n++; }
    return n;
  }

  const adjustments = () => (on("intelUse") ? ranking.nudges(all()) : {});
  // each model's measured results, by model id (the model router reads these)
  const performance = () => Object.fromEntries(ranking.performance(all().filter(ranking.counted)).map((p) => [p.model, p]));

  function trends(list, weeks = 8) {
    const end = now();
    return Array.from({ length: weeks }, (_, k) => {
      const from = end - (weeks - k) * WEEK, in_ = list.filter((x) => x.t > from && x.t <= from + WEEK), s = ranking.stats(in_);
      return { from, shots: s.shots, judged: s.judged, successRate: s.successRate };
    });
  }
  // the only paid calls: AI judge answers that were bought (not reused) for shots still remembered
  function aiSpend() {
    const bought = all().filter((x) => x.ai && !x.ai.reused);
    return { paidCalls: bought.length, cost: +bought.reduce((a, x) => a + (Number(x.ai.cost) || 0), 0).toFixed(5) };
  }
  function summary() {
    // video shots and face swaps; stills and Clipper renders are counted apart (analytics.workflows)
    const list = all().filter(ranking.counted), perf = ranking.performance(list), ls = lessonList(), b = book();
    const count = (o) => list.filter((x) => x.outcome === o).length;
    const categories = {};
    for (const x of list) if (x.outcome !== "success") for (const c of new Set((x.failures || []).map((f) => f.category))) categories[c] = (categories[c] || 0) + 1;
    return {
      switches: { learn: on("intelLearn"), use: on("intelUse"), motion: on("intelMotion"), nightly: on("intelNightly") },
      nightly: store.get("lesson", "nightly") || null,
      // how much it has learnt (not how good the videos are): rules in use up to 40, rated shots up to 30, nights up to 30
      ...(() => { const nights = store.get("lesson", "nightly")?.nights || 0;
        return { experience: nights, score: Math.round(Math.min(b.active.length, 10) * 4 + Math.min(count("success") + count("failed"), 50) * 0.6 + Math.min(nights, 30)) }; })(),
      totals: { shots: list.length, archived: all().filter((x) => x.archived).length, success: count("success"), failed: count("failed"), flagged: count("flagged"), unrated: count("unrated"), withFeedback: list.filter((x) => x.feedback).length },
      lessons: { pending: ls.filter((l) => l.status === "pending").length, verified: b.active.length, version: b.version },
      categories: Object.entries(categories).sort((a, z) => z[1] - a[1]).map(([id, n]) => ({ id, label: evaluation.CATEGORIES[id]?.label || id, count: n })),
      trends: trends(list), models: perf, bestByTask: ranking.bestByTask(perf), promptVersions: ranking.promptVersions(list), minJudged: ranking.MIN_JUDGED,
      spend: aiSpend(), storage: store.status(),
    };
  }

  const insights = () => analytics.insights(all());
  // one production format on its own: results by model, shot type and camera, with cost, remakes and judgements
  function formatReport(format) {
    const list = all().filter((x) => ranking.counted(x) && x.format === format);
    const by = (key) => [...list.reduce((m, x) => { const k = x.formatData?.[key] || "not recorded"; return m.set(k, [...(m.get(k) || []), x]); }, new Map())].map(([value, l]) => ({ value, ...ranking.stats(l) }));
    return { format, shots: list.length, cost: +list.reduce((a, x) => a + (Number(x.cost) || 0), 0).toFixed(4), remakes: list.filter((x) => x.remakeOf).length,
      rated: list.filter((x) => x.feedback).length, aiJudged: list.filter((x) => x.ai).length, models: ranking.performance(list), shotTypes: by("shotType"), cameras: by("camera"), categories: by("storyCategory"), minJudged: ranking.MIN_JUDGED };
  }
  const versions = (q) => analytics.promptVersions(all(), q);
  const compare = (a, b, by) => analytics.compare(all(), a, b, by);
  const profile = (model) => profiles.profile(all(), model);

  return { performance, formatReport, insights, versions, compare, profile, capture, prepare, record, finish, film, feedback, unjudged, verdict, rate, decide, rollback, nightly, clear, adjustments, summary, get,
    // kind: "shots" (video and face swaps), one kind, or nothing for everything
    experiences: ({ limit = 100, outcome, model, task, kind } = {}) => all().filter((x) => (!kind || (kind === "shots" ? taxonomy.isVideo(x) : taxonomy.kindOf(x) === kind)) && (!outcome || x.outcome === outcome) && (!model || x.model === model) && (!task || x.task === task)).sort((a, b) => b.t - a.t).slice(0, Math.max(1, Math.min(500, limit))),
    successes: (q) => lessons.successes(all(), q),
    lessons: lessonList, rules: book, flush: store.flush, sync: store.sync };
}

module.exports = { createIntelligence, registry: registry.registry, motion, continuity, actions: require("./actions"), evaluation, RATINGS: evaluation.RATINGS };
