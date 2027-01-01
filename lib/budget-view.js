// One view of every limit on spending (Commercial Director, release 4). VD0 keeps three money rules and they stay where they are:
// the monthly spending cap (lib/spend.js), the credit bank's two balances (lib/credit-bank.js) and each ad's own budget
// (lib/ad-maker.js). This only reads them together and says which one is the tightest, so a new production is priced against the
// real room left. It never changes a cap, a balance or a budget, and the spend log stays the source of truth.
const money = require("./money");

/**
 * capUsd / capUsedUsd: the monthly cap and what counts against it (US dollars, 0 cap = none).
 * bank: the credit bank's balance for this person ({ ai: { credits }, persona: { credits } } or similar; null when unknown).
 * ads: ad runs in progress ({ credits, spent } with spent in US dollars).
 */
function budgetView({ capUsd = 0, capUsedUsd = 0, bank = null, ads = [], video = null } = {}) {
  const items = [];
  // the daily and weekly video limits (lib/spend.js limits()): often the tightest, as they count only video
  if (video && video.dailyCap > 0) items.push({ id: "day", name: "Daily video limit", credits: money.credits(Math.max(0, video.dailyCap - (video.today || 0) - (video.pending || 0))), of: money.credits(video.dailyCap) });
  if (video && video.weeklyCap > 0) items.push({ id: "week", name: "Weekly video limit", credits: money.credits(Math.max(0, video.weeklyCap - (video.week || 0) - (video.pending || 0))), of: money.credits(video.weeklyCap) });
  if (capUsd > 0) items.push({ id: "cap", name: "Monthly spending limit", credits: money.credits(Math.max(0, capUsd - capUsedUsd)), of: money.credits(capUsd) });
  const bal = (k) => { const b = bank && ((bank.kinds && bank.kinds[k]) || bank[k]); const c = b ? (b.credits ?? b.left ?? b.balance) : null; return c != null && Number.isFinite(+c) ? Math.floor(+c) : null; };
  for (const [k, name] of [["ai", "AI credits"], ["persona", "Persona credits"]]) { const c = bal(k); if (c != null) items.push({ id: k, name, credits: c }); }
  const running = (ads || []).filter((a) => a && ["reading", "making"].includes(a.status));
  const held = running.reduce((s, a) => s + Math.max(0, (Number(a.credits) || 0) - money.credits(Number(a.spent) || 0)), 0);
  if (running.length) items.push({ id: "ads", name: `${running.length} ad${running.length > 1 ? "s" : ""} being made`, credits: -Math.round(held), note: "kept for the ads already running" });
  const limits = items.filter((i) => i.id !== "ads");
  const tight = limits.slice().sort((a, b) => a.credits - b.credits)[0] || null;
  const room = tight ? Math.max(0, tight.credits - Math.round(held)) : null;
  return { items, tightest: tight ? tight.id : null, room, note: tight ? `${tight.name} is the tightest: about ${room} credits left for new work.` : "No limit is known right now." };
}

module.exports = { budgetView };
