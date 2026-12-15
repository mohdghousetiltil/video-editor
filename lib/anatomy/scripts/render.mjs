#!/usr/bin/env node
// Render an anime anatomy episode: plan JSON -> timeline -> Chrome canvas frames -> FFmpeg MP4.
// Everything runs on this computer. No network calls, no API keys.
// VD0: drawn with puppeteer-core (already a VD0 dependency); --beat-audio takes one voice file per beat (0.mp3, 1.mp3...) made by the app's narrator.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import * as V from './voice.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const { values: o } = parseArgs({
  options: {
    plan: { type: 'string' },
    out: { type: 'string' },
    sheet: { type: 'boolean' },
    still: { type: 'string' },
    width: { type: 'string' },
    fps: { type: 'string' },
    limit: { type: 'string' },
    silent: { type: 'boolean' },
    audio: { type: 'string' },
    'beat-audio': { type: 'string' },
    words: { type: 'string' },
    voice: { type: 'string' },
    rate: { type: 'string' },
    'save-words': { type: 'string' },
    doctor: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (o.help) {
  console.log(`node scripts/render.mjs [--plan file.json] [--out file]
  --sheet               one frame per shot, tiled into a JPG
  --still <seconds>     one frame as a JPG
  --width <px>          1920 (default), 1280, 960 for drafts
  --fps <n>             30 (default)
  --limit <seconds>     render only the start
  --silent              no sound track (timing still follows the voice)
  --audio <file>        your own voice-over instead of the computer voice
  --words <file.json>   exact word times [[start,end,"word"],...] for --audio
  --save-words <file>   write the word times that were used
  --voice <name>        speech voice (say -v '?' lists them on a Mac)
  --rate <wpm>          speech speed, default 188
  --doctor              check the requirements and exit`);
  process.exit(0);
}

const chromePath = [
  process.env.CHROME_PATH,
  process.env.HYPERFRAMES_BROWSER_PATH,
  process.env.ESTUDIO_CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].find((p) => p && fs.existsSync(p));

if (o.doctor) {
  const ok = (b) => (b ? 'ok ' : 'MISSING');
  const major = +process.versions.node.split('.')[0];
  const ff = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  const eng = V.engine();
  const impact = ['/System/Library/Fonts/Supplemental/Impact.ttf', '/Library/Fonts/Impact.ttf', '/usr/share/fonts/truetype/msttcorefonts/Impact.ttf', 'C:/Windows/Fonts/impact.ttf'].some((p) => fs.existsSync(p));
  let pw = true;
  try {
    await import('puppeteer-core');
  } catch {
    pw = false;
  }
  console.log(`${ok(major >= 20)} Node ${process.versions.node} (needs 20+)`);
  console.log(`${ok(pw)} puppeteer-core`);
  console.log(`${ok(chromePath)} Chrome or Chromium${chromePath ? ' at ' + chromePath : ' (install Chrome or set CHROME_PATH)'}`);
  console.log(`${ok(ff.status === 0 && /libx264/.test(ff.stdout))} FFmpeg with libx264`);
  console.log(`${eng ? 'ok ' : 'optional'} local speech: ${eng ? eng + (eng === 'say' ? ' (voice ' + V.pickVoice(eng) + ')' : '') : 'none (install espeak-ng, or use --audio / --silent)'}`);
  console.log(`${impact ? 'ok ' : 'optional'} Impact font${impact ? '' : ' (not found, the bundled Bebas Neue is used instead)'}`);
  process.exit(0);
}

const planFile = path.resolve(o.plan || path.join(root, 'examples/shoulders.json'));
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const name = path.basename(planFile, '.json');
const fps = +(o.fps || plan.fps || 30);
const W = +(o.width || (o.sheet ? 480 : 1920));
if (!(W >= 320 && W % 16 === 0)) throw Error('Use a width divisible by 16, for example 1920, 1280 or 960.');
if (!Array.isArray(plan.beats) || !plan.beats.length) throw Error('The plan needs a "beats" list.');
if (!(plan.beats[0].shot || plan.beats[0].shots)) throw Error('The first beat needs a shot.');

// ---------- muscles ----------
const KEYS = {
  chest: 'chest', pecs: 'chest',
  shoulders: 'shoulder', shoulder: 'shoulder', delts: 'shoulder', deltoid: 'shoulder', deltoids: 'shoulder',
  abs: 'abs', core: 'abs',
  obliques: 'side', oblique: 'side', serratus: 'side',
  back: 'back', lats: 'back', traps: 'back',
  biceps: 'biceps', bicep: 'biceps',
  triceps: 'triceps', tricep: 'triceps',
  forearms: 'arm', forearm: 'arm',
  quads: 'quads', quad: 'quads', quadriceps: 'quads', thighs: 'quads',
  hamstrings: 'hams', hamstring: 'hams', hams: 'hams',
  calves: 'calf', calf: 'calf',
  'front-delt': 'front-delt', 'side-delt': 'side-delt', 'rear-delt': 'rear-delt',
  side: 'side', arm: 'arm',
};
const SPOKEN = {
  chest: ['chest', 'pecs', 'pec'], shoulder: ['shoulder', 'shoulders', 'delts', 'delt', 'deltoid', 'deltoids'],
  abs: ['abs', 'core', 'stomach'], side: ['obliques', 'oblique', 'serratus'], back: ['back', 'lats', 'traps'],
  biceps: ['biceps', 'bicep'], triceps: ['triceps', 'tricep'], arm: ['forearms', 'forearm', 'grip'],
  quads: ['quads', 'quad', 'quadriceps', 'thighs'], hams: ['hamstrings', 'hamstring', 'hams'], calf: ['calves', 'calf'],
  'front-delt': ['front'], 'side-delt': ['side'], 'rear-delt': ['rear'],
};
const LABEL = { chest: 'CHEST', shoulder: 'DELTOID', abs: 'ABS', side: 'OBLIQUES', back: 'LATS', biceps: 'BICEPS', triceps: 'TRICEPS', arm: 'FOREARM', quads: 'QUADS', hams: 'HAMSTRINGS', calf: 'CALVES', 'front-delt': 'FRONT', 'side-delt': 'SIDE', 'rear-delt': 'REAR' };
const COLOR = { chest: '#fa4354', shoulder: '#c596ff', abs: '#19ece0', back: '#3c9dff', biceps: '#ffed41', triceps: '#ff9e2c', arm: '#fa81c1', quads: '#978bff', hams: '#f4bf3c', calf: '#fa5086', side: '#3fdb8e' };
const tone = (hex, k) => '#' + [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16)).map((v) => Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1))).map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
const colors = {};
for (const [k, v] of Object.entries(plan.colors || {})) {
  const key = KEYS[k];
  if (!key) throw Error(`Unknown muscle in colors: ${k}`);
  colors[key] = v;
}
const colorOf = (key) => colors[key] || COLOR[key] || (key.endsWith('-delt') ? tone(colors.shoulder || COLOR.shoulder, { 'front-delt': 1.12, 'side-delt': 0.86, 'rear-delt': 0.62 }[key]) : '#ffffff');
const keyOf = (n) => {
  const k = KEYS[String(n).toLowerCase()];
  if (!k) throw Error(`Unknown muscle "${n}". Use one of: ${Object.keys(KEYS).join(', ')}`);
  return k;
};
const MAIN = ['chest', 'shoulder', 'abs', 'side', 'back', 'biceps', 'triceps', 'arm', 'quads', 'hams', 'calf'];
const VIEWS = ['front', 'back', 'side', 'curl', 'raise', 'press', 'squat', 'lineup'];

