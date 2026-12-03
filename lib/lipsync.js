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

// The service picks a face by itself, so a clip is only sent when no frame shows more than one. frames = jpeg data URLs
// sampled across the clip; ask = one vision call. Anything that can't be confirmed counts as not safe.
async function oneFace(frames, ask) {
  try {
    const txt = await ask([{ role: "user", content: [{ type: "text", text: `These are ${frames.length} frames from one video clip, in order. For each frame count the people whose mouth can be seen (face toward the camera or in profile, large enough to read the lips). Do not count backs of heads, or tiny or blurred people in the background. Reply with ONLY JSON: {"faces":[one number per frame]}` },
      ...frames.map((url) => ({ type: "image_url", image_url: { url } }))] }]);
    const n = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)).faces;
    if (!Array.isArray(n) || n.length < frames.length || !n.every((x) => Number.isInteger(x) && x >= 0)) throw new Error("unreadable answer");
    if (Math.max(...n) > 1) return { ok: false, why: "more than one face is visible, so it could move the wrong person's mouth" };
    if (!Math.max(...n)) return { ok: false, why: "no face is clearly visible" };
    return { ok: true };
  } catch (e) {
    return { ok: false, why: `the shot could not be checked for a second face (${String(e.message).slice(0, 80)})` };
  }
}

module.exports = { oneFace, lipsync, cost, APP, PER_MIN };
