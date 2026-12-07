#!/usr/bin/env node
// Benchmark real video-to-video models on ONE source clip before choosing a provider for AI restyling.
// Pass criteria and the playback check are in docs/restyle-qualification.md; this script only produces the videos, it does not judge them.
//
//   node scripts/bench-restyle.js --clip film.mp4                     dry run: what would be sent and what it should cost. Spends nothing.
//   node scripts/bench-restyle.js --clip film.mp4 --run --max 2.50    really generate. Never submits past --max (estimated dollars).
//   options: --from 3 --seconds 5 --styles pixel-art,voxel,anime --models id,id --out bench-restyle
//
// For a real run the silent test clip is made reachable to the provider through a temporary cloudflared link that serves only that one
// file under a random name, and is closed when the run ends. Each job is submitted once: no retries, no remakes. Costs the provider
// reports are written to the app's spend log. The original audio is put back on every result before you compare them.
const fs = require("fs"), path = require("path"), http = require("http"), crypto = require("crypto");
const { spawn, execFileSync } = require("child_process");
const { AI_STYLES } = require("../lib/restyle-profiles");
const ROOT = path.join(__dirname, ".."), API = "https://openrouter.ai/api/v1";
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const MODELS = ["black-forest-labs/flux-video-edit", "bytedance/seedance-2.0-mini", "bytedance/seedance-2.5-flash"];

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : d; };
const has = (name) => args.includes("--" + name);

// Estimated dollars for one job. Seedance is priced by video tokens (width x height x 24 fps / 1024); with a video input this assumes the
// input seconds are billed as well as the output seconds, so it is the higher reading. The real charge is what gets reported.
function estimate(model, seconds, [w, h] = [480, 854]) {
  const p = model.pricing_skus || {};
  if (p.cents_per_second_output) return (Number(p.cents_per_second_output) / 100) * seconds;
  if (p.video_tokens_with_video_input) return Number(p.video_tokens_with_video_input) * ((w * h * 24) / 1024) * seconds * 2;
  return null;
}
const takesVideo = (m) => (m.input_modalities || []).some((x) => (x.type || x) === "video");

function request(model, style, url, seconds) {
  const body = { model: model.id, prompt: `${style.prompt} Avoid: ${style.negative}.`, input_references: [{ type: "video_url", video_url: { url } }] };
  if ((model.supported_durations || []).length) Object.assign(body, { duration: seconds, resolution: "480p", aspect_ratio: "9:16", generate_audio: false });
  return body;
}

