// What the Agent remembers about its owner (their channel, style, what they like, what they never want), kept between chats.
// Short plain facts, saved only when the owner told the Agent something lasting; the owner can ask it to forget any of them.
const path = require("path");
const crypto = require("crypto");
const { persistentMap } = require("./store");

const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const idOf = (t) => "m" + crypto.createHash("sha1").update(norm(t)).digest("hex").slice(0, 10);
const MAX = 25;

function createMemory(DATA, { now = Date.now } = {}) {
  const m = persistentMap(path.join(DATA, "agent", "memory.json"), { max: 100 });
  const all = () => [...m.values()].sort((a, b) => a.t - b.t);
  return {
    add(text) {
      const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 220);
      if (t.length < 8) return { ok: false, reason: "too short to be useful" };
      const id = idOf(t);
      if (m.get(id)) return { ok: false, reason: "already remembered", id };
      if (all().length >= MAX) return { ok: false, reason: `memory is full (${MAX} facts): forget one first` };
      m.set(id, { id, text: t, t: now() });
      return { ok: true, id };
    },
    list: () => all().map((x, i) => ({ n: i + 1, id: x.id, text: x.text })),
    // forget by its number in the list, its id, or words from it
    forget(which) {
      const a = all(); let hit = null;
      const k = String(which ?? "").trim();
      if (/^\d+$/.test(k)) hit = a[Number(k) - 1];
      if (!hit) hit = a.find((x) => x.id === k) || a.find((x) => k.length >= 4 && norm(x.text).includes(norm(k)));
      if (!hit) return { ok: false, reason: "nothing matches that" };
      m.delete(hit.id); return { ok: true, forgot: hit.text };
    },
    // the facts as lines for the Agent's instructions
    promptText() {
      const a = all();
      return a.length ? "WHAT YOU REMEMBER ABOUT THE OWNER (use it; do not ask for it again):\n" + a.map((x) => "- " + x.text).join("\n") : "";
    },
    flush: m.flush,
  };
}
module.exports = { createMemory, MAX };
