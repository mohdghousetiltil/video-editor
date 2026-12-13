// Archive documentary, a look of the 2.5D page: the approved script becomes one paper plate per sentence on a desk.
// No video model and no pictures to buy: assets/archive/render.py draws every plate from the archive kit. The paid parts are
// this plan (one text request) and the ElevenLabs narration.
const V = require("../../assets/archive/vocab.json");
const md = require("./mapdoc"); // the same narration voices, sentence splitting, moods and price rule as the Map film

const MAX_BEATS = md.MAX_BEATS;
const text = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).trim();
const list = (v) => (Array.isArray(v) ? v : []);
const pick = (v, names) => (names.includes(v) ? v : null);

// the script is written for paper plates: the same reply shape as the 2.5D script, so its sources and approval work unchanged
function scriptPrompt(base, { seconds }) {
  const n = Math.max(5, Math.min(14, Math.round(seconds / 5)));
  return {
    ...base,
    system: [
      "THIS FILM IS AN ARCHIVE DOCUMENTARY: the viewer sees paper plates on a desk, one per sentence, with a date stamp, a headline, a small drawing, a brush-stroke label and a rubber stamp. No people, no footage, no maps. These rules override any other advice about what can be shown.",
      "Tell ONE true, checkable story with a concrete oddity, a mechanism the viewer can follow, and an ending that changes what the first line meant: an event, a decision, a small object with unexpected importance, a mistake that was noticed. Name the place and the year of the key event.",
      `Write about ${n} sentences (never more than ${MAX_BEATS}). Each sentence is one plate: one claim, one fact or one turn. Use precise verbs and vary the sentence length. Open with something specific that looks impossible, never with a greeting or "Did you know". Close with the verified consequence, not a moral.`,
      "Only state what the sources support. Where accounts differ, say so briefly. Never invent quotes, numbers, feelings or motives. Never write camera or picture directions and never mention the plates.",
      "",
      base.system,
    ].join("\n"),
  };
}

const IDEAS = "You suggest topics for short archive documentaries. Each is one true, checkable story with a concrete anomaly, a mechanism a viewer can follow and an ending that changes what the first image meant: an event, a decision, a small object, a mistake that was caught. Spread the ideas across very different fields (rail, botany, astronomy, medicine, printing, weather, law, music, engineering, food). Never famous-for-being-famous topics, never anything unverifiable. Reply only as JSON {\"ideas\":[\"...\"]}: five ideas, each one sentence of at most 14 words, phrased as a question or a hook.";
const AREAS = ["a mistake that was caught in time", "a small object with a large consequence", "an experiment that surprised its makers", "a decision made in one afternoon", "a rule that exists because of one accident",
  "a record that was kept by chance", "a measurement that changed a theory", "a system that nearly failed", "an invention that was first used for something else", "a place that was moved or rebuilt",
  "a name or word with an unexpected origin", "a forgotten person whose work is everywhere", "a hoax that was exposed", "a number that was wrong for decades"];

const STYLES = { plates: "Paper plates", board: "Evidence board", vox: "Vox map style" };
const style = (v) => (STYLES[v] ? v : "plates");

