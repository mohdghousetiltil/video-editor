// Nova Voice: hear and say through OpenRouter, the spending limit, guests, and what reads well aloud. A fake OpenRouter: no cost.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const { createVoiceRoutes, speakable, wavSeconds, MODEL_HEAR, MODEL_SAY } = require("../lib/nova-voice");

const wavOf = (secs, rate = 16000) => { const n = Math.round(secs * rate), b = Buffer.alloc(44 + n * 2); b.write("RIFF", 0); b.write("WAVE", 8); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); return b; };
function harness({ guest = false, room = null, orOk = true, heard = "make a skincare ad (laughs)" } = {}) {
  const calls = [], logged = [], out = {};
  const res = { writeHead: (s, h) => { out.status = s; out.headers = h; }, end: (b) => { out.body = b; } };
  const handle = createVoiceRoutes({
    API: "https://or", orHeaders: () => ({}),
    orFetch: async (url, o) => { calls.push({ url, body: JSON.parse(o.body) }); return { ok: orOk, status: orOk ? 200 : 500, json: async () => (orOk ? { text: heard, usage: { cost: 0.0004 } } : { error: { message: "down" } }) }; },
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
  assert.equal(speakable("```js\nx\n```Hello https://a.b now"), "Hello now"); // links are never read aloud
  assert.ok(speakable("a ".repeat(500)).length <= 420);
  assert.equal(Math.round(wavSeconds(wavOf(3)) * 10) / 10, 3);
  assert.equal(wavSeconds(Buffer.from("nope")), 0);
});

test("the chat page loads the voice controller and sends spoken turns as voice", () => {
  const page = fs.readFileSync("public/scripts.html", "utf8"), js = fs.readFileSync("public/nova-voice.js", "utf8");
  assert.match(page, /<script src="\/nova-voice\.js"><\/script>/);
  assert.match(page, /voice:window\.novaVoiceTurn===true\|\|undefined/);
  assert.match(page, /window\.novaLastReply=/);
  assert.match(js, /echoCancellation: \{ ideal: true \}/); assert.match(js, /turn\+\+; hush\(\)/); // talking over Nova stops it and drops late sentences
  assert.match(js, /document\.hidden\) \{ wakeOff\(\); stop\(\)/); // never listens in the background
  assert.deepStrictEqual(js.match(/@keyframes \w+/g), ['@keyframes novaBlob', '@keyframes novaGlow', '@keyframes novaDraw', '@keyframes novaShrink']); // only the ring while she turns on or off, and the liquid ball the user asked for when centred on an empty chat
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
  assert.match(page, /function moIcon\(\)\{ return;/, "no info button in the header");
  assert.match(page, /body \.wrap>\.pagehead\{position:sticky/);
});

test("the orb is the only voice control: no mic button, red off and purple on, flick to glide", () => {
  const js = fs.readFileSync("public/nova-voice.js", "utf8");
  assert.doesNotMatch(js, /send\.parentNode\.insertBefore\(btn/);
  assert.match(js, /const RED = \[1, 0\.30, 0\.39\], PURPLE/);
  assert.match(js, /if \(voiceOn\(\)\) \{ wakeOff\(\); stop\(\); ringOut\(\); \} else \{ wakeOff\(\); ringStart\(\); \}/);
  assert.match(js, /if \(sp > 120\) \{ gliding = true/);
});

test("one conversation: no filler, and the reply spoken the moment it arrives", () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.doesNotMatch(v, /FILLERS|maybeFiller|FILL_CHANCE|Math\.random\(\) >/); // no random hmm, ever
  assert.match(v, /const onReply = \(reply\) =>/);         // the chat hands over the reply
  assert.match(v, /window\.novaOnPartial = onPartial; window\.novaOnReply = onReply;/);
  assert.match(v, /    sayStart\(my\);\n/);                  // spoken as it comes, not after the typing
  assert.match(page, /msgs\.push\(m\); save\(\); render\(true\);\n\s*if\(typeof window\.novaOnReply==='function'\) window\.novaOnReply/);
  assert.match(page, /pendClear\(\); if\(typeof window\.novaOnReply==='function'\) window\.novaOnReply\(''\)/);
});

test("turning voice on, Nova says hello first", () => {
  const v = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(v, /Hi, it's Nova\. What are we making today\?/);
  assert.match(v, /set\('listening'\);\n\s*greet\(\);/);
});

test("streaming: whole sentences are spoken as they are written, nothing twice", async () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  // the queue logic, run on its own with fake sound
  const body = v.slice(v.indexOf("  let sRunId = 0, sThen = null"), v.indexOf("  // ---- things Nova does"));
  const played = [];
  const policy = { keep: (l) => !/^let me check/i.test(l), spoke() {} };
  const env = new Function("SAY_MAX", "err", "set", "fetch", "ctx", "state", "policy", `let turn = 1, playing = null, analyser = null; ${body}; return { sayStart, sayPartial, sayFinal, get turn() { return turn; } };`);
  const fakeCtx = { decodeAudioData: async (b) => b, createBufferSource: () => { const s = { connect() {}, stop() {}, start() { played.push(s.buffer); setTimeout(() => s.onended(), 1); } }; return s; }, destination: {} };
  const fakeFetch = async (u, o) => ({ ok: true, arrayBuffer: async () => JSON.parse(o.body).text });
  const q = env(600, () => {}, () => {}, fakeFetch, fakeCtx, "thinking", policy);
  q.sayStart(1, null);
  q.sayPartial({ round: 1, text: "Let me check. Post a short reel tonight. Keep it un" });
  q.sayPartial({ round: 1, text: "Let me check. Post a short reel tonight. Keep it under twenty seconds. The hook goes" });
  q.sayFinal("Let me check. Post a short reel tonight. Keep it under twenty seconds. The hook goes first.");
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
  assert.match(cam, /window\.novaCamera = \{\s*open\(said\)/);
});

test("Nova's commands work on meaning: many ways of asking, and questions or 'turn off' are left to her", () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const body = v.slice(v.indexOf("  const PAGES = ["), v.indexOf("  function camera("));
  const cmd = new Function("window", "camera", "page", body + "; return window.novaCommand;")({}, () => {}, () => {});
  for (const s of ["turn on the camera", "can you switch on the camera", "camera please", "fire up the camera", "Can I film myself?", "I wanna shoot a video of myself", "okay nova open my camera"])
    assert.equal(cmd(s) && cmd(s).reply, "Opening the camera.", s);
  for (const s of ["face swap", "Put Mia in my video", "make me look like Mia", "turn me into Emma", "I want to be Mia"])
    assert.match(cmd(s).reply, /tap Send/, s);
  for (const [s, r] of [["history", "Opening History."], ["pull up settings", "Opening Settings."], ["switch to the clipper", "Opening the Clipper."], ["let me see my personas", "Opening Personas."], ["let me see my influencers", "Opening Personas."], ["take me back to story", "Opening Story mode."]])
    assert.equal(cmd(s).reply, r, s);
  for (const s of ["turn off the camera", "close the camera", "don't open the camera", "write a story about a dragon", "What does the camera do?", "Why is my history empty", "create a script for my history channel", "tell me about the clipper", "thanks"])
    assert.equal(cmd(s), null, s);
});

test("Nova's own reply can open the camera or a page with a hidden tag, which is never shown or spoken", () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const body = v.slice(v.indexOf("  const PAGES = ["), v.indexOf("  function page(url)"));
  const did = [];
  const w = {}; new Function("window", "stop", "state", body.replace("function camera(said) {", "function camera(said) { window.__did.push('camera'); return;") + "; window.__page = (u) => window.__did.push(u);")(w, () => {}, "off");
  w.__did = did;
  const a = w.novaTagged("Sure, opening the camera. [[open:camera]]", "get the cam going");
  assert.equal(a.text, "Sure, opening the camera."); a.act(); assert.deepEqual(did, ["camera"]);
  assert.equal(w.novaTagged("Here you go. [[open:/history]]").act !== null, true);
  assert.equal(w.novaTagged("Nope [[open:https://evil.example]]").act, null); // only the app's own pages
  assert.equal(w.novaTagged("Just text").act, null);
  const clean = new Function(v.slice(v.indexOf("  const clean = "), v.indexOf("\n", v.indexOf("  const clean = "))) + "; return clean;")();
  assert.equal(clean("Opening it now. [[open:/settings]]"), "Opening it now.");
  assert.equal(clean("Opening it now. [[op"), "Opening it now."); // half-written tag while streaming
  const team = fs.readFileSync(path.join(__dirname, "..", "lib", "core-team.js"), "utf8");
  assert.match(team, /\[\[open:camera\]\]/);
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(page, /window\.novaTagged\(m\.content,text\)/);
});

test("Nova speaks a little slower, and still speaks if slowing fails", async () => {
  const { slower, PACE } = require("../lib/nova-voice");
  assert.equal(PACE, 0.9);
  const junk = Buffer.from("x".repeat(500));
  assert.equal(await slower(junk, { ffmpeg: "no-such-ffmpeg" }), junk);
  assert.equal(await slower(junk), junk);
});

test("Nova says hello only in a new chat, cleans up the microphone, and says one true acknowledgement at most", () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  // hello once per chat
  const g = v.slice(v.indexOf("  const HELLOS = ["), v.indexOf("  // ---- the one acknowledgement a turn may have"));
  const store = {}, said = [];
  const w = { chatId: () => "chat-1" };
  const greet = new Function("window", "localStorage", "speak", "turn", g + "; return greet;")(w,
    { getItem: (k) => store[k] ?? null, setItem: (k, x) => { store[k] = String(x); } }, (t) => said.push(t), 1);
  greet(); assert.match(said[0], /Hi, it's Nova/);
  for (let i = 0; i < 30; i++) greet();
  assert.ok(said.slice(1).every((t) => /all ears|listening|Go ahead/.test(t)), "no second hello in the same chat");
  assert.ok(said.length < 31, "sometimes she just listens");
  w.chatId = () => "chat-2"; const before = said.length; greet(); assert.match(said[before], /Nova here|Hello again|it's Nova/);
  // the device's voice cleanup and the speech band
  assert.match(v, /noiseSuppression: \{ ideal: true \}/); assert.match(v, /voiceIsolation/); assert.match(v, /highpass/); assert.match(v, /applyConstraints/);
  // one acknowledgement a turn, decided by the dialogue policy: after a long wait, or when a real search runs
  assert.match(v, /setTimeout\(\(\) => ack\(my, policy\.onWait\(my, D\.WAIT_MS\)\), D\.WAIT_MS\)/);
  assert.match(v, /const line = policy\.onTool\(my, e\.tool\)/);
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(page, /window\.novaOnWork\(p\.events\)/);
});

test("a shared social video: Nova watches it, judges it, and a remake is cast from the influencer card (never a swap into the original)", async () => {
  const path = require("path");
  const tools = require("../lib/agent-tools");
  const def = tools.TOOLS.find((t) => t.function.name === "watch_link_video");
  assert.ok(def, "the watch tool exists");
  const inf = tools.TOOLS.find((t) => t.function.name === "my_influencers");
  assert.ok(inf.function.parameters.properties.remake);
  // a link that is not public is refused before anything is fetched or paid for
  const run = tools.runTool || tools.run || tools.callTool;
  if (typeof run === "function") {
    const r = await run("watch_link_video", { link: "http://127.0.0.1/x.mp4" }, { visionWatch: async () => "x" });
    assert.match(String(r && r.error), /public web link/);
  }
  const team = fs.readFileSync(path.join(__dirname, "..", "lib", "core-team.js"), "utf8");
  assert.match(team, /SHARED VIDEOS:/); assert.match(team, /If they ever say a video is NOT theirs, never swap into it/);
  const srv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(srv, /const visionWatch = async/); assert.match(srv, /visionReview, visionWatch,/);
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(page, /data-remake/); assert.match(page, /data-rmcam/); assert.match(page, /window\.novaCamera\.open\(who\)/);
  assert.match(page, /Make a similar video of '\+b\.dataset\.rmgen\+' from scratch/);
});

test("the owner's own shared video: a third option swaps the influencer straight into it, after an ownership consent", () => {
  const path = require("path");
  const tools = require("../lib/agent-tools");
  const p = tools.TOOLS.find((t) => t.function.name === "my_influencers").function.parameters.properties;
  assert.ok(p.own_video && p.video_link);
  const team = fs.readFileSync(path.join(__dirname, "..", "lib", "core-team.js"), "utf8");
  assert.match(team, /own_video true/); assert.match(team, /Do not ask whether the video is theirs/);
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(page, /data-own="1"/); assert.match(page, /Swap into my video/); assert.match(page, /\/api\/swap\/link\?whole=1/);
  const cam = fs.readFileSync(path.join(__dirname, "..", "public", "core-camera.js"), "utf8");
  assert.match(cam, /async openVideo\(file, said\)/); assert.match(cam, /This is my own video and I am the person in it/);
  const sw = fs.readFileSync(path.join(__dirname, "..", "routes", "faceswap.js"), "utf8");
  assert.match(sw, /const whole = url\.pathname === "\/api\/swap\/link"/); assert.match(sw, /Math\.min\(whole \? 60 : 15/);
});

test("the camera has no face mask: no mesh button, and the camera AI is told to draw nothing on the face (tracking still works)", () => {
  const cam = fs.readFileSync(require.resolve("../public/core-camera.js"), "utf8");
  assert.ok(!cam.includes("data-mesh") && !cam.includes("meshBtn"), "no mesh button");
  assert.match(cam, /ai\.setMesh\(false\);/);
  assert.match(fs.readFileSync(require.resolve("../public/camera-ai.js"), "utf8"), /if \(fresh && S\.mesh !== false\)/, "the mesh is only drawn when asked");
});

test("the camera starts fast once allowed: picture first, microphone in parallel, a start on touch, and recording waits for the mic", () => {
  const path = require("path");
  const cam = fs.readFileSync(path.join(__dirname, "..", "public", "core-camera.js"), "utf8");
  assert.match(cam, /split \? \{ video: VIDEO\(\) \} : \{ video: VIDEO\(\), audio: true \}/); // one combined question until allowed
  assert.match(cam, /getUserMedia\(\{ audio: true \}\)\.catch\(\(\) => null\)/);
  assert.match(cam, /s\.addTrack\(t\)/);
  assert.match(cam, /async function record\(\) \{\n    if \(micWait\)/);
  assert.match(cam, /btn\.addEventListener\('pointerdown', \(\) => \{[^}]*earlyCam\(\);[^}]*\}\)/); // still started on touch
  assert.match(cam, /data-flip aria-label="Switch camera" title="Switch camera"><svg viewBox="0 0 24 24"[^>]*><path d="M11 19H4/);
});

test("Settings: the monthly spend has a refresh button that only re-reads the figures", () => {
  const path = require("path");
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "settings.html"), "utf8");
  assert.match(page, /id="spendRefresh" aria-label="Refresh this month's spend"/);
  assert.match(page, /function paintSpend\(fresh\) \{ return fetch\('\/api\/spend' \+ \(fresh \? '\?fresh=1' : ''\)/);
  const handler = page.slice(page.indexOf("$('spendRefresh').onclick"), page.indexOf("$('spendRefresh').onclick") + 500);
  assert.doesNotMatch(handler, /method:\s*'(POST|DELETE|PUT)'/); // nothing is reset or deleted
});

test("the Nova orb goes behind the More menu while it is open", () => {
  const path = require("path");
  const nv = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "public", "app.css"), "utf8");
  const orbOpen = +nv.match(/body\.radial-open \.nova-orb\{z-index:(\d+)\}/)[1], scrim = +css.match(/\.radial-scrim\{[^}]*z-index:(\d+)/)[1];
  assert.ok(orbOpen < scrim);
});

test("sound is not left muted: the camera lets go of the mic when paused or hidden, Nova closes her audio engine, and auto face zoom is gone", () => {
  const path = require("path");
  const cam = fs.readFileSync(path.join(__dirname, "..", "public", "core-camera.js"), "utf8");
  assert.match(cam, /stream\.getAudioTracks\(\)\.forEach\(\(t\) => \{ t\.stop\(\); stream\.removeTrack\(t\); \}\)/);
  assert.match(cam, /if \(document\.hidden\) \{ if \(rec\) return; release\(\); if \(stream\) \{ stopStream\(false\); away = true; \} \}/);
  assert.match(cam, /addEventListener\('pagehide'/);
  assert.doesNotMatch(cam, /data-frame|frameBtn/); assert.match(cam, /ai\.setFrame\(false\)/);
  const nv = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /if \(ctx\) \{ const c = ctx; ctx = null; analyser = null; c\.close\(\)/);
  assert.match(nv, /navigator\.audioSession\.type = 'auto'/);
  assert.match(nv, /if \(document\.hidden\) \{ wakeOff\(\); stop\(\); \}/);
});

test("Nova talks like a person: no random hmm, waits through a mid-thought pause, starts on the first clause, and knows where she was cut off", () => {
  const path = require("path");
  const nv = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /END_SIL = 0\.55/); // a shorter pause ends your turn, so she answers sooner
  assert.doesNotMatch(nv, /FILL_CHANCE|lastFill|waitLine/);
  assert.match(nv, /HOLD_MS = 1400/); assert.match(nv, /UNFINISHED\.test\(text\)/);
  const UNF = new Function("return " + nv.match(/UNFINISHED = (\/[^\n]*\/i)/)[1])();
  for (const t of ["So I was thinking, and", "umm", "make it about my", "I want a video about..."]) assert.ok(UNF.test(t), t);
  for (const t of ["Make a video about my cat.", "What is trending today?", "Open the camera"]) assert.ok(!UNF.test(t), t);
  assert.match(nv, /const c = !sChars && !sLead && sTaken === 0 && t\.trim\(\)\.match/);
  assert.match(nv, /window\.novaCut = sHeard\.join\(' '\)/);
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(page, /cut:window\.novaVoiceTurn===true&&cutNow/); assert.match(page, /voice\?100:1200/);
  const srv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(srv, /const VOICE_MANNER = "\\nHOW YOU TALK:/); assert.match(srv, /They talked over you just now/);
});

test("the camera, full screen: the picture fills the screen, X, status and torch on top, tools (timer, grid, hands, filters) down the right edge, filters and shutter row at the bottom, review sheet", () => {
  const path = require("path");
  const cam = fs.readFileSync(path.join(__dirname, "..", "public", "core-camera.js"), "utf8");
  assert.match(cam, /ai\.setFrame\(false\); if \(ai\.setFilter\) ai\.setFilter\(''\);.*? ai\.setMesh\(false\);.*? ai\.setGestures\(pref\('hands'\)\); ai\.setMirror\(facing === 'user'\);/); // never behind a comment again
  for (const k of ["data-hands", "data-timer", "data-grid", "data-torch", "data-up", "data-file", "data-seg", "data-vhint"]) assert.ok(cam.includes(k), k);
  assert.match(cam, /<div class="tools" role="toolbar" aria-label="Camera tools">[\s\S]*?<\/div>\n      <div class="view"><div class="stage" data-stage>/); // tools sit on the picture, not in the bottom deck
  assert.match(cam, /\.cam \.view\{position:absolute;inset:0;background:#000\}/); // edge to edge
  assert.match(cam, /\.cam \.tools\{position:absolute;right:6px;[^}]*flex-direction:column/);
  assert.match(cam, /\.cam \.dock\{position:absolute;left:0;right:0;bottom:0;[^}]*linear-gradient\(transparent,rgba\(0,0,0,\.55\)\)/);
  assert.match(cam, /stroke-dashoffset:calc\(232\.5px \* \(1 - var\(--p\)\)\)/); // the shutter ring fills over the minute
  assert.match(cam, /if \(timerOn\(\)\) countdown\(\); else record\(\);/);
  assert.match(cam, /torchBtn\.hidden = !c\.torch/); // only when this camera has a torch
  assert.match(cam, /window\.novaCamera\.openVideo\(f\)/); // a phone video goes to the same review step
  assert.match(cam, /if \(!d\.open\) \{ d\.showModal\(\); sheetIn\(\); calm\(\); \}/);
  assert.match(cam, /d\.dataset\.view = review \? 'review' : 'live'/);
  assert.match(cam, /@keyframes sheetUp/); assert.match(cam, /prefers-reduced-motion:reduce/);
  assert.equal((cam.match(/infinite/g) || []).length, 1); assert.match(cam, /animation:camSpin \.8s linear infinite/); // the only loop is the chat's loading spinner, none in the camera
});

test("the orb ring: spins while turning on, shrinks into the orb when off, glows softly when on, lights up and wobbles with her voice", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.doesNotMatch(nv, /\.nova-orb\{[^}]*overflow:hidden/); // the ring sits outside the orb
  assert.match(nv, /\.nova-orb\.ring-in\{animation:novaDraw 1\.1s[^']*forwards\}/, "the dot draws the ring once, then rests (no loop)");
  assert.match(nv, /\.nova-orb\.ring-out::before,\.nova-orb\.ring-out::after\{z-index:-1;opacity:1;transition:none;animation:novaShrink/, "turning off, the ring closes onto the orb behind its face: it never crosses it"); assert.match(nv, /\.nova-orb\.ring-out \.nova-dot\{display:none\}/, "no drop when she turns off");
  assert.match(nv, /@property --sw/); assert.match(nv, /@property --dp/); assert.match(nv, /0%\{--dp:0;--sw:0;/, "the drop starts inside the orb"); assert.match(nv, /@keyframes novaShrink\{0%\{transform:scale\(1\);opacity:1\}75%\{transform:scale\(\.86\);opacity:\.7\}100%\{transform:scale\(\.8\);opacity:0\}\}/, "and the ring shrinks into the orb when she turns off"); assert.match(nv, /<i class=\\?"nova-dot\\?"><\/i>/);
  assert.match(nv, /\.nova-dot\{[^']*transform:rotate\(calc\(var\(--sw,0\) \* 1turn\)\)/, "the dot rides the same value as the trail");
  assert.match(nv, /conic-gradient\(#fff 0 calc\(var\(--sw\) \* 100%\),transparent 0\)/, "the drawn line is one solid colour from start to end");
  assert.deepStrictEqual(nv.match(/[^;{]*infinite[^;}]*/g), ["animation:novaBlob 5s ease-in-out infinite,novaGlow 2.5s ease-in-out infinite alternate"], "nothing else loops: only the centred liquid ball");
  assert.match(nv, /\.nova-orb\.on::before\{opacity:calc\(\.55 \+ var\(--rg,0\) \* \.45\)\}/);
  assert.match(nv, /const talk = state === 'speaking' && !still \? shown : 0/);
  assert.match(nv, /try \{ await start\(\); \} finally \{ setTimeout\(\(\) => orb\.classList\.remove\('ring-in'\)/);
  assert.match(nv, /wakeOff\(\); stop\(\); ringOut\(\);/);
});

test("the orb jiggles like water when shaken, stays put, and a tap still turns Nova on or off", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /scale\(calc\(var\(--cz,1\) \* var\(--lv,1\) \* \(1 \+ var\(--wx,0\)\)\),calc\(var\(--cz,1\) \* var\(--lv,1\) \* \(1 \+ var\(--wy,0\)\)\)\)/);
  assert.match(nv, /Math\.exp\(-age \* 4\.2\)/, "a spring that settles");
  assert.match(nv, /if \(age > 1\.3 \|\| a < 0\.004\) \{ wob = null;/, "about a second, then still");
  assert.match(nv, /if \(turns >= 2\) \{ vx = vy = 0; wobble\(/, "a shake does not throw the orb");
  assert.match(nv, /orb\.addEventListener\('click', \(\) => \{ if \(dragged\) \{ dragged = false; return; \}/, "a shake is a drag, so it never toggles; a tap or a still hold does");
});

test("the ring's drop fades in and out with no pop, thins into the 2 px line, and the smoke sloshes with a shake", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /\.nova-orb\.ring-in \.nova-dot\{opacity:min\(1,calc\(var\(--dp,1\) \* 2\.5\)\);transition:none\}/);
  assert.match(nv, /width:5px;height:5px/, "a smaller drop");
  assert.match(nv, /\* \(1 - var\(--sw,0\) \* \.6\)\)/, "5 px thins to 2 px as it circles");
  assert.match(nv, /\.nova-orb\.on\{--sw:1\}/, "it stays on the line while it fades, instead of jumping back to the start");
  assert.match(nv, /uniform vec2 u_slosh;/); assert.match(nv, /drawOrb\(still \? 0 : orbT, col, slosh\)/);
  assert.match(nv, /if \(!wob\) slosh = null;/, "the smoke settles when the jiggle does");
});

test("hear: English is asked for, so a short or noisy clip is not turned into Japanese; any Japanese, Chinese or Korean that still comes back counts as nothing said", async () => {
  const h = harness(); await h.run("/api/core/voice/hear", { audio: wavOf(2).toString("base64") });
  assert.equal(h.calls[0].body.language, "en");
  for (const odd of ["ご視聴ありがとうございました", "谢谢观看", "감사합니다"]) assert.equal((await harness({ heard: odd }).run("/api/core/voice/hear", { audio: wavOf(1).toString("base64") })).json.text, "", odd);
  assert.equal((await harness({ heard: "café au lait, please" }).run("/api/core/voice/hear", { audio: wavOf(1).toString("base64") })).json.text, "café au lait, please", "accented English is kept");
});

test("30 s with nothing said: Nova says one short line that she is going, then switches off (or goes to Hey Nova where it is set up), even if her voice cannot play", () => {
  const v = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(v, /else if \(state === 'listening' && !rec && Date\.now\(\) - idleAt > IDLE\) \{ idleAt = Infinity; goQuiet\(\); return; \}/);
  assert.match(v, /const BYES = \[/);
  assert.match(v, /speak\(lines\[Math\.floor\(Math\.random\(\) \* lines\.length\)\], my\);\s*window\.novaAfterSpeech\(finish\);\s*setTimeout\(finish, 9000\);/);
  assert.match(v, /if \(wakeCfg !== null \|\| onnxOk\) \{ await standby\(\); if \(state === 'standby'\) return; \}\s*wakeOff\(\); stop\(\); ringOut\(\);/);
});

test("when the orb's last place isn't known, it starts in the bottom-right corner just above the message box", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /else \{ const \[, x1, , y1\] = lim\(\); orbMove\(x1, y1\); \}/);
  assert.match(nv, /const lim = \(\) => \{ const y0 = headBottom\(\); return \[8, innerWidth - SIZE - 8, y0, Math\.max\(y0, boxTop\(\) - SIZE - 16\)\]; \};/, "8 px from the right edge, 16 px above the box");
});

test("the orb waits in the centre while the chat is empty, and goes to its corner once the chat has messages", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /const chatEmpty = \(\) => \{ const c = document\.getElementById\('chat'\); return !!c && !c\.querySelector\('\.msg'\); \};/);
  assert.match(nv, /if \(chatEmpty\(\)\) \{ const \[x0, x1, y0, y1\] = lim\(\); orbMove\(\(x0 \+ x1\) \/ 2, \(y0 \+ y1\) \/ 2\); return; \}/);
  assert.match(nv, /const save = \(\) => \{ if \(chatEmpty\(\)\) return;/, "a drag in an empty chat doesn't change its corner");
  assert.match(nv, /new MutationObserver\(\(\) => \{ const now = chatEmpty\(\); if \(now === was\) return;[^\n]*\.observe\(c, \{ childList: true \}\)/);
});

test("when the keyboard lifts the message box, the orb moves up to clear it and settles back when it closes", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const sc = fs.readFileSync(require("path").join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(sc, /box\.style\.zIndex=lift\?'30':''; dispatchEvent\(new Event\('vd0-boxlift'\)\);/);
  assert.match(nv, /addEventListener\('vd0-boxlift', \(\) => glideHome\(\)\);/);
  assert.match(nv, /function glideHome\(\) \{[^\n]*\n    if \(gliding \|\| grab\) return;/);
  assert.match(nv, /getComputedStyle\(ideas\)\.visibility !== 'hidden'/, "faded-out chips don't hold it up");
});

test("'Ask Nova anything' sits under the orb on an empty chat only, and fades away with the keyboard, typing, voice or messages", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /hint\.className = 'nova-hint'; hint\.innerHTML = '<b>Nova<\/b><span> is listening\. Go ahead\.<\/span>';/);
  assert.match(nv, /\.nova-hint b\{font-family:var\(--nova-font,"Playfair Display",Georgia,serif\);font-style:italic;[^}]*color:#fff;-webkit-text-fill-color:#fff;/, "Nova in a white, elegant italic serif");
  assert.match(nv, /\.nova-hint span\{font-family:Jost,var\(--font-body,sans-serif\);font-weight:400;font-size:17px;letter-spacing:\.02em;color:rgba\(230,236,245,\.82\)\}/, "the rest in plain, readable text");
  assert.match(nv, /body\.radial-open \.nova-hint\{z-index:54;opacity:0;visibility:hidden\}/, "never shows through the More menu");
  assert.match(nv, /font-size:19px;line-height:1\.2;/);
  assert.match(nv, /hint\.classList\.toggle\('show', orb\.classList\.contains\('centred'\) && chatEmpty\(\) && !\(c && c\.classList\.contains\('typing'\)\) && !voiceOn\(\)/);
  assert.match(nv, /hint\.style\.top = \(py \+ SIZE \/ 2 \+ SIZE \* CZ\(\) \/ 2 \+ 18\) \+ 'px'/, "just under the orb, and it follows it");
});

test("the orb glides clear when something moves the message box under it, and back down once that is gone", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /new ResizeObserver\(/);
  assert.match(nv, /\[box, document\.querySelector\('\.compose'\), document\.getElementById\('err'\)\]\.forEach/);
});

test("on an empty chat the orb snaps to the exact centre when dropped near it, and there it grows and turns into a slow liquid ball", () => {
  const nv = fs.readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(nv, /const nearCentre = \(\) => \{ const \[x0, x1, y0, y1\] = lim\(\); return chatEmpty\(\) && Math\.hypot\(px - \(x0 \+ x1\) \/ 2, py - \(y0 \+ y1\) \/ 2\) < 120; \};/);
  assert.match(nv, /else \{ save\(\); if \(nearCentre\(\)\) glideHome\(\); \}/);
  assert.match(nv, /orb\.classList\.toggle\('centred', isCentred\(\)\);/);
  assert.match(nv, /const CZ = \(\) => \(matchMedia\('\(max-width:600px\)'\)\.matches \? 1\.45 : 1\.72\)/, "a little smaller on a phone");
  assert.match(nv, /orb\.classList\.toggle\('centred', isCentred\(\)\); sizeTo\(isCentred\(\) \? CZ\(\) : 1\); \}/, "it grows when centred and shrinks when it leaves");
  assert.match(nv, /setTimeout\(\(\) => \{ if \(run === sizeRun\) put\(target\); \}, MS \+ 80\)/, "the grow is smooth but always ends on its size, even on a page the browser is not drawing");
  assert.match(nv, /\.nova-orb\.centred\{animation:novaBlob 5s ease-in-out infinite,novaGlow 2\.5s ease-in-out infinite alternate\}/);
  assert.match(nv, /20%\{border-radius:38% 62% 36% 64%\/64% 38% 62% 36%;rotate:9deg\}/, "a wobble you can see");
  assert.match(nv, /@media \(prefers-reduced-motion:reduce\)\{\.nova-orb\.centred\{animation:none\}\}/);
  assert.match(nv, /transform:scale\(calc\(var\(--cz,1\) \* var\(--lv,1\) \* \(1 \+ var\(--wx,0\)\)\)/, "the voice waves still move it");
  // the centred size is the standard scale property: a transition on a custom property could sit at its start until the orb was touched
  assert.ok(!/scale \.\d+s/.test(nv), "the size is never animated, so it can never stick: big in the centre, normal everywhere else, at once");
  assert.match(nv, /function settleSize\(\) \{ try \{ for \(const an of orb\.getAnimations\(\)\) if \(an\.transitionProperty === 'scale'\) an\.finish\(\); \} catch \{\} \}/);
  assert.match(nv, /setTimeout\(\(\) => \{ orb\.style\.transition = ''; settleSize\(\); \}, 480\)/, "a grow held by a page in the background finishes when the glide ends");
  assert.match(nv, /@property --cz\{syntax:"<number>";inherits:false;initial-value:1\}/); assert.match(nv, /top \.45s cubic-bezier\(\.2,\.8,\.2,1\),box-shadow \.3s ease'/, "it shrinks back as it glides away");
});

test("Nova stays awake on the page she opens, comes back when asked, and sleeps from any page", () => {
  const v = require("fs").readFileSync(require("path").join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const pg = v.slice(v.indexOf("  function page(url) {"), v.indexOf("  function onNovaScreen()"));
  assert.ok(pg.indexOf("__shell.go(url)) return;") < pg.indexOf("if (state !== 'off') stop();"), "inside the app she keeps listening; only leaving the app stops her");
  assert.match(v, /if \(it\.kind === 'sleep' \|\| it\.kind === 'farewell'\) \{ idleAt = Infinity; goQuiet\(\[it\.reply\]\); return; \}/);
  assert.match(v, /if \(it\.kind === 'back'\) \{ const away = !onNovaScreen\(\);.*page\('\/scripts'\)/);
  assert.match(v, /sh\.active\(\) === window/);
  // what the short spoken lines mean
  const intent = (t) => require("../public/nova-dialogue.js").intent(t).kind;
  for (const s of ["Nova go to sleep", "sign out", "thanks that's everything I needed", "okay I'm done"]) assert.strictEqual(intent(s), "sleep", s);
  assert.strictEqual(intent("good night Nova"), "farewell"); // a goodbye: she says it back and sleeps all the same
  for (const s of ["come back", "Nova come back", "take me back", "back to the chat"]) assert.strictEqual(intent(s), "back", s);
  for (const s of ["write a script about a girl who has to sign out", "make a story about coming back home", "don't go to sleep yet", "How do I sign out of my account", "what's the best time to post"]) assert.strictEqual(intent(s), null, s);
});

test("Nova starts a new chat when asked, and reopens an earlier chat she found (by its id) once she has spoken", () => {
  const fs = require("fs"), path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(v, /return \{ reply: 'Starting a new chat\.', act: \(\) => \{ if \(window\.novaNewChat\) window\.novaNewChat\(\); \} \};/);
  assert.match(v, /const ch = \/\\\[\\\[chat:\(\[a-z0-9\]\{6,24\}\)\\\]\\\]\/i/, "only a real chat id");
  assert.ok(v.includes("\\[\\[(?:open|page|chat):"), "the tags are never shown or spoken");
  const s = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(s, /function openPastChat\(id\)\{/);
  assert.match(s, /window\.novaOpenChat=openPastChat;\nwindow\.novaNewChat=\(\)=>\$\('clear'\)\.click\(\);/);
  assert.match(s, /d\.close\(\); openPastChat\(open\.dataset\.open\);/, "the Past chats list uses the same opener");
  const team = fs.readFileSync(path.join(__dirname, "..", "lib", "core-team.js"), "utf8");
  assert.match(team, /EARLIER CHATS: you know the owner's earlier chats through recall_chats/);
  assert.match(team, /end the reply with exactly one tag \[\[chat:CHAT_ID\]\] using the chat_id recall_chats gave/);
});

test("Nova's name: one font for the whole visit on every page, a different one each start; the line under the orb changes once per start", () => {
  const nv = require("fs").readFileSync(require.resolve("../public/nova-voice.js"), "utf8");
  assert.match(nv, /const NOVA_FONTS = \[\['Playfair Display'/);
  assert.match(nv, /sessionStorage\.setItem\('nova-font', String\(i\)\); localStorage\.setItem\('nova-font-last', String\(i\)\);/, "kept for the tab, so every page agrees");
  assert.match(nv, /while \(NOVA_FONTS\.length > 1 && i === last\)/, "never the same as the last start");
  assert.match(nv, /l\.id = 'nova-font'; l\.rel = 'stylesheet'; l\.href = 'https:\/\/fonts\.googleapis\.com\/css2\?family='/, "the script loads the font itself");
  assert.match(nv, /const HINT_LINES = \[' is listening\. Go ahead\.',/);
  assert.match(nv, /sessionStorage\.setItem\('nova-line', String\(i\)\); localStorage\.setItem\('nova-line-last', String\(i\)\);/, "one line per start, kept for the visit");
  assert.ok(!/setInterval\(\(\) => \{ if \(!hint/.test(nv), "it does not keep changing");
});

test("each line under the orb is 5 to 7 words, counting her name", () => {
  const nv = require("fs").readFileSync(require.resolve("../public/nova-voice.js"), "utf8");
  const lines = nv.match(/const HINT_LINES = \[(.*?)\];/)[1].match(/'([^']*)'/g).map((l) => "Nova" + l.slice(1, -1));
  for (const l of lines) { const n = l.trim().split(/\s+/).length; assert.ok(n >= 5 && n <= 7, l + " has " + n + " words"); }
});

test("Nova reacts to what the owner said before she answers, in both her chat and her team mode", () => {
  for (const f of ["../lib/script-agent.js", "../lib/core-team.js"]) {
    const src = require("fs").readFileSync(require.resolve(f), "utf8");
    assert.match(src, /REACT FIRST: every reply, even a one-line one, opens by reacting to what they just said/, f);
    assert.match(src, /never a bare 'Done\.', 'Okay\.' or a dry list as the whole reply/, f);
  }
});

test("camera: the close button is a bare X with no corner, border, ring or highlight", () => {
  const src = require("fs").readFileSync(require.resolve("../public/core-camera.js"), "utf8");
  assert.match(src, /\.cam \.stage::before\{content:none !important\}/);
  assert.match(src, /html body \.cam \[data-x\],html body \.cam \[data-x\]:focus,html body \.cam \[data-x\]:focus-visible,html body \.cam \[data-x\]:active,html body \.cam \[data-x\]:hover\{background:transparent !important;border:0 !important;outline:none !important;box-shadow:none !important;-webkit-backdrop-filter:none !important;backdrop-filter:none !important/, 'a bare X: no ring, circle or highlight, ever');
  assert.match(src, /html body \.cam :focus-visible\{outline:2px solid #fff !important;outline-offset:3px;box-shadow:none !important\}/, "no cyan focus ring round the X");
});

test("camera: every start opens the back camera", () => {
  const src = require("fs").readFileSync(require.resolve("../public/core-camera.js"), "utf8");
  assert.match(src, /blob = null, facing = 'environment',/);
  assert.match(src, /btn\.addEventListener\('pointerdown', \(\) => \{ if \(!d\.open\) facing = 'environment'; earlyCam\(\); setTimeout\(warmNow, 900\); \}\);/);
  assert.match(src, /btn\.onclick = \(\) => \{\n    if \(!d\.open && !blob\) facing = 'environment';/);
});


test("camera opens with the dialog focused, so the X never starts with a selection ring", () => {
  const src = require("fs").readFileSync(require.resolve("../public/core-camera.js"), "utf8");
  assert.match(src, /d\.tabIndex = -1;\n  const calm = \(\) => \{ try \{ d\.focus\(\{ preventScroll: true \}\); \} catch \{\} \};/);
  assert.equal((src.match(/d\.showModal\(\); sheetIn\(\); calm\(\);/g) || []).length, 3, "every open calls calm()");
  assert.match(src, /dialog\.cam:focus,html body dialog\.cam:focus-visible\{outline:none !important/);
});

test("camera starts faster: the picture plays at once, the camera AI loads only after the first frame, and a camera allowed before takes the fast start", () => {
  const src = require("fs").readFileSync(require.resolve("../public/core-camera.js"), "utf8");
  assert.match(src, /live\.srcObject = s; live\.play\(\)\.catch\(\(\) => \{\}\);/);
  assert.match(src, /live\.requestVideoFrameCallback\(once\); setTimeout\(once, 600\);/, "AI after the first frame, or 0.6 s at most");
  assert.ok(!/okMem\(true\);\n      startAI\(\);/.test(src), "startAI no longer runs straight after the stream");
  assert.match(src, /allowed = !iOS && okMem\(\);/, "remembered grant, never on iPhone (two questions)");
  assert.match(src, /if \(e && e\.name === 'NotAllowedError'\) \{ okMem\(false\); allowed = false; \}/);
});

test("the buttons beside the shutter match: phone video and switch camera share one round style and icon weight", () => {
  const src = require("fs").readFileSync(require.resolve("../public/core-camera.js"), "utf8");
  assert.ok(!/\.cam \.ctl \[data-up\]\{/.test(src), "no separate square style for phone video");
  assert.match(src, /data-flip aria-label="Switch camera" title="Switch camera"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1\.8"/);
  assert.match(src, /const SV = \(body\) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1\.8"/);
});

test("glitches: off on every app open, a long press on the Nova orb turns them on for this session only, and the orb glitches while they are on", () => {
  const fs = require("fs"), app = fs.readFileSync(require.resolve("../public/app.js"), "utf8"), nv = fs.readFileSync(require.resolve("../public/nova-voice.js"), "utf8"), st = fs.readFileSync(require.resolve("../public/settings.html"), "utf8");
  assert.match(app, /on = sessionStorage\.getItem\('eggsOn'\) === '1'/, "kept for the session only");
  assert.match(app, /localStorage\.removeItem\('eggsOn'\)/, "the old saved choice is dropped");
  assert.ok(!/localStorage\.(get|set)Item\('eggsOn'/.test(app + st), "never saved for the next open");
  assert.match(nv, /pressT = setTimeout\(longPress, 700\)/);
  assert.match(nv, /> 6\) \{ clearTimeout\(pressT\); pressT = 0; \} \}\); \/\/ moving it is a drag/);
  assert.match(nv, /pressT = 0; dragged = true; \/\/ the click that follows the release is not a tap/);
  assert.ok(!/pressReady|newChat/.test(nv), "no new chat from the orb: holding it is for the glitches only");
  assert.match(st, /new MutationObserver\(\(\) => \{ \$\('eggs'\)\.checked = !document\.documentElement\.classList\.contains\('fx-off'\); \}\)/, "Settings ticks to match");
  assert.match(app, /const o = document\.querySelector\('\.nova-orb'\); if \(o && !document\.hidden && !o\.classList\.contains\('drag'\)\) glitch\(o\);/);
  assert.match(app, /8000 \+ Math\.random\(\) \* 8000/);
  const css = fs.readFileSync(require.resolve("../public/app.css"), "utf8");
  assert.match(css, /html:not\(\.fx-off\)::after\{content:"";position:fixed;[^}]*animation:cy-sweep 30s/, "the neon sweep line, only while glitches are on");
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{html::after\{display:none !important\}\}/);
});

test("the camera is smooth: the live picture is the camera's own video (never redrawn by face tracking), a camera switch keeps a still of the last frame until the next one shows, filters fade", () => {
  const fs = require("fs"), cam = fs.readFileSync(require.resolve("../public/core-camera.js"), "utf8"), ai = fs.readFileSync(require.resolve("../public/camera-ai.js"), "utf8");
  assert.match(ai, /if \(!S\.frame\) return; \/\/ no framing: the camera's own video is shown as it is/);
  assert.match(ai, /out\.hidden = !S\.frame; hud\.hidden = !S\.ready; video\.classList\.toggle\('ai-under', S\.frame\);/);
  assert.match(cam, /async function startCam\(\) \{\n    holdStill\(\); stopStream\(true\);/);
  assert.match(cam, /live\.play\(\)\.catch\(\(\) => \{\}\); showLive\(\);/);
  assert.match(cam, /\.cam \.stage>video\[data-live\]\{transition:filter \.25s ease,opacity \.2s ease\}/);
});


test("the camera picture fills the whole phone screen: the app's stage colour, border and 70% video cap do not reach it", () => {
  const src = require("fs").readFileSync(require.resolve("../public/core-camera.js"), "utf8");
  assert.match(src, /html body \.cam \.stage\{background:#000 !important;border:0 !important;border-radius:0 !important\}/);
  assert.match(src, /html body \.cam \.stage>video,html body \.cam \.stage>canvas,html body \.cam \.view>video\[data-take\]\{[^}]*max-height:none !important/);
});



test("camera looks are real photo grading (exposure, white balance, tones, contrast, faded blacks, saturation, vibrance, greens, split toning, vignette, grain), the same in the live picture, the recording and the circles, on every phone with WebGL", () => {
  const src = require("fs").readFileSync(require.resolve("../public/core-camera.js"), "utf8");
  for (const n of ["Original", "Twilight", "Vintage", "Deep Sea", "Night Light", "Golden Drama", "Old Money", "1990s Film", "Dark Soul"]) assert.ok(src.includes(`'${n}'`), n);
  assert.doesNotMatch(src, /soft-light|mix-blend-mode|data-fxtint|x\.filter = /, "no colour layer over the picture and no CSS filter");
  assert.match(src, /vec3 l=pow\(c,vec3\(2\.2\)\)\*exp2\(ev\);/, "exposure in linear light");
  assert.match(src, /c\+=\(sc-dot\(sc,W\)\)\*sa\*\(1\.-smoothstep\(0\.,\.6,L\)\);c\+=\(hc-dot\(hc,W\)\)\*ha\*smoothstep\(\.35,1\.,L\);/, "split toning keeps brightness");
  assert.match(src, /<canvas data-graded hidden aria-hidden="true"><\/canvas>/);
  assert.match(src, /return new MediaStream\(\[graded\.captureStream\(30\)\.getVideoTracks\(\)\[0\], \.\.\.s\.getAudioTracks\(\)\]\);/, "the recording is the graded picture itself");
  assert.match(src, /if \(performance\.now\(\) - liveLast > 80\) frame\(\);/, "a timer keeps grading when frame callbacks stall");
  assert.match(src, /if \(swatch\(src, p\)\) b\.style\.backgroundImage = /, "the circles are graded the same way");
  assert.match(src, /localStorage\.setItem\('vd0-cam-look', look\)/);
  assert.match(src, /if \(src === stream && look !== 'none' && canLook\) src = lookStream\(stream\);/);
});

test("a long press on the Nova orb on a phone opens no copy menu, magnifier or selection; with glitches on the More button is a bare purple plus", () => {
  const fs = require("fs"), nv = fs.readFileSync(require.resolve("../public/nova-voice.js"), "utf8"), css = fs.readFileSync(require.resolve("../public/app.css"), "utf8");
  assert.match(nv, /user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;/);
  assert.match(nv, /orb\.addEventListener\('contextmenu', \(e\) => e\.preventDefault\(\)\);/);
  assert.match(nv, /orb\.addEventListener\('selectstart', \(e\) => e\.preventDefault\(\)\);/);
  assert.match(css, /html:not\(\.fx-off\) body \.tabbar \.tb-orb,html:not\(\.fx-off\) body\.eg-night \.tabbar \.tb-orb\{background:none !important;box-shadow:none !important;border:0 !important;color:#9275FF !important\}/);
});

test("a long reply is not read line by line: Nova says its opening, what is on screen, and her question", async () => {
  const path = require("path");
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  const body = v.slice(v.indexOf("  let sRunId = 0, sThen = null"), v.indexOf("  // ---- things Nova does"));
  const run = async (partials, final) => {
    const played = [], policy = { keep: () => true, spoke() {} };
    const env = new Function("SAY_MAX", "err", "set", "fetch", "ctx", "state", "policy", `let turn = 1, playing = null, analyser = null; ${body}; return { sayStart, sayPartial, sayFinal };`);
    const ctx = { decodeAudioData: async (b) => b, createBufferSource: () => { const s = { connect() {}, stop() {}, start() { played.push(s.buffer); setTimeout(() => s.onended(), 1); } }; return s; }, destination: {} };
    const q = env(600, () => {}, () => {}, async (u, o) => ({ ok: true, arrayBuffer: async () => JSON.parse(o.body).text }), ctx, "thinking", policy);
    q.sayStart(1, null); for (const p of partials) q.sayPartial({ round: 1, text: p }); q.sayFinal(final);
    await new Promise((r) => setTimeout(r, 60)); return played;
  };
  const list = "Here are three hooks for the cleanser ad. Each one opens on the problem.\n\n1. Why does your skin feel tight after washing?\n2. Three signs your face wash is too harsh.\n3. I stopped using soap on my face.\n\nWhich one should I turn into a script?";
  assert.deepStrictEqual(await run([], list), ["Here are three hooks for the cleanser ad.", "Each one opens on the problem.", "I've put 3 points on screen.", "Which one should I turn into a script?"]);
  // spoken while she writes: only the opening, then the overview at the end, nothing twice
  const long = "The ad is ready to assemble. Every shot passed the check. The hook is four seconds long. The product shows twice. The music sits under the voice. The captions are on. The price was 42 credits.";
  assert.deepStrictEqual(await run([long.slice(0, 60), long.slice(0, 140)], long), ["The ad is ready to assemble.", "Every shot passed the check.", "The rest is on screen."]);
  // a short reply is still said whole
  assert.deepStrictEqual(await run([], "Done. It is in History. Want me to post it?"), ["Done.", "It is in History.", "Want me to post it?"]);
});
