// The shared timeline: one plain description of a finished video that the server and the phone both render from.
// The joiners (UGC ads in lib/ugc/post.js, Story films) decide the cut once and write it here, so there is one
// editing system, not two. Everything is counted in whole frames, like lib/stitch.js, so the phone and the server
// land every cut, caption and sound on the same frame.
//
// {
//   v: 1, width, height, fps, frames, seconds,
//   clips:  [{ id, name, kind: "video"|"photo", src, in (s into the source), at, frames (start frame and length on the timeline),
//              punch (14% push-in, framed a little high), motion: "push" for a photo's slow 7% push, titled,
//              audio: { type: "native"|"voice"|"none", src?, delay? (s) } }],
//   joins:  [{ k, type: "cut"|transition name, at, frames }]   // into clip k; a transition overlaps the two clips by `frames`
//   black:  [{ at, frames }]                                    // the short black beat at hard cuts (drawn over the next clip)
//   text:   [{ style: "Caption"|"Title"|"Sub"|"Label"|..., from, to, text, pos? }]   // seconds
//   cards:  [{ src, from, to, x, y, w, h, slide }]              // the product photo card, slides in from the left
//   music:  { src, volume, fadeIn, fadeOut, duck: { threshold, ratio, attack, release } } | null
//   audio:  { fadeOut, loudness, truePeak }                     // the finish: a short fade, then -14 LUFS, -1.5 dBTP
//   look:   { name, strength } | null                           // the colour look on filmed shots (never on product photos)
//   style:  { captions: { position, size, margin, color, outline, font } }   // sizes are for a 1920-high frame
// }
const VERSION = 1;
const r3 = (n) => Math.round(n * 1000) / 1000;

// the timeline of a UGC ad, from what render() decided
function fromUgc({ width, height, fps, segs, plan, events = [], inserts = [], card = null, productImage = null, music = null, look = null, blackSecs = 0.1, fadeOut = 0.4, captions = null }) {
  const at = plan.at.map((t) => Math.round(t * fps));
  const clips = segs.map((s, i) => ({
    id: s.id || `shot${i + 1}`, name: s.name || "", kind: s.source === "photo" ? "photo" : "video", src: s.file,
    in: r3(s.start || 0), at: at[i], frames: s.frames, punch: !!s.punch, motion: s.source === "photo" ? "push" : null, titled: !!s.title,
    audio: s.speech === "voiceover" && s.voice ? { type: "voice", src: s.voice.file, delay: s.tight ? 0.05 : 0.2 }
      : s.speech === "native" && s.sound ? { type: "native" } : { type: "none" },
  }));
  const joins = (plan.joins || []).map((j) => ({ k: j.k, type: j.type, at: Math.round(j.t * fps), frames: Math.round((j.d || 0) * fps) }));
  const n = Math.max(1, Math.round(blackSecs * fps));
  const black = blackSecs > 0 ? joins.filter((j) => j.type === "cut").map((j) => ({ at: j.at, frames: n })) : [];
  const cards = productImage && card ? inserts.map(([from, to]) => ({ src: productImage, from: r3(from), to: r3(to), x: card.x, y: card.y, w: card.w, h: card.h, slide: 0.3 })) : [];
  return {
    v: VERSION, width, height, fps, frames: plan.frames, seconds: r3(plan.frames / fps), clips, joins, black,
    text: events.map((e) => ({ style: e.style || "Caption", from: r3(e.from), to: r3(e.to), text: String(e.text || ""), ...(e.pos ? { pos: e.pos } : {}) })),
    cards, music: music && music.src ? { fadeIn: 1.5, fadeOut: 2, duck: { threshold: 0.02, ratio: 8, attack: 0.015, release: 0.4 }, ...music } : null,
    audio: { fadeIn: 0.05, fadeOut, loudness: -14, truePeak: -1.5 }, look: look && look.strength > 0 ? look : null,
    style: { captions: captions ? { position: captions.position, size: captions.size, margin: captions.margin, color: captions.color, outline: captions.outline, font: captions.font } : null },
  };
}

// what is wrong with a timeline (empty when it can be rendered): every frame covered once, nothing past the end
function check(tl) {
  const p = [];
  if (!tl || tl.v !== VERSION) return ["Unknown timeline version."];
  if (!(tl.width > 0 && tl.height > 0 && tl.width % 2 === 0 && tl.height % 2 === 0)) p.push("The size must be even and above zero.");
  if (!(tl.fps >= 12 && tl.fps <= 60)) p.push("The frame rate must be between 12 and 60.");
  if (!tl.clips || !tl.clips.length) p.push("There are no clips.");
  else {
    tl.clips.forEach((c, i) => {
      if (!c.src) p.push(`Clip ${i + 1} has no source.`);
      if (!(c.frames > 0)) p.push(`Clip ${i + 1} has no length.`);
      if (i === 0 && c.at !== 0) p.push("The first clip must start at frame 0.");
      if (i > 0) {
        const prev = tl.clips[i - 1], j = (tl.joins || []).find((x) => x.k === i), overlap = j ? j.frames : 0;
        if (c.at !== prev.at + prev.frames - overlap) p.push(`Clip ${i + 1} does not start where clip ${i} ends.`);
      }
    });
    const last = tl.clips[tl.clips.length - 1];
    if (last.at + last.frames !== tl.frames) p.push("The clips do not add up to the timeline's length.");
  }
  for (const t of tl.text || []) if (!(t.to > t.from) || t.from < 0 || t.from > tl.seconds + 0.05) p.push(`The words "${String(t.text).slice(0, 30)}" are outside the video.`);
  for (const c of tl.cards || []) if (!c.src || !(c.to > c.from)) p.push("A product card has no picture or no time.");
  return p;
}

// the clip on screen at frame f, and the next one when a transition is running (with how far it has got, 0..1)
function at(tl, f) {
  for (let i = tl.clips.length - 1; i >= 0; i--) {
    const c = tl.clips[i];
    if (f >= c.at) {
      if (f >= c.at + c.frames) return null;
      const j = (tl.joins || []).find((x) => x.k === i);
      if (j && j.frames > 0 && f < c.at + j.frames && i > 0) return { clip: tl.clips[i - 1], next: c, mix: (f - c.at) / j.frames, type: j.type, local: f - tl.clips[i - 1].at, nextLocal: f - c.at };
      return { clip: c, local: f - c.at };
    }
  }
  return null;
}

// every source file a renderer needs, once each
const sources = (tl) => [...new Set([...tl.clips.flatMap((c) => [c.src, c.audio && c.audio.src]), ...(tl.cards || []).map((c) => c.src), tl.music && tl.music.src, tl.look && tl.look.lut].filter(Boolean))];

// the same timeline with each source swapped for what map() gives (a local path → a URL the phone can fetch)
function mapSources(tl, map) {
  const m = (s) => (s ? map(s) : s);
  return { ...tl, clips: tl.clips.map((c) => ({ ...c, src: m(c.src), audio: c.audio && c.audio.src ? { ...c.audio, src: m(c.audio.src) } : c.audio })),
    cards: (tl.cards || []).map((c) => ({ ...c, src: m(c.src) })), music: tl.music ? { ...tl.music, src: m(tl.music.src) } : null,
    look: tl.look && tl.look.lut ? { ...tl.look, lut: m(tl.look.lut) } : tl.look };
}

module.exports = { VERSION, fromUgc, check, at, sources, mapSources };
