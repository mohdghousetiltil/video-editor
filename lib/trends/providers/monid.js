// Monid (one key, one balance, many data endpoints) used for TikTok, YouTube and Reddit posts and YouTube transcripts.
// Contract (monid.ai/docs/api): POST {base}/v1/run { provider, endpoint, input } with "Authorization: Bearer <key>".
// A sync provider answers at once; an async one answers 202 { runId } and the result is fetched with GET /v1/runs/:id.
// A finished run's own HTTP status is in providerResponse.httpStatus (404 = nothing matched, which is an empty list, not an error).
// This is the only file that knows that format. Settings from .env: MONID_API_KEY, MONID_BASE_URL.
// Endpoints are the free "sft" ones found with POST /v1/discover; change them here (or per platform with MONID_ENDPOINT_<PLATFORM>) to use a paid one.
const PROVIDER = "sft";
const ENDPOINTS = { tiktok: "/free/tiktok/search", youtube: "/free/youtube/search", reddit: "/free/reddit/search", transcript: "/free/youtube/transcript" };
const MAX_LIMIT = { tiktok: 20, youtube: 10, reddit: 10 }; // most results one call may ask for
const TERMINAL = ["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createMonid({ env = process.env, fetchImpl = globalThis.fetch, wait = sleep, pollMs = 5000, maxPolls = 30 } = {}) {
  const key = () => String(env.MONID_API_KEY || "").trim().replace(/^["']|["']$/g, "");
  const base = () => String(env.MONID_BASE_URL || "https://api.monid.ai").replace(/\/+$/, "");
  const fail = (message, props) => Object.assign(new Error(message), props);

  async function request(method, path, body, signal) {
    if (!key()) throw fail("MONID_API_KEY is not set", { code: "NO_KEY" });
    const res = await fetchImpl(base() + path, {
      method, signal,
      headers: { Authorization: `Bearer ${key()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = { message: text.slice(0, 300) }; }
    if (res.status >= 400 && (json.runId || json.providerResponse)) return { status: res.status, json }; // a sync run mirrors its provider's status (404 = no match): settle() reads it
    if (res.status >= 400) {
      const msg = String(json.message || json.error || text).slice(0, 200);
      throw fail(`Monid ${res.status}: ${msg}`, {
        status: res.status, retryAfter: +res.headers?.get?.("retry-after") || 0,
        code: res.status === 401 || res.status === 403 ? "AUTH" : res.status === 402 ? "BALANCE" : undefined,
      });
    }
    return { status: res.status, json };
  }

  // the finished run -> its output, or a clear error
  function settle(run) {
    if (run.status === "BLOCKED") throw fail("Monid blocked this call: " + String(run.reason || "a control gate").slice(0, 150), { code: "BLOCKED", status: 400 });
    if (run.status !== "COMPLETED") throw fail(`Monid run ${String(run.status).toLowerCase()}`, { status: 502 });
    const h = run.providerResponse?.httpStatus || 200;
    if (h === 404) return { items: [] }; // nothing matched
    if (h === 429) throw fail("The data provider is rate limiting us", { status: 429, retryAfter: 30 });
    if (h >= 500) throw fail("The data provider had an error", { status: 502 });
    if (h >= 400) throw fail(`The data provider refused the call (${h}): ${String(run.providerResponse?.error || "").slice(0, 120)}`, { status: 400 });
    return run.output;
  }

  async function run(endpoint, input, signal) {
    let { status, json } = await request("POST", "/v1/run", { provider: PROVIDER, endpoint, input }, signal);
    if (status === 202 && json.runId) {
      for (let i = 0; i < maxPolls && !TERMINAL.includes(json.status); i++) {
        await wait(pollMs);
        json = (await request("GET", `/v1/runs/${encodeURIComponent(json.runId)}`, null, signal)).json;
      }
      if (!TERMINAL.includes(json.status)) throw fail("Monid run took too long", { status: 504 });
    }
    return settle(json);
  }

  const endpoint = (name) => env["MONID_ENDPOINT_" + name.toUpperCase()] || ENDPOINTS[name];
  return {
    name: "monid",
    platforms: ["tiktok", "youtube", "reddit"],
    configured: () => !!key(),
    search: ({ platform, query, limit = 10, signal }) =>
      run(endpoint(platform), { query: String(query).slice(0, 200), limit: Math.max(1, Math.min(MAX_LIMIT[platform] || 10, limit)) }, signal),
    transcript: ({ id, url, signal }) => run(endpoint("transcript"), { video: String(url || id) }, signal),
  };
}
module.exports = { createMonid, ENDPOINTS, PROVIDER };
