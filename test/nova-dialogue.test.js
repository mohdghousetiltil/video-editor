// Nova's dialogue rules (public/nova-dialogue.js) and how the voice uses them: intent first, one true acknowledgement at most,
// barge-in by voice (not by buzz or clicks), turn ids that drop stale replies, and one sound at a time.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const D = require("../public/nova-dialogue.js");
const voice = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");

// ---- synthetic microphone sound, 48 kHz blocks of 2048 like the page gets ----
const R = 48000, B = 2048;
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function blocks(gen, secs) { const out = []; let t = 0; for (let k = 0; k < Math.floor((R * secs) / B); k++) { const f = new Float32Array(B); for (let i = 0; i < B; i++, t++) f[i] = gen(t / R); out.push(f); } return out; }
const voiced = (t, a = 0.12) => a * (Math.sin(2 * Math.PI * 150 * t) * 0.6 + Math.sin(2 * Math.PI * 900 * t) * 0.3 + rnd() * 0.15);
const speech = (t) => (0.5 + 0.5 * Math.max(0, Math.sin(2 * Math.PI * 4 * t))) * voiced(t);           // ~4 syllables a second
const novaWord = (t) => (t < 0.5 ? Math.sin(Math.PI * (t / 0.25 % 1)) : 0) * voiced(t, 0.16);      // "No-va": two syllables, half a second
const buzz = (t) => 0.1 * Math.sin(2 * Math.PI * 100 * t) + 0.03 * Math.sin(2 * Math.PI * 300 * t); // mains hum
const whine = (t) => 0.08 * Math.sin(2 * Math.PI * 1000 * t);                                         // a steady tone in the voice range
const fan = () => 0.06 * rnd();                                                                       // hiss
const clicks = (t) => ((t % 0.25) < 0.004 ? 0.6 * rnd() : 0.001 * rnd());                            // a pen, a desk knock
const knock = (t) => (t < 0.06 ? 0.5 * rnd() : 0.001 * rnd());                                       // one loud thud
const room = () => 0.002 * rnd();
// when (ms after the sound starts) the detector says it is a person, or null
function decide(gen, secs, speaking = false) {
  const d = D.createSpeechDetector({ sampleRate: R });
  blocks(room, 0.5).forEach((f) => d.feed(f));
  let i = 0; for (const f of blocks(gen, secs)) { i++; if (d.feed(f, { speaking }) === "speech") return Math.round((i * B * 1000) / R); }
  return null;
}

test("greeting: 'hi' and friends are small talk with a short natural reply, never a tool turn", () => {
  for (const s of ["hi", "Hi!", "hey", "hey Nova", "hello there", "good morning", "yo", "what's up"]) {
    const it = D.intent(s); assert.strictEqual(it.kind, "greeting", s); assert.ok(it.reply.length < 30 && /[!?]$/.test(it.reply), it.reply);
  }
  assert.strictEqual(D.intent("how are you").kind, "howareyou");
  assert.strictEqual(D.intent("thanks").kind, "thanks"); assert.strictEqual(D.intent("thank you so much").kind, "thanks");
  for (const s of ["hi, make me a cat video", "hey what's trending today", "hello can you write a script about dogs"]) assert.strictEqual(D.intent(s).kind, null, s);
  assert.ok(D.REPLIES.greeting.includes("Hey! What\u2019s up?"));
});

test("farewell: 'bye' gets a goodbye and sleep, no hmm and no wait line first", () => {
  for (const s of ["bye", "bye bye", "goodbye", "bye Nova", "see you later", "good night", "take care", "thanks bye"]) {
    const it = D.intent(s); assert.strictEqual(it.kind, "farewell", s); assert.ok(D.REPLIES.farewell.includes(it.reply));
  }
  for (const s of ["go to sleep", "sign out", "thanks, that's everything I needed", "that's all"]) assert.strictEqual(D.intent(s).kind, "sleep", s);
  for (const s of ["write a story about saying goodbye", "don't go to sleep", "how do I sign out"]) assert.strictEqual(D.intent(s).kind, null, s);
  // in the voice: small talk is answered before any AI turn, and a goodbye goes straight to the goodbye line
  const ht = voice.slice(voice.indexOf("  async function heardText("), voice.indexOf("  // ---- what Nova says, as a queue"));
  assert.ok(ht.indexOf("D.intent(text, my)") < ht.indexOf("window.send(text)"));
  assert.match(ht, /if \(it\.kind === 'sleep' \|\| it\.kind === 'farewell'\) \{ idleAt = Infinity; goQuiet\(\[it\.reply\]\); return; \}/);
  assert.match(voice, /const st = window\.novaSmallTalk;[^\n]*\n\s*if \(st && window\.novaVoiceTurn\) \{ window\.novaSmallTalk = null; return \{ reply: st\.reply, act: \(\) => \{\} \}; \}/); // no AI call for small talk
});

