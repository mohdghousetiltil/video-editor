// Renders a shared timeline (lib/timeline.js) into an MP4 on the phone itself: the phone's own video hardware through
// WebCodecs, with the free Mediabunny library (no ffmpeg.wasm). Draws exactly what the server draws: the cut frame for
// frame, cover framing, the push-in on every other filmed shot, the product photo on its blurred copy with a slow push,
// cross-fades, the short black beat at hard cuts, captions and titles, the product card sliding in, then the voice,
// the shots' own sound and the music dipped under speech, faded and levelled. Nothing is uploaded from here; the
// caller (phone-jobs.js) decides when to render on the phone and sends the finished file back.
//
//   const { canRender, renderTimeline } = await import("/phone-render.js");
//   const can = await canRender(timeline);          // { ok, why }: when not ok, the server renders it as before
//   const blob = await renderTimeline(timeline, { onProgress: (p) => {}, signal });
const MB = "/vendor/mediabunny/1.66.8/mediabunny.min.mjs";
let mb = null;
const lib = async () => (mb ||= await import(MB));

// ---------- can this phone do it? (the server renders whenever the answer is no) ----------
export const LIMITS = { maxPixels: 1920 * 1080, maxSeconds: 90, minMemoryGB: 3, minCores: 4 };
export async function canRender(tl, env = {}) {
  const nav = env.navigator || (typeof navigator !== "undefined" ? navigator : {});
  const g = env.global || globalThis;
  if (!tl || tl.v !== 1) return { ok: false, why: "unknown timeline" };
  if (!g.VideoEncoder || !g.VideoDecoder || !g.AudioEncoder || !g.OffscreenCanvas) return { ok: false, why: "this browser has no WebCodecs" };
  if (tl.width * tl.height > LIMITS.maxPixels) return { ok: false, why: "above 1080p" };
  if (tl.seconds > LIMITS.maxSeconds) return { ok: false, why: "longer than " + LIMITS.maxSeconds + " s" };
  if (tl.look && !tl.look.lut) return { ok: false, why: "the colour look is made on the server" };
  if (tl.look) { try { if (!new g.OffscreenCanvas(1, 1).getContext("webgl2")) return { ok: false, why: "no WebGL2 for the colour look" }; } catch { return { ok: false, why: "no WebGL2 for the colour look" }; } }
  if (nav.deviceMemory && nav.deviceMemory < LIMITS.minMemoryGB) return { ok: false, why: "little memory" };
  if (nav.hardwareConcurrency && nav.hardwareConcurrency < LIMITS.minCores) return { ok: false, why: "few cores" };
  if (nav.connection && nav.connection.saveData) return { ok: false, why: "data saver is on" };
  try {
    const m = env.lib || (await lib());
    if (!(await m.canEncodeVideo("avc", { width: tl.width, height: tl.height }))) return { ok: false, why: "no H.264 encoder at this size" };
    if (!(await m.canEncodeAudio("aac"))) return { ok: false, why: "no AAC encoder" };
  } catch (e) { return { ok: false, why: "the encoder check failed" }; }
  return { ok: true, why: "" };
}

// ---------- drawing ----------
// the server's dip to black (ffmpeg xfade fadeblack), measured: the old shot is gone within the first fifth, the new one rises after
const DIP_OUT = [1, 0.894, 0.69, 0.451, 0.227, 0.071, 0.012, 0];
const DIP_IN = [0, 0, 0, 0, 0, 0, 0.023, 0.047, 0.063, 0.094, 0.125, 0.156, 0.195, 0.242, 0.289, 0.336, 0.391, 0.445, 0.5, 0.555, 0.617, 0.664, 0.719, 0.758, 0.797, 0.828, 0.859, 0.898, 0.93, 0.961, 1];
const curve = (table, p) => { const x = Math.min(1, Math.max(0, p)) * 30, i = Math.floor(x), f = x - i, v = (k) => (k < table.length ? table[k] : table[table.length - 1]); return v(i) + (v(i + 1) - v(i)) * f; };

