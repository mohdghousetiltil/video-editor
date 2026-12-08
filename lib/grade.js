// Colour grading and shot matching. Free and deterministic: every colour decision is calculated here, baked into a 3D LUT
// and applied by ffmpeg in one pass; only vignette, bloom, sharpening and grain (which need neighbouring pixels) are
// ffmpeg filters. The source file is never changed.
//
// Colour spaces: input and output are SDR Rec.709 (treated with the sRGB transfer curve, as a screen shows it).
// Exposure, white balance and shot matching happen in linear light; saturation, vibrance, hue ranges and split toning
// in OKLab; contrast, tone ranges, lift/gamma/gain/offset and curves on the encoded signal, as graders expect them.
// HDR footage is refused, never treated as SDR.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const VERSION = 1; // raise when the maths changes, so previews are made again
const RANGES = { red: 29, orange: 60, yellow: 100, green: 142, cyan: 195, blue: 264, purple: 305, magenta: 340 }; // OKLCh hues

// ---------- settings ----------
// key -> [label, min, max, default, step, group]
const PARAMS = {};
const add = (group, key, label, min = -100, max = 100, def = 0, step = 5) => (PARAMS[key] = [label, min, max, def, step, group]);
for (const [k, l] of [["exposure", "Exposure"], ["contrast", "Contrast"], ["temperature", "Temperature"], ["tint", "Tint"], ["saturation", "Saturation"], ["vibrance", "Vibrance"]]) add("Basic", k, l);
for (const [k, l] of [["highlights", "Highlights"], ["shadows", "Shadows"], ["whites", "Whites"], ["blacks", "Blacks"]]) add("Tone", k, l);
for (const [k, l] of [["lift", "Lift"], ["gamma", "Gamma"], ["gain", "Gain"], ["offset", "Offset"]]) for (const [c, n] of [["r", "red"], ["g", "green"], ["b", "blue"]]) add("Lift, gamma, gain, offset", `${k}_${c}`, `${l} ${n}`);
for (const [c, n] of [["m", "All"], ["r", "Red"], ["g", "Green"], ["b", "Blue"]]) for (const [pt, l] of [["lo", "shadows"], ["mid", "middle"], ["hi", "lights"]]) add("Curves", `curve_${c}_${pt}`, `${n} ${l}`);
for (const r of Object.keys(RANGES)) for (const [k, l] of [["h", "hue"], ["s", "saturation"], ["l", "lightness"]]) add("Colour ranges (HSL)", `hsl_${r}_${k}`, `${r[0].toUpperCase() + r.slice(1)} ${l}`);
add("Split tone", "shadowHue", "Shadow hue", 0, 360, 220); add("Split tone", "shadowAmount", "Shadow amount", 0, 100);
add("Split tone", "lightHue", "Highlight hue", 0, 360, 60); add("Split tone", "lightAmount", "Highlight amount", 0, 100);
for (const [k, l] of [["vignette", "Vignette"], ["bloom", "Bloom"], ["sharpen", "Sharpening"], ["grain", "Film grain"]]) add("Finish", k, l, 0, 100);

function clean(given = {}) {
  return Object.fromEntries(Object.entries(PARAMS).map(([k, p]) => {
    const v = Number(given?.[k]);
    return [k, given?.[k] === "" || given?.[k] == null || !Number.isFinite(v) ? p[3] : Math.min(p[2], Math.max(p[1], v))];
  }));
}
// only what differs from the defaults (what gets stored)
const changed = (p) => Object.fromEntries(Object.entries(clean(p)).filter(([k, v]) => v !== PARAMS[k][3]));