// Vox map style and the evidence board: no plate, pieces lie on a desk under window light
function voxPrompt({ title, lines, style: st }) {
  const board = st === "board";
  const system = `You plan a Vox-style explainer told on a paper desk. One scene per numbered narration line, same order, same count.
Answer with JSON only:
{"title": "short hook, max 28 characters",
 "mood": "${md.MOODS.join("|")}",
 "beats": [{"title": "max 30 characters, used when a scene has no date or number",
   "highlight": {"text": "April 14th", "word": "word in the line when it lands"} or null,   // a date or label on a yellow highlighter, only if the line states it
   "big": {"text": "1912", "word": "word"} or null,   // a big number or year the line states
   "cutouts": [{"kind": one of ${V.kinds.join("|")}, "prompt": "a plain description of the picture, for example 'RMS Titanic ocean liner, side view' or 'portrait of Captain Edward Smith, 1912, black and white photo'", "x": "left|center|right", "word": "word in the line when it appears", "ground": "sea|desk"}],   // 1 to 3 pictures that show the line; the first is the main one
${board ? "" : ` "map": {"places": [{"name": "Southampton", "lon": -1.4, "lat": 50.9}], "word": "word"} or null,   // only when the line is about where something happened; 1 to 4 places in order of the story, real coordinates
`}   "counter": {"to": 1500, "label": "lives lost", "word": "word"} or null,   // a number from the line that counts up
   "circle": {"word": "word"} or null,   // a red hand-drawn circle round the main picture, for the key subject or the turn
   "splat": true or false,   // red splatter, for death or damage
   "label": {"text": "max 16 characters", "word": "word"} or null,
   "stamp": {"text": "max 12 characters", "shape": one of ${V.stamps.join("|")}, "word": "word"} or null,
   "camera": one of: ${V.moves.join(", ")},
   "transition": one of: ${V.transitions.join(", ")}
 }]}
Rules: every scene has a main cutout. ${board ? "The pictures become taped photos on an evidence board joined by red string, so give people, places and objects their own clear subject." : "Use a map scene for a line that is about a journey or a place, and a cutout scene for the rest."} Only state facts the narration states. Scene 1 is the hook. Vary camera and transition. No more than one circle in three scenes.`;
  return { system, user: `Title: ${title}\n` + lines.map((l, i) => `${i + 1}. ${l}`).join("\n") };
}

function planPrompt({ title, lines, style: st }) {
  if (style(st) !== "plates") return voxPrompt({ title, lines, style: st });
  const system = `You plan an archive documentary told on paper plates. One plate per numbered narration line, same order, same count.
Answer with JSON only:
{"title": "short hook, max 28 characters, must not give away the ending",
 "world": one of: ${V.worlds.join(", ")},   // the subject's materials, colours and sound
 "paper": one of: ${V.papers.join(", ")} or null,
 "mood": "${md.MOODS.join("|")}",   // the feeling of the whole story, it chooses the music
 "beats": [{"title": "the plate's headline, max 34 characters",
   "kicker": "a small line under it, max 34 characters, or null",   // place, role or unit, a fact the line states
   "date": {"text": "29 MAY 1919" or "1919", "word": "word in the line when it lands"} or null,   // only a date or year the line states, day month year or just the year
   "diagram": one of: ${V.diagrams.join(", ")} or null,   // the drawing that fits: timeline for sequence, pins for places, bars for amounts, rings or orbit for cycles, radar, gauge, stairs for growth, tubes for pipes, nodes for links
   "diagram_word": "word in the line when it is drawn" or null,
   "label": {"text": "max 18 characters", "word": "word in the line"} or null,   // a short brush-stroke phrase for the key idea
   "stamp": {"text": "max 12 characters", "shape": one of ${V.stamps.join("|")}, "word": "word in the line"} or null,   // the verdict or category, like CONFIRMED, FILED, SPECIMEN
   "camera": one of: ${V.moves.join(", ")},
   "transition": one of: ${V.transitions.join(", ")}   // how the next plate arrives
 }]}
Rules: every plate has a headline and at least one of date, diagram, label or stamp. Vary camera and transition from plate to plate. Never state a fact that is not in the narration. Plate 1 is the hook: a striking headline, no stamp.
Choose "world" from the subject: ${Object.entries(V.worldNotes).slice(0, 12).map(([k, v]) => `${k} (${v})`).join("; ")}; and others by name.`;
  const user = `Title: ${title}\n` + lines.map((l, i) => `${i + 1}. ${l}`).join("\n");
  return { system, user };
}

