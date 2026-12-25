// Figures on screen for narrated films. When the narrator says an amount, a percentage, a year or a measure, it appears
// as an animated card at that moment (a percentage also fills a bar). Drawn with HyperFrames + GSAP where they and a
// Chrome are present, and by FFmpeg (libass) otherwise or if that render fails: free, no model call, no setting. Only what the narration says in digits is ever shown; nothing is reworded or worked out.
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const FONT = path.join(__dirname, "..", "fonts", "Anton-Regular.ttf");
const SCALE = "(?:thousand|million|billion|trillion|lakh|crore)s?";
const UNIT = "(?:years?|days?|hours?|minutes?|people|km|kilometres?|kilometers?|miles?|metres?|meters?|feet|kg|kilograms?|tonnes?|tons?|times|degrees)";
const N = "\\d+(?:,\\d{2,3})*(?:\\.\\d+)?";
const FIGURE = new RegExp([
  `[$€£₹]\\s?${N}(?:\\s?${SCALE}\\b)?`, // money
  `\\b${N}\\s?(?:%|per ?cent\\b)`, // share
  `\\b${N}\\s${SCALE}\\b(?:\\s${UNIT}\\b)?`, // large amount
  `\\b${N}\\s?${UNIT}\\b`, // measure
  `\\b\\d{1,3}(?:,\\d{2,3})+\\b`, // grouped number
  `\\b(?:1[5-9]\\d\\d|20\\d\\d)\\b`, // year
].join("|"), "i");

// the first figure of a line -> { text, at (0..1 through the line), share (0..100, percentages only) } or null
function figure(line) {
  const s = String(line || ""), m = FIGURE.exec(s);
  if (!m) return null;
  const share = /%|per ?cent/i.test(m[0]) ? parseFloat(m[0].replace(/,/g, "")) : null;
  return { text: m[0].replace(/\s?per ?cent/i, "%").toUpperCase(), at: m.index / s.length, share: share !== null && share <= 100 ? share : null };
}

// said[i] = the spoken parts of scene i (scene time), at[i] / seconds[i] = where the scene sits in the film.
// One card a scene at most; a scene that already carries a title is left alone.
function plan({ said, at, seconds, texts = [] }) {
  const out = [];
  at.forEach((start, i) => {
    if (texts[i] && texts[i].style === "title") return;
    for (const part of said[i] || []) {
      if (part.kind !== "narration") continue;
      const f = figure(part.text);
      if (!f) continue;
      const end = start + seconds[i] - 0.1;
      const from = Math.max(start + 0.1, Math.min(end - 1.2, start + part.start + (part.end - part.start) * f.at - 0.1));
      const to = Math.min(end, from + 2.2);
      if (to - from >= 0.8) out.push({ scene: i, text: f.text, share: f.share, start: +from.toFixed(3), end: +to.toFixed(3) });
      break;
    }
  });
  return out;
}

