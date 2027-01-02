// Owner and guest spaces. Every request runs tagged "owner" (signed in with the password) or "guest" ("Continue without
// passcode"); the tag follows all the async work the request starts. Data that belongs to someone (History, Stories,
// Influencers, the chosen Look / character / camera) is kept per space: the owner's in data/, the guests' in data/guest/,
// so guests never see the owner's saves and what they make never mixes into them. Spending is one shared log (the owner
// pays for everything and sees everything), with every row marked by who made it.
const path = require("path");
const { AsyncLocalStorage } = require("async_hooks");

const als = new AsyncLocalStorage();
const current = () => (als.getStore() && als.getStore().who) || "owner";
const isGuest = () => current() === "guest";
const run = (who, fn, runTag) => als.run({ who: who === "guest" ? "guest" : "owner", ...(RUN_ID.test(runTag || "") ? { run: runTag } : {}) }, fn);
// a paid run (an ad or a film) tags the spending it causes, so its budget can follow what was really charged (lib/spend.js runTotal)
const RUN_ID = /^[af][a-f0-9]{12}$/;
const runId = () => (als.getStore() && als.getStore().run) || null;
const withRun = (id, fn) => (RUN_ID.test(id || "") ? als.run({ ...(als.getStore() || { who: "owner" }), run: id }, fn) : fn());
const dirFor = (DATA, who = current()) => (who === "guest" ? path.join(DATA, "guest") : DATA);

// one store per space, made on first use; the proxy hands every call to the current space's store
function perSpace(make) {
  const made = {};
  const store = () => made[current()] || (made[current()] = make(current()));
  return new Proxy({}, { get: (_, k) => { const s = store(), v = s[k]; return typeof v === "function" ? v.bind(s) : v; } });
}

module.exports = { current, isGuest, run, runId, withRun, RUN_ID, dirFor, perSpace };
