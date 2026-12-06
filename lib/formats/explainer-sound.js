// The sound of a 2.5D Story Explainer: a mini-documentary, not a string of effects. This format's own audio policy,
// used only for its films (every other format keeps its own): narration first, one quiet music bed for the whole film,
// ambience only when one place dominates, and a sound effect only for a physical event seen in a shot. Everything is
// decided by fixed rules from the story plan: no model is asked, and nothing is generated.
const path = require("path");
const { spawn } = require("child_process");
const { mixStory, renderAmbience, fxFile, AMBIENCES } = require("../sound");
const { renderMood, MOODS } = require("../music");

// the one setting: quiet is the default, anything louder is the user's own choice
const MODES = {
  quiet: { label: "Quiet", sfx: "minimal", ambience: true, music: true, clips: false },
  rich: { label: "More effects", sfx: "rich", ambience: true, music: true, clips: false },
  nofx: { label: "No effects", sfx: "off", ambience: true, music: true, clips: false },
  voice: { label: "Voice only", sfx: "off", ambience: false, music: false, clips: false },
  clips: { label: "Keep clip sound", sfx: "minimal", ambience: true, music: true, clips: true },
};
const DEFAULT_MODE = "quiet";
const mode = (m) => (MODES[m] ? m : DEFAULT_MODE);
// the user asking for it in their own words
const wantsRich = (text) => /\b(sound[- ]rich|(more|rich|lots of|plenty of|heavy|add) (sound effects|sfx))\b/i.test(String(text || ""));

// levels, in dB under the narration's loudness (the narration is always the loudest thing)
const LEVELS = { music: 15, ambience: 27, essential: 11, optional: 17, target: -16, ceiling: -2 };

// ---------------- sound effects: what counts as a physical event ----------------
// [what it is, the effects that fit it, words that must be in the event, essential]
const EVENTS = [
  ["something breaks", ["glass-shatter"], /\b(shatter|smash|break|broke|crack)/i, true],
  ["something heavy falls or strikes", ["metal-clang", "thud", "body-fall"], /\b(fall|fell|drop|crash|strik|struck|slam|hit|clang|clatter|topple|collaps|land)/i, true],
  ["water splashes", ["water-pour", "waves"], /\b(splash|pour|plunge|spill|wave (crashes|breaks))/i, true],
  ["a door or lid moves", ["door-slam", "door-open", "door-creak", "door-knock"], /\b(door|gate|hatch|lid)\b.*\b(open|close|shut|slam|knock|creak)|\b(open|close|shut|slam|knock)\w*\b.*\b(door|gate|hatch|lid)\b/i, false],
  ["an explosion", ["explosion"], /\b(explod|explosion|blast|burst)/i, true],
  ["thunder or lightning", ["thunder"], /\b(thunder|lightning)/i, true],
  ["an object is set down", ["thud", "hit-soft", "metal-clang"], /\b(set(s|ting)? .*down|plac|put(s|ting)? .*(on|down)|rest(s|ing)? .*on|lays? )/i, false],
  ["a page or scroll turns", ["page-turn", "paper-rustle"], /\b(page|scroll|paper|parchment)\b.*\b(turn|unroll|flip|open)|\b(turn|unroll|flip)\w*\b.*\b(page|scroll|paper|parchment)\b/i, false],
  ["a switch or latch", ["click"], /\b(switch|latch|button|lock)\b/i, false],
  ["coins drop", ["coins"], /\bcoin/i, false],
];
const MINIMAL_NAMES = [...new Set(EVENTS.flatMap((e) => e[1]))];
const CAMERA = /\b(camera|cut|cuts|transition|zoom|pan|scene change|new shot)\b/i;
const NOTHING = /^(none|no|nothing|n\/?a|null|silent|silence|-)?\.?$/i;
const STOP = new Set("the and with from into onto over under that this their its his her she they then slowly visible visibly object shot scene begins begin moves move toward towards against while where which been being".split(" "));
const stems = (t) => new Set((String(t || "").toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, "").slice(0, 5)));
const seen = (shot) => [shot.idea, ...(shot.action || shot.timeline || []).map((x) => x.what), shot.acting && shot.acting.action].filter(Boolean).join(" ");

