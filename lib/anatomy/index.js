// Anime Anatomy: muscle explainer films drawn in code (Chrome canvas + FFmpeg, scripts/render.mjs). Making one costs only
// the narrator's voice; the picture, music and sound effects are free. One film is one JSON plan (see SKILL.md).
// Nothing in a plan is ever run: it is read as data by the renderer and drawn on a canvas.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const md = require("../formats/mapdoc");

const RENDER = path.join(__dirname, "scripts", "render.mjs");
const MODEL = md.MODEL, VOICES = md.VOICES;
const MAX_BEATS = 40, MAX_BYTES = 60000;
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || "")) ? String(v) : d);
const text = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

// a plan from the user or the writer, reduced to what the renderer understands
function cleanPlan(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Object.assign(new Error("There is no plan to make."), { status: 400 });
  if (JSON.stringify(raw).length > MAX_BYTES) throw Object.assign(new Error("That plan is too long."), { status: 400 });
  const beats = (Array.isArray(raw.beats) ? raw.beats : []).slice(0, MAX_BEATS).map((b, i) => {
    const say = text(b && b.say, 220);
    if (!say) throw Object.assign(new Error(`Line ${i + 1} has no words.`), { status: 400 });
    const out = { say };
    if (b.tts) out.tts = text(b.tts, 260);
    if (Number.isFinite(+b.pause) && +b.pause >= 0 && +b.pause <= 3) out.pause = +b.pause;
    for (const k of ["shot", "shots"]) if (b[k] && typeof b[k] === "object") out[k] = JSON.parse(JSON.stringify(b[k]));
    return out;
  });
  if (!beats.length) throw Object.assign(new Error("The plan needs at least one line."), { status: 400 });
  if (!(beats[0].shot || beats[0].shots)) throw Object.assign(new Error("The first line needs a shot."), { status: 400 });
  const plan = { title: text(raw.title, 90) || "Muscle explainer", accent: hex(raw.accent, "#cfacff"), beats };
  if (raw.group && typeof raw.group === "object") plan.group = { number: Math.max(1, Math.min(99, +raw.group.number || 1)), of: Math.max(0, Math.min(99, +raw.group.of || 0)), name: text(raw.group.name, 24) };
  plan.character = { shorts: hex(raw.character && raw.character.shorts, "#11864a") };
  if (raw.colors && typeof raw.colors === "object") plan.colors = Object.fromEntries(Object.entries(raw.colors).slice(0, 20).filter(([, v]) => /^#[0-9a-f]{6}$/i.test(String(v))));
  for (const k of ["music", "sfx", "captions"]) if (raw[k] === false) plan[k] = false;
  return plan;
}

// what the writer is told: the format's own rules (SKILL.md) plus the answer shape
function planPrompt(topic) {
  const skill = fs.readFileSync(path.join(__dirname, "SKILL.md"), "utf8");
  const from = skill.indexOf("## Write a new episode"), to = skill.indexOf("## Vertical copy");
  const guide = skill.slice(from, to > from ? to : undefined);
  const example = fs.readFileSync(path.join(__dirname, "examples", "arms.json"), "utf8");
  return {
    system: "You write one episode of an anime anatomy muscle explainer, as ONE JSON object and nothing else. Follow this guide exactly: only use the views, muscles and shot keys it lists. " +
      "Use plain everyday words and only well-known, correct facts. 8 to 14 beats, each line 5 to 10 words. Do not write a \"voice\" key. Always open with a hook about the viewer's problem and end with a three-word rule.\n\n" + guide +
      "\n\nA finished example (do not copy its words):\n" + example,
    user: "Episode topic: " + text(topic, 200),
  };
}

// plan -> film. beatDir holds 0.mp3, 1.mp3... (one narrated file per line); without it the film is silent but timed by estimate
function render({ plan, dir, beatDir, out, sheet = false, width, limit, onProgress = () => {}, signal }) {
  dir = path.resolve(dir); out = path.resolve(out); if (beatDir) beatDir = path.resolve(beatDir); // the renderer runs from its own folder
  return new Promise((resolve, reject) => {
    fs.mkdirSync(dir, { recursive: true });
    const planFile = path.join(dir, "plan.json");
    fs.writeFileSync(planFile, JSON.stringify(plan));
    const args = [RENDER, "--plan", planFile, "--out", out];
    if (sheet) args.push("--sheet");
    else if (!beatDir) args.push("--silent");
    if (beatDir) args.push("--beat-audio", beatDir);
    if (width) args.push("--width", String(width));
    if (limit) args.push("--limit", String(limit));
    const p = spawn(process.execPath, args, { cwd: __dirname, windowsHide: true });
    let err = "", buf = "";
    const timer = setTimeout(() => p.kill(), 15 * 60 * 1000);
    if (signal) signal.addEventListener("abort", () => p.kill());
    p.stdout.on("data", (d) => {
      buf += d;
      for (const m of buf.matchAll(/frame (\d+)\/(\d+)/g)) onProgress(+m[1] / +m[2]);
      buf = buf.slice(-200);
    });
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(out)) return resolve(out);
      const msg = err.split("\n").map((l) => l.trim()).filter((l) => /^(Error|.*Error:|Unknown|Beat|Shot|The |Word)/.test(l)).slice(-2).join(" ") || err.trim().split("\n").pop() || "The renderer stopped.";
      reject(new Error(msg.replace(/^Error:\s*/, "").slice(0, 300)));
    });
  });
}

const voiceCost = (plan, perSecond) => md.voiceCost(plan.beats.map((b) => b.tts || b.say.replace(/(^|\s)[+\-^]/g, "$1")), perSecond);

module.exports = { MODEL, VOICES, MAX_BEATS, cleanPlan, planPrompt, render, voiceCost };
