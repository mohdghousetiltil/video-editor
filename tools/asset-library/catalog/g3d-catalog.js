// Catalogue of every Grab3D model: category, slug, GLB size, rigged/animation info, notes. Polite: 6 requests at a time.
const fs = require('fs'), path = require('path');
(async () => {
  const xml = await (await fetch('https://grab3d.com/sitemap-models-0.xml')).text();
  const urls = [...xml.matchAll(/<loc>(https:\/\/grab3d\.com\/models\/([^/]+)\/([^/]+)\/)<\/loc>/g)].map((m) => ({ url: m[1], cat: m[2], slug: m[3] }));
  console.log('sitemap models', urls.length);
  const res = [], q = urls.slice(); let n = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (q.length) {
      const u = q.shift();
      try { const m = await (await fetch(`https://grab3d.com/dl/${u.slug}/manifest.json`)).json();
        res.push({ ...u, glb: m.files && m.files.glb ? m.files.glb.bytes : null, rig: Object.keys(m.files || {}).filter((k) => /rig|anim/i.test(k + (m.files[k].name || ''))), files: Object.fromEntries(Object.entries(m.files || {}).map(([k, v]) => [k, v.name])), tris: m.triangles, set: m.extras && m.extras.set, size: m.extras && m.extras.real_size, notes: m.extras && m.extras.notes, clips: m.extras && (m.extras.animations || m.extras.clips) });
      } catch (e) { res.push({ ...u, err: String(e) }); }
      if (++n % 500 === 0) console.log(n);
    }
  }));
  fs.writeFileSync(path.join(__dirname, 'g3d-models.json'), JSON.stringify(res));
  const ok = res.filter((r) => r.glb), cats = {};
  for (const r of ok) { cats[r.cat] = cats[r.cat] || [0, 0]; cats[r.cat][0]++; cats[r.cat][1] += r.glb; }
  console.log('ok', ok.length, 'GLB total MB', (ok.reduce((a, r) => a + r.glb, 0) / 1e6).toFixed(0), 'rigged', ok.filter((r) => r.rig.length).length);
  for (const [c, [k, b]] of Object.entries(cats).sort((a, b) => b[1][0] - a[1][0])) console.log(c.padEnd(24), String(k).padStart(5), (b / 1e6).toFixed(0).padStart(6), 'MB');
  const sample = ok.find((r) => r.rig.length); console.log('rig sample', JSON.stringify(sample));
})();
