// Explainer Studio scene engine. One plain script that runs in the render page (headless Chrome) and, for its pure helpers,
// in Node (tests). A frame is a pure function of (scene, t): no Math.random, no Date, no network, no DOM text.
// Every text drawn is measured and recorded in a registry (screen-space boxes) so a check can find clipped or overlapping text.
(function (root) {
  "use strict";
  const VERSION = 5; // bump when drawing changes: it is part of every scene's cache key

  const SIZES = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = {
    out3: (t) => 1 - Math.pow(1 - t, 3),
    out4: (t) => 1 - Math.pow(1 - t, 4),
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    back: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    lin: (t) => t,
  };
  const prog = (t, start, dur, f = ease.out3) => f(clamp((t - start) / Math.max(1e-6, dur), 0, 1));
  function prng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // ---------------- themes ----------------
  const THEMES = {
    midnight: { dark: true, bg0: "#0A0F1F", bg1: "#162040", glow: "#27407a", ink: "#F5F7FC", soft: "#BAC3DC", muted: "#7E89AA", grid: "rgba(255,255,255,0.07)", card: "rgba(255,255,255,0.06)", cardLine: "rgba(255,255,255,0.13)", track: "rgba(255,255,255,0.10)", accents: ["#4CC9F0", "#F9C74F", "#F9844A", "#90BE6D", "#B388FF", "#F72585"], land: "#27386A", coast: "#5470BC", sea0: "#0A1126", sea1: "#111B3A" },
    paper: { dark: false, bg0: "#F7F2E8", bg1: "#EEE6D3", glow: "#FFFFFF", ink: "#18181C", soft: "#43434B", muted: "#8B8676", grid: "rgba(0,0,0,0.07)", card: "rgba(255,255,255,0.72)", cardLine: "rgba(0,0,0,0.10)", track: "rgba(0,0,0,0.08)", accents: ["#D1495B", "#2E86AB", "#E9A100", "#00798C", "#6A4C93", "#3A7D44"], land: "#E0D3B3", coast: "#AD9A70", sea0: "#F6F0E1", sea1: "#EBE3CF" },
    blueprint: { dark: false, bg0: "#EAF1F8", bg1: "#D7E5F3", glow: "#FFFFFF", ink: "#0F2238", soft: "#3A5069", muted: "#7A8DA3", grid: "rgba(15,34,56,0.09)", card: "rgba(255,255,255,0.78)", cardLine: "rgba(15,34,56,0.15)", track: "rgba(15,34,56,0.10)", accents: ["#0A74DA", "#F59E0B", "#E4572E", "#12A072", "#7C4DFF", "#D81B60"], land: "#C3D5E8", coast: "#7F9CBD", sea0: "#F4F8FD", sea1: "#E4EDF7" },
    signal: { dark: true, bg0: "#050505", bg1: "#15110A", glow: "#3a2a00", ink: "#FFFFFF", soft: "#DADADA", muted: "#8C8C8C", grid: "rgba(255,255,255,0.08)", card: "rgba(255,255,255,0.07)", cardLine: "rgba(255,255,255,0.17)", track: "rgba(255,255,255,0.12)", accents: ["#FFD400", "#FF3B30", "#00E5A8", "#3DA9FF", "#FF7AF5", "#FFFFFF"], land: "#2A2A2A", coast: "#666666", sea0: "#050505", sea1: "#0D0D0D" },
  };
  // more looks, each with its own colours, background pattern (bg) and corner shape (round: 0 square .. 1.4 pill).
  // The map colours and card tints are worked out from the theme's own colours.
  const hx = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const blend = (a, b, k) => "#" + hx(a).map((v, n) => Math.round(v + (hx(b)[n] - v) * k).toString(16).padStart(2, "0")).join("");
  const T = (dark, bg0, bg1, glow, ink, soft, muted, accents, bg, round = 1) => ({
    dark, bg0, bg1, glow, ink, soft, muted, accents, bg, round, dust: soft,
    grid: dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.07)", card: dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.74)",
    cardLine: dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.11)", track: dark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.08)",
    land: blend(bg1, ink, dark ? 0.14 : 0.1), coast: blend(bg1, ink, dark ? 0.34 : 0.32), sea0: bg0, sea1: bg1,
  });
  Object.assign(THEMES, {
    neon: T(true, "#07020F", "#1A0630", "#5B1A8C", "#FFFFFF", "#D9CCF2", "#8E7BB0", ["#FF2E97", "#00E5FF", "#FFE600", "#7CFF4F", "#B26BFF", "#FF8A00"], "grid"),
    noir: T(true, "#0B0B0C", "#1C1C1F", "#3A3A3A", "#F2F2F2", "#C8C8C8", "#7D7D7D", ["#E63946", "#F1FAEE", "#A8DADC", "#FFB703", "#8D99AE", "#FFFFFF"], "rays", 0.3),
    ocean: T(true, "#021A2B", "#053A54", "#0E6E8C", "#EAFBFF", "#B5DDE8", "#6F9DAD", ["#3DDCF0", "#FFD166", "#FF7A59", "#7BE0AD", "#9D8CFF", "#F7F7FF"], "waves"),
    forest: T(true, "#07170F", "#12301F", "#2B5E3B", "#F1F8EF", "#C3DCC5", "#7F9E84", ["#9BE564", "#FFC857", "#F27059", "#4DD0E1", "#D4A5FF", "#FFFFFF"], "dust"),
    ember: T(true, "#160806", "#2E120B", "#7A2E12", "#FFF4EC", "#EBC9B6", "#A27A66", ["#FF6B35", "#FFD23F", "#EE4266", "#3BCEAC", "#A3A1FF", "#FFFFFF"], "rays"),
    royal: T(true, "#0E0A24", "#1F1648", "#43308F", "#FBF8FF", "#D2C8F0", "#8A80B3", ["#F5C542", "#E85D75", "#5DD9C1", "#8EA8FF", "#FF9F68", "#FFFFFF"], "rings"),
    terminal: T(true, "#020A04", "#06170B", "#0F3D1C", "#D7FFE0", "#9FE0AE", "#5C9A6A", ["#39FF6A", "#FFE14D", "#FF5C5C", "#4DD2FF", "#C792EA", "#FFFFFF"], "dots", 0.2),
    aurora: T(true, "#040B1A", "#0B1E33", "#1B5E5A", "#F2FBFF", "#BFD8E6", "#7896A8", ["#5EF2C2", "#B48CFF", "#FF7EB6", "#FFD36E", "#6EC6FF", "#FFFFFF"], "waves"),
    cosmos: T(true, "#03030A", "#0F0B26", "#2A1F66", "#FFFFFF", "#CFCBEA", "#8580AD", ["#7AA2FF", "#FFB86B", "#FF6E9C", "#6EF0D2", "#E2C2FF", "#FFFFFF"], "dust"),
    slate: T(true, "#15181D", "#22272F", "#3A4250", "#F4F6F8", "#C5CBD3", "#848C97", ["#5AA9FF", "#FFB547", "#FF6B6B", "#4FD1A5", "#B38CFF", "#FFFFFF"], "grid", 0.6),
    sunset: T(true, "#1A0B22", "#3D1438", "#A63E4F", "#FFF6EF", "#F0CFC7", "#B08690", ["#FFB347", "#FF6F91", "#FFE066", "#6BE4FF", "#C49BFF", "#FFFFFF"], "rays"),
    steel: T(true, "#0D1B24", "#1A2F3D", "#2F5870", "#EEF6FA", "#BBD0DC", "#7A94A3", ["#4FC3F7", "#FFCA28", "#FF7043", "#66BB6A", "#BA68C8", "#FFFFFF"], "grid", 0.4),
    chalk: T(true, "#1E2B26", "#26362F", "#3C5248", "#F6F3E8", "#D6D2C2", "#9AA196", ["#FFE27A", "#FF9AA2", "#9AD8FF", "#B5EAD7", "#FFC48C", "#FFFFFF"], "paper", 0.5),
    clean: T(false, "#FFFFFF", "#F1F4F8", "#FFFFFF", "#101418", "#3C4651", "#8A939E", ["#2563EB", "#F59E0B", "#EF4444", "#10B981", "#8B5CF6", "#EC4899"], "dots"),
    pastel: T(false, "#FFF5F7", "#F3EEFF", "#FFFFFF", "#2B2238", "#5A4E6B", "#9C91AB", ["#E8577E", "#3E8BE0", "#E0A030", "#2BA884", "#8C6BE8", "#E8744A"], "rings", 1.4),
    newsprint: T(false, "#F4F1EA", "#E7E2D6", "#FFFFFF", "#111111", "#3A3A3A", "#7E7A70", ["#C8102E", "#1F3A93", "#111111", "#C08A00", "#2E7D32", "#6A1B9A"], "paper", 0.1),
    sand: T(false, "#FBF3E4", "#F2E2C4", "#FFFFFF", "#2E2216", "#5B4733", "#9A8467", ["#D9822B", "#2F6690", "#B23A48", "#3A7D44", "#7D5BA6", "#B08A10"], "paper"),
    mint: T(false, "#F1FBF7", "#DFF5EC", "#FFFFFF", "#0E2A22", "#355A4E", "#7A9C90", ["#0FA37F", "#E8890A", "#E4572E", "#2E86DE", "#8E44AD", "#D9469E"], "dots", 1.2),
    sky: T(false, "#F2F8FF", "#DCEBFF", "#FFFFFF", "#0B2545", "#34507A", "#7C93B5", ["#1E88E5", "#E89F00", "#E53935", "#00A884", "#7E57C2", "#E0508A"], "waves"),
    peach: T(false, "#FFF4EC", "#FFE3D3", "#FFFFFF", "#2D1A14", "#5E3F34", "#A07E70", ["#E84C44", "#3D84A8", "#D98A2B", "#2E9473", "#8B4FD6", "#E0683F"], "rings", 1.3),
    retro: T(false, "#FFF1D6", "#F7DDB0", "#FFFFFF", "#2B1D0E", "#5C4423", "#9C8259", ["#E4572E", "#0F9E9B", "#D9A300", "#2E282A", "#5E9A2E", "#C33C54"], "rays", 0.8),
    swiss: T(false, "#F5F5F0", "#ECECE4", "#FFFFFF", "#0A0A0A", "#333333", "#808080", ["#E10600", "#0A0A0A", "#0057B8", "#D9AE00", "#00A650", "#FF7A00"], "grid", 0),
    lilac: T(false, "#F7F3FF", "#E9E0FF", "#FFFFFF", "#1E1338", "#4A3D6B", "#8F84AD", ["#7C4DFF", "#E8537F", "#00A890", "#E09630", "#1E9FE0", "#E64545"], "waves", 1.2),
    concrete: T(false, "#EDEDED", "#DADADA", "#FFFFFF", "#121212", "#3D3D3D", "#808080", ["#FF4F00", "#121212", "#0066FF", "#D9A600", "#00A06E", "#9C00E0"], "dots", 0.15),
  });
  // what each look suits: the director picks from these, and the Studio's Auto look uses them too
  const MOODS = {
    midnight: "calm, general, any topic", paper: "history, stories, warm and human", blueprint: "engineering, how things work", signal: "bold, breaking news, urgent facts",
    neon: "tech, gaming, internet, the future", noir: "crime, mystery, scandal", ocean: "the sea, travel, calm science", forest: "nature, climate, health",
    ember: "war, disasters, energy, conflict", royal: "empires, royalty, luxury, wealth", terminal: "code, hacking, cyber security, data", aurora: "science, discovery, wonder",
    cosmos: "space, astronomy, physics", slate: "business, careers, neutral explainers", sunset: "culture, music, lifestyle, travel", steel: "industry, transport, infrastructure",
    chalk: "lessons, maths, school topics", clean: "modern products, apps, simple how-tos", pastel: "lifestyle, food, kids, beauty", newsprint: "news, politics, elections, serious history",
    sand: "ancient history, archaeology, deserts", mint: "money, savings, health, environment", sky: "weather, flight, geography", peach: "people, food, relationships",
    retro: "nostalgia, the 1950s to 1980s, vintage brands", swiss: "design, architecture, bold numbers", lilac: "psychology, dreams, the mind", concrete: "cities, urban life, construction",
  };

  // ---------------- numbers ----------------
  const group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const groupIn = (s) => (s.length <= 3 ? s : group2(s)); // 12,34,567
  const group2 = (s) => s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + s.slice(-3);
  // how many decimals one value shows: scaled values (1.5M, 3.1 L) one, whole thousands none, small numbers share o.hint
  function decimalsFor(v, o) {
    if (Number.isInteger(o.decimals)) return o.decimals;
    const a = Math.abs(v), sc = scaled(a, o);
    if (sc.s) return Number.isInteger(+sc.n.toFixed(1)) ? 0 : 1;
    if (a >= 1000) return 0;
    if (Number.isInteger(o.hint)) return o.hint;
    return Number.isInteger(v) ? 0 : 1;
  }
  function scaled(a, o) {
    if (o.locale === "in") { if (a >= 1e7) return { n: a / 1e7, s: " Cr" }; if (a >= 1e5) return { n: a / 1e5, s: " L" }; }
    else { if (a >= 1e9) return { n: a / 1e9, s: "B" }; if (a >= 1e6) return { n: a / 1e6, s: "M" }; }
    return { n: a, s: "" };
  }
  // o: { prefix, suffix, decimals, locale: "en"|"in" }  -> "$1.5M", "₹2.4 Cr", "42%"
  function fmt(v, o = {}) {
    const neg = v < 0, a = Math.abs(v), sc = scaled(a, o), d = decimalsFor(v, o);
    let num = sc.n.toFixed(d);
    if (!sc.s) { const [i, f] = num.split("."); num = (o.locale === "in" ? groupIn(i) : group(i)) + (f ? "." + f : ""); }
    else if (d) num = num.replace(/\.0+$/, "");
    return (neg ? "-" : "") + (o.prefix || "") + num + sc.s + (o.suffix || "");
  }
  function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
  function niceMax(max, n = 4) { const step = niceStep(max / n); return { step, max: Math.ceil(max / step - 1e-9) * step }; }

  // ---------------- layout ----------------
  function layoutOf(aspect) {
    const [W, H] = SIZES[aspect] || SIZES["16:9"], portrait = H > W, square = H === W;
    const px = portrait ? 72 : square ? 80 : 110, top = portrait ? 150 : square ? 80 : 84, bottom = portrait ? 300 : square ? 150 : 130;
    return { aspect, W, H, portrait, square, landscape: W > H, safe: { x0: px, y0: top, x1: W - px, y1: H - bottom, w: W - 2 * px, h: H - top - bottom } };
  }

  // ---------------- frame (canvas + text registry) ----------------
  function createFrame(canvas, aspect, themeName) {
    const L = layoutOf(aspect), theme = THEMES[themeName] || THEMES.midnight;
    canvas.width = L.W; canvas.height = L.H;
    const ctx = canvas.getContext("2d");
    const F = { ctx, L, W: L.W, H: L.H, safe: L.safe, th: theme, reg: [], t: 0 };
    const font = (size, weight) => `${weight} ${Math.round(size)}px EsSans, Inter, "Segoe UI", Arial, sans-serif`;
    F.font = font;
    F.width = (s, size, weight = 700) => { ctx.font = font(size, weight); return ctx.measureText(s).width; };
    // greedy wrap; returns lines (a single over-long word is kept whole)
    F.wrap = (s, maxW, size, weight = 700) => {
      const words = String(s).split(/\s+/).filter(Boolean), out = [];
      let line = "";
      for (const w of words) { const test = line ? line + " " + w : w; if (!line || F.width(test, size, weight) <= maxW) line = test; else { out.push(line); line = w; } }
      if (line) out.push(line);
      return out;
    };
    // largest size in [min,size] whose wrap fits maxW and maxLines
    F.fit = (s, { maxW, size, min = 20, weight = 700, lines = 2 }) => {
      for (let z = size; z >= min; z -= 2) {
        let ls = F.wrap(s, maxW, z, weight);
        if (ls.length <= lines && ls.every((l) => F.width(l, z, weight) <= maxW + 0.5)) {
          // balance: the narrowest width that keeps the same number of lines, so no line is left with a single short word
          if (ls.length > 1) for (let w = maxW * 0.94; w >= maxW * 0.5; w -= maxW * 0.03) { const b = F.wrap(s, w, z, weight); if (b.length !== ls.length || !b.every((l) => F.width(l, z, weight) <= w + 0.5)) break; ls = b; }
          return { size: z, lines: ls };
        }
      }
      let ls = F.wrap(s, maxW, min, weight);
      if (ls.length > lines) { ls = ls.slice(0, lines); let last = ls[lines - 1]; while (last.length > 1 && F.width(last + "…", min, weight) > maxW) last = last.slice(0, -1); ls[lines - 1] = last + "…"; }
      return { size: min, lines: ls };
    };
    // draws one line; align left|center|right; base middle. Registers its screen box.
    F.text = (s, x, y, o = {}) => {
      s = String(s); if (!s) return 0;
      const size = o.size || 32, weight = o.weight || 700, a = (o.alpha == null ? 1 : o.alpha);
      ctx.font = font(size, weight);
      const w = ctx.measureText(s).width, align = o.align || "left";
      const x0 = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
      if (a > 0.004) {
        ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = o.color || theme.ink; ctx.textBaseline = "middle"; ctx.textAlign = "left";
        if (o.shadow) { ctx.shadowColor = o.shadow; ctx.shadowBlur = 18; }
        ctx.fillText(s, x0, y); ctx.restore();
        const m = ctx.getTransform(), h = size * 1.1;
        const p = (px, py) => [m.a * px + m.c * py + m.e, m.b * px + m.d * py + m.f];
        const A = p(x0, y - h / 2), B = p(x0 + w, y + h / 2);
        F.reg.push({ text: s, x0: Math.min(A[0], B[0]), y0: Math.min(A[1], B[1]), x1: Math.max(A[0], B[0]), y1: Math.max(A[1], B[1]), alpha: a * ctx.globalAlpha, size: size * m.a, role: o.role || "text" });
      }
      return w;
    };
    // a wrapped block whose top is y; returns its height
    F.block = (s, x, y, o = {}) => {
      const f = F.fit(s, { maxW: o.maxW, size: o.size, min: o.min || Math.max(20, o.size * 0.6), weight: o.weight || 700, lines: o.lines || 2 });
      const lh = f.size * (o.lh || 1.18);
      if (o.vmid) y -= (lh * f.lines.length) / 2;
      f.lines.forEach((l, i) => F.text(l, x, y + lh * (i + 0.5), { ...o, size: f.size }));
      return { h: lh * f.lines.length, size: f.size, lines: f.lines.length };
    };
    const round = theme.round == null ? 1 : theme.round; // the look's corner shape
    F.rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.min(r * round, Math.max(0, w) / 2, Math.max(0, h) / 2)); };
    F.card = (x, y, w, h, r = 28, a = 1) => { ctx.save(); ctx.globalAlpha *= a; F.rr(x, y, w, h, r); ctx.fillStyle = theme.card; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = theme.cardLine; ctx.stroke(); ctx.restore(); };
    F.accent = (i) => theme.accents[((i % theme.accents.length) + theme.accents.length) % theme.accents.length];
    F.num = (v, o) => fmt(v, o);
    return F;
  }

  function background(F, t, dur, seed) {
    const { ctx, W, H, th } = F;
    const g = ctx.createLinearGradient(0, 0, W * 0.4, H); g.addColorStop(0, th.bg0); g.addColorStop(1, th.bg1);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const r = ctx.createRadialGradient(W * 0.78, H * 0.18, 0, W * 0.78, H * 0.18, Math.max(W, H) * 0.7);
    r.addColorStop(0, th.glow + (th.dark ? "88" : "AA")); r.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = r; ctx.fillRect(0, 0, W, H);
    const pat = th.bg || "dust", dustCol = th.dust || (th.dark ? "#BFD0FF" : "#7a6a4a");
    pattern(F, pat, t, seed);
    // slow drifting dust, seeded: position is a pure function of t (only on the looks that use it)
    const rnd = prng(seed), n = pat === "dust" ? 34 : 0;
    for (let i = 0; i < n; i++) {
      const x0 = rnd() * W, y0 = rnd() * H, rad = 1.5 + rnd() * 3.5, sp = 6 + rnd() * 16, ph = rnd() * 6.28, al = 0.05 + rnd() * 0.12;
      const x = (x0 + Math.sin(t * 0.4 + ph) * 14 + W) % W, y = (((y0 - t * sp) % H) + H) % H;
      ctx.globalAlpha = al; ctx.fillStyle = dustCol; ctx.beginPath(); ctx.arc(x, y, rad, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.8);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, th.dark ? "rgba(0,0,0,0.45)" : "rgba(80,60,20,0.07)");
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }

  // the background pattern of a look: always quiet (low alpha) and slow, a pure function of t
  function pattern(F, pat, t, seed) {
    const { ctx, W, H, th } = F, line = th.dark ? "255,255,255" : "0,0,0";
    ctx.save();
    if (pat === "grid") {
      const st = Math.round(W / 14), off = (t * 6) % st; ctx.strokeStyle = th.grid; ctx.lineWidth = 2;
      for (let x = -st + off; x < W + st; x += st) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = -st + off; y < H + st; y += st) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    } else if (pat === "dots") {
      const st = Math.round(W / 22), off = (t * 5) % st; ctx.fillStyle = `rgba(${line},${th.dark ? 0.11 : 0.09})`;
      for (let y = -st + off; y < H + st; y += st) for (let x = st / 2; x < W; x += st) { ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 6.2832); ctx.fill(); }
    } else if (pat === "rays") {
      const cx = W * 0.85, cy = -H * 0.05, R = Math.hypot(W, H) * 1.2, turn = t * 0.012;
      ctx.fillStyle = th.glow; ctx.globalAlpha = th.dark ? 0.16 : 0.22;
      for (let k = 0; k < 7; k++) { const a = Math.PI * 0.52 + k * 0.17 + turn; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.lineTo(cx + Math.cos(a + 0.07) * R, cy + Math.sin(a + 0.07) * R); ctx.closePath(); ctx.fill(); }
    } else if (pat === "waves") {
      ctx.strokeStyle = `rgba(${line},${th.dark ? 0.08 : 0.07})`; ctx.lineWidth = 3;
      for (let k = 0; k < 7; k++) { const y0 = H * (0.55 + k * 0.065), amp = 18 + k * 4, ph = t * 0.5 + k * 0.9; ctx.beginPath(); for (let x = 0; x <= W; x += 24) { const y = y0 + Math.sin(x / (W / 3) * 3.1416 + ph) * amp; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); }
    } else if (pat === "rings") {
      const cx = W * 0.82, cy = H * 0.16, gap = Math.max(W, H) / 11, grow = (t * 10) % gap; ctx.strokeStyle = `rgba(${line},${th.dark ? 0.08 : 0.07})`; ctx.lineWidth = 3;
      for (let r = grow + gap * 0.5; r < Math.max(W, H) * 1.3; r += gap) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.2832); ctx.stroke(); }
    } else if (pat === "paper") {
      const rnd = prng((seed ^ 0x9e3779b9) >>> 0); ctx.fillStyle = `rgba(${line},${th.dark ? 0.07 : 0.05})`;
      for (let k = 0; k < 900; k++) { const x = rnd() * W, y = rnd() * H, z = 1 + rnd() * 2.5; ctx.fillRect(x, y, z, z); }
    }
    ctx.restore();
  }

  // title block shared by every scene; returns the y where content may start
  function header(F, s, t) {
    const { safe, L, th } = F, d = s.data;
    let y = safe.y0;
    const a0 = prog(t, 0.05, 0.5), a1 = prog(t, 0.25, 0.5);
    if (d.kicker) {
      F.text(String(d.kicker).toUpperCase(), safe.x0, y + 14 + (1 - a0) * 16, { size: 28, weight: 700, color: F.accent(0), alpha: a0, role: "kicker" });
      y += 46;
    }
    const tsz = L.portrait ? 82 : L.square ? 66 : 72;
    if (d.title) {
      const bh = F.block(d.title, safe.x0, y + (1 - a0) * 22, { maxW: safe.w * (L.landscape ? 0.82 : 1), size: tsz, min: 44, weight: 800, lines: L.portrait ? 3 : 2, alpha: a0, role: "title", lh: 1.12 });
      y += bh.h + 14;
    }
    if (d.subtitle) {
      const bh = F.block(d.subtitle, safe.x0, y + (1 - a1) * 16, { maxW: safe.w * (L.landscape ? 0.8 : 1), size: L.portrait ? 38 : 34, min: 24, weight: 500, color: th.soft, lines: 2, alpha: a1, role: "subtitle" });
      y += bh.h + 10;
    }
    return y + (d.title || d.subtitle ? 26 : 0);
  }
  function footnote(F, s, t) {
    if (!s.data.source) return F.safe.y1;
    F.text("Source: " + String(s.data.source), F.safe.x0, F.safe.y1 - 6, { size: 22, weight: 500, color: F.th.muted, alpha: prog(t, 0.6, 0.5), role: "footnote" });
    return F.safe.y1 - 44;
  }
  const buildSpan = (dur) => clamp(dur * 0.55, 1.2, 4.2);
  const fmtOf = (d) => ({ prefix: d.prefix || "", suffix: d.suffix || "", decimals: d.decimals, locale: d.locale });
  const hintOf = (vals, o) => (Number.isInteger(o.decimals) ? o : { ...o, hint: Math.max(0, ...vals.filter((v) => Math.abs(v) < 1000).map((v) => (Number.isInteger(v) ? 0 : 1))) });

  // ---------------- scene: chart ----------------
  function chart(F, s, t, y0, yEnd) {
    const d = s.data, kind = d.kind || "bar";
    if (kind === "line") return chartLine(F, s, t, y0, yEnd);
    const items = d.items, n = items.length, o = fmtOf(d), { safe, L, ctx, th } = F;
    const vmax = Math.max(...items.map((i) => i.value), 1e-9), lead = items.findIndex((i) => i.value === vmax);
    const hl = Number.isInteger(d.highlight) ? d.highlight : lead;
    const B = buildSpan(s.dur), step = B / Math.max(1, n), oh = hintOf(items.map((i) => i.value), o);
    const colour = (i) => (i === hl ? F.accent(1) : F.accent(0));
    const dim = (i) => (i === hl ? 1 : 0.86);
    if (kind === "column") {
      const areaX = safe.x0, areaW = safe.w, top = y0 + 50, base = yEnd - 70, slot = areaW / n, cw = Math.min(slot * 0.62, 150), maxH = base - top;
      ctx.strokeStyle = th.grid; ctx.lineWidth = 2;
      for (let g = 0; g <= 4; g++) { const gy = base - (maxH * g) / 4; ctx.beginPath(); ctx.moveTo(areaX, gy); ctx.lineTo(areaX + areaW, gy); ctx.stroke(); }
      items.forEach((it, i) => {
        const p = prog(t, 0.45 + i * step, 0.9, ease.out4), x = areaX + slot * i + (slot - cw) / 2, h = (it.value / vmax) * maxH * p;
        const gr = ctx.createLinearGradient(0, base - h, 0, base); gr.addColorStop(0, colour(i)); gr.addColorStop(1, colour(i) + "99");
        ctx.globalAlpha = dim(i); F.rr(x, base - h, cw, h, 14); ctx.fillStyle = gr; ctx.fill(); ctx.globalAlpha = 1;
        F.text(fmt(it.value * p, oh), x + cw / 2, base - h - 30, { size: L.portrait ? 38 : 40, weight: 800, align: "center", alpha: clamp(p * 2, 0, 1), role: "value", color: i === hl ? th.ink : th.soft });
        F.block(it.label, areaX + slot * i + slot / 2, base + 14, { maxW: slot - 8, size: 28, min: 20, weight: 600, color: th.soft, lines: 2, align: "center", lh: 1.1, role: "label", alpha: prog(t, 0.3 + i * step, 0.5) });
      });
      return;
    }
    // bar (horizontal ranking)
    const labelW = L.portrait ? safe.w * 0.36 : safe.w * 0.27, valueW = 190, bx = safe.x0 + labelW + 20, maxBar = safe.w - labelW - 20 - valueW;
    const top = y0 + 6, rowH = Math.min((yEnd - top) / n, L.portrait ? 128 : 110), barH = rowH * 0.56;
    ctx.strokeStyle = th.grid; ctx.lineWidth = 2;
    for (let g = 0; g <= 4; g++) { const gx = bx + (maxBar * g) / 4; ctx.beginPath(); ctx.moveTo(gx, top); ctx.lineTo(gx, top + rowH * n); ctx.stroke(); }
    items.forEach((it, i) => {
      const cy = top + rowH * i + rowH / 2, p = prog(t, 0.45 + i * step, 0.95, ease.out4), w = Math.max(0, (it.value / vmax) * maxBar * p), a = prog(t, 0.3 + i * step, 0.45);
      F.block(it.label, safe.x0, cy, { vmid: true, maxW: labelW, size: 34, min: 22, weight: i === hl ? 800 : 600, color: i === hl ? th.ink : th.soft, lines: 2, alpha: a, role: "label", lh: 1.1 });
      ctx.save(); ctx.globalAlpha = dim(i) * Math.min(1, a * 2);
      ctx.fillStyle = th.track; F.rr(bx, cy - barH / 2, maxBar, barH, barH / 2); ctx.fill();
      if (w > 1) { const gr = ctx.createLinearGradient(bx, 0, bx + w, 0); gr.addColorStop(0, colour(i) + "CC"); gr.addColorStop(1, colour(i)); F.rr(bx, cy - barH / 2, w, barH, barH / 2); ctx.fillStyle = gr; ctx.fill(); }
      ctx.restore();
      F.text(fmt(it.value * p, oh), bx + w + 16, cy, { size: L.portrait ? 38 : 40, weight: 800, alpha: clamp(p * 2.5, 0, 1), role: "value", color: i === hl ? th.ink : th.soft });
    });
  }

  function catmull(pts, per = 18) {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let k = 0; k < per; k++) {
        const u = k / per, u2 = u * u, u3 = u2 * u;
        out.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3)]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  function chartLine(F, s, t, y0, yEnd) {
    const d = s.data, pts = d.items, n = pts.length, o = fmtOf(d), { safe, L, ctx, th } = F;
    const vals = pts.map((p) => p.value), vmax = Math.max(...vals), vminRaw = Math.min(...vals);
    const zero = d.zero !== false, nm = niceMax(vmax, 4), step = nm.step;
    const yMin = zero ? 0 : Math.floor(vminRaw / step) * step, yMax = Math.max(nm.max, yMin + step);
    const left = safe.x0 + 100, right = safe.x1 - 30, top = y0 + 30, bottom = yEnd - 64;
    const X = (i) => left + (n === 1 ? 0.5 : i / (n - 1)) * (right - left), Y = (v) => bottom - ((v - yMin) / (yMax - yMin)) * (bottom - top);
    ctx.strokeStyle = th.grid; ctx.lineWidth = 2;
    for (let v = yMin; v <= yMax + 1e-9; v += step) {
      const gy = Y(v); ctx.beginPath(); ctx.moveTo(left, gy); ctx.lineTo(right, gy); ctx.stroke();
      F.text(fmt(v, { ...o, decimals: 0, hint: 0 }), left - 14, gy, { size: 24, weight: 500, align: "right", color: th.muted, alpha: prog(t, 0.2, 0.5), role: "axis" });
    }
    // x labels, thinned so they never touch
    let k = 1; const lw = Math.max(...pts.map((p) => F.width(p.label, 24, 500))) + 28;
    while (k < n && lw > (k * (right - left)) / Math.max(1, n - 1)) k++;
    pts.forEach((p, i) => { const show = i % k === 0 || (i === n - 1 && (n - 1) % k >= Math.ceil(k * 0.7)); if (show) F.text(p.label, clamp(X(i), left + 20, right - 20), bottom + 38, { size: 24, weight: 500, align: "center", color: th.muted, alpha: prog(t, 0.3, 0.5), role: "axis" }); });
    const dense = catmull(pts.map((p, i) => [X(i), Y(p.value)])).map(([x, y]) => [x, clamp(y, top, bottom)]);
    const cum = [0]; for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    const p = prog(t, 0.5, buildSpan(s.dur) * 0.9, ease.inOut), target = cum[cum.length - 1] * p;
    let cut = 1; while (cut < dense.length && cum[cut] < target) cut++;
    const part = dense.slice(0, cut), last = dense[Math.min(cut, dense.length - 1)], prev = dense[cut - 1] || dense[0];
    const segLen = cum[Math.min(cut, dense.length - 1)] - (cum[cut - 1] || 0), fr = segLen > 0 ? (target - (cum[cut - 1] || 0)) / segLen : 0;
    const tip = p >= 1 ? dense[dense.length - 1] : [lerp(prev[0], last[0], fr), lerp(prev[1], last[1], fr)];
    if (p > 0.002) {
      part.push(tip);
      ctx.save();
      const ar = ctx.createLinearGradient(0, top, 0, bottom); ar.addColorStop(0, F.accent(0) + "55"); ar.addColorStop(1, F.accent(0) + "00");
      ctx.beginPath(); ctx.moveTo(part[0][0], bottom); part.forEach(([x, y]) => ctx.lineTo(x, y)); ctx.lineTo(tip[0], bottom); ctx.closePath(); ctx.fillStyle = ar; ctx.fill();
      ctx.beginPath(); part.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.lineWidth = 7; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.strokeStyle = F.accent(0); ctx.shadowColor = F.accent(0); ctx.shadowBlur = 16; ctx.stroke();
      ctx.restore();
      ctx.fillStyle = th.ink; ctx.beginPath(); ctx.arc(tip[0], tip[1], 11, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = F.accent(0); ctx.lineWidth = 5; ctx.stroke();
    }
    // callouts: the end value and any annotated point, shown once the line has passed them
    const marks = new Map([[n - 1, null]]); (d.annotations || []).forEach((a) => { if (a.index >= 0 && a.index < n) marks.set(a.index, a.text); });
    for (const [i, text] of marks) {
      const reach = n === 1 ? 0 : i / (n - 1), a = prog(t, 0.5 + buildSpan(s.dur) * 0.9 * 0.85 * reach + 0.1, 0.45, ease.back);
      if (p < reach - 0.001 || a <= 0.01) continue;
      const px = X(i), py = Y(pts[i].value), label = fmt(pts[i].value, o), tw = Math.max(F.width(label, 40, 800), text ? F.width(text, 26, 600) : 0) + 44, th2 = text ? 112 : 66;
      const bx = clamp(px - tw + 36, safe.x0, safe.x1 - tw), by = Math.max(top - 10, py - th2 - 54);
      ctx.save(); ctx.globalAlpha *= clamp(a, 0, 1);
      if (i !== n - 1) { ctx.beginPath(); ctx.arc(px, py, 11, 0, 6.2832); ctx.fillStyle = th.ink; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = F.accent(1); ctx.stroke(); }
      ctx.strokeStyle = F.accent(1); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(px, py - 14); ctx.lineTo(px, by + th2); ctx.stroke();
      ctx.translate(bx + tw / 2, by + th2 / 2); ctx.scale(0.85 + 0.15 * clamp(a, 0, 1), 0.85 + 0.15 * clamp(a, 0, 1)); ctx.translate(-(bx + tw / 2), -(by + th2 / 2));
      F.rr(bx, by, tw, th2, 20); ctx.fillStyle = th.dark ? "#0E1530" : "#FFFFFF"; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = F.accent(1); ctx.stroke();
      F.text(label, bx + tw / 2, by + (text ? 36 : th2 / 2), { size: 40, weight: 800, align: "center", role: "value" });
      if (text) F.text(text, bx + tw / 2, by + 82, { size: 26, weight: 600, align: "center", color: th.soft, role: "label" });
      ctx.restore();
    }
  }

  // ---------------- scene: money ----------------
  function money(F, s, t, y0, yEnd) {
    const d = s.data, o = fmtOf(d);
    return d.mode === "stack" ? moneyStack(F, s, t, y0, yEnd, o) : moneyVersus(F, s, t, y0, yEnd, o);
  }
  function moneyVersus(F, s, t, y0, yEnd, o) {
    const { L, ctx, th, safe } = F, items = s.data.items, n = items.length, vmax = Math.max(...items.map((i) => i.value)), B = buildSpan(s.dur);
    const horizontal = L.landscape, gap = horizontal ? 210 : n === 2 ? 110 : 56, areaH = yEnd - y0 - 10;
    const cw = horizontal ? (safe.w - gap * (n - 1)) / n : safe.w, ch = horizontal ? Math.min(areaH, 560) : Math.min((areaH - gap * (n - 1)) / n, 500);
    const cy0 = horizontal ? y0 + Math.max(0, (areaH - ch) / 2) : y0 + Math.max(0, (areaH - (ch * n + gap * (n - 1))) / 2);
    const oh = hintOf(items.map((i) => i.value), o);
    items.forEach((it, i) => {
      const x = horizontal ? safe.x0 + i * (cw + gap) : safe.x0, y = horizontal ? cy0 : cy0 + i * (ch + gap), a = prog(t, 0.25 + i * 0.35, 0.6), p = prog(t, 0.6 + i * 0.35, B * 0.7, ease.out4);
      ctx.save(); ctx.translate(0, (1 - a) * 40); ctx.globalAlpha *= a;
      F.card(x, y, cw, ch, 34);
      const pad = 40;
      F.block(it.label, x + pad, y + pad - 6, { maxW: cw - 2 * pad, size: 40, min: 26, weight: 700, color: th.soft, lines: 2, role: "label" });
      const final = fmt(it.value, oh), bs = F.fit(final, { maxW: cw - 2 * pad, size: Math.min(horizontal ? 160 : 150, ch * 0.4), min: 60, weight: 800, lines: 1 }).size;
      const cur = fmt(it.value * p, oh);
      F.text(cur, x + pad, y + ch * 0.5 + 6, { size: bs, weight: 800, color: F.accent(i), role: "value" });
      const my = y + ch - pad - 14, mw = cw - 2 * pad;
      ctx.fillStyle = th.track; F.rr(x + pad, my, mw, 22, 11); ctx.fill();
      ctx.fillStyle = F.accent(i); F.rr(x + pad, my, (it.value / vmax) * mw * p, 22, 11); ctx.fill();
      ctx.restore();
    });
    if (n === 2) { // how many times bigger, computed here and never invented
      const [a, b] = items.map((i) => i.value), hi = Math.max(a, b), lo = Math.min(a, b), ratio = lo > 0 ? hi / lo : 0;
      const c = prog(t, 0.9 + B * 0.7, 0.55, ease.back);
      if (ratio >= 1.05 && c > 0.01) {
        const label = "×" + (ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(1).replace(/\.0$/, "")), cx = horizontal ? safe.x0 + cw + gap / 2 : safe.x0 + safe.w / 2, cy = horizontal ? cy0 + ch / 2 : cy0 + ch + gap / 2;
        ctx.save(); ctx.translate(cx, cy); ctx.scale(c, c); ctx.translate(-cx, -cy);
        const w = Math.max(F.width(label, 52, 800) + 44, 96); F.rr(cx - w / 2, cy - 38, w, 76, 38); ctx.fillStyle = F.accent(1); ctx.fill();
        F.text(label, cx, cy + 2, { size: 52, weight: 800, align: "center", color: "#101010", role: "value" });
        ctx.restore();
      }
    }
  }
  function moneyStack(F, s, t, y0, yEnd, o) {
    const { L, ctx, th, safe } = F, d = s.data, items = d.items, n = items.length, sum = items.reduce((a, i) => a + i.value, 0), total = Number.isFinite(d.total) ? d.total : sum, B = buildSpan(s.dur);
    const p = prog(t, 0.5, B * 0.9, ease.inOut), oh = hintOf(items.map((i) => i.value), o);
    let y = y0;
    F.text(d.totalLabel || "Total", safe.x0, y + 14, { size: 30, weight: 600, color: th.muted, alpha: prog(t, 0.2, 0.5), role: "label" });
    y += 36;
    const tsz = L.portrait ? 150 : L.square ? 124 : 128;
    F.text(fmt(total * p, o), safe.x0, y + tsz * 0.55, { size: tsz, weight: 800, alpha: prog(t, 0.2, 0.5), role: "value" });
    y += tsz * 1.05 + 30;
    const bh = L.portrait ? 84 : 64;
    ctx.save(); F.rr(safe.x0, y, safe.w, bh, bh / 2); ctx.fillStyle = th.track; ctx.fill(); ctx.clip();
    ctx.beginPath(); ctx.rect(safe.x0, y, safe.w * p, bh); ctx.clip();
    let acc = 0; items.forEach((it, i) => { const w = (it.value / sum) * safe.w; ctx.fillStyle = F.accent(i); ctx.fillRect(safe.x0 + acc, y, w + 1, bh); ctx.fillStyle = "rgba(0,0,0,0.25)"; if (i) ctx.fillRect(safe.x0 + acc, y, 3, bh); acc += w; });
    ctx.restore();
    y += bh + 40;
    const cols = n > 4 && L.landscape ? 2 : 1, rows = Math.ceil(n / cols), colW = (safe.w - (cols - 1) * 60) / cols, rowH = Math.min(L.portrait ? 84 : 66, (yEnd - y) / rows);
    items.forEach((it, i) => {
      const col = Math.floor(i / rows), r = i % rows, x = safe.x0 + col * (colW + 60), cy = y + r * rowH + rowH / 2, a = prog(t, 0.55 + (i / n) * B * 0.9, 0.5);
      ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = F.accent(i); F.rr(x, cy - 14, 28, 28, 8); ctx.fill(); ctx.restore();
      const share = Math.round((it.value / sum) * 100), vtext = fmt(it.value * p, oh);
      const right = x + colW, pw = F.width(" 100%", 28, 500), vw = F.width(fmt(it.value, oh), 36, 800);
      F.block(it.label, x + 46, cy, { vmid: true, maxW: colW - 46 - vw - pw - 40, size: L.portrait ? 36 : 32, min: 20, weight: 600, color: th.ink, lines: 1, alpha: a, role: "label" });
      F.text(vtext, right - pw, cy, { size: 36, weight: 800, align: "right", alpha: a, role: "value" });
      F.text(share + "%", right, cy, { size: 28, weight: 500, align: "right", color: th.muted, alpha: a, role: "label" });
    });
  }

  // ---------------- scene: timeline ----------------
  function timeline(F, s, t, y0, yEnd) {
    const { L, ctx, th, safe } = F, ev = s.data.events, n = ev.length, B = buildSpan(s.dur), at = (i) => 0.55 + (i / Math.max(1, n)) * B;
    if (L.landscape) {
      const ly = y0 + (yEnd - y0) / 2, slot = safe.w / n, cw = Math.min(slot * 1.9, 420);
      const p = prog(t, 0.4, B + 0.2, ease.lin);
      ctx.lineCap = "round"; ctx.lineWidth = 8; ctx.strokeStyle = th.track; ctx.beginPath(); ctx.moveTo(safe.x0, ly); ctx.lineTo(safe.x1, ly); ctx.stroke();
      ctx.strokeStyle = F.accent(0); ctx.beginPath(); ctx.moveTo(safe.x0, ly); ctx.lineTo(safe.x0 + safe.w * clamp(p * (1 + 0.5 / n), 0, 1), ly); ctx.stroke();
      ev.forEach((e, i) => {
        const x = safe.x0 + slot * (i + 0.5), a = prog(t, at(i), 0.55), pop = prog(t, at(i), 0.5, ease.back), up = i % 2 === 0, cur = t >= at(i) && (i === n - 1 || t < at(i + 1));
        ctx.save(); ctx.globalAlpha *= clamp(a * 2, 0, 1); ctx.beginPath(); ctx.arc(x, ly, 15 * pop + (cur ? 3 : 0), 0, 6.2832); ctx.fillStyle = cur ? F.accent(1) : F.accent(0); ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = th.dark ? "#0A0F1F" : "#F7F2E8"; ctx.stroke(); ctx.restore();
        const detail = e.detail ? F.fit(e.detail, { maxW: cw - 44, size: 26, min: 22, weight: 500, lines: 3 }) : null;
        const lab = F.fit(e.label, { maxW: cw - 44, size: 36, min: 26, weight: 800, lines: 2 });
        const h = 28 + 40 + lab.lines.length * lab.size * 1.15 + (detail ? 12 + detail.lines.length * detail.size * 1.2 : 0) + 26, gapStem = 44;
        const cy = up ? ly - gapStem - h : ly + gapStem, cx = clamp(x - cw / 2, safe.x0 - 20, safe.x1 - cw + 20), slide = (up ? 1 : -1) * (1 - a) * 30;
        ctx.save(); ctx.translate(0, slide); ctx.globalAlpha *= a;
        ctx.strokeStyle = th.cardLine; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, ly + (up ? -15 : 15)); ctx.lineTo(x, up ? cy + h : cy); ctx.stroke();
        F.card(cx, cy, cw, h, 24);
        let yy = cy + 34; F.text(e.date, cx + 22, yy, { size: 30, weight: 800, color: F.accent(cur ? 1 : 0), role: "label" }); yy += 28;
        lab.lines.forEach((l, k) => F.text(l, cx + 22, yy + lab.size * 1.15 * (k + 0.5), { size: lab.size, weight: 800, role: "label" })); yy += lab.lines.length * lab.size * 1.15 + 8;
        if (detail) detail.lines.forEach((l, k) => F.text(l, cx + 22, yy + detail.size * 1.2 * (k + 0.5), { size: detail.size, weight: 500, color: th.soft, role: "label" }));
        ctx.restore();
      });
      return;
    }
    // vertical: portrait and square
    const lx = safe.x0 + 28, rowH = Math.min((yEnd - y0) / n, L.portrait ? 250 : 210), ly0 = y0 + rowH / 2, ly1 = ly0 + rowH * (n - 1), p = prog(t, 0.4, B + 0.2, ease.lin);
    ctx.lineCap = "round"; ctx.lineWidth = 8; ctx.strokeStyle = th.track; ctx.beginPath(); ctx.moveTo(lx, ly0); ctx.lineTo(lx, ly1); ctx.stroke();
    ctx.strokeStyle = F.accent(0); ctx.beginPath(); ctx.moveTo(lx, ly0); ctx.lineTo(lx, ly0 + (ly1 - ly0) * clamp(p * (1 + 0.5 / n), 0, 1)); ctx.stroke();
    ev.forEach((e, i) => {
      const cy = ly0 + rowH * i, a = prog(t, at(i), 0.55), pop = prog(t, at(i), 0.5, ease.back), cur = t >= at(i) && (i === n - 1 || t < at(i + 1));
      ctx.save(); ctx.globalAlpha *= clamp(a * 2, 0, 1); ctx.beginPath(); ctx.arc(lx, cy, 17 * pop + (cur ? 3 : 0), 0, 6.2832); ctx.fillStyle = cur ? F.accent(1) : F.accent(0); ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = th.dark ? "#0A0F1F" : "#F7F2E8"; ctx.stroke(); ctx.restore();
      const tx = lx + 62, mw = safe.x1 - tx, roomy = rowH >= 120;
      ctx.save(); ctx.translate((1 - a) * 40, 0); ctx.globalAlpha *= a;
      const lab = F.fit(e.label, { maxW: mw, size: L.portrait ? 42 : 36, min: 26, weight: 800, lines: roomy ? 2 : 1 });
      const det = e.detail && roomy ? F.fit(e.detail, { maxW: mw, size: 28, min: 22, weight: 500, lines: rowH >= 170 ? 2 : 1 }) : null;
      const h = 34 + lab.lines.length * lab.size * 1.15 + (det ? 6 + det.lines.length * det.size * 1.2 : 0);
      let yy = cy - h / 2; F.text(e.date, tx, yy + 17, { size: 28, weight: 800, color: F.accent(cur ? 1 : 0), role: "label" }); yy += 34;
      lab.lines.forEach((l, k) => F.text(l, tx, yy + lab.size * 1.15 * (k + 0.5), { size: lab.size, weight: 800, role: "label" })); yy += lab.lines.length * lab.size * 1.15 + 6;
      if (det) det.lines.forEach((l, k) => F.text(l, tx, yy + det.size * 1.2 * (k + 0.5), { size: det.size, weight: 500, color: th.soft, role: "label" }));
      ctx.restore();
    });
  }

  // ---------------- big number ----------------
  function stat(F, s, t, y0, yEnd) {
    const { L, ctx, th, safe } = F, d = s.data, o = fmtOf(d), oh = hintOf([d.value], o), B = buildSpan(s.dur);
    const cx = safe.x0 + safe.w / 2, mid = y0 + (yEnd - y0) * (d.compare ? 0.36 : 0.44), p = prog(t, 0.4, B, ease.out4), a = prog(t, 0.3, 0.5);
    let size = L.portrait ? 240 : L.square ? 200 : 220;
    while (size > 80 && F.width(fmt(d.value, oh), size, 800) > safe.w * 0.94) size -= 8;
    F.text(fmt(d.value * p, oh), cx, mid, { size, weight: 800, align: "center", color: F.accent(0), alpha: a, role: "value" });
    const uw = Math.min(safe.w * 0.5, F.width(fmt(d.value, oh), size, 800)) * prog(t, 0.5, B, ease.out3);
    ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = F.accent(1); F.rr(cx - uw / 2, mid + size * 0.58, uw, 10, 5); ctx.fill(); ctx.restore();
    let y = mid + size * 0.58 + 40;
    if (d.label) y += F.block(d.label, cx, y, { maxW: safe.w * 0.92, size: L.portrait ? 50 : 44, min: 28, weight: 700, lines: 2, align: "center", alpha: prog(t, 0.6, 0.5), role: "label" }).h + 30;
    if (d.compare) {
      const ca = prog(t, 0.6 + B * 0.7, 0.55), f = F.fit(d.compare, { maxW: safe.w * 0.8 - 60, size: L.portrait ? 36 : 32, min: 22, weight: 500, lines: 3 }), h = f.lines.length * f.size * 1.22 + 48, w = safe.w * 0.86;
      if (y + h <= yEnd + 10) {
        ctx.save(); ctx.translate(0, (1 - ca) * 24); ctx.globalAlpha *= ca; F.card(cx - w / 2, y, w, h, 24);
        f.lines.forEach((l, k) => F.text(l, cx, y + 24 + f.size * 1.22 * (k + 0.5), { size: f.size, weight: 500, color: th.soft, align: "center", role: "label" }));
        ctx.restore();
      }
    }
  }

  // ---------------- ranking (a countdown: the last place shows first, number one last) ----------------
  function rank(F, s, t, y0, yEnd) {
    const { L, ctx, th, safe } = F, d = s.data, items = d.items, n = items.length, B = buildSpan(s.dur), step = B / n;
    const hasV = items.some((i) => Number.isFinite(i.value)), oh = hasV ? hintOf(items.map((i) => i.value || 0), fmtOf(d)) : null;
    const rowH = Math.min((yEnd - y0) / n, L.portrait ? 215 : 132), top = y0 + Math.max(0, (yEnd - y0 - rowH * n) / 2) * 0.7, bd = Math.min(rowH * 0.58, 96);
    const onAccent = th.dark ? "#0A0F1F" : "#FFFFFF";
    items.forEach((it, i) => {
      const a = prog(t, 0.45 + (n - 1 - i) * step, 0.5), cy = top + rowH * i + rowH / 2, first = i === 0, ch = rowH * 0.84;
      ctx.save(); ctx.translate((1 - a) * 60, 0); ctx.globalAlpha *= a;
      F.card(safe.x0, cy - ch / 2, safe.w, ch, 22);
      const bx = safe.x0 + 16 + bd / 2;
      ctx.beginPath(); ctx.arc(bx, cy, bd / 2, 0, 6.2832); ctx.fillStyle = first ? F.accent(1) : F.accent(0); ctx.fill();
      F.text(String(i + 1), bx, cy, { size: bd * 0.5, weight: 800, align: "center", color: onAccent, role: "value" });
      const vw = hasV && Number.isFinite(it.value) ? F.width(fmt(it.value, oh), L.portrait ? 44 : 38, 800) + 30 : 0, lx = bx + bd / 2 + 22;
      F.block(it.label, lx, cy, { vmid: true, maxW: safe.x1 - lx - vw - 20, size: L.portrait ? 50 : 38, min: 24, weight: first ? 800 : 700, lines: ch > 110 ? 2 : 1, role: "label", lh: 1.1 });
      if (vw) F.text(fmt(it.value, oh), safe.x1 - 24, cy, { size: L.portrait ? 44 : 38, weight: 800, align: "right", color: first ? th.ink : th.soft, role: "value" });
      ctx.restore();
    });
  }

  // ---------------- two sides: before and after, this or that ----------------
  function compare(F, s, t, y0, yEnd) {
    const { L, ctx, th, safe } = F, d = s.data, sides = [d.left, d.right], stack = L.portrait, gap = stack ? 64 : 96;
    const cw = stack ? safe.w : (safe.w - gap) / 2, ch = stack ? (yEnd - y0 - gap) / 2 : yEnd - y0 - 10;
    sides.forEach((sd, k) => {
      const x = stack ? safe.x0 : safe.x0 + k * (cw + gap), y = stack ? y0 + k * (ch + gap) : y0, a = prog(t, 0.4 + k * 0.4, 0.55), col = F.accent(k);
      ctx.save(); ctx.translate(stack ? 0 : (k ? 1 : -1) * (1 - a) * 50, stack ? (1 - a) * 36 : 0); ctx.globalAlpha *= a;
      F.card(x, y, cw, ch, 28); ctx.fillStyle = col; F.rr(x + 28, y + 22, 64, 10, 5); ctx.fill();
      const head = F.block(sd.label, x + 28, y + 48, { maxW: cw - 56, size: stack ? 52 : 48, min: 28, weight: 800, lines: 2, color: col, role: "label", lh: 1.1 });
      let yy = y + 48 + head.h + 14; const per = (y + ch - 22 - yy) / sd.points.length;
      sd.points.forEach((pt, j) => {
        const pa = prog(t, 0.7 + k * 0.4 + j * 0.22, 0.45), cy = yy + per / 2;
        ctx.save(); ctx.globalAlpha *= pa; ctx.beginPath(); ctx.arc(x + 40, cy, 8, 0, 6.2832); ctx.fillStyle = col; ctx.fill(); ctx.restore();
        F.block(pt, x + 64, cy, { vmid: true, maxW: cw - 92, size: stack ? 36 : 33, min: 22, weight: 600, lines: per >= 96 ? 2 : 1, alpha: pa, role: "label", lh: 1.12 });
        yy += per;
      });
      ctx.restore();
    });
    const vx = stack ? safe.x0 + safe.w / 2 : safe.x0 + cw + gap / 2, vy = stack ? y0 + ch + gap / 2 : y0 + ch / 2, pop = prog(t, 0.8, 0.5, ease.back);
    if (pop > 0.01) { ctx.save(); ctx.beginPath(); ctx.arc(vx, vy, 40 * pop, 0, 6.2832); ctx.fillStyle = th.ink; ctx.fill(); ctx.restore(); F.text("VS", vx, vy + 1, { size: 30 * pop, weight: 800, align: "center", color: th.bg0, alpha: Math.min(1, pop), role: "badge" }); }
  }

  // ---------------- numbered steps ----------------
  function steps(F, s, t, y0, yEnd) {
    const { L, ctx, th, safe } = F, st = s.data.steps, n = st.length, B = buildSpan(s.dur), at = (i) => 0.5 + (i / n) * B;
    const R = L.portrait ? 40 : 34, rowH = Math.min((yEnd - y0) / n, L.portrait ? 270 : 200), lx = safe.x0 + R + 4, top = y0 + rowH / 2, y1 = top + rowH * (n - 1);
    const p = prog(t, 0.45, B + 0.2, ease.lin), onAccent = th.dark ? "#0A0F1F" : "#FFFFFF";
    ctx.save(); ctx.lineCap = "round"; ctx.lineWidth = 6; ctx.strokeStyle = th.track; ctx.beginPath(); ctx.moveTo(lx, top); ctx.lineTo(lx, y1); ctx.stroke();
    ctx.strokeStyle = F.accent(0); ctx.beginPath(); ctx.moveTo(lx, top); ctx.lineTo(lx, top + (y1 - top) * clamp(p * (1 + 0.5 / n), 0, 1)); ctx.stroke(); ctx.restore();
    st.forEach((e, i) => {
      const cy = top + rowH * i, a = prog(t, at(i), 0.55), pop = prog(t, at(i), 0.5, ease.back), cur = t >= at(i) && (i === n - 1 || t < at(i + 1));
      ctx.save(); ctx.globalAlpha *= clamp(a * 2, 0, 1); ctx.beginPath(); ctx.arc(lx, cy, R * pop, 0, 6.2832); ctx.fillStyle = cur ? F.accent(1) : F.accent(0); ctx.fill(); ctx.restore();
      F.text(String(i + 1), lx, cy + 1, { size: R * 0.95 * Math.max(0.01, pop), weight: 800, align: "center", color: onAccent, alpha: clamp(a * 2, 0, 1), role: "value" });
      const tx = lx + R + 34, mw = safe.x1 - tx, roomy = rowH >= 120;
      ctx.save(); ctx.translate((1 - a) * 40, 0); ctx.globalAlpha *= a;
      const lab = F.fit(e.label, { maxW: mw, size: L.portrait ? 46 : 38, min: 26, weight: 800, lines: roomy ? 2 : 1 });
      const det = e.detail && roomy ? F.fit(e.detail, { maxW: mw, size: L.portrait ? 32 : 28, min: 22, weight: 500, lines: rowH >= 180 ? 2 : 1 }) : null;
      const h = lab.lines.length * lab.size * 1.15 + (det ? 8 + det.lines.length * det.size * 1.2 : 0);
      let yy = cy - h / 2;
      lab.lines.forEach((l, k) => F.text(l, tx, yy + lab.size * 1.15 * (k + 0.5), { size: lab.size, weight: 800, role: "label" })); yy += lab.lines.length * lab.size * 1.15 + 8;
      if (det) det.lines.forEach((l, k) => F.text(l, tx, yy + det.size * 1.2 * (k + 0.5), { size: det.size, weight: 500, color: th.soft, role: "label" }));
      ctx.restore();
    });
  }

  // ---------------- a quote ----------------
  function quote(F, s, t, y0, yEnd) {
    const { L, ctx, th, safe } = F, d = s.data, a = prog(t, 0.3, 0.5), qs = L.portrait ? 1.3 : 1, size = L.portrait ? 74 : L.square ? 56 : 58;
    const avail = yEnd - y0, mark = 100 * qs, foot = d.role ? 130 : 90;
    const f = F.fit(d.quote, { maxW: safe.w * (L.landscape ? 0.86 : 1), size, min: 30, weight: 700, lines: Math.max(2, Math.min(L.portrait ? 8 : 5, Math.floor((avail - mark - foot) / (size * 1.24)))) }), lh = f.size * 1.24;
    const block = mark + lh * f.lines.length + foot, top = y0 + Math.max(0, (avail - block) / 2) * 0.8;
    // the opening quote mark, drawn as two shapes (so it is never read as text)
    ctx.save(); ctx.globalAlpha *= a * 0.9; ctx.fillStyle = F.accent(0);
    for (const dx of [0, 62 * qs]) { const x = safe.x0 + 26 * qs + dx, y = top + 60 * qs; ctx.beginPath(); ctx.arc(x, y, 24 * qs, 0, 6.2832); ctx.fill(); ctx.beginPath(); ctx.moveTo(x - 24 * qs, y); ctx.quadraticCurveTo(x - 22 * qs, y - 46 * qs, x + 14 * qs, y - 58 * qs); ctx.lineTo(x + 16 * qs, y - 48 * qs); ctx.quadraticCurveTo(x - 4 * qs, y - 36 * qs, x + 2 * qs, y - 20 * qs); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    const qy = top + mark;
    f.lines.forEach((l, k) => { const la = prog(t, 0.5 + k * 0.22, 0.5); F.text(l, safe.x0 + (1 - la) * 24, qy + lh * (k + 0.5), { size: f.size, weight: 700, alpha: la, role: "quote" }); });
    const by = qy + lh * f.lines.length + 50, ba = prog(t, 0.6 + f.lines.length * 0.22, 0.5);
    ctx.save(); ctx.globalAlpha *= ba; ctx.fillStyle = F.accent(1); F.rr(safe.x0, by - 3, 56, 6, 3); ctx.fill(); ctx.restore();
    F.text(d.by, safe.x0 + 76, by, { size: L.portrait ? 44 : 36, weight: 800, alpha: ba, role: "label" });
    if (d.role) F.text(d.role, safe.x0 + 76, by + 50, { size: L.portrait ? 32 : 28, weight: 500, color: th.soft, alpha: ba, role: "label" });
  }

  // ---------------- parts of a whole ----------------
  function donut(F, s, t, y0, yEnd) {
    const { L, ctx, th, safe } = F, d = s.data, items = d.items, total = items.reduce((a, i) => a + i.value, 0) || 1, B = buildSpan(s.dur);
    const side = L.landscape, R = side ? Math.min((yEnd - y0) * 0.42, safe.w * 0.2) : Math.min(safe.w * 0.3, (yEnd - y0) * 0.26);
    const cx = side ? safe.x0 + R + 20 : safe.x0 + safe.w / 2, cy = side ? y0 + (yEnd - y0) / 2 : y0 + R + 30, lw = R * 0.36, p = prog(t, 0.45, B, ease.out3);
    ctx.save(); ctx.lineWidth = lw; ctx.strokeStyle = th.track; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.stroke();
    let ang = -Math.PI / 2;
    items.forEach((it, i) => { const sw = (it.value / total) * 6.2832 * p; if (sw > 0.02) { ctx.strokeStyle = F.accent(i); ctx.beginPath(); ctx.arc(cx, cy, R, ang + 0.012, ang + sw - 0.012); ctx.stroke(); } ang += sw; });
    ctx.restore();
    const big = items.reduce((b, it, i) => (it.value > items[b].value ? i : b), 0), pct = (v) => Math.round((v / total) * 100) + "%";
    F.text(pct(items[big].value * p), cx, cy - (d.centre ? 18 : 0), { size: R * 0.42, weight: 800, align: "center", alpha: prog(t, 0.5, 0.5), role: "value" });
    if (d.centre) F.block(d.centre, cx, cy + R * 0.2, { maxW: R * 1.2, size: Math.min(30, R * 0.16), min: 18, weight: 600, color: th.soft, lines: 2, align: "center", alpha: prog(t, 0.6, 0.5), role: "label", lh: 1.05 });
    const lx = side ? cx + R + lw + 60 : safe.x0, ly0 = side ? y0 + 10 : cy + R + lw / 2 + 50, lw2 = side ? safe.x1 - lx : safe.w;
    const rowH = Math.min((yEnd - ly0) / items.length, L.portrait ? 96 : 84);
    items.forEach((it, i) => {
      const a = prog(t, 0.6 + (i / items.length) * B, 0.45), y = (side ? ly0 + (yEnd - ly0 - rowH * items.length) / 2 : ly0) + rowH * i + rowH / 2;
      ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = F.accent(i); F.rr(lx, y - 14, 28, 28, 8); ctx.fill(); ctx.restore();
      const pw = F.width("100%", 36, 800);
      F.block(it.label, lx + 46, y, { vmid: true, maxW: lw2 - 46 - pw - 24, size: L.portrait ? 36 : 32, min: 22, weight: i === big ? 800 : 600, color: i === big ? th.ink : th.soft, lines: 1, alpha: a, role: "label" });
      F.text(pct(it.value), lx + lw2, y, { size: 36, weight: 800, align: "right", alpha: a, role: "value" });
    });
  }

  // ---------------- colour helpers ----------------
  const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mix = (h, to, k) => { const a = rgb(h), b = to === "w" ? [255, 255, 255] : [0, 0, 0]; return "rgb(" + a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(",") + ")"; };

  // ---------------- scene: map ----------------
  const D2R = Math.PI / 180;
  const merc = (lon, lat) => [lon * D2R, Math.log(Math.tan(Math.PI / 4 + (clamp(lat, -82, 82) * D2R) / 2))];
  const unmerc = (x, y) => [x / D2R, ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) / D2R)];
  // where the route is fitted on screen; the map itself fills the whole picture behind the title
  const mapRegion = (L) => { const top = L.portrait ? 470 : L.square ? 340 : 300; return { x0: L.safe.x0, y0: top, x1: L.safe.x1, y1: L.safe.y1, w: L.safe.w, h: L.safe.y1 - top }; };
  // Mercator view that fits every place with room around it. Same function in Node (to choose which land to send) and in the page.
  function mapView(places, L) {
    const m = places.map((p) => merc(p.lon, p.lat)), xs = m.map((p) => p[0]), ys = m.map((p) => p[1]);
    const sx = Math.max(0.14, Math.max(...xs) - Math.min(...xs)), sy = Math.max(0.1, Math.max(...ys) - Math.min(...ys)), R = mapRegion(L);
    const w = sx * 1.7, h = sy * 1.9, scale = Math.min(R.w / w, R.h / h), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, rx = R.x0 + R.w / 2, ry = R.y0 + R.h / 2;
    const proj = (lon, lat) => { const [x, y] = merc(lon, lat); return [rx + (x - cx) * scale, ry - (y - cy) * scale]; };
    const inv = (px, py) => unmerc(cx + (px - rx) / scale, cy - (py - ry) / scale);
    const a = inv(-40, L.H + 40), b = inv(L.W + 40, -40);
    return { proj, scale, region: R, bounds: { lon0: a[0], lat0: a[1], lon1: b[0], lat1: b[1] } };
  }
  function haversine(a, b) { const dl = (b.lat - a.lat) * D2R, dn = (b.lon - a.lon) * D2R, x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dn / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); }
  function bez(p0, c, p1, n) { const o = []; for (let i = 0; i <= n; i++) { const u = i / n, v = 1 - u; o.push([v * v * p0[0] + 2 * v * u * c[0] + u * u * p1[0], v * v * p0[1] + 2 * v * u * c[1] + u * u * p1[1]]); } return o; }

  function mapUnder(F, s, t) {
    const { ctx, W, H, th, L } = F, d = s.data, places = d.places, v = mapView(places, L), n = places.length;
    // sea, land (from the Natural Earth outlines the renderer attached), graticule
    const sea = ctx.createLinearGradient(0, 0, 0, H); sea.addColorStop(0, th.sea0); sea.addColorStop(1, th.sea1); ctx.fillStyle = sea; ctx.fillRect(-60, -60, W + 120, H + 120);
    const span = (v.bounds.lon1 - v.bounds.lon0), stepG = span > 120 ? 30 : span > 50 ? 10 : span > 20 ? 5 : span > 8 ? 2 : 1;
    ctx.strokeStyle = th.grid; ctx.lineWidth = 2;
    for (let lo = Math.ceil(v.bounds.lon0 / stepG) * stepG; lo <= v.bounds.lon1; lo += stepG) { const a = v.proj(lo, v.bounds.lat1), b = v.proj(lo, v.bounds.lat0); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    for (let la = Math.ceil(v.bounds.lat0 / stepG) * stepG; la <= v.bounds.lat1; la += stepG) { const a = v.proj(v.bounds.lon0, la), b = v.proj(v.bounds.lon1, la); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    ctx.beginPath();
    for (const poly of s.geo || []) for (const ring of poly) ring.forEach(([lo, la], i) => { const p = v.proj(lo, la); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
    ctx.fillStyle = th.land; ctx.fill("evenodd"); ctx.lineWidth = 2.5; ctx.strokeStyle = th.coast; ctx.lineJoin = "round"; ctx.stroke();
    // a soft scrim keeps the title readable over the land
    const sc = ctx.createLinearGradient(0, 0, 0, v.region.y0 + 60); sc.addColorStop(0, th.bg0 + "F2"); sc.addColorStop(0.7, th.bg0 + "B8"); sc.addColorStop(1, th.bg0 + "00"); ctx.fillStyle = sc; ctx.fillRect(-60, -60, W + 120, v.region.y0 + 120);
    // route
    const P = places.map((p) => v.proj(p.lon, p.lat)), legs = [], B = clamp(s.dur * 0.7, 2, 6);
    for (let i = 0; i < n - 1; i++) {
      const a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, k = 0.2;
      const c = [(a[0] + b[0]) / 2 + (dy / len) * len * k, (a[1] + b[1]) / 2 - (dx / len) * len * k], pts = bez(a, c, b, 48), cum = [0];
      for (let j = 1; j < pts.length; j++) cum.push(cum[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
      legs.push({ pts, cum, len: cum[cum.length - 1], km: haversine(places[i], places[i + 1]) });
    }
    const tot = legs.reduce((a, l) => a + l.len, 0) || 1, arrive = [0.7];
    legs.forEach((l, i) => arrive.push(arrive[i] + (l.len / tot) * B + 0.25));
    s._map = { v, P, legs, arrive };
    legs.forEach((l, i) => {
      const f = prog(t, arrive[i] + 0.1, arrive[i + 1] - arrive[i] - 0.25, ease.inOut), target = l.len * f;
      if (f <= 0) return;
      let k = 1; while (k < l.pts.length - 1 && l.cum[k] < target) k++;
      const part = l.pts.slice(0, k), segL = l.cum[k] - l.cum[k - 1], fr = segL > 0 ? clamp((target - l.cum[k - 1]) / segL, 0, 1) : 1, tip = [lerp(l.pts[k - 1][0], l.pts[k][0], fr), lerp(l.pts[k - 1][1], l.pts[k][1], fr)];
      part.push(tip);
      ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath(); part.forEach(([x, y], q) => (q ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.lineWidth = 16; ctx.strokeStyle = F.accent(0) + "33"; ctx.stroke();
      ctx.beginPath(); part.forEach(([x, y], q) => (q ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.lineWidth = 6; ctx.strokeStyle = F.accent(0); ctx.stroke();
      if (f < 1) { ctx.beginPath(); ctx.arc(tip[0], tip[1], 11, 0, 6.2832); ctx.fillStyle = th.ink; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = F.accent(1); ctx.stroke(); }
      ctx.restore();
    });
  }
  function mapScene(F, s, t) {
    const { ctx, th, L, safe } = F, { v, P, legs, arrive } = s._map, places = s.data.places, n = places.length, R = v.region;
    // Where every label goes is worked out from the geometry alone (never from the time), so nothing jumps when a pin appears.
    const rects = P.map((p) => ({ x: p[0] - 22, y: p[1] - 22, w: 44, h: 44 }));
    const hit = (r, q) => Math.max(0, Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x)) * Math.max(0, Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y));
    const cost = (r) => rects.reduce((a, q) => a + hit(r, q), 0) + (r.x < safe.x0 - 10 || r.x + r.w > safe.x1 + 10 || r.y < R.y0 - 40 || r.y + r.h > safe.y1 + 6 ? 1e6 : 0);
    const best = (cands) => { let b = cands[0], bc = Infinity; for (const c of cands) { const k = cost(c); if (k < bc) { bc = k; b = c; if (k === 0) break; } } return { r: b, free: bc === 0 }; };
    const lab = places.map((pl, i) => {
      const p = P[i], nameF = F.fit(pl.name, { maxW: safe.w * 0.42, size: L.portrait ? 38 : 36, min: 24, weight: 800, lines: 1 }), w = Math.max(F.width(pl.name, nameF.size, 800), pl.note ? F.width(pl.note, 24, 500) : 0) + 40, h = pl.note ? 86 : 58;
      const c = [];
      for (const gap of [30, 70, 120]) c.push({ x: p[0] - w / 2, y: p[1] - gap - h }, { x: p[0] - w / 2, y: p[1] + gap }, { x: p[0] + gap, y: p[1] - h / 2 }, { x: p[0] - gap - w, y: p[1] - h / 2 }, { x: p[0] + gap * 0.7, y: p[1] - gap * 0.7 - h }, { x: p[0] - gap * 0.7 - w, y: p[1] + gap * 0.7 });
      const { r } = best(c.map((q) => ({ ...q, x: clamp(q.x, safe.x0, safe.x1 - w), w, h })));
      rects.push(r); return { r, w, h, nameF };
    });
    const dist = legs.map((l) => { const m = l.pts[24], text = fmt(Math.round(l.km / 10) * 10, { suffix: " km" }), w = F.width(text, 26, 700) + 28, r = { x: m[0] - w / 2, y: m[1] - 18, w, h: 36 }; if (cost(r) > 0) return null; rects.push(r); return { r, text, m }; });
    // pins: pulse and pop on arrival (pure functions of t)
    P.forEach((p, i) => {
      const a = prog(t, arrive[i], 0.5, ease.back); if (a <= 0.01) return;
      const cur = t >= arrive[i] && (i === n - 1 || t < arrive[i + 1] - 0.2), ring = cur ? (t * 0.9) % 1 : 0;
      ctx.save(); ctx.translate(p[0], p[1]); ctx.scale(a, a);
      if (cur) { ctx.beginPath(); ctx.arc(0, 0, 16 + ring * 34, 0, 6.2832); ctx.strokeStyle = F.accent(1); ctx.globalAlpha = 1 - ring; ctx.lineWidth = 4; ctx.stroke(); ctx.globalAlpha = 1; }
      ctx.beginPath(); ctx.arc(0, 0, 15, 0, 6.2832); ctx.fillStyle = cur ? F.accent(1) : F.accent(0); ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = th.dark ? "#0A0F1F" : "#FFFFFF"; ctx.stroke();
      ctx.restore();
    });
    places.forEach((pl, i) => {
      const a = prog(t, arrive[i] + 0.1, 0.5); if (a <= 0.01) return;
      const { r, w, h, nameF } = lab[i];
      ctx.save(); ctx.globalAlpha *= a; ctx.translate(0, (1 - a) * 14);
      F.rr(r.x, r.y, w, h, 18); ctx.fillStyle = th.dark ? "rgba(10,15,31,0.92)" : "rgba(255,255,255,0.94)"; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = F.accent(i === n - 1 ? 1 : 0); ctx.stroke();
      F.text(pl.name, r.x + w / 2, r.y + (pl.note ? 30 : h / 2), { size: nameF.size, weight: 800, align: "center", role: "label" });
      if (pl.note) F.text(pl.note, r.x + w / 2, r.y + 64, { size: 24, weight: 500, align: "center", color: th.soft, role: "label" });
      ctx.restore();
    });
    // distance of each leg, computed from the coordinates, shown when the leg is done (only where there is room)
    if (s.data.showDistance !== false) dist.forEach((d, i) => {
      const a = prog(t, arrive[i + 1] - 0.15, 0.5); if (!d || a <= 0.01) return;
      ctx.save(); ctx.globalAlpha *= a; F.rr(d.r.x, d.r.y, d.r.w, 36, 18); ctx.fillStyle = th.dark ? "rgba(10,15,31,0.85)" : "rgba(255,255,255,0.9)"; ctx.fill(); ctx.restore();
      F.text(d.text, d.m[0], d.m[1], { size: 26, weight: 700, align: "center", color: th.soft, alpha: a, role: "label" });
    });
  }
  mapScene.under = mapUnder;

  // ---------------- scene: arch (isometric systems) ----------------
  function isoBox(F, cx, cy, w, d, h, col, alpha = 1) {
    const { ctx } = F, a = [w * 0.866, w * 0.5], b = [-d * 0.866, d * 0.5];
    const back = [cx - (a[0] + b[0]) / 2, cy - (a[1] + b[1]) / 2], right = [cx + (a[0] - b[0]) / 2, cy + (a[1] - b[1]) / 2], front = [cx + (a[0] + b[0]) / 2, cy + (a[1] + b[1]) / 2], left = [cx + (b[0] - a[0]) / 2, cy + (b[1] - a[1]) / 2];
    const up = (p) => [p[0], p[1] - h], poly = (pts, fill) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
    ctx.save(); ctx.globalAlpha *= alpha;
    poly([left, front, up(front), up(left)], mix(col, "k", 0.18)); poly([front, right, up(right), up(front)], mix(col, "k", 0.42)); poly([up(back), up(right), up(front), up(left)], mix(col, "w", 0.22));
    ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 2; ctx.beginPath(); [up(left), up(front), up(right)].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    ctx.restore();
    return { front, left, right, back, up };
  }
  function isoCyl(F, cx, cy, r, h, col, bands = 2, alpha = 1) {
    const { ctx } = F, ry = r * 0.5;
    ctx.save(); ctx.globalAlpha *= alpha;
    const g = ctx.createLinearGradient(cx - r, 0, cx + r, 0); g.addColorStop(0, mix(col, "w", 0.05)); g.addColorStop(0.55, mix(col, "k", 0.25)); g.addColorStop(1, mix(col, "k", 0.5));
    ctx.beginPath(); ctx.moveTo(cx - r, cy - h); ctx.lineTo(cx - r, cy); ctx.ellipse(cx, cy, r, ry, 0, Math.PI, 0, true); ctx.lineTo(cx + r, cy - h); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.28)"; ctx.lineWidth = 2;
    for (let i = 1; i <= bands; i++) { const y = cy - (h * i) / (bands + 1); ctx.beginPath(); ctx.ellipse(cx, y, r, ry, 0, 0, Math.PI); ctx.stroke(); }
    ctx.beginPath(); ctx.ellipse(cx, cy - h, r, ry, 0, 0, 6.2832); ctx.fillStyle = mix(col, "w", 0.25); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  const KINDS = ["service", "database", "cache", "queue", "client", "gateway"];
  const KIND_COL = { service: 0, database: 3, cache: 1, queue: 2, client: 4, gateway: 5 };
  function drawNode(F, kind, cx, cy, S, a) {
    const col = F.accent(KIND_COL[kind] ?? 0), { ctx, th } = F;
    // floor plate
    ctx.save(); ctx.globalAlpha *= a; const pw = S * 1.5; ctx.beginPath(); ctx.moveTo(cx, cy - pw * 0.25); ctx.lineTo(cx + pw * 0.5, cy); ctx.lineTo(cx, cy + pw * 0.25); ctx.lineTo(cx - pw * 0.5, cy); ctx.closePath(); ctx.fillStyle = th.card; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = th.cardLine; ctx.stroke(); ctx.restore();
    const lift = (1 - a) * -26, y = cy + lift;
    if (kind === "database") isoCyl(F, cx, y, S * 0.52, S * 1.05, col, 2, a);
    else if (kind === "cache") { isoBox(F, cx, y, S, S, S * 0.22, col, a); isoBox(F, cx, y - S * 0.26, S, S, S * 0.22, col, a); }
    else if (kind === "queue") { const q = isoBox(F, cx, y, S * 1.45, S * 0.7, S * 0.4, col, a); ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = "rgba(255,255,255,0.55)"; for (let i = 0; i < 3; i++) { const u = (i + 0.7) / 3.4, px = lerp(q.up(q.left)[0], q.up(q.back)[0], 0.5) + (u - 0.5) * S * 1.1, py = lerp(q.up(q.left)[1], q.up(q.back)[1], 0.5) + (u - 0.5) * S * 0.62 + S * 0.12; ctx.beginPath(); ctx.arc(px, py, S * 0.07, 0, 6.2832); ctx.fill(); } ctx.restore(); }
    else if (kind === "client") { isoBox(F, cx, y, S * 1.1, S * 0.18, S * 0.85, col, a); isoBox(F, cx, y + S * 0.05, S * 0.5, S * 0.3, S * 0.05, col, a); }
    else if (kind === "gateway") { isoBox(F, cx, y, S * 1.5, S * 0.7, S * 0.14, col, a); isoBox(F, cx - S * 0.52, y - S * 0.3, S * 0.26, S * 0.26, S * 0.95, col, a); isoBox(F, cx, y - S * 0.8, S * 1.3, S * 0.2, S * 0.18, col, a); isoBox(F, cx + S * 0.52, y + S * 0.3, S * 0.26, S * 0.26, S * 0.95, col, a); }
    else { const b = isoBox(F, cx, y, S, S, S * 1.45, col, a); ctx.save(); ctx.globalAlpha *= a; ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.lineWidth = 3; for (let i = 1; i <= 3; i++) { const k = i / 4.2, p = (pt, q) => [lerp(pt[0], q[0], 0), lerp(pt[1], q[1], 0)]; const l0 = p(b.left, b.left), f0 = p(b.front, b.front); ctx.beginPath(); ctx.moveTo(lerp(l0[0], f0[0], 0.14), lerp(l0[1], f0[1], 0.14) - S * 1.45 * k); ctx.lineTo(lerp(l0[0], f0[0], 0.86), lerp(l0[1], f0[1], 0.86) - S * 1.45 * k); ctx.stroke(); } ctx.restore(); }
  }
  // tiers by longest path from the sources; back-edges (cycles) are ignored for layout
  function archLayout(nodes, links) {
    const idx = new Map(nodes.map((n, i) => [n.id, i])), tier = nodes.map(() => 0);
    for (let pass = 0; pass < nodes.length; pass++) for (const l of links) { const a = idx.get(l.from), b = idx.get(l.to); if (tier[b] < tier[a] + 1 && tier[a] + 1 < nodes.length) tier[b] = tier[a] + 1; }
    const tiers = []; nodes.forEach((n, i) => { (tiers[tier[i]] = tiers[tier[i]] || []).push(i); });
    return { tier, tiers: tiers.filter(Boolean).map((t) => t) , idx };
  }
  function arch(F, s, t, y0, yEnd) {
    const { ctx, th, L, safe } = F, { nodes, links } = s.data, B = buildSpan(s.dur);
    const lay = archLayout(nodes, links), T = lay.tiers.length, maxRows = Math.max(...lay.tiers.map((r) => r.length));
    // renumber tiers so there are no gaps
    const order = [...new Set(lay.tier)].sort((a, b) => a - b), tierPos = new Map(order.map((v, i) => [v, i]));
    const vertical = L.portrait, areaW = safe.w, areaH = yEnd - y0 - 10, along = vertical ? areaH : areaW, across = vertical ? areaW : areaH;
    const cellA = along / T, cellB = across / maxRows, S = vertical ? Math.min(cellA * 0.3, cellB * 0.26, 118) : Math.min(cellA * 0.4, cellB * 0.3, 138);
    // faint isometric lattice under everything
    ctx.save(); ctx.strokeStyle = th.grid; ctx.lineWidth = 2; ctx.beginPath(); const step = 110;
    for (let k = -areaH * 2; k < areaW + areaH * 2; k += step) { ctx.moveTo(safe.x0 + k, y0); ctx.lineTo(safe.x0 + k + areaH * 1.732, y0 + areaH); ctx.moveTo(safe.x0 + k + areaH * 1.732, y0); ctx.lineTo(safe.x0 + k, y0 + areaH); }
    ctx.rect(safe.x0, y0, areaW, areaH); ctx.clip(); ctx.stroke(); ctx.restore();
    const pos = nodes.map((n, i) => { const ti = tierPos.get(lay.tier[i]), row = lay.tiers.find((r) => r.includes(i)), ri = row.indexOf(i), rows = row.length, a = (ti + 0.5) * cellA, b = (ri + 0.5 + (maxRows - rows) / 2) * cellB; return vertical ? [safe.x0 + b, y0 + a] : [safe.x0 + a, y0 + b + S * 0.2]; });
    const at = nodes.map((n, i) => 0.4 + (tierPos.get(lay.tier[i]) / Math.max(1, T)) * B + (lay.tiers.find((r) => r.includes(i)).indexOf(i)) * 0.12);
    const linkAt = links.map((l) => Math.max(at[lay.idx.get(l.from)], at[lay.idx.get(l.to)]) + 0.35);
    // links under the nodes: curve between node edges, arrow head, flowing packets
    links.forEach((l, i) => {
      const A = pos[lay.idx.get(l.from)], Bp = pos[lay.idx.get(l.to)], a = prog(t, linkAt[i], 0.6); if (a <= 0.01) return;
      const p0 = vertical ? [A[0], A[1] + S * 0.4] : [A[0] + S * 0.75, A[1]], p1 = vertical ? [Bp[0], Bp[1] - S * 1.1] : [Bp[0] - S * 0.75, Bp[1]];
      const c1 = vertical ? [p0[0], lerp(p0[1], p1[1], 0.5)] : [lerp(p0[0], p1[0], 0.5), p0[1]], c2 = vertical ? [p1[0], lerp(p0[1], p1[1], 0.5)] : [lerp(p0[0], p1[0], 0.5), p1[1]];
      const pt = (u) => { const v = 1 - u; return [v * v * v * p0[0] + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u * u * u * p1[0], v * v * v * p0[1] + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u * u * u * p1[1]]; };
      ctx.save(); ctx.globalAlpha *= a; ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.strokeStyle = th.dark ? "rgba(255,255,255,0.25)" : "rgba(15,34,56,0.28)";
      ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); const e = pt(clamp(a, 0, 1)); ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p1[0], p1[1]); ctx.setLineDash([]); ctx.stroke();
      const q = pt(0.94), r = Math.atan2(p1[1] - q[1], p1[0] - q[0]); ctx.translate(p1[0], p1[1]); ctx.rotate(r); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-18, -9); ctx.lineTo(-18, 9); ctx.closePath(); ctx.fillStyle = th.dark ? "rgba(255,255,255,0.5)" : "rgba(15,34,56,0.55)"; ctx.fill(); ctx.restore(); void e;
      const col = F.accent(i % 2 ? 1 : 0), pk = 3;
      for (let k = 0; k < pk; k++) { const u = (((t - linkAt[i]) * 0.32 + k / pk + i * 0.137) % 1 + 1) % 1; if (u > 0.9) continue; const [px, py] = pt(u), al = a * Math.min(1, u * 8) * Math.min(1, (0.9 - u) * 8); ctx.save(); ctx.globalAlpha *= al; ctx.shadowColor = col; ctx.shadowBlur = 18; ctx.fillStyle = col; F.rr(px - 8, py - 8, 16, 16, 4); ctx.fill(); ctx.restore(); }
      if (l.label) { const m = pt(0.5), w = F.width(l.label, 22, 700) + 24; ctx.save(); ctx.globalAlpha *= a; F.rr(m[0] - w / 2, m[1] - 18, w, 36, 18); ctx.fillStyle = th.dark ? "#0E1530" : "#FFFFFF"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = th.cardLine; ctx.stroke(); ctx.restore(); F.text(l.label, m[0], m[1], { size: 22, weight: 700, align: "center", color: th.soft, alpha: a, role: "label" }); }
    });
    // nodes back to front (lower on screen = in front)
    nodes.map((n, i) => i).sort((a, b) => pos[a][1] - pos[b][1]).forEach((i) => {
      const n = nodes[i], a = prog(t, at[i], 0.6, ease.back), [cx, cy] = pos[i]; if (a <= 0.01) return;
      drawNode(F, n.kind, cx, cy, S, clamp(a, 0, 1));
      const la = prog(t, at[i] + 0.1, 0.5), lw = (vertical ? cellB : cellA) * 0.92;
      if (vertical) { // labels sit beside the block: tiers are stacked close together
        const lx = cx + S * 0.95, mw = Math.min(safe.x1 - lx, cellB * 0.62), bh = F.block(n.label, lx, cy - S * 0.55, { maxW: mw, size: 38, min: 24, weight: 800, lines: 2, align: "left", alpha: la, role: "label", lh: 1.1 });
        if (n.sub) F.text(n.sub, lx, cy - S * 0.55 + bh.h + 20, { size: 28, weight: 600, align: "left", color: F.accent(KIND_COL[n.kind] ?? 0), alpha: la, role: "label" });
        return;
      }
      const ty = cy + S * 0.42 + 8, bh = F.block(n.label, cx, ty, { maxW: Math.max(lw, 160), size: 32, min: 22, weight: 800, lines: 2, align: "center", alpha: la, role: "label", lh: 1.1 });
      if (n.sub) F.text(n.sub, cx, ty + bh.h + 18, { size: 24, weight: 600, align: "center", color: F.accent(KIND_COL[n.kind] ?? 0), alpha: la, role: "label" });
    });
  }

  const SCENES = { chart, money, timeline, map: mapScene, arch, stat, rank, compare, steps, quote, donut };

  // ---------------- render one frame ----------------
  // scene: { type, dur, data, seed }  t: seconds from the start of the scene. Returns the text registry for this frame.
  function renderFrame(F, scene, t) {
    const { ctx, W, H } = F;
    F.reg = []; F.t = t;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.clearRect(0, 0, W, H);
    background(F, t, scene.dur, scene.seed >>> 0);
    // slow deterministic push on the content: it always moves, never jumps
    const e = clamp(t / scene.dur, 0, 1), sc = 1 + 0.022 * e, drift = ((scene.seed >>> 0) % 2 ? 1 : -1) * 10 * e;
    ctx.save(); ctx.translate(W / 2 + drift, H / 2); ctx.scale(sc, sc); ctx.translate(-W / 2, -H / 2);
    const draw = SCENES[scene.type];
    if (draw.under) draw.under(F, scene, t);
    const y0 = header(F, scene, t), yEnd = footnote(F, scene, t);
    draw(F, scene, t, y0, yEnd);
    ctx.restore();
    return F.reg;
  }

  const api = { VERSION, SIZES, THEMES, MOODS, KINDS, mapView, haversine, SCENES: Object.keys(SCENES), clamp, lerp, ease, prog, prng, fmt, niceMax, layoutOf, createFrame, renderFrame, buildSpan };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ES = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
