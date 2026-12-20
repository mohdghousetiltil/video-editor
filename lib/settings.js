// App settings, saved on the server (DATA_DIR/data/settings.json) so every device sees the same ones.
const fs = require("fs");
const path = require("path");

// "provider" presets fill in the model choices; each choice can still be changed on its own.
const PRESETS = {
  default: {
    textModel: "nvidia/nemotron-3-super-120b-a12b",
    visionModel: "google/gemini-3.5-flash-lite",
    imageModel: "meta/muse-image",
  },
  muse: {
    textModel: "meta/muse-ember",
    visionModel: "meta/muse-spark-1.3",
    imageModel: "meta/muse-image",
  },
};
// what the Settings page offers (id, label); anything else is rejected
const CHOICES = {
  textModel: [
    ["nvidia/nemotron-3-super-120b-a12b", "Nemotron 3 Super (default)"],
    ["meta/muse-ember", "Muse Ember by Meta (cheapest)"],
    ["meta/muse-spark-1.3", "Muse Spark 1.3 by Meta (smartest)"],
    ["google/gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite"],
  ],
  visionModel: [
    ["google/gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite (fast, cheapest)"],
    ["meta/muse-spark-1.3", "Muse Spark 1.3 by Meta (slower, ~3x cost)"],
    ["google/gemini-3.5-flash", "Gemini 3.5 Flash (sharper, ~5x cost)"],
  ],
  orchestratorModel: [
    ["openai/gpt-5.6-luna-pro", "GPT-5.6 Luna Pro (cheap and smart, default, ~$0.01 a plan)"],
    ["google/gemini-3.5-flash", "Gemini 3.5 Flash (~$0.05 a plan)"],
    ["google/gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite (~$0.015 a plan)"],
    ["anthropic/claude-sonnet-5.5", "Claude Sonnet 5.5 (best taste, ~$0.06 a plan)"],
  ],
  directorModel: [
    ["google/gemini-3.5-flash", "Gemini 3.5 Flash (smart, default)"],
    ["google/gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite (cheaper)"],
    ["meta/muse-spark-1.3", "Muse Spark 1.3 by Meta"],
    ["nvidia/nemotron-3-super-120b-a12b", "Nemotron 3 Super"],
  ],
  imageModel: [
    ["meta/muse-image", "Muse Image by Meta (~$0.01, keeps faces)"],
    ["google/gemini-3.1-flash-image", "Gemini 3.1 Flash Image"],
    ["bytedance-seed/seedream-5-0-lite", "Seedream 5.0 Lite"],
    ["black-forest-labs/flux-3-image-klein", "FLUX 3 Klein (~$0.01)"],
  ],
};
const DEFAULTS = {
  provider: "default",
  ...PRESETS.default,
  monthlyCap: 30, // USD a month, from the 9th; 0 = no cap (only when the user turns it off on purpose)
  capSet: false, // true once the user saved a cap themselves
  dailyVideoCap: 1.5, // USD of video generation per day (0 = no limit)
  // Quality control (lib/clipcheck.js, lib/review.js). It only reports: no setting here can remake a clip.
  qcTechnical: true, // free ffmpeg checks of every clip and finished film
  qcAiVisual: false, // paid: the AI looks over the finished film (one request per film, shared with the story review)
  qcAiStory: false, // paid: the AI judges the storytelling of the finished film
  qcDetails: true, // show the report's per-shot details
  // Intelligence (lib/intelligence). Free: no AI calls, except the AI judge below.
  intelLearn: true, // remember every generated shot and how it went
  intelUse: true, // use approved lessons and measured model history
  intelMotion: true, // add continuity and motion-timing lines to Story action shots
  intelNightly: true, // every night at 12, add lessons seen at least twice to the prompts and the Director
  intelAiJudge: false, // paid: allows the "judge with AI" button on the Intelligence page (it still asks before every run)
  guestDailyCap: 1, // USD all guests ("Continue without passcode") may spend together per day; 0 = guests can't spend
  weeklyVideoCap: 10, // USD of video generation per week, Wednesday to Tuesday (0 = no limit)
  tz: "Australia/Sydney", // time zone that decides where "today" and the week start
  confirmUnder: 0,
  autoApprove: true, // no cost card: every spend is approved straight away (the daily and monthly caps still apply)
  directorModel: "google/gemini-3.5-flash", // the Director's brain (Auto)
  orchestratorModel: "openai/gpt-5.6-luna-pro", // the Orchestrator: plans the whole production (script, scenes, sound, edit)
  // default budgets for Auto, per job in dollars (changeable on each page)
  directorBudget: { clip: 0.5, story: 1, ugc: 0.8, poses: 0.15, motion: 1 },
  themeId: null, // the look (one of the 20 in lib/themes.js) added to every clip; null = none
  themeLock: false, // kept for older files: true whenever a look is chosen
  character: "", // character description added word for word to every clip
  profileName: "", // the owner's name, shown on the profile card in Settings
  camera: "locked", // "locked": one fixed angle, only characters move (MOTION_RULE); "look": the chosen look's own camera style decides
  keepDays: 14, // caches, stitch folders, frames
  keepShortsDays: 60, // finished Shorts
  voice: "am_michael",
};

