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

test("one conversation: an instant hmm, and the reply spoken the moment it arrives", () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(v, /FILLERS = \['Hmm\.'/);
  assert.match(v, /const hmm = filler\(my\)/);            // played as soon as you stop talking
  assert.match(v, /window\.novaOnReply = \(reply\)/);      // the chat hands over the reply
  assert.match(v, /sayStart\(my, hmm\)/);                 // spoken after the hmm, not after the typing
  assert.match(v, /window\.novaOnPartial = /);              // and while it is still being written
  assert.match(page, /msgs\.push\(m\); save\(\); render\(true\);\n\s*if\(typeof window\.novaOnReply==='function'\) window\.novaOnReply/);
  assert.match(page, /pendClear\(\); if\(typeof window\.novaOnReply==='function'\) window\.novaOnReply\(''\)/);
});

test("turning voice on, Nova says hello first", () => {
  const v = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(v, /Hey runner, this is Nova\. What shall we play with today\?/);
  assert.match(v, /set\('listening'\);\n\s*greet\(\);/);
});

test("streaming: whole sentences are spoken as they are written, nothing twice", async () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  // the queue logic, run on its own with fake sound
  const body = v.slice(v.indexOf("  let sThen = null"), v.indexOf("  // ---- things Nova does"));
  const played = [];
  const env = new Function("SAY_MAX", "err", "set", "fetch", "ctx", "state", "getTurn", `let turn = 1, playing = null, analyser = null; ${body}; return { sayStart, sayPartial, sayFinal, get turn() { return turn; } };`);
  const fakeCtx = { decodeAudioData: async (b) => b, createBufferSource: () => { const s = { connect() {}, start() { played.push(s.buffer); setTimeout(() => s.onended(), 1); } }; return s; }, destination: {} };
  const fakeFetch = async (u, o) => ({ ok: true, arrayBuffer: async () => JSON.parse(o.body).text });
  const q = env(600, () => {}, () => {}, fakeFetch, fakeCtx, "thinking");
  q.sayStart(1, null);
  q.sayPartial({ round: 1, text: "Post a short reel tonight. Keep it un" });
  q.sayPartial({ round: 1, text: "Post a short reel tonight. Keep it under twenty seconds. The hook goes" });
  q.sayFinal("Post a short reel tonight. Keep it under twenty seconds. The hook goes first.");
  await new Promise((r) => setTimeout(r, 50));
  assert.deepStrictEqual(played, ["Post a short reel tonight.", "Keep it under twenty seconds.", "The hook goes first."]);
  assert.match(page, /window\.novaOnPartial\(p\.say\)/);
});

test("server: a spoken turn streams Nova's own reply, never her agents'", () => {
  const path = require("path");
  const srv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const team = fs.readFileSync(path.join(__dirname, "..", "lib", "core-team.js"), "utf8");
  assert.match(srv, /b\.voice === true && track \? \(t\) => \{ track\.say = \{ round: rd, text: t \}; \}/);
  assert.match(srv, /chat\.quiet = /);
  assert.equal((team.match(/chat: chat\.quiet \|\| chat/g) || []).length, 2);
  assert.match(srv, /\.\.\.\(p && p\.say \? \{ say: p\.say \} : \{\}\)/);
});

test("server: the stream reader rebuilds text, tool calls and cost", async () => {
  const path = require("path");
  const srv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const code = srv.slice(srv.indexOf("async function streamedCall"), srv.indexOf("const prices = createPrices"));
  const logged = [];
  const streamedCall = new Function("logSpend", "cleanScript", "TextDecoder", code + "; return streamedCall;")((...a) => logged.push(a), (t) => t, TextDecoder);
  const sse = (objs) => ({ body: (async function* () { for (const o of objs) yield Buffer.from("data: " + JSON.stringify(o) + "\n\n"); yield Buffer.from("data: [DONE]\n\n"); })() });
  const seen = [];
  const a = await streamedCall(sse([{ choices: [{ delta: { content: "Hi " } }] }, { choices: [{ delta: { content: "there." } }] }, { choices: [{ delta: {} }], usage: { cost: 0.001 } }]), "m", (t) => seen.push(t));
  assert.equal(a.message.content, "Hi there."); assert.deepStrictEqual(seen, ["Hi ", "Hi there."]); assert.equal(a.cost, 0.001);
  const b = await streamedCall(sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "my_", arguments: "{\"a\"" } }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "spend", arguments: ":1}" } }] } }] }]), "m", () => {});
  assert.deepStrictEqual(b.message.tool_calls, [{ id: "c1", type: "function", function: { name: "my_spend", arguments: "{\"a\":1}" } }]);
});

test("Nova opens the camera and pages when asked, and leaves questions alone", () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const body = v.slice(v.indexOf("  const PAGES = ["), v.indexOf("  function camera("));
  const w = {}; const cmd = new Function("window", body + "; return window.novaCommand;")(w);
  assert.equal(cmd("Open the camera").reply, "Opening the camera.");
  assert.match(cmd("Hey Nova, swap my face with Mia").reply, /tap Send/);
  assert.equal(cmd("Take me to History").reply, "Opening History.");
  assert.equal(cmd("go to the UGC studio page").reply, "Opening UGC Studio.");
  assert.equal(cmd("How do I open the camera settings?"), null);
  assert.equal(cmd("What is in my history?"), null);
  assert.equal(cmd("open youtube"), null);
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(page, /window\.novaAfterSpeech\(cmd\.act\)/);
  const cam = fs.readFileSync(path.join(__dirname, "..", "public", "core-camera.js"), "utf8");
  assert.match(cam, /window\.novaCamera = \{ open\(said\)/);
});
