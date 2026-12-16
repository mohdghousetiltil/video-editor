// What each of the app's AI agents is doing right now, for the strip at the top of the Intelligence page.
// In memory only: the code that does the work says when it starts and ends; nothing here calls a model.
const space = require("./space");

const AGENTS = [
  { id: "core", name: "Core" },
  { id: "orchestrator", name: "Orchestrator" },
  { id: "director", name: "Director" },
  { id: "writer", name: "Writer" },
  { id: "researcher", name: "Researcher" },
  { id: "reviewer", name: "Reviewer" },
];
const STALE = 15 * 60000; // a job that never said it ended stops showing
const live = new Set();
const none = { set() {}, end() {} };

/** An agent starts doing something. state: brainstorming | talking | working | writing | researching.
 *  `withId` is who it is talking to. Returns { set, end }; end(ms) keeps it on screen for ms more. */
function begin(id, state, text = "", withId = null) {
  if (space.isGuest()) return none; // a guest's work is not the owner's business
  const e = { id, state, text, with: withId, at: Date.now(), until: Infinity };
  live.add(e);
  return {
    set(s, t = "", w = null) { if (e.until === Infinity) Object.assign(e, { state: s, text: t, with: w, at: Date.now() }); },
    end(ms = 0) { if (ms > 0) e.until = Math.min(e.until, Date.now() + ms); else live.delete(e); },
  };
}

function snapshot(now = Date.now()) {
  const top = {};
  for (const e of live) {
    if (e.until <= now || now - e.at > STALE) { live.delete(e); continue; }
    if (!top[e.id] || e.at >= top[e.id].at) top[e.id] = e;
  }
  return AGENTS.map((a) => {
    const e = top[a.id];
    return e ? { ...a, state: e.state, text: e.text, with: e.with } : { ...a, state: "idle", text: "", with: null };
  });
}

module.exports = { AGENTS, begin, snapshot };