// ---------- words ----------
const clean = (w) => w.toLowerCase().replace(/[^a-z0-9'-]/g, '');
const beats = plan.beats.map((b, i) => {
  if (!b.say) throw Error(`Beat ${i + 1} needs "say".`);
  const words = b.say.trim().split(/\s+/).map((tok) => {
    const m = /^([+\-^]?)(.*)$/.exec(tok);
    return { raw: m[2], text: m[2].replace(/[.,;:!?"“”]/g, '').toUpperCase(), color: { '+': 'gold', '-': 'red', '^': 'accent' }[m[1]] || 'white', beat: i };
  });
  return { ...b, i, words, speech: b.tts || words.map((w) => w.raw).join(' ') };
});
const words = beats.flatMap((b) => b.words);

// ---------- timing ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomy-'));
const eng = V.engine();
const rate = +(o.rate || plan.rate || 188);
const pauseOf = (b) => b.pause ?? plan.pause ?? 0.22;
let voiceTrack = null,
  mode;
if (o.words) {
  mode = 'words file';
  let list = JSON.parse(fs.readFileSync(o.words, 'utf8'));
  list = list.map((w) => (Array.isArray(w) ? { start: w[0], end: w[1] } : { start: w.start, end: w.end }));
  if (list.length !== words.length) throw Error(`The words file has ${list.length} words, the plan has ${words.length}. They must match one to one.`);
  list.forEach((w, i) => Object.assign(words[i], w));
  if (o.audio && !o.silent) voiceTrack = V.decode(o.audio);
} else if (o.audio) {
  mode = 'your recording';
  voiceTrack = V.decode(o.audio);
  V.align(words, voiceTrack).forEach((w, i) => Object.assign(words[i], w));
} else if (o['beat-audio']) {
  mode = 'the app narrator';
  const clips = [];
  let cursor = plan.start ?? 0.1;
  for (const b of beats) {
    const pcm = V.trim(V.decode(path.join(o['beat-audio'], `${b.i}.mp3`)));
    V.align(b.words, pcm).forEach((w, i) => Object.assign(b.words[i], { start: w.start + cursor, end: w.end + cursor }));
    clips.push([cursor, pcm]);
    cursor += pcm.length / V.RATE + pauseOf(b);
  }
  voiceTrack = new Float32Array(Math.ceil((cursor + 2) * V.RATE));
  for (const [t, pcm] of clips) voiceTrack.set(pcm, Math.round(t * V.RATE));
} else if (eng) {
  const voice = V.pickVoice(eng, o.voice || plan.voice);
  mode = `${eng}${voice ? ' ' + voice : ''} at ${rate} wpm`;
  const clips = [];
  let cursor = plan.start ?? 0.1;
  for (const b of beats) {
    const pcm = V.speak(b.speech, { eng, voice, rate, dir: tmp });
    V.align(b.words, pcm).forEach((w, i) => Object.assign(b.words[i], { start: w.start + cursor, end: w.end + cursor }));
    clips.push([cursor, pcm]);
    cursor += pcm.length / V.RATE + pauseOf(b);
  }
  voiceTrack = new Float32Array(Math.ceil((cursor + 2) * V.RATE));
  for (const [t, pcm] of clips) voiceTrack.set(pcm, Math.round(t * V.RATE));
} else {
  mode = 'estimated (no speech engine found)';
  let cursor = plan.start ?? 0.1;
  for (const b of beats) {
    for (const w of b.words) {
      const d = (V.weight(w.raw) * 175) / rate;
      Object.assign(w, { start: cursor, end: cursor + d });
      cursor += d + (/[.,!?;:]$/.test(w.raw) ? 0.12 : 0);
    }
    cursor += pauseOf(b);
  }
}
for (const b of beats) b.start = b.words[0].start;
const lastEnd = words[words.length - 1].end;
let duration = lastEnd + (plan.tail ?? 0.6);
if (voiceTrack && (o.audio || o.words)) duration = Math.max(duration, voiceTrack.length / V.RATE);
const end = Math.min(duration, +(o.limit || duration));

// ---------- shots ----------
const near = (names, a, b) => words.find((w) => w.start >= a - 0.15 && w.start < b - 0.1 && names.includes(clean(w.raw).replace(/'s$/, '')));
const atOf = (spec, shot, names, fallback) => {
  if (typeof spec === 'number') return shot.start + spec;
  if (typeof spec === 'string') {
    const w = near([spec.toLowerCase()], shot.start, shot.end);
    if (!w) console.warn(`Word "${spec}" not found inside shot at ${shot.start.toFixed(2)}s`);
    return w ? w.start - 0.03 : fallback;
  }
  const w = names && near(names, shot.start, shot.end);
  return w ? w.start - 0.03 : fallback;
};
const shots = [];
for (const b of beats) {
  const list = b.shots || (b.shot ? [b.shot] : []);
  list.forEach((spec, j) => {
    let start;
    if (spec.word != null) {
      const w = typeof spec.word === 'number' ? b.words[spec.word] : b.words.find((x) => clean(x.raw) === String(spec.word).toLowerCase());
      if (!w) throw Error(`Beat ${b.i + 1}: shot word "${spec.word}" not found.`);
      start = w.start - 0.06;
    } else start = j === 0 ? b.start - 0.08 : null;
    if (start == null) throw Error(`Beat ${b.i + 1}: every shot after the first needs "word".`);
    shots.push({ spec, start: shots.length ? start : 0, beat: b.i });
  });
}
for (let i = 1; i < shots.length; i++)
  if (shots[i].start < shots[i - 1].start + 0.25) {
    console.warn(`Shot ${i + 1} starts only ${(shots[i].start - shots[i - 1].start).toFixed(2)}s after the one before. Moved it later.`);
    shots[i].start = shots[i - 1].start + 0.25;
  }
shots.forEach((s, i) => (s.end = shots[i + 1]?.start ?? duration));

const events = [];
let litBefore = new Set();
const resolved = shots.map((sh, i) => {
  const p = sh.spec,
    view = p.view || 'front';
  if (!VIEWS.includes(view)) throw Error(`Shot ${i + 1}: unknown view "${view}". Use ${VIEWS.join(', ')}.`);
  const shot = { start: sh.start, end: sh.end, view, scene: view === 'lineup' ? 'lineup' : 'figure' };
  for (const k of ['ease', 'move', 'place', 'tempo', 'hold', 'lines', 'zoomFrom', 'focus', 'cards', 'pick', 'hud']) if (p[k] != null) shot[k] = p[k];
  const cam = p.camera ?? 'full';
  shot.camera = (Array.isArray(cam) ? cam : [cam]).map((c) => {
    if (typeof c !== 'object') return KEYS[c] ? KEYS[c] : c;
    return { ...c, on: c.on && KEYS[c.on] ? KEYS[c.on] : c.on };
  });
  if (shot.camera.length === 1) shot.camera.push({ ...(typeof shot.camera[0] === 'object' ? shot.camera[0] : { on: shot.camera[0] }), push: true });
  if (p.scan) {
    shot.scan = true;
    shot.scanAt = shot.start + 0.04;
    events.push({ t: shot.scanAt, kind: 'sweep' });
  }
  // Lights: on the spoken word when the muscle is named in this shot, else at the cut.
  const want = p.light === 'all' ? MAIN : [].concat(p.light || []);
  shot.lights = want.map((L) => {
    const o2 = typeof L === 'object' ? L : { to: L };
    const key = keyOf(o2.to);
    const carried = litBefore.has(key);
    const at = o2.at != null ? atOf(o2.at, shot) : carried || shot.scan ? shot.start - 1 : atOf(null, shot, SPOKEN[key], shot.start + 0.12);
    return { key, at, color: o2.color, off: o2.off != null ? shot.start + o2.off : undefined };
  });
  shot.leaders = (p.leaders || []).map((L, j) => {
    const key = keyOf(L.to);
    const label = (L.label || LABEL[key]).toUpperCase();
    const names = [clean(label.split(' ')[0]), ...SPOKEN[key]];
    const at = L.at != null ? atOf(L.at, shot) : atOf(null, shot, names, shot.start + 0.3 + 0.5 * j);
    if (!shot.lights.some((x) => x.key === key)) shot.lights.push({ key, at: litBefore.has(key) ? shot.start - 1 : at + 0.05 });
    events.push({ t: at + 0.3, kind: 'pop' });
    return { key, label, sub: L.sub ? String(L.sub).toUpperCase() : undefined, at, color: L.color || colorOf(key) };
  });
  const one = (x, extra = {}) => {
    if (!x) return undefined;
    const q = typeof x === 'object' ? x : { to: x };
    const key = keyOf(q.to);
    const at = q.at != null ? atOf(q.at, shot) : atOf(null, shot, SPOKEN[key], shot.start + 0.35);
    return { key, at, color: q.color || colorOf(key), ...extra, hold: q.hold ?? 1.8 };
  };
  shot.ring = one(p.ring);
  shot.arrow = one(p.arrow);
  if (shot.arrow) shot.arrow.color = p.arrow.color || '#ff4e77';
  shot.marks = (p.marks || []).map((M) => {
    const key = keyOf(M.to);
    const at = M.at != null ? atOf(M.at, shot) : atOf(null, shot, SPOKEN[key], shot.start + 0.4);
    events.push({ t: at, kind: 'pop' });
    return { key, at, kind: M.kind === 'check' ? 'check' : 'x', figure: M.figure, dx: M.dx, dy: M.dy };
  });
  if (p.stat) {
    const S = typeof p.stat === 'object' ? p.stat : { value: String(p.stat) };
    const at = S.at != null ? atOf(S.at, shot) : atOf(null, shot, [clean(String(S.value))], shot.start + 0.3);
    shot.stat = { value: String(S.value), label: S.label ? String(S.label).toUpperCase() : '', at, color: S.color || plan.accent || colorOf(want[0] ? keyOf(want[0]) : 'shoulder') };
    events.push({ t: at, kind: 'pop' });
  }
  if (p.title) {
    const T = typeof p.title === 'object' ? p.title : { text: p.title };
    const at = T.at != null ? atOf(T.at, shot) : shot.start + 0.15;
    shot.title = { text: String(T.text).toUpperCase(), kicker: T.kicker ? String(T.kicker).toUpperCase() : '', at, color: T.color || plan.accent || '#cfacff' };
    events.push({ t: at + (T.kicker ? 0.4 : 0.05), kind: 'pop' });
  }
  if (shot.ring) events.push({ t: shot.ring.at, kind: 'pop' });
  if (shot.arrow) events.push({ t: shot.arrow.at, kind: 'pop' });
  if (shot.pick) {
    shot.pickAt = p.pickAt != null ? atOf(p.pickAt, shot) : shot.start + 0.95;
    events.push({ t: shot.pickAt, kind: 'pop' });
  }
  if (shot.cards) for (let c = 0; c < shot.cards; c++) events.push({ t: shot.start + 0.3 + c * 0.065, kind: 'tick' });
  for (const L of shot.lights) if (L.at > shot.start + 0.05) events.push({ t: L.at, kind: 'pop' });
  if (i > 0) events.push({ t: shot.start, kind: 'whoosh' });
  litBefore = new Set(shot.lights.filter((L) => L.off == null).map((L) => L.key));
  const late = [...shot.leaders.map((L) => ['label ' + L.label, L.at]), ...shot.marks.map((M) => ['mark', M.at]), ['ring', shot.ring?.at], ['arrow', shot.arrow?.at], ['stat', shot.stat?.at]].filter(([, at]) => at != null && shot.end - at < 0.8);
  for (const [what, at] of late) console.warn(`Shot ${i + 1}: the ${what} shows only ${(shot.end - at).toFixed(2)}s before the cut. Sync it to an earlier word, or let the shot run into the next line.`);
  return shot;
});
events.sort((a, b) => a.t - b.t);
const sfx = events.filter((e, i) => e.kind !== 'pop' || !events.slice(0, i).some((f) => f.kind === 'pop' && e.t - f.t < 0.12));

// Caption groups: up to 6 words, broken after punctuation, never across beats.
const groups = [];
for (const b of beats) {
  let cur = [];
  const flush = () => cur.length && groups.push(cur) && (cur = []);
  b.words.forEach((w, j) => {
    cur.push(w);
    const chars = cur.reduce((u, x) => u + x.text.length + 1, 0);
    const left = b.words.length - j - 1;
    if (left && (cur.length >= 6 || chars >= 30 || (/[.,!?;:]$/.test(w.raw) && cur.length >= 2 && left >= 2))) flush();
  });
  flush();
}
const index = new Map(words.map((w, i) => [w, i]));
const film = {
  duration,
  colors,
  kit: { shorts: plan.character?.shorts || '#11864a' },
  accent: plan.accent || '#cfacff',
  scanTint: '#b388ff',
  group: plan.group ? { number: plan.group.number || 1, of: plan.group.of || 0, name: String(plan.group.name || '').toUpperCase() } : null,
  shots: resolved,
  words: words.map((w) => ({ start: w.start, end: w.end, text: w.text, color: w.color })),
  groups: groups.map((g, i) => {
    const next = groups[i + 1];
    const last = g[g.length - 1].end;
    const stop = next && next[0].start - last < 0.9 ? next[0].start - 0.02 : Math.min(duration, last + 0.5);
    return { start: g[0].start - 0.02, end: i === groups.length - 1 ? duration + 1 : stop, from: index.get(g[0]), to: index.get(g[g.length - 1]) + 1 };
  }),
};
if (plan.captions === false) film.groups = [];
if (o['save-words']) fs.writeFileSync(o['save-words'], JSON.stringify(words.map((w) => [+w.start.toFixed(3), +w.end.toFixed(3), w.raw])));
console.log(`${name}: ${beats.length} beats, ${resolved.length} shots, ${words.length} words, ${duration.toFixed(2)}s, timing from ${mode}`);

// ---------- render ----------
const out = path.resolve(o.out || (o.sheet ? `${name}-sheet.jpg` : o.still != null ? `${name}-${o.still}s.jpg` : `${name}.mp4`));
if (o.audio && out === path.resolve(o.audio)) throw Error('Pick an output path that is not your audio file.');
fs.mkdirSync(path.dirname(out), { recursive: true });
if (!chromePath) throw Error('Chrome or Chromium was not found. Set CHROME_PATH.');
const puppeteer = (await import('puppeteer-core')).default;
const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--disable-gpu', '--disable-dev-shm-usage', '--font-render-hinting=none', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
});
const ff = (...args) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args], { stdio: 'inherit' });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(e.message));
  await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
  for (const f of ['anatomy.js', 'film.js']) await page.addScriptTag({ content: fs.readFileSync(path.join(here, f), 'utf8') });
  const font = fs.readFileSync(path.join(root, 'assets/fonts/BebasNeue-Regular.ttf')).toString('base64');
  const info = await page.evaluate((film, font) => window.setup(film, font), film, font);
  if (!info.impact) console.warn('Impact is not installed. Captions use the bundled Bebas Neue.');
  const frame = async (t, w, q) => Buffer.from(await page.evaluate((t, w, q) => window.paint(t, w, q), t, w, q), 'base64');
  if (o.still != null) {
    fs.writeFileSync(out, await frame(+o.still, W, 0.95));
  } else if (o.sheet) {
    const dir = path.join(tmp, 'sheet');
    fs.mkdirSync(dir);
    let n = 0;
    for (const s of resolved) {
      const t = Math.min(s.end - 0.05, s.start + Math.max(0.7, 0.72 * (s.end - s.start)));
      fs.writeFileSync(path.join(dir, String(++n).padStart(3, '0') + '.jpg'), await frame(t, W, 0.9));
    }
    const cols = Math.min(4, n);
    ff('-i', path.join(dir, '%03d.jpg'), '-vf', `tile=${cols}x${Math.ceil(n / cols)}:padding=6:color=white`, '-frames:v', '1', '-q:v', '3', out);
  } else {
    let audio = [];
    if (!o.silent && (voiceTrack || plan.music !== false)) {
      const raw = V.mix({
        duration: end,
        voice: voiceTrack || new Float32Array(0),
        music: plan.music === false ? null : V.bed(end),
        sfx: plan.sfx === false ? null : V.effects(end, sfx),
        file: path.join(tmp, 'mix.raw'),
      });
      audio = ['-f', 'f32le', '-ar', String(V.RATE), '-ac', '1', '-i', raw];
    }
    const enc = spawn(
      'ffmpeg',
      [
        '-nostdin', '-v', 'error', '-y',
        '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', 'pipe:0',
        ...audio,
        '-map', '0:v',
        ...(audio.length ? ['-map', '1:a', '-af', 'loudnorm=I=-15:TP=-1.5:LRA=11,aresample=48000', '-c:a', 'aac', '-b:a', '192k', '-ac', '2'] : []),
        '-t', String(end),
        '-vf', 'scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-c:v', 'libx264', '-crf', '17', '-preset', 'veryfast', '-movflags', '+faststart',
        out,
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    const done = once(enc, 'close');
    enc.stdin.on('error', () => {});
    const n = Math.round(end * fps),
      t0 = Date.now();
    for (let i = 0; i < n; i++) {
      if (enc.stdin.destroyed) throw Error('FFmpeg stopped early');
      if (!enc.stdin.write(await frame(i / fps, W, 0.93))) await once(enc.stdin, 'drain');
      if (i % 150 === 0) console.log(`frame ${i}/${n}  ${Math.round((Date.now() - t0) / 1000)}s`);
    }
    enc.stdin.end();
    if ((await done)[0]) throw Error('FFmpeg failed');
  }
  console.log(out);
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
