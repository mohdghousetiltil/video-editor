// fal.ai backup: steps in only when OpenRouter is down or out of credit, keeps the same model, and never pays twice. All services are fakes.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
const fal = require("../lib/falbackup"), { orFetch } = require("../lib/openrouter"), { createSpend } = require("../lib/spend");
const OR = "https://openrouter.ai/api/v1", J = (s, o, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...h } });
const post = (p, b, how) => orFetch(OR + p, { method: "POST", headers: {}, body: JSON.stringify(b) }, { wait: [1, 1], ...how });
const PAID = { safe: false }, price = (u) => /models\/pricing/.test(u) && J(200, { prices: [{ unit_price: 0.05 }] });
async function world(answer, run, env = { FAL_KEY: "k", GEMINI_API_KEY: "" }) {
  const real = globalThis.fetch, calls = [], old = {}; for (const k in env) { old[k] = process.env[k]; process.env[k] = env[k]; }
  globalThis.fetch = async (u, o = {}) => { calls.push({ u: String(u), b: o.body && typeof o.body === "string" ? JSON.parse(o.body) : null, auth: o.headers?.Authorization }); return price(String(u)) || answer(String(u), o); };
  try { return await run(calls); } finally { globalThis.fetch = real; for (const k in old) old[k] === undefined ? delete process.env[k] : (process.env[k] = old[k]); }
}
const toFal = (c) => c.filter((x) => /fal\.run/.test(x.u)), broke = (u) => /openrouter\.ai/.test(u) && J(402, { error: { message: "Insufficient credits" } });
const film = { model: "google/veo-3.1-lite", prompt: "a fox", duration: 6, resolution: "720p", aspect_ratio: "9:16", generate_audio: true };

