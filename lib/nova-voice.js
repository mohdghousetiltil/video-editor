// Nova Voice (docs/NOVA_VOICE.md): voice is only another way into the same Nova. The page records what you say, this turns it into
// text, the page sends that text through the normal chat (same conversation, memory, tools and permissions), and this speaks the reply.
//   POST /api/core/voice/hear  { audio: base64 WAV (16 kHz mono) }  -> { text }      ElevenLabs Scribe v2 through OpenRouter
//   POST /api/core/voice/say   { text }                             -> audio/mpeg    Eleven Flash v2.5 through OpenRouter
//   GET  /api/core/voice/wake                                       -> { key, keyword } for "Hey Nova", once both are set on the server:
//        PICOVOICE_ACCESS_KEY and PICOVOICE_KEYWORD (the trained Web .ppn file, base64). Detection runs in the browser (Porcupine); free.
// Both are paid from the OpenRouter balance, logged as spend, and refused once a spending limit is (nearly) used up.
// Standby audio never comes here: the page only sends what was said after you tapped the microphone.
const MODEL_HEAR = "elevenlabs/scribe-v2", MODEL_SAY = "elevenlabs/eleven-flash-v2.5", VOICE = "matilda";
const HEAR_PER_SEC = 0.4 / 3600; // Scribe v2: about US$0.40 an hour of audio
const LANGUAGE = "en"; // what she hears is English: left to guess, a short or noisy clip came back as Japanese and she answered in it
const FOREIGN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/; // Japanese, Chinese or Korean script in what came back = misheard
const MAX_SAY = 420; // one spoken chunk; the page splits a reply into sentences
const PACE = 0.9; // Nova speaks a little slower than the voice's own pace; the pitch stays the same (ffmpeg atempo)

