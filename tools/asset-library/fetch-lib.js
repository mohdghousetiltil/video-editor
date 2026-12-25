// Resumable downloader for the CC0 story library. Usage: node fetch-lib.js <libDir> <catalogDir>
// Poly Haven: all models (1k glTF), all HDRIs (2k), all textures (1k diffuse/normal/rough).
// Grab3D: every model GLB (light version when the full one is over 25 MB), plus rigged GLB for characters/animals/creatures.
const fs = require('fs'), path = require('path');
const LIB = process.argv[2], CAT = process.argv[3], MAX = 15 * 1048576, CAP = Number(process.argv[4] || 17e9);
const jobs = [];
const ph = JSON.parse(fs.readFileSync(path.join(CAT, 'ph-models.json')));
for (const m of ph) if (m.size < 30e6) for (const f of m.files) jobs.push({ url: f.url, out: path.join(LIB, 'polyhaven/models', m.id, f.path) });
const ht = JSON.parse(fs.readFileSync(path.join(CAT, 'ph-hdri-tex.json')));
for (const h of ht.hdris) jobs.push({ url: h.k1.url, out: path.join(LIB, 'polyhaven/hdris', h.id + '.hdr') });
for (const t of ht.textures) for (const [k, m] of Object.entries(t.maps)) if (m) jobs.push({ url: m.url, out: path.join(LIB, 'polyhaven/textures', t.id, k + '.jpg') });
const g3 = JSON.parse(fs.readFileSync(path.join(CAT, 'g3d-models.json')));
for (const m of g3) {
  if (!m.glb) continue;
  const name = m.glb > MAX && m.files.glb_light ? m.files.glb_light : m.files.glb;
  jobs.push({ url: `https://grab3d.com/dl/${m.slug}/${name}`, out: path.join(LIB, 'grab3d', m.cat, m.slug + '.glb') });
  if (['characters', 'animals', 'creatures'].includes(m.cat)) jobs.push({ url: `https://grab3d.com/dl/${m.slug}-rigged/${m.slug}-rigged.glb`, out: path.join(LIB, 'grab3d', m.cat, m.slug + '-rigged.glb'), optional: true });
}
let done = 0, skipped = 0, failed = 0, bytes = 0; const t0 = Date.now(), fails = [];
function libSize(d){let t=0;if(!fs.existsSync(d))return 0;for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);t+=e.isDirectory()?libSize(p):fs.statSync(p).size;}return t;}
let capHit=0; const base = libSize(LIB);
async function get(j) {
  if (base + bytes > CAP) { capHit++; return; }
  if (fs.existsSync(j.out) && fs.statSync(j.out).size > 0) { skipped++; return; }
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(j.url);
      if (r.status === 404 && j.optional) return;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      fs.mkdirSync(path.dirname(j.out), { recursive: true });
      fs.writeFileSync(j.out + '.part', buf); fs.renameSync(j.out + '.part', j.out);
      bytes += buf.length; done++; return;
    } catch (e) { if (a === 2) { failed++; fails.push(j.url + ' ' + e.message); } else await new Promise((s) => setTimeout(s, 2000)); }
  }
}
(async () => {
  console.log('jobs', jobs.length);
  const q = jobs.slice(); let n = 0;
  const tick = setInterval(() => console.log(`${n}/${jobs.length} new ${done} skip ${skipped} fail ${failed} ${(bytes / 1e9).toFixed(2)} GB ${((Date.now() - t0) / 60000).toFixed(1)} min`), 60000);
  await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { await get(q.shift()); n++; } }));
  clearInterval(tick);
  fs.writeFileSync(path.join(LIB, 'download-failures.txt'), fails.join('\n'));
  console.log('cap skipped', capHit); console.log('DONE', `new ${done} skip ${skipped} fail ${failed} ${(bytes / 1e9).toFixed(2)} GB`);
})();
