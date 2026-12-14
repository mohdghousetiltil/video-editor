// A call budget that survives restarts: at most `hour` calls in any 60 minutes and `day` in any 24 hours.
const path = require("path");
const { persistentMap } = require("../store");
function createLimiter(DATA, { hour = 50, day = 200, now = Date.now } = {}) {
  const m = persistentMap(path.join(DATA, "trends", "calls.json"), { max: 5 });
  const stamps = () => { const t = now(); const a = (m.get("calls") || []).filter((x) => t - x < 864e5); return a; };
  const usage = () => { const t = now(), a = stamps(); return { hour: a.filter((x) => t - x < 36e5).length, day: a.length, hourLimit: hour, dayLimit: day }; };
  // ms to wait before a call is allowed (0 = now)
  const waitMs = () => {
    const t = now(), a = stamps(), h = a.filter((x) => t - x < 36e5);
    const wait = (list, limit, span) => list.length < limit ? 0 : span - (t - list[list.length - limit]);
    return Math.max(0, wait(h, hour, 36e5), wait(a, day, 864e5));
  };
  const take = () => { if (waitMs() > 0) return false; m.set("calls", [...stamps(), now()]); return true; };
  return { usage, waitMs, take, flush: m.flush };
}
module.exports = { createLimiter };
