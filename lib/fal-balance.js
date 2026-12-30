// The image and video service's credit left (any API key can read it) and, with an admin-scoped FAL_ADMIN_KEY, its official use this month.
// Shared by the Settings balance (routes/system.js) and the credit bank's pool (lib/credit-bank.js); read at most once a minute.
let cache = null;
async function falCredit(force, { fetchFn = globalThis.fetch } = {}) {
  if (!process.env.FAL_KEY) return null;
  if (!force && cache && Date.now() - cache.t < 60000) return cache.v;
  const get = (u, k) => fetchFn(u, { headers: { Authorization: `Key ${k}` }, signal: AbortSignal.timeout(10000) }).then(async (r) => (r.ok ? r.text() : null)).catch(() => null);
  const bal = await get("https://rest.alpha.fal.ai/billing/user_balance", process.env.FAL_KEY);
  const v = { balance: bal != null && isFinite(+bal) ? +(+bal).toFixed(4) : null, month: null };
  if (process.env.FAL_ADMIN_KEY) {
    const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
    const u = await get(`https://api.fal.ai/v1/models/usage?expand=summary&start=${start.toISOString()}`, process.env.FAL_ADMIN_KEY);
    try { const j = JSON.parse(u); v.month = +(j.summary || []).reduce((a, x) => a + (+x.cost || 0), 0).toFixed(4); } catch {}
  }
  cache = { t: Date.now(), v };
  return v;
}
module.exports = { falCredit };
