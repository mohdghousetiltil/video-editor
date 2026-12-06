// The optional AI judge: the vision model from Settings looks at the shots nothing else could decide ("Not judged") and
// says what is wrong with each, with reasons. It is off by default, runs only when the owner presses the button on the
// Intelligence page and accepts the estimated cost, and sends one request per shot. Answers are kept by the clip's
// content, model and rubric, so the same question is never paid for twice. Each request holds its estimated price
// against the monthly cap until the answer is in; a request that was sent and got no usable price (timeout, server
// error) stays counted as uncertain spend until the month ends. It only judges: nothing here can make or remake a video.
// It lives outside the Intelligence Core, which makes no requests; it only hands its verdicts to it.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { reviewCopy, frames } = require("./review");
const { CATEGORIES } = require("./intelligence/evaluation");

const AUDIO = ["poor-audio", "wrong-dialogue"];
// what one clip on its own can show; transitions, provider failures and delivery specs are judged elsewhere
const SEEN = ["weak-motion", "frozen-subject", "unnatural-motion", "wrong-character", "wrong-clothing", "wrong-environment", "wrong-action", "missing-event", "camera", "repeated-frames", "artefacts", "prompt-interpretation"];
const OUTPUT_TOKENS = 700, INPUT_TEXT = 900, FRAME_TOKENS = 300, FRAMES = 5, VIDEO_PER_SEC = 320, MARGIN = 1.3;
const UNPRICED = 0.01; // per shot, when the price list can't be read: deliberately on the high side
const round = (n) => +Number(n).toFixed(5);
const fail = (message, status, extra) => { throw Object.assign(new Error(message), { status, ...extra }); };
const watchesVideo = (model) => /^google\//.test(model);
const hashOf = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const thisMonth = () => new Date().toISOString().slice(0, 7); // as the spend ledger counts months
// a failure that proves the request never reached the provider
const NEVER_SENT = /ECONNREFUSED|ENOTFOUND|EAI_AGAIN/i;

function messages(x, categories, withSound) {
  const sys = [
    "You judge ONE AI-generated video shot against what was asked for. Report only real problems a viewer would notice, and only what you can actually perceive in what you were given.",
    "The verdict is \"good\" when the shot is usable as it is, \"bad\" when it clearly does not deliver what was asked or is visibly broken, \"unclear\" when you cannot tell.",
    "Camera movement is never evidence that the subject performed an action. Voices and music may be added later: do not report silence.",
    `Reply with ONLY JSON: {"verdict":"good"|"bad"|"unclear","summary":"one sentence saying why","issues":[{"category":"<one of: ${categories.join(", ")}>","severity":"fail"|"warning","reason":"what you saw, short"}]}. At most 4 issues, most important first.`,
    withSound ? "" : "Judge the picture only.",
  ].filter(Boolean).join(" ");
  const asked = [`Asked for: ${String(x.idea || x.prompt).slice(0, 600)}`, x.idea && x.prompt && x.prompt !== x.idea ? `Full prompt sent to the video model: ${String(x.prompt).slice(0, 1500)}` : "",
    `Kind of shot: ${x.task}`, x.camera?.mode === "locked" ? "The camera was meant to stay still." : ""].filter(Boolean).join("\n");
  return { sys, asked };
}

// changes by itself when the questions or the kinds of problem change, so an old answer is never reused for new ones
const RUBRIC = crypto.createHash("sha256").update(JSON.stringify([messages({ prompt: "", task: "" }, [...SEEN, ...AUDIO], true).sys, SEEN, AUDIO, FRAMES])).digest("hex").slice(0, 12);

