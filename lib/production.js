// The production record (Nova Film Director blueprint, Phase 1): one record per production, film or ad, that says where it
// stands, what was decided, by whom and on which version, and what the money looks like. It is the foundation every later
// phase hangs on; it makes nothing and calls no AI.
//
//   stages      brief -> concept -> script -> plan -> assets -> production -> post -> qc -> delivery -> learning
//   approvals   three, as the owner chose: A "concept", B "plan" (plan and budget), C "final" (final cut). Publishing is
//               a fourth, separate permission ("publish") and is never implied by the other three.
//   gates       script needs A; assets and production need B; delivery needs C; publishing needs C and its own "publish".
//   versions    every artefact (brief, treatment, script, storyboard, plan, bible, cut) is versioned and remembers which
//               versions it was made from, so a change marks exactly its dependants stale, and an approval of something that
//               has since gone stale no longer counts.
//   money       the budget is fixed at approval B (estimate plus a contingency, 15% unless set). Every paid step reserves
//               first and is refused past the total; a settled step is spent, a failed paid step is counted apart. The model
//               never decides this: this code does.
//   events      append-only: every approval, artefact, stage, reservation, spend, hold and note, with its time.
//   resume      the last stage that finished, so a restart carries on from there instead of starting again.
// Files are the working store (the owner's decision A): lib/store.js keeps the records in data/productions.json.

const crypto = require("crypto");

const STAGES = ["brief", "concept", "script", "plan", "assets", "production", "post", "qc", "delivery", "learning"];
const MILESTONES = { concept: "A", plan: "B", final: "C" };
const PERMISSIONS = [...Object.keys(MILESTONES), "publish"];
// what each artefact is made from: a new version of a parent makes the child stale
const DEPENDS = { brief: [], treatment: ["brief"], script: ["treatment"], storyboard: ["script"], plan: ["storyboard"], bible: ["treatment"], cut: ["plan"] };
const ARTEFACTS = Object.keys(DEPENDS);
// what each approval is an approval of
const COVERS = { concept: ["brief", "treatment"], plan: ["script", "storyboard", "plan"], final: ["cut"], publish: ["cut"] };
// the approval a stage needs before it may start
const GATE = { script: "concept", plan: "concept", assets: "plan", production: "plan", post: "plan", qc: "plan", delivery: "final", learning: "final" };
const CONTINGENCY = 0.15;
const MAX_EVENTS = 2000;

const now = () => Date.now();
const round = (x) => Math.round(x * 1e6) / 1e6;
const err = (msg, status = 409) => Object.assign(new Error(msg), { status });
const event = (rec, type, data = {}) => {
  rec.events.push({ at: now(), type, ...data });
  if (rec.events.length > MAX_EVENTS) rec.events.splice(0, rec.events.length - MAX_EVENTS);
  rec.updatedAt = now();
};

/** A new production record. kind: "film" or "ad"; ref: the run it belongs to (an ad job id, a film job id). */
function create({ id, kind = "film", title = "", who = "owner", ref = null, at = now() } = {}) {
  const rec = {
    id: id || "p" + crypto.randomBytes(6).toString("hex"), kind: kind === "ad" ? "ad" : "film", title: String(title).slice(0, 160), who, ref,
    stage: "brief", lastGood: null, status: "open", createdAt: at, updatedAt: at,
    artefacts: {}, approvals: [], budget: null, reservations: [], holds: [], events: [],
  };
  event(rec, "created", { kind: rec.kind });
  return rec;
}

const current = (rec, name) => { const a = rec.artefacts[name]; return a && a.versions.length ? a.versions[a.versions.length - 1] : null; };

/** Adds a new version of an artefact. It remembers the current version of everything it is made from. Returns the version. */
function putArtefact(rec, name, content, { by = "nova", note = "" } = {}) {
  if (!ARTEFACTS.includes(name)) throw err("Unknown artefact: " + name, 400);
  const from = {};
  for (const p of DEPENDS[name]) { const c = current(rec, p); if (c) from[p] = c.v; }
  const a = rec.artefacts[name] || (rec.artefacts[name] = { versions: [] });
  const v = { v: a.versions.length + 1, at: now(), by, from, content, ...(note ? { note: String(note).slice(0, 200) } : {}) };
  a.versions.push(v);
  event(rec, "artefact", { name, v: v.v, by });
  const stale = staleOf(rec).filter((s) => s !== name);
  if (stale.length) event(rec, "stale", { because: name, artefacts: stale });
  return v;
}

