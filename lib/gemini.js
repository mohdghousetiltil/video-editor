// Text and vision calls go to OpenRouter first, with Google Gemini's free tier (GEMINI_API_KEY) as the backup.
// What Gemini's endpoint cannot do here (video input, web search, picture or voice output) has no backup.
// OPENROUTER_TEXT_API_KEY, when set, is the OpenRouter key used for text and vision; pictures and video keep the main one.
const URL_GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const IS_CHAT = /^https:\/\/openrouter\.ai\/api\/v1\/chat\/completions$/;
const outcomes = require("./outcomes");
const resting = new Map(); // model -> time until which its free limit is used up

const key = () => (process.env.GEMINI_API_KEY || "").trim();
const textKey = () => (process.env.OPENROUTER_TEXT_API_KEY || "").trim();
const models = () => (process.env.GEMINI_MODELS || "gemini-flash-lite-latest,gemini-3.5-flash").split(",").map((s) => s.trim()).filter(Boolean);

const parse = (body) => { try { return JSON.parse(body); } catch { return null; } };
// a request that only asks for writing back
const writes = (b) => !!b && Array.isArray(b.messages) && !b.modalities && !b.audio && !b.stream;
function geminiCan(b) {
  if (b.plugins || b.tools || String(b.model || "").endsWith(":online")) return false;
  return b.messages.every((m) => !Array.isArray(m.content) || m.content.every((p) =>
    p.type === "text" || p.type === "input_audio" || (p.type === "image_url" && String(p.image_url?.url).startsWith("data:"))));
}
function toGemini(b, model) {
  const quick = b.reasoning && (b.reasoning.enabled === false || b.reasoning.effort === "none");
  const out = { model, messages: b.messages, reasoning_effort: quick ? "minimal" : "low" };
  for (const k of ["temperature", "top_p", "stop", "response_format"]) if (b[k] != null) out[k] = b[k];
  if (b.max_tokens) out.max_tokens = b.max_tokens + (quick ? 256 : 1500); // Gemini counts its thinking in the limit
  return out;
}

// Returns a finished Response from Gemini, or null when it cannot answer.
async function tryGemini(b, signal, task) {
  if (!key() || !geminiCan(b)) return null;
  for (const model of models()) {
    if ((resting.get(model) || 0) > Date.now()) continue;
    const limit = AbortSignal.timeout(Number(process.env.GEMINI_TIMEOUT_MS) || 45000);
    const t = Date.now(), note = (ok, why) => outcomes.record("call", { task, provider: "Google Gemini", model, ok, why, ms: Date.now() - t, cost: 0 });
    try {
      const r = await fetch(URL_GEMINI, { method: "POST", headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
        body: JSON.stringify(toGemini(b, model)), signal: signal ? AbortSignal.any([signal, limit]) : limit });
      const j = await r.json().catch(() => null);
      const c = j?.choices?.[0];
      if (r.ok && String(c?.message?.content || "").trim() && c.finish_reason !== "length") {
        note(true);
        return new Response(JSON.stringify({ ...j, model: j.model || model, provider: "Google Gemini", usage: { ...j.usage, cost: 0 } }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (r.status === 429) resting.set(model, Date.now() + 60000);
      note(false, r.ok ? "unusable answer" : "HTTP " + r.status);
      console.warn(`gemini ${model}: ${r.ok ? "unusable answer" : "HTTP " + r.status}, trying the next`);
    } catch (e) {
      if (signal?.aborted) throw e;
      note(false, e.name);
      console.warn(`gemini ${model}: ${e.name}, trying the next`);
    }
  }
  return null;
}

// -> what to send to OpenRouter, and for a text or vision call how to ask Gemini if OpenRouter fails
function route(url, opts) {
  if (!IS_CHAT.test(String(url))) return { opts };
  const b = parse(opts.body);
  if (!writes(b)) return { opts };
  const task = b.messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type !== "text")) ? "vision" : "text";
  return { call: { task, provider: "OpenRouter", model: String(b.model) }, backup: () => tryGemini(b, opts.signal, task),
    opts: textKey() ? { ...opts, headers: { ...opts.headers, Authorization: `Bearer ${textKey()}` } } : opts };
}

module.exports = { route };