test("filler policy: 'Searching now.' only for a real search, at most one acknowledgement, none for small talk or once she speaks", () => {
  const p = D.createPolicy();
  p.begin(1, "greeting");
  assert.strictEqual(p.onTool(1, "web_search"), null); assert.strictEqual(p.onWait(1, 9000), null);
  p.begin(2, null);
  for (const tool of ["give_job", "consult", "search_trends", "research", "db_query", "recall_chats"]) assert.strictEqual(p.onTool(2, tool), null, tool);
  assert.strictEqual(p.onTool(2, "web_search"), "Searching now.");
  assert.strictEqual(p.onTool(2, "search_live"), null); assert.strictEqual(p.onWait(2, 9000), null); // one a turn
  p.begin(3, null); assert.strictEqual(p.onWait(3, 1000), null); assert.strictEqual(p.onWait(3, D.WAIT_MS), "One moment.");
  p.begin(4, null); p.spoke(4); assert.strictEqual(p.onWait(4, 9000), null); assert.strictEqual(p.onTool(4, "web_search"), null);
  p.begin(5, null); assert.strictEqual(p.onTool(4, "web_search"), null, "an older turn gets nothing");
  for (const l of ["Let me check.", "Searching now.", "Hmm.", "One moment.", "Okay, let me look that up.", "Give me a sec.", "On it!"]) assert.ok(!p.keep(l), l);
  for (const l of ["Let me tell you a story.", "Okay. A cat learns to surf.", "Searching for love is the theme here.", "Hmm, that one is risky because it is long."]) assert.ok(p.keep(l), l);
  assert.doesNotMatch(voice, /FILLERS|maybeFiller|FILL_CHANCE|WAITS|waitLine|LOOKUP/);
});

