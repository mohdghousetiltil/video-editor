// Measures every GLB model in the library: its real size in metres (whole scene, node transforms applied) and its animation clip names.
// Writes measure.json next to this script: { "<file>": { dims: [x, y, z], clips: [...] } }. Only reads each file's JSON chunk. Usage: node measure.js <libDir>
const fs = require('fs'), path = require('path');
const LIB = process.argv[2], OUT = path.join(__dirname, 'measure.json');
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.glb$/i.test(e.name)) files.push(p); } })(LIB);
const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const trs = (n) => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
};
const out = {}; let bad = 0; const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
for (const f of files) {
  try {
    const fd = fs.openSync(f, 'r'), head = Buffer.alloc(20); fs.readSync(fd, head, 0, 20, 0);
    const jl = head.readUInt32LE(12), jb = Buffer.alloc(jl); fs.readSync(fd, jb, 0, jl, 20); fs.closeSync(fd);
    const g = JSON.parse(jb.toString('utf8')), mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], parts = [];
    const visit = (i, m) => {
      const n = g.nodes[i], w = mul(m, trs(n));
      const at = n.skin != null ? I : w; // a skinned mesh ignores its node's transform (glTF rule): its vertices are already in place
      if (n.mesh != null) for (const p of g.meshes[n.mesh].primitives) {
        const a = g.accessors[p.attributes.POSITION]; if (!a || !a.min) continue;
        const pn = [Infinity, Infinity, Infinity], px = [-Infinity, -Infinity, -Infinity]; parts.push([pn, px]);
        for (let c = 0; c < 8; c++) { const v = [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]];
          for (let k = 0; k < 3; k++) { const t = at[k] * v[0] + at[4 + k] * v[1] + at[8 + k] * v[2] + at[12 + k]; mn[k] = Math.min(mn[k], t); mx[k] = Math.max(mx[k], t); pn[k] = Math.min(pn[k], t); px[k] = Math.max(px[k], t); } }
      }
      for (const c of n.children || []) visit(c, w);
    };
    for (const r of (g.scenes && g.scenes[g.scene || 0] || {}).nodes || []) visit(r, I);
    if (!isFinite(mn[0])) { bad++; continue; }
    // which way a road, track or path piece runs (in the file's own axes): its asphalt, rails or kerbs span the whole piece along that axis but not across it
    const span = (p, k) => p[1][k] - p[0][k] >= 0.95 * (mx[k] - mn[k]); let onlyX = 0, onlyZ = 0;
    for (const p of parts) { const sx = span(p, 0), sz = span(p, 2); if (sx && !sz) onlyX++; else if (sz && !sx) onlyZ++; }
    const run = onlyX && !onlyZ ? 'x' : onlyZ && !onlyX ? 'z' : undefined;
    out[path.relative(LIB, f).split(path.sep).join('/')] = { dims: mx.map((v, k) => +(v - mn[k]).toFixed(2)), clips: (g.animations || []).map((a) => a.name).filter(Boolean), ...(run ? { run } : {}) };
  } catch (e) { bad++; }
}
fs.writeFileSync(OUT, JSON.stringify(out));
console.log('measured', Object.keys(out).length, 'of', files.length, 'failed', bad);
