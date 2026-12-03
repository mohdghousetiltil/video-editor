// The screenplay side of the Director: who is in the story, what each one says, and which voice speaks it.
// Dialogue is a production requirement of its own: every spoken line belongs to one named character, in order, with that
// character's voice; narration is only for a story that really has a narrator and never speaks a character's lines.
const VOICES = {
  "hexgrad/kokoro-82m": { female: ["af_heart", "af_bella", "af_nicole"], male: ["am_michael", "am_adam", "am_onyx", "am_echo", "am_liam"] },
  "elevenlabs/eleven-turbo-v2.5": { female: ["sarah", "jessica", "alice", "lily", "laura"], male: ["george", "brian", "daniel", "liam", "will"] },
  "elevenlabs/eleven-v3": { female: ["sarah", "jessica", "alice", "lily", "laura"], male: ["george", "brian", "daniel", "liam", "will"] },
};
const clean = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const gender = (g) => (/^f/i.test(g || "") || /woman|girl/i.test(g || "") ? "female" : /^m/i.test(g || "") || /man|boy/i.test(g || "") ? "male" : "neutral");
const key = (n) => clean(n, 40).toLowerCase();

// the planner's cast and lines -> checked characters and per-scene lines. A speaker missing from the cast is added.
function normalize(plan) {
  const chars = [], by = new Map();
  const add = (c) => {
    const name = clean(c && c.name, 40);
    if (!name || /^(narrator|voice ?over|v\.?o\.?)$/i.test(name) || by.has(key(name))) return by.get(key(name)) || null;
    const x = { name, gender: gender(c.gender), age: clean(c.age, 20), voiceStyle: clean(c.voiceStyle, 120) };
    chars.push(x); by.set(key(name), x); return x;
  };
  (Array.isArray(plan.characters) ? plan.characters : []).slice(0, 8).forEach(add);
  for (const s of plan.scenes || []) {
    const out = [];
    for (const l of Array.isArray(s.lines) ? s.lines : []) {
      const text = clean(l && l.text, 240).replace(/^["“]|["”]$/g, "");
      if (!text) continue;
      const who = clean(l.who, 40);
      // a "narrator" line is narration, never a character's voice
      if (/^(narrator|voice ?over|v\.?o\.?)$/i.test(who)) { s.narration = clean([s.narration, text].filter(Boolean).join(" "), 600); continue; }
      const c = by.get(key(who)) || add({ name: who || "Someone" });
      if (c) out.push({ who: c.name, text, feel: clean(l.feel, 60) });
    }
    s.lines = out.slice(0, 4);
  }
  plan.characters = chars;
  return plan;
}

// one voice per character, by gender, never the narrator's, kept the same all the way through. picked = user's choices
function castVoices(characters, ttsModel, { narratorVoice = null, picked = {} } = {}) {
  const lists = VOICES[ttsModel] || VOICES["hexgrad/kokoro-82m"];
  const used = new Set([narratorVoice, ...Object.values(picked)].filter(Boolean)), out = {};
  const next = (g) => {
    const list = g === "neutral" ? [...lists.female, ...lists.male] : lists[g];
    const v = list.find((x) => !used.has(x)) || list[Object.keys(out).length % list.length];
    used.add(v); return v;
  };
  for (const c of characters || []) out[c.name] = picked[c.name] || next(c.gender);
  return out;
}

// everything heard in one scene, in order: the narrator's line (if any), then each character's line in their voice
function sceneSpeech({ narration, lines = [], narratorVoice, voices = {}, tone = "" }) {
  const out = [];
  if (clean(narration, 600)) out.push({ who: "narrator", voice: narratorVoice, text: clean(narration, 600), instructions: tone || undefined });
  for (const l of lines) {
    const voice = voices[l.who];
    if (!voice || !clean(l.text, 240)) throw new Error(`No voice for ${l.who || "a character"}'s line`);
    out.push({ who: l.who, voice, text: clean(l.text, 240), instructions: l.feel ? `Speak ${l.feel}, naturally, as in a conversation.` : "Speak naturally, as in a conversation." });
  }
  return out;
}

// what the video model is told for a scene: who speaks (mouth moving) and who listens; or that nobody speaks
function speechDirection(lines = []) {
  if (!lines.length) return "No one speaks: no dialogue, no talking, no voices; only natural ambient sound.";
  const who = [...new Set(lines.map((l) => l.who))];
  return `${who.join(" and ")} ${who.length > 1 ? "speak in turn" : "speaks"} on camera, facing the person they talk to, mouth and face moving naturally with expressive speech; anyone else listens and reacts with mouth closed.`;
}

// Does the user's script itself have a narrator? Words outside the quoted speech in the first person, or the script
// naming a narrator / voiceover / documentary. A third-person conversation does not get one.
function wantsNarrator(script) {
  const s = String(script || "");
  if (/\bnarrat|voice ?over|documentary/i.test(s)) return true;
  const outside = s.replace(/["“][^"”]*["”]/g, " ");
  return /\b(I|I'm|I've|I'd|[Mm]y|me|[Ww]e|[Oo]ur)\b/.test(outside);
}
// A story carried by conversation gets no narration at all (the model tends to add it anyway); in any story, narration
// never repeats a character's words.
function enforceDialogue(plan, script) {
  const lines = (plan.scenes || []).flatMap((s) => s.lines || []);
  const conversation = lines.length >= 2 && !wantsNarrator(script);
  const said = lines.map((l) => l.text.toLowerCase().replace(/[^a-z0-9 ]/g, "")).filter((t) => t.length > 8);
  for (const s of plan.scenes || []) {
    const n = String(s.narration || "");
    if (conversation || said.some((t) => n.toLowerCase().replace(/[^a-z0-9 ]/g, "").includes(t))) s.narration = "";
  }
  plan.conversation = conversation;
  return plan;
}

module.exports = { wantsNarrator, enforceDialogue, VOICES, normalize, castVoices, sceneSpeech, speechDirection, gender };
