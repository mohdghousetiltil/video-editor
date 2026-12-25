// Builds library/index.json: one searchable entry per downloaded asset, only for files that exist on disk.
const fs = require('fs'), path = require('path');
const LIB = process.argv[2], CAT = process.argv[3], out = [];
const ex = (p) => fs.existsSync(path.join(LIB, p));
const rel = (...a) => a.join('/');
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w.length > 2);
// Poly Haven models
for (const m of JSON.parse(fs.readFileSync(path.join(CAT, 'ph-models.json')))) {
  const glb = rel('polyhaven/models', m.id + '.glb'), p = ex(glb) ? glb : rel('polyhaven/models', m.id, m.id + '.gltf'); if (!ex(p)) continue;
  out.push({ id: 'ph:' + m.id, src: 'polyhaven', kind: 'model', name: m.name, cats: m.cats, tags: m.tags, file: p, mb: +(m.size / 1e6).toFixed(1), style: 'realistic scan' });
}
const ht = JSON.parse(fs.readFileSync(path.join(CAT, 'ph-hdri-tex.json')));
for (const h of ht.hdris) { const p = rel('polyhaven/hdris', h.id + '.hdr'); if (ex(p)) out.push({ id: 'ph:' + h.id, src: 'polyhaven', kind: 'sky', name: h.id.replace(/_/g, ' '), cats: h.cats, tags: h.tags, file: p }); }
for (const t of ht.textures) { const d = rel('polyhaven/textures', t.id); if (!ex(d)) continue; const maps = {}; for (const k of ['diff', 'nor', 'rough']) if (ex(rel(d, k + '.jpg'))) maps[k] = rel(d, k + '.jpg'); out.push({ id: 'ph:' + t.id, src: 'polyhaven', kind: 'surface', name: t.id.replace(/_/g, ' '), cats: t.cats, tags: t.tags, maps }); }
// Grab3D
for (const m of JSON.parse(fs.readFileSync(path.join(CAT, 'g3d-models.json')))) {
  const p = rel('grab3d', m.cat, m.slug + '.glb'); if (!ex(p)) continue;
  const rig = rel('grab3d', m.cat, m.slug + '-rigged.glb');
  out.push({ id: 'g3:' + m.slug, src: 'grab3d', kind: 'model', name: m.slug.replace(/-/g, ' '), cats: [m.cat, m.set].filter(Boolean), tags: [...new Set(words(m.slug + ' ' + (m.set || '') + ' ' + (m.size || '')))], file: p, rigged: ex(rig) ? rig : undefined, realSize: m.size, notes: m.notes, tris: m.tris, mb: +(fs.statSync(path.join(LIB, p)).size / 1e6).toFixed(1), style: /cozy/i.test(m.set || '') ? 'cozy stylised' : 'detailed' });
}
// ambientCG
const acgDir = path.join(LIB, 'ambientcg');
if (fs.existsSync(acgDir)) {
  const rows = JSON.parse(fs.readFileSync(path.join(CAT, 'acg.json'))), byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  for (const type of fs.readdirSync(acgDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name))
    for (const id of fs.readdirSync(path.join(acgDir, type))) {
      const files = fs.readdirSync(path.join(acgDir, type, id)), f = (re) => { const x = files.find((n) => re.test(n)); return x ? rel('ambientcg', type, id, x) : undefined; };
      const r = byId[id] || {};
      if (type === '3dmodel') out.push({ id: 'acg:' + id, src: 'ambientcg', kind: 'model', name: id, tags: r.tags, file: f(/\.(glb|gltf|obj|fbx)$/i) });
      else out.push({ id: 'acg:' + id, src: 'ambientcg', kind: 'surface', name: id.replace(/\d+[A-Z]?$/, ''), cats: [type], tags: r.tags, maps: { diff: f(/_Color\./i), nor: f(/_NormalGL\./i), rough: f(/_Roughness\./i), metal: f(/_Metalness\./i), alpha: f(/_Opacity\./i) } });
    }
}
// real size in metres [x, y, z] and animation clips, from measure.js (the animated file's clips when there is one)
const MEAS = path.join(__dirname, 'measure.json');
if (fs.existsSync(MEAS)) { const m = JSON.parse(fs.readFileSync(MEAS, 'utf8')); for (const e of out) { if (e.kind !== 'model') continue; const a = m[e.file], r = e.rigged && m[e.rigged]; if (a) { e.dims = a.dims; if (a.run) e.run = a.run; } if (r && r.clips.length) e.clips = r.clips; else if (a && a.clips.length) e.clips = a.clips; } }
fs.writeFileSync(path.join(LIB, 'index.json'), JSON.stringify(out));
const c = {}; for (const e of out) c[e.src + ' ' + e.kind] = (c[e.src + ' ' + e.kind] || 0) + 1;
console.log(out.length, 'entries', c, 'index', (fs.statSync(path.join(LIB, 'index.json')).size / 1e6).toFixed(1), 'MB');