// is this effect allowed? -> { use, why, essential, linked, what }. shot = the shot it belongs to (its visible action).
function vet(fx, shot, sound = DEFAULT_MODE) {
  const rule = MODES[mode(sound)].sfx, no = (why) => ({ use: false, why, essential: false, linked: false, what: "" });
  if (!fx || !fx.name) return no("no effect planned");
  if (rule === "off") return no("sound effects are off for this film");
  const event = String(fx.event || "").trim();
  if (NOTHING.test(event)) return no("no physical event is described");
  if (CAMERA.test(event)) return no("it marks a cut or camera move, not something that happens");
  const fits = EVENTS.filter((e) => e[1].includes(fx.name)), hit = fits.find((e) => e[2].test(event));
  const shown = stems(seen(shot || {})), linked = [...stems(event)].some((w) => shown.has(w));
  if (rule === "rich") return { use: true, why: "you asked for more sound effects", essential: !!(hit && hit[3]), linked, what: hit ? hit[0] : event };
  if (!fits.length) return no(`"${fx.name}" is decoration or mechanical noise, which a quiet film leaves out`);
  if (!hit) return no(`the event does not sound like "${fx.name}"`);
  if (!linked) return no("the shot's visible action does not show this event");
  return { use: true, why: `seen in the shot: ${hit[0]}`, essential: hit[3], linked: true, what: hit[0] };
}

// ---------------- music and ambience ----------------
// soft pads made here from maths: no drums, no ticking, nothing low and booming
const pad = (chords, each, a = 0.07) => chords.map((c, k) => `(${c.map((f) => `${a}*(sin(2*PI*${f}*t)+0.6*sin(2*PI*${(f * 1.003).toFixed(3)}*t))`).join("+")})` +
  `*if(eq(floor(mod(t,${each * chords.length})/${each}),${k}),1,0)`).join("+");
const swell = (expr, each) => `(${expr})*(0.6-0.4*cos(2*PI*mod(t,${each})/${each}))`;
const BEDS = {
  documentary: { label: "Subtle documentary ambience", expr: swell(pad([[146.83, 220, 293.66, 349.23], [116.54, 233.08, 293.66, 349.23], [174.61, 220, 261.63, 349.23], [130.81, 196, 261.63, 329.63]], 6), 6), tone: "highpass=f=90,lowpass=f=1900,aecho=0.8:0.7:180|310:0.3|0.2" },
  mystery: { label: "Restrained tension", expr: swell(pad([[110, 164.81, 220, 261.63], [103.83, 155.56, 207.65, 261.63]], 8), 8), tone: "highpass=f=90,lowpass=f=1200,tremolo=f=0.25:d=0.25,aecho=0.8:0.7:240|390:0.3|0.2" },
  curious: { label: "Thoughtful, curious", expr: `${swell(pad([[196, 246.94, 293.66], [174.61, 220, 261.63]], 8, 0.05), 8)}+0.05*sin(2*PI*if(lt(mod(t,3),1),587.33,if(lt(mod(t,3),2),493.88,440))*t)*exp(-3.5*mod(t,1))*min(1,40*mod(t,1))`, tone: "highpass=f=110,lowpass=f=2400,aecho=0.8:0.6:160|280:0.3|0.18" },
  reflective: { label: "Gentle and reflective", expr: swell(pad([[130.81, 196, 261.63, 329.63], [110, 220, 261.63, 329.63], [87.31, 174.61, 220, 261.63], [98, 196, 246.94, 293.66]], 7), 7), tone: "highpass=f=80,lowpass=f=1500,aecho=0.8:0.7:200|340:0.3|0.2" },
  action: { label: "Controlled energy", expr: `(${pad([[146.83, 220, 293.66], [130.81, 196, 261.63], [116.54, 174.61, 233.08]], 4)})*(0.75-0.25*cos(2*PI*2*t))`, tone: "highpass=f=100,lowpass=f=2200,aecho=0.8:0.6:120|220:0.25|0.15" },
};
function bedFor(planMood, category) {
  const m = String(planMood || "");
  if (m === "none") return "none";
  if (m === "suspense") return "mystery";
  if (m === "chill" || m === "lofi") return "reflective";
  if (m === "epic" || m === "upbeat") return "action";
  const c = String(category || "");
  if (/history|ancient/.test(c)) return "documentary";
  if (/science|scientific|engineering|how it works/.test(c)) return "curious";
  if (/unusual/.test(c)) return "mystery";
  return "documentary";
}
const PLACES = [["rain", /\brain|monsoon|storm\b/i], ["ocean", /\b(sea|ocean|seabed|underwater|shore|beach|harbour|harbor)\b/i], ["fire", /\b(campfire|furnace|forge|hearth)\b/i],
  ["city", /\b(street|market|city|bazaar)\b/i], ["wind", /\b(desert|mountain|cliff|plain|steppe)\b/i], ["night", /\bnight\b/i], ["room", /\b(room|museum|study|workshop|library|hall|laboratory|lab|office|chamber)\b/i]];
