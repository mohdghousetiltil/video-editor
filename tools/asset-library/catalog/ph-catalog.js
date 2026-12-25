// Builds a catalogue of every Poly Haven model with its 1k glTF download size, categories and tags.
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, 'ph-models.json');
(async () => {
  const all = await (await fetch('https://api.polyhaven.com/assets?t=models')).json();
  const ids = Object.keys(all), res = [];
  let i = 0;
  async function one(id) {
    const f = await (await fetch('https://api.polyhaven.com/files/' + id)).json();
    const g = f.gltf && (f.gltf['1k'] || f.gltf['2k']); if (!g) return;
    const gl = g.gltf; let s = gl.size; const files = [{ url: gl.url, path: id + '.gltf' }];
    for (const [p, v] of Object.entries(gl.include || {})) { s += v.size; files.push({ url: v.url, path: p }); }
    res.push({ id, name: all[id].name, cats: all[id].categories, tags: all[id].tags, size: s, files });
  }
  const q = ids.slice(); await Promise.all(Array.from({ length: 8 }, async () => { while (q.length) { const id = q.shift(); try { await one(id); } catch (e) {} i++; } }));
  fs.writeFileSync(out, JSON.stringify(res));
  const tot = res.reduce((a, r) => a + r.size, 0), small = res.filter((r) => r.size < 30e6);
  console.log('models', res.length, 'total MB', (tot / 1e6).toFixed(0), '| under 30MB:', small.length, (small.reduce((a, r) => a + r.size, 0) / 1e6).toFixed(0), 'MB');
  const cats = {}; for (const r of small) for (const c of r.cats) cats[c] = (cats[c] || 0) + 1; console.log(JSON.stringify(cats));
})();
