// Free filter quality V2: the ten ffmpeg looks, with settings. Pixel processing only: nothing is redrawn, nothing is
// paid for. Every look takes `strength` (how much of the effect is mixed over the original) and a few settings of its own.
const fs = require("fs");
const path = require("path");

const VERSION = 3; // raise when a chain changes, so saved previews are made again

// look -> setting -> [label, min, max, default, step] or [label, [choices], default]
const PARAMS = {
  // Pixel art. block/colours/dither are the original three (old projects keep working); the rest are new and default to "off" or the old behaviour
  pixelate: { block: ["Pixel size", 3, 48, 12, 1], palette: ["Palette", ["adaptive", "Game Boy", "Arcade 16"], "adaptive"], colours: ["Colours (adaptive)", 2, 64, 48, 2],
    method: ["Dither method", ["ordered", "floyd-steinberg", "sierra", "atkinson", "none"], "ordered"], dither: ["Dither amount (ordered)", 0, 100, 30, 5],
    edge: ["Edge crispness", 0, 100, 0, 5], outline: ["Pixel outline", 0, 100, 0, 5], grid: ["Pixel gaps", 0, 100, 0, 5], scan: ["Scanlines", 0, 100, 0, 5], glow: ["Glow", 0, 100, 0, 5] },
  mosaic: { tile: ["Tile size", 10, 48, 18, 1], levels: ["Tones", 5, 20, 10, 1], bevel: ["Bevel", 0, 100, 40, 5], depth: ["Bevel width", 4, 25, 8, 1],
    light: ["Light from", ["top-left", "top-right", "bottom-left", "bottom-right"], "top-left"], highlight: ["Highlight", 0, 100, 50, 5], shadow: ["Shadow", 0, 100, 50, 5],
    variation: ["Tile variation", 0, 100, 0, 5], facet: ["Diagonal facets", 0, 100, 0, 5], ambient: ["Ambient shading", 0, 100, 0, 5] },
  // anime-style illustration: flat colour bands, cel shadow shape, line art. Image processing; nothing is redrawn
  poster: { levels: ["Colour bands", 4, 16, 9, 1], edges: ["Edge strength", 0, 100, 45, 5], line: ["Line thickness", 1, 4, 2, 1], smooth: ["Edge smoothing", 0, 100, 40, 5],
    shadow: ["Cel shadow", 0, 100, 0, 5], skin: ["Skin tone care", 0, 100, 0, 5], saturation: ["Colour", 60, 200, 135, 5], contrast: ["Contrast", 80, 140, 106, 2] },
  // comic / print: ink colours, halftone dots on a rotated screen, ink outlines, paper and misregistration
  print: { dot: ["Dot size", 5, 20, 9, 1], angle: ["Screen angle", 0, 90, 45, 5], density: ["Dot density", 40, 160, 100, 5], ink: ["Dot intensity", 0, 100, 50, 5],
    inks: ["Ink colours", 3, 12, 7, 1], edges: ["Ink outlines", 0, 100, 40, 5], pop: ["Colour", 60, 200, 125, 5], mode: ["Colour mode", ["colour", "black & white"], "colour"],
    paper: ["Paper texture", 0, 100, 0, 5], registration: ["Misregistration", 0, 8, 0, 1] },
  // professional grading: filmic curve with toe and shoulder (no crushed blacks, no clipped whites), white balance, teal-and-orange split, skin protection, bloom, vignette
  grade: { grade: ["Teal and orange", 0, 100, 55, 5], bloom: ["Bloom", 0, 100, 40, 5], threshold: ["Bloom starts at", 120, 235, 185, 5],
    contrast: ["Filmic contrast", 0, 100, 50, 5], rolloff: ["Highlight roll-off", 0, 100, 40, 5], exposure: ["Exposure", -100, 100, 0, 5], temp: ["Temperature (cool to warm)", -100, 100, 0, 5], tint: ["Tint (green to magenta)", -100, 100, 0, 5],
    vibrance: ["Selective colour", -50, 100, 0, 5], skin: ["Skin protection", 0, 100, 67, 5], sharpen: ["Sharpening", 0, 100, 35, 5], vignette: ["Vignette", 0, 100, 50, 5] },
  // analog tape: chroma bleed, line jitter, luma noise, tracking band, interlace combing, scanlines, uneven damage, REC and date. Damage times are fixed by the seed
  vhs: { jitter: ["Line jitter", 0, 100, 25, 5], noise: ["Tape noise", 0, 100, 40, 5], scanlines: ["Scanlines", 0, 100, 40, 5], rec: ["REC dot", ["on", "off"], "on"], stamp: ["Date stamp", ["off", "dd/mm/yyyy", "mm/dd/yyyy", "yyyy-mm-dd"], "off"],
    bleed: ["Colour bleed", 0, 100, 50, 5], soft: ["Softness", 0, 100, 30, 5], colour: ["Colour", 0, 150, 80, 5], tracking: ["Tracking band", 0, 100, 0, 5], interlace: ["Interlace combing", 0, 100, 0, 5], damage: ["Tape damage bursts", 0, 100, 0, 5] },
  // film stock: multi-scale grain that moves every frame, stronger in the mid tones, highlight roll-off, red-orange halation round bright lights, gate weave, exposure flicker
  grain: { amount: ["Grain", 0, 100, 40, 5], size: ["Grain size", 1, 4, 2, 0.5], rolloff: ["Highlight roll-off", 0, 100, 40, 5], fine: ["Fine grain layer", 0, 100, 0, 5], midtones: ["Mid-tone weighting", 0, 100, 0, 5],
    halation: ["Halation", 0, 100, 0, 5], weave: ["Gate weave", 0, 100, 0, 5], flicker: ["Exposure flicker", 0, 100, 0, 5] },
  // vintage photograph: tonal map to sepia, faded blacks, shadow tint, paper texture and edges, optional dust and scratches (at fixed places)
  sepia: { tone: ["Sepia tone", 0, 100, 80, 5], curve: ["Depth", 0, 100, 35, 5], fade: ["Fade", 0, 100, 0, 5], shadow: ["Shadow tint", 0, 100, 0, 5], paper: ["Paper texture", 0, 100, 0, 5], dust: ["Dust and scratches", 0, 100, 0, 5] },
  // black and white film: channel mixer with colour-filter simulation, contrast curve, toning, grain that moves every frame, soft glow
  mono: { red: ["Red weight", 0, 100, 35, 1], green: ["Green weight", 0, 100, 55, 1], blue: ["Blue weight", 0, 100, 10, 1], contrast: ["Contrast", 80, 130, 104, 2], curve: ["Depth", 0, 100, 35, 5],
    filter: ["Colour filter", ["none", "red", "orange", "yellow", "green", "blue"], "none"], fade: ["Fade", 0, 100, 0, 5], toning: ["Toning", ["neutral", "warm", "cool"], "neutral"], grain: ["Film grain", 0, 100, 0, 5], glow: ["Soft glow", 0, 100, 0, 5] },
  // digital glitch: short bursts (RGB split, tearing, displaced blocks, static) at fixed or beat-synced times; between bursts only a mild constant fringe and scanlines
  glitch: { rate: ["Bursts", 25, 300, 100, 25], intensity: ["Intensity", 25, 200, 100, 25], sync: ["Burst timing", ["steady", "beat and cuts"], "steady"],
    split: ["RGB split in bursts", 0, 100, 60, 5], aberration: ["Constant colour fringe", 0, 100, 30, 5], tear: ["Tearing bands", 0, 100, 60, 5], blocks: ["Displaced blocks", 0, 100, 0, 5], scan: ["Scanlines", 0, 100, 40, 5], neon: ["Neon colour", 0, 100, 0, 5] },
};
const STRENGTH = ["Effect strength", 0, 100, 100, 5];
// named starting points; "Default" is the empty set
const PRESETS = {
  pixelate: {
    Fine: { block: 8, colours: 64, dither: 20 }, Chunky: { block: 20, colours: 32, dither: 45 },
    "8-bit": { block: 16, colours: 12, method: "ordered", dither: 60, edge: 20, outline: 40 },
    "16-bit": { block: 10, colours: 32, method: "ordered", dither: 30, edge: 30, outline: 30 },
    "HD Pixel Art": { block: 5, colours: 64, method: "floyd-steinberg", edge: 45, outline: 20 },
    "Game Boy": { block: 10, palette: "Game Boy", method: "ordered", dither: 70, edge: 25, grid: 35 },
    Arcade: { block: 8, palette: "Arcade 16", method: "ordered", dither: 40, edge: 30, outline: 45, scan: 45 },
    "Cinematic Pixel": { block: 6, colours: 64, method: "ordered", dither: 15, edge: 35, glow: 40 },
  },
  mosaic: {
    Fine: { tile: 12, levels: 14 }, "Big tiles": { tile: 30, levels: 8, bevel: 60 },
    "Classic Mosaic": { tile: 18, levels: 10, bevel: 40 },
    Voxel: { tile: 26, levels: 7, bevel: 70, depth: 10, highlight: 60, shadow: 55, variation: 30, ambient: 15 },
    "Low-poly Blocks": { tile: 34, levels: 6, bevel: 0, variation: 20, facet: 55 },
    "3D Blocks": { tile: 28, levels: 9, bevel: 90, depth: 13, highlight: 65, shadow: 60, ambient: 10 },
    "Crystal Blocks": { tile: 22, levels: 14, bevel: 60, depth: 6, highlight: 100, shadow: 40, variation: 10, facet: 60 },
  },
  poster: {
    Soft: { levels: 12, edges: 25, line: 1 }, Bold: { levels: 6, edges: 80, line: 3 },
    Anime: { levels: 8, edges: 55, smooth: 55, shadow: 35, skin: 65, saturation: 130 },
    "Cel Animation": { levels: 5, edges: 70, smooth: 35, shadow: 60, skin: 55, saturation: 140, contrast: 110 },
    "Hand-drawn": { levels: 10, edges: 60, line: 3, smooth: 30, shadow: 15, skin: 40, saturation: 105, contrast: 100 },
    "Soft Illustration": { levels: 14, edges: 20, line: 1, smooth: 85, shadow: 10, skin: 70, saturation: 115, contrast: 98 },
    "Dark Anime": { levels: 6, edges: 75, smooth: 45, shadow: 55, skin: 50, saturation: 95, contrast: 122 },
    "Minimal Illustration": { levels: 4, edges: 30, line: 1, smooth: 60, skin: 40, saturation: 110 },
  },
  print: {
    "Fine screen": { dot: 6, ink: 40 }, "Big dots": { dot: 14, ink: 65 },
    "Classic Comic": { inks: 7, edges: 45, pop: 130, paper: 20, registration: 1 },
    "Graphic Novel": { inks: 5, edges: 70, pop: 95, dot: 7, ink: 40, paper: 15 },
    "Newspaper Print": { mode: "black & white", inks: 5, edges: 30, dot: 6, ink: 75, paper: 55 },
    "Pop Art": { inks: 4, edges: 60, pop: 190, dot: 14, ink: 60, density: 110, registration: 3 },
    "Noir Comic": { mode: "black & white", inks: 4, edges: 80, dot: 8, ink: 65, paper: 25 },
    "Vintage Print": { inks: 6, edges: 35, pop: 90, dot: 10, ink: 55, paper: 70, registration: 4 },
  },
  grade: {
    Subtle: { grade: 30, bloom: 20 }, Strong: { grade: 85, bloom: 60 },
    Hollywood: { grade: 60, contrast: 60, rolloff: 50, bloom: 35, vibrance: 10, vignette: 55 },
    "Teal & Orange": { grade: 90, contrast: 55, bloom: 40, vibrance: 20 },
    "Warm Cinema": { grade: 25, temp: 40, tint: 5, rolloff: 55, bloom: 45 },
    "Cool Cinema": { grade: 25, temp: -40, tint: -5, contrast: 55, bloom: 25 },
    "Dark Drama": { grade: 40, contrast: 80, rolloff: 30, exposure: -35, bloom: 20, vignette: 75 },
    "Natural Film": { grade: 10, contrast: 35, rolloff: 60, bloom: 20, vibrance: 5, sharpen: 20, vignette: 25 },
    Commercial: { grade: 20, vibrance: 55, exposure: 10, bloom: 25, sharpen: 60, vignette: 20 },
    Documentary: { grade: 0, contrast: 30, bloom: 0, vibrance: -10, sharpen: 30, vignette: 15 },
  },
  vhs: {
    "Clean tape": { jitter: 10, noise: 20, scanlines: 20 }, "Worn tape": { jitter: 60, noise: 70, scanlines: 60, stamp: "dd/mm/yyyy" },
    "VHS 1980s": { jitter: 45, noise: 55, scanlines: 50, bleed: 80, soft: 55, colour: 70, tracking: 35, interlace: 25, damage: 15 },
    "VHS 1990s": { jitter: 20, noise: 30, scanlines: 35, bleed: 50, soft: 30, colour: 90, tracking: 10, interlace: 15 },
    "Home Video": { jitter: 25, noise: 35, scanlines: 25, bleed: 45, soft: 35, colour: 95, stamp: "dd/mm/yyyy", interlace: 20 },
    "Old Camcorder": { jitter: 15, noise: 45, scanlines: 30, bleed: 60, soft: 45, colour: 75, rec: "on", stamp: "yyyy-mm-dd", interlace: 30 },
    "Damaged Tape": { jitter: 70, noise: 75, scanlines: 55, bleed: 85, soft: 60, colour: 60, tracking: 70, interlace: 30, damage: 70 },
    Surveillance: { jitter: 10, noise: 55, scanlines: 35, bleed: 20, soft: 55, colour: 25, rec: "on", stamp: "yyyy-mm-dd", interlace: 40, damage: 10 },
  },
  grain: {
    Fine: { amount: 25, size: 1 }, Heavy: { amount: 70, size: 3 },
    "35mm": { amount: 35, size: 2, fine: 40, midtones: 55, rolloff: 45, halation: 20, weave: 15, flicker: 10 },
    "16mm": { amount: 55, size: 2.5, fine: 30, midtones: 40, halation: 30, weave: 30, flicker: 20 },
    "Fine Grain": { amount: 20, size: 1, fine: 20, midtones: 60 },
    "Vintage Film": { amount: 50, size: 2.5, fine: 30, midtones: 50, rolloff: 65, halation: 50, weave: 40, flicker: 30 },
    "Documentary Film": { amount: 30, size: 2, fine: 25, midtones: 60, rolloff: 30, weave: 10 },
    "Heavy Film Grain": { amount: 85, size: 3, fine: 40, midtones: 30, halation: 10, weave: 20 },
  },
  sepia: {
    Light: { tone: 50, curve: 20 }, Deep: { tone: 100, curve: 70 },
    "Light Sepia": { tone: 50, curve: 20, fade: 15 },
    Antique: { tone: 85, fade: 35, shadow: 40, paper: 40, dust: 15 },
    "Old Photograph": { tone: 70, curve: 35, fade: 45, shadow: 30, paper: 60, dust: 45 },
    "Vintage Brown": { tone: 100, curve: 55, fade: 25, shadow: 50, paper: 25 },
    "Faded Archive": { tone: 60, curve: 10, fade: 70, paper: 50, dust: 25 },
  },
  mono: {
    Soft: { contrast: 98, curve: 10 }, "Red filter": { red: 70, green: 25, blue: 5, contrast: 110, curve: 50 },
    "Classic B&W": { contrast: 106, curve: 35, grain: 15 },
    "High Contrast": { filter: "red", contrast: 118, curve: 65, grain: 15 },
    Noir: { filter: "red", contrast: 122, curve: 75, grain: 25 },
    "Soft Monochrome": { contrast: 96, curve: 10, fade: 30, grain: 10, glow: 50 },
    "Silver Gelatin": { toning: "cool", curve: 45, fade: 10, grain: 35, glow: 15 },
    Documentary: { filter: "yellow", contrast: 106, curve: 30, grain: 30 },
  },
  glitch: {
    Calm: { rate: 50, intensity: 50 }, "On the beat": { sync: "beat and cuts" },
    Cyberpunk: { rate: 125, split: 80, aberration: 50, tear: 70, blocks: 25, scan: 50, neon: 60 },
    "Digital Corruption": { rate: 175, intensity: 150, split: 40, aberration: 20, tear: 80, blocks: 80, scan: 20 },
    "RGB Glitch": { rate: 125, intensity: 125, split: 100, aberration: 70, tear: 20, scan: 25 },
    "Neon Distortion": { split: 70, aberration: 55, tear: 55, blocks: 20, scan: 45, neon: 100 },
    "Retro Computer": { rate: 75, intensity: 75, split: 30, aberration: 40, tear: 40, blocks: 40, scan: 80, neon: 20 },
    "Minimal Glitch": { rate: 50, intensity: 50, split: 40, aberration: 15, tear: 30, scan: 20 },
  },
};

