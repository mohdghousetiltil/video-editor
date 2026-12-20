// fetch() for OpenRouter with retries: a rate limit (429) or a passing server error (5xx, network drop) is tried
// again twice with a short pause instead of failing the whole job.
// `safe: false` is for calls that start paid work (e.g. submitting a video): those are only retried on 429 or when
// the request never reached the server, so a 5xx after the work was accepted can't charge you twice.
// When OpenRouter is down or out of credit, fal.ai does the same job with the same model (lib/falbackup.js); for text, free Gemini is last.
const gemini = require("./gemini");
const fal = require("./falbackup");
const outcomes = require("./outcomes");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_STATUS = new Set([429, 500, 502, 503, 504, 520, 522, 524]);

// asks fal.ai when OpenRouter could not do it: { res } or { error }, or null when fal.ai has no part in this
async function viaFal(url, opts, { r, failed, paid }) {
  const p = !opts.signal?.aborted && fal.plan(url, opts);
  if (!p || !(await fal.down({ r, failed, paid }))) return null;
  const t = Date.now(), out = await fal.serve(p, opts.signal);
  outcomes.record("call", { task: p.what, provider: "fal.ai", model: String(p.b.model), ok: !!out.res, why: out.error, ms: Date.now() - t, cost: 0 });
  console.warn(`OpenRouter ${r ? "HTTP " + r.status : failed.name}: ${p.what} ${p.b.model} ${out.res ? "went to fal.ai instead" : "also failed on fal.ai (" + out.error + ")"}`);
  return out;
}

async function orFetch(url, opts = {}, how = {}) {
  if (fal.mine(url)) return fal.follow(url, opts); // a film fal.ai is making
  const way = gemini.route(url, opts);
  if (!way.call) {
    let r = null, failed = null;
    try { r = await send(url, way.opts, how); } catch (e) { failed = e; }
    if (r?.ok) return r;
    const out = await viaFal(url, opts, { r, failed, paid: how.safe === false });
    if (out?.res) return out.res;
    if (failed) throw failed;
    if (!out) return r;
    const j = await r.json().catch(() => ({}));
    return new Response(JSON.stringify({ ...j, error: { ...j.error, message: `${j.error?.message || "OpenRouter refused this (" + r.status + ")."} The fal.ai backup could not do it either: ${out.error}` } }), { status: r.status, headers: { "Content-Type": "application/json" } });
  }
  // a text or vision call: OpenRouter first, then fal.ai, then free Gemini; how it went is noted
  const t = Date.now();
  let r = null, failed = null;
  try { r = await send(url, way.opts, how); } catch (e) { failed = e; }
  const ms = Date.now() - t;
  const note = (j) => outcomes.record("call", { ...way.call, ok: !!r?.ok, why: r?.ok ? undefined : r ? "HTTP " + r.status : failed.name, cost: Number(j?.usage?.cost) || 0, ms });
  if (r?.ok) { r.clone().json().catch(() => null).then(note); return r; }
  note();
  const out = await viaFal(url, opts, { r, failed, paid: false });
  if (out?.res) return out.res;
  if (!opts.signal?.aborted) { const spare = await way.backup(); if (spare) return spare; }
  if (failed) throw failed;
  return r;
}

async function send(url, opts, { retries = 2, safe = true, wait = [1500, 4000] } = {}) {
  for (let i = 0; ; i++) {
    let r;
    try {
      r = await fetch(url, opts);
    } catch (e) {
      // the request didn't complete; for non-safe calls only retry when it clearly never got there
      const neverSent = /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET/i.test(String(e.cause?.code || e.message));
      if (i < retries && (safe || neverSent)) { await sleep(wait[i] ?? 4000); continue; }
      throw e;
    }
    const again = r.status === 429 || (safe && RETRY_STATUS.has(r.status));
    if (!again || i >= retries) return r;
    const ra = Number(r.headers.get("retry-after"));
    await r.body?.cancel().catch(() => {});
    await sleep(ra > 0 && ra < 30 ? ra * 1000 : wait[i] ?? 4000);
  }
}

module.exports = { orFetch, RETRY_STATUS };
