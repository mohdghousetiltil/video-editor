"use strict";
// Folk-tale Short: a 60 second vertical story in a flat 2D hand-drawn look, told by a calm narrator.
// Method from the Zelva-style Shorts guide: script, voice, word times, shot table, locked style and cast,
// a still first for every clip, then each clip animated as four 2-second shots with hard cuts.
// Everything here is free and pure: it writes text, plans times and counts credits. Nothing is generated.

const STYLE = "Vertical 9:16 full-bleed frame from a flat 2D hand-drawn animated short film, French indie graphic novel style, " +
  "exactly the art style of the reference image when one is given. Black ink outlines on every shape, slightly wobbly hand-traced line. " +
  "Strictly flat matte gouache color fills with only one hard-edged shadow step, light paper grain over everything. " +
  "No gradients, no airbrush, no soft 3D shading, no glow or bloom, no depth-of-field blur, every plane sharp and graphic. " +
  "Characters have salmon pink skin with a flat coral blush patch on nose and cheeks and small black dot eyes.";

// the short version that goes inside a clip prompt, where the start frame already shows the style
const STYLE_CLIP = "Keep the exact art style of the start frame in every shot: black ink outlines, flat matte gouache color fills with one hard shadow step, " +
  "light paper grain, no gradients, no soft 3D shading, no glow, no blur. Characters: salmon pink skin with a coral blush on nose and cheeks, small dot eyes.";

const NO_TEXT = "No text, no letters, no writing, no border, no watermark.";

const NEGATIVE = "NEGATIVE: no text, letters, writing, subtitles, logos or watermarks. No 3D render, no photorealism, no anime, no natural beige skin, " +
  "no lens blur, no morphing or melting faces, no extra fingers, no flicker.";

const NO_MUSIC = "No speech, no narration, no singing, no music, no instruments, no drone, no background score.";

// ---- the script ----
const WORDS = [135, 190]; // lands near 60 seconds at a calm pace
const SCRIPT_RULES = [
  "FOLK-TALE SHORT: a 60 second spoken story, " + WORDS[0] + " to " + WORDS[1] + " words in all, told by a calm narrator.",
  "The hook is the very first line: a striking picture or an odd fact, never 'once upon a time'.",
  "Ask an open-loop question in the first five lines, so the viewer stays for the answer.",
  "Short lines, one idea per line, every line something that can be drawn.",
  "Include one or two lines of quoted dialogue to break up the narration.",
  "Save the twist for the last fifth of the script.",
  "State the moral plainly in the final line, in one sentence.",
].join(" ");

