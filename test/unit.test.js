// Unit tests for the pure parts: run with `node --test` (Node 18+, nothing to install).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { cleanSegments, toSec, parseTime } = require("../lib/cut");
const { glitchFilter } = require("../glitch");
const { perSecond, toTable } = require("../lib/prices");
const { summarise } = require("../lib/spend");
const { createLimiter } = require("../lib/queue");
const { orFetch } = require("../lib/openrouter");
const { sweep } = require("../lib/cleanup");
const createSettings = require("../lib/settings");

const total = (segs) => segs.reduce((a, s) => a + s.end - s.start, 0);

test("times: seconds, m:ss and h:mm:ss", () => {
  assert.equal(toSec(12.5), 12.5);
  assert.equal(toSec("1:02:03"), 3723);
  assert.equal(toSec("00:12:30.500"), 750.5);
  assert.ok(Number.isNaN(toSec("abc")));
  assert.equal(parseTime("12:30"), 750);
  assert.equal(parseTime("95"), 95);
  assert.equal(parseTime(""), null);
  assert.equal(parseTime("12m"), null);
});

test("edit: pieces are ordered, merged, clamped and fit the length", () => {
  const segs = cleanSegments({ segments: [{ start: 50, end: 60 }, { start: 10, end: 22 }, { start: 59, end: 65 }] }, 0, 1000, 15, 30);
  assert.deepEqual(segs, [{ start: 10, end: 22 }, { start: 50, end: 65 }]);
  assert.ok(total(segs) >= 15 && total(segs) <= 30);
});

test("edit: too long is trimmed from the end, too short is grown", () => {
  const long = cleanSegments({ segments: [{ start: 0, end: 50 }] }, 0, 100, 15, 30);
  assert.equal(total(long), 30);
  const short = cleanSegments({ segments: [{ start: 40, end: 45 }] }, 0, 100, 15, 30);
  assert.equal(total(short), 15);
});

test("edit: stays inside the creator's time range", () => {
  const segs = cleanSegments({ segments: [{ start: 100, end: 140 }] }, 120, 200, 15, 30);
  assert.ok(segs[0].start >= 120, "starts inside the range");
  assert.ok(segs[segs.length - 1].end <= 200);
  // a range shorter than the minimum is used as it is
  assert.deepEqual(cleanSegments({ segments: [{ start: 0, end: 5 }] }, 300, 310, 15, 30), [{ start: 300, end: 310 }]);
});

test("edit: falls back to start/end when there are no pieces, and to clock strings", () => {
  const segs = cleanSegments({ start: "0:01:00", end: "0:01:20" }, 0, 600, 15, 30);
  assert.deepEqual(segs, [{ start: 60, end: 80 }]);
});

test("glitch filter: well-formed chain with bursts inside the video", () => {
  const f = glitchFilter("[0:v]", "[v]", 1080, 1920, 20, 3);
  assert.ok(f.startsWith("[0:v]") && f.endsWith("[v]"));
  const times = [...f.matchAll(/between\(t,([\d.]+),([\d.]+)\)/g)].map((m) => [+m[1], +m[2]]);
  assert.ok(times.length >= 3, "several bursts");
  for (const [a, b] of times) assert.ok(a >= 0 && b <= 20 && b > a);
  assert.equal(glitchFilter("[0:v]", "[v]", 1080, 1920, 20, 3), f, "same seed, same glitches");
});

test("prices: per second, per cent and per token shapes", () => {
  assert.equal(perSecond({ duration_seconds_480p: "0.05" }, "480p"), 0.05);
  assert.equal(perSecond({ cents_per_video_output_second_480p: "2" }, "480p"), 0.02);
  assert.equal(perSecond({ duration_seconds_without_audio_720p: "0.08", duration_seconds_with_audio_720p: "0.1" }, "720p", true), 0.1);
  const tok = perSecond({ video_tokens: "0.0000035" }, "480p");
  assert.ok(tok > 0.03 && tok < 0.04, "Seedance Mini at 480p is ~$0.034/s, got " + tok);
  const t = toTable([{ id: "a/b", supported_resolutions: ["720p"], pricing_skus: { duration_seconds: "0.1" } }]);
  assert.deepEqual(Object.keys(t["a/b"]).filter((k) => k !== "audio"), ["720p"], "only offered resolutions");
});

test("spend: totals by feature and by day", () => {
  const day = Date.UTC(2026, 10, 3, 12);
  const s = summarise([{ t: day, feature: "Shorts", cost: 0.02 }, { t: day, feature: "Story", cost: 0.1 }, { t: day + 86400000, feature: "Shorts", cost: 0.01 }]);
  assert.equal(s.total, 0.13);
  assert.equal(s.byFeature[0].feature, "Story");
  assert.deepEqual(s.byFeature.find((f) => f.feature === "Shorts"), { feature: "Shorts", cost: 0.03, count: 2 });
  assert.equal(s.byDay.length, 2);
});

test("queue: never runs more than n at once, keeps order", async () => {
  const limit = createLimiter(2);
  let running = 0, peak = 0;
  const done = [];
  await Promise.all([1, 2, 3, 4, 5].map((i) => limit(async () => {
    running++; peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 10));
    running--; done.push(i);
  })));
  assert.equal(peak, 2);
  assert.equal(done.length, 5);
});

test("openrouter fetch: retries 429/5xx, but not a 5xx on paid calls", async () => {
  const real = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; return new Response("x", { status: calls < 3 ? 503 : 200 }); };
  try {
    const r = await orFetch("http://x", {}, { wait: [1, 1] });
    assert.equal(r.status, 200); assert.equal(calls, 3);
    calls = 0;
    const r2 = await orFetch("http://x", {}, { safe: false, wait: [1, 1] });
    assert.equal(r2.status, 503); assert.equal(calls, 1, "paid call not repeated on 5xx");
    calls = 0;
    global.fetch = async () => { calls++; return new Response("x", { status: calls < 2 ? 429 : 200 }); };
    const r3 = await orFetch("http://x", {}, { safe: false, wait: [1, 1] });
    assert.equal(r3.status, 200, "429 is always safe to retry");
  } finally { global.fetch = real; }
});

