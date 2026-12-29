// Nova's dialogue rules in one place: what a short spoken line means, when (and whether) she may say a filler, whether a
// sound is a person talking or just noise, which turn is current, and the states she moves through. nova-voice.js does
// the sound; this file decides. No network, no DOM: the same code runs in the browser (window.NovaDialogue) and in tests.
(function (root) {
  'use strict';

  // ---------------- states: the only ones, and the only moves between them ----------------
  // idle (off or waiting for "Hey Nova") · listening · understanding (turning your words into text) · processing (her
  // answer is being made) · speaking · interrupted (you talked over her; she has stopped and is hearing you) · error
  const STATES = ['idle', 'listening', 'understanding', 'processing', 'speaking', 'interrupted', 'error'];
  const MOVES = {
    idle: ['listening', 'idle'],
    listening: ['understanding', 'speaking', 'processing', 'interrupted', 'idle', 'error', 'listening'],
    understanding: ['processing', 'listening', 'speaking', 'interrupted', 'idle', 'error'],
    processing: ['speaking', 'listening', 'interrupted', 'idle', 'error', 'processing'],
    speaking: ['listening', 'processing', 'interrupted', 'idle', 'error', 'speaking'],
    interrupted: ['understanding', 'listening', 'idle', 'error'],
    error: ['listening', 'idle'],
  };
  const LABELS = { idle: '', listening: 'Listening', understanding: 'Understanding', processing: 'Thinking', speaking: 'Speaking', interrupted: 'Interrupted', error: 'Couldn\u2019t hear that' };
  function createController(onChange) {
    let state = 'idle';
    return {
      get state() { return state; },
      to(next) {
        if (!STATES.includes(next)) throw new Error('unknown state ' + next);
        if (next === state) return true;
        if (!MOVES[state].includes(next)) return false; // a move that makes no sense is refused, not half-done
        const from = state; state = next; if (onChange) onChange(next, from); return true;
      },
      reset() { const from = state; state = 'idle'; if (onChange && from !== 'idle') onChange('idle', from); },
    };
  }

  // ---------------- turns: every turn has an id; anything from an older turn is dropped ----------------
  function createTurns() {
    let id = 0;
    return { next() { return ++id; }, get current() { return id; }, isCurrent(t) { return t === id; } };
  }

  // ---------------- intent first: small talk never reaches the tools ----------------
  const norm = (t) => String(t || '').toLowerCase().replace(/[\u2019]/g, "'").replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim();
  const strip = (t) => t.replace(/^((hey|hi|hello|ok|okay|so|um+|uh+|right|alright|oh|well)\b\s*)+(?=\S)/, '').replace(/\b(nova)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const JOB = /\b(make|write|create|draft|generate|build|render|post|upload|schedule|plan|search|find|look up|check|show|open|start|story|script|video|ad|film|clip|idea|ideas|about|how many|credits|trend|trending)\b/;
  const GREET = /^(hi|hey|hello|hiya|yo|sup|what'?s up|whats up|wassup|howdy|good (morning|afternoon|evening)|morning|evening|hey there|hi there|hello there|greetings)( there| again| buddy| friend)?$/;
  const HOWRU = /^(how are you|how are you doing|how'?s it going|how is it going|how have you been|how'?re you|you good|are you ok(ay)?|how do you do)( today)?$/;
  const THANKS = /^(thanks|thank you|thank you so much|thanks a lot|thanks so much|cheers|ty|thx|much appreciated|appreciate it|great thanks|perfect thanks|nice thanks|awesome thanks|cool thanks|ok thanks|okay thanks)$/;
  const BYE = /^(bye|bye bye|goodbye|good bye|see you|see ya|see you later|see you soon|later|catch you later|talk later|talk to you later|good night|night|take care|ciao|peace out|i'?m off|gotta go|got to go)$/;
  const SLEEP = /\b(go(ing)? to sleep|time to sleep|sleep now|you can sleep|sign(ing)? (out|off)|log(ging)? (out|off)|logout|that'?s (all|everything|it)\b( (i|we) (needed|need|wanted))?|that will be all|i'?m (done|all set)( now| for now)?|we'?re done|nothing else|no more for now|stop listening|(go|be) quiet)\b/;
  const BACK = /\b(come back|(go|take me|bring me|head|get) back( to (you|the chat|chat|home))?|back to (you|the chat|chat)|return( to (you|the chat|chat))?|(open|show me|show) (the chat)|^home$)\b/;
  const NEG = /\b(don'?t|do not|not yet|never)\b/;
  const QUESTION = /^(how|what|why|when|where|which|who|can you|could you|do you|is|are)\b/;
  const pick = (list, n) => list[Math.abs(n | 0) % list.length];
  const REPLIES = {
    greeting: ['Hey! What\u2019s up?', 'Hi! What are we making?', 'Hey there! What can I do?'],
    howareyou: ['Doing great, thanks! What are we working on?', 'All good here. What\u2019s on your mind?'],
    thanks: ['You\u2019re welcome!', 'Anytime!', 'Happy to help!'],
    farewell: ['See you later!', 'Bye for now!', 'Take care!'],
    sleep: ['Okay, I\u2019ll rest now. Tap me when you need me.', 'Sure, going quiet. I\u2019m here when you need me.', 'Happy to help. I\u2019ll sleep now.'],
    back: ['I\u2019m back.'],
    here: ['I\u2019m right here.'],
  };
  // what a line means before any AI sees it. kind: greeting · howareyou · thanks · farewell · sleep · back · null (a real request)
  function intent(text, n = 0) {
    const t = norm(text);
    if (!t) return { kind: null };
    const words = t.split(' ').length;
    const core = strip(t) || t;
    if (words > 12) return { kind: null };
    if (JOB.test(core) && !/\b(that'?s (all|everything|it)|thanks|thank you)\b/.test(core)) return { kind: null }; // a job for Nova, even with "thanks" in it
    // "thanks, that's everything I needed" is a goodbye; "thanks" alone is just thanks
    if (SLEEP.test(core) && !NEG.test(core) && !(QUESTION.test(core) && !/^(can you|could you) (go to sleep|sleep)/.test(core))) return { kind: 'sleep', reply: pick(REPLIES.sleep, n) };
    const bare = core.replace(/^(and|ok|okay|great|cool|perfect|nice|awesome)\s+/, '').replace(/\s+(then|now|for now|again)$/, '');
    if (BYE.test(bare) || /^(thanks|thank you)( so much| a lot)?( bye| goodbye| see you( later)?)$/.test(bare)) return { kind: 'farewell', reply: pick(REPLIES.farewell, n) };
    if (THANKS.test(bare)) return { kind: 'thanks', reply: pick(REPLIES.thanks, n) };
    if (GREET.test(t.replace(/\bnova\b/g, '').trim()) || GREET.test(bare)) return { kind: 'greeting', reply: pick(REPLIES.greeting, n) };
    if (HOWRU.test(bare) || /^(hi|hey|hello) (how are you|how'?s it going)$/.test(t.replace(/\bnova\b/g, '').replace(/\s+/g, ' ').trim())) return { kind: 'howareyou', reply: pick(REPLIES.howareyou, n) };
    if (BACK.test(core) && !NEG.test(core) && !(QUESTION.test(core) && !/\bcome back\b/.test(core))) return { kind: 'back', reply: REPLIES.back[0] };
    return { kind: null };
  }
  const SMALL_TALK = new Set(['greeting', 'howareyou', 'thanks', 'farewell', 'sleep', 'back']);

  // ---------------- filler policy: at most one acknowledgement a turn, and only when it is true ----------------
  // "Searching now." only when a real search runs (the web or a live social search). "One moment." only when a real
  // request has had nothing to say for a while. Never for small talk, never random, never twice, never once she speaks.
  const SEARCH_TOOLS = /^(web_search|search_live)$/;
  const SEARCHING = 'Searching now.', MOMENT = 'One moment.', WAIT_MS = 3500;
  // lines the model sometimes writes that are only status, not an answer: never spoken
  const STATUS_ONLY = /^(?:(?:ok(?:ay)?|alright|right|sure|so|um+|uh+|hmm+|mm+(?:-hmm)?)[,.!]?\s*)*(?:(?:let me|lemme|i'?ll|i will|i'?m going to|give me a|just a|one)\s+(?:check|look(?: (?:it|that|into it|that up))?(?: up)?|search(?: for (?:it|that))?|see|sec(?:ond)?|moment|minute|think)|(?:searching|looking(?: it| that)? up|checking|thinking|working on it|on it|hmm+|mm+(?:-hmm)?|one sec(?:ond)?|one moment|hold on|hang on)(?: now| for you)?)[.!\u2026]*$/i;
  function createPolicy() {
    let turn = -1, said = false, kind = null, spoke = false;
    return {
      begin(t, intentKind) { turn = t; said = false; spoke = false; kind = intentKind || null; },
      spoke(t) { if (t === turn) spoke = true; },
      // a tool started in this turn: the line to say, or null
      onTool(t, tool) {
        if (t !== turn || said || spoke || SMALL_TALK.has(kind)) return null;
        if (!SEARCH_TOOLS.test(String(tool || ''))) return null;
        said = true; return SEARCHING;
      },
      // nothing said yet after ms: the line to say, or null
      onWait(t, ms) {
        if (t !== turn || said || spoke || SMALL_TALK.has(kind) || ms < WAIT_MS) return null;
        said = true; return MOMENT;
      },
      // a line of her reply: true if it is worth saying
      keep(line) { return !STATUS_ONLY.test(String(line || '').trim()); },
      get used() { return said; },
    };
  }

  // ---------------- is it a person talking? (barge-in and the start of a turn) ----------------
  // Loudness alone is not enough: a fan, a buzz or a hum is loud and steady; a click or a knock is loud and short. Speech
  // is loud, lasts, rises and falls with the syllables (several times a second) and crosses zero at a voice-like rate.
  //   level:  louder than the room by a margin (more while she speaks, so what is left of her own voice is not you)
  //   length: at least minMs of it in a row (clicks and knocks are far shorter)
  //   shape:  the loudness must move (syllables); a steady buzz barely does
  //   pitch:  zero crossings in the voice range: a mains hum has very few, a hiss has very many
  //   tone:   a voice repeats itself at a steady pitch (80-400 Hz) while it sounds; rustling, crumpling, typing, a fan, the
  //           wind or a knock are noise and never do (measured by how well each block lines up with itself one pitch later)
  // zero crossings are counted on a softened copy (a gentle low-pass near 1.7 kHz), so a fan's hiss under the voice does not push
  // a real voice out of range; loudness is measured on the sound as it is
  function frameStats(f, rate = 48000) {
    const a = 1 - Math.exp((-2 * Math.PI * 1700) / rate);
    let sum = 0, z = 0, y = 0, prev = 0;
    for (let i = 0; i < f.length; i++) { sum += f[i] * f[i]; y += a * (f[i] - y); if (i && (y >= 0) !== (prev >= 0)) z++; prev = y; }
    return { rms: Math.sqrt(sum / f.length), zcr: z / f.length, tone: periodicity(f, rate) };
  }
  // 0..1: how strongly the block repeats at one pitch between 75 and 400 Hz (a voice ~0.5-0.95, noise and rustling ~0.1-0.3)
  function periodicity(f, rate) {
    const k = Math.max(1, Math.round(rate / 8000)), n = Math.floor(f.length / k), x = new Float32Array(n);
    let m = 0; for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < k; j++) s += f[i * k + j]; x[i] = s / k; m += x[i]; }
    m /= n; for (let i = 0; i < n; i++) x[i] -= m;
    const r8 = rate / k, lo = Math.floor(r8 / 400), hi = Math.min(n - 40, Math.ceil(r8 / 75));
    let best = 0;
    for (let L = lo; L <= hi; L++) {
      let xy = 0, xx = 0, yy = 0;
      for (let i = 0; i + L < n; i++) { const a = x[i], b = x[i + L]; xy += a * b; xx += a * a; yy += b * b; }
      const r = xx && yy ? xy / Math.sqrt(xx * yy) : 0; if (r > best) best = r;
    }
    return best;
  }
  function createSpeechDetector({ sampleRate = 48000, startMs = 220, bargeMs = 240 } = {}) {
    let floor = 0.008, run = [], heldMs = 0;
    const WINDOW_MS = 420;
    const ZCR_RATE = [260, 4200]; // crossings a second a voice makes, softened (a mains hum ~200-240, hiss far above)
    const TONE = 0.5; // a block this pitched or more counts as voice
    let lastVoiced = false;
    function reset() { run = []; heldMs = 0; }
    // feed one block of samples; speaking: is Nova talking right now. Returns 'speech' once it is clearly a person.
    function feed(f, { speaking = false } = {}) {
      const { rms, zcr, tone } = frameStats(f, sampleRate), ms = (f.length / sampleRate) * 1000, perSec = zcr * sampleRate;
      const need = speaking ? Math.max(0.03, floor * 4) : Math.max(0.016, floor * 3);
      const loud = rms > need;
      lastVoiced = rms > Math.max(0.012, floor * 2) && tone >= TONE && perSec >= ZCR_RATE[0] && perSec <= ZCR_RATE[1]; // this block alone sounds like a voice
      if (!loud) {
        if (!run.length) floor = rms < floor ? floor * 0.85 + rms * 0.15 : floor * 0.995 + rms * 0.005; // learn the room only in quiet
        if (heldMs && run.length) { heldMs += ms; if (heldMs > 180) reset(); else run.push({ rms, perSec, tone, ms, gap: true }); } // a short dip between syllables keeps the run
        else reset();
        return null;
      }
      heldMs = 1; run.push({ rms, perSec, tone, ms, gap: false });
      while (run.length > 1 && run.reduce((a, r) => a + r.ms, 0) - run[0].ms >= WINDOW_MS) run.shift(); // judge only the last 0.42 s: a buzz just before does not water down a voice
      const total = run.reduce((a, r) => a + r.ms, 0);
      if (total < (speaking ? bargeMs : startMs)) return null;
      const levels = run.map((r) => r.rms), mean = levels.reduce((a, b) => a + b, 0) / levels.length;
      const sd = Math.sqrt(levels.reduce((a, b) => a + (b - mean) * (b - mean), 0) / levels.length), moves = mean ? sd / mean : 0;
      const voiced = run.filter((r) => !r.gap && r.perSec >= ZCR_RATE[0] && r.perSec <= ZCR_RATE[1] && r.tone >= TONE).length / run.filter((r) => !r.gap).length;
      if (moves >= 0.18 && voiced >= 0.6) { reset(); return 'speech'; }
      return null;
    }
    return { feed, reset, get floor() { return floor; }, get voiced() { return lastVoiced; } };
  }

  // ---------------- a 48 kHz (or 44.1) block down to 16 kHz for the "Hey Nova" model ----------------
  function to16k(f, rate) {
    const step = rate / 16000; if (step <= 1.01) return Float32Array.from(f);
    const n = Math.floor(f.length / step), out = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = Math.floor(i * step), b = Math.min(f.length, Math.floor((i + 1) * step)); let s = 0; for (let j = a; j < b; j++) s += f[j]; out[i] = s / Math.max(1, b - a); }
    return out;
  }

  const api = { STATES, LABELS, createController, createTurns, intent, SMALL_TALK, REPLIES, createPolicy, SEARCHING, MOMENT, WAIT_MS, STATUS_ONLY, createSpeechDetector, frameStats, to16k };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NovaDialogue = api;
})(typeof window !== 'undefined' ? window : globalThis);