// ---------- presets: parameter sets, nothing else ----------
const P = (label, params) => ({ label, params });
const PRESETS = {
  "teal-orange": P("Cinematic teal & orange", { contrast: 18, saturation: 5, shadowHue: 215, shadowAmount: 40, lightHue: 62, lightAmount: 28, hsl_orange_s: 5, blacks: -8, highlights: -10, vignette: 20, bloom: 15 }),
  "film-print": P("Film print", { contrast: 22, saturation: -8, blacks: -10, highlights: -18, curve_m_lo: -8, curve_b_lo: 6, lightHue: 75, lightAmount: 15, shadowHue: 230, shadowAmount: 12, grain: 18 }),
  analog: P("Analog film", { contrast: -5, saturation: -10, blacks: 25, highlights: -20, temperature: 8, hsl_green_h: -20, hsl_green_s: -20, curve_b_lo: 10, grain: 40, vignette: 18 }),
  "dark-moody": P("Dark & moody", { exposure: -15, contrast: 15, saturation: -22, shadows: -20, highlights: -15, temperature: -8, shadowHue: 225, shadowAmount: 22, vignette: 40 }),
  luxury: P("Luxury commercial", { contrast: 14, saturation: -6, whites: 8, blacks: -12, highlights: -8, temperature: 4, lightHue: 80, lightAmount: 10, sharpen: 20, bloom: 12 }),
  documentary: P("Documentary natural", { contrast: 6, vibrance: 8, highlights: -10, shadows: 8, sharpen: 10 }),
  vintage: P("Vintage", { contrast: -10, saturation: -25, temperature: 18, tint: 4, blacks: 28, whites: -18, curve_b_hi: -14, hsl_red_h: 8, grain: 30, vignette: 30 }),
  horror: P("Horror", { exposure: -12, contrast: 28, saturation: -45, tint: -18, temperature: -10, shadows: -25, hsl_red_s: 35, shadowHue: 160, shadowAmount: 25, vignette: 55, grain: 20 }),
  cyberpunk: P("Neon cyberpunk", { contrast: 20, vibrance: 30, shadowHue: 285, shadowAmount: 45, lightHue: 200, lightAmount: 30, hsl_blue_s: 25, hsl_magenta_s: 25, hsl_green_s: -40, bloom: 40 }),
  travel: P("Travel & lifestyle", { exposure: 5, contrast: 10, vibrance: 28, temperature: 6, shadows: 15, highlights: -12, hsl_blue_s: 12, hsl_green_s: 8, sharpen: 15 }),
  pastel: P("Soft pastel", { exposure: 8, contrast: -22, saturation: -15, blacks: 28, highlights: -10, shadows: 18, shadowHue: 280, shadowAmount: 14, lightHue: 40, lightAmount: 14, bloom: 18 }),
  "bleach-bypass": P("Bleach bypass", { contrast: 40, saturation: -55, whites: 10, blacks: -18, sharpen: 25, grain: 15 }),
  noir: P("Noir", { saturation: -100, contrast: 35, blacks: -20, shadows: -15, whites: 10, vignette: 40, grain: 22 }),
  sunset: P("Warm sunset", { temperature: 32, tint: 6, contrast: 10, vibrance: 15, highlights: -12, lightHue: 55, lightAmount: 30, shadowHue: 320, shadowAmount: 10, bloom: 20 }),
  winter: P("Cool winter", { temperature: -30, saturation: -12, exposure: 4, contrast: 8, shadowHue: 235, shadowAmount: 22, hsl_orange_s: 8, highlights: -6 }),
  "music-video": P("Music video", { contrast: 28, saturation: 18, shadowHue: 270, shadowAmount: 25, lightHue: 30, lightAmount: 18, bloom: 35, vignette: 25, sharpen: 15 }),
  "clean-social": P("Clean social", { exposure: 8, contrast: 8, vibrance: 15, shadows: 15, highlights: -8, whites: 8, sharpen: 18 }),
  beauty: P("Beauty & skincare", { exposure: 8, contrast: -6, shadows: 18, highlights: -12, temperature: 4, tint: 3, hsl_orange_l: 6, hsl_orange_s: -6, hsl_red_s: -4, bloom: 15 }),
  food: P("Food commercial", { exposure: 5, contrast: 14, temperature: 14, vibrance: 20, hsl_orange_s: 12, hsl_red_s: 10, hsl_yellow_s: 10, hsl_green_s: 8, sharpen: 30 }),
  sports: P("Sports & action", { contrast: 30, vibrance: 22, whites: 10, blacks: -15, temperature: -4, sharpen: 40, vignette: 12 }),
};