// only known settings, inside their range; anything else is the default
function settings(look, given = {}) {
  const spec = { strength: STRENGTH, ...PARAMS[look] };
  return Object.fromEntries(Object.entries(spec).map(([k, p]) => {
    if (Array.isArray(p[1])) return [k, p[1].includes(given?.[k]) ? given[k] : p[2]];
    const v = Number(given?.[k]);
    return [k, given?.[k] === "" || given?.[k] == null || !Number.isFinite(v) ? p[3] : Math.min(p[2], Math.max(p[1], v))];
  }));
}

// a small seeded random, so the same clip always gets the same events
const rng = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const f3 = (n) => (+n).toFixed(3);
// evenly spaced tones over video's 16..235 brightness, so black stays black and white stays white. gamma < 1 lifts the middle
const steps = (levels, gamma = 1) => `16+round(pow(clip((val-16)/219\,0\,1)\,${gamma})*${levels - 1})*219/${levels - 1}`;
// a gentle S: darker shadows, lifted upper mids, white kept just under clipping
const sCurve = (a) => `curves=all='0/0 0.25/${f3(0.25 - 0.07 * a)} 0.5/0.5 0.75/${f3(0.75 + 0.05 * a)} 1/1'`;

// fixed palettes (hex). Game Boy: the four classic green shades. Arcade 16: "Sweetie 16" by GrafxKid, a free-to-use 16 colour palette.
const FIXED = {
  "Game Boy": ["0f380f", "306230", "8bac0f", "9bbc0f"],
  "Arcade 16": ["1a1c2c", "5d275d", "b13e53", "ef7d57", "ffcd75", "a7f070", "38b764", "257179", "29366f", "3b5dc9", "41a6f6", "73eff7", "f4f4f4", "94b0c2", "566c86", "333c57"],
};
// block size in whole pixels for a W x H picture: a fixed grid of c x c cells, the same in every frame
const cell = (v, W, H) => Math.max(2, Math.round((v * Math.min(W, H)) / 1080));
// dithering name -> paletteuse setting. error diffusion only repaints the part of a frame that changed, so it does not crawl on still areas
const dithering = (s) => (s.method === "none" ? "none" : s.method === "ordered" ? (s.dither <= 0 ? "none" : `bayer:bayer_scale=${Math.max(1, Math.round(5 - s.dither / 25))}`)
  : `${{ "floyd-steinberg": "floyd_steinberg", sierra: "sierra2_4a", atkinson: "atkinson" }[s.method]}:diff_mode=rectangle`);

