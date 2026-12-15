// Local narration, word timing, music and sound effects. No network, no keys.
// Speech: macOS `say`, or espeak-ng / espeak elsewhere. Your own recording works too.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const RATE = 44100;
const has = (cmd) => spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd]).status === 0;

export function engine() {
  if (process.platform === 'darwin' && has('say')) return 'say';
  if (has('espeak-ng')) return 'espeak-ng';
  if (has('espeak')) return 'espeak';
  return null;
}

export function voices(eng) {
  if (eng !== 'say') return [];
  const out = execFileSync('say', ['-v', '?'], { encoding: 'utf8' });
  return out.split('\n').map((l) => l.split(/\s{2,}/)[0].trim()).filter(Boolean);
}

// The plan or --voice wins when installed. Otherwise a good stock voice.
export function pickVoice(eng, want) {
  if (eng !== 'say') return want || 'en-us';
  const list = voices(eng);
  if (want && list.includes(want)) return want;
  if (want) console.warn(`Voice "${want}" is not installed. Using a default voice.`);
  return ['Daniel', 'Samantha', 'Alex', 'Fred'].find((v) => list.includes(v));
}

export function decode(file) {
  const bytes = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], {
    maxBuffer: 1024 * 1024 * 1024,
  });
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4).slice();
}

export function trim(pcm) {
  let peak = 1e-6;
  for (const v of pcm) peak = Math.max(peak, Math.abs(v));
  const th = peak * 0.02;
  let a = 0,
    b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) < th) a++;
  while (b > a && Math.abs(pcm[b]) < th) b--;
  return pcm.slice(Math.max(0, a - 300), Math.min(pcm.length, b + 900));
}

let count = 0;
export function speak(text, { eng, voice, rate, dir }) {
  const file = path.join(dir, `line${++count}.${eng === 'say' ? 'aiff' : 'wav'}`);
  if (eng === 'say') execFileSync('say', [...(voice ? ['-v', voice] : []), '-r', String(rate), '-o', file, '--', text]);
  else execFileSync(eng, ['-v', voice || 'en-us', '-s', String(Math.round(rate * 0.95)), '-w', file, '--', text]);
  const pcm = trim(decode(file));
  if (pcm.length < RATE * 0.1) throw Error('No speech came out for: ' + text);
  return pcm;
}