/** The artefacts made from an older version of something than the one there is now (directly or further down). */
function staleOf(rec) {
  const out = [];
  const isStale = (name, seen = new Set()) => {
    if (seen.has(name)) return false; seen.add(name);
    const c = current(rec, name); if (!c) return false;
    return DEPENDS[name].some((p) => { const pc = current(rec, p); return (pc && c.from[p] !== pc.v) || isStale(p, seen); });
  };
  for (const name of ARTEFACTS) if (isStale(name)) out.push(name);
  return out;
}

/** The versions an approval would cover right now, or why it can't be given. */
function coverage(rec, milestone) {
  const need = COVERS[milestone];
  if (!need) throw err("Unknown approval: " + milestone, 400);
  const versions = {}, missing = [];
  // an approval covers what exists of its artefacts; at least one must exist (an ad has no storyboard of its own yet)
  for (const n of need) { const c = current(rec, n); if (c) versions[n] = c.v; else missing.push(n); }
  if (!Object.keys(versions).length) return { ok: false, why: `There is nothing to approve yet for ${milestone} (${need.join(", ")}).` };
  const stale = staleOf(rec).filter((s) => need.includes(s));
  if (stale.length) return { ok: false, why: `These changed underneath and need redoing first: ${stale.join(", ")}.` };
  return { ok: true, versions, missing };
}

/** Records the owner's answer at a milestone. decision "approved" or "changes". by: who answered (never Nova for these). */
function approve(rec, milestone, { by, decision = "approved", note = "", via = "card" } = {}) {
  if (!PERMISSIONS.includes(milestone)) throw err("Unknown approval: " + milestone, 400);
  if (!by || by === "nova") throw err("Only the owner can give this approval.", 403);
  if (milestone === "publish" && !isApproved(rec, "final")) throw err("Publishing needs the final cut approved first.");
  const cov = coverage(rec, milestone);
  if (decision === "approved" && !cov.ok) throw err(cov.why);
  const a = { milestone, decision: decision === "approved" ? "approved" : "changes", by, via, at: now(), versions: cov.ok ? cov.versions : {}, ...(note ? { note: String(note).slice(0, 500) } : {}) };
  rec.approvals.push(a);
  event(rec, "approval", { milestone, decision: a.decision, by, versions: a.versions });
  return a;
}

/** True when the latest answer at this milestone is "approved" and nothing it covered has changed since. */
function isApproved(rec, milestone) {
  const last = [...rec.approvals].reverse().find((a) => a.milestone === milestone);
  if (!last || last.decision !== "approved") return false;
  return Object.entries(last.versions).every(([n, v]) => { const c = current(rec, n); return c && c.v === v; }) && !staleOf(rec).some((s) => (COVERS[milestone] || []).includes(s));
}

/** May the production enter this stage now? */
function canEnter(rec, stage) {
  if (!STAGES.includes(stage)) return { ok: false, why: "Unknown stage: " + stage };
  if (rec.holds.some((h) => !h.released) && ["delivery", "learning"].includes(stage)) return { ok: false, why: "A critical fault holds this production: " + rec.holds.find((h) => !h.released).reason };
  const gate = GATE[stage];
  if (gate && !isApproved(rec, gate)) return { ok: false, why: `This needs approval ${MILESTONES[gate]} (${gate === "plan" ? "plan and budget" : gate === "final" ? "final cut" : "concept"}) first.`, needs: gate };
  return { ok: true };
}

/** Moves to a stage; the one it leaves counts as the last good one. */
function advance(rec, stage) {
  const c = canEnter(rec, stage);
  if (!c.ok) throw Object.assign(err(c.why), { needs: c.needs });
  if (rec.stage !== stage) { rec.lastGood = rec.stage; rec.stage = stage; event(rec, "stage", { stage, from: rec.lastGood }); }
  return rec;
}

