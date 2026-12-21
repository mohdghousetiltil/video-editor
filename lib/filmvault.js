// Finished films kept in the bucket (Cloudflare R2), so a film that the clean-up took off this disk still plays from
// History. Only the owner's finished films go there: no scenes, drafts, pictures or guests' videos. It can never cost
// money: R2 bills past 10 GB, 1 million writes or 10 million reads a month (for the whole account), and this stops well
// before that. Every limit fails closed: when the bucket can't be measured, nothing is uploaded.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { s3Store } = require("./objstore");
const { persistentMap } = require("./store");

const GB = 1e9;
const MAX_GB = 8; // of the 10 free; R2_MAX_GB can lower it, or raise it to 9 at most
const MAX_FILE = 0.5 * GB;
const RELIST = 0.5 * GB; // measure the bucket again after this much: another machine may be filling it too
const MONTH = { a: 100000, b: 1000000 };
// camera takes: the browser sends the recording straight to the bucket (a presigned link), so a big video never passes
// through this server; it is cut from there and the take is deleted after use, or after TAKE_HOURS at the latest
const MAX_TAKE = 100 * 1024 * 1024, TAKE_HOURS = 6, TAKE_TYPES = { "video/webm": "webm", "video/mp4": "mp4", "video/quicktime": "mov" };
const TAKE_KEY = /^takes\/(pc|online)\/(\d{13})-[a-f0-9]{16}\.(webm|mp4|mov)$/; // writes and lists, reads: per machine, a tenth of what is free

// page address -> the film's files under DATA_DIR
const FILMS = { mapdoc: "mapdoc-films", archive: "archive-films", documentary: "documentary-films", illus: "illus-films", ink: "ink-films", guide3d: "guide3d", estudio: "estudio/films", stickman: "studio/films" };
function place(p) {
  let m;
  const at = (video, thumb, isThumb) => ({ video: "work/" + video, thumb: thumb ? "work/" + thumb : null, isThumb: !!isThumb });
  if ((m = p.match(/^\/api\/video\/([\w-]+)(\/thumb\.jpg)?$/))) return at(`videos/${m[1]}.mp4`, `videos/${m[1]}.jpg`, m[2]);
  if ((m = p.match(/^\/api\/final\/([a-f0-9]{12})(\/thumb\.jpg)?$/))) return at(`${m[1]}/final.mp4`, `${m[1]}/thumb.jpg`, m[2]);
  if ((m = p.match(/^\/api\/enhanced\/(e[a-f0-9]{12})(\/thumb\.jpg)?$/))) return at(`enhanced/${m[1]}/enhanced.mp4`, `enhanced/${m[1]}/thumb.jpg`, m[2]);
  if ((m = p.match(/^\/api\/shorts\/(\w+)\/(short\.mp4|thumb\.jpg)$/))) return at(`shorts/${m[1]}/short.mp4`, `shorts/${m[1]}/thumb.jpg`, m[2] === "thumb.jpg");
  if ((m = p.match(/^\/api\/swap\/joined\/([a-f0-9]{24})\.mp4$/))) return at(`swap/joined-${m[1]}.mp4`, null);
  if ((m = p.match(/^\/api\/(\w+)\/([a-f0-9]{12})\/(final\.mp4|thumb\.jpg)$/)) && Object.hasOwn(FILMS, m[1])) return at(`${FILMS[m[1]]}/${m[2]}/final.mp4`, `${FILMS[m[1]]}/${m[2]}/thumb.jpg`, m[3] === "thumb.jpg");
  return null;
}