test("no credit: a film goes to fal.ai with the same model, is followed, downloaded and charged to fal.ai once", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "falb-")); fal.init({ dir }); let ready = false;
  await world((u) => broke(u) || (/\/status/.test(u) ? J(200, { status: ready ? "COMPLETED" : "IN_PROGRESS" }) : /requests\/r1$/.test(u) ? J(200, { video: { url: "https://v.fal.media/x.mp4" } }, { "x-fal-billable-units": "6" })
    : /fal\.media/.test(u) ? new Response("FILM") : J(200, { request_id: "r1", status_url: "https://queue.fal.run/fal-ai/veo3.1/requests/r1/status", response_url: "https://queue.fal.run/fal-ai/veo3.1/requests/r1" })), async (calls) => {
    const r = await post("/videos", film, PAID), j = await r.json(); assert.ok(r.ok); assert.equal(j.id, "fb-r1"); assert.match(j.id, /^[\w-]+$/);
    const sent = toFal(calls)[0]; assert.equal(sent.u, "https://queue.fal.run/fal-ai/veo3.1/lite"); assert.equal(sent.b.duration, "6s"); assert.equal(sent.auth, "Key k");
    assert.equal((await (await orFetch(`${OR}/videos/fb-r1`)).json()).status, "in_progress");
    ready = true; fal.init({ dir }); // the server was restarted meanwhile
    const d = await (await orFetch(`${OR}/videos/fb-r1`)).json(); assert.equal(d.status, "completed"); assert.equal(d.usage.cost, 0.3);
    assert.equal(await (await orFetch(`${OR}/videos/fb-r1/content?index=0`)).text(), "FILM");
    await orFetch(`${OR}/videos/fb-r1`); assert.equal(toFal(calls).filter((c) => c.b).length, 1, "submitted once");
    const spend = createSpend({ DATA: dir, API: OR, getKey: () => "", getCap: () => 0 }); spend.log("Video", 0.3, film.model, "fb-r1"); spend.log("Video", 0.3, film.model, "other");
    assert.deepEqual(spend.read(spend.monthKey()).map((x) => x.provider || "openrouter"), ["fal", "openrouter"]);
  });
});
test("fal.ai stays out of it when OpenRouter works, refuses for safety, or may already have started the work", async () => {
  for (const [status, msg, how] of [[200, "", PAID], [400, "bad length", PAID], [403, "flagged by moderation", PAID], [500, "oops", PAID], [502, "bad gateway", PAID]])
    await world(() => J(status, status === 200 ? { id: "a" } : { error: { message: msg } }), async (c) => { const r = await post("/videos", film, how); assert.equal(r.status, status); assert.equal(toFal(c).length, 0, msg); });
  await world(() => { throw Object.assign(new Error("fetch failed"), { cause: { code: "ECONNRESET" } }); }, async (c) => { await assert.rejects(post("/videos", film, PAID)); assert.equal(toFal(c).length, 0); });
  await world(broke, async (c) => { assert.equal((await post("/videos", film, PAID)).status, 402); assert.equal(toFal(c).length, 0); }, { FAL_KEY: "" });
});
test("it steps in when OpenRouter cannot be reached, its key is over its limit, or it is closed", async () => {
  const ok = (u) => /fal\.run/.test(u) && J(200, { request_id: "r2", status_url: "s", response_url: "r" });
  for (const bad of [() => J(403, { error: { message: "Key limit exceeded" } }), () => J(503, {}), () => J(401, {}), () => { throw Object.assign(new Error("x"), { cause: { code: "ENOTFOUND" } }); }])
    await world((u) => ok(u) || bad(), async () => assert.equal((await (await post("/videos", film, PAID)).json()).id, "fb-r2"));
});
test("both refuse: the message says so and keeps OpenRouter's status", async () => world((u) => broke(u) || J(403, { detail: "Exhausted balance" }), async () => {
  const r = await post("/videos", film, PAID); assert.equal(r.status, 402); assert.match((await r.json()).error.message, /Insufficient credits.*fal\.ai backup.*Exhausted balance/);
}));
test("pictures, writing, voice and the word check come back in OpenRouter's shape", async () => {
  await world((u) => broke(u) || (/fal\.media/.test(u) ? new Response("PIC", { headers: { "content-type": "image/png" } }) : J(200, { images: [{ url: "https://fal.media/p.png" }] }, { "x-fal-billable-units": "1" })), async (c) => {
    const j = await (await post("/images", { model: "meta/muse-image", prompt: "x", n: 1, aspect_ratio: "9:16", input_references: [{ type: "image_url", image_url: { url: "data:image/png;base64,AA" } }] }, PAID)).json();
    assert.equal(Buffer.from(j.data[0].b64_json, "base64").toString(), "PIC"); assert.equal(j.usage.cost, 0.05); assert.match(toFal(c)[0].u, /meta\/muse-image\/edit$/);
  });
  await world((u) => broke(u) || J(200, { choices: [{ message: { content: "hi" } }], usage: { cost: 0.002 } }), async (c) => {
    const j = await (await post("/chat/completions", { model: "google/gemini-3.5-flash", messages: [{ role: "user", content: "x" }] })).json();
    assert.equal(j.choices[0].message.content, "hi"); assert.equal(j.usage.cost, 0.002); assert.equal(toFal(c)[0].b.model, "google/gemini-3.5-flash");
  });
  await world((u) => broke(u) || (/fal\.media/.test(u) ? new Response("MP3") : J(200, { audio: { url: "https://fal.media/a.mp3", content_type: "audio/mpeg" } })), async (c) => {
    assert.equal(await (await post("/audio/speech", { model: "elevenlabs/eleven-turbo-v2.5", input: "Hello", voice: "george" })).text(), "MP3"); assert.equal(toFal(c)[0].b.voice, "George");
  });
  await world((u) => broke(u) || J(200, { text: "Hi", words: [{ text: "Hi", start: 0, end: 1, type: "word" }] }), async () => {
    assert.equal((await (await post("/audio/transcriptions", { model: "elevenlabs/scribe-v2", input_audio: { data: "AA" } })).json()).words[0].text, "Hi");
  });
});
test("a request that fal.ai cannot make faithfully is not sent", () => {
  const pic = (t) => ({ type: "image_url", image_url: { url: "data:image/png;base64,AA" }, ...(t ? { frame_type: t } : {}) });
  assert.equal(fal.videoRequest({ ...film, model: "someone/else" }), null);
  assert.equal(fal.videoRequest({ ...film, model: "alibaba/happywan", frame_images: [pic("first_frame")], input_references: [pic()] }), null, "frames and references together");
  assert.equal(fal.videoRequest({ ...film, model: "heygen/heygen-video-1", frame_images: [pic("first_frame"), pic("last_frame")] }), null, "no ending picture on HeyGen");
  assert.equal(fal.videoRequest({ ...film, model: "meta/muse-video-2", input_references: [{ type: "video_url", video_url: { url: "https://x/g.mp4" } }, pic()] }).app, "meta/muse-video-2/video-to-video");
});