// Rough spoken length of one written word, in seconds at a normal pace.
export function weight(raw) {
  return raw
    .split('-')
    .map((part) => {
      const w = part.toLowerCase().replace(/[^a-z0-9']/g, '');
      if (!w) return 0.05;
      let syl;
      if (/\d/.test(w)) syl = w.replace(/\D/g, '').length * 1.5 + 0.6;
      else {
        const v = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
        syl = Math.max(1, v ? v.length : 1);
      }
      return 0.05 + 0.16 * syl + 0.011 * w.length;
    })
    .reduce((a, b) => a + b, 0);
}
const ends = (w) => /[.,!?;:]$/.test(w);

// Find each word in a speech recording. Pauses in the audio are matched to the
// punctuation in the text, then each stretch of speech is split by word length.
export function align(words, pcm) {
  const hop = Math.round(RATE * 0.01),
    n = Math.floor(pcm.length / hop),
    db = new Float32Array(n);
  let peak = -120;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = 0; j < hop; j++) e += pcm[i * hop + j] ** 2;
    db[i] = 10 * Math.log10(e / hop + 1e-12);
    peak = Math.max(peak, db[i]);
  }
  const th = Math.max(peak - 33, -60);
  let segs = [],
    on = -1;
  for (let i = 0; i <= n; i++) {
    const sp = i < n && db[i] > th;
    if (sp && on < 0) on = i;
    if (!sp && on >= 0) segs.push([on, i]), (on = -1);
  }
  const merged = [];
  for (const sg of segs) {
    const last = merged[merged.length - 1];
    if (last && sg[0] - last[1] < 9) last[1] = sg[1];
    else merged.push([...sg]);
  }
  segs = merged.filter((sg) => sg[1] - sg[0] >= 4);
  if (!segs.length) segs = [[0, n]];
  segs = segs.map(([a, b]) => [a / 100, b / 100]);
  while (segs.length > words.length) {
    let best = 1;
    for (let i = 2; i < segs.length; i++) if (segs[i][0] - segs[i - 1][1] < segs[best][0] - segs[best - 1][1]) best = i;
    segs.splice(best - 1, 2, [segs[best - 1][0], segs[best][1]]);
  }
  const N = words.length,
    K = segs.length,
    W = words.map((w) => weight(w.raw)),
    cum = [0];
  for (const w of W) cum.push(cum[cum.length - 1] + w);
  const speech = segs.map(([a, b]) => b - a),
    sCum = [0];
  for (const d of speech) sCum.push(sCum[sCum.length - 1] + d);
  const k = sCum[K] / cum[N];
  const cost = (i, j, a, b) => {
    let c = 4 * Math.log((k * (cum[j] - cum[i])) / (sCum[b] - sCum[a])) ** 2;
    for (let g = a + 1; g < b; g++) c += Math.min(1.5, (segs[g][0] - segs[g - 1][1]) * 3);
    for (let q = i; q < j - 1; q++) if (ends(words[q].raw)) c += 0.3;
    if (j < N) c += ends(words[j - 1].raw) ? -0.6 : 0.4;
    return c;
  };
  const INF = 1e18,
    dp = Array.from({ length: N + 1 }, () => new Float64Array(K + 1).fill(INF)),
    from = Array.from({ length: N + 1 }, () => new Array(K + 1));
  dp[0][0] = 0;
  for (let i = 0; i < N; i++)
    for (let a = 0; a < K; a++) {
      if (dp[i][a] >= INF) continue;
      for (let j = i + 1; j <= Math.min(N, i + 16); j++)
        for (let b = a + 1; b <= Math.min(K, a + 10); b++) {
          const v = dp[i][a] + cost(i, j, a, b);
          if (v < dp[j][b]) (dp[j][b] = v), (from[j][b] = [i, a]);
        }
    }
  if (dp[N][K] >= INF) {
    // Fallback: spread words evenly over all speech.
    return spread(words, W, segs, 0, N, 0, K);
  }
  const out = new Array(N);
  let j = N,
    b = K;
  while (j > 0) {
    const [i, a] = from[j][b];
    spread(words, W, segs, i, j, a, b, out);
    (j = i), (b = a);
  }
  return out;
}
function spread(words, W, segs, i, j, a, b, out = new Array(words.length)) {
  const span = segs.slice(a, b),
    total = span.reduce((u, [x, y]) => u + y - x, 0),
    sum = W.slice(i, j).reduce((u, v) => u + v, 0);
  const at = (f) => {
    let left = f * total;
    for (const [x, y] of span) {
      if (left <= y - x + 1e-9) return x + left;
      left -= y - x;
    }
    return span[span.length - 1][1];
  };
  let acc = 0;
  for (let q = i; q < j; q++) {
    const s0 = at(acc / sum);
    acc += W[q];
    out[q] = { start: s0, end: at(acc / sum) };
  }
  return out;
}

