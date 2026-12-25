// Sizes for Poly Haven HDRIs (1k and 2k .hdr) and textures (1k diffuse + normal + roughness jpg), with categories and tags.
const fs = require('fs'), path = require('path');
(async () => {
  const out = {};
  for (const t of ['hdris', 'textures']) {
    const all = await (await fetch('https://api.polyhaven.com/assets?t=' + t)).json(), ids = Object.keys(all), res = [], q = ids.slice();
    await Promise.all(Array.from({ length: 8 }, async () => { while (q.length) { const id = q.shift(); try {
      const f = await (await fetch('https://api.polyhaven.com/files/' + id)).json();
      if (t === 'hdris') res.push({ id, cats: all[id].categories, tags: all[id].tags, k1: f.hdri['1k'].hdr, k2: f.hdri['2k'].hdr });
      else { const pick = (k) => f[k] && f[k]['1k'] && f[k]['1k'].jpg; const maps = { diff: pick('Diffuse'), nor: pick('nor_gl'), rough: pick('Rough') }; res.push({ id, cats: all[id].categories, tags: all[id].tags, maps, size: Object.values(maps).reduce((a, m) => a + (m ? m.size : 0), 0) }); }
    } catch (e) {} } }));
    out[t] = res;
    if (t === 'hdris') console.log('hdris', res.length, '1k MB', (res.reduce((a, r) => a + r.k1.size, 0) / 1e6).toFixed(0), '2k MB', (res.reduce((a, r) => a + r.k2.size, 0) / 1e6).toFixed(0));
    else console.log('textures', res.length, '1k MB', (res.reduce((a, r) => a + r.size, 0) / 1e6).toFixed(0));
  }
  fs.writeFileSync(path.join(__dirname, 'ph-hdri-tex.json'), JSON.stringify(out));
})();