// the reply, reduced to what is stored; anything unusable is "unclear"
function parse(text, categories) {
  let j = null;
  try { const t = String(text); j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch {}
  if (!j) return { verdict: "unclear", summary: "The model's answer could not be read.", issues: [] };
  const issues = (Array.isArray(j.issues) ? j.issues : []).filter((i) => i && categories.includes(i.category) && String(i.reason || "").trim())
    .map((i) => ({ category: i.category, severity: i.severity === "fail" ? "fail" : "warning", reason: String(i.reason).slice(0, 200) })).slice(0, 4);
  const summary = String(j.summary || "").slice(0, 240);
  let verdict = issues.some((i) => i.severity === "fail") || j.verdict === "bad" ? "bad" : j.verdict === "good" ? "good" : "unclear";
  // "bad" has to say what is bad
  if (verdict === "bad" && !issues.length) verdict = "unclear";
  if (verdict === "bad" && !issues.some((i) => i.severity === "fail")) issues[0].severity = "fail";
  return { verdict, summary, issues };
}

function createAiJudge({ intel, videoDir, cacheDir, run, mediaDuration, settings, getKey, API, orFetch, orHeaders, spend, fetcher = (...a) => fetch(...a) }) {
  const busy = new Map(); // clip hash -> the request now being paid for
  let priceList = null;

  // dollars per token for the vision model, from OpenRouter's public list (free to read); null when unknown
  async function price(model) {
    if (!priceList || Date.now() - priceList.t > 6 * 3600000) {
      try {
        const r = await fetcher(`${API}/models`, { headers: { Authorization: `Bearer ${getKey()}` }, signal: AbortSignal.timeout(10000) });
        const j = r.ok ? await r.json() : null;
        if (j && Array.isArray(j.data)) priceList = { t: Date.now(), v: new Map(j.data.map((m) => [m.id, m.pricing || {}])) };
      } catch {}
    }
    const p = priceList && priceList.v.get(model);
    const input = Number(p?.prompt), output = Number(p?.completion);
    return input > 0 && output >= 0 ? { input, output } : null;
  }
  const secondsOf = (x) => Number(x.qc?.duration) || Number(x.params?.duration) || 10;
  function estimateShot(x, model, p) {
    if (!p) return UNPRICED;
    const input = INPUT_TEXT + (watchesVideo(model) ? secondsOf(x) * VIDEO_PER_SEC : FRAMES * FRAME_TOKENS);
    return round((input * p.input + OUTPUT_TOKENS * p.output) * MARGIN);
  }

  const clipFile = (x) => { const f = path.join(videoDir, path.basename(x.id) + ".mp4"); return fs.existsSync(f) ? f : null; };
  const keyOf = (hash, model) => crypto.createHash("sha256").update(`${hash}|${model}|${RUBRIC}`).digest("hex");
  const keepFile = (hash, model) => path.join(cacheDir, keyOf(hash, model) + ".json");
  // an answer already paid for: the same clip, asked of the same model with the same rubric
  function kept(hash, model) {
    try { return JSON.parse(fs.readFileSync(keepFile(hash, model), "utf8")); } catch { return null; }
  }

  // money asked for and not yet in the spend ledger. "reserved": not sent yet. "submitted": sent, no answer yet.
  // "uncertain": sent and no price came back, so it may or may not have been charged. Estimates only, never logged as spent.
  const holdFile = path.join(cacheDir, "pending-spend.json");
  const holds = new Map();
  try {
    for (const h of JSON.parse(fs.readFileSync(holdFile, "utf8"))) if (h.state !== "reserved") holds.set(h.id, { ...h, state: "uncertain" }); // a restart: the answer is not coming
  } catch (e) { if (e.code !== "ENOENT") console.error("judge pending spend:", e.message); }
  function saveHolds() {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(holdFile + ".tmp", JSON.stringify([...holds.values()].filter((h) => h.month === thisMonth())));
    fs.renameSync(holdFile + ".tmp", holdFile);
  }
  const trySave = () => { try { saveHolds(); } catch (e) { console.error("judge pending spend:", e.message); } };
  const now = () => [...holds.values()].filter((h) => h.month === thisMonth());
  const sumOf = (list) => list.reduce((a, h) => a + h.estimate, 0);
  // checking the cap and taking the money, and giving it back, happen one at a time
  let queue = Promise.resolve();
  const locked = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
  const reserve = (estimate, cap, hash, model) => locked(async () => {
    if (cap) {
      const used = await spend.capUsed();
      if (used + sumOf(now()) + estimate > cap) fail(`Judging this shot (about $${estimate.toFixed(4)}) would pass the monthly spending cap of $${cap.toFixed(2)}.`, 402, { cap: true });
    }
    const h = { id: crypto.randomUUID(), hash, model, estimate, month: thisMonth(), t: Date.now(), state: "reserved" };
    holds.set(h.id, h);
    try { saveHolds(); } catch (e) { holds.delete(h.id); fail("The pending spend could not be saved, so nothing was sent: " + e.message, 500); }
    return h;
  });
  const release = (h) => locked(() => { holds.delete(h.id); trySave(); });
  const settle = (h, cost, model) => locked(() => { spend.log("AI judge", cost, model); holds.delete(h.id); trySave(); });
  const doubt = (h) => locked(() => { h.state = "uncertain"; trySave(); });
  const waiting = (model) => intel.unjudged().filter((x) => !x.ai || (x.ai.verdict === "unclear" && x.ai.model !== model));

  // what pressing the button would do and cost. Reads only
  async function plan() {
    const set = settings(), model = set.visionModel, p = await price(model);
    const shots = [], seen = new Set();
    let missing = 0, cached = 0, paid = 0, estimate = 0;
    for (const x of waiting(model)) {
      const file = clipFile(x);
      if (!file) { missing++; continue; }
      const hash = hashOf(file), free = !!kept(hash, model) || seen.has(hash);
      seen.add(hash);
      const cost = free ? 0 : estimateShot(x, model, p);
      if (free) cached++; else { paid++; estimate += cost; }
      shots.push({ id: x.id, cost });
    }
    const cap = Number(set.monthlyCap) || 0;
    const left = cap ? Math.max(0, cap - (await spend.capUsed()) - sumOf(now())) : null;
    const unsure = now().filter((h) => h.state === "uncertain");
    return { enabled: set.intelAiJudge === true, hasKey: !!getKey(), model, method: watchesVideo(model) ? "watches each clip with its sound" : `looks at ${FRAMES} frames of each clip`,
      shots, paid, cached, missing, estimate: round(estimate), priced: !!p, capLeft: left === null ? null : round(left), capBlock: await spend.capBlock(),
      uncertain: { requests: unsure.length, estimate: round(sumOf(unsure)) } };
  }

  async function ask(x, file, model, hold) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vd0-judge-"));
    try {
      fs.copyFileSync(file, path.join(dir, "clip.mp4"));
      let url = null;
      if (watchesVideo(model)) try { url = await reviewCopy(run, dir, "clip.mp4"); } catch (e) { console.error("judge copy failed, using frames:", e.message); }
      const withSound = !!url && x.params?.audio === true;
      const categories = withSound ? [...SEEN, ...AUDIO] : SEEN;
      const { sys, asked } = messages(x, categories, withSound);
      const content = [{ type: "text", text: asked }];
      if (url) content.push({ type: "text", text: "THE SHOT:" }, { type: "video_url", video_url: { url } });
      else {
        const length = (await mediaDuration(file)) || secondsOf(x);
        const [pics] = await frames(run, dir, "clip.mp4", [{ start: 0, length }]);
        if (!pics.length) fail("No frames could be read from this clip.", 422);
        content.push({ type: "text", text: "Frames of the shot, in time order (no sound):" }, ...pics.map((u) => ({ type: "image_url", image_url: { url: u } })));
      }
      const body = JSON.stringify({ model, max_tokens: 1500, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages: [{ role: "system", content: sys }, { role: "user", content }] });
      hold.state = "submitted";
      try { saveHolds(); } catch (e) { hold.state = "reserved"; fail("The pending spend could not be saved, so nothing was sent: " + e.message, 500); }
      const unsure = " The provider may still charge for it, so its estimate stays counted against this month's cap.";
      let r;
      // never retried: a second try could be a second charge
      try { r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(90000), body }, { retries: 0, safe: false }); }
      catch (e) {
        if (NEVER_SENT.test(String(e.cause?.code || e.message))) { hold.state = "reserved"; throw e; }
        await doubt(hold);
        fail(`The AI judge gave no answer (${e.message}).` + unsure, 502);
      }
      const j = await r.json().catch(() => ({}));
      const cost = typeof j.usage?.cost === "number" ? j.usage.cost : null;
      if (!r.ok) {
        const refused = r.status >= 400 && r.status < 500 && r.status !== 408; // turned away: not charged
        if (cost !== null) await settle(hold, cost, model);
        else if (refused) await release(hold);
        else await doubt(hold);
        fail((j.error?.message || `The AI judge failed (${r.status}).`) + (cost === null && !refused ? unsure : ""), 502);
      }
      if (cost !== null) await settle(hold, cost, model); else await doubt(hold);
      return { ...parse(j.choices?.[0]?.message?.content || "", categories), model, method: url ? "watched" : "frames only", cost, estimate: hold.estimate, rubric: RUBRIC, t: Date.now() };
    } finally { fs.rm(dir, { recursive: true, force: true }, () => {}); }
  }

  // judge one shot. maxCost is the estimate the user accepted for it; a reused answer costs nothing
  async function judgeShot(id, { maxCost = 0 } = {}) {
    const set = settings(), model = set.visionModel;
    if (set.intelAiJudge !== true) fail("The AI judge is switched off.", 409);
    const x = intel.get(id);
    if (!x) fail("No record of that clip.", 404);
    if (!waiting(model).some((w) => w.id === x.id)) fail("This shot is not waiting to be judged.", 409);
    const file = clipFile(x);
    if (!file) fail("The clip is no longer on the server.", 410);
    const hash = hashOf(file);
    const key = keyOf(hash, model);
    while (busy.has(key)) await busy.get(key).catch(() => {});
    let answer = kept(hash, model);
    const reused = !!answer;
    if (!answer) {
      const job = (async () => {
        if (!getKey()) fail("OPENROUTER_API_KEY missing. Put it in .env and restart.", 500);
        const blocked = await spend.capBlock();
        if (blocked) fail(blocked, 402, { cap: true });
        const cost = estimateShot(x, model, await price(model));
        if (cost > Number(maxCost) + 1e-6) fail("The estimated cost has changed. Press the button again to see the new price.", 409);
        const hold = await reserve(cost, Number(set.monthlyCap) || 0, hash, model);
        let out;
        try { out = await ask(x, file, model, hold); }
        catch (e) { if (hold.state === "reserved") await release(hold); throw e; } // nothing was sent
        try { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(keepFile(hash, model), JSON.stringify(out)); } catch (e) { console.error("judge cache:", e.message); }
        return out;
      })();
      busy.set(key, job);
      try { answer = await job; } finally { busy.delete(key); }
    }
    const done = intel.verdict(x.id, { ...answer, hash, reused });
    return { id: done.id, outcome: done.outcome, ai: done.ai, charged: reused ? 0 : answer.cost };
  }

  return { plan, judgeShot };
}

module.exports = { createAiJudge, parse, UNPRICED };