/** Where to carry on after a restart: the stage it was in, the last one that finished, and anything holding it. */
function resumePoint(rec) {
  const open = rec.reservations.filter((r) => r.state === "held");
  return { stage: rec.stage, lastGood: rec.lastGood, openReservations: open.length, held: rec.holds.some((h) => !h.released), stale: staleOf(rec) };
}

// ---- money (USD inside, as the spend log keeps it; the card turns it into credits) ----

/** Fixes the budget. Only with approval B in place: the estimate plus a contingency (15% unless given). */
function setBudget(rec, { estimateUsd, contingency = CONTINGENCY, capUsd = null } = {}) {
  if (!isApproved(rec, "plan")) throw err("The budget is fixed with approval B (plan and budget).");
  const est = Number(estimateUsd);
  if (!(est >= 0)) throw err("The budget needs an estimate.", 400);
  const c = Math.max(0, Math.min(1, Number(contingency)));
  let total = round(est * (1 + c));
  if (capUsd != null && Number(capUsd) >= 0) total = Math.min(total, round(Number(capUsd))); // never past the owner's own budget
  rec.budget = { estimateUsd: round(est), contingency: c, totalUsd: total, at: now() };
  event(rec, "budget", { estimateUsd: rec.budget.estimateUsd, totalUsd: total });
  return rec.budget;
}

const sum = (rec, state, key = "usd") => round(rec.reservations.filter((r) => state.includes(r.state)).reduce((a, r) => a + (Number(r[key]) || 0), 0));

/** Holds money for one paid step before it is sent. Refused when it would pass the approved total, or before there is one. */
function reserve(rec, usd, what, { id } = {}) {
  if (!rec.budget) throw err("Nothing can be paid before the budget is approved (approval B).");
  const amount = round(Number(usd));
  if (!(amount >= 0)) throw err("A paid step needs its price first.", 400);
  if (id) { const old = rec.reservations.find((r) => r.id === id); if (old) return old; } // the same step twice holds once
  const used = round(sum(rec, ["held"]) + sum(rec, ["spent", "failed"], "actualUsd"));
  if (used + amount > rec.budget.totalUsd + 1e-9) {
    event(rec, "refused", { what: String(what).slice(0, 120), usd: amount, used });
    throw err(`${what} would take this production past its approved budget. Nova needs your OK for more.`, 402);
  }
  const r = { id: id || "r" + crypto.randomBytes(5).toString("hex"), what: String(what).slice(0, 120), usd: amount, state: "held", at: now() };
  rec.reservations.push(r);
  event(rec, "reserve", { id: r.id, what: r.what, usd: amount });
  return r;
}

/** Closes a reservation with what was really charged. ok false: paid but the result failed (counted apart). */
function settle(rec, id, actualUsd, { ok = true, note = "" } = {}) {
  const r = rec.reservations.find((x) => x.id === id);
  if (!r) throw err("No such reservation.", 404);
  if (r.state !== "held") return r; // settled once
  r.actualUsd = round(Math.max(0, Number(actualUsd) || 0)); r.state = ok ? "spent" : "failed"; r.settledAt = now();
  if (note) r.note = String(note).slice(0, 200);
  event(rec, ok ? "spent" : "failed_paid", { id, usd: r.actualUsd });
  return r;
}

/** Gives back a reservation for a step that was never sent. */
function release(rec, id) {
  const r = rec.reservations.find((x) => x.id === id);
  if (r && r.state === "held") { r.state = "released"; event(rec, "release", { id }); }
  return r || null;
}

/** The budget card: estimate, contingency, total, held, spent, failed-but-paid, left. credits(usd) turns USD into credits. */
function budgetCard(rec, credits = (u) => Math.round(u * 100)) {
  const b = rec.budget;
  const held = sum(rec, ["held"]), spent = sum(rec, ["spent"], "actualUsd"), failed = sum(rec, ["failed"], "actualUsd");
  const c = (u) => credits(u);
  if (!b) return { approved: false, held: c(held), spent: c(spent), failedPaid: c(failed) };
  return {
    approved: true, estimate: c(b.estimateUsd), contingency: c(round(b.totalUsd - b.estimateUsd)), total: c(b.totalUsd),
    held: c(held), spent: c(spent), failedPaid: c(failed), left: c(Math.max(0, round(b.totalUsd - held - spent - failed))),
  };
}

