// What the Agent suggests the app should remember ("viral posts open with a concrete image, not a question").
// Suggestions wait for the owner's approval; only approved notes go back into the Agent's instructions.
const path = require("path");
const crypto = require("crypto");
const { persistentMap } = require("./store");

const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const idOf = (t) => "n" + crypto.createHash("sha1").update(norm(t)).digest("hex").slice(0, 12);

function createNotes(DATA, { now = Date.now } = {}) {
  const m = persistentMap(path.join(DATA, "agent", "notes.json"), { max: 300 });
  const clean = (n) => ({ ...n });
  const all = () => [...m.values()].sort((a, b) => b.t - a.t);
  return {
    // a suggestion from the Agent; the same idea twice is kept once. At most 30 wait for a decision at a time.
    add({ text, evidence = "", source = "agent" } = {}) {
      const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
      if (t.length < 12) return { ok: false, reason: "too short" };
      const id = idOf(t);
      if (m.get(id)) return { ok: false, reason: "already known", id, status: m.get(id).status };
      if (all().filter((n) => n.status === "pending").length >= 30) return { ok: false, reason: "too many suggestions are waiting for approval" };
      m.set(id, { id, text: t, evidence: String(evidence || "").replace(/\s+/g, " ").trim().slice(0, 400), source, status: "pending", t: now() });
      return { ok: true, id };
    },
    list: ({ status } = {}) => all().filter((n) => !status || n.status === status).map(clean),
    // approve | reject | delete
    decide(id, action) {
      const n = m.get(id); if (!n) return null;
      if (action === "delete") { m.delete(id); return { id, deleted: true }; }
      if (!["approve", "reject"].includes(action)) return null;
      m.set(id, { ...n, status: action === "approve" ? "approved" : "rejected", decidedAt: now() });
      return m.get(id);
    },
    // the approved notes as lines for the Agent's instructions
    approvedText(max = 12) {
      const a = all().filter((n) => n.status === "approved").slice(0, max);
      return a.length ? "Lessons the owner has approved (follow them):\n" + a.map((n) => "- " + n.text).join("\n") : "";
    },
    flush: m.flush,
  };
}
module.exports = { createNotes };