module.exports = function createSettings(DATA) {
  const FILE = path.join(DATA, "settings.json");
  let cache = null, seen = null;
  // read again when the file changes on disk (a render worker receives the web service's copy with each job)
  const mtime = () => { try { return fs.statSync(FILE).mtimeMs; } catch { return 0; } };
  const get = () => {
    const t = mtime();
    if (!cache || t !== seen) {
      seen = t;
      try { cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(FILE, "utf8")) }; } catch { cache = { ...DEFAULTS }; }
      // older settings files saved "no cap" (0) as the default; give them the safe default unless a cap was chosen
      if (!cache.capSet && !(Number(cache.monthlyCap) > 0)) cache.monthlyCap = DEFAULTS.monthlyCap;
      // settings of features that no longer exist (automatic remaking, lip-sync) are dropped from older files
      for (const k of Object.keys(cache)) if (k === "clipRetries" || /^lip_?sync/i.test(k)) delete cache[k];
    }
    return cache;
  };
  // validate and merge a partial update from the Settings page
  const set = (patch) => {
    const next = { ...get() };
    if (patch.provider && PRESETS[patch.provider]) Object.assign(next, { provider: patch.provider }, PRESETS[patch.provider]);
    for (const k of Object.keys(CHOICES)) if (patch[k] && CHOICES[k].some(([id]) => id === patch[k])) next[k] = patch[k];
    if (patch.monthlyCap != null) { next.monthlyCap = Math.max(0, Math.min(10000, Number(patch.monthlyCap) || 0)); next.capSet = true; }
    for (const k of ["qcTechnical", "qcAiVisual", "qcAiStory", "qcDetails", "intelLearn", "intelUse", "intelMotion", "intelAiJudge", "intelNightly"]) if (typeof patch[k] === "boolean") next[k] = patch[k];
    if (patch.guestDailyCap != null && Number.isFinite(Number(patch.guestDailyCap))) next.guestDailyCap = Math.max(0, Math.min(100, +Number(patch.guestDailyCap).toFixed(2)));
    if (patch.dailyVideoCap != null && Number.isFinite(Number(patch.dailyVideoCap))) next.dailyVideoCap = Math.max(0, Math.min(1000, +Number(patch.dailyVideoCap).toFixed(2))); // (garbage is ignored, it must not turn the limit off)
    if (patch.weeklyVideoCap != null && Number.isFinite(Number(patch.weeklyVideoCap))) next.weeklyVideoCap = Math.max(0, Math.min(10000, +Number(patch.weeklyVideoCap).toFixed(2)));
    if (typeof patch.tz === "string" && patch.tz.trim()) { try { new Intl.DateTimeFormat("en-US", { timeZone: patch.tz.trim() }); next.tz = patch.tz.trim(); } catch {} }
    if (patch.autoApprove != null) next.autoApprove = !!patch.autoApprove;
    if (patch.confirmUnder != null) next.confirmUnder = Math.max(0, Math.min(5, Number(patch.confirmUnder) || 0));
    if (patch.keepDays != null) next.keepDays = Math.max(1, Math.min(365, Math.round(Number(patch.keepDays) || DEFAULTS.keepDays)));
    if (patch.keepShortsDays != null) next.keepShortsDays = Math.max(1, Math.min(3650, Math.round(Number(patch.keepShortsDays) || DEFAULTS.keepShortsDays)));
    if (typeof patch.voice === "string" && /^[\w-]{2,40}$/.test(patch.voice)) next.voice = patch.voice;
    if (patch.directorBudget && typeof patch.directorBudget === "object") {
      next.directorBudget = { ...DEFAULTS.directorBudget, ...next.directorBudget };
      for (const [k, v] of Object.entries(patch.directorBudget)) if (k in DEFAULTS.directorBudget && Number(v) > 0) next.directorBudget[k] = Math.min(50, +Number(v).toFixed(2));
    }
    if (patch.themeId === null || (typeof patch.themeId === "string" && /^[\w-]{1,40}$/.test(patch.themeId))) next.themeId = patch.themeId;
    if (typeof patch.themeLock === "boolean") next.themeLock = patch.themeLock && !!next.themeId;
    if (patch.camera === "locked" || patch.camera === "look") next.camera = patch.camera;
    if (typeof patch.profileName === "string") next.profileName = patch.profileName.replace(/\s+/g, " ").trim().slice(0, 40);
    if (typeof patch.character === "string") next.character = patch.character.replace(/\s+/g, " ").trim().slice(0, 1500);
    // a model picked by hand that differs from the preset makes it a custom mix
    const p = PRESETS[next.provider];
    if (p && Object.keys(p).some((k) => p[k] !== next[k])) next.provider = "custom";
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(next, null, 2));
    cache = next; seen = mtime();
    return next;
  };
  return { get, set, CHOICES, PRESETS, DEFAULTS };
};
module.exports.PRESETS = PRESETS;
module.exports.CHOICES = CHOICES;
module.exports.DEFAULTS = DEFAULTS;