// ---- holds (a critical fault stops delivery until the owner releases it after watching) ----

function hold(rec, reason) { const h = { id: "h" + crypto.randomBytes(4).toString("hex"), reason: String(reason).slice(0, 300), at: now(), released: false }; rec.holds.push(h); event(rec, "hold", { reason: h.reason }); return h; }
function releaseHold(rec, id, { by } = {}) {
  if (!by || by === "nova") throw err("Only the owner can release a hold.", 403);
  const h = rec.holds.find((x) => x.id === id); if (!h) throw err("No such hold.", 404);
  h.released = true; h.by = by; h.releasedAt = now(); event(rec, "hold_released", { id, by }); return h;
}

/** A note in the record's event list (a run's own step, a choice made automatically). */
function note(rec, type, data = {}) { event(rec, String(type).slice(0, 40), data); return rec; }
/** The production ended: done, failed or stopped, with what it spent as the run counted it. */
function finish(rec, status, { spentUsd = null, note: why = "" } = {}) {
  rec.status = ["done", "failed", "stopped"].includes(status) ? status : "failed";
  event(rec, "finished", { status: rec.status, ...(spentUsd != null ? { spentUsd: round(Number(spentUsd) || 0) } : {}), ...(why ? { note: String(why).slice(0, 300) } : {}) });
  return rec;
}

/** Nova's plain-words status of one production (no ids or model names). */
function statusLine(rec, credits) {
  const card = budgetCard(rec, credits);
  const waiting = ["concept", "plan", "final"].find((m) => { const g = Object.entries(GATE).find(([, v]) => v === m); return !isApproved(rec, m) && g && STAGES.indexOf(rec.stage) >= STAGES.indexOf(m === "concept" ? "concept" : m === "plan" ? "plan" : "qc"); });
  const parts = [`"${rec.title || "Untitled"}" is at ${rec.stage}${rec.status !== "open" ? ` (${rec.status})` : ""}.`];
  if (waiting) parts.push(`It is waiting for your approval ${MILESTONES[waiting]} (${waiting === "plan" ? "plan and budget" : waiting === "final" ? "final cut" : "concept"}).`);
  const st = staleOf(rec); if (st.length) parts.push(`Changed underneath and to redo: ${st.join(", ")}.`);
  if (card.approved) parts.push(`${card.spent} of ${card.total} credits spent${card.failedPaid ? `, ${card.failedPaid} on attempts that failed` : ""}, ${card.left} left.`);
  const h = rec.holds.find((x) => !x.released); if (h) parts.push(`Held: ${h.reason}`);
  return parts.join(" ");
}

/** The record store: records in one JSON file, the latest first. */
function createStore({ file, max = 300 } = {}) {
  const { persistentMap } = require("./store");
  const m = persistentMap(file, { max });
  const api = {
    open(opts) { const found = opts.ref ? [...m.values()].find((r) => r.ref === opts.ref) : null; if (found) return found; const r = create(opts); m.set(r.id, r); return r; },
    get: (id) => m.get(id) || null,
    byRef: (ref) => [...m.values()].find((r) => r.ref === ref) || null,
    list: (who) => [...m.values()].filter((r) => !who || r.who === who).sort((a, b) => b.updatedAt - a.updatedAt),
    save: (rec) => { m.set(rec.id, rec); return rec; },
    /** change(id, fn): runs fn(rec) and saves; a failure inside fn still saves the events it added (a refusal is kept). */
    change(idOrRef, fn) {
      const rec = m.get(idOrRef) || api.byRef(idOrRef); if (!rec) return null;
      try { return fn(rec); } finally { m.set(rec.id, rec); }
    },
    flush: () => m.flush(),
  };
  return api;
}

module.exports = {
  STAGES, MILESTONES, PERMISSIONS, DEPENDS, ARTEFACTS, COVERS, GATE, CONTINGENCY,
  create, putArtefact, staleOf, coverage, approve, isApproved, canEnter, advance, resumePoint,
  setBudget, reserve, settle, release, budgetCard, hold, releaseHold, statusLine, createStore, current, note, finish,
};