// what a chain needs made first (once per clip): a palette for Pixelate, a dot screen for Print, a font for the date stamp
async function prepare({ run, dir, look, set, input, start = 0, duration, W, H, id = 0 }) {
  const s = settings(look, set), out = {};
  const mn = Math.min(W, H);
  if (look === "pixelate") {
    const c = cell(s.block, W, H);
    out.palette = `pal${id}.png`;
    if (FIXED[s.palette]) { // a fixed palette: written as a small picture of 256 pixels
      const cols = FIXED[s.palette], buf = Buffer.concat([Buffer.from("P6\n16 16\n255\n"), ...Array.from({ length: 256 }, (_, i) => Buffer.from(cols[i % cols.length], "hex"))]); // paletteuse wants exactly 256 pixels; repeats change nothing
      fs.writeFileSync(path.join(dir, `pal${id}.ppm`), buf);
      await run(["-y", "-i", `pal${id}.ppm`, "-frames:v", "1", "-update", "1", out.palette], dir);
    } else {
      // a few frames a second over the whole clip, counted evenly: one palette for all of it, so colours do not shimmer
      await run(["-y", "-ss", f3(start), "-t", f3(duration), "-i", input, "-an", "-vf", `fps=3,scale=${Math.ceil(W / c)}:${Math.ceil(H / c)}:flags=area,eq=saturation=1.2:contrast=1.06,palettegen=max_colors=${Math.round(s.colours)}:stats_mode=full:reserve_transparent=0`, "-frames:v", "1", "-update", "1", out.palette], dir);
    }
  }
  if (look === "print") {
    const cell = Math.max(4, (s.dot * mn) / 1080), a = (s.angle * Math.PI) / 180, cs = Math.cos(a).toFixed(5), sn = Math.sin(a).toFixed(5);
    // each pixel's value is its squared distance from the centre of its rotated cell: a dot then grows with darkness
    const u = `(mod(X*${cs}+Y*${sn}\\,${f3(cell)})/${f3(cell)}-0.5)`, v = `(mod(-X*${sn}+Y*${cs}+${f3(cell * 4096)}\\,${f3(cell)})/${f3(cell)}-0.5)`;
    out.screen = `screen${id}.png`;
    await run(["-y", "-f", "lavfi", "-i", `color=c=black:s=${W}x${H}`, "-vf", `format=gray,geq=lum='min(255\\,510*(${u}*${u}+${v}*${v}))'`, "-frames:v", "1", "-update", "1", out.screen], dir);
  }
  if (look === "vhs" && s.stamp !== "off") {
    const font = ["C:/Windows/Fonts/consola.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", "/usr/share/fonts/dejavu/DejaVuSansMono.ttf", "/System/Library/Fonts/Menlo.ttc"].find((p) => fs.existsSync(p));
    if (font) { out.font = "stampfont" + path.extname(font); fs.copyFileSync(font, path.join(dir, out.font)); }
  }
  return out;
}

