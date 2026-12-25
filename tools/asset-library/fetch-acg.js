// ambientCG CC0: all 3D models, then the most popular materials/decals/atlases at 1K until the cap. Zips extracted with Windows tar. Usage: node fetch-acg.js <outDir> <catalog acg.json> <capBytes>
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const OUT = process.argv[2], rows = JSON.parse(fs.readFileSync(process.argv[3])), CAP = Number(process.argv[4] || 2.5e9);
const order = [...rows.filter((r) => r.type === '3DModel'), ...rows.filter((r) => ['Material', 'Decal', 'Atlas', 'Terrain', 'PlainTexture'].includes(r.type))];
let bytes = 0, n = 0, fails = [];
(async () => {
  const q = order.slice();
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (q.length && bytes < CAP) {
      const r = q.shift(), dir = path.join(OUT, r.type.toLowerCase(), r.id);
      if (fs.existsSync(dir)) continue;
      try {
        const res = await fetch(r.dl.downloadLink); if (!res.ok) throw new Error('HTTP ' + res.status);
        const b = Buffer.from(await res.arrayBuffer()); const zip = dir + '.zip';
        fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(zip, b);
        execFileSync('C:/Windows/System32/tar.exe', ['-xf', zip, '-C', dir]); fs.unlinkSync(zip);
        for (const f of fs.readdirSync(dir)) if (/\.(usda|usdc|mtlx|tres|blend)$/i.test(f) || /_(Displacement|AmbientOcclusion)\./i.test(f) && r.type === 'Material') fs.unlinkSync(path.join(dir, f));
        bytes += b.length; if (++n % 50 === 0) console.log(n, (bytes / 1e9).toFixed(2), 'GB');
      } catch (e) { fails.push(r.id + ' ' + e.message); }
    }
  }));
  fs.writeFileSync(path.join(OUT, 'download-failures.txt'), fails.join('\n'));
  console.log('DONE', n, 'assets', (bytes / 1e9).toFixed(2), 'GB fails', fails.length);
})();
