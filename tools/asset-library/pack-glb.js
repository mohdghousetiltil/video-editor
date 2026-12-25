// Packs every Poly Haven model folder (name.gltf + .bin + textures) into one name.glb next to the folder, so it loads from a single file.
// No dependencies. Usage: node pack-glb.js <libDir>   (skips models already packed and any result over 25 MB)
const fs = require('fs'), path = require('path');
const DIR = path.join(process.argv[2], 'polyhaven', 'models'), MAX = 25 * 1048576;
const mime = (f) => (/\.png$/i.test(f) ? 'image/png' : /\.jpe?g$/i.test(f) ? 'image/jpeg' : /\.webp$/i.test(f) ? 'image/webp' : 'application/octet-stream');
const pad = (b, c) => { const n = (4 - (b.length % 4)) % 4; return n ? Buffer.concat([b, Buffer.alloc(n, c)]) : b; };
let made = 0, big = 0, skip = 0;
for (const id of fs.readdirSync(DIR)) {
  const folder = path.join(DIR, id), src = path.join(folder, id + '.gltf'), out = path.join(DIR, id + '.glb');
  if (!fs.existsSync(src)) continue;
  if (fs.existsSync(out)) { skip++; continue; }
  const g = JSON.parse(fs.readFileSync(src, 'utf8')), chunks = []; let off = 0;
  const add = (buf) => { const at = off, b = pad(buf, 0); chunks.push(b); off += b.length; return at; };
  // existing buffers become one: remember where each starts
  const starts = (g.buffers || []).map((b) => add(fs.readFileSync(path.join(folder, decodeURIComponent(b.uri)))));
  for (const v of g.bufferViews || []) { v.byteOffset = (v.byteOffset || 0) + starts[v.buffer]; v.buffer = 0; }
  for (const im of g.images || []) {
    if (!im.uri) continue;
    const f = path.join(folder, decodeURIComponent(im.uri)), data = fs.readFileSync(f), at = add(data);
    g.bufferViews = g.bufferViews || []; g.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: data.length });
    im.bufferView = g.bufferViews.length - 1; im.mimeType = mime(f); delete im.uri;
  }
  const bin = Buffer.concat(chunks); g.buffers = [{ byteLength: bin.length }];
  const json = pad(Buffer.from(JSON.stringify(g)), 0x20), total = 12 + 8 + json.length + 8 + bin.length;
  if (total > MAX) { big++; continue; }
  const h = Buffer.alloc(12); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(out, Buffer.concat([h, jh, json, bh, bin])); made++;
}
console.log('packed', made, 'already', skip, 'too big', big);
