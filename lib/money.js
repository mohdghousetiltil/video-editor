// Money in VD0 is shown in Australian dollars, and 1 credit = 1 Australian cent (A$0.01).
// Providers bill in US dollars, so every cost is still recorded in USD exactly as it was charged (the spend log, prices, caps on disk).
// This is the one place that turns those into AUD and credits: the rate is read from a free public source twice a day and kept on
// disk, so a restart or a dead connection keeps the last known rate. Nothing about the owner is sent: it is a plain rate lookup.
const fs = require("fs");
const path = require("path");

const FALLBACK = 1.54; // 1 USD in AUD, December 2026: used only until the first real rate is read
const EVERY = 12 * 3600e3;
const SOURCES = [
  ["https://api.frankfurter.dev/v1/latest?base=USD&symbols=AUD", (j) => j && j.rates && j.rates.AUD],
  ["https://open.er-api.com/v6/latest/USD", (j) => j && j.rates && j.rates.AUD],
];
const sane = (r) => Number.isFinite(r) && r > 0.8 && r < 3; // a broken answer never changes the price of everything

// FX_RATE pins the rate (tests, or a server that should never look it up)
// under node --test the rate is 1 unless FX_RATE says otherwise, so tests are exact and never go online
const PINNED = Number(process.env.FX_RATE) > 0 ? Number(process.env.FX_RATE) : process.env.NODE_TEST_CONTEXT ? 1 : null;
let file = null, state = { rate: PINNED || FALLBACK, at: PINNED ? Infinity : 0, source: PINNED ? "pinned" : "fallback" }, busy = null;

function init(dataDir) {
  file = path.join(dataDir, "fx.json");
  if (PINNED) return state;
  try { const s = JSON.parse(fs.readFileSync(file, "utf8")); if (sane(s.rate)) state = s; } catch {}
  refresh().catch(() => {});
  const t = setInterval(() => refresh().catch(() => {}), EVERY); if (t.unref) t.unref();
  return state;
}
async function refresh({ fetchFn = globalThis.fetch, force = false } = {}) {
  if (PINNED && !force) return state;
  if (!force && Date.now() - state.at < EVERY - 60000) return state;
  if (busy) return busy;
  busy = (async () => {
    for (const [url, pick] of SOURCES) {
      try {
        const r = await fetchFn(url, { signal: AbortSignal.timeout(15000), headers: { "User-Agent": "vd0-app" } });
        const rate = Number(pick(await r.json()));
        if (r.ok && sane(rate)) {
          state = { rate: +rate.toFixed(4), at: Date.now(), source: new URL(url).host };
          if (file) try { fs.writeFileSync(file, JSON.stringify(state)); } catch {}
          return state;
        }
      } catch {}
    }
    return state;
  })().finally(() => { busy = null; });
  return busy;
}

const rate = () => state.rate;
const aud = (usd) => (Number(usd) || 0) * state.rate;
// credits for a US dollar cost (rounded up: a cost is never shown smaller than it is), and back
const credits = (usd) => Math.ceil(aud(usd) * 100 - 1e-6);
const creditsExact = (usd) => +(aud(usd) * 100).toFixed(1);
const usdOf = (cr) => (Number(cr) || 0) / 100 / state.rate;
const fmt = (usd, d = 2) => "A$" + aud(usd).toFixed(d);
// for Core and the other writers: one line that says how money is counted here
const rule = () => `Money: credits are Australian cents (1 credit = A$0.01; A$1 = 100 credits; today 1 US dollar = A$${state.rate.toFixed(2)}). Say amounts in credits or A$, never in US dollars.`;

module.exports = { init, refresh, rate, aud, credits, creditsExact, usdOf, fmt, rule, FALLBACK, _set: (s) => { state = { ...state, ...s }; } };