/** The same speech, slowed to PACE. Any trouble (no ffmpeg, a slow machine) gives back the original, so she always speaks. */
function slower(mp3, { ffmpeg = process.env.FFMPEG_PATH || "ffmpeg", pace = PACE, ms = 4000 } = {}) {
  if (!mp3 || !mp3.length || pace === 1) return Promise.resolve(mp3);
  return new Promise((done) => {
    let p, out = [], fin = false;
    const end = (b) => { if (fin) return; fin = true; clearTimeout(timer); try { p && p.kill(); } catch {} done(b && b.length > 200 ? b : mp3); };
    const timer = setTimeout(() => end(null), ms);
    try { p = require("child_process").spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0", "-filter:a", "atempo=" + pace, "-b:a", "128k", "-f", "mp3", "pipe:1"]); }
    catch { return end(null); }
    p.on("error", () => end(null));
    p.stdout.on("data", (d) => out.push(d));
    p.on("close", (code) => end(code === 0 ? Buffer.concat(out) : null));
    p.stdin.on("error", () => {});
    p.stdin.end(mp3);
  });
}

/** Text that reads well aloud: no markdown, links, code or emoji. */
// "version 3.1" -> "version 3 point 1"; money ($4.50) and thousands (1,234.5) are left for the voice to read its own way
const DECIMAL = /(^|[^\d$€£₹.,])(\d+(?:\.\d+)+)(?!\d)/g;
function speakable(t) {
  return String(t || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(?:https?:\/\/|www\.)\S+/gi, " ") // links are on screen, never read aloud
    .replace(DECIMAL, (m, pre, num) => pre + num.split(".").join(" point "))
    .replace(/[*_#>`~|]+/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/\s+/g, " ").trim().slice(0, MAX_SAY);
}

// what was heard, as words someone said: sound tags the recogniser adds ((rustling), [music], *cough*) go, and what is left with
// no words in it, or in a script that means it was misheard, counts as nothing said (Nova then says nothing at all)
const SOUND_ONLY = /^(?:(?:background )?(?:noise|static|silence|rustling|rustle|music|applause|laughter|laughs?|cough(?:ing|s)?|sneez(?:e|ing)|breath(?:ing|es)?|sighs?|footsteps|typing|clicking|wind|traffic|inaudible|unintelligible|indistinct|crosstalk|no speech|blank_audio)[\s.,!]*)+$/i;
function heardWords(t) {
  const text = String(t || "").replace(/\s*[(\[][^)\]]*[)\]]\s*/g, " ").replace(/\*[^*]{1,40}\*/g, " ").replace(/♪+/g, " ").replace(/\s+/g, " ").trim();
  if (!/[a-z0-9]/i.test(text) || FOREIGN.test(text) || SOUND_ONLY.test(text)) return "";
  return text;
}

function wavSeconds(buf) { // 16-bit mono PCM: bytes after the 44-byte header / sample rate / 2
  if (!buf || buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF") return 0;
  const rate = buf.readUInt32LE(24) || 16000, ch = buf.readUInt16LE(22) || 1;
  return Math.max(0, (buf.length - 44) / (rate * ch * 2));
}

function createVoiceRoutes({ API, orFetch, orHeaders, tts, spend, send, readBody, isGuest, env = process.env }) {
  async function blocked() { // not even a sentence's worth of room left under a limit
    try { const r = spend.room && await spend.room(); return r && r.usd < 0.02 ? `Voice is paused: the ${r.name} is used up.` : null; } catch { return null; }
  }
  return async function handle(req, res, url) {
    if (url.pathname !== "/api/core/voice/hear" && url.pathname !== "/api/core/voice/say" && url.pathname !== "/api/core/voice/wake") return false;
    if (isGuest()) return send(res, 403, { error: "Voice is only for the owner." }), true;
    if (url.pathname === "/api/core/voice/wake") { // Porcupine's AccessKey is made for use in the browser; only the owner gets it
      const key = String(env.PICOVOICE_ACCESS_KEY || "").trim(), keyword = String(env.PICOVOICE_KEYWORD || "").replace(/\s+/g, "");
      return send(res, 200, key && keyword ? { key, keyword } : { off: true }), true;
    }
    if (req.method !== "POST") return send(res, 405, { error: "Not allowed" }), true;
    const stop = await blocked(); if (stop) return send(res, 402, { error: stop }), true;
    let b; try { b = (await readBody(req, 4e6)) || {}; } catch { return send(res, 413, { error: "That was too long. Keep it under a minute." }), true; }

    if (url.pathname === "/api/core/voice/hear") {
      const audio = Buffer.from(String(b.audio || ""), "base64"), secs = wavSeconds(audio);
      if (secs < 0.3) return send(res, 200, { text: "" }), true;
      if (secs > 70) return send(res, 413, { error: "That was too long. Keep it under a minute." }), true;
      try {
        const r = await orFetch(`${API}/audio/transcriptions`, { method: "POST", headers: orHeaders(),
          body: JSON.stringify({ model: MODEL_HEAR, language: LANGUAGE, input_audio: { data: audio.toString("base64"), format: "wav" } }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return send(res, 502, { error: "Couldn't hear that: " + String(j.error?.message || r.status).slice(0, 160) }), true;
        try { spend.log("Nova voice", j.usage?.cost ?? secs * HEAR_PER_SEC, MODEL_HEAR); } catch {}
        return send(res, 200, { text: heardWords(j.text || (Array.isArray(j.segments) ? j.segments.map((s) => s.text).join(" ") : "")) }), true;
      } catch (e) { return send(res, 502, { error: "Couldn't hear that. Try again." }), true; }
    }

    const text = speakable(b.text);
    if (!text) return send(res, 400, { error: "Nothing to say." }), true;
    try {
      const mp3 = await slower(await tts({ model: MODEL_SAY, voice: VOICE, text }));
      res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": mp3.length, "Cache-Control": "no-store" });
      res.end(mp3); return true;
    } catch (e) { return send(res, 502, { error: "Nova's voice failed. The answer is on screen." }), true; }
  };
}

module.exports = { createVoiceRoutes, speakable, heardWords, wavSeconds, slower, PACE, LANGUAGE, MODEL_HEAR, MODEL_SAY, VOICE };