test("settings: presets, validation and custom mix", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-settings-"));
  const S = createSettings(dir);
  assert.equal(S.get().provider, "default");
  assert.equal(S.set({ provider: "muse" }).textModel, "meta/muse-ember");
  assert.equal(S.set({ textModel: "not/a-model" }).textModel, "meta/muse-ember", "unknown model ignored");
  assert.equal(S.set({ textModel: "google/gemini-3.5-flash-lite" }).provider, "custom");
  assert.equal(S.set({ monthlyCap: -5 }).monthlyCap, 0);
  assert.equal(createSettings(dir).get().textModel, "google/gemini-3.5-flash-lite", "saved to disk");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("cleanup: removes only old matching entries", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-clean-"));
  const old = path.join(dir, "old.mp4"), fresh = path.join(dir, "new.mp4"), other = path.join(dir, "keep.txt");
  for (const f of [old, fresh, other]) fs.writeFileSync(f, "x");
  const past = (Date.now() - 20 * 86400000) / 1000;
  fs.utimesSync(old, past, past); fs.utimesSync(other, past, past);
  assert.equal(sweep(dir, 14, (n) => n.endsWith(".mp4")), 1);
  assert.ok(!fs.existsSync(old) && fs.existsSync(fresh) && fs.existsSync(other));
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- fix-list additions ----------
const modelsLib = require("../lib/models");
const { createHistory } = require("../lib/history");
const providers = require("../lib/providers");

test("models: live list wins, only allowed lengths pass, Auto picks a short length", () => {
  const live = [{ id: "google/veo-3.1-fast", supported_durations: [8, 4, 6], supported_resolutions: ["720p", "1080p", "4K"], supported_aspect_ratios: ["16:9", "9:16"], supported_frame_images: ["first_frame"] }];
  const m = modelsLib.merge(live, { "google/veo-3.1-fast": { "720p": 0.08, audio: { "720p": 0.1 } } });
  const veo = m["google/veo-3.1-fast"];
  assert.deepEqual(veo.durs, [4, 6, 8]);
  assert.deepEqual(veo.res, ["720p", "1080p"]);
  assert.deepEqual(veo.price["720p"], [0.1, 0.08]);
  assert.equal(veo.live, true);
  assert.equal(m["kwaivgi/kling-v3.0-pro"].live, false); // not on the live list
  assert.equal(modelsLib.allowedDuration(veo, 6), 6);
  assert.equal(modelsLib.allowedDuration(veo, 99), null);
  assert.equal(modelsLib.allowedDuration(veo, 5), null);
  assert.equal(modelsLib.defaultDur(veo), 4);
  assert.equal(modelsLib.defaultDur({ durs: [1, 2, 3, 4, 5] }), 4);
  const gem = modelsLib.merge(null, null)["google/gemini-omni-1.2-flash"];
  assert.equal(gem.live, null); // unknown when the list can't be fetched
  assert.ok(modelsLib.notes(gem).some((n) => /always on/.test(n)));
  const kl = modelsLib.merge(null, null)["kwaivgi/kling-v3.0-pro"];
  assert.ok(modelsLib.notes(kl).some((n) => /720p only/.test(n)) && modelsLib.notes(kl).includes("1:1 available"));
});

test("history: put merges, list filters and searches, delete", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hist-"));
  const h = createHistory(dir);
  h.put("a", { kind: "clip", title: "Surfer dog", model: "google/veo-3.1-lite", status: "pending", t: 1000 });
  h.put("b", { kind: "short", title: "Cat fail", status: "completed", cost: 0.0123456, t: 2000 });
  h.put("a", { status: "completed", cost: 0.2 });
  assert.equal(h.get("a").title, "Surfer dog");
  assert.equal(h.get("a").status, "completed");
  assert.equal(h.get("b").cost, 0.0123);
  assert.deepEqual(h.list().map((r) => r.id), ["b", "a"]);
  assert.deepEqual(h.list({ kind: "clip" }).map((r) => r.id), ["a"]);
  assert.deepEqual(h.list({ q: "veo" }).map((r) => r.id), ["a"]);
  assert.deepEqual(h.list({ from: 1500 }).map((r) => r.id), ["b"]);
  h.put("c", { kind: "story", status: "running" });
  assert.deepEqual(h.list({ status: "running" }).map((r) => r.id), ["c"]);
  h.del("a");
  assert.equal(h.get("a"), null);
});

test("providers: OpenRouter unless a cheaper keyed route exists; fal and BytePlus round trips", async () => {
  const save = { ...process.env };
  try {
    delete process.env.FAL_KEY; delete process.env.BYTEPLUS_KEY;
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro").provider, "openrouter");
    process.env.FAL_KEY = "k"; process.env.BYTEPLUS_KEY = "b";
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro").provider, "openrouter"); // same price: stay on OpenRouter
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro", { orAvailable: false }).provider, "fal"); // OpenRouter dropped Kling
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro", { orAvailable: false }).price, 0.14);
    assert.equal(providers.pickRoute("bytedance/seedance-2.0-fast").provider, "byteplus");
    assert.equal(providers.pickRoute("google/veo-3.1-lite").provider, "openrouter");
    process.env.FAL_KLING_FACTOR = "1.4"; // not cheaper than OpenRouter: only used when OpenRouter lacks the model
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro").provider, "openrouter");
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro", { orAvailable: false }).provider, "fal");
    delete process.env.FAL_KLING_FACTOR;
    // compared in dollars per second: a flat fal.ai price is used only where it really is lower than OpenRouter's
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro", { orPerSec: 0.168 }).provider, "fal");
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro", { orPerSec: 0.112 }).provider, "openrouter", "silent Kling is cheaper on OpenRouter");
    assert.equal(providers.pickRoute("kwaivgi/kling-v3.0-pro", { orPerSec: 0.112, orLow: true }).provider, "fal", "OpenRouter credit nearly gone: use the other provider");
    assert.equal(providers.pickRoute("google/veo-3.1-lite", { orPerSec: 0.05, orLow: true }).provider, "openrouter", "no other route for this model");

    const calls = [];
    const fake = async (url, init = {}) => {
      calls.push([url, init.body ? JSON.parse(init.body) : null]);
      const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
      if (url.startsWith("https://queue.fal.run/") && init.method === "POST") return json({ request_id: "r1", status_url: "https://s/status", response_url: "https://s/res" });
      if (url === "https://s/status") return json({ status: "COMPLETED" });
      if (url === "https://s/res") return json({ video: { url: "https://cdn/v.mp4" } });
      if (url.endsWith("/contents/generations/tasks") && init.method === "POST") return json({ id: "t9" });
      if (url.endsWith("/contents/generations/tasks/t9")) return json({ status: "running" });
      return json({}, 404);
    };
    const f = await providers.submit(providers.pickRoute("kwaivgi/kling-v3.0-pro", { orAvailable: false }), { prompt: "p", duration: 5, aspect_ratio: "9:16", frame_images: [{ frame_type: "first_frame", image_url: { url: "data:x" } }, { frame_type: "last_frame", image_url: { url: "data:y" } }] }, fake, { negative: "extra fingers" });
    assert.equal(calls[0][1].end_image_url, "data:y");
    assert.equal(calls[0][1].negative_prompt, "extra fingers");
    assert.equal(f.id, "fal_r1");
    assert.match(calls[0][0], /image-to-video/);
    assert.equal(calls[0][1].start_image_url, "data:x");
    assert.deepEqual(await providers.poll(f.id, f.job, fake), { status: "completed", videoUrl: "https://cdn/v.mp4" });
    const b = await providers.submit(providers.pickRoute("bytedance/seedance-2.0-fast"), { prompt: "p", duration: 4, resolution: "720p", aspect_ratio: "9:16" }, fake);
    assert.equal(b.id, "bp_t9");
    assert.match(calls.at(-1)[1].content[0].text, /--dur 4/);
    assert.deepEqual(await providers.poll(b.id, b.job, fake), { status: "in_progress" });
    assert.ok(providers.isExternal("fal_x") && !providers.isExternal("gen-vid-1"));
  } finally { process.env = save; }
});

test("settings: $10 default cap, old 'no cap' files get it, a chosen 0 stays", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "set-"));
  assert.equal(createSettings(dir).get().monthlyCap, 10);
  fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ monthlyCap: 0 }));
  assert.equal(createSettings(dir).get().monthlyCap, 10);
  const s = createSettings(dir);
  s.set({ monthlyCap: 0 });
  assert.equal(createSettings(dir).get().monthlyCap, 0);
  assert.equal(s.set({ confirmUnder: 99 }).confirmUnder, 5);
});

