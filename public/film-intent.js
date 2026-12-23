// Film mode keeps what the owner asked for. Shared by the Story page (Write) and the server (the Director's plan).
// 1. kind(): what the owner typed: a visual sequence (they say what happens and what the camera does), a screenplay
//    (scene or shot by number, INT./EXT.), or a loose story idea (a topic, a wish).
// 2. RULES: preserve every explicit event, camera move, character and setting, in their order; only enhance what they
//    left open (light, atmosphere, framing, small environmental detail); no new plot twist or character unless needed.
// 3. check(): compares the finished script with the owner's words and names what went missing, free, no network.
// Pure functions.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.filmIntent = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const CAMERA = /\b(camera|zoom(s|ed|ing)?|pan(s|ned|ning)?|tilt(s|ed)?|dolly|crane|track(s|ing)?|close[- ]?ups?|wide shot|long shot|aerial|drone|push(es)? in|pull(s)? (back|out)|cut(s)? to|reveal(s|ed)?|we see|shows?|frame[sd]?|pov|over the shoulder|slow motion|focus(es)? on|establishing)\b/i;
  const SCREENPLAY = /(^|\n)\s*(scene|shot)\s*\d+\b|(^|\n)\s*(INT\.|EXT\.)/i;

  function kind(text) {
    const t = String(text || '').trim();
    if (!t) return 'idea';
    if (SCREENPLAY.test(t)) return 'screenplay';
    const sentences = t.split(/[.!?\n]+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
    if (CAMERA.test(t) || sentences.length >= 3) return 'sequence';
    return 'idea';
  }

  const RULES = [
    "THE OWNER'S INTENT (above every other rule): work out what kind of request this is.",
    "- A VISUAL SEQUENCE (they say what happens and what the camera does) or a SCREENPLAY (scenes or shots by number): you are a film director, not a story writer. Keep every event, camera direction, character and setting they wrote, in their order, with its meaning unchanged (a wolf that watches keeps watching; it does not become hungry or attack). Turn each into one or more shots; a camera direction (wide shot, the camera zooms to the windows, a reveal) is that shot's camera, word for word in meaning.",
    "- Enhance only what they left open: light, weather, atmosphere, colours, environmental detail, framing, lens and motivated transitions between their moments. Dialogue only where it clearly helps. Never a new plot twist, a new prop that changes the story (no gingerbread man), a new main character, or a different ending; a new character only when the story cannot work without one.",
    "- A LOOSE STORY IDEA (a topic or a wish, like 'a heartwarming story about a wolf and a train'): you have freedom to create characters, events and a story with a hook, a turn and a payoff.",
  ].join('\n');

  // what Write asks the script writer for
  function writeAsk(text, secs) {
    const k = kind(text);
    if (k === 'idea') return 'Write a short film script for this idea. Make it a story with a hook, one clear turn and a payoff. ' + String(text).trim();
    return [
      `Write a short film script (about ${secs || 30} seconds) from the owner's ${k === 'screenplay' ? 'screenplay' : 'shot sequence'} below. Act as a film director, not a story writer.`,
      'Keep every event, camera direction, character and setting they wrote, in their order and with their meaning unchanged. Do not invent a plot twist, a new main character, a new prop that changes the story, or a different ending.',
      'Add only cinematic detail they left open: light, weather, atmosphere, colours, small environmental detail, framing and how one moment flows into the next.',
      'Give each beat one short narration line, then what the camera shows in round brackets, e.g. "The only warm light for miles. (Camera: wide aerial shot of an 1800s steam train crossing snowy mountains at dusk)". Every camera direction of theirs appears in one of those brackets.',
      'THE OWNER\'S WORDS:',
      String(text).trim(),
    ].join('\n');
  }

  // ---------- did the script keep what they asked for? ----------
  const STOP = new Set('a an the and or but of to in on at by for from with into onto then than that this these those there their they them its it is are was were be been being as so very just also some any all each who what when where which while through over under after before about out up down off away near far toward towards inside outside our your his her him she he we you i me my mine itself camera shows show shot shots see sees seen zoom zooms zoomed close wide frame scene film video story make made seeing looking going doing having getting'.split(' '));
  const stem = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(ing|ed|es|s)$/, '').slice(0, 6);
  // the things the owner named: the words a reader would notice missing (train, wolf, peak, windows, children)
  function keyWords(text) {
    const seen = new Set(), out = [];
    for (const w of String(text || '').split(/[^A-Za-z0-9'-]+/)) {
      const k = stem(w);
      if (w.length < 4 || STOP.has(w.toLowerCase()) || k.length < 3 || seen.has(k)) continue;
      seen.add(k); out.push(w.toLowerCase());
    }
    return out;
  }
  const SYN = { child: ['kid', 'boy', 'girl', 'children', 'kids'], children: ['kid', 'kids', 'boy', 'girl', 'child'], window: ['glass', 'pane'], mountain: ['peak', 'ridge', 'slope', 'summit', 'alps'], peak: ['summit', 'ridge', 'top', 'cliff'], snowy: ['snow', 'frozen', 'icy', 'winter'], train: ['locomotive', 'engine', 'carriage'], amusement: ['delight', 'wonder', 'joy', 'smile', 'laugh', 'giggl', 'amazed', 'excite'], travelling: ['travel', 'moving', 'crossing', 'rolling', 'roar', 'steam'], watching: ['watch', 'gaze', 'stare', 'look', 'eye'] };

  /** What the owner asked for that the script lost: { kind, missing: [words], camera: bool (their camera directions are gone) } */
  function check(original, script) {
    const k = kind(original), body = String(script || '').toLowerCase(), stems = new Set(body.split(/[^a-z0-9]+/).map(stem));
    const has = (w) => stems.has(stem(w)) || body.includes(w) || (SYN[w] || SYN[stem(w)] || []).some((s) => body.includes(s));
    const missing = k === 'idea' ? [] : keyWords(original).filter((w) => !has(w));
    const camera = k !== 'idea' && CAMERA.test(original) && !/\(\s*camera\b|camera\s*:/i.test(script);
    return { kind: k, missing, camera, ok: !missing.length && !camera };
  }

  return { kind, RULES, writeAsk, check, keyWords };
});