// ---------- colour maths ----------
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toEnc = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function oklab(r, g, b) { // linear rgb ->
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const hueDist = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const isSkin = (L, C, h) => (h > 30 && h < 80 && C > 0.035 && C < 0.16 && L > 0.35 && L < 0.88 ? 1 - Math.abs(h - 55) / 25 : 0);

// a smooth curve through (0,0) (.25,..) (.5,..) (.75,..) (1,1) that never turns back on itself
function curve(lo, mid, hi) {
  if (!lo && !mid && !hi) return null;
  const x = [0, 0.25, 0.5, 0.75, 1], y = [0, 0.25 + lo * 0.0018, 0.5 + mid * 0.0022, 0.75 + hi * 0.0018, 1].map((v) => clamp(v));
  for (let i = 1; i < 5; i++) y[i] = Math.max(y[i], y[i - 1]);
  const d = x.slice(1).map((_, i) => (y[i + 1] - y[i]) / 0.25);
  const m = x.map((_, i) => (i === 0 ? d[0] : i === 4 ? d[3] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return (v) => {
    const i = Math.min(3, Math.floor(clamp(v) * 4)), t = (clamp(v) - x[i]) / 0.25, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * 0.25 * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * 0.25 * m[i + 1];
  };
}

// the whole grade for one colour. p: cleaned settings; match: { stops, gains:[r,g,b], sat } from shot matching
function grader(p, match = null) {
  const gain = 2 ** (p.exposure / 50 + (match?.stops || 0));
  const t = p.temperature / 100, ti = p.tint / 100;
  let wb = [1 + 0.22 * t + 0.08 * ti, 1 - 0.16 * ti, 1 - 0.22 * t + 0.08 * ti];
  const norm = luma(...wb); wb = wb.map((v, i) => (v / norm) * (match?.gains?.[i] ?? 1));
  const master = curve(p.curve_m_lo, p.curve_m_mid, p.curve_m_hi);
  const curves = ["r", "g", "b"].map((c) => curve(p[`curve_${c}_lo`], p[`curve_${c}_mid`], p[`curve_${c}_hi`]));
  const ranges = Object.entries(RANGES).map(([k, hue]) => ({ hue, h: p[`hsl_${k}_h`], s: p[`hsl_${k}_s`], l: p[`hsl_${k}_l`] })).filter((r) => r.h || r.s || r.l);
  const tone = (hue, amt) => [Math.cos((hue * Math.PI) / 180) * amt * 0.0007, Math.sin((hue * Math.PI) / 180) * amt * 0.0007];
  const sh = tone(p.shadowHue, p.shadowAmount), li = tone(p.lightHue, p.lightAmount);
  const sat = (1 + p.saturation / 100) * (match?.sat ?? 1), k = p.contrast / 100;
  return (rgb) => {
    // linear light: exposure and white balance. What a boost would push past white is eased in above a knee, not clipped
    const c0 = rgb.map((v, i) => {
      const m = gain * wb[i], x = toLin(v) * m, K = 0.7;
      if (m <= 1 || x <= K) return clamp(toEnc(x));
      const u = (x - K) / (1 - K), top = (m - K) / (1 - K);
      return clamp(toEnc(K + ((1 - K) * u) / (1 + u * (1 - 1 / top))));
    });
    let c = c0;
    // tone: one brightness change added to all three channels, so hue holds
    const Y = luma(...c);
    let y = Y;
    if (k) { const s = y * y * (3 - 2 * y); y = k > 0 ? y + (s - y) * k * 1.2 : 0.5 + (y - 0.5) * (1 + k * 0.6); }
    y += (p.shadows / 100) * 0.35 * Y * (1 - Y) ** 2 * 2 + (p.highlights / 100) * 0.35 * Y * Y * (1 - Y) * 2 + (p.whites / 100) * 0.18 * Y ** 3 + (p.blacks / 100) * 0.18 * (1 - Y) ** 3;
    c = c.map((v) => clamp(v + (y - Y)));
    // lift (shadows), gain (lights), gamma (middle), offset (everything); then curves
    c = c.map((v, i) => {
      const n = "rgb"[i];
      let x = v * (1 + p[`gain_${n}`] / 400) + (p[`lift_${n}`] / 400) * (1 - v) + p[`offset_${n}`] / 500;
      x = Math.pow(clamp(x), 2 ** (-p[`gamma_${n}`] / 150));
      if (master) x = master(x);
      return clamp(curves[i] ? curves[i](x) : x);
    });
    // colour, in OKLab
    let [L, a, b] = oklab(...c.map(toLin));
    let C = Math.hypot(a, b), h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    const skin = isSkin(L, C, h);
    let s = sat * (1 + (p.vibrance / 100) * (1 - Math.min(1, C / 0.2)) * (1 - 0.7 * Math.max(0, skin)));
    let dh = 0, dl = 0;
    const strong = Math.min(1, C / 0.05); // greys have no hue to change
    for (const r of ranges) {
      const w = Math.max(0, 1 - hueDist(h, r.hue) / 45) * strong;
      if (!w) continue;
      s *= 1 + (r.s / 100) * w; dh += r.h * 0.3 * w; dl += (r.l / 100) * 0.12 * w;
    }
    C = Math.max(0, C * s); h += dh; L = clamp(L + dl);
    a = C * Math.cos((h * Math.PI) / 180); b = C * Math.sin((h * Math.PI) / 180);
    const dark = (1 - L) ** 2, light = L * L, ease = Math.min(1, 4 * L * (1 - L) + 0.15), keepSkin = 1 - 0.5 * Math.max(0, skin);
    a += (sh[0] * dark + li[0] * light) * ease * keepSkin * (p.saturation <= -100 ? 0 : 1);
    b += (sh[1] * dark + li[1] * light) * ease * keepSkin * (p.saturation <= -100 ? 0 : 1);
    return fromOklab(L, a, b).map((v) => clamp(toEnc(clamp(v))));
  };
}

// ---------- .cube files ----------
function parseCube(text) {
  let size = 0, title = "", lo = [0, 0, 0], hi = [1, 1, 1];
  const data = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [head, ...rest] = line.split(/\s+/);
    if (head === "TITLE") title = line.slice(5).replace(/"/g, "").trim().slice(0, 80);
    else if (head === "LUT_1D_SIZE") throw new Error("That is a 1D LUT. Only 3D .cube LUTs are supported.");
    else if (head === "LUT_3D_SIZE") size = Number(rest[0]);
    else if (head === "DOMAIN_MIN") lo = rest.map(Number);
    else if (head === "DOMAIN_MAX") hi = rest.map(Number);
    else if (/^[-+.\d]/.test(head)) { const v = [head, ...rest].map(Number); if (v.length !== 3 || !v.every(Number.isFinite)) throw new Error("A line in the LUT is not three numbers."); data.push(v); }
    else throw new Error(`Unknown line in the LUT: ${head.slice(0, 30)}`);
  }
  if (!Number.isInteger(size) || size < 2 || size > 65) throw new Error("The LUT needs LUT_3D_SIZE between 2 and 65.");
  if (data.length !== size ** 3) throw new Error(`The LUT should have ${size ** 3} colour lines and has ${data.length}.`);
  if (lo.some((v) => v !== 0) || hi.some((v) => v !== 1)) throw new Error("Only LUTs with the normal 0 to 1 domain are supported (log or extended-range LUTs need a conversion this app does not do).");
  return { size, title, data };
}
function sampleCube(lut, rgb) { // trilinear
  const n = lut.size - 1, i = rgb.map((v) => Math.min(n - 1, Math.floor(clamp(v) * n))), f = rgb.map((v, k) => clamp(v) * n - i[k]);
  const out = [0, 0, 0];
  for (let c = 0; c < 8; c++) {
    const d = [c & 1, (c >> 1) & 1, (c >> 2) & 1], w = d.reduce((a, x, k) => a * (x ? f[k] : 1 - f[k]), 1);
    if (!w) continue;
    const e = lut.data[i[0] + d[0] + (i[1] + d[1]) * lut.size + (i[2] + d[2]) * lut.size * lut.size];
    for (let k = 0; k < 3; k++) out[k] += e[k] * w;
  }
  return out.map((v) => clamp(v));
}

// settings (+ shot match + an imported LUT) at a strength, as one .cube. Strength fades the creative grade, not the match
function bake(p, { strength = 100, match = null, lut = null, size = 33 } = {}) {
  const set = clean(p), s = clamp(strength / 100), full = grader(set, match), base = match ? grader(clean(), match) : (c) => c;
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const x = [r / (size - 1), g / (size - 1), b / (size - 1)], from = base(x);
    let to = full(x);
    if (lut) to = sampleCube(lut, to);
    lines.push(from.map((v, k) => clamp(v + (to[k] - v) * s).toFixed(6)).join(" "));
  }
  return lines.join("\n") + "\n";
}

// ---------- the footage ----------
// what ffmpeg says about the first video stream
async function probe(run, dir, file) {
  const log = String(await run(["-i", file, "-frames:v", "1", "-an", "-f", "null", "-"], dir));
  const line = (log.match(/Stream #0:\d+.*?Video:.*/) || [""])[0];
  const hdr = /smpte2084|arib-std-b67|bt2020/i.test(line);
  const size = line.match(/, (\d{2,5})x(\d{2,5})/);
  // untagged HD is read as Rec.709, untagged small video as Rec.601, as players do
  const matrix = /bt470bg|smpte170m/.test(line) ? "bt601" : /bt709/.test(line) ? "bt709" : size && Math.min(+size[1], +size[2]) >= 720 ? "bt709" : "bt601";
  return { hdr, matrix, range: /\(pc[,)]|yuvj/.test(line) ? "pc" : "tv" };
}

// the grade as a filter chain: yuv420p in, yuv420p Rec.709 out. cube: a file name next to the output
function chain(inp, out, { cube, params, strength = 100, probe: pr = { matrix: "bt709", range: "tv" }, W, H, seed = 3, n = 0 }) {
  const p = clean(params), s = clamp(strength / 100), mn = Math.min(W, H), px = (v) => Math.max(1, Math.round((v * mn) / 1080));
  // matrix and range are the source's own; what comes out is always Rec.709, studio range
  let g = `${inp}scale=in_color_matrix=${pr.matrix}:in_range=${pr.range}:flags=accurate_rnd+full_chroma_int,format=gbrp,lut3d=file=${cube}:interp=tetrahedral,` +
    "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p";
  const bloom = (p.bloom / 100) * s;
  if (bloom > 0) g += `,split[ga${n}][gb${n}];[gb${n}]lutyuv=y='max(0,val-180)*255/75':u=128:v=128,gblur=sigma=${px(18)}[gl${n}];[ga${n}][gl${n}]blend=c0_mode=screen:c0_opacity=${bloom.toFixed(3)}:c1_mode=normal:c2_mode=normal`;
  if (p.sharpen * s > 0) g += `,unsharp=5:5:${((p.sharpen / 100) * s * 1.1).toFixed(3)}:5:5:0`;
  if (p.vignette * s > 0) g += `,vignette=angle=${(0.15 + 0.55 * (p.vignette / 100) * s).toFixed(3)}`;
  if (p.grain * s > 0) g += `,noise=c0s=${Math.max(1, Math.round(p.grain * s * 0.28))}:c0f=t+u:all_seed=${seed}`;
  return `${g}${out}`;
}
const TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];

// ---------- measuring ----------
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0; };
// raw rgb24 pixels -> what the picture is like
function stats(buf) {
  const n = Math.floor(buf.length / 3), lum = new Float32Array(n), hist = new Array(16).fill(0), hues = new Array(13).fill(0);
  let hi = 0, lo = 0, chroma = 0, vivid = 0, nr = 0, ng = 0, nb = 0, neutral = 0, skinN = 0, skinH = 0;
  for (let i = 0; i < n; i++) {
    const r = buf[i * 3] / 255, g = buf[i * 3 + 1] / 255, b = buf[i * 3 + 2] / 255;
    const lr = toLin(r), lg = toLin(g), lb = toLin(b), Y = luma(r, g, b);
    lum[i] = luma(lr, lg, lb);
    hist[Math.min(15, Math.floor(Y * 16))]++;
    if (Math.max(r, g, b) >= 0.992) hi++;
    if (Y <= 0.02) lo++;
    const [L, a, bb] = oklab(lr, lg, lb), C = Math.hypot(a, bb), h = ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
    chroma += C; if (C > 0.2) vivid++;
    hues[C < 0.04 ? 12 : Math.floor(h / 30) % 12]++;
    if (C < 0.05 && L > 0.3 && L < 0.92) { nr += lr; ng += lg; nb += lb; neutral++; }
    if (isSkin(L, C, h) > 0) { skinN++; skinH += h; }
  }
  const sorted = Array.from(lum).sort((a, b) => a - b), q = (f) => sorted[Math.min(n - 1, Math.floor(f * n))] || 0;
  return {
    median: q(0.5), p5: q(0.05), p95: q(0.95), clipHi: hi / n, crush: lo / n, chroma: chroma / n, vivid: vivid / n,
    // red/green and blue/green of the near-grey areas; null when there is too little grey to judge white balance
    wb: neutral > n * 0.04 ? [nr / ng, nb / ng] : null,
    skin: skinN > n * 0.04 ? skinH / skinN : null,
    hist: hist.map((v) => v / n), hues: hues.map((v) => v / n),
  };
}
async function analyse(run, dir, { file, start = 0, duration, probe: pr, tag = "an" }) {
  const raw = `${tag}.rgb`;
  await run(["-y", "-ss", String(start), ...(duration ? ["-t", String(duration)] : []), "-i", file, "-an", "-vf", `fps=2,scale=96:96:in_color_matrix=${pr?.matrix || "bt709"},format=rgb24`, "-f", "rawvideo", raw], dir);
  const out = stats(fs.readFileSync(path.join(dir, raw)));
  fs.rmSync(path.join(dir, raw), { force: true });
  return out;
}

// ---------- shot matching ----------
const stopsBetween = (a, b) => Math.log2((a.median + 0.01) / (b.median + 0.01));
// how alike two shots' colour make-up is, 0..1
const alike = (a, b) => a.hues.reduce((s, v, i) => s + Math.min(v, b.hues[i]), 0);
// neighbouring shots that look like one scene are brought towards their middle, gently. A big jump in light or colour is
// taken as intended (another place, time or flashback) and left alone
function match(list, { strength = 60, skip = [] } = {}) {
  const k = clamp(strength / 100), group = [];
  list.forEach((s, i) => {
    if (!i) return (group[i] = 0);
    const a = list[i - 1];
    const wbJump = s.wb && a.wb ? Math.max(Math.abs(Math.log2(s.wb[0] / a.wb[0])), Math.abs(Math.log2(s.wb[1] / a.wb[1]))) : 0;
    group[i] = group[i - 1] + (Math.abs(stopsBetween(s, a)) > 1.1 || wbJump > 0.4 || alike(s, a) < 0.55 || Math.abs(Math.log2((s.chroma + 0.005) / (a.chroma + 0.005))) > 0.45 ? 1 : 0);
  });
  return list.map((s, i) => {
    const peers = list.filter((_, j) => group[j] === group[i] && !skip.includes(j));
    if (skip.includes(i)) return { group: group[i], correction: null, note: "left as it is (your choice)" };
    if (peers.length < 2) return { group: group[i], correction: null, note: list.length > 1 ? "looks like its own scene or lighting, so it is left as it is" : "only one shot, nothing to match" };
    const stops = clamp(Math.log2((median(peers.map((x) => x.median)) + 0.01) / (s.median + 0.01)), -0.5, 0.5);
    const greys = peers.filter((x) => x.wb);
    const gains = s.wb && greys.length > 1 ? [0, 1].map((c) => clamp(median(greys.map((x) => x.wb[c])) / s.wb[c], 0.9, 1.1)) : [1, 1];
    const sat = clamp(median(peers.map((x) => x.chroma)) / (s.chroma || 1), 0.88, 1.12);
    const c = { stops: Math.abs(stops) < 0.08 ? 0 : +(stops * k).toFixed(3), gains: [gains[0], 1, gains[1]].map((g) => (Math.abs(g - 1) < 0.02 ? 1 : +(1 + (g - 1) * k).toFixed(3))), sat: Math.abs(sat - 1) < 0.04 ? 1 : +(1 + (sat - 1) * k).toFixed(3) };
    const bits = [c.stops && `exposure ${c.stops > 0 ? "+" : ""}${c.stops.toFixed(2)} stops`, (c.gains[0] !== 1 || c.gains[2] !== 1) && `white balance red ×${c.gains[0]}, blue ×${c.gains[2]}`, c.sat !== 1 && `saturation ×${c.sat}`].filter(Boolean);
    return { group: group[i], correction: bits.length && k ? c : null, note: bits.length && k ? bits.join(", ") : "already matches its neighbours" };
  });
}

// ---------- one video's grading choices ----------
// shots: "all" or the clip ids to grade; keep: ids that keep their own look when matching
function spec(given = {}) {
  const ids = (a) => (Array.isArray(a) ? a.map(String).slice(0, 50) : []);
  const num = (v, d) => (v === "" || v == null || !Number.isFinite(+v) ? d : Math.min(100, Math.max(0, +v)));
  return {
    on: given?.on === true,
    preset: String(given?.preset || "").slice(0, 40),
    params: changed(given?.params),
    strength: num(given?.strength, 100),
    lut: /^lut-[a-f0-9]{12}$/.test(given?.lut || "") ? given.lut : null,
    shots: Array.isArray(given?.shots) ? ids(given.shots) : "all",
    match: { on: given?.match?.on === true, strength: num(given?.match?.strength, 60) },
    keep: ids(given?.keep),
  };
}
const HDR_NOTE = "is HDR video. Grading is for standard (SDR Rec.709) footage, so it is not applied; convert the clip to SDR first or leave this shot out.";

// look at every clip and decide what each one gets. clips: [{ id, name, file, start, duration }]
async function plan({ run, dir, clips, spec: sp }) {
  const out = [];
  for (const [i, c] of clips.entries()) {
    const pr = await probe(run, dir, c.file), graded = sp.on && (sp.shots === "all" || sp.shots.includes(c.id));
    if (graded && pr.hdr) throw new Error(`${c.name || c.file} ${HDR_NOTE}`);
    const before = pr.hdr ? null : await analyse(run, dir, { file: c.file, start: c.start, duration: c.duration, probe: pr, tag: "an" + i });
    out.push({ id: c.id, name: c.name || c.file, probe: pr, graded, before, match: null, group: null, note: graded ? "" : "not graded" });
  }
  if (sp.on && sp.match.on) {
    const picked = out.filter((s) => s.graded);
    match(picked.map((s) => s.before), { strength: sp.match.strength, skip: picked.map((s, i) => (sp.keep.includes(s.id) ? i : -1)).filter((i) => i >= 0) })
      .forEach((m, i) => Object.assign(picked[i], { match: m.correction, group: m.group, note: m.note }));
  }
  return out;
}

// ---------- checks on a graded shot, compared with its source ----------
function checks(before, after, label) {
  const out = [], pc = (v) => `${(v * 100).toFixed(1)}%`;
  const grew = (key, limit, what) => {
    const v = after[key];
    if (v > limit && v > before[key] + limit / 2) out.push({ level: "warning", label: what, detail: `${label}: ${pc(before[key])} before, ${pc(v)} after. Added by the grade; fine if you meant it.` });
    else if (v > limit) out.push({ level: "info", label: what, detail: `${label}: ${pc(v)}, already in the source.` });
  };
  grew("clipHi", 0.02, "Clipped highlights");
  grew("crush", 0.08, "Crushed shadows");
  grew("vivid", 0.05, "Very strong colour");
  return out;
}

// did matching bring the shots of one scene closer? measured on the finished video
function spread(shots) {
  const groups = {};
  for (const s of shots) if (s.group != null && s.before && s.after) (groups[s.group] = groups[s.group] || []).push(s);
  return Object.values(groups).filter((g) => g.length > 1).map((g) => {
    const range = (key) => { const v = g.map((s) => Math.log2(s[key].median + 0.01)); return +(Math.max(...v) - Math.min(...v)).toFixed(2); };
    return { shots: g.map((s) => s.name), before: range("before"), after: range("after") };
  });
}

// real scopes of one frame, drawn by ffmpeg
const SCOPES = {
  histogram: "format=gbrp,histogram=display_mode=stack:levels_mode=linear",
  waveform: "format=yuv444p,waveform=mode=column:intensity=0.08:graticule=green:flags=numbers",
  parade: "format=gbrp,waveform=mode=column:display=parade:components=7:intensity=0.08:graticule=green:flags=numbers",
  vectorscope: "format=yuv444p,vectorscope=mode=color3:graticule=green:flags=name",
};
async function scopes(run, dir, input, at = 0, tag = "sc") {
  const out = {};
  for (const [name, vf] of Object.entries(SCOPES)) {
    out[name] = `${tag}-${name}.png`;
    await run(["-y", "-ss", String(at), "-i", input, "-frames:v", "1", "-vf", `scale=640:-2,${vf},scale=512:-2:flags=area`, "-update", "1", out[name]], dir);
  }
  return out;
}

// ---------- the library: your own presets and LUTs. Kept in DATA_DIR and copied to R2/S3 when one is set up ----------
function library({ root, storage = null }) {
  const rel = "data/grade", dir = path.join(root, rel), cloud = storage && storage.kind === "s3" ? storage : null;
  const file = (n) => path.join(dir, n);
  const read = () => { try { return JSON.parse(fs.readFileSync(file("library.json"), "utf8")); } catch { return { presets: [], luts: [] }; } };
  const push = async (n) => { if (cloud) await cloud.put(`${rel}/${n}`, file(n)); };
  const write = async (db) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file("library.json"), JSON.stringify(db, null, 1)); await push("library.json"); };
  // another machine may have added entries: fetch the bucket's copy first
  const pull = async (n) => { if (cloud) await cloud.get(`${rel}/${n}`, file(n)).catch(() => {}); };
  return {
    stored: cloud ? "R2/S3 and this server" : "this server",
    async list() { await pull("library.json"); return read(); },
    async savePreset({ name, params, lut = null }) {
      const label = String(name || "").trim().slice(0, 40);
      if (!label) throw new Error("Give the preset a name.");
      await pull("library.json");
      const db = read(), id = "my-" + crypto.createHash("sha1").update(label.toLowerCase()).digest("hex").slice(0, 10);
      const was = db.presets.find((x) => x.id === id);
      const entry = { id, label, version: (was?.version || 0) + 1, params: changed(params), lut: db.luts.some((l) => l.id === lut) ? lut : null, licence: "Yours", colourSpace: "Rec.709 SDR", input: "Rec.709 SDR", output: "Rec.709 SDR", saved: new Date().toISOString() };
      db.presets = [...db.presets.filter((x) => x.id !== id), entry];
      await write(db);
      return entry;
    },
    async addLut({ text, name, source, licence, colourSpace }) {
      if (colourSpace !== "rec709") throw new Error("Only LUTs made for Rec.709 SDR footage can be used. A log or HDR LUT would give wrong colours here.");
      if (!String(licence || "").trim()) throw new Error("Say what licence the LUT is under.");
      const lut = parseCube(text);
      await pull("library.json");
      const db = read(), hash = crypto.createHash("sha1").update(text).digest("hex"), id = "lut-" + hash.slice(0, 12);
      const entry = { id, label: String(name || lut.title || "My LUT").slice(0, 60), source: String(source || "uploaded by you").slice(0, 120), licence: String(licence).slice(0, 120), version: hash.slice(0, 8), size: lut.size, colourSpace: "Rec.709 SDR", input: "Rec.709 SDR", output: "Rec.709 SDR", added: new Date().toISOString() };
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(id + ".cube"), text); await push(id + ".cube");
      db.luts = [...db.luts.filter((x) => x.id !== id), entry];
      await write(db);
      return entry;
    },
    async lut(id) {
      if (!/^lut-[a-f0-9]{12}$/.test(id || "")) return null;
      if (!fs.existsSync(file(id + ".cube"))) await pull(id + ".cube");
      if (!fs.existsSync(file(id + ".cube"))) throw new Error("That LUT is no longer in the library.");
      return parseCube(fs.readFileSync(file(id + ".cube"), "utf8"));
    },
  };
}

module.exports = { VERSION, PARAMS, PRESETS, RANGES, TAGS, clean, changed, grader, bake, parseCube, sampleCube, probe, chain, stats, analyse, match, spec, plan, checks, spread, scopes, library };