// one bed for the whole film, only when one kind of place fills most of it (so it never jumps at a cut)
function ambienceFor(shots, worlds = []) {
  const share = {};
  let all = 0;
  for (const s of shots) {
    const w = worlds.find((x) => x.id === s.world), len = s.end - s.start;
    all += len;
    const kind = w && (PLACES.find(([, re]) => re.test(w.text || "")) || [])[0];
    if (kind) share[kind] = (share[kind] || 0) + len;
  }
  const top = Object.entries(share).sort((a, b) => b[1] - a[1])[0];
  return top && all && top[1] / all >= 0.7 ? top[0] : "none";
}

// ---------------- the sound plan of one film, before anything is mixed ----------------
// tl = the film's timeline (tl.sounds = the effects the story plan proposed); speech = [[from,to]] heard narration;
// chosen = what the user picked on the page: { music, ambience, sfx:false }, null where they left it alone
function design({ spec, tl, speech = [] }) {
  const sound = mode(spec.sound), m = MODES[sound], chosen = spec.chosen || {};
  const total = tl.duration, over = (a, b) => speech.some(([x, y]) => a < y && b > x);
  const events = tl.narration.map((n) => ({ type: "narration", description: n.text, action: n.shot, t: n.start, end: n.end, essential: true, overlapsNarration: false, used: true, why: "the voice leads" }));

  let music = { kind: "none", from: "setting", label: "No music" };
  if (chosen.music) music = chosen.music === "none" || !MOODS.includes(chosen.music) ? { kind: "none", from: "your choice", label: "No music" } : { kind: chosen.music, from: "your choice", label: chosen.music };
  else if (m.music) { const bed = bedFor(spec.music, spec.category); music = bed === "none" ? { kind: "none", from: "story plan", label: "No music" } : { kind: bed, from: "story", label: BEDS[bed].label }; }
  let ambience = { kind: "none", from: "setting" };
  if (chosen.ambience) ambience = { kind: AMBIENCES.includes(chosen.ambience) ? chosen.ambience : "none", from: "your choice" };
  else if (m.ambience) ambience = { kind: ambienceFor(tl.shots, spec.worlds), from: "story" };
  for (const [type, x] of [["music", music], ["ambience", ambience]]) if (x.kind !== "none") events.push({ type, description: x.label || x.kind, action: "the whole film", t: 0, end: total, essential: false, overlapsNarration: speech.length > 0, used: true, why: `one continuous bed (${x.from}), lowered under the voice` });

  // effects: judged one by one, then thinned so the film stays quiet
  const rich = m.sfx === "rich";
  const found = tl.sounds.map((s) => {
    const shot = spec.takes.flat().find((x) => x.id === s.shot) || {};
    const v = chosen.sfx === false ? { use: false, why: "you switched sound effects off", essential: false, linked: false } : vet({ name: s.fx, event: s.event }, shot, sound);
    return { type: "sfx", fx: s.fx, description: s.event || "", action: seen(shot).slice(0, 200), shot: s.shot, t: s.t, frame: s.frame, essential: v.essential, linked: v.linked, overlapsNarration: over(s.t, s.t + 0.8), used: v.use, why: v.why };
  });
  const cap = rich ? Infinity : Math.max(1, Math.round(total / 12)), gap = rich ? 0.6 : 3;
  const kept = [];
  for (const e of [...found].sort((a, b) => Number(b.essential) - Number(a.essential) || a.t - b.t)) {
    if (!e.used) continue;
    let why = "";
    if (!rich && !e.essential && e.overlapsNarration) why = "an optional sound that would sit on top of the words";
    else if (kept.some((k) => Math.abs(k.t - e.t) < gap)) why = "too close to another effect";
    else if (!rich && kept.some((k) => k.fx === e.fx)) why = "the same effect is already used once";
    else if (kept.length >= cap) why = `a quiet film of this length keeps at most ${cap}`;
    if (why) { e.used = false; e.why = why; } else kept.push(e);
  }
  events.push(...found);
  return { policy: sound, label: m.label, music, ambience, events: events.sort((a, b) => a.t - b.t), clipSound: m.clips };
}
const used = (d) => d.events.filter((e) => e.type === "sfx" && e.used);