function stampText(format, date = new Date()) {
  const d = String(date.getDate()).padStart(2, "0"), m = String(date.getMonth() + 1).padStart(2, "0"), y = date.getFullYear();
  return format === "mm/dd/yyyy" ? `${m}/${d}/${y}` : format === "yyyy-mm-dd" ? `${y}-${m}-${d}` : `${d}/${m}/${y}`;
}

// the look itself: from label `inp` to label `out`, both W x H yuv420p
function body(look, inp, out, { W, H, dur, fps, seed, s, assets, bursts, date, n }) {
  const mn = Math.min(W, H), px = (v) => Math.max(1, Math.round((v * mn) / 1080));
  if (look === "pixelate") {
    const c = cell(s.block, W, H), w = Math.ceil(W / c), h = Math.ceil(H / c), k = (v) => f3(v / 100);
    const gb = s.palette === "Game Boy", diff = !(s.method === "ordered" || s.method === "none"); // error diffusion is steadier on a more strongly time-smoothed picture
    // 1. the picture is measured down to a w x h grid (whole c x c cells, identical in every frame); noise is removed over time only
    // 2. optional crispness: a light sharpen on the small picture, so edges survive the loss of detail
    let g = `movie=${assets.palette}[pl${n}];${inp}scale=${w}:${h}:flags=area,hqdn3d=0:0:${diff ? 14 : 6}:${diff ? 10 : 4.5},eq=saturation=${gb ? 0 : 1.2}:contrast=${gb ? 1.25 : 1.06}` +
      (s.edge ? `,unsharp=3:3:${f3(s.edge / 55)}:3:3:0` : "") + `,format=rgb24`;
    const q = `paletteuse=dither=${dithering(s)}`;
    if (s.outline) {
      // outlines: found on the small picture, so each is exactly one pixel wide and sits on the grid; multiplied over the palette colours
      g += `,split[pa${n}][pb${n}];[pb${n}]format=gray,gblur=sigma=0.6,edgedetect=mode=wires:low=0.06:high=0.16,negate,lutyuv=y='255-(255-val)*${k(s.outline)}',format=gbrp[po${n}];` +
        `[pa${n}][pl${n}]${q},format=gbrp[pq${n}];[pq${n}][po${n}]blend=all_mode=multiply`;
    } else g += `[ps${n}];[ps${n}][pl${n}]${q}`;
    g += `,scale=${w * c}:${h * c}:flags=neighbor,crop=${W}:${H}:0:0,format=yuv420p`;
    // 3. finishing on the big picture: gaps between pixels, scanlines, glow
    const t = Math.max(1, Math.round(c / 8));
    if (s.grid) g += `,drawgrid=x=0:y=0:w=${c}:h=${c}:t=${t}:c=black@${f3(0.5 * s.grid / 100)}`;
    if (s.scan) g += `,drawgrid=x=${W * 2}:y=${c - Math.max(1, Math.round(c / 3))}:w=${W * 4}:h=${c}:t=${Math.max(1, Math.round(c / 3))}:c=black@${f3(0.55 * s.scan / 100)}`;
    if (s.glow) g += `,split[ga${n}][gb${n}];[gb${n}]lutyuv=y='max(0,val-170)*255/85':u=128:v=128,gblur=sigma=${px(12)}[gl${n}];[ga${n}][gl${n}]blend=c0_mode=screen:c0_opacity=${k(s.glow)}:c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1`;
    return `${g},format=yuv420p${out}`;
  }
  if (look === "mosaic") {
    // a grid of flat-coloured tiles made from the picture, lit from one side. A 2D stylisation: nothing is rebuilt in 3D
    const c = Math.max(4, px(s.tile)), w = Math.ceil(W / c), h = Math.ceil(H / c), b = s.bevel / 100, t = Math.max(1, Math.round((c * s.depth) / 100)), a = c - t;
    const at = { "top-left": [[0, 0], [a, a]], "top-right": [[a, 0], [0, a]], "bottom-left": [[0, a], [a, 0]], "bottom-right": [[a, a], [0, 0]] }[s.light]; // [highlight edges, shadow edges]
    let g = `${inp}scale=${w}:${h}:flags=area,hqdn3d=0:0:8:6,eq=saturation=1.25:contrast=1.05,format=yuv444p,lutyuv=y='${steps(s.levels)}'` +
      // the same small brightness change on a tile in every frame (the noise pattern is fixed, not drawn again each frame)
      (s.variation ? `,noise=c0s=${Math.round(s.variation * 0.2)}:c0f=u:all_seed=11` : "") +
      `,scale=${w * c}:${h * c}:flags=neighbor,crop=${W}:${H}:0:0`;
    if (s.facet) g += `,geq=lum='lum(X\\,Y)*(1-${f3(0.22 * s.facet / 100)}*gt(mod(X\\,${c})+mod(Y\\,${c})\\,${c}))':cb='cb(X\\,Y)':cr='cr(X\\,Y)'`;
    if (b && s.highlight) g += `,drawgrid=x=${at[0][0]}:y=${at[0][1]}:w=${c}:h=${c}:t=${t}:c=white@${f3(0.44 * b * s.highlight / 100)}`;
    if (b && s.shadow) g += `,drawgrid=x=${at[1][0]}:y=${at[1][1]}:w=${c}:h=${c}:t=${t}:c=black@${f3(0.7 * b * s.shadow / 100)}`;
    if (s.ambient) g += `,vignette=PI/${f3(4 + 6 * (s.ambient / 100))}`;
    return `${g},format=yuv420p${out}`;
  }
  if (look === "poster") {
    const w = even(W / 2), h = even(H / 2), levels = Math.round(s.levels), edges = s.edges / 100, line = Math.round(s.line), sm = s.smooth / 100;
    const high = f3(0.24 - 0.14 * edges), low = f3((0.24 - 0.14 * edges) / 2.5);
    // cel shadow: the darker part of the picture is pushed down in one flat step, so shadows have a shape instead of a gradient
    const shade = s.shadow ? `lutyuv=y='if(lt(val,120),16+(val-16)*${f3(1 - (0.5 * s.shadow) / 100)},val)',` : "";
    let colour = `[pa${n}]scale=${w}:${h}:flags=area,hqdn3d=3:2:6:4,bilateral=sigmaS=${f3(3 + 9 * sm)}:sigmaR=${f3(0.06 + 0.14 * sm)},eq=saturation=${f3(s.saturation / 100)}:contrast=${f3(s.contrast / 100)},${shade}`;
    if (s.skin) {
      // skin is found by its colour; there the bands are finer (twice as many), so faces do not break into patches
      colour += `format=yuv444p,split=3[c1${n}][c2${n}][c3${n}];[c1${n}]lutyuv=y='${steps(levels, 0.97)}'[q1${n}];[c2${n}]lutyuv=y='${steps(levels * 2 + 2)}'[q2${n}];` +
        `[c3${n}]extractplanes=u+v[cu${n}][cv${n}];[cu${n}][cv${n}]lut2=c0='if(between(x,80,125)*between(y,136,175),${Math.round(2.55 * s.skin)},0)',gblur=sigma=${px(3)},format=gray,split=3[m1${n}][m2${n}][m3${n}];[m1${n}][m2${n}][m3${n}]mergeplanes=0x001020:yuv444p[mk${n}];` +
        `[q1${n}][q2${n}][mk${n}]maskedmerge,scale=${W}:${H}:flags=bicubic,format=gbrp[pc${n}]`;
    } else colour += `lutyuv=y='${steps(levels, 0.97)}',scale=${W}:${H}:flags=bicubic,format=gbrp[pc${n}]`;
    const ink = `[pb${n}]format=gray,hqdn3d=4:0:9:0,gblur=sigma=${f3(px(1.4))},edgedetect=mode=wires:low=${low}:high=${high},tmix=frames=3:weights='1 2 1',lutyuv=y='if(gt(val,90),255,0)'` +
      ",dilation".repeat(Math.max(0, line - 1)) + `,gblur=sigma=${f3(0.5 + 0.8 * sm)},negate,lutyuv=y='255-(255-val)*${f3(edges ? 0.55 + 0.45 * edges : 0)}',format=gbrp[pe${n}]`;
    return `${inp}format=yuv420p,split[pa${n}][pb${n}];${colour};${ink};[pc${n}][pe${n}]blend=all_mode=multiply,format=yuv420p${out}`;
  }
  if (look === "print") {
    const w = even(W / 2), h = even(H / 2), levels = Math.round(s.inks), edges = s.edges / 100, line = 2;
    const high = f3(0.24 - 0.14 * edges), low = f3((0.24 - 0.14 * edges) / 2.5), reg = Math.round(px(s.registration));
    // colour separation: few ink tones; misregistration slides the colour layer against the black ink and dots (the ink never moves)
    const colour = `[pa${n}]scale=${w}:${h}:flags=area,hqdn3d=3:2:6:4,bilateral=sigmaS=6:sigmaR=0.12,eq=saturation=${s.mode === "colour" ? f3(s.pop / 100) : 0}:contrast=1.05,` +
      `lutyuv=y='${steps(levels, 0.85)}',scale=${W}:${H}:flags=bicubic,format=gbrp` + (reg ? `,rgbashift=rh=${reg}:rv=${reg}:bh=-${reg}:bv=-${Math.max(1, Math.round(reg / 2))}` : "") + `[pc${n}]`;
    const ink = `[pb${n}]format=gray,hqdn3d=4:0:9:0,gblur=sigma=${f3(px(1.4))},edgedetect=mode=wires:low=${low}:high=${high},tmix=frames=3:weights='1 2 1',lutyuv=y='if(gt(val,90),255,0)'` +
      ",dilation".repeat(line - 1) + `,gblur=sigma=0.7,negate,lutyuv=y='255-(255-val)*${f3(edges ? 0.55 + 0.45 * edges : 0)}',format=gbrp[pe${n}]`;
    const I = f3(s.ink / 100), k = f3(s.density / 100);
    // a real halftone: dots on a rotated screen, larger where the picture is darker, none in the highlights
    let g = `${inp}format=yuv420p,split[pa${n}][pb${n}];${colour};${ink};[pc${n}][pe${n}]blend=all_mode=multiply,split[pf${n}][pg${n}];movie=${assets.screen},format=gray[sc${n}];[pg${n}]format=yuv420p,extractplanes=y[pl${n}];` +
      `[pl${n}][sc${n}]lut2=c0='if(lt(y,(225-x)*${f3(0.6 * k)}),255*(1-${I}),255)':shortest=0:repeatlast=1,gblur=sigma=0.6,format=gbrp[pm${n}];[pf${n}][pm${n}]blend=all_mode=multiply:shortest=1,format=yuv420p`;
    // paper: warm off-white and a fixed (not moving) fibre pattern, so it reads as one sheet
    if (s.paper) g += `,colorchannelmixer=rr=${f3(1 - 0.04 * s.paper / 100)}:gg=${f3(1 - 0.08 * s.paper / 100)}:bb=${f3(1 - 0.2 * s.paper / 100)},noise=alls=${Math.round(s.paper * 0.14)}:allf=u:all_seed=5`;
    return `${g},format=yuv420p${out}`;
  }
  if (look === "grade") {
    const g = s.grade / 100, bloom = s.bloom / 100, T = Math.round(s.threshold), a = s.contrast / 100, r = s.rolloff / 100, e = s.exposure / 100, t = s.temp / 100, ti = s.tint / 100;
    // one filmic curve: a small lift in the blacks (never crushed), contrast in the middle, a shoulder that rolls the whites off (never clipped)
    const filmic = `curves=all='0/0.012 0.25/${f3(0.25 - 0.07 * a + 0.05 * e)} 0.5/${f3(0.5 + 0.1 * e)} 0.75/${f3(0.75 + 0.05 * a + 0.05 * e)} 1/${f3(1 - 0.07 * r)}'`;
    const wb = t || ti ? `,colorbalance=rs=${f3(0.05 * t)}:rm=${f3(0.08 * t)}:rh=${f3(0.05 * t)}:bs=${f3(-0.05 * t)}:bm=${f3(-0.08 * t)}:bh=${f3(-0.05 * t)}:gs=${f3(-0.04 * ti)}:gm=${f3(-0.07 * ti)}:gh=${f3(-0.04 * ti)}` : "";
    // skin is found by its colour and gets only part of the teal-and-orange shift
    return `${inp}format=gbrp,${filmic}${wb}${s.vibrance ? `,vibrance=intensity=${f3(s.vibrance / 50)}` : ""},eq=saturation=1.08,split=3[ga${n}][gb${n}][gk${n}];` +
      `[gb${n}]colorbalance=rs=${f3(-0.09 * g)}:bs=${f3(0.13 * g)}:rm=${f3(-0.01 * g)}:rh=${f3(0.11 * g)}:bh=${f3(-0.1 * g)},format=yuv444p[gg${n}];` +
      `[gk${n}]format=yuv444p,extractplanes=u+v[gu${n}][gv${n}];[gu${n}][gv${n}]lut2=c0='if(between(x,80,125)*between(y,136,175),${Math.round(2.55 * s.skin)},0)',gblur=sigma=${px(6)},format=yuv444p,lutyuv=u=val:v=val[gm0${n}];` +
      `[gm0${n}]extractplanes=y,split=3[m1${n}][m2${n}][m3${n}];[m1${n}][m2${n}][m3${n}]mergeplanes=0x001020:yuv444p[gm${n}];` +
      `[ga${n}]format=yuv444p[gp${n}];[gg${n}][gp${n}][gm${n}]maskedmerge,format=yuv420p,split[gh0${n}][gh1${n}];` +
      // bloom only from what is brighter than the threshold, so the rest of the picture does not haze
      `[gh1${n}]lutyuv=y='max(0,val-${T})*255/${255 - T}':u=128:v=128,gblur=sigma=${px(18)}[gl${n}];` +
      `[gh0${n}][gl${n}]blend=c0_mode=screen:c0_opacity=${f3(bloom)}:c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1` +
      (s.sharpen ? `,unsharp=5:5:${f3(s.sharpen / 100)}:5:5:0` : "") + (s.vignette ? `,vignette=PI/${f3(3 + 6 * (s.vignette / 100))}` : "") + `,format=yuv420p${out}`;
  }
  if (look === "vhs") {
    const j = Math.round(px(10) * (s.jitter / 100)), mw = 4, mh = even(H / px(4)), r = rng(Math.round(seed * 977) + 5);
    const cs = Math.round((px(3) * s.bleed) / 50), bl = Math.round((px(8) * s.bleed) / 50), soft = (0.7 * s.soft) / 30;
    // a shift per line, mostly nothing, now and then a few lines pushed sideways
    const map = `color=c=gray:s=${mw}x${mh}:r=${fps}:d=${f3(dur + 0.5)},format=gray,geq=lum='128+${j}*sin(Y*2.7+N*1.9)*gt(sin(Y*0.11+N*0.83)\\,0.86)+${Math.min(1, j)}*sin(Y*0.5+N*3.1)',crop=1:ih:2:0,scale=${W}:${H}:flags=neighbor,format=gbrp[vx${n}];` +
      `color=c=0x808080:s=${W}x${H}:r=${fps}:d=${f3(dur + 0.5)},format=gbrp[vy${n}];`;
    const bh = even(H * (0.04 + 0.1 * (s.tracking / 100)));
    const band = s.tracking ? `color=c=0x808080:s=${W}x${bh}:r=${fps}:d=${f3(dur + 0.5)},noise=alls=90:allf=t+u:all_seed=${seed},format=yuva420p,colorchannelmixer=aa=${f3(0.35 + 0.3 * (s.tracking / 100))}[tb${n}];` : "";
    let g = map + band + `${inp}eq=saturation=${f3(s.colour / 100)}:contrast=1.04:gamma_r=1.04:gamma_b=0.96,curves=preset=vintage,format=yuv420p` +
      (bl ? `,boxblur=lr=0:cr=${bl}:cp=2` : "") + (cs ? `,chromashift=cbh=${cs}:crh=-${cs}` : "") + (soft ? `,gblur=sigma=${f3(soft)}` : "") +
      `,format=gbrp[vb${n}];[vb${n}][vx${n}][vy${n}]displace=edge=smear,format=yuv420p,noise=c0s=${Math.round(s.noise * 0.35)}:c0f=t+u:all_seed=${seed}`;
    // interlace combing: every other line comes from the frame before
    if (s.interlace) g += `,tblend=all_expr='if(eq(mod(Y\\,2)\\,0)\\,A\\,B)':all_opacity=${f3(0.55 * s.interlace / 100)}`;
    if (s.scanlines) g += `,drawgrid=w=iw:h=${Math.max(3, px(6))}:t=${Math.max(1, px(2))}:c=black@${f3((0.4 * s.scanlines) / 100)}`;
    // tracking: a band of static rolls up the picture in short spells
    if (s.tracking) { const P = f3(8 - 4 * (s.tracking / 100)), D = f3(0.5 + 2 * (s.tracking / 100)); g += `[vt${n}];[vt${n}][tb${n}]overlay=x=0:y='${H}-mod(t*${f3(H * 0.16)}\\,${H + bh})':enable='lt(mod(t\\,${P})\\,${D})'`; }
    // damage: short bursts of heavy noise, a brightness dip and a sideways tear, at fixed times
    if (s.damage) {
      const count = Math.min(60, Math.max(1, Math.round((dur / 5) * (s.damage / 100) * 2))), ev = [];
      for (let i = 0; i < count; i++) { const a = ((i + 0.2 + r() * 0.6) * (dur - 0.3)) / count; ev.push(`between(t,${f3(a)},${f3(a + 0.1 + r() * 0.3)})`); }
      const when = ev.join("+");
      g += `,noise=alls=${Math.round(30 + 0.5 * s.damage)}:allf=t+u:all_seed=${seed + 1}:enable='${when}',eq=brightness=-0.06:contrast=1.15:enable='${when}'`;
    }
    g += ",vignette=PI/4.5";
    if (s.rec === "on") g += `,drawbox=x=${Math.round(W * 0.06)}:y=${Math.round(H * 0.05)}:w=${px(24)}:h=${px(24)}:color=red@0.95:t=fill:enable='lt(mod(t,1.2),0.7)'`;
    if (s.stamp !== "off" && assets.font) g += `,drawtext=fontfile=${assets.font}:text='${stampText(s.stamp, date)}':fontsize=${px(40)}:fontcolor=white@0.9:shadowx=2:shadowy=2:x=w*0.06:y=h*0.9`;
    return `${g},format=yuv420p${out}`;
  }
  if (look === "grain") {
    const r = s.rolloff / 100, c = Math.max(1, (s.size * mn) / 1080), a = Math.round(s.amount * 0.45), m = s.midtones / 100, fa = Math.round(a * 0.8 * (s.fine / 100));
    const T = f3(dur + 0.5), seg = [];
    // grain is new in every frame (the `t` flag), made a little larger than a pixel; an optional second, finer layer sits on top
    seg.push(`color=c=0x808080:s=${even(W / c)}x${even(H / c)}:r=${fps}:d=${T},format=yuv420p,noise=c0s=${a}:c0f=t+u:all_seed=${seed},scale=${W}:${H}:flags=bilinear,format=yuv420p[gn${n}]`);
    let grainIn = `[gn${n}]`;
    if (fa) { seg.push(`color=c=0x808080:s=${W}x${H}:r=${fps}:d=${T},format=yuv420p,noise=c0s=${fa}:c0f=t+u:all_seed=${seed + 7}[gf${n}]`, `[gn${n}][gf${n}]blend=all_expr='A+B-128':shortest=1[gq${n}]`); grainIn = `[gq${n}]`; }
    // the picture: soft contrast, whites rolled off, optional exposure flicker
    let src = `${inp}curves=all='0/0 0.5/0.5 0.8/${f3(0.8 - 0.025 * r)} 1/${f3(1 - 0.06 * r)}',eq=saturation=0.96` + (s.flicker ? `,eq=brightness='${f3(0.02 * s.flicker / 100)}*sin(n*5.7)':eval=frame` : "");
    if (s.halation) {
      // halation: the brightest parts glow red-orange, as light scatters back through film
      src += `,format=gbrp,split[ha${n}][hb${n}];[hb${n}]format=gray,lutyuv=y='max(0,val-200)*255/55',gblur=sigma=${px(22)},format=gbrp,colorchannelmixer=rr=1:gg=0.35:bb=0.1[hl${n}];[ha${n}][hl${n}]blend=all_mode=screen:all_opacity=${f3(s.halation / 100)}:shortest=1`;
    }
    seg.push(`${src},format=yuv420p[gs${n}]`);
    // grain on brightness only; with mid-tone weighting it is strongest in the mid tones and fades toward black and white
    const mix = m ? `blend=c0_expr='A+(B-128)*(${f3(1 - m)}+${f3(m)}*4*A/255*(1-A/255))':c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1:shortest=1`
      : "blend=c0_mode=grainmerge:c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1:shortest=1";
    if (s.weave) {
      // gate weave: the whole picture moves a few pixels, never the same way twice in a row; the edges are trimmed to make room
      const wv = Math.max(1, Math.round(px(14) * (s.weave / 100)));
      seg.push(`[gs${n}]${grainIn}${mix},crop=w=iw-${2 * wv}:h=ih-${2 * wv}:x='${wv}*(1+0.6*sin(n*2.3)+0.4*sin(n*0.71+1))':y='${wv}*(1+0.5*sin(n*1.9+2)+0.5*sin(n*0.53))':exact=1,scale=${W}:${H}:flags=bilinear,format=yuv420p${out}`);
    } else seg.push(`[gs${n}]${grainIn}${mix}${out}`);
    return seg.join(";");
  }
  if (look === "sepia") {
    const t = s.tone / 100, lum = [0.3, 0.59, 0.11], tint = [1.1, 0.98, 0.78], f = s.fade / 100, sh = s.shadow / 100, r = rng(Math.round(seed * 613) + 9);
    const m = tint.map((k, row) => lum.map((l, col) => f3((row === col ? 1 - t : 0) + t * l * k)).join(":")).join(":0:");
    let g = `${inp}format=gbrp,colorchannelmixer=${m},${sCurve(s.curve / 100)}`;
    if (s.fade) g += `,curves=all='0/${f3(0.1 * f)} 1/${f3(1 - 0.05 * f)}'`; // lifted blacks, softened whites
    if (s.shadow) g += `,colorbalance=rs=${f3(0.07 * sh)}:gs=${f3(0.02 * sh)}:bs=${f3(-0.08 * sh)}`;
    g += ",format=yuv420p";
    // paper: a grain pattern that stays put, darker, warmer edges
    if (s.paper) g += `,noise=alls=${Math.round(s.paper * 0.12)}:allf=u:all_seed=3,vignette=PI/${f3(4 + 3 * (s.paper / 100))}`;
    // dust and scratches: each sits at one fixed place and shows for two frames now and then
    const d = s.dust / 100, scratches = Math.ceil(d * 5), specks = Math.ceil(d * 14);
    for (let i = 0; i < scratches; i++) g += `,drawbox=x=${Math.round(W * (0.05 + 0.9 * r()))}:y=0:w=${px(1.5)}:h=ih:color=white@${f3(0.25 + 0.2 * r())}:t=fill:enable='lt(mod(t+${f3(r() * 7)}\\,${f3(3 + r() * 5)})\\,0.08)'`;
    for (let i = 0; i < specks; i++) g += `,drawbox=x=${Math.round(W * r())}:y=${Math.round(H * r())}:w=${px(3 + r() * 4)}:h=${px(3 + r() * 4)}:color=black@${f3(0.5 + 0.3 * r())}:t=fill:enable='lt(mod(t+${f3(r() * 7)}\\,${f3(2 + r() * 4)})\\,0.08)'`;
    return `${g},format=yuv420p${out}`;
  }
  if (look === "mono") {
    // a colour filter on the lens lightens its own colour and darkens the opposite one: here it re-weights the channels
    const FM = { none: [1, 1, 1], red: [2, 0.55, 0.15], orange: [1.7, 0.8, 0.25], yellow: [1.4, 1.1, 0.4], green: [0.5, 1.8, 0.4], blue: [0.4, 0.6, 2.2] }[s.filter];
    const raw = [s.red * FM[0], s.green * FM[1], s.blue * FM[2]], sum = raw.reduce((x, y) => x + y, 0) || 1, w = raw.map((v) => f3(v / sum)), row = w.join(":"), f = s.fade / 100;
    let g = `${inp}format=gbrp,colorchannelmixer=${row}:0:${row}:0:${row},eq=contrast=${f3(s.contrast / 100)},${sCurve(s.curve / 100)}`;
    if (s.fade) g += `,curves=all='0/${f3(0.1 * f)} 1/${f3(1 - 0.05 * f)}'`;
    if (s.toning !== "neutral") g += s.toning === "warm" ? ",colorbalance=rs=0.05:rm=0.03:bs=-0.05:bm=-0.03" : ",colorbalance=rs=-0.04:rm=-0.02:bs=0.05:bm=0.03";
    g += ",format=yuv420p";
    // grain on brightness only, new in every frame
    if (s.grain) g += `,noise=c0s=${Math.round(s.grain * 0.4)}:c0f=t+u:all_seed=${seed}`;
    if (s.glow) g += `,split[ga${n}][gb${n}];[gb${n}]gblur=sigma=${px(10)}[gl${n}];[ga${n}][gl${n}]blend=c0_mode=screen:c0_opacity=${f3(0.3 * s.glow / 100)}:c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1:shortest=1`;
    return `${g},format=yuv420p${out}`;
  }
  if (look === "glitch") return glitchV2(inp, out, W, H, dur, seed, { rate: s.rate / 100, intensity: s.intensity / 100, times: s.sync === "steady" ? null : bursts, s, n });
  return `${inp}null${out}`;
}

