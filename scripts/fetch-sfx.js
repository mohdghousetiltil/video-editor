// Fills assets/sfx/pop/ with the popular sound effects in lib/sfx-catalog.js, from Freesound's official API.
// Only Creative Commons 0 sounds are taken (free for any use, commercial included, no credit needed); for each effect the
// best-loved CC0 sound of a fitting length is picked (downloads x rating), its high-quality preview is downloaded, the
// silence trimmed, the length capped, the level evened out, and it is saved as <name>.ogg. CREDITS.json records the source.
//
//   1. free account on freesound.org, API key from https://freesound.org/apiv2/apply
//   2. FREESOUND_API_KEY=... in .env
//   3. node scripts/fetch-sfx.js            (only missing effects; --force refetches all; --only=boom,pop for some)
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const { CATALOG } = require("../lib/sfx-catalog");
const ROOT = path.join(__dirname, ".."), OUT = path.join(ROOT, "assets", "sfx", "pop"), TMP = path.join(OUT, ".tmp");
try { for (const l of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) { const m = l.match(/^\s*([\w]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); } } catch {}
const KEY = (process.env.FREESOUND_API_KEY || "").trim();
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
if (!KEY) { console.error("FREESOUND_API_KEY is missing: get one at https://freesound.org/apiv2/apply and put it in .env"); process.exit(1); }
const args = process.argv.slice(2), force = args.includes("--force"), only = (args.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
fs.mkdirSync(TMP, { recursive: true });
const CREDITS = path.join(OUT, "CREDITS.json");
const credits = (() => { try { return JSON.parse(fs.readFileSync(CREDITS, "utf8")); } catch { return {}; } })();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: { Authorization: "Token " + KEY } });
    if (r.status === 429) { await sleep(3000 * (i + 1)); continue; }
    if (!r.ok) throw new Error(`Freesound ${r.status}: ${(await r.text()).slice(0, 160)}`);
    return r.json();
  }
  throw new Error("Freesound kept saying 'too many requests'");
}

async function pick(name, [query, maxDur], used = new Set()) {
  const filter = `license:"Creative Commons 0" duration:[0.15 TO ${Math.max(1, maxDur * 2.5)}]`;
  const fields = "id,name,username,duration,avg_rating,num_ratings,num_downloads,previews,license,url,tags";
  // Freesound's own relevance order first (sort=score), then the best-loved of the well-named ones
  const url = `https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(query)}&filter=${encodeURIComponent(filter)}&sort=score&page_size=30&fields=${fields}`;
  const j = await api(url);
  const words = query.toLowerCase().split(/\s+/), main = words[words.length - 1];
  const scored = (j.results || []).filter((s) => /Creative Commons 0|publicdomain\/zero/i.test(s.license || "") && !used.has(s.id)).map((s, rank) => {
    const nm = s.name.toLowerCase().replace(/[_\-.]/g, " "), tags = (s.tags || []).join(" ").toLowerCase();
    const inName = words.filter((w) => nm.includes(w)).length, inTags = words.filter((w) => tags.includes(w)).length;
    const match = (inName * 2 + inTags) / (words.length * 3);
    const mainOk = nm.includes(main) ? 1 : tags.split(" ").includes(main) ? 0.55 : 0.12; // the key word (boom, pop, applause...) in the name beats only in the tags
    const rating = s.num_ratings ? s.avg_rating : 3;
    const score = mainOk * (0.3 + match) * (1.6 - rank / 30) * Math.log10(10 + s.num_downloads) * (0.6 + rating / 5) * (s.duration > maxDur * 1.8 ? 0.6 : 1);
    return { ...s, score };
  }).sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

function clean(src, dst, maxDur) {
  // trim leading silence, cap the length with a short fade, mono-safe stereo 44.1k, peaks at about -1 dB
  const af = `silenceremove=start_periods=1:start_threshold=-50dB,atrim=0:${maxDur},afade=t=out:st=${Math.max(0, maxDur - 0.25)}:d=0.25,loudnorm=I=-16:TP=-1.5:LRA=11,aformat=sample_rates=44100:channel_layouts=stereo`;
  const r = spawnSync(FFMPEG, ["-y", "-v", "error", "-i", src, "-af", af, "-c:a", "libvorbis", "-q:a", "5", dst]);
  if (r.status !== 0) throw new Error("ffmpeg: " + String(r.stderr).slice(-200));
}

(async () => {
  const names = Object.keys(CATALOG).filter((n) => !only.length || only.includes(n));
  let got = 0, skipped = 0, failed = [];
  for (const name of names) {
    const dst = path.join(OUT, name + ".ogg");
    if (!force && fs.existsSync(dst)) { skipped++; continue; }
    try {
      const used = new Set(Object.entries(credits).filter(([k]) => k !== name).map(([, c]) => c.id));
      const s = await pick(name, CATALOG[name], used);
      if (!s) throw new Error("no CC0 sound found");
      const prev = s.previews && (s.previews["preview-hq-ogg"] || s.previews["preview-hq-mp3"]);
      const r = await fetch(prev); if (!r.ok) throw new Error("download " + r.status);
      const tmp = path.join(TMP, name + path.extname(new URL(prev).pathname));
      fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
      clean(tmp, dst, CATALOG[name][1]); fs.unlinkSync(tmp);
      const dur = +String(spawnSync(process.env.FFPROBE_PATH || "ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", dst]).stdout).trim() || null;
      credits[name] = { id: s.id, title: s.name, by: s.username, url: s.url, license: "CC0 1.0", downloads: s.num_downloads, rating: s.num_ratings ? +s.avg_rating.toFixed(2) : null, dur: dur ? +dur.toFixed(2) : null };
      got++; console.log(`ok   ${name.padEnd(16)} <- "${s.name}" by ${s.username} (${s.num_downloads} downloads)`);
      await sleep(400); // stay well under the API's rate limit
    } catch (e) { failed.push(name); console.log(`FAIL ${name.padEnd(16)} ${e.message}`); }
  }
  fs.writeFileSync(CREDITS, JSON.stringify(credits, null, 1));
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${got} fetched, ${skipped} already there, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
})();
