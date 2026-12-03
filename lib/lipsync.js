// Lip-sync for a shot where ONE character speaks: the prepared scene clip and that scene's dialogue go to fal.ai's
// Sync Lipsync (fal-ai/sync-lipsync, 1.9: video_url + audio_url -> video.url, about $0.70 a minute) and the result
// replaces the scene's picture. The result is kept by a hash of its inputs, so a re-stitch is never charged twice.
// Any failure leaves the original clip (the voice is still timed to the scene); it never blocks the film.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const APP = "fal-ai/sync-lipsync", PER_MIN = 0.7;
const cost = (seconds) => +((PER_MIN * Math.max(1, seconds)) / 60).toFixed(4);

async function lipsync({ providers, video, audio, out, cacheDir, seconds, wait = (ms) => new Promise((r) => setTimeout(r, ms)), timeoutMs = 8 * 60000, fetchFn = fetch }) {
  const h = crypto.createHash("sha1").update(APP).update(fs.readFileSync(video)).update(fs.readFileSync(audio)).digest("hex");
  const cached = path.join(cacheDir, h + ".mp4");
  if (fs.existsSync(cached)) { fs.copyFileSync(cached, out); return { cached: true, cost: 0 }; }
  const [v, a] = await Promise.all([providers.falUpload(fs.readFileSync(video), "video/mp4", "shot.mp4"), providers.falUpload(fs.readFileSync(audio), "audio/mp4", "speech.m4a")]);
  const job = await providers.submitFalApp(APP, { video_url: v, audio_url: a, sync_mode: "cut_off" });
  const t0 = Date.now();
  for (;;) {
    await wait(4000);
    const j = await providers.poll(job.id, job.job);
    if (j.status === "completed") {
      const r = await fetchFn(j.videoUrl); if (!r.ok) throw new Error("lip-sync download " + r.status);
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(cached, Buffer.from(await r.arrayBuffer()));
      fs.copyFileSync(cached, out);
      return { cached: false, cost: cost(seconds) };
    }
    if (j.status === "failed") throw new Error(j.error || "lip-sync failed");
    if (Date.now() - t0 > timeoutMs) { await providers.cancel(job.id, job.job).catch(() => {}); throw new Error("lip-sync took too long"); }
  }
}

module.exports = { lipsync, cost, APP, PER_MIN };
