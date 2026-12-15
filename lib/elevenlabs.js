// ElevenLabs, called directly with the owner's own key (ELEVENLABS_API_KEY in .env; never sent anywhere else).
//   speechToSpeech: the clip's own spoken audio is re-voiced in the creator's voice, keeping the timing, so the lips still match
//   scribe: word-by-word times for a clip's speech, used to check the model said the script
// Both use the ElevenLabs plan's credits, not OpenRouter's, so the app shows no price for them.
const API = "https://api.elevenlabs.io/v1";
const key = () => String(process.env.ELEVENLABS_API_KEY || "").trim();
const available = () => !!key();

async function call(path, form, { signal } = {}) {
  if (!available()) throw Object.assign(new Error("Add ELEVENLABS_API_KEY to .env (or the server's variables) and restart to use ElevenLabs."), { status: 400 });
  const r = await fetch(API + path, { method: "POST", headers: { "xi-api-key": key() }, body: form, signal: signal || AbortSignal.timeout(180000) });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    let why = ""; try { const j = JSON.parse(t); why = j.detail?.message || (typeof j.detail === "string" ? j.detail : "") || ""; } catch {}
    throw Object.assign(new Error(r.status === 401 ? "ElevenLabs refused the key. Check ELEVENLABS_API_KEY." : r.status === 429 ? "ElevenLabs is busy or out of credits. Try again later." : `ElevenLabs failed (${r.status}). ${why}`.trim()), { status: r.status === 401 ? 400 : 502 });
  }
  return r;
}
const file = (buf, name, type) => new Blob([buf], { type });

// -> mp3 bytes of the same speech in another voice
async function speechToSpeech({ voiceId, audio, removeNoise = true }) {
  if (!/^[\w-]{6,40}$/.test(voiceId || "")) throw Object.assign(new Error("Add the creator's ElevenLabs voice ID first (Creator profile)."), { status: 400 });
  const f = new FormData();
  f.append("audio", file(audio, "speech.mp3", "audio/mpeg"), "speech.mp3");
  f.append("model_id", "eleven_multilingual_sts_v2");
  f.append("remove_background_noise", removeNoise ? "true" : "false");
  const r = await call(`/speech-to-speech/${voiceId}?output_format=mp3_44100_128`, f);
  return Buffer.from(await r.arrayBuffer());
}

// -> [{ text, start, end }]
async function scribe({ audio }) {
  const f = new FormData();
  f.append("file", file(audio, "speech.mp3", "audio/mpeg"), "speech.mp3");
  f.append("model_id", "scribe_v1");
  f.append("timestamps_granularity", "word");
  f.append("tag_audio_events", "true");
  const j = await (await call("/speech-to-text", f)).json();
  return (j.words || []).filter((w) => w.type === "word" || w.type === "audio_event").map((w) => ({ text: String(w.text || ""), start: +w.start || 0, end: +w.end || 0, event: w.type === "audio_event" }));
}

// The same word check through OpenRouter (elevenlabs/scribe-v2), paid from the OpenRouter balance, no ElevenLabs key needed
async function scribeVia({ audio, API, orFetch, orHeaders, spend }) {
  const model = "elevenlabs/scribe-v2";
  const r = await orFetch(`${API}/audio/transcriptions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, input_audio: { data: Buffer.from(audio).toString("base64"), format: "mp3" }, response_format: "verbose_json", timestamp_granularities: ["word"] }), signal: AbortSignal.timeout(180000) }, { retries: 1 });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error?.message || `The word check failed (${r.status}).`), { status: 502 });
  try { spend && spend.log("Word check", j.usage?.cost, model); } catch {}
  const words = Array.isArray(j.words) ? j.words : (Array.isArray(j.segments) ? j.segments.flatMap((s) => s.words || []) : []);
  if (words.length) return words.map((w) => ({ text: String(w.word ?? w.text ?? ""), start: +w.start || 0, end: +w.end || 0, event: w.type === "audio_event" || /^[(\[].*[)\]]$/.test(String(w.word ?? w.text ?? "")) })).filter((w) => w.text.trim());
  // no word times: the plain text is compared (the cut-off test then has nothing to go on)
  return String(j.text || "").split(/\s+/).filter(Boolean).map((t) => ({ text: t, start: 0, end: 0, event: false }));
}

// What was said against what was written. Numbers and word forms are not judged ("10" vs "ten"); a missing, wrong or added word is,
// and so is a last word that ends too close to the end of the clip (it is probably cut off) or a sigh or laugh inside the speech.
const norm = (t) => String(t).toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
function compareWords(expected, heard, seconds = 0) {
  const want = norm(expected), got = heard.filter((w) => !w.event).flatMap((w) => norm(w.text));
  const isNum = (w) => /\d/.test(w);
  // longest common subsequence: what is in the script but not heard is missing; heard but not written is added
  const n = want.length, m = got.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = want[i] === got[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const missing = [], extra = []; let i = 0, j = 0;
  while (i < n && j < m) { if (want[i] === got[j]) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) missing.push(want[i++]); else extra.push(got[j++]); }
  while (i < n) missing.push(want[i++]); while (j < m) extra.push(got[j++]);
  const skip = (w) => isNum(w); // digits against words are not a mistake
  const miss = missing.filter((w) => !skip(w)), more = extra.filter((w) => !skip(w));
  const words = heard.filter((w) => !w.event), lastEnd = words.length ? words[words.length - 1].end : 0;
  const events = heard.filter((w) => w.event).map((w) => w.text.replace(/[()[\]]/g, "").trim()).filter(Boolean);
  const cutOff = seconds > 0 && lastEnd > seconds - 0.1;
  const problems = [];
  if (miss.length) problems.push(`Not said: ${miss.slice(0, 8).join(", ")}.`);
  if (more.length) problems.push(`Said but not written: ${more.slice(0, 8).join(", ")}.`);
  if (events.length) problems.push(`A sound inside the speech: ${[...new Set(events)].slice(0, 4).join(", ")}.`);
  if (cutOff) problems.push("The last word runs to the very end of the clip, so it is probably cut off.");
  return { ok: !problems.length, missing: miss, extra: more, events, cutOff, lastEnd: +lastEnd.toFixed(2), problems };
}

module.exports = { scribeVia, available, speechToSpeech, scribe, compareWords };