// Neon glitch V2 (the story page keeps using ../glitch for its own glitch; this one has the settings). Bursts are short (0.08 to 0.22 s) and
// start at fixed seeded times, or on the beat and at cuts; outside a burst the picture is clean apart from a mild constant colour fringe and scanlines.
function glitchV2(inp, out, W, H, dur, seed, { rate, intensity, times, s, n }) {
  const r = rng(Math.round(seed * 1000) + 1), bursts = [];
  if (times && times.length) for (const t of times) { if (t < dur - 0.1) bursts.push({ a: t, b: t + 0.08 + r() * 0.14 }); }
  else for (let t = 0.12; t < dur - 0.3; t += (2.2 + r() * 2.6) / rate) bursts.push({ a: t, b: t + 0.08 + r() * 0.14 });
  const on = (list) => list.map((x) => `between(t,${x.a.toFixed(3)},${x.b.toFixed(3)})`).join("+") || "0";
  const grid = Math.max(2, Math.round(H / 640)), lines = Math.max(3, Math.round(H / 480)), all = on(bursts);
  const bands = s.tear ? [0, 1].map((k) => {
    const h = even(H * (0.06 + r() * 0.1)), y = even(H * (0.12 + r() * 0.66)), x = Math.round(W * (0.03 + r() * 0.05) * intensity * (s.tear / 60)) * (k ? -1 : 1);
    return { h, y, x, when: on(bursts.filter((_, i) => i % 2 === k || r() < 0.35)) };
  }) : [];
  const nb = Math.ceil((s.blocks / 100) * 4), blocks = [];
  for (let i = 0; i < nb; i++) {
    const bw = even(W * (0.12 + r() * 0.25)), bh = even(H * (0.015 + r() * 0.05)), x = even(r() * (W - bw)), y = even(r() * (H - bh));
    blocks.push({ bw, bh, x, y, dx: Math.round(W * (0.04 + r() * 0.12) * intensity) * (r() < 0.5 ? -1 : 1), when: on(bursts.filter((_, j) => j % nb === i % nb || r() < 0.3)), flip: r() < 0.4 });
  }
  const ab = Math.round((grid * s.aberration) / 30), sp = Math.round(grid * 6 * intensity * (s.split / 60)), vsp = Math.round(grid * 2 * intensity * (s.split / 60));
  const L = (i) => `[gl${n}_${i}]`, count = 1 + bands.length + blocks.length, seg = [];
  seg.push(`${inp}${ab ? `rgbashift=rh=${ab}:bh=-${ab},` : ""}${s.neon ? `eq=saturation=${f3(1 + 0.5 * (s.neon / 100))}:contrast=${f3(1 + 0.08 * (s.neon / 100))},colorbalance=bs=${f3(0.1 * (s.neon / 100))}:rs=${f3(-0.04 * (s.neon / 100))}:gh=${f3(-0.05 * (s.neon / 100))},` : ""}split=${count}` + Array.from({ length: count }, (_, i) => L(i)).join(""));
  let cur = L(0), k = 1, step = 0;
  const next = () => `[gm${n}_${++step}]`;
  for (const b of bands) { seg.push(`${L(k)}crop=iw:${b.h}:0:${b.y}[gb${n}_${k}]`); const o = next(); seg.push(`${cur}[gb${n}_${k}]overlay=x=${b.x}:y=${b.y}:enable='${b.when}'${o}`); cur = o; k++; }
  for (const b of blocks) { seg.push(`${L(k)}crop=${b.bw}:${b.bh}:${b.x}:${b.y}${b.flip ? ",negate" : ""}[gb${n}_${k}]`); const o = next(); seg.push(`${cur}[gb${n}_${k}]overlay=x=${Math.max(0, Math.min(W - b.bw, b.x + b.dx))}:y=${b.y}:enable='${b.when}'${o}`); cur = o; k++; }
  // the burst itself: a strong RGB split, static and a brightness kick, only while a burst is on
  let tail = `${cur}` + (sp && s.split ? `rgbashift=rh=-${sp}:bh=${sp}:gv=${vsp}:enable='${all}',` : "") +
    `noise=alls=${Math.min(60, Math.round(22 * intensity))}:allf=t:enable='${all}',eq=brightness=0.06:contrast=1.12:enable='${all}'`;
  if (s.scan) tail += `,drawgrid=w=iw:h=${lines}:t=1:c=black@${f3(0.22 * (s.scan / 40))}`;
  seg.push(`${tail},vignette=PI/5,format=yuv420p${out}`);
  return seg.join(";");
}

