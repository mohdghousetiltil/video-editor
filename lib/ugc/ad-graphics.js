// The edit layer of a UGC ad, drawn with HyperFrames (HTML + GSAP rendered to video): captions that follow the voice word by word,
// the product name on the reveal, a label chip on a detail shot, and an end card with the name, the price and what to do.
// The layer is drawn twice on black (colour, then a white matte) and FFmpeg lays it over the cut with true transparency,
// the same way lib/narration-graphics.js does. Free: no model call. If HyperFrames or Chrome is missing or fails, the caller
// burns the same events with FFmpeg (libass) instead, so an ad is never lost to the graphics.
const fs = require("fs");
const path = require("path");
const ng = require("../narration-graphics");

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r3 = (n) => +Number(n).toFixed(3);

// a caption phrase -> its words, each with the moment it is said (spread by letters over the phrase, as the voice timing is per sentence)
function wordsOf(e) {
  const w = String(e.text || "").split(/\s+/).filter(Boolean);
  const total = w.reduce((a, x) => a + x.length + 1, 0) || 1, span = Math.max(0.2, e.to - e.from);
  let at = e.from;
  return w.map((x) => { const o = { text: x, at: r3(at) }; at += (span * (x.length + 1)) / total; return o; });
}

// events: captions {from, to, text} and styled cards {style: "Title"|"Sub"|"Label", from, to, text}. -> { html, seconds }
// a product name short enough for one line: no year, no size or model run-on, at most 4 words
function shortTitle(t) {
  let x = String(t || "").replace(/\s+/g, " ").trim().split(/\s[|,(\u2013\u2014-]\s|[,(|]/)[0].trim();
  x = x.replace(/\b(19|20)\d\d\b\s*/g, "").replace(/\s\d+(\.\d+)?[- ]?(inch|in|"|cm|mm|ml|oz|g|kg)\b.*$/i, "").trim();
  const w = x.split(" ");
  return (w.length > 4 ? w.slice(0, 4).join(" ") : x) || String(t || "").slice(0, 24);
}
// look: "bold" (big lit words, for loud products and creator ads) or "quiet" (small sentence-case captions and a logo-like end card, for calm premium ads)
// the one word of a caption worth flashing (the "keyword" look): not a small word, the longest that carries meaning
const SMALL = new Set("a an the and or but so if of to in on at for with from by is it its this that these those you your yours i me my we our they them their he she his her be are was were been am do does did have has had will would can could should just like really very um uh also than then there here what when things thing stuff way actually because where who how which not no yes all any some more most much many one two get got make made put use using".split(" "));
function keyword(text) {
  const ws = String(text || "").split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, "")).filter(Boolean);
  const good = ws.filter((w) => !SMALL.has(w.toLowerCase()) && w.length > 2);
  return (good.sort((a, b) => b.length - a.length)[0] || ws.sort((a, b) => b.length - a.length)[0] || "").toUpperCase();
}
function page({ events = [], W = 1080, H = 1920, total, price = "", matte = false, look = "bold", header = "", accent = "" }) {
  const HI = /^#[0-9A-F]{6}$/i.test(accent) ? accent : "#FFD54A"; // the brand's own highlight when its bible has one that reads well (lib/ugc/bible.js)
  const quiet = look === "quiet" || look === "keyword", kw = look === "keyword";
  const k = H / 1920, base = Math.min(W, H);
  const caps = events.filter((e) => !e.style && e.to > e.from), titles = events.filter((e) => e.style === "Title"), subs = events.filter((e) => e.style === "Sub"), labels = events.filter((e) => e.style === "Label");
  const els = [], moves = [];
  const clip = (id, cls, from, to, inner, style = "") => { els.push(`<div id="${id}" class="clip ${cls}" data-start="${r3(from)}" data-duration="${r3(Math.max(0.1, to - from))}" data-track-index="0"${style ? ` style="${style}"` : ""}>${inner}</div>`); };
  caps.forEach((e, i) => {
    const ws = wordsOf(e);
    if (kw) { const word = keyword(e.text); if (word) { clip(`k${i}`, "cap kw", e.from, e.to, esc(word)); moves.push(`tl.fromTo("#k${i}",{opacity:0,scale:.9},{opacity:1,scale:1,duration:.14,ease:"power2.out"},${r3(e.from)});`); } return; }
    clip(`k${i}`, "cap", e.from, e.to, ws.map((w, j) => `<span id="k${i}w${j}">${esc(w.text)}</span>`).join(" "));
    moves.push(quiet ? `tl.fromTo("#k${i}",{opacity:0},{opacity:1,duration:.12,ease:"power1.out"},${r3(e.from)});` : `tl.fromTo("#k${i}",{opacity:0,y:${Math.round(18 * k)},scale:.94},{opacity:1,y:0,scale:1,duration:.16,ease:"power2.out"},${r3(e.from)});`);
    if (!quiet) ws.forEach((w, j) => moves.push(`tl.set("#k${i}w${j}",{color:"${HI}"},${w.at});` + (j ? `tl.set("#k${i}w${j - 1}",{color:"#fff"},${w.at});` : ""))); // GSAP 3 sets the colour; the matte keeps every word white
    moves.push(`tl.to("#k${i}",{opacity:0,duration:.08},${r3(Math.max(e.from + 0.1, e.to - 0.08))});`);
  });
  titles.forEach((e, i) => {
    const end = subs.some((s) => s.from >= e.from - 0.5 && s.from <= e.to); // the end card: name, price and the call to action together
    const tx = quiet ? shortTitle(e.text).toUpperCase() : shortTitle(e.text), fs0 = quiet ? Math.min(72, Math.floor(900 / Math.max(1, tx.length * 0.85))) : Math.min(104, Math.floor(940 / Math.max(1, tx.length * 0.5))); // one line across the frame, never over the product
    clip(`t${i}`, end ? "title end" : "title", e.from, e.to, `<b style="font-size:${Math.round(fs0 * k)}px">${esc(tx)}</b>`);
    moves.push(`tl.fromTo("#t${i}",{opacity:0,y:${Math.round(40 * k)}},{opacity:1,y:0,duration:.45,ease:"power3.out"},${r3(e.from)});`);
    if (end && price) {
      clip(`p${i}`, "price", e.from + 0.25, e.to, esc(price));
      moves.push(`tl.fromTo("#p${i}",{opacity:0,scale:.7},{opacity:1,scale:1,duration:.35,ease:"back.out(2)"},${r3(e.from + 0.25)});`);
    }
  });
  subs.forEach((e, i) => {
    clip(`s${i}`, "cta", e.from, e.to, quiet ? esc(e.text).toUpperCase() : `${esc(e.text)} <i>&#8595;</i>`);
    moves.push(`tl.fromTo("#s${i}",{opacity:0,y:${Math.round(30 * k)}},{opacity:1,y:0,duration:.4,ease:"power3.out"},${r3(e.from)});`);
  });
  labels.forEach((e, i) => {
    clip(`l${i}`, "label", e.from, e.to, `<u></u>${esc(e.text)}`);
    moves.push(`tl.fromTo("#l${i}",{opacity:0,x:${-Math.round(60 * k)}},{opacity:1,x:0,duration:.35,ease:"power3.out"},${r3(e.from)});`);
  });
  if (kw && header) { clip("hd", "hd", 0, Math.max(0.5, (total || Math.max(1, ...events.map((e) => e.to))) - 0.05), esc(String(header).slice(0, 60))); moves.push(`tl.fromTo("#hd",{opacity:0},{opacity:1,duration:.3},0);`); }
  const px = (n) => Math.round(n * k) + "px";
  const css = "@font-face{font-family:'Anton';src:url('Anton.ttf')}*{margin:0;padding:0;box-sizing:border-box}html,body{background:#000;overflow:hidden}" +
    `#root{position:relative;width:${W}px;height:${H}px;font-family:'Anton';color:#fff}.clip{position:absolute;opacity:0}` +
    // captions: lower third, clear of the face and of the product held at chest height; the word being said is lit
    `.cap{left:${Math.round(W * 0.07)}px;right:${Math.round(W * 0.07)}px;top:${Math.round(H * 0.7)}px;text-align:center;font-size:${px(84)};line-height:1.08;text-transform:uppercase;letter-spacing:.01em;` +
    `text-shadow:0 0 ${px(6)} #000,0 ${px(4)} ${px(10)} rgba(0,0,0,.85),0 0 2px #000}.cap span{display:inline-block}` +
    `.title{left:0;right:0;top:${Math.round(H * 0.12)}px;text-align:center}.title b{font-weight:400;font-size:${px(104)};padding:0 ${px(24)};text-shadow:0 ${px(6)} ${px(18)} rgba(0,0,0,.8)}` +
    `.title.end{top:${Math.round(H * 0.08)}px}` +
    `.price{left:0;right:0;top:${Math.round(H * 0.19)}px;margin:auto;width:max-content;font-size:${px(64)};padding:${px(6)} ${px(30)};border-radius:${px(16)};background:${HI};color:#111}` +
    `.cta{left:0;right:0;bottom:${Math.round(H * 0.1)}px;margin:auto;width:max-content;font-size:${px(62)};padding:${px(14)} ${px(44)};border-radius:${px(999)};background:#fff;color:#111}.cta i{font-style:normal}` +
    `.label{left:${Math.round(W * 0.06)}px;top:${Math.round(H * 0.16)}px;font-size:${px(52)};padding:${px(10)} ${px(28)} ${px(10)} ${px(22)};border-radius:${px(14)};background:rgba(12,16,26,.82);display:flex;align-items:center;gap:${px(16)}}` +
    `.label u{display:block;width:${px(14)};height:${px(14)};border-radius:50%;background:${HI}}` +
    // the matte: white wherever the colour pass draws (glyphs, their shadows, the chips), black elsewhere
    (matte ? `#root *{color:#fff!important}#root .label,#root .price,#root .cta{background:#fff!important}#root .label{background:rgba(255,255,255,.82)!important}#root .label u{background:#fff!important}` +
      `#root .cap{text-shadow:0 0 ${px(6)} #fff,0 ${px(4)} ${px(10)} rgba(255,255,255,.85),0 0 2px #fff!important}#root .title b{text-shadow:0 ${px(6)} ${px(18)} rgba(255,255,255,.8)!important}` +
      (quiet ? `#root .cap{text-shadow:0 ${px(2)} ${px(8)} rgba(255,255,255,.6)!important}#root .cta{color:#fff!important}` : "") : "") +
    // the quiet look: Inter, sentence case, small and low; the name spaced like a logo; a small square "shop" tag
    (quiet ? `@font-face{font-family:'Inter';font-weight:700;src:url('Inter.woff2')}.cap{font-family:'Inter';font-weight:700;font-size:${px(46)};text-transform:none;letter-spacing:0;line-height:1.2;top:${Math.round(H * 0.74)}px;text-shadow:0 0 ${px(3)} rgba(0,0,0,.55),0 ${px(2)} ${px(12)} rgba(0,0,0,.75)}` +
      `.title b{font-family:'Inter';font-weight:700;letter-spacing:.32em;text-shadow:0 ${px(2)} ${px(10)} rgba(0,0,0,.45)}.price{font-family:'Inter';font-weight:700;font-size:${px(40)};background:transparent;color:#fff;text-shadow:0 ${px(2)} ${px(8)} rgba(0,0,0,.5)}` +
      (kw ? `@font-face{font-family:'InterX';font-weight:800;src:url('InterX.woff2')}.cap.kw{left:${Math.round(W * 0.07)}px;right:auto;top:${Math.round(H * 0.66)}px;text-align:left;font-family:'InterX';font-weight:800;font-size:${px(78)};letter-spacing:.02em}` +
        `.hd{left:${Math.round(W * 0.15)}px;right:${Math.round(W * 0.15)}px;top:${Math.round(H * 0.11)}px;text-align:center;font-family:'Inter';font-weight:700;font-size:${px(40)};line-height:1.25;text-shadow:0 0 ${px(3)} rgba(0,0,0,.55),0 ${px(2)} ${px(12)} rgba(0,0,0,.7)}` : "") +
      `.cta{font-family:'Inter';font-weight:700;font-size:${px(34)};letter-spacing:.12em;padding:${px(14)} ${px(30)};border-radius:${px(4)};background:#fff;color:#111}.label{font-family:'Inter';font-weight:700;font-size:${px(34)};background:rgba(255,255,255,.88);color:#111}.label u{display:none}` : "");
  const seconds = r3(total || Math.max(1, ...events.map((e) => e.to)));
  const html = `<!doctype html><html><head><meta charset="utf-8"><script src="gsap.min.js"></script><style>${css}</style></head><body>` +
    `<div id="root" data-composition-id="ad" data-width="${W}" data-height="${H}" data-start="0" data-duration="${seconds}">\n${els.join("\n")}\n</div>` +
    `<script>const tl=gsap.timeline({paused:true});\n${moves.join("\n")}\nwindow.__timelines={ad:tl};</script></body></html>`;
  return { html, seconds };
}

// lays the layer over input -> output. Throws when HyperFrames cannot draw it (the caller falls back to FFmpeg).
async function draw({ eng = ng.engine(), events, W, H, fps, total, price, look = "bold", header = "", accent = "", run, dir, input, output }) {
  if (!eng) throw new Error("HyperFrames or Chrome is not available here.");
  if (!events.length) throw new Error("Nothing to draw.");
  const root = path.join(dir, "adlayer");
  try {
    for (const matte of [false, true]) {
      const work = path.join(root, matte ? "matte" : "colour"), made = page({ events, W, H, total, price, matte, look, header, accent });
      fs.mkdirSync(work, { recursive: true });
      fs.writeFileSync(path.join(work, "index.html"), made.html);
      fs.copyFileSync(eng.gsap, path.join(work, "gsap.min.js"));
      fs.copyFileSync(ng.FONT, path.join(work, "Anton.ttf"));
      if (look === "keyword") fs.copyFileSync(path.join(__dirname, "..", "..", "fonts", "inter", "inter-latin-800-normal.woff2"), path.join(work, "InterX.woff2"));
      if (look === "quiet" || look === "keyword") fs.copyFileSync(path.join(__dirname, "..", "..", "fonts", "inter", "inter-latin-700-normal.woff2"), path.join(work, "Inter.woff2"));
      await ng.renderOnce(eng, work, fps, Math.round(60000 + total * 12000)); // a full-length layer: about ten seconds of rendering per second of ad on a slow machine
    }
    // the renders are video-range: black is 16, not 0. The matte is stretched to full range first, or every pixel would be a little opaque
    const fc = "[1:v]scale=in_range=tv:out_range=pc,format=gbrp[c];[2:v]scale=in_range=tv:out_range=pc,format=gray,lut=y='if(lt(val\\,8)\\,0\\,val)',split[m][n];[c][m]unpremultiply[u];[u][n]alphamerge[k];[0:v][k]overlay=eof_action=pass,format=yuv420p[v]";
    await run(["-y", "-i", input, "-i", path.join(root, "colour", "out.mp4"), "-i", path.join(root, "matte", "out.mp4"), "-filter_complex", fc, "-map", "[v]", "-map", "0:a?", ...ng.ENCODE, "-c:a", "copy", "-movflags", "+faststart", output], dir);
  } finally { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch {} }
}

module.exports = { page, draw, wordsOf, shortTitle, keyword };