const words = (s) => String(s || "").match(/[A-Za-z0-9'’-]+/g) || [];
const lines = (s) => String(s || "").split(/\n+/).map((x) => x.trim()).filter(Boolean);

// does a script follow the recipe? Free: counts and patterns only.
function check(script) {
  const L = lines(script), n = words(script).length, notes = [];
  const out = { words: n, lines: L.length, seconds: Math.round(n / 2.72), ok: true, notes };
  if (n < WORDS[0]) notes.push(`${n} words is short: ${WORDS[0]} to ${WORDS[1]} lands near 60 seconds.`);
  if (n > WORDS[1]) notes.push(`${n} words is long: ${WORDS[0]} to ${WORDS[1]} lands near 60 seconds.`);
  const head = L.slice(0, 5).join(" ");
  if (!/\?/.test(head)) notes.push("Ask an open question in the first five lines so people stay for the answer.");
  if (L[0] && /^(once upon|long ago|there (once )?was|in a land)/i.test(L[0])) notes.push("The first line should be the hook, not 'once upon a time'.");
  if (!/["“”]/.test(script)) notes.push("Add a line of quoted dialogue to break up the narration.");
  const longLine = L.find((x) => words(x).length > 16);
  if (longLine) notes.push("Some lines are long: keep one idea per line.");
  out.ok = notes.length === 0;
  return out;
}

// what the film planner is told when this look is chosen: each scene is one 8 s clip of four 2 s shots
const PLAN_RULES = "FOLK-TALE SHORT (this look is chosen). These rules OVERRIDE the SHOT LENGTH, PROMPT CRAFT, SCENE PROMPT and the 60 to 95 word limit above. A calm narrator tells the whole story, so nobody speaks on screen. " +
  "Make most scenes exactly 8 seconds (a quiet beat may be 4; never over 10: a longer beat becomes two scenes). " +
  "The scene prompt (the 'p' field, 110 to 170 words) is written as timed 2-second shots with hard cuts, one SHOT line per 2 seconds: an 8 second scene has EXACTLY 4 SHOT lines (0.0 to 2.0s, 2.0 to 4.0s, 4.0 to 6.0s, 6.0 to 8.0s), a 4 second scene has 2. A scene with fewer SHOT lines than its length needs is wrong. " +
  "Each SHOT line says what is seen (a different picture each time: wide, then a hand or object, then a face, then a reaction) and ends with its own CAMERA: move (slow push in, tilt up, slide left, still close), so nothing is a still image. " +
  "Example for an 8 second scene: 'SHOT 1 (0.0 to 2.0s): wide view of the hall packed with children holding giant flowers. CAMERA: slow tilt up. SHOT 2 (2.0 to 4.0s): hard cut to the Boy alone holding a pot of bare dirt. CAMERA: slow push in. SHOT 3 (4.0 to 6.0s): hard cut to the Emperor walking past the flowers, frowning. CAMERA: slide left. SHOT 4 (6.0 to 8.0s): hard cut to a close view of the Emperor's slow smile. CAMERA: still close.' " +
  "Scene 1 shows the hook happening. Every recurring character is in the bible with exact face, hair, hat, clothes and colours; describe hats and hair exactly (a named hat shape, 'the same hat in every shot') because those are what drift. " +
  "Sound is only small effects that fit each shot; never write music, speech or singing into a scene prompt.";

// ---- the shot table ----
const CLIP = 8, SHOT = 2, MAX_CHEAP = 10;

// credits for one Omni 1.2 Flash clip: 3 a second up to 10 s, then the rate jumps (11 s = 36, 12 s = 42)
function credits(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return s <= MAX_CHEAP ? 3 * s : 36 + (s - 11) * 6;
}

// one beat of `len` seconds into clips of at most 10 s: 8 s first, the rest after (12 = 8 + 4, 11 = 8 + 3)
function splitBeat(len) {
  const L = Math.round(len);
  if (L <= MAX_CHEAP) return [Math.max(3, L)];
  const rest = L - CLIP;
  return rest >= 3 ? [CLIP, rest] : [L - 3, 3];
}

// the shots of a clip: one every 2 seconds, each a window [from, to) of the clip
function shotWindows(seconds) {
  const n = Math.max(1, Math.round(seconds / SHOT)), w = seconds / n;
  return Array.from({ length: n }, (_, i) => ({ from: +(i * w).toFixed(2), to: +((i + 1) * w).toFixed(2) }));
}

// turn the voice's line timings [{ text, start, end }] into clips. Clips are about 8 s and cut where a line ends, so every cut lands on the voice.
function shotTable(timings, total) {
  const T = (Array.isArray(timings) ? timings : []).filter((x) => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start).sort((a, b) => a.start - b.start);
  const end = total || (T.length ? T[T.length - 1].end : 0);
  if (!(end > 0)) return [];
  const beats = [];
  let from = 0;
  while (from < end - 0.5) {
    const want = from + CLIP;
    // the line end nearest to 8 s on, never shorter than 5 s and never beyond 12 s
    const cand = T.map((x) => x.end).filter((e) => e - from >= 5 && e - from <= 12);
    const cut = want >= end - 2 ? end : cand.length ? cand.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)) : Math.min(end, want);
    // whole seconds, since a video model takes whole-second clips; the next beat starts where this one ended
    const to = cut >= end - 0.5 ? from + Math.max(3, Math.round(end - from)) : from + Math.max(3, Math.round(cut - from));
    beats.push({ from, to });
    from = to;
  }
  const clips = [];
  for (const b of beats) {
    const said = T.filter((x) => x.start >= b.from - 0.05 && x.start < b.to - 0.05).map((x) => x.text);
    let at = b.from;
    for (const len of splitBeat(b.to - b.from)) {
      clips.push({ id: "C" + (clips.length + 1), from: +at.toFixed(2), seconds: len, voice: said.join(" / "), shots: shotWindows(len), credits: credits(len) });
      at += len;
    }
  }
  // a beat's voice sits on its first clip only
  let last = null;
  for (const c of clips) { if (last && c.voice && c.voice === last) c.voice = ""; else if (c.voice) last = c.voice; }
  return clips;
}

// a scene is as long as its shots: two seconds each, never over 10 (above that a clip costs more a second). Returns how many scenes changed.
function fitSeconds(plan) {
  let n = 0;
  for (const s of (plan && plan.scenes) || []) {
    const shots = (String(s.prompt || "").match(/SHOT \d/g) || []).length;
    if (!shots) continue;
    const want = Math.min(MAX_CHEAP, Math.max(4, shots * SHOT));
    if (Number(s.seconds) !== want) { s.seconds = want; n++; }
  }
  return n;
}

const sum = (clips) => clips.reduce((a, c) => a + c.credits, 0);

// ---- the locked cast ----
// CAST.txt: every character, written once, pasted word for word into every picture and clip prompt
function castBlock(characters) {
  const list = (Array.isArray(characters) ? characters : []).map((c) => {
    const name = String(c.name || "").trim().toUpperCase(), look = String(c.look || c.desc || "").trim().replace(/\s+/g, " ");
    return name && look ? `${name}: ${look}` : "";
  }).filter(Boolean);
  return list.join("\n");
}

// ---- prompts ----
// the picture a clip starts from (made first, on the image model; free on most plans)
function stillPrompt({ scene, cast }) {
  return [STYLE, String(scene || "").trim().replace(/\s+/g, " "), cast ? String(cast).replace(/\s*\n\s*/g, " ") : "", NO_TEXT].filter(Boolean).join(" ");
}

const t1 = (n) => n.toFixed(1);
// the clip prompt, in the six parts that held up in testing: header, style, cast, timed shots with a camera each, timed sound effects with a ban on music, and negatives.
// shots: [{ text, camera?, sfx? }] one per 2 s window. Hard cuts between them.
function clipPrompt({ seconds = CLIP, shots, cast }) {
  const win = shotWindows(seconds);
  const list = (Array.isArray(shots) ? shots : []).slice(0, win.length);
  const lines = list.map((s, i) => {
    const w = win[i];
    const body = String(s.text || "").trim().replace(/[.\s]+$/, "");
    return `SHOT ${i + 1} (${t1(w.from)} to ${t1(w.to)}s): ${i === 0 ? "the start frame, " : "hard cut to "}${body}. CAMERA: ${String(s.camera || "slow push in").trim().replace(/[.\s]+$/, "")}.`;
  });
  const sfx = list.map((s, i) => (s.sfx ? `${t1(win[i].from)}s ${String(s.sfx).trim().replace(/[.\s]+$/, "")}` : "")).filter(Boolean);
  return [
    `Vertical 9:16, ${seconds} seconds, ${list.length > 1 ? "multi shot " : ""}flat 2D hand-drawn animated film.`,
    STYLE_CLIP,
    cast ? String(cast).replace(/\s*\n\s*/g, " ") : "",
    lines.join(" "),
    "Hard cuts between shots. Every shot has its own smooth camera movement. Nothing is ever a still image.",
    `AUDIO: ${sfx.length ? sfx.join(", ") + ". " : "soft ambient sound effects that fit each shot. "}${NO_MUSIC}`,
    NEGATIVE,
  ].filter(Boolean).join(" ");
}

// ---- the edit ----
// Captions: 2 to 3 words at a time, solid mustard with a thick black outline, about 80% down. Same shape as lib/captions STYLE.
const CAPTIONS = { yellow: "F2C230", white: "F2C230", outline: "000000", font: "Anton", maxWords: 3, minShow: 0.35, size: { "9:16": 0.062, "16:9": 0.058, "1:1": 0.06 }, y: { "9:16": 0.8, "16:9": 0.84, "1:1": 0.82 } };
// the mix: clip sound effects about 35% under the voice, music about 14 dB under it, both ducked while the narrator speaks, mastered to -14 LUFS
const MIX = { sfx: 0.35, musicDb: -14, lufs: -14, duck: "threshold=0.02:ratio=10:attack=15:release=450" };

module.exports = { fitSeconds, PLAN_RULES, STYLE, STYLE_CLIP, NEGATIVE, NO_MUSIC, SCRIPT_RULES, WORDS, check, credits, splitBeat, shotWindows, shotTable, sum, castBlock, stillPrompt, clipPrompt, CAPTIONS, MIX };
