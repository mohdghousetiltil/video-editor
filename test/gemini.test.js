// Text and vision: OpenRouter first (with its own text key), Gemini when OpenRouter cannot answer.
const test = require("node:test"), assert = require("node:assert/strict");
const { orFetch } = require("../lib/openrouter");

const URL_OR = "https://openrouter.ai/api/v1/chat/completions";
async function run(body, router = 200) {
  const calls = [], real = global.fetch, warn = console.warn, env = { ...process.env };
  Object.assign(process.env, { GEMINI_API_KEY: "test-g", OPENROUTER_TEXT_API_KEY: "test-text", GEMINI_MODELS: "m-" + Math.random() });
  console.warn = () => {};
  global.fetch = async (url, o) => {
    const google = String(url).includes("google");
    calls.push({ google, auth: o.headers.Authorization, body: JSON.parse(o.body) });
    return new Response(JSON.stringify({ choices: [{ message: { content: google ? "google" : "router" }, finish_reason: "stop" }] }), { status: google ? 200 : router });
  };
  try {
    const r = await orFetch(URL_OR, { method: "POST", headers: { Authorization: "Bearer main" }, body: JSON.stringify(body) }, { retries: 0 });
    return { calls, status: r.status, text: (await r.json()).choices[0].message.content };
  } finally { global.fetch = real; console.warn = warn; process.env = env; }
}
const ask = { model: "x/y", provider: { sort: "price" }, messages: [{ role: "user", content: "hi" }] };

test("OpenRouter answers first, with the text key", async () => {
  const { calls, text } = await run(ask);
  assert.equal(text, "router"); assert.equal(calls.length, 1); assert.equal(calls[0].auth, "Bearer test-text"); assert.deepEqual(calls[0].body, ask);
});
test("when OpenRouter fails, Gemini answers without the OpenRouter-only fields", async () => {
  const { calls, text } = await run(ask, 402);
  assert.equal(text, "google"); assert.equal(calls[1].body.provider, undefined);
});
test("video input has no Gemini backup; picture output keeps the main key", async () => {
  const video = await run({ ...ask, messages: [{ role: "user", content: [{ type: "video_url", video_url: { url: "data:video/mp4;base64,AA" } }] }] }, 402);
  assert.equal(video.status, 402); assert.equal(video.calls.length, 1);
  const picture = await run({ ...ask, modalities: ["image", "text"] });
  assert.deepEqual(picture.calls.map((c) => c.auth), ["Bearer main"]);
});