function key() {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  try { return (fs.readFileSync(path.join(ROOT, ".env"), "utf8").match(/^\s*OPENROUTER_API_KEY\s*=\s*["']?([^"'\r\n]+)/m) || [])[1]; } catch { return null; }
}

// serve exactly one file under a random name, and open a temporary public link to it
async function share(file) {
  const name = crypto.randomBytes(16).toString("hex") + ".mp4";
  const server = http.createServer((req, res) => {
    if (req.url !== "/" + name) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": fs.statSync(file).size });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const win = "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe";
  const tunnel = spawn(process.env.CLOUDFLARED_PATH || (fs.existsSync(win) ? win : "cloudflared"), ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${server.address().port}`]);
  const close = () => { try { tunnel.kill(); } catch {} server.close(); };
  const url = await new Promise((resolve, reject) => {
    let found = null;
    const timer = setTimeout(() => reject(new Error("The temporary public link did not start.")), 45000);
    const on = (d) => { const s = String(d); found = found || (s.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/) || [])[0]; if (found && /Registered tunnel connection/.test(s)) { clearTimeout(timer); setTimeout(() => resolve(`${found}/${name}`), 4000); } };
    tunnel.stdout.on("data", on); tunnel.stderr.on("data", on); tunnel.on("error", (e) => { clearTimeout(timer); reject(e); });
  }).catch((e) => { close(); throw e; });
  return { url, close };
}

async function generate(body, auth) {
  const t0 = Date.now(), r = await fetch(`${API}/videos`, { method: "POST", headers: auth, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
  if (!r.ok) return { status: "refused", error: j.error?.message || `HTTP ${r.status}`, cost: 0 };
  for (;;) {
    if (Date.now() - t0 > 15 * 60000) return { id: j.id, status: "timeout", error: "Still running after 15 minutes; check it on OpenRouter before running again.", cost: null };
    await new Promise((ok) => setTimeout(ok, 8000));
    const s = await fetch(j.polling_url || `${API}/videos/${j.id}`, { headers: auth }).then((x) => x.json()).catch(() => null);
    if (!s || !s.status || ["pending", "queued", "in_progress", "processing", "running"].includes(s.status)) continue;
    return { id: j.id, status: s.status, error: s.error?.message || s.error || null, cost: s.usage?.cost ?? null, seconds: Math.round((Date.now() - t0) / 1000) };
  }
}

async function main() {
  const clip = opt("clip");
  if (!clip || !fs.existsSync(clip)) throw new Error("Give the source video: --clip file.mp4");
  const from = Number(opt("from", 0)), seconds = Number(opt("seconds", 5)), out = path.resolve(opt("out", path.join(ROOT, "data", "bench-restyle")));
  const styles = opt("styles", "pixel-art,voxel,anime").split(",").filter((s) => AI_STYLES[s]);
  const live = (await (await fetch(`${API}/videos/models`)).json()).data;
  const models = opt("models", MODELS.join(",")).split(",").map((id) => live.find((m) => m.id === id)).filter(Boolean);
  const jobs = [];
  for (const style of styles) for (const model of models) {
    if (!takesVideo(model)) { console.log(`skip ${model.id}: it does not list video input`); continue; }
    jobs.push({ style, model, estimate: estimate(model, seconds) });
  }
  console.log(`Source: ${path.basename(clip)} from ${from}s, ${seconds}s, silent 480p-class copy; original audio is put back afterwards.\n`);
  for (const j of jobs) console.log(`  ${j.style.padEnd(10)} ${j.model.id.padEnd(36)} about $${j.estimate == null ? "unknown" : j.estimate.toFixed(2)}`);
  const total = jobs.reduce((a, j) => a + (j.estimate || 0), 0);
  console.log(`\n  ${jobs.length} jobs, estimated $${total.toFixed(2)} in total.`);
  if (!has("run")) return console.log("  Dry run: nothing was sent or charged. Add --run --max <dollars> to generate.");

  const max = Number(opt("max", 0));
  if (!(max > 0)) throw new Error("A real run needs --max <dollars>.");
  const k = key();
  if (!k) throw new Error("OPENROUTER_API_KEY is not set.");
  const auth = { Authorization: `Bearer ${k}`, "Content-Type": "application/json" };
  const DATA = path.join(process.env.DATA_DIR || ROOT, "data");
  const spend = require("../lib/spend").createSpend({ DATA, API, getKey: () => k, getCap: () => 0 });
  fs.mkdirSync(out, { recursive: true });
  const src = path.join(out, "source.mp4"), silent = path.join(out, "source-silent.mp4");
  const ff = (a) => execFileSync(FFMPEG, ["-y", "-loglevel", "error", ...a]);
  ff(["-ss", String(from), "-t", String(seconds), "-i", clip, "-c:v", "libx264", "-crf", "18", "-c:a", "aac", "-b:a", "192k", src]);
  ff(["-i", src, "-an", "-vf", "scale='if(lt(iw,ih),720,-2)':'if(lt(iw,ih),-2,720)',fps=24,format=yuv420p", "-c:v", "libx264", "-crf", "20", "-movflags", "+faststart", silent]);
  const link = await share(silent), results = [];
  let committed = 0;
  try {
    for (const j of jobs) {
      const name = `${j.style}__${j.model.id.replace(/[^a-z0-9.]+/gi, "-")}`;
      if (j.estimate == null || committed + j.estimate > max) { results.push({ ...row(j), status: "not sent", error: "would pass --max" }); continue; }
      committed += j.estimate;
      console.log(`\n${name}: generating…`);
      const r = await generate(request(j.model, AI_STYLES[j.style], link.url, seconds), auth);
      if (r.cost) spend.log("Restyle benchmark", r.cost, j.model.id, r.id);
      if (r.status === "completed") {
        const v = await fetch(`${API}/videos/${r.id}/content?index=0`, { headers: auth });
        if (v.ok) {
          const raw = path.join(out, name + ".raw.mp4");
          fs.writeFileSync(raw, Buffer.from(await v.arrayBuffer()));
          ff(["-i", raw, "-i", src, "-map", "0:v:0", "-map", "1:a:0?", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", path.join(out, name + ".mp4")]);
          r.file = name + ".mp4";
        } else r.error = `finished but the video could not be downloaded (HTTP ${v.status})`;
      }
      console.log(`  ${r.status}${r.cost != null ? `, charged $${r.cost}` : ""}${r.error ? `: ${r.error}` : ""}`);
      results.push({ ...row(j), ...r });
      fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(results, null, 1));
    }
  } finally { link.close(); }
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(results, null, 1));
  console.log(`\nCharged (reported): $${results.reduce((a, r) => a + (r.cost || 0), 0).toFixed(4)}. Results and report.json are in ${out}`);
}
const row = (j) => ({ style: j.style, model: j.model.id, estimate: j.estimate == null ? null : +j.estimate.toFixed(3) });

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { estimate, request, takesVideo };
