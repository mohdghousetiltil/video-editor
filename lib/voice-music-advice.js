// Which narrator voices and which music bed fit a story. A plain lookup over the app's real voice list and the
// music moods it can really make (no AI call, free). The Agent turns this into advice in its own words.
const { VOICES } = require("./voices");
const { MOODS } = require("./music");

// how each voice sounds, in a few words (voice id -> note); only voices worth recommending
const NOTE = {
  am_michael: "steady, clear everyday narrator", am_adam: "deep, calm and serious", am_onyx: "dark, low and weighty", am_fenrir: "rough, intense, a bit gritty",
  am_puck: "light, playful and quick", am_santa: "warm, jolly, grandfatherly", am_liam: "young, friendly and natural", am_echo: "clean, neutral explainer", am_eric: "confident and crisp",
  af_heart: "warm, gentle, storybook", af_bella: "bright and expressive", af_nicole: "soft, close, whispery", af_sky: "light, airy and young", af_nova: "clear, energetic", af_aoede: "melodic and dreamy", af_kore: "calm, composed", af_river: "smooth, easy", af_sarah: "friendly, conversational", af_jessica: "upbeat, chatty", af_alloy: "balanced, neutral",
  bm_george: "British, warm and trusted", bm_fable: "British storyteller, expressive", bm_daniel: "British, polished and calm", bm_lewis: "British, deep and dramatic",
  bf_emma: "British, elegant and clear", bf_isabella: "British, rich and dramatic", bf_alice: "British, gentle", bf_lily: "British, soft and young",
  hf_alpha: "Hindi, clear and warm", hf_beta: "Hindi, soft and expressive", hm_omega: "Hindi, steady and deep", hm_psi: "Hindi, young and natural",
  brian: "deep, resonant documentary voice", adam: "deep, dramatic", bill: "older, wise, trailer-like", callum: "gruff, intense", charlie: "casual, friendly", chris: "natural, everyday", daniel: "British newsreader, authoritative", eric: "smooth, trusted", george: "warm British storyteller", harry: "energetic, young", liam: "calm, articulate", roger: "easygoing, mature", will: "relaxed, friendly",
  jessica: "expressive, warm, natural", alice: "British, confident", bella: "soft, gentle", laura: "upbeat, lively", lily: "British, warm", matilda: "friendly, warm storyteller", sarah: "soft, kind, natural", river: "calm, neutral",
};
// what each kind of story wants: voices by gender, and the music moods in order of fit
const FIT = {
  cozy: { f: ["af_heart", "matilda", "af_nicole"], m: ["am_santa", "george", "bm_fable"], music: ["lofi", "chill", "ambient"], why: "warm and slow, like being read to" },
  fantasy: { f: ["bf_isabella", "af_aoede", "matilda"], m: ["bm_fable", "george", "bm_lewis"], music: ["cinematic", "epic", "ambient"], why: "storybook and a little grand" },
  horror: { f: ["af_nicole", "bf_alice", "af_kore"], m: ["am_onyx", "callum", "am_fenrir"], music: ["suspense", "ambient"], why: "low and close, so the quiet does the work" },
  thriller: { f: ["af_kore", "bf_emma", "jessica"], m: ["am_adam", "brian", "am_fenrir"], music: ["suspense", "cinematic"], why: "calm and controlled so the tension builds" },
  comedy: { f: ["af_jessica", "laura", "af_bella"], m: ["am_puck", "harry", "charlie"], music: ["funny", "upbeat"], why: "quick, light and playful" },
  romance: { f: ["af_heart", "bf_emma", "sarah"], m: ["am_liam", "liam", "bm_george"], music: ["chill", "lofi", "cinematic"], why: "soft and sincere" },
  drama: { f: ["bf_isabella", "af_bella", "jessica"], m: ["am_adam", "bm_lewis", "brian"], music: ["cinematic", "ambient", "epic"], why: "expressive with room to feel" },
  documentary: { f: ["af_kore", "bf_emma", "alice"], m: ["brian", "daniel", "am_adam"], music: ["cinematic", "ambient"], why: "calm, authoritative and clear" },
  kids: { f: ["af_sky", "af_nova", "matilda"], m: ["am_santa", "am_puck", "charlie"], music: ["upbeat", "funny"], why: "bright and friendly" },
  motivation: { f: ["af_nova", "af_bella", "laura"], m: ["am_eric", "bill", "am_onyx"], music: ["epic", "cinematic", "upbeat"], why: "confident and building" },
  scifi: { f: ["af_alloy", "af_river", "bf_emma"], m: ["am_echo", "am_adam", "bm_daniel"], music: ["ambient", "retro", "cinematic"], why: "clean and a little cool" },
  default: { f: ["af_heart", "sarah", "af_sarah"], m: ["am_michael", "george", "am_liam"], music: ["cinematic", "chill", "upbeat"], why: "clear and easy to follow" },
};
const ALIAS = { "rom-com": "romance", romcom: "romance", love: "romance", scary: "horror", mystery: "thriller", action: "thriller", funny: "comedy", kid: "kids", children: "kids", "sci-fi": "scifi", space: "scifi", future: "scifi", inspiring: "motivation", inspirational: "motivation", wholesome: "cozy", "folk-tale": "fantasy", folktale: "fantasy", fairy: "fantasy", sad: "drama", emotional: "drama", educational: "documentary", explainer: "documentary" };
const kindOf = (g) => { const k = String(g || "").toLowerCase().trim(); if (FIT[k]) return k; for (const w of k.split(/[\s,/]+/)) { if (FIT[w]) return w; if (ALIAS[w]) return ALIAS[w]; } return ALIAS[k] || "default"; };

function advise({ genre, gender, language, seconds } = {}) {
  const kind = kindOf(genre), fit = FIT[kind], hindi = /hindi|hinglish/i.test(String(language || ""));
  const g = /^f/i.test(gender || "") ? "f" : /^m/i.test(gender || "") ? "m" : null;
  const byId = Object.fromEntries(VOICES.map((v) => [v.voice, v]));
  const pick = (ids) => ids.map((id) => byId[id]).filter(Boolean);
  let list;
  if (hindi) list = VOICES.filter((v) => /^h[fm]_/.test(v.voice) && (!g || v.voice[1] === g));
  else list = g ? pick(fit[g]) : [...pick(fit.f).slice(0, 2), ...pick(fit.m).slice(0, 2)];
  const voices = list.slice(0, 3).map((v) => ({ voice: v.voice, model: v.model, label: v.label, sounds_like: NOTE[v.voice] || "natural narrator", engine: /eleven/.test(v.model) ? "ElevenLabs (more natural, costs more)" : "Kokoro (very cheap, about 0.2 cents a minute)" }));
  const music = fit.music.filter((m) => MOODS.includes(m)).slice(0, 2).map((m, i) => ({ mood: m, role: i === 0 ? "best fit" : "alternative", note: m === "lofi" ? "real recorded lo-fi bed" : "made by the app, no rights issues" }));
  const level = (seconds || 30) <= 20 ? "very short: keep the music a little louder, with the voice entering in the first second" : "keep the music well under the voice (about 15 to 20% volume) and let it swell only in pauses";
  return { story_type: kind, why: fit.why, language: hindi ? "Hindi" : "English", voices, music, mixing_tip: level, note: hindi ? "Hindi voices are Kokoro only." : "Pick the voice on the Story page; the music mood is set by the Orchestrator or by you." };
}
module.exports = { advise, kindOf };
