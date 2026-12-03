// Fills assets/music (lofi beds) and assets/ambience (recorded rain) from Freesound's official API. Each file was
// chosen by hand and must still be Creative Commons 0 (free for any use). CREDITS.json records the source.
//   FREESOUND_API_KEY=... in .env, then: node scripts/fetch-music.js
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const ROOT = path.join(__dirname, "..");
try { for (const l of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) { const m = l.match(/^\s*(\w+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); } } catch {}
const KEY = (process.env.FREESOUND_API_KEY || "").trim();
if (!KEY) { console.error("FREESOUND_API_KEY is missing"); process.exit(1); }
const FILES = [["music", "lofi-1", 670039], ["music", "lofi-2", 659451], ["music", "lofi-3", 629147], ["ambience", "rain", 380651]];
(async () => {
  for (const [folder, name, id] of FILES) {
    const out = path.join(ROOT, "assets", folder); fs.mkdirSync(out, { recursive: true });
    const r = await fetch(`https://freesound.org/apiv2/sounds/${id}/?fields=id,name,username,url,license,previews`, { headers: { Authorization: "Token " + KEY } });
    if (!r.ok) throw new Error(`${id}: ${r.status}`);
    const s = await r.json();
    if (!/Creative Commons 0|publicdomain\/zero/i.test(s.license)) throw new Error(`${id} is not CC0: ${s.license}`);
    const p = await fetch(s.previews["preview-hq-ogg"]); if (!p.ok) throw new Error("download " + p.status);
    const tmp = path.join(out, name + ".tmp.ogg"), dst = path.join(out, name + ".ogg");
    fs.writeFileSync(tmp, Buffer.from(await p.arrayBuffer()));
    const f = spawnSync("ffmpeg", ["-nostdin", "-y", "-v", "error", "-i", tmp, "-af", folder === "ambience" ? "volume=replaygain=drop,dynaudnorm=f=500:g=31:p=0.5,aresample=44100,aformat=channel_layouts=stereo" : "loudnorm=I=-20:TP=-2:LRA=11,aresample=44100,aformat=channel_layouts=stereo", "-c:a", "libvorbis", "-q:a", "4", dst]);
    fs.unlinkSync(tmp);
    if (f.status !== 0) throw new Error("ffmpeg: " + f.stderr);
    const c = path.join(out, "CREDITS.json"), all = fs.existsSync(c) ? JSON.parse(fs.readFileSync(c, "utf8")) : {};
    all[name] = { id, title: s.name, by: s.username, url: s.url, license: "CC0 1.0" };
    fs.writeFileSync(c, JSON.stringify(all, null, 1));
    console.log("ok", name, s.name, "by", s.username, fs.statSync(dst).size);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
