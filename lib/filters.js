// Free filter quality V2: the ten ffmpeg looks, with settings. Pixel processing only: nothing is redrawn, nothing is
// paid for. Every look takes `strength` (how much of the effect is mixed over the original) and a few settings of its own.
const fs = require("fs");
const path = require("path");
const { glitchFilter } = require("../glitch");

const VERSION = 3; // raise when a chain changes, so saved previews are made again

// look -> setting -> [label, min, max, default, step] or [label, [choices], default]
const PARAMS = {
  // Pixel art. block/colours/dither are the original three (old projects keep working); the rest are new and default to "off" or the old behaviour
  pixelate: { block: ["Pixel size", 3, 48, 12, 1], palette: ["Palette", ["adaptive", "Game Boy", "Arcade 16"], "adaptive"], colours: ["Colours (adaptive)", 2, 64, 48, 2],
    method: ["Dither method", ["ordered", "floyd-steinberg", "sierra", "atkinson", "none"], "ordered"], dither: ["Dither amount (ordered)", 0, 100, 30, 5],
    edge: ["Edge crispness", 0, 100, 0, 5], outline: ["Pixel outline", 0, 100, 0, 5], grid: ["Pixel gaps", 0, 100, 0, 5], scan: ["Scanlines", 0, 100, 0, 5], glow: ["Glow", 0, 100, 0, 5] },
  mosaic: { tile: ["Tile size", 10, 48, 18, 1], levels: ["Tones", 5, 20, 10, 1], bevel: ["Bevel", 0, 100, 40, 5] },
  poster: { levels: ["Colour bands", 4, 16, 9, 1], edges: ["Edge strength", 0, 100, 45, 5], line: ["Line thickness", 1, 4, 2, 1] },
  print: { dot: ["Dot size", 5, 20, 9, 1], angle: ["Screen angle", 0, 90, 45, 5], density: ["Dot density", 40, 160, 100, 5], ink: ["Dot intensity", 0, 100, 50, 5] },
  grade: { grade: ["Teal and orange", 0, 100, 55, 5], bloom: ["Bloom", 0, 100, 40, 5], threshold: ["Bloom starts at", 120, 235, 185, 5] },
  vhs: { jitter: ["Line jitter", 0, 100, 25, 5], noise: ["Tape noise", 0, 100, 40, 5], scanlines: ["Scanlines", 0, 100, 40, 5], rec: ["REC dot", ["on", "off"], "on"], stamp: ["Date stamp", ["off", "dd/mm/yyyy", "mm/dd/yyyy", "yyyy-mm-dd"], "off"] },
  grain: { amount: ["Grain", 0, 100, 40, 5], size: ["Grain size", 1, 4, 2, 0.5], rolloff: ["Highlight roll-off", 0, 100, 40, 5] },
  sepia: { tone: ["Sepia tone", 0, 100, 80, 5], curve: ["Depth", 0, 100, 35, 5] },
  mono: { red: ["Red weight", 0, 100, 35, 1], green: ["Green weight", 0, 100, 55, 1], blue: ["Blue weight", 0, 100, 10, 1], contrast: ["Contrast", 80, 130, 104, 2], curve: ["Depth", 0, 100, 35, 5] },
  glitch: { rate: ["Bursts", 25, 300, 100, 25], intensity: ["Intensity", 25, 200, 100, 25], sync: ["Burst timing", ["steady", "beat and cuts"], "steady"] },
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
  mosaic: { Fine: { tile: 12, levels: 14 }, "Big tiles": { tile: 30, levels: 8, bevel: 60 } },
  poster: { Soft: { levels: 12, edges: 25, line: 1 }, Bold: { levels: 6, edges: 80, line: 3 } },
  print: { "Fine screen": { dot: 6, ink: 40 }, "Big dots": { dot: 14, ink: 65 } },
  grade: { Subtle: { grade: 30, bloom: 20 }, Strong: { grade: 85, bloom: 60 } },
  vhs: { "Clean tape": { jitter: 10, noise: 20, scanlines: 20 }, "Worn tape": { jitter: 60, noise: 70, scanlines: 60, stamp: "dd/mm/yyyy" } },
  grain: { Fine: { amount: 25, size: 1 }, Heavy: { amount: 70, size: 3 } },
  sepia: { Light: { tone: 50, curve: 20 }, Deep: { tone: 100, curve: 70 } },
  mono: { Soft: { contrast: 98, curve: 10 }, "Red filter": { red: 70, green: 25, blue: 5, contrast: 110, curve: 50 } },
  glitch: { Calm: { rate: 50, intensity: 50 }, "On the beat": { sync: "beat and cuts" } },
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
    const c = Math.max(4, px(s.tile)), w = Math.ceil(W / c), h = Math.ceil(H / c), b = s.bevel / 100, t = Math.max(1, Math.round(c / 12));
    return `${inp}scale=${w}:${h}:flags=area,hqdn3d=0:0:8:6,eq=saturation=1.25:contrast=1.05,format=yuv444p,` +
      `lutyuv=y='${steps(s.levels)}',scale=${w * c}:${h * c}:flags=neighbor,crop=${W}:${H}:0:0` +
      (b ? `,drawgrid=x=0:y=0:w=${c}:h=${c}:t=${t}:c=white@${f3(0.22 * b)},drawgrid=x=-${t}:y=-${t}:w=${c}:h=${c}:t=${t}:c=black@${f3(0.35 * b)}` : "") + `,format=yuv420p${out}`;
  }
  if (look === "poster" || look === "print") {
    const w = even(W / 2), h = even(H / 2), print = look === "print";
    const levels = print ? 7 : Math.round(s.levels), edges = print ? 0.4 : s.edges / 100, line = print ? 2 : Math.round(s.line);
    const high = f3(0.24 - 0.14 * edges), low = f3((0.24 - 0.14 * edges) / 2.5);
    // flat colour from a half-size copy (fast, and smoother); lines found on the full-size picture after denoising
    const colour = `[pa${n}]scale=${w}:${h}:flags=area,hqdn3d=3:2:6:4,bilateral=sigmaS=6:sigmaR=0.12,eq=saturation=${print ? 1.25 : 1.35}:contrast=${print ? 1.05 : 1.06},` +
      `lutyuv=y='${steps(levels, print ? 0.85 : 0.97)}',scale=${W}:${H}:flags=bicubic,format=gbrp[pc${n}]`;
    const ink = `[pb${n}]format=gray,hqdn3d=4:0:9:0,gblur=sigma=${f3(px(1.4))},edgedetect=mode=wires:low=${low}:high=${high},tmix=frames=3:weights='1 2 1',lutyuv=y='if(gt(val,90),255,0)'` +
      ",dilation".repeat(Math.max(0, line - 1)) + `,gblur=sigma=0.7,negate,lutyuv=y='255-(255-val)*${f3(edges ? 0.55 + 0.45 * edges : 0)}',format=gbrp[pe${n}]`;
    let g = `${inp}format=yuv420p,split[pa${n}][pb${n}];${colour};${ink};[pc${n}][pe${n}]blend=all_mode=multiply`;
    if (print) { // a real halftone: dots on a rotated screen, larger where the picture is darker, none in the highlights
      const I = f3(s.ink / 100), k = f3(s.density / 100);
      g += `,split[pf${n}][pg${n}];movie=${assets.screen},format=gray[sc${n}];[pg${n}]format=yuv420p,extractplanes=y[pl${n}];` +
        `[pl${n}][sc${n}]lut2=c0='if(lt(y,(225-x)*${f3(0.6 * k)}),255*(1-${I}),255)':shortest=0:repeatlast=1,gblur=sigma=0.6,format=gbrp[pm${n}];[pf${n}][pm${n}]blend=all_mode=multiply:shortest=1`;
    }
    return `${g},format=yuv420p${out}`;
  }
  if (look === "grade") {
    const g = s.grade / 100, bloom = s.bloom / 100, T = Math.round(s.threshold);
    // skin is found by its colour and gets only a third of the teal-and-orange shift
    return `${inp}${sCurve(0.5)},eq=saturation=1.08,split=3[ga${n}][gb${n}][gk${n}];` +
      `[gb${n}]colorbalance=rs=${f3(-0.09 * g)}:bs=${f3(0.13 * g)}:rm=${f3(-0.01 * g)}:rh=${f3(0.11 * g)}:bh=${f3(-0.1 * g)},format=yuv444p[gg${n}];` +
      `[gk${n}]format=yuv444p,extractplanes=u+v[gu${n}][gv${n}];[gu${n}][gv${n}]lut2=c0='if(between(x,80,125)*between(y,136,175),170,0)',gblur=sigma=${px(6)},format=yuv444p,lutyuv=u=val:v=val[gm0${n}];` +
      `[gm0${n}]extractplanes=y,split=3[m1${n}][m2${n}][m3${n}];[m1${n}][m2${n}][m3${n}]mergeplanes=0x001020:yuv444p[gm${n}];` +
      `[ga${n}]format=yuv444p[gp${n}];[gg${n}][gp${n}][gm${n}]maskedmerge,format=yuv420p,split[gh0${n}][gh1${n}];` +
      // bloom only from what is brighter than the threshold, so the rest of the picture does not haze
      `[gh1${n}]lutyuv=y='max(0,val-${T})*255/${255 - T}':u=128:v=128,gblur=sigma=${px(18)}[gl${n}];` +
      `[gh0${n}][gl${n}]blend=c0_mode=screen:c0_opacity=${f3(bloom)}:c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1,unsharp=5:5:0.35:5:5:0,vignette=PI/6,format=yuv420p${out}`;
  }
  if (look === "vhs") {
    const j = Math.round(px(10) * (s.jitter / 100)), mw = 4, mh = even(H / px(4));
    // a shift per line, mostly nothing, now and then a few lines pushed sideways
    const map = `color=c=gray:s=${mw}x${mh}:r=${fps}:d=${f3(dur + 0.5)},format=gray,geq=lum='128+${j}*sin(Y*2.7+N*1.9)*gt(sin(Y*0.11+N*0.83)\\,0.86)+${Math.min(1, j)}*sin(Y*0.5+N*3.1)',crop=1:ih:2:0,scale=${W}:${H}:flags=neighbor,format=gbrp[vx${n}];` +
      `color=c=0x808080:s=${W}x${H}:r=${fps}:d=${f3(dur + 0.5)},format=gbrp[vy${n}];`;
    let g = map + `${inp}eq=saturation=0.8:contrast=1.04:gamma_r=1.04:gamma_b=0.96,curves=preset=vintage,format=yuv420p,boxblur=lr=0:cr=${px(8)}:cp=2,chromashift=cbh=${px(3)}:crh=-${px(3)},` +
      `gblur=sigma=${f3(0.7)},format=gbrp[vb${n}];[vb${n}][vx${n}][vy${n}]displace=edge=smear,format=yuv420p,noise=c0s=${Math.round(s.noise * 0.35)}:c0f=t+u:all_seed=${seed}`;
    if (s.scanlines) g += `,drawgrid=w=iw:h=${Math.max(3, px(6))}:t=${Math.max(1, px(2))}:c=black@${f3((0.4 * s.scanlines) / 100)}`;
    g += ",vignette=PI/4.5";
    if (s.rec === "on") g += `,drawbox=x=${Math.round(W * 0.06)}:y=${Math.round(H * 0.05)}:w=${px(24)}:h=${px(24)}:color=red@0.95:t=fill:enable='lt(mod(t,1.2),0.7)'`;
    if (s.stamp !== "off" && assets.font) g += `,drawtext=fontfile=${assets.font}:text='${stampText(s.stamp, date)}':fontsize=${px(40)}:fontcolor=white@0.9:shadowx=2:shadowy=2:x=w*0.06:y=h*0.9`;
    return `${g},format=yuv420p${out}`;
  }
  if (look === "grain") {
    const r = s.rolloff / 100, c = Math.max(1, (s.size * mn) / 1080), a = Math.round(s.amount * 0.45);
    // grain on brightness only, made a little larger than a pixel, new in every frame
    return `color=c=0x808080:s=${even(W / c)}x${even(H / c)}:r=${fps}:d=${f3(dur + 0.5)},format=yuv420p,noise=c0s=${a}:c0f=t+u:all_seed=${seed},scale=${W}:${H}:flags=bilinear,format=yuv420p[gn${n}];` +
      `${inp}curves=all='0/0 0.5/0.5 0.8/${f3(0.8 - 0.025 * r)} 1/${f3(1 - 0.06 * r)}',eq=saturation=0.96,format=yuv420p[gs${n}];` +
      `[gs${n}][gn${n}]blend=c0_mode=grainmerge:c1_mode=normal:c1_opacity=1:c2_mode=normal:c2_opacity=1:shortest=1${out}`;
  }
  if (look === "sepia") {
    const t = s.tone / 100, lum = [0.3, 0.59, 0.11], tint = [1.1, 0.98, 0.78];
    const m = tint.map((k, row) => lum.map((l, col) => f3((row === col ? 1 - t : 0) + t * l * k)).join(":")).join(":0:");
    return `${inp}format=gbrp,colorchannelmixer=${m},${sCurve(s.curve / 100)},format=yuv420p${out}`;
  }
  if (look === "mono") {
    const sum = s.red + s.green + s.blue || 1, w = [s.red, s.green, s.blue].map((v) => f3(v / sum));
    const row = w.join(":");
    return `${inp}format=gbrp,colorchannelmixer=${row}:0:${row}:0:${row},eq=contrast=${f3(s.contrast / 100)},${sCurve(s.curve / 100)},format=yuv420p${out}`;
  }
  if (look === "glitch") return glitchFilter(inp, out, W, H, dur, seed, { rate: s.rate / 100, intensity: s.intensity / 100, times: s.sync === "steady" ? null : bursts });
  return `${inp}null${out}`;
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