// ---------- music and sound effects (all synthesized here) ----------
function rng(seed) {
  return () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296;
}
export function bed(duration) {
  const out = new Float32Array(Math.ceil(duration * RATE)),
    bpm = 92,
    beat = 60 / bpm,
    rnd = rng(7);
  const chords = [
    [55, 110, 164.81, 220, 261.63],
    [43.65, 87.31, 130.81, 174.61, 220],
    [65.41, 130.81, 196, 261.63, 329.63],
    [49, 98, 146.83, 196, 246.94],
  ];
  const tone = (t0, len, hz, amp, attack = 0.02, shape = 2.5, slide = 0) => {
    const a = Math.floor(t0 * RATE),
      m = Math.floor(len * RATE);
    let ph = 0;
    for (let i = 0; i < m && a + i < out.length; i++) {
      if (a + i < 0) continue;
      const x = i / m,
        f = hz + slide * x;
      ph += (2 * Math.PI * f) / RATE;
      out[a + i] += amp * Math.min(1, i / (attack * RATE)) * Math.pow(1 - x, shape) * Math.sin(ph);
    }
  };
  const bar = beat * 4;
  for (let b = 0; b * bar < duration; b++) {
    const ch = chords[Math.floor(b / 2) % 4];
    // Soft pad
    ch.slice(1).forEach((hz, i) => {
      tone(b * bar, bar * 1.05, hz, 0.022 - i * 0.003, 0.5, 0.6);
      tone(b * bar, bar * 1.05, hz * 1.004, 0.014 - i * 0.002, 0.6, 0.6);
    });
    for (let q = 0; q < 4; q++) {
      const t = b * bar + q * beat;
      tone(t, 0.42, ch[0], 0.16, 0.004, 2.2); // sub pulse
      if (q % 2 === 0) tone(t, 0.2, 130, 0.22, 0.001, 3, -90); // kick
      // pluck arpeggio
      tone(t + beat / 2, 0.35, ch[2 + (q % 3)] * 2, 0.018, 0.003, 3);
    }
    for (let e = 0; e < 8; e++) {
      const a = Math.floor((b * bar + (e * beat) / 2) * RATE);
      for (let i = 0; i < 1400 && a + i < out.length; i++) out[a + i] += (rnd() * 2 - 1) * 0.012 * Math.pow(1 - i / 1400, 6) * (e % 2 ? 1 : 0.6);
    }
  }
  return out;
}
export function effects(duration, events) {
  const out = new Float32Array(Math.ceil(duration * RATE)),
    rnd = rng(11);
  const put = (i, v) => {
    if (i >= 0 && i < out.length) out[i] += v;
  };
  for (const ev of events) {
    const a = Math.floor(ev.t * RATE);
    if (ev.kind === 'whoosh') {
      const m = Math.floor(0.42 * RATE),
        lead = Math.floor(0.3 * RATE);
      let lp = 0;
      for (let i = 0; i < m; i++) {
        const x = i / m,
          env = Math.sin(Math.PI * Math.pow(x, 0.8)) ** 2,
          c = 0.03 + 0.25 * Math.sin(Math.PI * x);
        lp += c * (rnd() * 2 - 1 - lp);
        put(a - lead + i, lp * env * 0.55);
      }
    } else if (ev.kind === 'pop') {
      const m = Math.floor(0.16 * RATE);
      let ph = 0;
      for (let i = 0; i < m; i++) {
        const x = i / m;
        ph += (2 * Math.PI * (720 + 520 * Math.min(1, x * 5))) / RATE;
        put(a + i, 0.16 * Math.pow(1 - x, 3) * Math.sin(ph) + (i < 140 ? (rnd() - 0.5) * 0.12 * (1 - i / 140) : 0));
      }
    } else if (ev.kind === 'sweep') {
      const m = Math.floor(1.0 * RATE);
      let ph = 0;
      for (let i = 0; i < m; i++) {
        const x = i / m;
        ph += (2 * Math.PI * (260 + 1500 * x * x)) / RATE;
        put(a + i, 0.05 * Math.sin(Math.PI * x) * Math.sin(ph) * (0.7 + 0.3 * Math.sin(i / 400)));
      }
    } else if (ev.kind === 'tick') {
      const m = Math.floor(0.05 * RATE);
      for (let i = 0; i < m; i++) put(a + i, 0.09 * Math.pow(1 - i / m, 4) * Math.sin((2 * Math.PI * 1900 * i) / RATE));
    }
  }
  return out;
}

// Voice on top, music ducked under it, effects in between. Returns a mono f32 file.
export function mix({ duration, voice, music, sfx, file }) {
  const n = Math.ceil(duration * RATE),
    out = new Float32Array(n);
  let vp = 1e-6;
  for (const v of voice) vp = Math.max(vp, Math.abs(v));
  const env = new Float32Array(n);
  let e = 0;
  for (let i = 0; i < n; i++) {
    const v = i < voice.length ? Math.abs(voice[i]) / vp : 0;
    e = v > e ? e + (v - e) * 0.01 : e * 0.99993;
    env[i] = e;
  }
  for (let i = 0; i < n; i++) {
    const duck = 1 - 0.55 * Math.min(1, env[i] * 3);
    let x = (i < voice.length ? (voice[i] / vp) * 0.82 : 0) + (music ? music[i] * 0.55 * duck : 0) + (sfx ? sfx[i] * 0.8 : 0);
    x = Math.tanh(x * 1.1) * 0.92;
    const tail = Math.min(1, (n - i) / (0.25 * RATE), i / 400);
    out[i] = x * tail;
  }
  fs.writeFileSync(file, Buffer.from(out.buffer));
  return file;
}
