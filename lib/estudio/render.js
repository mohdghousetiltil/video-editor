// Explainer Studio renderer (Node side). Draws each scene frame by frame in headless Chrome with the engine in engine.js,
// pipes the frames to FFmpeg, and joins the scene clips. It makes no network or AI calls and never executes anything from a
// manifest: manifest text reaches the page as JSON data and is only drawn on a canvas.
//   - scene clips are cached by content hash (manifest.sceneHash): an edited film only draws what changed
//   - several pages draw different scenes at the same time (workers)
//   - progress callback, AbortSignal for cancel, and a per-film timeout
//   - sampled frames feed the free layout check (check.js)
// Run it outside the web request path (lib/render.js job kind "estudio", or a script).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const manifestLib = require("./manifest");
const check = require("./check");
const geo = require("./geo");

const ENGINE_FILE = path.join(__dirname, "engine.js");
const FONT_DIR = path.join(__dirname, "..", "..", "fonts", "inter");
const RANGES = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
};
const CHROMES = ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
const findChrome = () => [process.env.ESTUDIO_CHROME, process.env.HYPERFRAMES_BROWSER_PATH, process.env.CHROME_PATH, ...CHROMES].find((p) => p && fs.existsSync(p)) || null;
const available = () => { try { require.resolve("puppeteer-core"); } catch { return false; } return !!findChrome(); };

// what a scene needs besides its own data: land outlines for maps (derived from the places, so the cache key already covers it)
const prepare = (scene, aspect) => (scene.type === "map" ? { ...scene, geo: geo.forScene(scene.data, aspect) } : scene);

let fontCache = null;
function fonts() {
  if (fontCache) return fontCache;
  fontCache = [];
  for (const w of [500, 700, 800]) for (const s of ["latin", "latin-ext"]) {
    const f = path.join(FONT_DIR, `inter-${s}-${w}-normal.woff2`);
    if (fs.existsSync(f)) fontCache.push({ weight: String(w), range: RANGES[s], b64: fs.readFileSync(f).toString("base64") });
  }
  return fontCache;
}

async function openBrowser({ chrome = findChrome() } = {}) {
  if (!chrome) throw new Error("Chrome or Chromium was not found (set ESTUDIO_CHROME).");
  const puppeteer = require("puppeteer-core");
  return puppeteer.launch({ executablePath: chrome, headless: true, args: ["--disable-gpu", "--font-render-hinting=none", "--hide-scrollbars", "--mute-audio", "--disable-dev-shm-usage", "--disable-extensions",
    "--disable-background-networking", "--no-first-run", ...(process.platform === "linux" ? ["--no-sandbox"] : [])] });
}

// one page that can draw frames of one aspect and theme
async function openPage(browser, { aspect, theme }) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (r) => (/^(data|about|blob):/.test(r.url()) ? r.continue() : r.abort()));
  await page.setViewport({ width: 400, height: 300 });
  await page.setContent("<!doctype html><meta charset=utf-8><body style='margin:0'><canvas id=c></canvas>");
  await page.addScriptTag({ content: fs.readFileSync(ENGINE_FILE, "utf8") });
  await page.evaluate(async (faces, aspect, theme) => {
    for (const f of faces) {
      const bin = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
      const face = new FontFace("EsSans", bin.buffer, { weight: f.weight, unicodeRange: f.range });
      await face.load(); document.fonts.add(face);
    }
    await Promise.all(["500", "700", "800"].map((w) => document.fonts.load(`${w} 24px EsSans`, "₹ABC123")));
    window.F = ES.createFrame(document.getElementById("c"), aspect, theme);
  }, fonts(), aspect, theme);
  // fmt "jpeg" (quality 0.97: at least 50 dB PSNR against the lossless frame after 4:2:0, about 8x smaller and 4x faster to encode)
  // is used for film frames; "png" for previews and tests that need exact pixels
  const frame = async (scene, t, wantReg = false, fmt = "jpeg") => {
    const r = await page.evaluate((scene, t, wantReg, fmt) => {
      const reg = ES.renderFrame(window.F, scene, t), c = document.getElementById("c");
      const url = fmt === "png" ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.97);
      return { data: url.slice(url.indexOf(",") + 1), reg: wantReg ? reg : null };
    }, scene, t, wantReg, fmt);
    return { png: Buffer.from(r.data, "base64"), reg: r.reg };
  };
  return { page, frame, close: () => page.close().catch(() => {}) };
}

