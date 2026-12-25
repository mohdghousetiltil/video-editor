// A finished or failed VIDEO (never a single shot of a bigger one). The phone is told; for the owner Core also says it
// in the chat (its outbox, the same one scheduled runs use) with one next step, and the video itself playing in the chat (no link to open).
const lastFail = new Map(); // who -> when a failure was last told: an ad and the UGC video inside it fail together, so one message
function videoNews(who, n, { push, core, learn, now = Date.now } = {}) {
  n = n || {};
  const failed = /could not|couldn.t|not finished|failed|stopped|was not/i.test(n.title || "");
  // an ad is made as a UGC video called "Ad: <product>": the ad says it once, when it is joined and ready
  if (!failed && /^your ugc video is ready/i.test(n.title || "") && /^ad: /i.test(String(n.body || ""))) return Promise.resolve();
  if (failed) { // only the ad / its UGC video pair is joined: two different videos failing are both told
    const kind = /your ad\b/i.test(n.title || "") ? "ad" : /ugc/i.test(n.title || "") ? "ugc" : "other", prev = lastFail.get(who);
    if (prev && kind !== "other" && prev.kind !== kind && prev.kind !== "other" && now() - prev.at < 120000) return Promise.resolve();
    lastFail.set(who, { at: now(), kind });
  }
  if (who === "owner" && learn) try { learn.record({ kind: failed ? "failed" : "made", what: (String(n.title || "").match(/your ([a-z0-9 .-]+?) (is ready|could not|was not|run was)/i) || [])[1] || "video", detail: n.body }); } catch {}
  if (who === "owner" && core && typeof core.tell === "function") {
    const name = String(n.body || "").trim();
    const what = (String(n.title || "").match(/your ([a-z0-9 .-]+?) (is ready|could not|was not|run was)/i) || [])[1] || "video";
    const say = failed
      ? `Your ${what} could not be finished${name ? ": " + name : "."}\nNothing more is spent on it. Tell me "try again" and I'll start it again, or ask me what went wrong.`
      : `Your ${what} is made${name ? ": " + name : "."}\nWant me to post it, make a version with a different hook, or check it for problems first?`;
    return core.tell(n.title || "Your video", n.body || "", say, { video: { url: n.url || "/history", ...(/^\/api\/[\w\/.-]+$/.test(n.file || "") ? { file: n.file } : {}), failed } });
  }
  return push ? push.notify(who, n) : Promise.resolve();
}
module.exports = { videoNews };
