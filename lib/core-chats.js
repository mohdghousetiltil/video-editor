// Core's chats, shared between the owner's devices. Each chat has an id and the time it last changed (u); a device sends
// what it has, the newer copy of each chat wins, and a deleted chat leaves a marker so another device can't bring it back.
const fs = require("fs");
const path = require("path");

const KEEP = 30 * 864e5, MAX_CHATS = 60, MAX_BYTES = 6 * 1024 * 1024;
const okId = (id) => typeof id === "string" && /^[\w-]{4,40}$/.test(id);

function merge(saved, sent, now = Date.now()) {
  const by = new Map();
  for (const c of [...(saved || []), ...(Array.isArray(sent) ? sent : [])]) {
    if (!c || !okId(c.id)) continue;
    const u = Math.min(now, Number(c.u) || 0);
    if (!u || now - u > KEEP) continue;
    const clean = c.del ? { id: c.id, u, del: true }
      : Array.isArray(c.msgs) && c.msgs.length ? { id: c.id, u, title: String(c.title || "Chat").slice(0, 120), msgs: c.msgs.slice(-200) } : null;
    if (!clean) continue;
    const old = by.get(c.id);
    if (!old || clean.u > old.u || (clean.u === old.u && clean.del)) by.set(c.id, clean);
  }
  const all = [...by.values()].sort((a, b) => b.u - a.u);
  return [...all.filter((c) => !c.del).slice(0, MAX_CHATS), ...all.filter((c) => c.del).slice(0, 300)];
}

function createCoreChats({ file, send, readBody, isGuest }) {
  const read = () => { try { const v = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(v) ? v : []; } catch { return []; } };
  return async function handle(req, res, url) {
    if (url.pathname !== "/api/core/chats") return false;
    if (isGuest()) return send(res, 403, { error: "Chats are only shared for the owner." }), true;
    if (req.method === "GET") return send(res, 200, { chats: read() }), true;
    if (req.method !== "POST") return send(res, 405, { error: "Not allowed" }), true;
    let b;
    try { b = await readBody(req, MAX_BYTES + 1024); } catch { return send(res, 413, { error: "These chats are too big to share." }), true; }
    let chats = merge(read(), b && b.chats);
    while (chats.length > 1 && JSON.stringify(chats).length > MAX_BYTES) chats.splice(chats.findLastIndex((c) => !c.del), 1);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(chats));
    fs.renameSync(file + ".tmp", file);
    return send(res, 200, { chats }), true;
  };
}

module.exports = { createCoreChats, merge };