const stamp = (t) => { const c = Math.round(t * 100); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, "0")}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`; };
function script(cards, W, H) {
  const base = Math.min(W, H), size = Math.round(base * 0.15), pad = Math.round(base * 0.024);
  const x = Math.round(W / 2), y = Math.round(H * 0.19), events = [];
  for (const c of cards) {
    const when = `${stamp(c.start)},${stamp(c.end)}`;
    const fit = Math.min(size, Math.round((W * 1.35) / Math.max(5, c.text.length)));
    events.push(`Dialogue: 1,${when},Figure,,0,0,0,,{\\an5\\pos(${x},${y})\\fs${fit}\\fad(120,200)\\fscx60\\fscy60\\t(0,200,\\fscx108\\fscy108)\\t(200,320,\\fscx100\\fscy100)}${c.text}`);
    if (c.share === null) continue;
    const wide = Math.round(W * 0.56), tall = Math.max(8, Math.round(base * 0.022)), left = x - Math.round(wide / 2), top = y + Math.round(size * 0.75);
    const bar = `m 0 0 l ${wide} 0 ${wide} ${tall} 0 ${tall}`;
    events.push(`Dialogue: 0,${when},Bar,,0,0,0,,{\\an7\\pos(${left},${top})\\fad(120,200)\\1c&H000000&\\1a&H60&\\p1}${bar}{\\p0}`);
    events.push(`Dialogue: 1,${when},Bar,,0,0,0,,{\\an7\\pos(${left},${top})\\fad(120,200)\\1c&H3FB6F4&\\fscx0\\t(150,900,0.5,\\fscx${c.share})\\p1}${bar}{\\p0}`);
  }
  return ["[Script Info]", "ScriptType: v4.00+", `PlayResX: ${W}`, `PlayResY: ${H}`, "ScaledBorderAndShadow: yes", "", "[V4+ Styles]",
    "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
    `Style: Figure,Anton,${size},&H00FFFFFF,&H00FFFFFF,&H30301408,&H00000000,0,0,0,0,100,100,0,0,3,${pad},0,5,0,0,0,1`,
    "Style: Bar,Anton,20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1",
    "", "[Events]", "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text", ...events, ""].join("\n");
}

// ---------------- HyperFrames: all the cards in one short transparent film, laid over the picture by FFmpeg ----------------
const ROOT = path.join(__dirname, "..", "node_modules");
const CHROMES = ["/usr/bin/chromium", "/usr/bin/chromium-browser", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
function engine() {
  const cli = path.join(ROOT, "hyperframes", "bin", "hyperframes.mjs"), gsap = path.join(ROOT, "gsap", "dist", "gsap.min.js");
  const chrome = [process.env.HYPERFRAMES_BROWSER_PATH, ...CHROMES].find((p) => p && fs.existsSync(p));
  return chrome && fs.existsSync(cli) && fs.existsSync(gsap) && Number(process.versions.node.split(".")[0]) >= 22 ? { cli, gsap, chrome } : null;
}
function page(cards, W, H, matte = false) {
  const base = Math.min(W, H);
  let from = 0;
  const slots = cards.map((c) => { const s = { ...c, from: +from.toFixed(3), len: +(c.end - c.start).toFixed(3) }; from += s.len; return s; });
  const body = slots.map((c, i) => {
    const size = Math.round(Math.min(base * 0.13, (W * 1.2) / Math.max(5, c.text.length)));
    return '<div id="c' + i + '" class="card clip" data-start="' + c.from + '" data-duration="' + c.len + '" data-track-index="0"><b style="font-size:' + size + 'px">' + c.text + "</b>" +
      (c.share === null ? "" : '<i><u style="width:' + c.share + '%"></u></i>') + "</div>";
  }).join("\n");
  const moves = slots.map((c, i) => {
    const id = '"#c' + i + '"';
    return "tl.fromTo(" + id + ",{opacity:0,scale:.6,y:30},{opacity:1,scale:1,y:0,duration:.45,ease:'back.out(1.8)'}," + c.from + ");" +
      (c.share === null ? "" : 'tl.fromTo("#c' + i + ' u",{scaleX:0},{scaleX:1,duration:.8,ease:"power3.out"},' + +(c.from + 0.2).toFixed(3) + ");") +
      "tl.to(" + id + ",{opacity:0,y:-18,duration:.22,ease:'power2.in'}," + +(c.from + c.len - 0.22).toFixed(3) + ");";
  }).join("\n");
  const html = '<!doctype html><html><head><meta charset="utf-8"><script src="gsap.min.js"></script><style>' +
    "@font-face{font-family:'Anton';src:url('Anton.ttf')}*{margin:0;padding:0;box-sizing:border-box}html,body{background:#000;overflow:hidden}" +
    "#root{position:relative;width:" + W + "px;height:" + H + "px;font-family:'Anton';color:#fff}" +
    ".card{position:absolute;left:0;right:0;top:" + Math.round(H * 0.19 - base * 0.1) + "px;display:flex;flex-direction:column;align-items:center}" +
    "b{font-weight:400;padding:.08em .35em;border-radius:" + Math.round(base * 0.03) + "px;background:rgba(8,20,48,.88);}" +
    "i{display:block;width:56%;height:" + Math.round(base * 0.026) + "px;margin-top:" + Math.round(base * 0.025) + "px;border-radius:99px;background:rgba(0,0,0,.55);overflow:hidden}" +
    "u{display:block;height:100%;background:#f4b63f;border-radius:99px;transform-origin:left}" +
    (matte ? '#root b,#root u{background:#fff!important;color:#fff!important}#root i{background:#8c8c8c!important}' : '') +
    '</style></head><body><div id="root" data-composition-id="cards" data-width="' + W + '" data-height="' + H + '" data-start="0" data-duration="' + from.toFixed(3) + '">\n' + body +
    "\n</div><script>const tl=gsap.timeline({paused:true});\n" + moves + "\nwindow.__timelines={cards:tl};</script></body></html>";
  return { html, slots };
}
// Transparent captures hung now and then in testing; plain ones never did. So the cards are drawn twice on black,
// as colour and as a matte (white where a card is), and FFmpeg joins them back into a picture with transparency.
// a plain render takes about ten seconds; one that has not finished in thirty is stuck (it happened in testing on Windows)
async function render(eng, work, fps) {
  return renderOnce(eng, work, fps);
}
function renderOnce(eng, work, fps, ms = 30000) {
  // the renderer gets only what it needs to run: none of the app's keys
  const env = { HYPERFRAMES_BROWSER_PATH: eng.chrome, HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1", HYPERFRAMES_NO_AUTO_INSTALL: "1", HYPERFRAMES_NO_CAPTURE_DOTENV: "1",
    // plain screenshot capture and no machine-wide lock (VD0 limits renders itself)
    PRODUCER_FORCE_SCREENSHOT: "true", PRODUCER_ENABLE_STREAMING_ENCODE: "false", HYPERFRAMES_RENDER_LOCK: "off" };
  for (const k of ["PATH", "Path", "HOME", "USERPROFILE", "TEMP", "TMP", "TMPDIR", "SystemRoot", "LOCALAPPDATA", "APPDATA", "ProgramFiles"]) if (process.env[k]) env[k] = process.env[k];
  return new Promise((resolve, reject) => execFile(process.execPath, [eng.cli, "render", work, "-o", path.join(work, "out.mp4"), "--format", "mp4", "--fps", String(fps), "--workers", "1", "--no-browser-gpu", "--quiet"],
    { env, cwd: work, timeout: ms, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (e, out, err) => (e ? reject(Object.assign(new Error((e.killed ? "timed out " : "") + String(err || out || e.message).slice(-300)), { killed: e.killed })) : resolve())));
}
async function hyper({ eng, cards, W, H, fps, run, dir, input, output }) {
  const root = path.join(dir, "cards");
  try {
    let slots = [];
    for (const matte of [false, true]) {
      const work = path.join(root, matte ? "matte" : "colour"), made = page(cards, W, H, matte);
      slots = made.slots;
      fs.mkdirSync(work, { recursive: true });
      fs.writeFileSync(path.join(work, "index.html"), made.html);
      fs.copyFileSync(eng.gsap, path.join(work, "gsap.min.js"));
      fs.copyFileSync(FONT, path.join(work, "Anton.ttf"));
      await render(eng, work, fps);
    }
    const t = (n) => n.toFixed(3), n = slots.length;
    const fc = ["[1:v]format=gbrp,split=" + n + slots.map((_, i) => "[c" + i + "]").join(""), "[2:v]format=gray,split=" + n * 2 + slots.map((_, i) => "[a" + i + "][b" + i + "]").join("")];
    slots.forEach((c, i) => {
      const cut = "trim=start=" + t(c.from) + ":duration=" + t(c.len) + ",setpts=PTS-STARTPTS+" + t(c.start) + "/TB";
      // colour drawn on black = colour x opacity; dividing by the matte gives the true colour back
      fc.push("[c" + i + "]" + cut + "[cc" + i + "]", "[a" + i + "]" + cut + "[aa" + i + "]", "[b" + i + "]" + cut + "[bb" + i + "]");
      fc.push("[cc" + i + "][aa" + i + "]unpremultiply[u" + i + "]", "[u" + i + "][bb" + i + "]alphamerge[k" + i + "]");
      fc.push((i ? "[v" + (i - 1) + "]" : "[0:v]") + "[k" + i + "]overlay=eof_action=pass:enable='between(t," + t(c.start) + "," + t(c.end) + ")'[v" + i + "]");
    });
    fc.push("[v" + (n - 1) + "]format=yuv420p[v]");
    await run(["-y", "-i", input, "-i", "cards/colour/out.mp4", "-i", "cards/matte/out.mp4", "-filter_complex", fc.join(";"), "-map", "[v]", "-map", "0:a?", ...ENCODE, "-c:a", "copy", "-movflags", "+faststart", output], dir);
  } finally { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch {} }
}
const ENCODE = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "19"];
async function ass({ cards, W, H, run, dir, input, output }) {
  fs.mkdirSync(path.join(dir, "type"), { recursive: true }); // libass reads every file in its font folder
  fs.copyFileSync(FONT, path.join(dir, "type", "Anton.ttf"));
  fs.writeFileSync(path.join(dir, "figures.ass"), script(cards, W, H));
  try {
    await run(["-y", "-i", input, "-vf", "ass=figures.ass:fontsdir=type,format=yuv420p", ...ENCODE, "-c:a", "copy", "-movflags", "+faststart", output], dir);
  } finally { fs.rmSync(path.join(dir, "figures.ass"), { force: true }); fs.rmSync(path.join(dir, "type"), { recursive: true, force: true }); }
}
// After a failure HyperFrames is left alone for half an hour, so a film never waits twice on a stuck renderer.
// VD0_GRAPHICS=ffmpeg turns it off for good (an operator setting, not a page option).
let restUntil = 0;
// input -> output with the cards on it; returns which engine drew them
async function draw(job, eng = process.env.VD0_GRAPHICS === "ffmpeg" || Date.now() < restUntil ? null : engine()) {
  if (eng) {
    try { await hyper({ ...job, eng }); return "hyperframes"; }
    catch (e) { restUntil = Date.now() + 30 * 60000; console.error("narration graphics: HyperFrames failed, drawing with FFmpeg (HyperFrames rests 30 minutes):", e.message.slice(0, 300)); }
  }
  await ass(job);
  return "ffmpeg";
}

module.exports = { figure, plan, script, page, engine, draw, renderOnce, FONT, ENCODE };