// whatever the model answered, the renderer only ever gets this shape
const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : null);
function cleanVox(r, { title, lines }, st) {
  const word = (v) => text(v, 30) || null;
  const beats = lines.map((line, i) => {
    const b = list(r.beats)[i] || {};
    const cutouts = list(b.cutouts).slice(0, 3).map((c) => ({
      kind: pick(c && c.kind, V.kinds) || V.kinds[(i * 3) % V.kinds.length],
      prompt: text(c && c.prompt, 160) || null,
      x: pick(c && c.x, ["left", "center", "right"]) || "center",
      word: word(c && c.word),
      ground: pick(c && c.ground, ["sea", "desk"]) || "sea",
    }));
    if (!cutouts.length) cutouts.push({ kind: V.kinds[(i * 3) % V.kinds.length], prompt: null, x: "center", word: null, ground: "desk" });
    const places = st === "vox" && b.map ? list(b.map.places).slice(0, 4).map((p) => ({ name: text(p && p.name, 24), lon: num(p && p.lon, -180, 180), lat: num(p && p.lat, -80, 80) })).filter((p) => p.lon != null && p.lat != null) : [];
    const hl = b.highlight && text(b.highlight.text, 22) ? { text: text(b.highlight.text, 22), word: word(b.highlight.word) } : null;
    const big = b.big && text(b.big.text, 12) ? { text: text(b.big.text, 12), word: word(b.big.word) } : null;
    const to = b.counter ? num(b.counter.to, 0, 1e12) : null;
    const shape = b.stamp && pick(b.stamp.shape, V.stamps);
    return {
      text: line,
      title: text(b.title, 30) || `Part ${i + 1}`,
      highlight: hl, big,
      cutouts,
      map: places.length ? { places, word: word(b.map.word) } : null,
      counter: to != null ? { to: Math.round(to), label: text(b.counter.label, 24) || null, word: word(b.counter.word) } : null,
      circle: b.circle && typeof b.circle === "object" ? { word: word(b.circle.word) } : null,
      splat: b.splat === true,
      label: b.label && text(b.label.text, 16) ? { text: text(b.label.text, 16), word: word(b.label.word) } : null,
      stamp: i > 0 && b.stamp && text(b.stamp.text, 12) ? { text: text(b.stamp.text, 12), shape: shape || "rect", word: word(b.stamp.word) } : null,
      camera: pick(b.camera, V.moves) || V.moves[i % V.moves.length],
      transition: pick(b.transition, V.transitions) || V.transitions[(i * 5) % V.transitions.length],
    };
  });
  return { title: text(r.title, 30) || text(title, 30), style: st, world: "clockwork", paper: null, mood: md.MOODS.includes(r.mood) ? r.mood : "mystery", beats };
}

function cleanPlan(raw, { title, lines, style: st }) {
  const r = raw && typeof raw === "object" ? raw : {};
  if (style(st || r.style) !== "plates") return cleanVox(r, { title, lines }, style(st || r.style));
  const word = (v) => text(v, 30) || null;
  const beats = lines.map((line, i) => {
    const b = list(r.beats)[i] || {};
    const date = b.date && text(b.date.text, 14) ? { text: text(b.date.text, 14), word: word(b.date.word) } : null;
    const label = b.label && text(b.label.text, 18) ? { text: text(b.label.text, 18), word: word(b.label.word) } : null;
    const shape = b.stamp && pick(b.stamp.shape, V.stamps);
    const stamp = b.stamp && text(b.stamp.text, 12) ? { text: text(b.stamp.text, 12), shape: shape || "rect", word: word(b.stamp.word) } : null;
    const diagram = pick(b.diagram, V.diagrams);
    return {
      text: line,
      title: text(b.title, 34) || `Part ${i + 1}`,
      kicker: text(b.kicker, 34) || null,
      date,
      diagram,
      diagram_word: diagram ? word(b.diagram_word) : null,
      label,
      stamp: i === 0 ? null : stamp,
      camera: pick(b.camera, V.moves) || V.moves[i % V.moves.length],
      transition: pick(b.transition, V.transitions) || V.transitions[(i * 5) % V.transitions.length],
    };
  });
  // a plate with nothing but a headline gets a drawing, so no plate is bare
  beats.forEach((b, i) => { if (!b.date && !b.diagram && !b.label && !b.stamp) b.diagram = V.diagrams[(i * 3) % V.diagrams.length]; });
  return {
    title: text(r.title, 30) || text(title, 30),
    style: "plates",
    world: pick(r.world, V.worlds) || "clockwork",
    paper: pick(r.paper, V.papers),
    mood: md.MOODS.includes(r.mood) ? r.mood : "mystery",
    beats,
  };
}

module.exports = { STYLES, V, MAX_BEATS, MODEL: md.MODEL, VOICES: md.VOICES, IDEAS, AREAS, sentences: md.sentences, voiceCost: md.voiceCost, scriptPrompt, planPrompt, cleanPlan };