// env: the settings; root: DATA_DIR; data: the data folder; films(): the owner's History records; makeThumb(video, thumb)
function create({ env = process.env, root, data, films, makeThumb, log = console, settleMs = 60000, waitMs, now = Date.now }) {
  const bucket = (env.S3_BUCKET || env.R2_BUCKET || "").trim(), key = (env.S3_ACCESS_KEY_ID || "").trim(), secret = (env.S3_SECRET_ACCESS_KEY || "").trim();
  const endpoint = (env.S3_ENDPOINT || "").trim() || (env.R2_ACCOUNT_ID ? `https://${env.R2_ACCOUNT_ID.trim()}.r2.cloudflarestorage.com` : "");
  // the test suite starts real servers with the real .env: those must never reach the real bucket
  const on = !!(bucket && key && secret && endpoint) && !env.NODE_TEST_CONTEXT;
  const asked = Number(env.R2_MAX_GB), limit = (asked > 0 ? Math.min(9, asked) : MAX_GB) * GB;
  const here = env.PUBLIC_URL || env.RAILWAY_ENVIRONMENT ? "online" : "pc"; // the PC and the online app share one bucket
  const keyOf = (rel) => `films/${here}/${rel}`;

  const useFile = path.join(data, "r2-usage.json");
  const use = { month: "", a: 0, b: 0, bytes: null, takes: {} };
  if (on) try { Object.assign(use, JSON.parse(fs.readFileSync(useFile, "utf8"))); } catch { /* first use */ }
  const saveUse = () => { try { fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(useFile + ".tmp", JSON.stringify(use)); fs.renameSync(useFile + ".tmp", useFile); } catch (e) { log.error("film storage: saving the request count failed:", e.message); } };
  // every request to the bucket, each retry included, is counted here before it is sent
  const count = (method) => {
    const month = new Date(now()).toISOString().slice(0, 7);
    if (use.month !== month) Object.assign(use, { month, a: 0, b: 0 });
    if (method === "DELETE") return; // free
    const k = method === "PUT" || method === "LIST" ? "a" : "b";
    if (use[k] >= MONTH[k]) throw Object.assign(new Error("this month's free requests are used up"), { status: 403, capped: true });
    use[k]++; saveUse();
  };
  const store = on ? s3Store({ bucket, endpoint, region: env.S3_REGION || "auto", accessKeyId: key, secretAccessKey: secret, count, ...(waitMs != null ? { waitMs } : {}) }) : null;
  // what is in the bucket: the video's path -> { id, size, m, thumb, gone }
  const index = on ? persistentMap(path.join(data, "r2-films.json"), { max: 20000 }) : new Map();
  const state = { error: null, full: false };
  const abs = (rel) => path.join(root, rel);
  const stat = (rel) => { try { const s = fs.statSync(abs(rel)); return s.isFile() ? s : null; } catch { return null; } };

  async function measure() {
    const all = await store.list(""), there = new Set(all.map((o) => o.key));
    // a take whose link was handed out but that has not arrived yet still counts
    const bytes = all.reduce((n, o) => n + o.size, 0) + Object.entries(use.takes || {}).reduce((n, [k, t]) => n + (there.has(k) ? 0 : t.size), 0);
    if (!Number.isFinite(bytes)) throw new Error("the bucket could not be measured");
    use.bytes = bytes; saveUse();
  }

  async function drop(rel) { // take a film out of the bucket; tried again at the next round if it fails
    const r = index.get(rel); if (!r) return;
    await store.del(keyOf(rel)); if (r.thumb) await store.del(keyOf(r.thumb));
    index.delete(rel);
  }

  let round = null;
  const sweep = () => round || (round = (async () => {
    if (!on) return 0;
    let sent = 0, since = Infinity;
    try {
      state.error = null;
      for (const [rel, r] of [...index]) if (r.gone) await drop(rel);
      for (const [k, t] of Object.entries(use.takes || {})) if (now() - t.at > TAKE_HOURS * 3600000) await dropTake(k);
      const todo = [];
      for (const f of films()) {
        if (f.status !== "completed" || f.kind === "scene" || f.kind === "influencer") continue;
        const p = place(String(f.url || "").split("?")[0]), s = p && stat(p.video), r = p && index.get(p.video);
        if (!s || !s.size || now() - s.mtimeMs < settleMs || (r && r.size === s.size && r.m === s.mtimeMs)) continue;
        todo.push({ id: f.id, p, s });
      }
      state.full = false;
      for (const { id, p, s } of todo) {
        if (s.size > MAX_FILE) continue;
        if (since >= RELIST) { await measure(); since = 0; }
        let t = null;
        if (p.thumb) { try { if (!stat(p.thumb) && makeThumb) await makeThumb(abs(p.video), abs(p.thumb)); } catch { /* it plays without a picture */ } t = stat(p.thumb); }
        const size = s.size + (t ? t.size : 0);
        if (!(use.bytes + size <= limit)) { state.full = true; continue; } // it stays on this disk, as before
        const still = films().some((f) => f.id === id), same = stat(p.video);
        if (!still || !same || same.mtimeMs !== s.mtimeMs) continue; // deleted or being made again
        // noted before it is sent: a film deleted while it uploads is still taken out again
        index.set(p.video, { id, size: 0, m: 0, thumb: t ? p.thumb : null });
        use.bytes += size; since += size; saveUse(); // counted even if the upload fails half way: never too low
        await store.put(keyOf(p.video), abs(p.video));
        if (t) await store.put(keyOf(p.thumb), abs(p.thumb));
        const r = index.get(p.video);
        if (r && r.gone) { await drop(p.video); continue; }
        index.set(p.video, { id, size: s.size, m: s.mtimeMs, thumb: t ? p.thumb : null }); sent++;
      }
      if (sent) log.log(`film storage: saved ${sent} film(s), ${(use.bytes / GB).toFixed(2)} of ${limit / GB} GB used`);
      if (state.full) log.error(`film storage: the ${limit / GB} GB limit is reached, new films stay on this disk only`);
    } catch (e) { state.error = e.message; log.error("film storage:", e.message); }
    return sent;
  })().finally(() => { round = null; }));

  // bring one file back to this disk; parallel requests (a player asks in pieces) share one download
  const coming = new Map();
  function fetchBack(rel, file) {
    let p = coming.get(file);
    if (!p) coming.set(file, p = store.get(keyOf(file), abs(file)).then(() => {
      const r = index.get(rel), s = stat(file);
      if (file === rel && r && s) index.set(rel, { ...r, m: s.mtimeMs }); // the same film: not to be uploaded again
      return true;
    }).catch((e) => { log.error("film storage: fetching a film failed:", e.message); return false; }).finally(() => coming.delete(file)));
    return p;
  }
  const kept = (rel) => { const r = index.get(rel); return on && r && r.size && !r.gone ? r : null; };
  // the video file is on this disk afterwards (true), or it isn't kept anywhere (false)
  async function bring(rel) { return !!stat(rel) || (kept(rel) ? fetchBack(rel, rel) : false); }

  // before the routes: a film (or its picture) that is no longer on this disk is fetched first. Returns true if answered.
  async function handle(req, res, url) {
    if (!on || (req.method !== "GET" && req.method !== "HEAD")) return false;
    const p = place(url.pathname); if (!p || stat(p.video)) return false;
    const r = kept(p.video); if (!r) return false;
    if (p.isThumb && r.thumb && (stat(r.thumb) || await fetchBack(p.video, r.thumb))) { // just the picture, so opening History doesn't fetch every film
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" });
      if (req.method === "HEAD") res.end(); else fs.createReadStream(abs(r.thumb)).pipe(res);
      return true;
    }
    await bring(p.video);
    return false; // the film's own route plays it
  }

  // deleted from History: out of the bucket too
  function forget(id) {
    if (!on) return;
    for (const [rel, r] of [...index]) if (r.id === id) { index.set(rel, { ...r, gone: true }); if (!round) drop(rel).catch((e) => log.error("film storage: deleting failed, trying again later:", e.message)); }
  }
  // a link for the browser to send one camera take to the bucket; null when the bucket is off (the page then uploads here)
  async function takeUpload({ size, type } = {}) {
    if (!on) return null;
    const t = String(type || "").split(";")[0].trim().toLowerCase(), n = Number(size);
    if (!TAKE_TYPES[t]) throw Object.assign(new Error("Only a video recording can be sent."), { status: 400 });
    if (!Number.isInteger(n) || n <= 0) throw Object.assign(new Error("Empty recording."), { status: 400 });
    if (n > MAX_TAKE) throw Object.assign(new Error("Video too large (max 100 MB)."), { status: 413 });
    if (use.bytes == null) await measure(); // the free storage limit holds for takes too, and fails closed
    if (!(use.bytes + n <= limit)) throw Object.assign(new Error("The film storage is full."), { status: 507 });
    const k = `takes/${here}/${now()}-${crypto.randomBytes(8).toString("hex")}.${TAKE_TYPES[t]}`;
    const headers = { "content-type": t, "content-length": String(n) };
    const url = store.presign("PUT", k, { expires: 900, headers, date: new Date(now()) });
    if (!use.takes) use.takes = {};
    use.takes[k] = { size: n, at: now() }; use.bytes += n; saveUse(); // counted before it is sent: never too low
    return { key: k, url, headers: { "Content-Type": t }, expires: 900 };
  }
  const isTake = (k) => { const m = TAKE_KEY.exec(String(k || "")); return !!(m && m[1] === here && use.takes && use.takes[k]); };
  // a short link the server's own ffmpeg reads the take from (only the part it needs)
  const takeSource = (k) => (on && isTake(k) ? store.presign("GET", k, { expires: 1800, date: new Date(now()) }) : null);
  async function dropTake(k) {
    if (!on || !use.takes || !use.takes[k]) return;
    await store.del(k);
    use.bytes = Math.max(0, (use.bytes || 0) - use.takes[k].size); delete use.takes[k]; saveUse();
  }
  const status = () => ({ on, films: [...index.values()].filter((r) => r.size && !r.gone).length, used: use.bytes, limit, full: state.full, error: state.error });
  // the first round starts right away and the caller's clean-up waits for it, so old films are saved before they are removed
  function start(everyMs = 10 * 60000) {
    if (!on) return Promise.resolve();
    setInterval(sweep, everyMs).unref();
    return Promise.race([sweep(), new Promise((r) => setTimeout(r, 15 * 60000).unref())]);
  }
  return { on, sweep, bring, handle, forget, status, start, takeUpload, takeSource, isTake, dropTake, use: () => ({ ...use }), flush: () => index.flush && index.flush() };
}

module.exports = { create, place, MONTH, MAX_TAKE, TAKE_HOURS };
