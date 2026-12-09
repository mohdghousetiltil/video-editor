// Camera-reference library: short clips that show ONLY how a camera moves (no people, faces, places or logos).
// The clips are made here with ffmpeg from a generated texture, so they are original and free. Each one is measured
// with the same clip check QC uses, and is kept only if it really shows the move it is named for.
const fs = require("fs"), path = require("path"), { execFile } = require("child_process");
const camera = require("./camera"), clipcheck = require("./clipcheck");

const W = 540, H = 960, SECONDS = 5;
const speedOf = (a) => ({ h: a.h && a.h !== "any" ? a.h : null, v: a.v || null, d: a.d || null });

function filterFor(move) {
  const m = camera.MOVES[move]; if (!m) return null;
  const { h, v, d } = speedOf(m.axes);
  const hasAny = m.axes.h === "any";
  if (d) { // push or pull: a zoom into or out of the centre of a larger picture
    const z = d === "in" ? "1+0.25*on/24" : "2.1-0.25*on/24";
    return `crop=1000:1000:400:400,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=24`;
  }
  // a window sliding over the big picture: 120 pixels a second sideways, 90 up or down
  const x = h === "right" ? "300+t*120" : h === "left" ? "1100-t*120" : hasAny ? "500+t*40" : "700";
  const y = v === "up" ? "1100-t*90" : v === "down" ? "300+t*90" : "600";
  return `crop=${W}:${H}:'${x}':'${y}'`;
}

function create({ dir, FFMPEG = "ffmpeg" }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (id) => path.join(dir, id + ".mp4"), meta = (id) => path.join(dir, id + ".json");
  const run = (args) => new Promise((ok, no) => execFile(FFMPEG, ["-v", "error", "-y", ...args], { windowsHide: true, timeout: 120000 }, (e, _o, err) => (e ? no(new Error(String(err || e.message).slice(0, 300))) : ok())));
  async function canvas() {
    const f = path.join(dir, "_texture.png");
    if (!fs.existsSync(f)) await run(["-f", "lavfi", "-i", "mandelbrot=s=1800x1800:start_scale=2:end_scale=2:end_pts=1,eq=contrast=1.4,noise=alls=40:allf=t", "-frames:v", "1", f]);
    return f;
  }
  const list = () => fs.readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")); } catch { return null; } }).filter(Boolean).sort((a, b) => a.move.localeCompare(b.move));
  const get = (id) => (/^[\w-]+$/.test(String(id)) && fs.existsSync(meta(id)) ? JSON.parse(fs.readFileSync(meta(id), "utf8")) : null);
  // make (or return) the clip for a move; refuses a move this generator cannot draw, and removes a clip that does not measure as the move
  async function make(move) {
    const vf = filterFor(move); if (!vf) throw Object.assign(new Error("Unknown camera move."), { status: 400 });
    const m = camera.MOVES[move];
    if ((m.axes.h && m.axes.h !== "any" ? 1 : 0) + (m.axes.v ? 1 : 0) + (m.axes.d ? 1 : 0) > 1 && !m.axes.d) { /* h + v together is fine */ }
    const id = "cam-" + move.replace(/_/g, "-"), old = get(id); if (old) return old;
    await run(["-loop", "1", "-framerate", "24", "-i", await canvas(), "-t", String(SECONDS), "-vf", vf, "-pix_fmt", "yuv420p", "-an", file(id)]);
    const path_ = (await clipcheck.measureCached(file(id), { FFMPEG, cacheDir: path.join(dir, "_qc") })).path;
    const check = camera.adherence({ move, speed: undefined }, path_);
    if (check.adherence != null && check.adherence < 70) { fs.rmSync(file(id), { force: true }); throw new Error(`The clip made for "${move}" did not measure as that move (${check.adherence}/100), so it was not kept.`); }
    const rec = { id, move, label: m.label, seconds: SECONDS, size: [W, H], source: "generated", content: "texture only: no people, faces, places, text or logos", rights: "original, made by this app", measured: check.adherence, madeAt: Date.now() };
    fs.writeFileSync(meta(id), JSON.stringify(rec, null, 1));
    return rec;
  }
  return { list, get, make, file, filterFor };
}
module.exports = { create, filterFor };
