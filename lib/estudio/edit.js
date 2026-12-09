// Editing a manifest: small named operations, each returning a NEW normalised manifest (or the reasons it was refused).
// The Studio's buttons, a person editing JSON and the Director's "change scene 3" all go through this, so every edit is validated the same way.
const manifestLib = require("./manifest");

const clone = (x) => JSON.parse(JSON.stringify(x));
const find = (m, id) => m.scenes.findIndex((s) => s.id === id);

function apply(manifest, op) {
  const m = clone(manifest), bad = (msg) => ({ ok: false, manifest, errors: [msg] });
  const o = op || {};
  switch (o.op) {
    case "setScene": { const i = find(m, o.id); if (i < 0) return bad(`No scene "${o.id}".`); const s = m.scenes[i];
      if (o.data) s.data = { ...s.data, ...o.data };
      for (const k of ["dur", "narration"]) if (o[k] !== undefined) s[k] = o[k];
      break; }
    case "replaceScene": { const i = find(m, o.id); if (i < 0) return bad(`No scene "${o.id}".`); m.scenes[i] = { ...o.scene, id: o.id }; break; }
    case "addScene": { const at = Number.isInteger(o.at) ? Math.max(0, Math.min(m.scenes.length, o.at)) : m.scenes.length; const id = o.scene && o.scene.id && find(m, o.scene.id) < 0 ? o.scene.id : "s" + (Date.now() % 1e6) + m.scenes.length; m.scenes.splice(at, 0, { ...o.scene, id }); break; }
    case "removeScene": { const i = find(m, o.id); if (i < 0) return bad(`No scene "${o.id}".`); m.scenes.splice(i, 1); break; }
    case "moveScene": { const i = find(m, o.id); if (i < 0) return bad(`No scene "${o.id}".`); const [s] = m.scenes.splice(i, 1); m.scenes.splice(Math.max(0, Math.min(m.scenes.length, o.to)), 0, s); break; }
    case "duplicateScene": { const i = find(m, o.id); if (i < 0) return bad(`No scene "${o.id}".`); m.scenes.splice(i + 1, 0, { ...clone(m.scenes[i]), id: m.scenes[i].id + "-copy" + m.scenes.length }); break; }
    case "setFilm": for (const k of ["title", "aspect", "theme", "seed"]) if (o[k] !== undefined) m[k] = o[k]; break;
    default: return bad(`Unknown edit "${o.op}".`);
  }
  const n = manifestLib.normalise(m);
  const ids = new Set(); n.manifest.scenes.forEach((s, i) => { while (ids.has(s.id)) s.id = s.id + "-" + (i + 1); ids.add(s.id); });
  return n.ok ? n : { ok: false, manifest, errors: n.errors };
}
// several edits, all or nothing
function applyAll(manifest, ops) {
  let m = manifest;
  for (const op of ops || []) { const r = apply(m, op); if (!r.ok) return { ok: false, manifest, errors: r.errors, failedAt: op }; m = r.manifest; }
  return { ok: true, manifest: m, errors: [] };
}
// which scenes would have to be drawn again if `next` replaced `prev` (the rest come from the cache)
function changed(prev, next) {
  const was = new Set(prev.scenes.map((s) => manifestLib.sceneHash(prev, s)));
  return next.scenes.filter((s) => !was.has(manifestLib.sceneHash(next, s))).map((s) => s.id);
}
module.exports = { apply, applyAll, changed };