const cover = (sw, sh, W, H) => { const k = Math.max(W / sw, H / sh); return [(W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k]; };
const contain = (sw, sh, W, H) => { const k = Math.min(W / sw, H / sh); return [sw * k, sh * k]; };

function drawVideo(ctx, src, W, H, punch) {
  if (!src) return;
  const sw = src.width, sh = src.height;
  let [x, y, w, h] = cover(sw, sh, W, H);
  if (punch) { const z = 1.14; x -= (w * z - w) / 2; y -= (h * z - h) * 0.3; w *= z; h *= z; } // ffmpeg: crop (iw-ow)/2, (ih-oh)*0.3
  ctx.drawImage(src, x, y, w, h);
}

function drawPhoto(ctx, img, W, H, p, titled) {
  ctx.save();
  const z = 1 + 0.07 * p; // the slow push, about the centre
  ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
  ctx.filter = `blur(${Math.round(24 * W / 1080)}px) brightness(0.88)`;
  const [bx, by, bw, bh] = cover(img.width, img.height, W, H); ctx.drawImage(img, bx - 30, by - 30, bw + 60, bh + 60);
  ctx.filter = "none";
  const [fw, fh] = contain(img.width, img.height, W * 0.9, H * (titled ? 0.58 : 0.7));
  ctx.drawImage(img, (W - fw) / 2, (H - fh) / 2 - (titled ? H * 0.08 : 0), fw, fh);
  ctx.restore();
}

// The server burns words in with libass, which sizes a font by its full height (OS/2 winAscent + winDescent), not its em:
// Anton's letters come out at 0.577 of the stated size, Arial's at 0.895. A line is one size tall, the baseline 81% down it.
const EM = { Anton: 2048 / (2876 + 674), Arial: 2048 / (1854 + 434) }, ASC = 0.81;
function textStyles(tl) {
  const o = (tl.style && tl.style.captions) || { position: "bottom", size: 88, margin: 380, color: "#ffffff", outline: "#000000", font: "Anton" };
  const k = tl.height / 1920, font = o.font === "Arial" ? "Arial" : "Anton";
  const pos = o.position || "bottom", side = Math.round(tl.width * 0.08);
  return {
    side, k,
    Caption: { font, size: Math.round(o.size * k), fill: o.color, stroke: o.outline, line: Math.max(2, Math.round(6 * k)), at: pos, margin: pos === "middle" ? 0 : Math.round(o.margin * k) },
    Title: { font, size: Math.round(112 * k), fill: "#ffffff", stroke: o.outline, line: Math.max(3, Math.round(7 * k)), at: "bottom", margin: Math.round(250 * k) },
    Sub: { font, size: Math.round(64 * k), fill: "#42D6D0", stroke: "#000000", line: Math.max(2, Math.round(5 * k)), at: "bottom", margin: Math.round(150 * k) },
    Label: { font, size: Math.round(58 * k), fill: "#ffffff", box: "#000000", pad: Math.max(6, Math.round(14 * k)) }, // libass border style 3: an opaque box in the outline colour
  };
}

function wrap(ctx, text, max) {
  const words = String(text).split(/\s+/), lines = []; let line = "";
  for (const w of words) { const t = line ? line + " " + w : w; if (line && ctx.measureText(t).width > max) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines;
}

function drawText(ctx, tl, st, ev, t) {
  const s = st[ev.style] || st.Caption;
  const fade = Math.min(1, (t - ev.from) / 0.22, (ev.to - t) / 0.16); // the same \fad(220,160) the server uses
  if (fade <= 0) return;
  ctx.save(); ctx.globalAlpha = Math.max(0, fade);
  ctx.font = `${(s.size * EM[s.font]).toFixed(1)}px "${s.font}", Impact, sans-serif`; ctx.textBaseline = "alphabetic"; ctx.lineJoin = "round";
  if (ev.pos || s.box) { // a label at a place: \pos is its bottom-left corner (alignment 1)
    const [x, y] = ev.pos || [st.side, tl.height * 0.4];
    const w = ctx.measureText(ev.text).width;
    ctx.fillStyle = s.box; ctx.fillRect(x - s.pad, y - s.size - s.pad, w + s.pad * 2, s.size + s.pad * 2);
    ctx.fillStyle = s.fill; ctx.fillText(ev.text, x, y - s.size * (1 - ASC));
    ctx.restore(); return;
  }
  const lines = wrap(ctx, ev.text, tl.width - st.side * 2), lh = s.size, total = lh * lines.length;
  const top = s.at === "top" ? s.margin : s.at === "middle" ? (tl.height - total) / 2 : tl.height - s.margin - total;
  ctx.textAlign = "center";
  lines.forEach((line, i) => {
    const y = top + i * lh + s.size * ASC;
    if (s.stroke) { ctx.strokeStyle = s.stroke; ctx.lineWidth = s.line * 2; ctx.strokeText(line, tl.width / 2, y); }
    ctx.fillStyle = s.fill; ctx.fillText(line, tl.width / 2, y);
  });
  ctx.restore();
}

function drawCard(ctx, card, img, t) {
  const pad = 12, inW = card.w - pad * 2, inH = card.h - pad * 2;
  const [w, h] = contain(img.width, img.height, inW, inH);
  const slide = Math.max(0, (card.from + card.slide - t) / card.slide); // slides in from the left, like the server's overlay
  const x = card.x - slide * (w + pad * 2 + card.x);
  ctx.fillStyle = "#161C2A"; ctx.fillRect(x, card.y, w + pad * 2, h + pad * 2);
  ctx.drawImage(img, x + pad, card.y + pad, w, h);
}

// ---------- the colour look ----------
// the server's own table (lib/grade.js bake), applied to each filmed frame on the graphics chip, plus the vignette.
// Photos of the product are never graded, as on the server.
async function makeGrader(tl, W, H, signal) {
  if (!tl.look || !tl.look.lut) return null;
  const text = await (await fetch(tl.look.lut, { signal })).text();
  const N = Number((text.match(/LUT_3D_SIZE\s+(\d+)/) || [])[1]) || 17;
  const nums = text.split("\n").filter((l) => /^[\d.\s-]+$/.test(l.trim()) && l.trim()).flatMap((l) => l.trim().split(/\s+/).map(Number));
  const data = new Uint8Array(N * N * N * 4);
  for (let i = 0; i < N * N * N; i++) { data[i * 4] = Math.round(nums[i * 3] * 255); data[i * 4 + 1] = Math.round(nums[i * 3 + 1] * 255); data[i * 4 + 2] = Math.round(nums[i * 3 + 2] * 255); data[i * 4 + 3] = 255; }
  const cv = new OffscreenCanvas(W, H), gl = cv.getContext("webgl2", { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
in vec2 p; out vec2 uv; void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o; uniform sampler2D img; uniform sampler3D lut; uniform float n; uniform float vig; uniform vec2 size;
void main() {
  vec3 c = texture(img, uv).rgb;
  c = texture(lut, c * ((n - 1.0) / n) + 0.5 / n).rgb;
  if (vig > 0.0) { vec2 d = (uv - 0.5) * size / length(size * 0.5); float k = cos(min(vig * length(d) * 2.0, 1.5707)); c *= k * k * k * k; }
  o = vec4(c, 1.0);
}`));
  gl.linkProgram(prog); gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tImg = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tImg);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const tLut = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, tLut);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, N, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.uniform1i(gl.getUniformLocation(prog, "img"), 0); gl.uniform1i(gl.getUniformLocation(prog, "lut"), 1);
  gl.uniform1f(gl.getUniformLocation(prog, "n"), N); gl.uniform1f(gl.getUniformLocation(prog, "vig"), tl.look.vignette || 0); gl.uniform2f(gl.getUniformLocation(prog, "size"), W, H);
  gl.viewport(0, 0, W, H);
  return (frame) => {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tImg);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return cv;
  };
}

// ---------- sound ----------
async function decodeAudio(url, signal) {
  const r = await fetch(url, { signal }); if (!r.ok) throw new Error("Could not fetch " + url);
  const buf = await r.arrayBuffer();
  const ctx = new OfflineAudioContext(2, 48000, 48000);
  try { return await ctx.decodeAudioData(buf); } catch { return null; } // a clip without a sound track
}

async function mixAudio(tl, signal) {
  const SR = 48000, total = tl.frames / tl.fps, n = Math.ceil(total * SR);
  // pass 1: the voice and the shots' own sound, cross-faded at transitions
  const ctx = new OfflineAudioContext(2, n, SR);
  const speech = []; // when someone speaks: the music dips under it
  const cache = new Map(), get = (u) => (cache.has(u) ? cache.get(u) : (cache.set(u, decodeAudio(u, signal)), cache.get(u)));
  await Promise.all(tl.clips.map(async (c, i) => {
    const start = c.at / tl.fps, len = c.frames / tl.fps;
    const jIn = (tl.joins || []).find((j) => j.k === i && j.frames > 0), jOut = (tl.joins || []).find((j) => j.k === i + 1 && j.frames > 0);
    const fadeIn = jIn ? jIn.frames / tl.fps : 0, fadeOut = jOut ? jOut.frames / tl.fps : 0;
    const play = async (url, from, at, dur) => {
      const b = await get(url); if (!b || dur <= 0) return;
      const s = ctx.createBufferSource(); s.buffer = b;
      const g = ctx.createGain(); s.connect(g).connect(ctx.destination);
      g.gain.setValueAtTime(fadeIn ? 0 : 1, start);
      if (fadeIn) g.gain.linearRampToValueAtTime(1, start + fadeIn);
      if (fadeOut) { g.gain.setValueAtTime(1, start + len - fadeOut); g.gain.linearRampToValueAtTime(0, start + len); }
      s.start(at, from, dur);
    };
    if (c.audio && c.audio.type === "native") { speech.push([start, start + len]); await play(c.src, c.in, start, len); }
    else if (c.audio && c.audio.type === "voice") { const d = c.audio.delay || 0; speech.push([start + d, start + len]); await play(c.audio.src, 0, start + d, len - d); }
  }));
  const voice = await ctx.startRendering();
  if (!tl.music || !tl.music.src) return finishAudio(voice, tl);
  const bed = await get(tl.music.src);
  if (!bed) return finishAudio(voice, tl);
  // the music's level follows how loud the voice really is (the server's rule: mean volume, the bed this many dB below it)
  let v = tl.music.volume;
  if (v == null) {
    const voiceDb = speech.length ? meanDb(voice) : null, musicDb = tl.music.musicDb;
    v = musicDb == null ? 0.2 : Math.min(2, Math.max(0.02, 10 ** (((voiceDb ?? -18) - (tl.music.below || 0) - musicDb) / 20)));
  }
  // pass 2: the voice track with the music under it
  const mix = new OfflineAudioContext(2, n, SR);
  const vs = mix.createBufferSource(); vs.buffer = voice; vs.connect(mix.destination); vs.start(0);
  const s = mix.createBufferSource(); s.buffer = bed; s.loop = true;
  const g = mix.createGain(); s.connect(g).connect(mix.destination);
  const low = v / Math.max(2, tl.music.duck ? tl.music.duck.ratio / 2 : 4), att = 0.08, rel = (tl.music.duck && tl.music.duck.release) || 0.4;
  g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(v, tl.music.fadeIn || 0.05);
  for (const [a, z] of speech.sort((x, y) => x[0] - y[0])) { // dips while someone speaks, comes back after
    g.gain.setValueAtTime(v, Math.max(0, a - att)); g.gain.linearRampToValueAtTime(low, a);
    g.gain.setValueAtTime(low, z); g.gain.linearRampToValueAtTime(v, Math.min(total, z + rel));
  }
  const fo = tl.music.fadeOut || 0.4; g.gain.setValueAtTime(v, Math.max(0, total - fo)); g.gain.linearRampToValueAtTime(0, total);
  s.start(0);
  return finishAudio(await mix.startRendering(), tl);
}

// mean volume in dB over the whole track, like ffmpeg's volumedetect
export function meanDb(buf) {
  let e = 0, k = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) e += d[i] * d[i]; k += d.length; }
  return e > 0 ? 10 * Math.log10(e / k) : null;
}

// the finish: a short fade at the end, then levelled near -14 LUFS (by loudness of the speech-weighted signal) with peaks under -1.5 dB
export function finishAudio(buf, tl) {
  const SR = buf.sampleRate, n = buf.length, chans = [...Array(buf.numberOfChannels)].map((_, c) => buf.getChannelData(c));
  const fo = Math.round(((tl.audio && tl.audio.fadeOut) || 0.3) * SR);
  const fi = Math.round(((tl.audio && tl.audio.fadeIn) || 0) * SR);
  for (const d of chans) for (let i = Math.max(0, n - fo); i < n; i++) d[i] *= (n - i) / fo;
  for (const d of chans) for (let i = 0; i < Math.min(fi, n); i++) d[i] *= i / fi;
  // mean square over 400 ms blocks, quiet blocks left out (a simple gate, like the loudness standard's)
  const block = Math.round(0.4 * SR), ms = [];
  for (let s = 0; s + block <= n; s += block / 2) { let e = 0; for (const d of chans) for (let i = s; i < s + block; i++) e += d[i] * d[i]; ms.push(e / (block * chans.length)); }
  const loud = ms.filter((m) => m > 1e-7);
  if (!loud.length) return buf;
  const mean = loud.reduce((a, b) => a + b, 0) / loud.length, lufs = -0.691 + 10 * Math.log10(mean) + 3; // stereo sum
  let peak = 0; for (const d of chans) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  const ceiling = 10 ** (((tl.audio && tl.audio.truePeak) || -1.5) / 20);
  // never louder than 4x, and never past the ceiling (quieter rather than distorted)
  const gain = Math.min(10 ** ((((tl.audio && tl.audio.loudness) || -14) - lufs) / 20), 4, peak > 0 ? ceiling / peak : 4);
  for (const d of chans) for (let i = 0; i < n; i++) d[i] *= gain;
  return buf;
}

// ---------- the render ----------
export async function renderTimeline(tl, { onProgress = () => {}, signal } = {}) {
  const M = await lib();
  const { W, H, fps } = { W: tl.width, H: tl.height, fps: tl.fps };
  const stop = () => { if (signal && signal.aborted) throw new DOMException("Stopped", "AbortError"); };
  // the server's caption font (fonts/Anton-Regular.ttf, OFL), so the words look the same
  if (![...document.fonts].some((f) => f.family.replace(/"/g, "") === "Anton" && f.status === "loaded")) {
    try { const f = new FontFace("Anton", "url(/fonts/Anton-Regular.ttf)"); await f.load(); document.fonts.add(f); } catch {}
  }

  // sources: each filmed clip read once, frame by frame at exactly the times the timeline asks for
  const inputs = [], images = new Map();
  const image = (u) => images.get(u) || (images.set(u, fetch(u, { signal }).then((r) => r.blob()).then((b) => createImageBitmap(b))), images.get(u));
  const frames = tl.clips.map((c) => {
    if (c.kind === "photo") return null;
    const input = new M.Input({ source: new M.UrlSource(c.src), formats: M.ALL_FORMATS }); inputs.push(input);
    const times = Array.from({ length: c.frames }, (_, i) => c.in + (i + 0.5) / fps);
    let it = null, last = null;
    return {
      async next() {
        if (!it) { const track = await input.getPrimaryVideoTrack(); if (!track) throw new Error("A clip has no picture."); const end = await track.computeDuration(); it = new M.CanvasSink(track, { width: W, height: H, fit: "cover", poolSize: 2 }).canvasesAtTimestamps(times.map((t) => Math.min(t, Math.max(0, end - 0.5 / fps)))); }
        const r = await it.next(); if (r.value && r.value.canvas) last = r.value.canvas; return last; // past the end: the last frame is held
      },
    };
  });
  for (const c of tl.clips) if (c.kind === "photo") await image(c.src);
  for (const c of tl.cards || []) await image(c.src);

  onProgress(0.02);
  const audio = await mixAudio(tl, signal); stop();
  onProgress(0.08);

  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext("2d", { alpha: false });
  const grade = await makeGrader(tl, W, H, signal), scratch = grade ? new OffscreenCanvas(W, H) : null, sctx = scratch && scratch.getContext("2d", { alpha: false });
  const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: "in-memory" }), target: new M.BufferTarget() });
  const video = new M.CanvasSource(canvas, { codec: "avc", bitrate: M.QUALITY_HIGH, keyFrameInterval: 2 });
  const sound = new M.AudioBufferSource({ codec: "aac", bitrate: 192000 });
  output.addVideoTrack(video, { frameRate: fps });
  output.addAudioTrack(sound);
  await output.start();

  const st = textStyles(tl), text = [...(tl.text || [])];
  const black = new Set((tl.black || []).flatMap((b) => Array.from({ length: b.frames }, (_, i) => b.at + i)));
  // each clip is painted once for every one of its frames, in order (during a transition two clips are painted per frame),
  // so each clip's reader simply gives its next frame
  try {
    for (let f = 0; f < tl.frames; f++) {
      stop();
      const t = f / fps, now = onScreen(tl, f);
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
      const paint = async (i, local, alpha) => {
        const c = tl.clips[i];
        ctx.globalAlpha = alpha;
        if (c.kind === "photo") drawPhoto(ctx, await image(c.src), W, H, local / Math.max(1, c.frames), c.titled);
        else if (grade) { sctx.fillStyle = "#000"; sctx.fillRect(0, 0, W, H); drawVideo(sctx, await frames[i].next(), W, H, c.punch); ctx.drawImage(grade(scratch), 0, 0); }
        else drawVideo(ctx, await frames[i].next(), W, H, c.punch);
        ctx.globalAlpha = 1;
      };
      if (now) {
        if (now.next) { // a transition: a dip goes through black, a flash through white, everything else cross-fades
          const dip = now.type === "dip", a = dip ? curve(DIP_OUT, now.mix) : 1, b = dip ? curve(DIP_IN, now.mix) : now.mix;
          await paint(now.i, now.local, a); await paint(now.i + 1, now.nextLocal, b);
          if (now.type === "flash") { ctx.globalAlpha = 1 - Math.abs(2 * now.mix - 1); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
        } else await paint(now.i, now.local, 1);
      }
      for (const card of tl.cards || []) if (t >= card.from && t <= card.to) drawCard(ctx, card, await image(card.src), t);
      for (const ev of text) if (t >= ev.from && t < ev.to) drawText(ctx, tl, st, ev, t);
      if (black.has(f)) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); } // drawn last, like the server: the beat is fully black
      await video.add(t, 1 / fps);
      if (f % 6 === 0) onProgress(0.08 + 0.88 * (f / tl.frames));
    }
    video.close();
    await sound.add(audio); sound.close();
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally { for (const i of inputs) i.dispose && i.dispose(); }
  onProgress(1);
  return new Blob([output.target.buffer], { type: "video/mp4" });
}

// what is on screen at frame f (the same rule as lib/timeline.js at()), with clip indexes
export function onScreen(tl, f) {
  for (let i = tl.clips.length - 1; i >= 0; i--) {
    const c = tl.clips[i];
    if (f < c.at) continue;
    if (f >= c.at + c.frames) return null;
    const j = (tl.joins || []).find((x) => x.k === i);
    if (j && j.frames > 0 && i > 0 && f < c.at + j.frames) return { i: i - 1, local: f - tl.clips[i - 1].at, next: true, nextLocal: f - c.at, mix: (f - c.at) / j.frames, type: j.type }; // 0 on the first frame of the join, as ffmpeg's xfade
    return { i, local: f - c.at };
  }
  return null;
}
