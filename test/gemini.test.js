// Text and vision: Gemini first, OpenRouter (with its own text key) when Gemini cannot answer.
const test = require("node:test"), assert = require("node:assert/strict");
const { orFetch } = require("../lib/openrouter");

const URL_OR = "https://openrouter.ai/api/v1/chat/completions";
async function run(body, gemini) {
  const calls = [], real = global.fetch, warn = console.warn, env = { ...process.env };
  Object.assign(process.env, { GEMINI_API_KEY: "test-g", OPENROUTER_TEXT_API_KEY: "test-text", GEMINI_MODELS: "m-" + Math.random() });
  console.warn = () => {};
  global.fetch = async (url, o) => {
    calls.push({ url: String(url), auth: o.headers.Authorization, body: JSON.parse(o.body) });
    return String(url).includes("google") ? gemini() : new Response(JSON.stringify({ choices: [{ message: { content: "router" } }] }));
  };
  try {
    const r = await orFetch(URL_OR, { method: "POST", headers: { Authorization: "Bearer main" }, body: JSON.stringify(body) });
    return { calls, text: (await r.json()).choices[0].message.content };
  } finally { global.fetch = real; console.warn = warn; process.env = env; }
}
const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: "google" }, finish_reason: "stop" }] }));
const ask = { model: "x/y", provider: { sort: "price" }, messages: [{ role: "user", content: "hi" }] };

test("gemini answers text; OpenRouter-only fields are not sent to it", async () => {
  const { calls, text } = await run(ask, ok);
  assert.equal(text, "google"); assert.equal(calls.length, 1); assert.equal(calls[0].body.provider, undefined);
});
test("gemini failing falls back to OpenRouter with the text key and the original request", async () => {
  const { calls, text } = await run(ask, () => new Response("{}", { status: 429 }));
  assert.equal(text, "router"); assert.equal(calls[1].auth, "Bearer test-text"); assert.deepEqual(calls[1].body, ask);
});
test("video input skips gemini; picture output keeps the main key", async () => {
  const video = await run({ ...ask, messages: [{ role: "user", content: [{ type: "video_url", video_url: { url: "data:video/mp4;base64,AA" } }] }] }, ok);
  assert.deepEqual(video.calls.map((c) => c.auth), ["Bearer test-text"]);
  const picture = await run({ ...ask, modalities: ["image", "text"] }, ok);
  assert.deepEqual(picture.calls.map((c) => c.auth), ["Bearer main"]);
});