// ---------------- measuring and mixing ----------------
function ffmpegLog(FFMPEG, args, cwd) {
  return new Promise((resolve) => {
    let err = "";
    const p = spawn(FFMPEG, ["-hide_banner", "-nostats", ...args], { cwd, windowsHide: true });
    p.stderr.on("data", (d) => (err += d));
    p.on("error", () => resolve(""));
    p.on("close", () => resolve(err));
  });
}
async function loudness(FFMPEG, file, cwd) {
  const log = await ffmpegLog(FFMPEG, ["-i", file, "-vn", "-af", "loudnorm=print_format=json", "-f", "null", "-"], cwd);
  const n = (k) => { const m = log.match(new RegExp(`"${k}"\\s*:\\s*"(-?[\\d.]+)"`)); return m ? +m[1] : null; };
  return { i: n("input_i"), tp: n("input_tp") };
}
async function peak(FFMPEG, file, cwd, span = []) {
  const log = await ffmpegLog(FFMPEG, [...span, "-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"], cwd);
  const m = log.match(/max_volume: (-?[\d.]+) dB/);
  return m ? +m[1] : null;
}
// where the voice is actually heard on the narration track
async function speechSpans(FFMPEG, file, cwd, total) {
  const log = await ffmpegLog(FFMPEG, ["-i", file, "-af", "silencedetect=noise=-40dB:d=0.35", "-f", "null", "-"], cwd);
  const a = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((x) => Math.max(0, +x[1])), b = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((x) => +x[1]);
  const out = [];
  let at = 0;
  a.forEach((s, i) => { if (s - at > 0.1) out.push([+at.toFixed(3), +s.toFixed(3)]); at = b[i] != null ? b[i] : total; });
  if (total - at > 0.1) out.push([+at.toFixed(3), +total.toFixed(3)]);
  return out;
}
const linear = (db) => +Math.min(8, Math.pow(10, db / 20)).toFixed(4);

async function renderBed(run, kind, dir, total) {
  if (!BEDS[kind]) return renderMood(run, kind, dir, total); // a mood the user picked by name
  const f = path.join(dir, `music-${kind}.m4a`);
  await run(["-y", "-f", "lavfi", "-i", `aevalsrc='${BEDS[kind].expr}':s=48000:d=${Math.ceil(total + 1)}`, "-af", `${BEDS[kind].tone},alimiter=limit=0.8:level=false`, "-ac", "2", "-c:a", "aac", "-b:a", "128k", path.basename(f)], dir);
  return f;
}

