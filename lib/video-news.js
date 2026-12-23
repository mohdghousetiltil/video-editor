// A finished or failed VIDEO (never a single shot of a bigger one). The phone is told; for the owner Core also says it
// in the chat (its outbox, the same one scheduled runs use) with one next step, and a link to open the video.
function videoNews(who, n, { push, core, learn } = {}) {
  n = n || {};
  const failed = /could not|couldn.t|not finished|failed|stopped|was not/i.test(n.title || "");
  if (who === "owner" && learn) try { learn.record({ kind: failed ? "failed" : "made", what: (String(n.title || "").match(/your ([a-z0-9 .-]+?) (is ready|could not|was not|run was)/i) || [])[1] || "video", detail: n.body }); } catch {}
  if (who === "owner" && core && typeof core.tell === "function") {
    const name = String(n.body || "").trim();
    const what = (String(n.title || "").match(/your ([a-z0-9 .-]+?) (is ready|could not|was not|run was)/i) || [])[1] || "video";
    const say = failed
      ? `Your ${what} could not be finished${name ? ": " + name : "."}\nNothing more is spent on it. Tell me "try again" and I'll start it again, or ask me what went wrong.`
      : `Your ${what} is made${name ? ": " + name : "."}\nWant me to post it, make a version with a different hook, or check it for problems first?`;
    return core.tell(n.title || "Your video", n.body || "", say, { video: { url: n.url || "/history", failed } });
  }
  return push ? push.notify(who, n) : Promise.resolve();
}
module.exports = { videoNews };