// look + strength as one chain. `n` keeps the labels of several clips apart
function chain(look, inp, out, { W, H, dur, fps = 30, seed = 3, set = {}, assets = {}, bursts = null, date, n = 0 }) {
  const s = settings(look, set), o = { W, H, dur, fps, seed, s, assets, bursts, date, n };
  if (look === "none") return `${inp}null${out}`;
  if (s.strength >= 100) return body(look, inp, out, o);
  return `${inp}split[st${n}][so${n}];${body(look, `[st${n}]`, `[sl${n}]`, o)};[sl${n}][so${n}]blend=all_mode=normal:all_opacity=${f3(s.strength / 100)}:shortest=1${out}`;
}

// burst times from the sound: sudden rises in loudness, at least `gap` seconds apart; the first frame of a later clip is a cut
function beatTimes(levels, { hop = 0.1, gap = 0.9, rise = 6, cut = false } = {}) {
  const out = cut ? [0] : [];
  for (let i = 3; i < levels.length; i++) {
    const before = (levels[i - 1] + levels[i - 2] + levels[i - 3]) / 3, t = i * hop;
    if (levels[i] > -40 && levels[i] - before >= rise && (!out.length || t - out[out.length - 1] >= gap)) out.push(+t.toFixed(2));
  }
  return out;
}

module.exports = { VERSION, PARAMS, PRESETS, STRENGTH, settings, prepare, chain, beatTimes, stampText };
