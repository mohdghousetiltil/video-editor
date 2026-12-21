// Characters and places (lib/cast-refs.js): list, add, upload pictures, approve, remove. Nothing here calls a provider or costs anything.
module.exports = ({ send, readBody, store }) => async (req, res, url) => {
  const p = url.pathname;
  if (!p.startsWith("/api/cast")) return false;
  const body = async () => { try { return (await readBody(req, 12e6)) || {}; } catch { return null; } };
  if (req.method === "GET" && p === "/api/cast") { send(res, 200, { entities: store.list(), views: store.VIEWS }); return true; }
  let m = /^\/api\/cast\/image\/([\w-]+)\/(\w+)$/.exec(p);
  if (req.method === "GET" && m) {
    const f = store.fileOf(m[1], m[2]);
    if (!f) { send(res, 404, { error: "No such picture." }); return true; }
    const ext = f.split(".").pop(); res.writeHead(200, { "Content-Type": ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg", "Cache-Control": "no-cache" });
    res.end(require("fs").readFileSync(f)); return true;
  }
  // only its own four: POST /api/cast (the character sheet) belongs to routes/story.js, and a body can be read only once
  if (req.method !== "POST" || !/^\/api\/cast\/(add|view|approve|remove)$/.test(p)) return false;
  const b = await body(); if (!b) { send(res, 400, { error: "Bad request." }); return true; }
  const out = (r) => send(res, r.error ? 400 : 200, r);
  if (p === "/api/cast/add") { out(store.add(b)); return true; }
  if (p === "/api/cast/view") { out(await store.addView(String(b.id || ""), String(b.view || ""), b.image)); return true; }
  if (p === "/api/cast/approve") { out(store.approve(String(b.id || ""), b.approved !== false)); return true; }
  if (p === "/api/cast/remove") { send(res, 200, { ok: store.remove(String(b.id || "")) }); return true; }
  return false;
};
