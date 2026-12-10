// Characters and places for a film: labelled reference pictures kept on disk, with an approval step. Nothing here calls a provider or costs
// anything: pictures are uploaded (or made elsewhere and uploaded), looked at and approved by you. Only an approved character or place is ever
// sent to a video model. Each picture goes out under its own role (lib/references.js): a character sheet is "a character sheet, not a frame",
// a single identity picture is an identity reference, a place is an environment reference.
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFile } = require("child_process");

const VIEWS = {
  character: ["sheet", "front", "three_quarter", "side", "full_body", "expressions", "clothing"],
  location: ["wide", "medium", "detail", "angle"],
};
const MAX_BYTES = 8 * 1024 * 1024, MAX_VIEWS = 12;
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const clean = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

function create({ dir, FFMPEG = "ffmpeg" }) {
  fs.mkdirSync(dir, { recursive: true });
  const idx = path.join(dir, "index.json");
  const read = () => { try { return JSON.parse(fs.readFileSync(idx, "utf8")); } catch { return []; } };
  const write = (l) => fs.writeFileSync(idx, JSON.stringify(l, null, 1));
  const probe = (file) => new Promise((ok) => execFile(FFMPEG, ["-hide_banner", "-i", file], { windowsHide: true, timeout: 20000 }, (_e, _o, err) => { const m = String(err).match(/Video: [^\n]*?(\d{2,5})x(\d{2,5})/); ok(m ? [+m[1], +m[2]] : null); }));
  const get = (id) => read().find((x) => x.id === id) || null;

  function add({ kind, name, description = "", look = "", notes = {} }) {
    if (!VIEWS[kind]) return { error: "kind must be character or location" };
    if (!clean(name, 60)) return { error: "a name is needed" };
    if (read().filter((x) => x.kind === kind).some((x) => x.name.toLowerCase() === clean(name, 60).toLowerCase())) return { error: `${kind} "${clean(name, 60)}" already exists: add its pictures instead of making a duplicate` };
    const rec = { id: kind[0] + "-" + crypto.randomBytes(4).toString("hex"), kind, name: clean(name, 60), description: clean(description, 400), look: clean(look, 120),
      notes: Object.fromEntries(Object.entries(notes || {}).slice(0, 10).map(([k, v]) => [clean(k, 30), clean(v, 120)])), views: [], approval: "unapproved", createdAt: Date.now() };
    write([...read(), rec]);
    return { entity: rec };
  }

  async function addView(id, view, dataUrl) {
    const e = get(id); if (!e) return { error: "No such " + "character or place." };
    if (!VIEWS[e.kind].includes(view)) return { error: `a ${e.kind} picture is one of: ${VIEWS[e.kind].join(", ")}` };
    const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
    if (!m) return { error: "the picture must be a PNG, JPEG or WebP" };
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > MAX_BYTES) return { error: "the picture is over 8 MB" };
    if (e.views.length >= MAX_VIEWS && !e.views.some((v) => v.view === view)) return { error: `at most ${MAX_VIEWS} pictures each` };
    const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16), file = `${e.id}-${view}.${EXT[m[1]]}`;
    fs.writeFileSync(path.join(dir, file), buf);
    const size = await probe(path.join(dir, file));
    if (!size) { fs.rmSync(path.join(dir, file), { force: true }); return { error: "that file is not a readable picture" }; }
    const v = { view, file, hash, width: size[0], height: size[1], bytes: buf.length, addedAt: Date.now() };
    // a changed picture needs looking at again
    write(read().map((x) => (x.id === id ? { ...x, views: [...x.views.filter((o) => o.view !== view), v], approval: "unapproved" } : x)));
    return { entity: get(id) };
  }

  const approve = (id, ok = true) => { const e = get(id); if (!e) return { error: "No such character or place." }; if (ok && !e.views.length) return { error: "add at least one picture before approving" }; write(read().map((x) => (x.id === id ? { ...x, approval: ok ? "approved" : "unapproved" } : x))); return { entity: get(id) }; };
  const remove = (id) => { const e = get(id); if (!e) return false; for (const v of e.views) fs.rmSync(path.join(dir, v.file), { force: true }); write(read().filter((x) => x.id !== id)); return true; };
  const fileOf = (id, view) => { const v = (get(id)?.views || []).find((x) => x.view === view); return v ? path.join(dir, v.file) : null; };

  // the references for a shot's characters and place. Only approved ones are used; the rest come back in `held` with the reason. Never silent.
  function forShot(ids = []) {
    const refs = [], held = [], used = [];
    for (const id of [...new Set(ids)].slice(0, 8)) {
      const e = get(id);
      if (!e) { held.push({ id, reason: "no such character or place" }); continue; }
      if (e.approval !== "approved") { held.push({ id, name: e.name, reason: `${e.name} is not approved yet, so its pictures were not sent` }); continue; }
      if (!e.views.length) { held.push({ id, name: e.name, reason: `${e.name} has no pictures` }); continue; }
      used.push(e.id);
      // a character sheet first, then a front view; one place picture (the wide view first). One or two pictures each keeps the request small
      const order = e.kind === "character" ? ["sheet", "front", "three_quarter", "full_body"] : ["wide", "medium", "angle", "detail"];
      const pick = order.map((v) => e.views.find((x) => x.view === v)).filter(Boolean).slice(0, e.kind === "character" ? 1 : 1);
      for (const v of (pick.length ? pick : e.views.slice(0, 1))) refs.push({ id: `${e.id}:${v.view}`, entity: e.id, name: e.name, role: e.kind === "location" ? "environment" : v.view === "sheet" ? "character_sheet" : "character_identity", file: path.join(dir, v.file), hash: v.hash, width: v.width, height: v.height });
    }
    return { refs, held, used };
  }

  return { list: () => read(), get, add, addView, approve, remove, fileOf, forShot, VIEWS };
}
module.exports = { create, VIEWS };