test("studio (page helper): total cost line with Auto, and money formatting", () => {
  const vm = require("vm");
  let units = "usd"; // dollars for the old assertions; credits (the default) are tested below
  const ctx = { window: {}, localStorage: { getItem: (k) => (k === "units" ? units : null), setItem() {} }, fetch: async () => ({ json: async () => ({}) }), document: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/studio.js"), "utf8"), ctx);
  const S = ctx.window.studio;
  const veo = { name: "Veo", audio: true, durs: [4, 6, 8], defaultDur: 4, res: ["720p"], price: { "720p": [0.1, 0.08] } };
  const auto = S.costLine(veo, { res: "720p", dur: "" });
  assert.equal(auto.total.toFixed(2), "0.40");
  assert.match(auto.text, /\$0\.40 for 4 s · Auto: 4 s default, may pick 4 \/ 6 \/ 8 s/);
  assert.equal(S.costLine(veo, { res: "720p", dur: 8, audio: false, n: 3 }).total.toFixed(2), "1.92");
  assert.equal(S.money(0.15000000596046448), "$0.15");
  assert.equal(S.money(0.003, 3), "$0.003");
  assert.equal(S.money(0.0001, 3), "<$0.001");
  units = "cr"; // credits when switched: 1 credit = $1
  assert.equal(S.money(0.4), "0.4 cr"); assert.equal(S.money(0.05), "0.05 cr"); assert.equal(S.money(0.0004), "<0.001 cr"); assert.equal(S.money(10), "10 cr"); assert.equal(S.money(1.5), "1.5 cr"); assert.equal(S.money(0.123), "0.123 cr"); assert.equal(S.money(0.035), "0.035 cr"); assert.equal(S.money(1234), "1,234 cr"); assert.equal(S.money(null), "—");
  assert.ok(S.validJobId("gen-vid-abc123def") && !S.validJobId("x") && !S.validJobId("a b c d e f g h"));
});

// ---------- themes + enhance ----------
const { createThemes, themeText, qualityText, PRESETS } = require("../lib/themes");
const { enhanceFilter } = require("../lib/enhance");

test("looks: the built-in looks, old theme ids map over, look + character text, quality text", () => {
  const t = createThemes();
  assert.deepEqual(PRESETS.slice(0, 5).map((x) => x.id), ["real", "retro35", "luxury", "indie", "pixar"]);
  assert.equal(PRESETS.length, 20); assert.equal(new Set(PRESETS.map((x) => x.group)).size, 5); // the master Look library: 20 looks in 5 groups
  assert.ok(PRESETS.length >= 19 && new Set(PRESETS.map((x) => x.id)).size === PRESETS.length, "the learned looks are there, ids are unique");
  for (const x of PRESETS) { assert.ok(x.style && x.desc && x.group && x.models && x.voice, x.id + " is complete"); assert.ok(["upbeat", "suspense", "cinematic", "chill", "epic", "funny", "pad", "none"].includes(x.music), x.id + " music mood"); assert.match(themeText(x, ""), /Style:/); }
  assert.match(themeText(PRESETS.find((x) => x.id === "horror"), ""), /Avoid .*gore/);
  assert.doesNotMatch(themeText(t.get("real"), ""), /\.\./); // the look's own full stop is not doubled
  for (const id of ["disney", "toon3d", "securitycam", "estate"]) assert.ok(t.get(id), id + " (an old look) maps to a new one");
  assert.equal(t.get("p-3dstory").id, "pixar"); // saved settings from the old themes keep working
  assert.equal(t.get("nope"), null);
  for (const x of PRESETS) assert.doesNotMatch(x.style, /disney|pixar/i); // brand names stay out of prompts
  const txt = themeText(t.get("pixar"), "A traveller with curly black hair");
  assert.match(txt, /Style: Transform the scene into a beautifully rendered, high-quality stylized 3D animated/);
  assert.match(txt, /exactly as described.*curly black hair/);
  assert.match(themeText(null, "Only a character"), /Only a character/); // character works without a look
  assert.equal(themeText(null), "");
  assert.match(qualityText({ negative: "logos" }), /^ Quality: sharp focus.*Avoid: warping.*logos\.$/);
  assert.equal(qualityText({ booster: false }), "");
});

test("enhance: filter chain only upscales, in the right orientation", () => {
  assert.equal(enhanceFilter({ upscale: "720p", smooth: true }, 480, 854),
    "hqdn3d=1.5:1.5:6:6,minterpolate=fps=30:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,scale=-2:1280:flags=lanczos,unsharp=5:5:0.7:5:5:0.0,format=yuv420p");
  assert.match(enhanceFilter({ upscale: "1080p" }, 1280, 720), /scale=-2:1080/);
  assert.doesNotMatch(enhanceFilter({ upscale: "720p" }, 1080, 1920), /scale=/); // never shrinks
  assert.equal(enhanceFilter({ upscale: "none", sharpen: false, denoise: false }, 480, 854), "format=yuv420p");
  assert.match(enhanceFilter({ upscale: "none", sharpen: false, denoise: false, grade: "cinematic" }, 480, 854), /^eq=.*vignette=PI.6,format=yuv420p$/);
  assert.equal(enhanceFilter({ upscale: "none", sharpen: false, denoise: false, grade: "bogus" }, 480, 854), "format=yuv420p");
});

// ---------- the Director ----------
const D = require("../lib/director");
// a small live list: one known model, two new ones (one an edit model that must be left out)
const LIVE = [
  { id: "google/veo-3.1-fast", supported_durations: [4, 6, 8], supported_resolutions: ["720p", "1080p"], supported_aspect_ratios: ["9:16", "16:9"], supported_frame_images: ["first_frame", "last_frame"] },
  { id: "x-ai/grok-imagine-video-1.5-lite", supported_durations: [1, 2, 3, 4, 5, 6], supported_resolutions: ["480p", "720p"], supported_aspect_ratios: ["9:16"], supported_frame_images: ["first_frame"] },
  { id: "acme/newvid-2", name: "Acme: NewVid 2", description: "Cinematic realistic people and faces", generate_audio: true, supported_durations: [5, 10], supported_resolutions: ["720p"], supported_aspect_ratios: ["9:16", "16:9"], supported_frame_images: ["first_frame"] },
  { id: "acme/video-edit-1", supported_durations: [5], supported_resolutions: ["720p"], supported_aspect_ratios: ["9:16"] },
];
const PRICES = { "google/veo-3.1-fast": { "720p": 0.08, audio: { "720p": 0.1 } }, "x-ai/grok-imagine-video-1.5-lite": { "480p": 0.02, "720p": 0.03 }, "acme/newvid-2": { "720p": 0.05, audio: { "720p": 0.05 } }, "acme/video-edit-1": { "720p": 0.03 } };
const CAT = () => modelsLib.merge(LIVE, PRICES);
const avail = (m) => m.live !== false;

test("catalog: new live models join automatically with a tier and tags; edit models stay out", () => {
  const c = CAT();
  assert.ok(c["acme/newvid-2"]);
  assert.equal(c["acme/newvid-2"].name, "NewVid 2");
  assert.equal(c["acme/newvid-2"].tier, "draft"); // $0.05/s at 720p
  assert.ok(c["acme/newvid-2"].tags.includes("faces") && c["acme/newvid-2"].tags.includes("realism"));
  assert.equal(c["acme/video-edit-1"], undefined);
  assert.equal(c["google/veo-3.1-fast"].q, 9);
});

test("director: brain plan is checked, snapped and costed by the server; rubbish falls back to the rules", async () => {
  const c = CAT();
  const req = { page: "clip", prompt: "Close-up of a woman smiling", aspect: "9:16", budget: 1 };
  const brain = async () => ({ text: JSON.stringify({ model: "google/veo-3.1-fast", duration: 5, resolution: "4K", audio: true, pictureFirst: true, reason: "faces", alternatives: [{ model: "nope/x" }, { model: "acme/newvid-2", why: "cheaper" }], total: 0.01 }), cost: 0.004 });
  const out = await D.decide(req, { catalog: c, available: avail, callBrain: brain });
  assert.equal(out.source, "brain");
  assert.equal(out.plan.duration, 4); // 5 s snapped to an allowed length (4 or 6, nearest first)
  assert.equal(out.plan.resolution, "720p"); // 4K isn't offered
  assert.equal(out.cost.total, 0.42); // server's own maths: 4 s x $0.10 + $0.02 picture (the brain's 0.01 is ignored)
  assert.deepEqual(out.plan.alternatives.map((a) => a.model), ["acme/newvid-2"]); // unknown model dropped
  const bad = await D.decide(req, { catalog: c, available: avail, callBrain: async () => ({ text: "sorry, no JSON" }) });
  assert.equal(bad.source, "rules");
  assert.ok(c[bad.plan.model]);
  const down = await D.decide(req, { catalog: c, available: avail, callBrain: async () => { throw new Error("down"); } });
  assert.equal(down.source, "rules");
  assert.equal(down.brainError, "down");
});

test("director: budget fit swaps or skips the least visible things first and stays under budget", async () => {
  const c = CAT();
  const scenes = [{ prompt: "Wide skyline at dusk", seconds: 4 }, { prompt: "Close-up of her face as the flash goes off", seconds: 4, key: true }, { prompt: "Wide shot of a taxi in the rain", seconds: 4 }];
  const brain = async () => ({ text: JSON.stringify({ resolution: "720p", pictureFirst: true, scenes: scenes.map((s, i) => ({ i, model: "google/veo-3.1-fast", duration: 4 })) }) });
  const out = await D.decide({ page: "story", aspect: "9:16", budget: 0.6, scenes }, { catalog: c, available: avail, callBrain: brain });
  assert.ok(out.cost.total <= 0.6 + 1e-9, "fits the budget: " + out.cost.total);
  assert.equal(out.plan.scenes[1].model, "google/veo-3.1-fast"); // the face close-up keeps the best model
  assert.ok(out.warnings.length > 0);
  // rules only: leftover budget upgrades the key close-up first
  const rules = await D.decide({ page: "story", aspect: "9:16", budget: 0.6, scenes }, { catalog: c, available: avail, callBrain: async () => { throw new Error("x"); } });
  assert.ok(rules.cost.total <= 0.6 + 1e-9);
  assert.equal(rules.plan.scenes[1].model, "google/veo-3.1-fast");
});

test("director: second try fixes a bad reply, names map to ids, skipped scenes are repaired, plans are cached", async () => {
  const c = CAT();
  const req = { page: "clip", prompt: "Close-up of a woman smiling", aspect: "9:16", budget: 1 };
  let calls = 0;
  const flaky = async (msgs) => { calls++; return { text: calls === 1 ? "oops" : JSON.stringify({ model: "Veo 3.1 Fast", duration: 4 }), cost: 0.001 }; };
  const out = await D.decide(req, { catalog: c, available: avail, callBrain: flaky });
  assert.equal(out.source, "brain");
  assert.equal(out.tries, 2);
  assert.equal(out.plan.model, "google/veo-3.1-fast"); // written as a name, mapped to the id
  assert.equal(D.resolveId("VEO-3.1-FAST", D.candidates(c, req, avail)), "google/veo-3.1-fast");
  // a much worse pick than the budget allows is upgraded
  const cheap = await D.decide(req, { catalog: c, available: avail, callBrain: async () => ({ text: JSON.stringify({ model: "x-ai/grok-imagine-video-1.5-lite", duration: 4, audio: false }) }) });
  assert.equal(cheap.plan.model, "google/veo-3.1-fast");
  assert.match(cheap.plan.reason, /instead of .*clearly better/);
  assert.equal(cheap.plan.alternatives[0].model, "x-ai/grok-imagine-video-1.5-lite"); // the first pick stays one tap away
  // story: one scene missing from the reply is filled in by the rules
  const scenes = [{ prompt: "Wide skyline", seconds: 4 }, { prompt: "Her face, close-up", seconds: 4, key: true }, { prompt: "A taxi", seconds: 4 }];
  const part = await D.decide({ page: "story", aspect: "9:16", budget: 2, scenes }, { catalog: c, available: avail,
    callBrain: async () => ({ text: JSON.stringify({ scenes: [{ i: 0, model: "acme/newvid-2", duration: 4 }, { i: 1, model: "google/veo-3.1-fast", duration: 4 }] }) }) });
  assert.equal(part.source, "brain+rules");
  assert.equal(part.plan.scenes.length, 3);
  assert.ok(c[part.plan.scenes[2].model]);
  // cache: the same request gives the same plan without calling the brain again
  const cache = new Map(); let n = 0;
  const once = async () => { n++; return { text: JSON.stringify({ model: "google/veo-3.1-fast", duration: 4 }), cost: 0.002 }; };
  await D.decide(req, { catalog: c, available: avail, callBrain: once, cache });
  const again = await D.decide(req, { catalog: c, available: avail, callBrain: once, cache });
  assert.equal(n, 1);
  assert.ok(again.cached && again.brainCost === 0);
});

test("director: page limits decide which models can be used", () => {
  const c = CAT();
  const ids = (req) => D.candidates(c, req, avail).map((m) => m.id).sort();
  assert.deepEqual(ids({ page: "clip", aspect: "16:9" }), ["acme/newvid-2", "google/veo-3.1-fast"]); // Grok Lite has no 16:9 here
  assert.ok(!ids({ page: "clip", aspect: "9:16", audio: true }).includes("x-ai/grok-imagine-video-1.5-lite")); // silent
  assert.deepEqual(ids({ page: "motion", aspect: "9:16" }), []); // nothing here can copy a reference video
  assert.ok(D.needs("Close-up of her face").closeup && D.needs("a girl dances").faces && !D.needs("a skyline").faces);
});

test("render queue: a stuck job gives its slot back after the time limit", async () => {
  const { createLimiter } = require("../lib/queue");
  const limit = createLimiter(1, { timeoutMs: 60, label: "Rendering" });
  const stuck = limit(() => new Promise(() => {})); // never finishes
  const order = [];
  const nextJob = limit(async () => { order.push("next ran"); return 42; });
  await assert.rejects(stuck, /took longer than/);
  assert.equal(await nextJob, 42);
  assert.deepEqual(order, ["next ran"]);
  assert.deepEqual(limit.stats(), { active: 0, waiting: 0, slots: 1 });
  // normal jobs still finish and pass their result through
  assert.equal(await createLimiter(2)(async () => "ok"), "ok");
});

test("story narration always fits its scene: speed-up, then slow-down, then hold", () => {
  const { fitScene } = require("../routes/story");
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} != ${b}`);
  // fits already: the scene is just the clip
  assert.deepStrictEqual(fitScene(5, 3, false), { D: 5, tempo: 1, slow: 1, hold: 0 });
  // a bit long: light speed-up and slow-down, no hold, whole line heard
  let p = fitScene(4.04, 4.5, false);
  assert.ok(p.tempo <= 1.12 && p.hold === 0); near(p.D, 4.5 / p.tempo + 0.35);
  // twice as long: capped speed-up / slow-down, the rest held, scene as long as the line
  p = fitScene(4.04, 8, false);
  near(p.tempo, 1.12); near(p.slow, 1.3); assert.ok(p.hold > 0); near(p.D, 8 / 1.12 + 0.35); near(p.D, 4.04 * p.slow + p.hold);
  // budget mode slows more and speeds the voice less
  p = fitScene(4.04, 8, true);
  near(p.tempo, 1.08); near(p.slow, 1.5);
  // no narration / unknown clip length
  assert.strictEqual(fitScene(5, 0, false).D, 5);
  near(fitScene(0, 6, false).D, 6.35);
});

test("every clip gets real motion; the Camera choice decides fixed angle or one motivated move", () => {
  const { LOOKS, MOTION_RULE, MOTION_MOVING } = require("../lib/themes");
  // the master Look prompts describe camera style themselves (tracking, handheld...); the motion rule still holds the camera unless the scene asks
  for (const l of LOOKS) assert.ok(!l.camera || !/zoom|pan|push-in|sweeping|handheld|dynamic/i.test(l.camera), l.id);
  assert.match(MOTION_RULE, /one fixed angle/); assert.match(MOTION_MOVING, /one smooth, motivated move/);
  for (const r of [MOTION_RULE, MOTION_MOVING]) { assert.match(r, /whole-body movement/); assert.match(r, /surroundings keep moving/); assert.doesNotMatch(r, /stay still|only the main and supporting characters/, "no more 'background stays still'"); }
  const srv = require("fs").readFileSync(require("path").join(__dirname, "..", "server.js"), "utf8");
  // the Camera switch next to the Look: "locked" adds the motion rule to every clip, "look" leaves the camera to the look
  assert.ok(srv.includes('(cameraMode(b) === "locked" ? MOTION_RULE : MOTION_MOVING);'), "the motion rule follows the Camera switch");
  assert.ok(srv.includes('settings.get().camera === "look" ? "look" : "locked"'), "locked is the default");
});

test("story sound design: known ambiences and effects, nothing to mix without them", async () => {
  const { AMBIENCES, EFFECTS, mixStory, SFX, AMBIENCE } = require("../lib/sound");
  assert.ok(AMBIENCES.includes("night") && AMBIENCES.includes("rain") && EFFECTS.includes("impact") && EFFECTS.includes("riser"));
  // every source has a fixed length, so ffmpeg 5.1 always finishes (an endless source hung the stitch before)
  for (const k of AMBIENCES) for (const src of AMBIENCE[k](10)) if (/src=/.test(src)) assert.match(src, /d=10/, k);
  for (const k of Object.keys(SFX)) assert.match(SFX[k][0], /d=[\d.]+/, k); // the synthesised ones (the recorded ones are files)
  let called = false;
  assert.strictEqual(await mixStory(async () => { called = true; }, ".", { input: "a.mp4", output: "b.mp4", total: 10, music: "none", ambience: "none", cues: [], master: false }), false); // (with the loudness master on, every stitch gets a final mix)
  assert.strictEqual(called, false);
});

test("video limits: daily and weekly, counted in the user's time zone, videos only", () => {
  const fs = require("fs"), os = require("os"), path = require("path");
  const { createSpend, localDay, weekStart } = require("../lib/spend");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spend-"));
  let lim = { dailyCap: 1.5, weeklyCap: 10, tz: "Australia/Sydney" }, pending = 0;
  const sp = createSpend({ DATA: dir, API: "x", getKey: () => "", getCap: () => 0, getLimits: () => lim, getPending: () => pending });
  // Monday 23 Nov 2026, 14:00 in Sydney (UTC+11)
  const now = Date.parse("2026-11-23T03:00:00Z");
  assert.strictEqual(localDay(now, "Australia/Sydney"), "2026-11-23");
  assert.strictEqual(weekStart(now, "Australia/Sydney"), "2026-11-23");
  assert.strictEqual(weekStart(Date.parse("2026-11-29T12:00:00Z"), "Australia/Sydney"), "2026-11-23"); // 23:00 Sunday there: still last week
  assert.strictEqual(weekStart(Date.parse("2026-11-29T13:30:00Z"), "Australia/Sydney"), "2026-11-30"); // 00:30 Monday there: a new week
  fs.writeFileSync(path.join(dir, "spend-2026-11.json"), JSON.stringify([
    { t: Date.parse("2026-11-23T01:00:00Z"), feature: "Story", cost: 0.9, id: "gen-vid-a", kind: "video" },       // today
    { t: Date.parse("2026-11-22T13:30:00Z"), feature: "Single clips", cost: 0.3, id: "gen-vid-b" },              // 00:30 Monday in Sydney: today (an older row without kind)
    { t: Date.parse("2026-11-22T10:00:00Z"), feature: "UGC", cost: 2, id: "gen-vid-c", kind: "video" },          // Sunday in Sydney: last week
    { t: Date.parse("2026-11-23T01:00:00Z"), feature: "Story", cost: 5 },                                         // pictures / text: not video
    { t: Date.parse("2026-11-23T01:00:00Z"), feature: "Shorts", cost: 4, id: "short-x" },                        // a Short: not video generation
  ]));
  const u = sp.limits(now);
  assert.strictEqual(u.today, 1.2); assert.strictEqual(u.week, 1.2);
  assert.strictEqual(sp.videoBlock(0.2, 0, now), null);                                   // 1.2 + 0.2 fits under 1.5
  assert.match(sp.videoBlock(0.4, 0, now), /Daily video limit reached: \$1\.20 of \$1\.50 used today/);
  pending = 0.2; assert.match(sp.videoBlock(0.15, 0, now), /plus about \$0\.20 for videos still being made/); pending = 0;
  assert.match(sp.videoBlock(0.15, 0.2, now), /Daily/);                                    // a video being submitted right now counts too
  assert.match(sp.videoBlock(2, 0, now), /more than the whole daily video limit/);
  lim = { dailyCap: 0, weeklyCap: 1.3, tz: "Australia/Sydney" };                          // weekly only
  assert.match(sp.videoBlock(0.2, 0, now), /Weekly video limit reached.*resets on Monday \(Sydney time\)/);
  lim = { dailyCap: 0, weeklyCap: 0, tz: "Australia/Sydney" };                            // 0 = no limit
  assert.strictEqual(sp.videoBlock(50, 0, now), null);
});

test("every page runs inside the shell: studio.js on each page, the shell holds the music, safe areas come from variables", () => {
  const fs = require("fs"), path = require("path"), pub = path.join(__dirname, "..", "public");
  const pages = fs.readdirSync(pub).filter((f) => f.endsWith(".html") && f !== "shell.html" && f !== "login.html" && f !== "index.html"); // the password screen stands alone; index.html only sends you on to Story
  assert.ok(pages.length >= 10);
  for (const p of pages) assert.match(fs.readFileSync(path.join(pub, p), "utf8"), /<script src="\/studio\.js"/, p + " must load studio.js (it sends the page into the shell)");
  const shell = fs.readFileSync(path.join(pub, "shell.html"), "utf8");
  assert.match(shell, /<html[^>]*data-shell/);
  assert.match(shell, /<iframe id="app"/);
  assert.match(shell, /src="\/music\.js"/);
  assert.doesNotMatch(shell, /studio\.js/, "the shell must not send itself into the shell");
  const css = fs.readFileSync(path.join(pub, "app.css"), "utf8");
  assert.strictEqual((css.match(/env\(safe-area-inset/g) || []).length, 4, "only the four :root defaults may use env(); everything else reads the variables");
});

test("Hinglish mode: Devanagari is banned, voices and models that can't do Hinglish are switched off", () => {
  const h = require("../lib/hinglish"), { VIDEO } = require("../lib/models"), { candidates } = require("../lib/director");
  // the header that switches the mode on
  assert.strictEqual(h.isHinglish({ headers: { "x-lang": "hinglish" } }), true);
  assert.strictEqual(h.isHinglish({ headers: { "x-lang": "Hinglish" } }), true);
  assert.strictEqual(h.isHinglish({ headers: {} }), false);
  // the AI is told, in plain words, to use English letters only
  assert.match(h.RULE, /ONLY in English \(Roman\) letters/); assert.match(h.RULE, /NEVER use Devanagari/);
  assert.match(h.SPEECH_RULE, /Hinglish/); assert.match(h.SPEECH_RULE, /never Devanagari/);
  // and whatever still slips through is turned into Roman letters, anywhere in a JSON answer
  assert.strictEqual(h.hasDevanagari("plan ekdum perfect tha"), false);
  assert.ok(h.hasDevanagari("ये वीडियो"));
  assert.doesNotMatch(h.scrub("नमस्ते दोस्तों, ये वीडियो बहुत मज़ेदार है।"), /[ऀ-ॿ]/);
  assert.strictEqual(h.scrub("kamal aur sundar"), "kamal aur sundar");
  assert.strictEqual(h.devanagariToRoman("कमल और सुंदर बच्चे"), "kamal aur sundar bachche");
  const plan = h.scrubDeep({ title: "प्लान", scenes: [{ narration: "मैं ठीक हूँ", prompt: "A man walks" }], n: 3 });
  assert.doesNotMatch(JSON.stringify(plan), /[ऀ-ॿ]/); assert.strictEqual(plan.scenes[0].prompt, "A man walks"); assert.strictEqual(plan.n, 3);
  // voices: only multilingual ElevenLabs v3 speaks Hinglish; Kokoro is English-only
  assert.strictEqual(h.hingVoice({ model: "hexgrad/kokoro-82m", voice: "af_heart" }).voice, "jessica");
  assert.strictEqual(h.hingVoice({ model: "hexgrad/kokoro-82m", voice: "am_adam" }).voice, "brian");
  const v = h.hingVoice({ model: "elevenlabs/eleven-turbo-v2.5", voice: "george", instructions: "calm" });
  assert.strictEqual(v.model, "elevenlabs/eleven-v3"); assert.strictEqual(v.voice, "george"); assert.match(v.instructions, /calm.*Hinglish/);
  // video models: only Google's can speak Hindi inside a clip
  assert.ok(h.hindiSpeech("google/veo-3.1-lite")); assert.ok(!h.hindiSpeech("bytedance/seedance-2.0")); assert.ok(!h.hindiSpeech("kwaivgi/kling-v3.0-pro"));
  const catalog = Object.fromEntries(Object.entries(VIDEO).map(([id, m]) => [id, { id, tags: [], q: 5, ...m }]));
  const talks = candidates(catalog, { page: "clip", aspect: "9:16", hinglish: true });
  assert.ok(talks.length > 0 && talks.every((m) => !m.audio || m.id.startsWith("google/")), "a sound model must be Hindi-capable (Google)");
  assert.ok(talks.some((m) => !m.audio), "silent models stay (the narration voice speaks for them)");
  const storyTalk = candidates(catalog, { page: "story", aspect: "9:16", hinglish: true, speech: true });
  assert.ok(storyTalk.length > 0 && storyTalk.every((m) => m.audio && m.id.startsWith("google/")), "a Story with narration off talks inside the clips");
  assert.ok(candidates(catalog, { page: "story", aspect: "9:16", hinglish: true }).some((m) => m.id.startsWith("bytedance/seedance")), "Story clips are silent (narration is a separate voice), so nothing is switched off there");
  assert.ok(candidates(catalog, { page: "clip", aspect: "9:16" }).some((m) => m.id.startsWith("bytedance/seedance")), "outside Hinglish mode nothing changes");
});

test("Hinglish mode: no Devanagari in the app's own files, the secret gesture is a hold on the More button, and the tab names are never translated", () => {
  const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (/^(node_modules|\.git|work|data|videos)$/.test(f)) continue; const s = fs.statSync(p); if (s.isDirectory()) walk(p); else if (/\.(js|html|css)$/.test(f)) files.push(p); } };
  walk(path.join(root, "public")); walk(path.join(root, "lib")); walk(path.join(root, "routes")); files.push(path.join(root, "server.js"), path.join(root, "shorts.js"));
  // (lib/hinglish.js holds the Devanagari letters it converts FROM; nothing else may contain any)
  for (const f of files) if (!/hinglish\.js$/.test(f)) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /[ऀ-ॿ]/, path.relative(root, f) + " must not contain Devanagari");
  const app = fs.readFileSync(path.join(root, "public", "app.js"), "utf8");
  const gesture = app.slice(app.indexOf("// Hinglish mode: a hidden gesture"));
  assert.match(gesture, /\.tb-more/); assert.match(gesture, /radial-open/, "only while the circle is open"); assert.match(gesture, /2000/, "it is a 2 second hold"); assert.doesNotMatch(gesture.replace(/\/\/[^\n]*/g, ""), /\.pagehead h1/, "the title no longer carries it");
  // the Hinglish word list never touches buttons, labels, headings or the navigation
  const studio = fs.readFileSync(path.join(root, "public", "studio.js"), "utf8");
  const skip = studio.match(/const SKIP = '([^']+)'/)[1];
  for (const sel of ["button", "a", "label", "h1", "h2", ".tabbar", ".sb", ".radial"]) assert.ok(skip.split(",").includes(sel), sel + " must be skipped");
});

test("start pictures that are not JPEG or PNG are converted before they reach a video model", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "server.js"), "utf8");
  assert.match(src, /async function frameToJpeg/); assert.match(src, /frame_images, body\.input_references/);
  assert.match(src, /mustTalk/); assert.match(src, /generate_audio = true/);
});

test("system reboot: the monthly cap counts again from the reboot, the real total is kept", async () => {
  const os = require("os"), fs = require("fs"), path = require("path"), { createSpend } = require("../lib/spend");
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "spend-"));
  const sp = createSpend({ DATA, API: "", getKey: () => "", getCap: () => 1 });
  sp.log("Test", 1.5, "m");
  assert.match(await sp.capBlock(), /cap reached/);
  await sp.reboot();
  assert.equal(await sp.capBlock(), null, "allowed again right after the reboot");
  assert.ok((await sp.monthTotal()) >= 1.5, "the real total is untouched");
  sp.log("Test", 1.2, "m");
  assert.match(await sp.capBlock(), /cap reached/, "the cap applies again to what is spent after the reboot");
});

test("face swap: consent is required, engines are priced, jobs are ordinary fal jobs", async () => {
  const { ENGINES, estimate } = require("../routes/faceswap"), providers = require("../lib/providers");
  assert.equal(estimate("pixverse", 12), 0.6, "PixVerse is billed per second (measured against the real fal.ai balance)");
  assert.equal(estimate("wan", 10), 0.8, "Wan is priced by the second");
  assert.ok(ENGINES.pixverse.input("v", "f").enable_safety_checker && ENGINES.wan.input("v", "f").enable_safety_checker && ENGINES.wan.input("v", "f").enable_output_safety_checker, "safety checks stay on");
  const sent = [];
  const out = await providers.submitFalApp("fal-ai/pixverse/swap", { a: 1 }, async (u, init) => { sent.push([u, JSON.parse(init.body)]); return { ok: true, status: 200, json: async () => ({ request_id: "r9", status_url: "s", response_url: "r" }) }; });
  assert.match(out.id, /^fal_r9$/); assert.ok(providers.isExternal(out.id)); assert.equal(sent[0][0], "https://queue.fal.run/fal-ai/pixverse/swap");
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "routes", "faceswap.js"), "utf8");
  assert.match(src, /b\.consent !== true/); assert.match(src, /spend\.videoBlock/);
});

test("links: only public web addresses are fetched, so the server's own network stays out of reach", () => {
  const { isPublicUrl } = require("../lib/fetchlink");
  for (const ok of ["https://www.instagram.com/reel/abc/", "https://x.com/user/status/1", "https://example.com/a.mp4?x=1"]) assert.ok(isPublicUrl(ok), ok);
  for (const bad of ["http://localhost:3100/api/spend", "http://127.0.0.1/x", "https://10.0.0.5/v.mp4", "http://192.168.1.2/v", "http://169.254.169.254/latest", "http://172.20.1.1/", "ftp://example.com/v.mp4", "file:///etc/passwd", "not a url", "http://[::1]/", "https://db.internal/v"]) assert.ok(!isPublicUrl(bad), bad);
});

test("face swap voice: the same voice, pitch moved for the character; free and a little different each time", () => {
  const { genderFromText, estimateF0, pitchShift, pitchFilter, RANGE_HZ } = require("../routes/faceswap");
  assert.equal(genderFromText("A stunning young woman with long hair"), "female");
  assert.equal(genderFromText("He is a bearded man"), "male");
  assert.equal(genderFromText("a person"), null);
  assert.equal(genderFromText("a man and a woman"), null, "mixed text is not guessed");
  // a synthetic 120 Hz voice (harmonics) is measured as about 120 Hz
  const n = 16000 * 2, pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) { let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin((2 * Math.PI * 120 * h * i) / 16000) / h; pcm.writeInt16LE(Math.round(v * 6000), i * 2); }
  const f0 = estimateF0(pcm); assert.ok(f0 > 110 && f0 < 132, "measured " + f0);
  assert.equal(estimateF0(Buffer.alloc(32000)), null, "silence has no pitch");
  // a man (about 120 Hz) becoming a woman goes up, a woman (about 210 Hz) becoming a man goes down, never past the limit
  for (let i = 0; i < 50; i++) {
    const up = pitchShift(120, "female"), down = pitchShift(210, "male");
    assert.ok(up > 5 && up <= 8, "up " + up); assert.ok(down < -4 && down >= -8, "down " + down);
    assert.ok(Math.abs(pitchShift(215, "female")) < 3.2, "a woman's voice for a woman stays close");
  }
  assert.ok(new Set(Array.from({ length: 30 }, () => pitchShift(120, "female").toFixed(2))).size > 10, "every video lands on a slightly different pitch");
  assert.ok(pitchShift(null, "female") > 3.5 && pitchShift(null, "male") < -3, "an unknown voice still gets a sensible shift");
  assert.ok(pitchFilter(5, true).startsWith("rubberband=pitch=1.3348:formant=shifted"));
  assert.equal(pitchFilter(5, false), "asetrate=44100*1.3348,aresample=44100,atempo=0.7492");
  assert.ok(RANGE_HZ.female[0] > RANGE_HZ.male[1], "the two ranges do not overlap");
});

test("copy motion keeps the driving clip's own sound, image prompts carry the picture craft", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "server.js"), "utf8");
  assert.match(src, /keepDriverSound/); assert.match(src, /muxDriverSound\(id, job\)/);
  const { imageCraft, PHOTO_CRAFT, STYLIZED_CRAFT, APPEAL_SHORT } = require("../lib/themes"); // every picture also asks for good-looking people
  assert.equal(imageCraft("realistic live-action video, natural skin texture"), " " + PHOTO_CRAFT + APPEAL_SHORT);
  assert.equal(imageCraft("high-end 3D animated feature film"), " " + STYLIZED_CRAFT + APPEAL_SHORT);
  assert.equal(imageCraft(""), " " + PHOTO_CRAFT + APPEAL_SHORT);
});

test("face swap real voice: a woman's pool for a woman, a man's for a man, random each time, priced per minute", () => {
  const { VOICES, pickVoice, voiceCostFor } = require("../routes/faceswap");
  for (let i = 0; i < 30; i++) { assert.ok(VOICES.female.includes(pickVoice("female"))); assert.ok(VOICES.male.includes(pickVoice("male"))); }
  assert.ok(new Set(Array.from({ length: 40 }, () => pickVoice("female"))).size > 1, "not the same voice every run");
  assert.ok(!VOICES.female.some((v) => VOICES.male.includes(v)), "no voice is in both pools");
  assert.equal(voiceCostFor(60), 0.3); assert.equal(voiceCostFor(4), 0.02);
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "routes", "faceswap.js"), "utf8");
  assert.match(src, /fal-ai\/elevenlabs\/voice-changer/); assert.match(src, /voiceMode === "real"/);
});

// ---------- password screen (lib/auth.js; functions/_middleware.js uses the same token format) ----------
test("password screen: signed cookie, wrong-password pause, safe return address", () => {
  const { createAuth, safeNext } = require("../lib/auth");
  const a = createAuth({ password: "pw1" });
  const t = a.issue();
  assert.ok(a.valid(t));
  assert.ok(!a.valid(t.slice(0, -1) + (t.endsWith("0") ? "1" : "0")), "a changed signature is refused");
  assert.ok(!a.valid(a.issue(Date.now() - 13 * 3600000)), "older than 12 hours is refused");
  assert.ok(!createAuth({ password: "pw2" }).valid(t), "a new password signs everyone out");
  assert.equal(a.check("1.1.1.1", "pw1").ok, true);
  let r; for (let i = 0; i < 8; i++) r = a.check("2.2.2.2", "nope");
  assert.equal(r.status, 401);
  assert.equal(a.check("2.2.2.2", "pw1").status, 429, "too many wrong tries pauses that address, even with the right password");
  assert.equal(a.check("3.3.3.3", "pw1").ok, true, "other addresses are not affected");
  assert.ok(a.authed({ headers: { cookie: "x=1; vd0_auth=" + t } }));
  assert.ok(!a.authed({ headers: { cookie: "vd0_auth=nope" } }));
  assert.ok(a.authed({ headers: { authorization: "Basic " + Buffer.from("admin:pw1").toString("base64") } }), "the old browser login still works for scripts");
  assert.ok(createAuth({ password: "" }).authed({ headers: {} }), "no password set = open");
  assert.match(a.signInCookies({ headers: {}, socket: {} })[0], /^vd0_auth=\d+\.[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax$/);
  assert.match(a.signInCookies({ headers: {}, socket: {} })[1], /^vd0_intro=1; .*Max-Age=300/);
  assert.match(a.signInCookies({ headers: { "x-forwarded-proto": "https" }, socket: {} })[0], /; Secure$/);
  assert.equal(safeNext("/story?x=1"), "/story?x=1");
  for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "/login", "/auth/logout", null, 5]) assert.equal(safeNext(bad), "/", String(bad));
});

// ---------- the Orchestrator (lib/orchestrator.js) + the recorded effects (lib/sound.js) ----------
test("orchestrator: plans are checked against what the stitcher can do; effects land where the plan says", () => {
  const orch = require("../lib/orchestrator");
  const { EFFECTS, EFFECT_HELP, ALIAS } = require("../lib/sound");
  const { CATALOG } = require("../lib/sfx-catalog");
  assert.ok(EFFECTS.length >= 100 && ["whoosh", "boom", "riser", "pop", "ding", "crowd-gasp", "footsteps", "glass-shatter", "impact", "punch"].every((k) => EFFECTS.includes(k)), "the popular general library");
  assert.match(EFFECT_HELP, /door-knock \(knocking on a door\)/);
  const fs = require("fs"), path = require("path"), dir = path.join(__dirname, "..", "assets", "sfx", "pop");
  const credits = JSON.parse(fs.readFileSync(path.join(dir, "CREDITS.json"), "utf8"));
  for (const k of Object.keys(CATALOG)) { assert.ok(fs.existsSync(path.join(dir, k + ".ogg")), k + " file"); assert.equal(credits[k] && credits[k].license, "CC0 1.0", k + " is CC0"); }
  assert.equal(new Set(Object.values(credits).map((c) => c.id)).size, Object.keys(credits).length, "no sound used twice");
  for (const [old, now] of Object.entries(ALIAS)) assert.ok(EFFECTS.includes(now), old + " -> " + now);
  const plan = orch.validate({ title: "  The   Night Shift  ", sound: { music: "suspense", ambience: "lava" }, scenes: [
    { transition: "whip", textStyle: "title", text: "the rule", sfx: [{ fx: "riser", at: "end" }, { fx: "nope" }, { fx: "glass-shatter", at: "soon" }, { fx: "impact" }] },
    { transition: "glitch", textStyle: "caption", text: "" , sfx: "impact" },
    { transition: "glitch", textStyle: "weird", text: "x", sfx: [] },
    { transition: "zoom" },
  ] }, { effects: EFFECTS, moods: ["suspense"], ambiences: ["night"] });
  assert.equal(plan.title, "The Night Shift");
  assert.deepEqual(plan.sound, { music: "suspense", ambience: "none" });
  assert.deepEqual(plan.scenes.map((s) => s.transition), ["cut", "glitch", "cut", "zoom"], "first scene cut/fade only, no special transition twice in a row");
  assert.deepEqual(plan.scenes[0].sfx, [{ fx: "riser", at: "end" }, { fx: "glass-shatter", at: "cut" }], "unknown effects dropped, at most 2");
  assert.deepEqual(plan.scenes[1].sfx, [{ fx: "impact", at: "cut" }], "an old single name still works");
  assert.equal(plan.scenes[1].textStyle, "none", "no words, no text");
  assert.equal(plan.scenes[2].textStyle, "none");
  const cues = orch.cueTimes([[{ fx: "riser", at: "end" }, { fx: "punch", at: "mid" }], "impact", "none"], [0, 4, 8], [4, 4, 4]);
  assert.deepEqual(cues.map((c) => [c.fx, +c.t.toFixed(2)]), [["riser", 3.65], ["punch", 2], ["impact", 4]]);
});

test("orchestrator: the compact answer (short keys, defaults left out) becomes the full plan", () => {
  const orch = require("../lib/orchestrator");
  const p = orch.expand({ title: "T", bible: "B", music: "suspense", amb: "night", sc: [
    { h: "a", p: "pp", s: 4, v: "vv", k: 1, tr: "fade", ts: "title", tx: "HI", fx: ["riser@end", "impact"] }, { h: "b", p: "q", s: 5, v: "w", c: 1 }] });
  assert.deepEqual(p.sound, { music: "suspense", ambience: "night" });
  assert.deepEqual(p.scenes[0], { title: "a", prompt: "pp", seconds: 4, narration: "vv", key: true, continues: false, transition: "fade", textStyle: "title", text: "HI", lines: [], sfx: [{ fx: "riser", at: "end" }, { fx: "impact", at: "cut" }] });
  assert.deepEqual(p.scenes[1], { title: "b", prompt: "q", seconds: 5, narration: "w", key: false, continues: true, transition: "cut", textStyle: "none", text: "", lines: [], sfx: [] });
  const full = { title: "x", scenes: [{ prompt: "p" }] };
  assert.strictEqual(orch.expand(full), full, "a full-shape answer passes through");
  assert.ok(orch.brief({ effects: ["a", "b"], moods: ["m"], ambiences: ["n"] }).length < 2600, "the brief stays short (it is paid on every plan)");
});

test("orchestrator composer: Single clip prompts are written from the idea, the Look, the character and the camera", () => {
  const orch = require("../lib/orchestrator");
  const req = orch.composeRequest({ idea: "a girl opens a box", look: "warm 3D animation", character: "Mira, 9, red raincoat", camera: "locked", aspect: "9:16", seconds: 6 });
  assert.match(req, /^IDEA: a girl opens a box\nLOOK: warm 3D animation\nMAIN CHARACTER: Mira, 9, red raincoat\nCAMERA: FIXED\nFRAME: 9:16, 6 seconds$/);
  assert.match(orch.composeRequest({ idea: "x", camera: "look" }), /CAMERA: MOVING/);
  assert.match(orch.composeRequest({ idea: "x" }), /LOOK: none chosen/);
  assert.match(orch.COMPOSE_SYS, /KEEP: exactly what the idea says happens/);
  assert.ok(orch.COMPOSE_SYS.length < 2600, "the composer's instructions stay short (paid on every clip)");
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "server.js"), "utf8");
  assert.ok(src.includes('pageFeature(req) === "Single clips" && b.compose !== false'), "Single clip only; Story scenes are already written by the Orchestrator");
  assert.ok(src.includes("(directed || b.prompt.trim())"), "the directed prompt replaces the raw idea, with a fallback");
});

test("guest mode: signed roles, separate spaces, owner-only routes and the guest cap", async () => {
  const { createAuth } = require("../lib/auth");
  const a = createAuth({ password: "pw" });
  const o = a.issue(Date.now()), g = a.issue(Date.now(), "guest");
  assert.equal(a.valid(o), "owner"); assert.equal(a.valid(g), "guest");
  assert.equal(a.valid(g.slice(1)), "", "a guest token can't be turned into the owner's");
  assert.equal(a.valid("g" + o), "", "nor the other way round");
  assert.equal(a.authed({ headers: { cookie: "vd0_auth=" + g } }), require("../lib/auth").GUESTS ? "guest" : "", "guest mode is switched off: a guest sign-in counts as signed out");
  assert.equal(createAuth({ password: "" }).authed({ headers: {} }), "owner", "no password: everyone is the owner");
  assert.match(a.signInCookies({ headers: {}, socket: {} }, Date.now(), "guest")[0], /^vd0_auth=g\d+\./);
  const space = require("../lib/space"), path = require("path");
  assert.equal(space.current(), "owner");
  await space.run("guest", async () => { await new Promise((r) => setTimeout(r, 5)); assert.equal(space.current(), "guest", "the tag follows async work"); });
  assert.equal(space.dirFor("/d", "guest"), path.join("/d", "guest")); assert.equal(space.dirFor("/d", "owner"), "/d");
  const made = []; const store = space.perSpace((who) => { made.push(who); return { who: () => who }; });
  assert.equal(store.who(), "owner"); await space.run("guest", () => assert.equal(store.who(), "guest"));
  assert.deepEqual(made, ["owner", "guest"]);
  const src = require("fs").readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.ok(src.includes('req.headers["x-vd0-role"] === "guest"') && src.includes('String(req.headers["x-proxy-key"] || "").trim() === PROXY_KEY && req.headers["x-vd0-role"]'), "behind Cloudflare the role is only believed with the proxy key");
  assert.ok(src.includes("(settings\\/test|system\\/reboot|spend)"), "Settings changes, the reset and the spend dashboard are owner-only");
  assert.ok(src.includes("guestBlock(est) || spend.videoBlock"), "a guest's video estimate is checked against the guest cap");
  const mw = require("fs").readFileSync(path.join(__dirname, "..", "functions", "_middleware.js"), "utf8");
  assert.ok(mw.includes('h.set("x-vd0-role", role)'), "the Cloudflare gate always overwrites the role header");
});

test("real-motion pipeline: clip validation, narration for silent models, audio only after the merge", async () => {
  const { checkClip, LIMITS, MOTION_BOOST } = require("../lib/clipcheck");
  const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vd0-qc-"));
  const still = path.join(dir, "still.mp4"), moving = path.join(dir, "moving.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=320x240:r=24:d=3", "-pix_fmt", "yuv420p", still]);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "life=s=320x240:r=24:mold=10:ratio=0.5:death_color=#203040:life_color=#e0e0ff", "-t", "3", "-pix_fmt", "yuv420p", moving]); // changes every frame
  const qs = await checkClip(still), qm = await checkClip(moving);
  assert.notEqual(qs.verdict, "ok", "a still picture is not accepted as a video"); assert.equal(qs.fps, 24);
  assert.equal(qm.verdict, "ok", "a moving clip passes"); assert.ok(qm.motion > LIMITS.motion);
  assert.match(MOTION_BOOST, /full-body movement/);
  const orch = require("../lib/orchestrator");
  assert.deepEqual(orch.splitComposed("A woman walks.\nNARRATION: The city never sleeps."), { prompt: "A woman walks.", narration: "The city never sleeps." });
  assert.match(orch.composeRequest({ idea: "x", narrate: true }), /NARRATION: this video model makes no sound/);
  assert.doesNotMatch(orch.composeRequest({ idea: "x" }), /NARRATION/);
  const story = fs.readFileSync(path.join(__dirname, "..", "routes", "story.js"), "utf8");
  assert.ok(story.includes("anullsrc=r=44100:cl=stereo,atrim=0:${ds}[a]"), "narrated scene clips are joined silent");
  assert.ok(story.indexOf('"narration.m4a"') > story.indexOf('fs.renameSync(path.join(dir, "joined.mp4"), path.join(dir, "final.mp4"))'), "the narration track is built after the merge");
  assert.ok(story.includes("background music was added"), "never a silent film");
  const sound = fs.readFileSync(path.join(__dirname, "..", "lib", "sound.js"), "utf8");
  assert.ok(sound.includes("loudnorm=I=-14:TP=-1.5:LRA=11"), "the final mix is mastered");
  const srv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.ok(srv.includes("job.quality = await checkClip(") && srv.includes("finishSilent(id, job)"), "clips are validated; silent Single clips get voiceover and music");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("encoded text: %20 (also doubly encoded) comes back as normal spaces; links and percentages are left alone", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "public", "studio.js"), "utf8");
  const a = src.indexOf("const ENCODED ="), b = src.indexOf("if (typeof document.addEventListener", a);
  const S = {}; new Function("S", src.slice(a, b))(S);
  assert.equal(S.unpercent("The%20night%20shift%0AShe%20waits."), "The night shift\nShe waits.");
  assert.equal(S.unpercent("a%2520b%2520c"), "a b c");
  assert.equal(S.unpercent("Rain%2C%20again"), "Rain, again");
  for (const keep of ["50% off today", "100% sure, 20% done", "https://x.com/a%20b", "plain words"]) assert.equal(S.unpercent(keep), keep);
});

test("stitching: cuts and transitions never go blank (the sub-frame cross-fade bug), picture stays to the end, 4:2:0", { timeout: 240000 }, async () => {
  const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
  const stitch = require("../lib/stitch");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vd0-st-"));
  const COL = ["gray", "white", "red", "teal", "orange", "yellow", "purple", "pink"];
  const mk = (i, secs, audioExtra = 0) => { const f = path.join(dir, `n${i}.mp4`);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${COL[i % COL.length]}:s=180x320:r=24:d=${secs}`, "-f", "lavfi", "-i", `sine=f=${300 + i * 60}:d=${secs + audioExtra}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "44100", "-ac", "2", f]); return f; };
  const render = async (secsList, trans) => {
    const files = secsList.map((x, i) => mk(i, x, i % 2 ? 0.4 : 0)); // some clips: sound longer than picture
    const frames = []; for (const f of files) frames.push(await stitch.videoFrames(f));
    const plan = stitch.planJoin(frames, trans);
    const out = path.join(dir, "out.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex", stitch.finishJoin(plan).join(";"), "-map", "[vo]", "-map", "[ao]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-c:a", "aac", out]);
    const chk = await stitch.checkFinal(out, { width: 180, height: 320, duration: plan.total, allow: stitch.allowedBlack(plan) });
    const luma = execFileSync("ffmpeg", ["-v", "error", "-sseof", "-0.2", "-i", out, "-frames:v", "1", "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-"]);
    return { plan, chk, lastLuma: luma[0] };
  };
  // the bug: all cuts, clip lengths that don't land on frame boundaries
  let r = await render([5.04, 5.01, 5.0, 4.99, 5.02], ["cut", "cut", "cut", "cut", "cut"]);
  assert.deepEqual(r.chk.problems, [], "five cuts"); assert.ok(Math.abs(r.plan.total - 25.06) < 0.3);
  assert.ok(r.lastLuma > 20, "the last frame is visible");
  r = await render([4, 4.03, 3.97, 4.5], ["cut", "whip", "zoom", "flash"]); assert.deepEqual(r.chk.problems, [], "real transitions");
  r = await render([4, 4, 4], ["fade", "dip", "glitch"]); assert.deepEqual(r.chk.problems, [], "fade in and dip to black are allowed black");
  r = await render([7.5, 7.5, 7.5, 7.5, 7.5, 7.5, 7.5, 7.5], ["cut", "cut", "whip", "cut", "cut", "dissolve", "cut", "cut"]);
  assert.deepEqual(r.chk.problems, [], "a 60 s film"); assert.ok(r.plan.total > 58);
  r = await render([3], ["cut"]); assert.deepEqual(r.chk.problems, [], "a single scene");
  // the checker rejects a blank film
  const blank = path.join(dir, "blank.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=180x320:r=24:d=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", blank]);
  const bad = await stitch.checkFinal(blank, { width: 180, height: 320, duration: 4 });
  assert.ok(!bad.ok && bad.problems.some((p) => /black picture/.test(p)));
  const p444 = path.join(dir, "p444.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=180x320:r=24:d=2", "-c:v", "libx264", "-pix_fmt", "yuv444p", p444]);
  assert.ok((await stitch.checkFinal(p444)).problems.some((p) => /will not play/.test(p)), "4:4:4 is rejected");
  const story = fs.readFileSync(path.join(__dirname, "..", "routes", "story.js"), "utf8");
  assert.ok(story.includes("stitch.checkFinal(path.join(dir, \"final.mp4\")"), "the finished file is checked before it is marked done");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("director rules: no opening black, no ghosting cross-fades between places, narrator voice only from the narrator", () => {
  const orch = require("../lib/orchestrator");
  const plan = orch.validate({ sound: {}, scenes: [{ transition: "fade" }, { transition: "dissolve" }, { transition: "dissolve", continues: true }, { transition: "whip" }] }, { effects: [], moods: [], ambiences: [] });
  assert.deepEqual(plan.scenes.map((s) => s.transition), ["cut", "cut", "dissolve", "whip"]);
  assert.equal(orch.voiceFor("female", "hexgrad/kokoro-82m"), "af_heart");
  assert.equal(orch.voiceFor("male", "elevenlabs/eleven-v3"), "george");
  for (const g of ["neutral", "", undefined, "girl"]) assert.equal(orch.voiceFor(g, "hexgrad/kokoro-82m"), null, "ambiguous keeps the user's voice");
});

test("screenplay: lines belong to their characters, narrator lines stay narration, distinct consistent voices", () => {
  const sp = require("../lib/screenplay");
  const plan = sp.normalize({ characters: [{ name: "Mira", gender: "female" }, { name: "Arjun", gender: "male" }, { name: "Narrator" }],
    scenes: [{ lines: [{ who: "Mira", text: "“You came back.”" }, { who: "arjun", text: "I promised." }] }, { narration: "Later.", lines: [{ who: "Narrator", text: "Years passed." }, { who: "Old Man", text: "Sit." }] }, {}] });
  assert.deepEqual(plan.characters.map((c) => c.name), ["Mira", "Arjun", "Old Man"]);
  assert.deepEqual(plan.scenes[0].lines.map((l) => [l.who, l.text]), [["Mira", "You came back."], ["Arjun", "I promised."]]);
  assert.equal(plan.scenes[1].narration, "Later. Years passed.", "a narrator line is narration");
  assert.deepEqual(plan.scenes[1].lines.map((l) => l.who), ["Old Man"]);
  const v = sp.castVoices(plan.characters, "hexgrad/kokoro-82m", { narratorVoice: "af_heart" });
  assert.match(v.Mira, /^af_/); assert.match(v.Arjun, /^am_/); assert.notEqual(v.Mira, "af_heart", "not the narrator's voice"); assert.equal(new Set(Object.values(v)).size, 3);
  assert.equal(sp.castVoices(plan.characters, "hexgrad/kokoro-82m", { picked: { Arjun: "am_onyx" } }).Arjun, "am_onyx");
  const speech = sp.sceneSpeech({ narration: "Dawn.", narratorVoice: "af_heart", lines: plan.scenes[0].lines, voices: v });
  assert.deepEqual(speech.map((x) => x.who), ["narrator", "Mira", "Arjun"], "narration first, then lines in order");
  assert.throws(() => sp.sceneSpeech({ lines: [{ who: "Ghost", text: "boo" }], voices: {} }), /No voice/, "a line is never silently dropped");
  assert.match(sp.speechDirection(plan.scenes[0].lines), /Mira and Arjun speak in turn/);
  assert.match(sp.speechDirection([]), /No one speaks/);
  const story = require("fs").readFileSync(require("path").join(__dirname, "..", "routes", "story.js"), "utf8");
  assert.ok(story.includes("CHARACTERS SPEAK") && story.includes("One speaking character per shot"), "the planner writes dialogue, shot / reverse shot");
  assert.ok(story.includes('b.lipsync && speakers.length === 1'), "lip-sync only for one-speaker shots");
});

test("conversation stories get no narrator; a real narrator is kept, but never reads a character's line", () => {
  const sp = require("../lib/screenplay");
  const mk = () => ({ scenes: [{ narration: "Sara waited.", lines: [{ who: "Sara", text: "You actually came." }] }, { narration: "He said you actually came.", lines: [{ who: "Imran", text: "I told you I would." }] }] });
  const talk = sp.enforceDialogue(mk(), 'Sara waits. Sara says "You actually came." Imran replies "I told you I would."');
  assert.ok(talk.conversation && talk.scenes.every((s) => s.narration === ""), "quoted I does not make a narrator");
  const told = sp.enforceDialogue(mk(), 'I remember the night Sara waited. She said "You actually came."');
  assert.equal(told.conversation, false); assert.equal(told.scenes[0].narration, "Sara waited.");
  assert.equal(told.scenes[1].narration, "", "narration repeating a line is removed");
  assert.ok(sp.wantsNarrator("A documentary about bees."));
  assert.ok(!sp.wantsNarrator('A man runs for a train and shouts "wait for me".'));
});