// the whole mix, once, on the merged film: voice, bed, ambience and the effects that passed; then one even level
async function mix({ run, dir, FFMPEG, spec, tl, narration, total, input = "final.mp4", output = "mixed.mp4" }) {
  const speech = narration ? await speechSpans(FFMPEG, narration, dir, total) : [];
  const d = design({ spec, tl, speech });
  const voice = narration ? await loudness(FFMPEG, narration, dir) : { i: null };
  const ref = voice.i != null && voice.i > -50 ? voice.i : -20, voicePeak = (narration && await peak(FFMPEG, narration, dir)) ?? -3;
  const bed = async (file, under) => { if (!file) return null; const l = await loudness(FFMPEG, file, dir); return l.i == null || l.i < -69 ? null : { file, volume: linear(ref - under - l.i), under }; };
  const music = await bed(d.music.kind === "none" ? null : await renderBed(run, d.music.kind, dir, total), LEVELS.music);
  const ambience = await bed(d.ambience.kind === "none" ? null : await renderAmbience(run, d.ambience.kind, dir, total), LEVELS.ambience);
  const cues = [];
  for (const [k, e] of used(d).entries()) {
    const f = fxFile(e.fx), p = f ? await peak(FFMPEG, f, dir) : null;
    const want = voicePeak - (e.essential ? LEVELS.essential : LEVELS.optional);
    cues.push({ fx: e.fx, t: e.t, take: k, gain: p == null ? 0.2 : Math.min(1, linear(want - p)) });
  }
  await mixStory(run, dir, { input, output: "premix.mp4", total, cues, hasVoice: !!narration, narration,
    style: { music, ambience, duck: "threshold=0.03:ratio=2.2:attack=60:release=700", fadeIn: 0.12, fadeOut: 0.6 } });
  // one gain for the whole film (no pumping, the quiet moments stay quiet), with a soft ceiling
  const pre = await loudness(FFMPEG, "premix.mp4", dir);
  let gain = pre.i == null || pre.i < -69 ? 0 : LEVELS.target - pre.i;
  if (pre.tp != null) gain = Math.min(gain, LEVELS.ceiling + 3 - pre.tp);
  await run(["-y", "-i", "premix.mp4", "-af", `volume=${gain.toFixed(2)}dB,alimiter=limit=${linear(LEVELS.ceiling - 0.3)}:attack=5:release=120:level=false,aresample=48000`, "-map", "0:v", "-map", "0:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", output], dir);
  require("fs").rmSync(path.join(dir, "premix.mp4"), { force: true });
  const end = await loudness(FFMPEG, output, dir);
  const levels = { narration: voice.i, film: end.i, peak: end.tp, musicUnderVoice: music ? music.under : null, ambienceUnderVoice: ambience ? ambience.under : null,
    firstMoment: await peak(FFMPEG, output, dir, ["-t", "0.04"]), lastMoment: await peak(FFMPEG, output, dir, ["-ss", Math.max(0, total - 0.06).toFixed(3)]) };
  return { ...d, speech, levels };
}

// warnings only: they say what may be wrong; nothing is changed or remade because of them
function check(d, total) {
  const out = [], fx = used(d), warn = (from, to, text, change) => out.push({ area: "sound", from, to, text, change });
  if (fx.length > Math.max(1, Math.ceil(total / 8))) warn(0, total, `${fx.length} sound effects in ${Math.round(total)} s is busy for a documentary.`, "Set Sound to Quiet and stitch again (no new video).");
  fx.forEach((e, i) => {
    if (i && e.t - fx[i - 1].t < 1) warn(fx[i - 1].t, e.t + 0.5, `"${fx[i - 1].fx}" and "${e.fx}" overlap.`, "Keep one of them.");
    if (!e.linked) warn(e.t, e.t + 0.5, `"${e.fx}" has no matching visible action in its shot.`, "Check it against the picture, or switch sound effects off and stitch again.");
  });
  const l = d.levels || {};
  if (l.musicUnderVoice != null && l.musicUnderVoice < 10) warn(0, total, "The music is close to the narration's level.", "Choose Quiet and stitch again.");
  if (l.peak != null && l.peak > -0.8) warn(0, total, `The sound peaks at ${l.peak} dB and may clip.`, "Stitch again; if it stays, lower the loudest effect.");
  if (l.film != null && l.film > -12) warn(0, total, `The film is very loud (${l.film} LUFS).`, "Stitch again with fewer effects.");
  if (l.firstMoment != null && l.firstMoment > -20) warn(0, 0.1, "The sound starts abruptly.", "Stitch again; check the first word is not cut.");
  if (l.lastMoment != null && l.lastMoment > -30) warn(Math.max(0, total - 0.2), total, "The sound ends abruptly.", "Give the last shot a moment after the final word.");
  return out;
}

module.exports = { MODES, DEFAULT_MODE, LEVELS, EVENTS, MINIMAL_NAMES, BEDS, mode, wantsRich, vet, bedFor, ambienceFor, design, used, mix, check, loudness, speechSpans };