test("barge-in by speech: talking over her is caught in about a third of a second", () => {
  const t = decide(speech, 2, true); assert.ok(t !== null && t <= 450, "caught at " + t + " ms");
  const s = decide(speech, 2, false); assert.ok(s !== null && s <= 350, "a new turn starts at " + s + " ms");
  const deep = (t) => (0.5 + 0.5 * Math.max(0, Math.sin(2 * Math.PI * 4 * t))) * 0.12 * (Math.sin(2 * Math.PI * 95 * t) * 0.7 + Math.sin(2 * Math.PI * 600 * t) * 0.25 + rnd() * 0.1);
  const high = (t) => (0.5 + 0.5 * Math.max(0, Math.sin(2 * Math.PI * 4 * t))) * 0.12 * (Math.sin(2 * Math.PI * 260 * t) * 0.5 + Math.sin(2 * Math.PI * 2200 * t) * 0.3 + rnd() * 0.2);
  assert.ok(decide(deep, 2, true) !== null, "a deep voice"); assert.ok(decide(high, 2, true) !== null, "a high voice");
  // and in the voice: any moment of her answer (speaking, thinking, or turning words into text) can be interrupted
  assert.match(voice, /const busy = state === 'speaking' \|\| state === 'thinking' \|\| state === 'understanding';/);
  assert.match(voice, /if \(!rec\) \{ if \(voice\) begin\(busy \? 'voice' : null\); return; \}/);
  assert.match(voice, /function interrupt\(\) \{[\s\S]*?turn\+\+; hush\(\);/);
});

test("barge-in by 'Nova': the name said over her stops her (as speech, and through the wake word when its model is on the site)", () => {
  const t = decide(novaWord, 1, true); assert.ok(t !== null && t <= 500, "caught at " + t + " ms");
  const quickNova = (t) => (t < 0.32 ? Math.sin(Math.PI * (t / 0.16 % 1)) : 0) * voiced(t, 0.16); // a fast "Nova", a third of a second
  const q = decide(quickNova, 1, true); assert.ok(q !== null && q <= 400, "a quick Nova caught at " + q + " ms");
  assert.match(voice, /wakeFeed = window\.NovaWake\.detector\(sess, \(\) => \{ if \(!rec && \(state === 'speaking' \|\| state === 'thinking' \|\| state === 'understanding'\)\) begin\('wake'\); \}\);/);
  assert.match(voice, /if \(wakeFeed && busy && !rec\) \{ try \{ wakeFeed\.feed\(D\.to16k\(copy, ctx\.sampleRate\)\); \} catch \{\} \}/);
  const down = D.to16k(new Float32Array(4800).fill(0.5), 48000); assert.strictEqual(down.length, 1600); assert.ok(Math.abs(down[10] - 0.5) < 1e-6);
});

test("buzzing, hiss, a steady tone, clicks and knocks never count as talking, while she speaks or while she listens", () => {
  for (const [name, gen] of [["buzz", buzz], ["whine", whine], ["fan", fan], ["clicks", clicks], ["knock", knock]]) {
    assert.strictEqual(decide(gen, 3, true), null, name + " while she speaks");
    assert.strictEqual(decide(gen, 3, false), null, name + " while she listens");
  }
  // right after a long buzz, a voice is caught at once (the buzz does not raise the bar)
  { const d2 = D.createSpeechDetector({ sampleRate: R }); blocks(room, 0.5).forEach((f) => d2.feed(f)); blocks(buzz, 2.5).forEach((f) => d2.feed(f, { speaking: true }));
    let at = null, k = 0; for (const f of blocks(speech, 1.5)) { k++; if (d2.feed(f, { speaking: true }) === "speech") { at = k; break; } }
    assert.ok(at !== null && at * B / R < 0.5, "voice after a buzz"); }
  // speech over a running fan is still caught
  const d = D.createSpeechDetector({ sampleRate: R });
  const softFan = () => 0.025 * rnd(); // a fan across the room, quieter than a voice near the phone
  blocks(softFan, 3).forEach((f) => d.feed(f));
  let got = null, i = 0; for (const f of blocks((t) => softFan() + speech(t), 2)) { i++; if (d.feed(f) === "speech") { got = i; break; } }
  assert.ok(got !== null, "speech over a fan");
  // in the voice: a recording that is loud but has no voice in it for 1.5 s ends without being sent
  assert.match(voice, /noVoice = Date\.now\(\) - lastVoice > 1500/); assert.match(voice, /if \(\(noVoice && secs < 1\.2\) \|\| voicedMs < MIN_VOICE_MS\) \{ set\('listening'\); return; \}/);
});

// the speech queue from nova-voice.js, run on its own with fake sound
function queue() {
  const body = voice.slice(voice.indexOf("  let sRunId = 0, sThen = null"), voice.indexOf("  // ---- things Nova does"));
  const played = [], live = new Set(); let overlap = 0;
  const fakeCtx = { decodeAudioData: async (b) => b, destination: {}, createBufferSource: () => { const s = { connect() {}, stop() { live.delete(s); }, start() { if (live.size) overlap++; live.add(s); played.push(s.buffer); setTimeout(() => { if (live.has(s)) { live.delete(s); s.onended && s.onended(); } }, 5); } }; return s; } };
  const fakeFetch = async (u, o) => { await new Promise((r) => setTimeout(r, 2)); return { ok: true, arrayBuffer: async () => JSON.parse(o.body).text }; };
  const env = new Function("SAY_MAX", "err", "set", "fetch", "ctx", "state", "policy",
    `let turn = 1, playing = null, analyser = null; ${body}; return { sayStart, sayPartial, sayFinal, hush: () => { sq = []; if (playing) { const p = playing; playing = null; try { p.onended = null; p.stop(); } catch {} if (p.__done) p.__done(); } }, next: () => ++turn, get turn() { return turn; } };`);
  const q = env(600, () => {}, () => {}, fakeFetch, fakeCtx, "thinking", { keep: () => true, spoke() {} });
  return { q, played, overlap: () => overlap };
}

test("stale replies: once a new turn starts, late text and late audio of the old one are dropped", async () => {
  const { q, played, overlap } = queue();
  q.sayStart(1, null);
  q.sayPartial({ round: 1, text: "Old answer one. Old answer two." });
  await new Promise((r) => setTimeout(r, 4)); // it has started talking
  q.next(); q.hush();                          // you talked over her: turn 2
  q.sayFinal("Old answer one. Old answer two. Old answer three."); // the old reply finishes arriving
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(!played.includes("Old answer two.") && !played.includes("Old answer three."), JSON.stringify(played));
  q.sayStart(2, null); q.sayFinal("New answer.");
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(played[played.length - 1], "New answer."); assert.strictEqual(overlap(), 0);
  // in the voice: every reply handler is tied to its own turn
  assert.match(voice, /const onPartial = \(p\) => \{ if \(my === turn && /);
  assert.match(voice, /if \(my !== turn \|\| run !== sRunId\) break; \/\/ a newer turn: this late audio is dropped/);
});

test("multiple interruptions: each one cancels the last, and two replies never play at once", async () => {
  const { q, played, overlap } = queue();
  for (let t = 1; t <= 4; t++) {
    if (t > 1) { q.next(); q.hush(); }
    q.sayStart(t, null); q.sayFinal(`Turn ${t} line a. Turn ${t} line b. Turn ${t} line c.`);
    await new Promise((r) => setTimeout(r, 6));
  }
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(overlap(), 0, "never two sounds at once");
  assert.ok(played.filter((x) => /^Turn [123] line c/.test(x)).length === 0, JSON.stringify(played));
  assert.deepStrictEqual(played.filter((x) => /^Turn 4/.test(x)), ["Turn 4 line a.", "Turn 4 line b.", "Turn 4 line c."]);
  const turns = D.createTurns(); const a = turns.next(), b = turns.next();
  assert.ok(!turns.isCurrent(a) && turns.isCurrent(b));
});

test("states: one controller, only sensible moves", () => {
  const seen = []; const c = D.createController((s) => seen.push(s));
  for (const s of ["listening", "understanding", "processing", "speaking", "interrupted", "understanding", "processing", "speaking", "listening", "idle"]) assert.ok(c.to(s), s);
  assert.ok(!c.to("speaking"), "idle cannot jump to speaking");
  assert.ok(!c.to("interrupted"));
  assert.throws(() => c.to("dancing"));
  assert.deepStrictEqual(D.STATES, ["idle", "listening", "understanding", "processing", "speaking", "interrupted", "error"]);
  assert.doesNotMatch(voice, /nova-status/, "no status pill in the message box");
});

test("latency: the detector costs well under a millisecond a block, and the small-talk path makes no network call", () => {
  const d = D.createSpeechDetector({ sampleRate: R }); const bs = blocks(speech, 5);
  const t0 = process.hrtime.bigint(); for (const f of bs) d.feed(f, { speaking: true }); const per = Number(process.hrtime.bigint() - t0) / 1e6 / bs.length;
  assert.ok(per < 0.5, per.toFixed(3) + " ms a block (a block is 43 ms of sound)");
  const t1 = process.hrtime.bigint(); for (let i = 0; i < 1000; i++) D.intent("hey nova"); const it = Number(process.hrtime.bigint() - t1) / 1e6 / 1000;
  assert.ok(it < 0.2, it.toFixed(4) + " ms an intent");
});

test("rustling, crumpling paper, typing and footsteps never count as talking; only a pitched voice does", () => {
  let lp = 0, lp2 = 0; const env = []; for (let i = 0; i < 400; i++) env.push((rnd() + 1) / 2);
  const shape = (t, rate) => { const k = t * rate, i = Math.floor(k); const a = env[i % 400], b = env[(i + 1) % 400]; return Math.pow(a + (b - a) * (k - i), 2); };
  const rustle = (t) => { lp += 0.25 * (rnd() - lp); return shape(t, 6) * lp; };              // cloth, a bag: noise in bursts, like syllables
  const crumple = (t) => { lp2 += 0.6 * (rnd() - lp2); return shape(t, 12) * 0.3 * lp2; };
  const typing = (t) => ((t % 0.13) < 0.008 ? 0.4 * rnd() : 0.002 * rnd());
  const steps = (t) => ((t % 0.5) < 0.05 ? 0.3 * Math.sin(2 * Math.PI * 90 * t) * Math.exp(-((t % 0.5) * 60)) + 0.05 * rnd() : 0.002 * rnd());
  for (const [name, gen] of [["rustle", rustle], ["crumple", crumple], ["typing", typing], ["steps", steps]]) {
    assert.strictEqual(decide(gen, 3, false), null, name + " while she listens");
    assert.strictEqual(decide(gen, 3, true), null, name + " while she speaks");
  }
  // the pitch check itself: a voice lines up with itself one pitch later, rustling does not
  const one = (gen) => { const f = blocks(gen, 0.2)[2]; return D.frameStats(f, R).tone; };
  assert.ok(one(speech) > 0.8, "voice " + one(speech)); assert.ok(one(rustle) < 0.4, "rustle " + one(rustle));
  // a recording with too little real voice in it is never sent to be heard, so nothing is said back
  assert.match(voice, /const MIN_VOICE_MS = 300;/);
  assert.match(voice, /if \(voicedNow\) \{ lastVoice = Date\.now\(\); voicedMs \+= ms; \}/);
  assert.match(voice, /\|\| voicedMs < MIN_VOICE_MS\) \{ set\('listening'\); return; \} heard\(r\); \}/);
});

test("server: sound tags and sound-only transcripts count as nothing said", () => {
  const { heardWords } = require("../lib/nova-voice.js");
  for (const t of ["(rustling)", "[music]", "*cough*", "Rustling.", "Background noise.", "...", "(footsteps) (wind)", "♪"]) assert.strictEqual(heardWords(t), "", t);
  assert.strictEqual(heardWords("(footsteps) Make a video about cats"), "Make a video about cats");
  assert.strictEqual(heardWords("Thank you."), "Thank you.");
  assert.strictEqual(heardWords("こんにちは"), "");
});