// draw one scene to an MP4 clip. scene.seed must be set. -> { frames, samples:[{t,reg}], hashes }
async function drawClip(pg, scene, { out, ffmpeg = "ffmpeg", fps = 30, signal, onFrame }) {
  const n = manifestLib.frames(scene), pick = new Set([0.12, 0.3, 0.5, 0.7, 0.9, 1].map((f) => Math.min(n - 1, Math.round(f * (n - 1)))));
  const args = ["-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(fps), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-r", String(fps), "-g", String(fps), "-movflags", "+faststart", out];
  const ff = spawn(ffmpeg, args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
  let errLog = ""; ff.stderr.on("data", (d) => { errLog = (errLog + d).slice(-600); });
  const done = new Promise((res, rej) => { ff.on("error", rej); ff.on("close", (c) => (c === 0 ? res() : rej(new Error("FFmpeg failed: " + errLog.slice(-300))))); });
  done.catch(() => {});
  // if FFmpeg dies mid-film (out of memory, killed) a write to its pipe fails with EPIPE; without a handler that error crashes the whole server
  let pipeErr = null; ff.stdin.on("error", (e) => { pipeErr = e; });
  const samples = [], hashes = [];
  try {
    for (let i = 0; i < n; i++) {
      if (signal && signal.aborted) throw Object.assign(new Error("cancelled"), { cancelled: true });
      const want = pick.has(i), { png, reg } = await pg.frame(scene, i / fps, want);
      if (want) { samples.push({ t: i / fps, reg }); hashes.push(crypto.createHash("md5").update(png).digest("hex")); }
      if (pipeErr) throw new Error("FFmpeg stopped while the film was being drawn: " + (errLog.slice(-200) || pipeErr.code || pipeErr.message));
      if (!ff.stdin.write(png)) await Promise.race([new Promise((r) => ff.stdin.once("drain", r)), done.then(() => null, (e) => { throw e; }), new Promise((r) => ff.stdin.once("error", r))]);
      if (onFrame) onFrame(i + 1, n);
    }
    ff.stdin.end();
    await done;
  } catch (e) { ff.stdin.destroy(); ff.kill("SIGKILL"); throw e; }
  return { frames: n, samples, hashes };
}

// manifest must come from manifest.normalise(). opts: { outDir, cacheDir, ffmpeg, chrome, workers, onProgress({done,total,scene}), signal, timeoutMs }
async function renderFilm(manifest, opts) {
  const { outDir, cacheDir = path.join(outDir, "cache"), ffmpeg = process.env.FFMPEG || "ffmpeg", workers = 2, onProgress = () => {}, timeoutMs = 20 * 60000 } = opts;
  fs.mkdirSync(outDir, { recursive: true }); fs.mkdirSync(cacheDir, { recursive: true });
  const t0 = Date.now();
  const signal = opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
  const items = manifest.scenes.map((s, i) => { const hash = manifestLib.sceneHash(manifest, s); return { i, scene: { ...s, seed: manifestLib.sceneSeed(hash) }, hash, mp4: path.join(cacheDir, hash + ".mp4"), meta: path.join(cacheDir, hash + ".json") }; });
  const hit = (it) => fs.existsSync(it.mp4) && fs.existsSync(it.meta);
  const total = items.reduce((a, it) => a + manifestLib.frames(it.scene), 0);
  let done = 0; const results = new Array(items.length);
  for (const it of items) if (hit(it)) { done += manifestLib.frames(it.scene); results[it.i] = { ...JSON.parse(fs.readFileSync(it.meta, "utf8")), cached: true }; }
  onProgress({ done, total, scene: null });
  const todo = items.filter((it) => !hit(it));
  if (todo.length) {
    const browser = await openBrowser({ chrome: opts.chrome });
    const stop = () => browser.close().catch(() => {});
    signal.addEventListener("abort", stop, { once: true });
    try {
      const queue = todo.slice(), pages = [];
      const worker = async () => {
        const pg = await openPage(browser, { aspect: manifest.aspect, theme: manifest.theme }); pages.push(pg);
        for (let it; (it = queue.shift()); ) {
          const ts = Date.now(), tmp = it.mp4 + ".part.mp4";
          let last = 0;
          try {
            const r = await drawClip(pg, prepare(it.scene, manifest.aspect), { out: tmp, ffmpeg, fps: manifest.fps, signal, onFrame: (k) => { done += k - last; last = k; onProgress({ done, total, scene: it.scene.id }); } });
            const issues = check.analyse(r.samples, manifest.aspect);
            if (check.frozen(r.hashes)) issues.push({ severity: "warning", code: "static", t: 0, text: "", msg: `Scene "${it.scene.id}" does not move.` });
            fs.renameSync(tmp, it.mp4);
            const meta = { hash: it.hash, frames: r.frames, ms: Date.now() - ts, issues };
            fs.writeFileSync(it.meta, JSON.stringify(meta));
            results[it.i] = { ...meta, cached: false };
          } catch (e) { fs.rmSync(tmp, { force: true }); throw signal.aborted ? Object.assign(new Error(opts.signal && opts.signal.aborted ? "cancelled" : "timed out"), { cancelled: !!(opts.signal && opts.signal.aborted) }) : e; }
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, Math.min(workers, todo.length)) }, worker));
    } finally { signal.removeEventListener("abort", stop); await browser.close().catch(() => {}); }
  }
  const list = path.join(outDir, "scenes.txt"), film = path.join(outDir, "film.mp4");
  fs.writeFileSync(list, items.map((it) => `file '${it.mp4.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n") + "\n");
  await new Promise((res, rej) => { const p = spawn(ffmpeg, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", film], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true }); let e = ""; p.stderr.on("data", (d) => { e = (e + d).slice(-400); }); p.on("error", rej); p.on("close", (c) => (c === 0 ? res() : rej(new Error("FFmpeg join failed: " + e)))); });
  const issues = results.flatMap((r, i) => r.issues.map((x) => ({ ...x, scene: items[i].scene.id })));
  return { file: film, frames: total, seconds: total / manifest.fps, ms: Date.now() - t0, scenes: results.map((r, i) => ({ id: items[i].scene.id, hash: r.hash, cached: r.cached, frames: r.frames, ms: r.ms })), issues,
    fail: issues.filter((x) => x.severity === "fail").length, warnings: issues.filter((x) => x.severity === "warning").length };
}

// a single frame of a scene as PNG (previews, tests)
async function stills(manifest, requests, { chrome } = {}) {
  const browser = await openBrowser({ chrome });
  try {
    const pg = await openPage(browser, { aspect: manifest.aspect, theme: manifest.theme }), out = [];
    for (const { scene: idx, t } of requests) {
      const s = manifest.scenes[idx], hash = manifestLib.sceneHash(manifest, s);
      out.push(await pg.frame(prepare({ ...s, seed: manifestLib.sceneSeed(hash) }, manifest.aspect), t, true, "png"));
    }
    return out;
  } finally { await browser.close().catch(() => {}); }
}

module.exports = { available, findChrome, openBrowser, openPage, renderFilm, stills, drawClip };
