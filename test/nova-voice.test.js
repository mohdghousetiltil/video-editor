// Nova Voice: hear and say through OpenRouter, the spending limit, guests, and what reads well aloud. A fake OpenRouter: no cost.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const { createVoiceRoutes, speakable, wavSeconds, MODEL_HEAR, MODEL_SAY } = require("../lib/nova-voice");

const wavOf = (secs, rate = 16000) => { const n = Math.round(secs * rate), b = Buffer.alloc(44 + n * 2); b.write("RIFF", 0); b.write("WAVE", 8); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); return b; };
function harness({ guest = false, room = null, orOk = true } = {}) {
  const calls = [], logged = [], out = {};
  const res = { writeHead: (s, h) => { out.status = s; out.headers = h; }, end: (b) => { out.body = b; } };
  const handle = createVoiceRoutes({
    API: "https://or", orHeaders: () => ({}),
    orFetch: async (url, o) => { calls.push({ url, body: JSON.parse(o.body) }); return { ok: orOk, status: orOk ? 200 : 500, json: async () => (orOk ? { text: "make a skincare ad (laughs)", usage: { cost: 0.0004 } } : { error: { message: "down" } }) }; },
    tts: async (o) => { calls.push({ tts: o }); return Buffer.from("mp3"); },
    spend: { room: async () => room, log: (...a) => logged.push(a) },
    send: (r, status, body) => { out.status = status; out.json = body; },
    readBody: async () => out.req, isGuest: () => guest });
  return { calls, logged, out, run: async (path, body) => { out.req = body; const hit = await handle({ method: "POST" }, res, new URL("http://x" + path)); return { hit, ...out }; } };
}

test("hear: WAV goes to Scribe v2 through OpenRouter, the text comes back without sound tags, the cost is logged", async () => {
  const h = harness(), r = await h.run("/api/core/voice/hear", { audio: wavOf(2).toString("base64") });
  assert.equal(r.status, 200); assert.equal(r.json.text, "make a skincare ad");
  assert.equal(h.calls[0].url, "https://or/audio/transcriptions"); assert.equal(h.calls[0].body.model, MODEL_HEAR); assert.equal(h.calls[0].body.input_audio.format, "wav");
  assert.deepEqual(h.logged[0], ["Nova voice", 0.0004, MODEL_HEAR]);
  assert.equal((await harness().run("/api/core/voice/hear", { audio: wavOf(0.1).toString("base64") })).json.text, ""); // a click is not speech, and costs nothing
  assert.equal((await harness().run("/api/core/voice/hear", { audio: wavOf(80).toString("base64") })).status, 413);
});

test("say: Eleven Flash v2.5, one voice, markdown and links stripped, mp3 back", async () => {
  const h = harness(), r = await h.run("/api/core/voice/say", { text: "**Done.** See [the ad](https://x.y/z) 🎬" });
  assert.equal(r.status, 200); assert.equal(r.headers["Content-Type"], "audio/mpeg");
  assert.equal(h.calls[0].tts.model, MODEL_SAY); assert.equal(h.calls[0].tts.voice, "matilda"); assert.equal(h.calls[0].tts.text, "Done. See the ad");
});

test("guards: guests, a used-up spending limit and other paths", async () => {
  assert.equal((await harness({ guest: true }).run("/api/core/voice/say", { text: "hi" })).status, 403);
  const capped = harness({ room: { usd: 0.01, name: "daily video limit" } }), r = await capped.run("/api/core/voice/hear", { audio: wavOf(2).toString("base64") });
  assert.equal(r.status, 402); assert.match(r.json.error, /daily video limit/); assert.equal(capped.calls.length, 0); // nothing paid
  assert.equal((await harness().run("/api/core/other", {})).hit, false);
  assert.equal((await harness({ orOk: false }).run("/api/core/voice/hear", { audio: wavOf(2).toString("base64") })).status, 502);
});

test("helpers: speakable text and WAV length", () => {
  assert.equal(speakable("```js\nx\n```Hello https://a.b now"), "Hello a link now");
  assert.ok(speakable("a ".repeat(500)).length <= 420);
  assert.equal(Math.round(wavSeconds(wavOf(3)) * 10) / 10, 3);
  assert.equal(wavSeconds(Buffer.from("nope")), 0);
});

test("the chat page loads the voice controller and sends spoken turns as voice", () => {
  const page = fs.readFileSync("public/scripts.html", "utf8"), js = fs.readFileSync("public/nova-voice.js", "utf8");
  assert.match(page, /<script src="\/nova-voice\.js"><\/script>/);
  assert.match(page, /voice:window\.novaVoiceTurn===true\|\|undefined/);
  assert.match(page, /window\.novaLastReply=/);
  assert.match(js, /echoCancellation: true/); assert.match(js, /turn\+\+; hush\(\)/); // talking over Nova stops it and drops late sentences
  assert.match(js, /document\.hidden && state !== 'off'\) \{ wakeOff\(\); stop\(\)/); // never listens in the background
  assert.doesNotMatch(js, /@keyframes|animation:/); // no idle motion on the button
});

test("wake word: off until the server has both a Picovoice key and keyword, owner only", async () => {
  const mk = (env, guest = false) => { const out = {}; const h = createVoiceRoutes({ send: (r, s, b) => { out.s = s; out.b = b; }, isGuest: () => guest, env, spend: {}, readBody: async () => ({}) });
    return h({ method: "GET" }, {}, new URL("http://x/api/core/voice/wake")).then(() => out); };
  assert.deepEqual((await mk({})).b, { off: true });
  assert.deepEqual((await mk({ PICOVOICE_ACCESS_KEY: "k" })).b, { off: true });
  assert.deepEqual((await mk({ PICOVOICE_ACCESS_KEY: " k ", PICOVOICE_KEYWORD: "AA\nBB" })).b, { key: "k", keyword: "AABB" });
  assert.equal((await mk({ PICOVOICE_ACCESS_KEY: "k", PICOVOICE_KEYWORD: "x" }, true)).s, 403);
  const js = fs.readFileSync("public/nova-voice.js", "utf8");
  assert.match(js, /porcupine-web@4\.0\.1/); assert.match(js, /state === 'standby'\) \{ wakeOff\(\); start\(\)/);
});

test("Nova page: what CORE learnt sits behind the i icon, not in the chat; the header stays on screen", () => {
  const page = fs.readFileSync("public/scripts.html", "utf8");
  assert.doesNotMatch(page, /\$\('chat'\)\.innerHTML=\(MORNING/);
  assert.match(page, /id="moInfo"/);
  assert.match(page, /body \.wrap>\.pagehead\{position:sticky/);
});

test("the orb is the only voice control: no mic button, red off and purple on, flick to glide", () => {
  const js = fs.readFileSync("public/nova-voice.js", "utf8");
  assert.doesNotMatch(js, /send\.parentNode\.insertBefore\(btn/);
  assert.match(js, /const RED = \[1, 0\.30, 0\.39\], PURPLE/);
  assert.match(js, /if \(voiceOn\(\)\) \{ wakeOff\(\); stop\(\); \} else \{ wakeOff\(\); start\(\); \}/);
  assert.match(js, /if \(sp > 120\) \{ gliding = true/);
});
