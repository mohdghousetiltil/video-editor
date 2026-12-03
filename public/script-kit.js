// Script rules shared by the Scripts page and the server (lib/script-writer.js): how a reply splits into its parts,
// which length a message asks for, and whether a script really fits that many seconds (cut to size if it doesn't).
// Pure functions, no network.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.scriptKit = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const WPS = 2.3;        // narration words per second the app plans with
  const SAY = 2.4, PAD = 0.25; // one spoken line on screen (as lib/shots.js times it)
  const MIN_SHOT = 4;     // most video models can't make a shorter clip
  const MIN_SECS = 8, MAX_SECS = 90; // what Story mode can make
  const LENGTHS = [15, 30, 45, 60, 90];

  const clampSecs = (v) => Math.min(MAX_SECS, Math.max(MIN_SECS, Math.round(v)));

  function budget(secs) {
    const maxWords = Math.floor(secs * WPS);
    const maxBeats = Math.max(1, Math.floor(secs / MIN_SHOT));
    const beats = Math.min(maxBeats, Math.max(2, Math.round(secs / 5.5)));
    return { secs, maxWords, aimWords: Math.round(secs * 2.1), minWords: Math.floor(maxWords * 0.65), maxBeats, beats };
  }

  // ---------- the length a message asks for ----------
  const NOUN = '(?:story|stories|script|video|reel|short|clip|ad|advert|film|skit|sketch|version|one|length|long|max|rom-?com|comedy|thriller|horror|mystery)';
  const UNIT = '(seconds?|secs?|minutes?|mins?|s)';
  // words that make the number part of the plot, not a length ("10 seconds left", "has 30 seconds to ...")
  const PLOT_AFTER = /^\s*(left\b|later\b|ago\b|before\b|after\b|to\b|until\b|till\b|more\b|countdown\b|timer\b|of silence\b|into\b|apart\b)/;
  const PLOT_BEFORE = /\b(has|have|had|got|gets|every|after|lasts?|waits?|takes?)(\s+(only|just|exactly|about|another|a|an))*\s*$/;
  const CUE_AFTER = new RegExp('^[\\s-]*(?:[a-z\'-]+[ -]){0,2}?' + NOUN + '\\b');
  const CUE_BEFORE = /(\b(make (it|this|that)|keep (it|this|that)|length( of| is)?|duration( of| is)?|(story|script|video|reel|short|clip|ad|film|version|it) (of|in|to|for|under|at|is)|(shorten|cut|trim)( it| this| that)?( down)?( to)?|only|just|under|within|max(imum)?( of)?|for a)|length:|duration:)(\s+(just|only|about|around|under|a|an|exactly))*\s*$/;
  const DECADE_BEFORE = /(\b(the|her|his|their|my|your|early|mid|late)[\s-]+|['’])$/;
  const DECADE_AFTER = /^[\s-]*(music|kid|style|bollywood|vibe|nostalgia|song|theme|look|era|hits?|retro)/;

  /** Seconds asked for in a message ("15 sec", "a 30-second story", "make it 1 minute"), or null. Kept to 8-90 s. */
  function askedSecs(text) {
    const t = String(text || '').toLowerCase()
      .replace(/\b(a|one) (minute|min) and a half\b|\b1\.5 ?(minutes?|mins?)\b/g, '90 seconds')
      .replace(/\bhalf (a|an|of a) (minute|min)\b|\bhalf[- ]minute\b/g, '30 seconds')
      .replace(/\b(one|a)[- ](minute|min)\b/g, '1 minute')
      .replace(/\btwo[- ](minutes?|mins?)\b/g, '2 minutes')
      .replace(/\bfifteen[- ](seconds?|secs?)\b/g, '15 seconds')
      .replace(/\bthirty[- ](seconds?|secs?)\b/g, '30 seconds')
      .replace(/\bsixty[- ](seconds?|secs?)\b/g, '60 seconds');
    const re = new RegExp('(^|[^\\w.:])(\\d{1,3}(?:\\.\\d)?)(\\s*-?\\s*)' + UNIT + '(?![a-z0-9])', 'g');
    let found = null, m;
    while ((m = re.exec(t))) {
      const at = m.index + m[1].length, n = parseFloat(m[2]), unit = m[4];
      const before = t.slice(0, at), after = t.slice(m.index + m[0].length).replace(/^\./, '');
      if (!n) continue;
      if (unit === 's' && (DECADE_BEFORE.test(before) || (n % 10 === 0 && n >= 50 && DECADE_AFTER.test(after)))) continue;
      if (PLOT_AFTER.test(after) || PLOT_BEFORE.test(before)) continue;
      const alone = /(^|[,.;:!?(\n–—-])\s*$/.test(before) && /^\s*($|[,.;:!?)\n–—-])/.test(after);
      const last = /^[\s.!)]*$/.test(after);
      if (CUE_AFTER.test(after) || CUE_BEFORE.test(before) || alone || last) found = clampSecs(/^m/.test(unit) ? n * 60 : n);
      re.lastIndex = m.index + m[0].length;
    }
    return found;
  }

  // ---------- the parts of a reply ----------
  // A reply split into its parts, so the story reads on its own and the shot list sits apart. Also splits replies written
  // the old way ("[0-3 s] line | VISUAL: what we see"). Returns null for anything that isn't a script (ideas, chat).
  function parts(t) {
    const head = [], story = [], visuals = [], foot = []; let at = 'head';
    for (const raw of String(t).split('\n')) {
      const l = raw.replace(/\*\*/g, '').trim(); if (!l) continue;
      if (/^(STORY|SCRIPT)\s*:/i.test(l)) { at = 'story'; continue; }
      if (/^VISUALS?\s*:\s*$/i.test(l)) { at = 'vis'; continue; }
      if (/^(ENDING|TWIST|TITLE IDEAS)\b[^:]*:/i.test(l)) at = 'foot';
      const beat = l.match(/^(\[[^\]]*\])\s*(.*)/);
      if (at === 'story') { const [line, see] = (beat ? beat[2] : l).split(/\s*\|\s*VISUALS?\s*:\s*/i); story.push([beat ? beat[1] : '', line]); if (see) visuals.push([beat ? beat[1] : '', see]); }
      else if (at === 'vis') visuals.push(beat ? [beat[1], beat[2]] : ['', l]);
      else (at === 'foot' ? foot : head).push(l);
    }
    return story.length ? { head, story, visuals, foot } : null;
  }
  const HOOK = /^HOOK[^:]*:\s*(.+)/i;
  const bare = (v) => String(v).trim().replace(/^["“]|["”]$/g, '');
  const key = (v) => String(v).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
  const hookOf = (x) => bare((x.head.map((l) => l.match(HOOK)).find(Boolean) || [])[1] || '');
  // a hook that the first story line doesn't already say is spoken too
  const extraHook = (x) => { const h = hookOf(x); return h && !x.story.some((b) => key(b[1]).includes(key(h))) ? h : ''; };
  // only the spoken lines go to Story mode
  function spoken(t) {
    const x = parts(t); if (!x) return t;
    const lines = [extraHook(x), ...x.story.map((b) => b[1])].map(bare);
    return lines.filter((v, i, a) => v && a.indexOf(v) === i).join('\n');
  }
  // words actually said: speaker names and (stage directions) are not
  const said = (line) => bare(line).replace(/^[\p{Lu}][\p{L}\p{M}\p{N} .'’-]{0,24}:\s+/u, '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim();
  const words = (line) => said(line).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const beatNeed = (n) => Math.max(MIN_SHOT, n / SAY + PAD);

  function measure(beats, secs) {
    const b = budget(secs), count = beats.reduce((a, [, l]) => a + words(l), 0);
    const need = beats.reduce((a, [, l]) => a + beatNeed(words(l)), 0);
    const long = count > b.maxWords || beats.length > b.maxBeats || need > secs + 0.05;
    return { secs, words: count, maxWords: b.maxWords, beats: beats.length, maxBeats: b.maxBeats, need: +need.toFixed(1), long, short: !long && count < b.minWords };
  }
  const spokenBeats = (x) => (extraHook(x) ? [['', extraHook(x)], ...x.story] : x.story);

  /** How a script measures against a length, or null when the text isn't a script. */
  function check(text, secs) {
    const x = parts(text);
    return x ? measure(spokenBeats(x), secs) : null;
  }

  // whole seconds for each beat that add up to the length, none under a clip's minimum, more words get more time
  function times(lines, secs) {
    const need = lines.map((l) => beatNeed(words(l))), sum = need.reduce((a, b) => a + b, 0);
    const spare = Math.max(0, secs - MIN_SHOT * lines.length), over = sum - MIN_SHOT * lines.length;
    const exact = need.map((n) => MIN_SHOT + (over > 0 ? (spare * (n - MIN_SHOT)) / over : spare / lines.length));
    const out = exact.map(Math.floor);
    let left = Math.round(exact.reduce((a, b) => a + b, 0)) - out.reduce((a, b) => a + b, 0);
    exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
    let t = 0;
    return out.map((n) => `[${t}-${(t += n)} s]`);
  }

  const sentences = (l) => (String(l).match(/[^.!?…\u0964]+(?:[.!?…\u0964]+["”']*|$)/g) || [l]).map((s) => s.trim()).filter(Boolean);
  // the last resort: keep the first n spoken words of a line, ending at a comma when one is near
  function cutWords(line, n) {
    const name = line.slice(0, Math.max(0, line.indexOf(said(line).split(/\s+/)[0])));
    const kept = []; let count = 0;
    for (const w of said(line).split(/\s+/)) { if (/[\p{L}\p{N}]/u.test(w) && ++count > n) break; kept.push(w); }
    let out = kept.join(' ');
    const comma = out.lastIndexOf(',');
    if (comma > out.length * 0.6) out = out.slice(0, comma);
    return name + out.replace(/[,;:–—-]+$/, '').replace(/([^.!?…\u0964])$/, '$1.');
  }

  // cuts a script to its length with the least damage: join the shortest neighbours, then drop extra sentences, then
  // whole middle beats (the opening and the ending stay), and only then shorten the lines themselves
  function trim(beats, secs) {
    const list = beats.map((b) => ({ line: b.line, see: b.see }));
    const m = () => measure(list.map((b) => ['', b.line]), secs);
    const max = budget(secs).maxBeats;
    const join = () => {
      let best = 0, low = Infinity;
      for (let i = 0; i < list.length - 1; i++) { const n = words(list[i].line) + words(list[i + 1].line); if (n < low) { low = n; best = i; } }
      const a = list[best], b = list[best + 1];
      list.splice(best, 2, { line: `${a.line} ${b.line}`, see: [a.see, b.see].filter(Boolean).join('; then ') });
    };
    while (list.length > max) join();
    // joining costs no words: it is enough when the words fit and only the short beats overrun the time
    while (m().long && m().words <= m().maxWords && list.length > 1 && list.some((b) => beatNeed(words(b.line)) <= MIN_SHOT)) join();
    for (let guard = 0; guard < 200 && m().long; guard++) {
      const extra = list.map((b, i) => ({ i, s: sentences(b.line) })).filter((x) => x.i > 0 && x.i < list.length - 1 && x.s.length > 1)
        .sort((a, b) => words(list[b.i].line) - words(list[a.i].line))[0];
      if (extra) { list[extra.i].line = extra.s.slice(0, -1).join(' '); continue; }
      if (list.length > 2) { list.splice(list.length > 3 ? list.length - 3 : 1, 1); continue; }
      const i = list.map((b) => words(b.line)).reduce((best, n, k, a) => (n > a[best] ? k : best), 0), s = sentences(list[i].line);
      if (s.length > 1) { list[i].line = (i === 0 ? s.slice(0, -1) : s.slice(1)).join(' '); continue; }
      const n = words(list[i].line);
      if (n <= 3) break;
      const over = m().words - m().maxWords;
      list[i].line = cutWords(list[i].line, over > 0 ? Math.max(3, n - over, Math.min(n - 1, Math.floor(m().maxWords / list.length))) : n - 1);
    }
    return list;
  }

  /** A script made to fit: cut when it runs long, and its times rewritten to add up to the length. */
  function fit(text, secs) {
    const x = parts(text); if (!x) return null;
    const paired = x.visuals.length === x.story.length;
    let beats = x.story.map((b, i) => ({ line: b[1], see: paired ? x.visuals[i][1] : '' }));
    let head = x.head;
    const trimmed = measure(spokenBeats(x), secs).long;
    if (trimmed) beats = trim(beats, secs);
    const stamps = times(beats.map((b) => b.line), secs);
    const story = beats.map((b, i) => `${stamps[i]} ${b.line}`);
    const visuals = paired ? beats.map((b, i) => `${stamps[i]} ${b.see}`) : x.visuals.map((v) => `${v[0]} ${v[1]}`.trim());
    // after a cut the hook is whatever now opens the story
    if (trimmed) head = head.map((l) => (HOOK.test(l) ? l.replace(HOOK, () => l.slice(0, l.indexOf(':') + 1) + ' ' + beats[0].line) : l));
    const out = [head.join('\n'), 'STORY:\n' + story.join('\n'), visuals.length ? 'VISUALS:\n' + visuals.join('\n') : '', x.foot.join('\n')].filter(Boolean).join('\n\n');
    return { text: out, trimmed, stats: measure(spokenBeats(parts(out)), secs) };
  }

  return { WPS, MIN_SHOT, MIN_SECS, MAX_SECS, LENGTHS, clampSecs, budget, askedSecs, parts, spoken, words, check, fit };
});
