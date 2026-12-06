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
    const x = { name, gender: gender(c.gender), age: clean(c.age, 20), voiceStyle: clean(c.voiceStyle, 120), relationship: clean(c.relationship, 160) };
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
      if (c) out.push({ who: c.name, text, feel: clean(l.feel, 60), face: clean(l.face, 120), body: clean(l.body, 120) });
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

// Does the user's script itself have a narrator? Words outside the quoted speech in the first person, or the script
// naming a narrator / voiceover / documentary. A third-person conversation does not get one.
const NO_NARRATION = /\b(no|without)( a| any)? (narration|narrator|voice ?over)\b/i;
function wantsNarrator(script) {
  const s = String(script || "");
  if (NO_NARRATION.test(s)) return false;
  if (/\bnarrat|voice ?over|documentary/i.test(s)) return true;
  const outside = s.replace(/["“][^"”]*["”]/g, " ");
  return /\b(I|I'm|I've|I'd|[Mm]y|me|[Ww]e|[Oo]ur)\b/.test(outside);
}
// A story carried by conversation gets no narration at all (the model tends to add it anyway); in any story, narration
// never repeats a character's words.
function enforceDialogue(plan, script) {
  const lines = (plan.scenes || []).flatMap((s) => s.lines || []);
  const text = String(script || "");
  const pov = plan.voiceover === "pov" && /\bpov\b/i.test(text);
  const conversation = lines.length >= 2 && !wantsNarrator(text) && !pov;
  // no narration when the script refuses it, or the planner judged the story plays without it (never for a told story)
  const silent = NO_NARRATION.test(text) || (plan.voiceover === "none" && !wantsNarrator(text));
  const said = lines.map((l) => l.text.toLowerCase().replace(/[^a-z0-9 ]/g, "")).filter((t) => t.length > 8);
  for (const s of plan.scenes || []) {
    const n = String(s.narration || "");
    if (conversation || silent || said.some((t) => n.toLowerCase().replace(/[^a-z0-9 ]/g, "").includes(t))) s.narration = "";
  }
  plan.conversation = conversation;
  plan.voiceover = (plan.scenes || []).some((s) => String(s.narration || "").trim()) ? (plan.voiceover === "pov" ? "pov" : "narrator") : "none";
  return plan;
}

// Every line quoted in the script must be spoken in the film: planners sometimes lose one while condensing. A missing
// line goes back where the script has it, to the speaker the script names; if the script names no one, the user is told.
const VERB = "(?:says?|said|repl(?:y|ies|ied)|asks?|asked|answers?|answered|whispers?|whispered|shouts?|shouted|yells?|yelled|tells?|told|adds?|added|murmurs?|calls?|called)";
const flat = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]+/gu, "").replace(/\s+/g, " ").trim();
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function quotedLines(script, characters) {
  const s = String(script || ""), out = [];
  const found = [...s.matchAll(/["“]([^"“”]{2,240})["”]/g)];
  const byGender = (p) => { const g = /^he$/i.test(p) ? "male" : /^she$/i.test(p) ? "female" : ""; const x = characters.filter((c) => c.gender === g); return x.length === 1 ? x[0].name : null; };
  const lastNamed = (text) => characters.map((c) => ({ n: c.name, at: [...text.matchAll(new RegExp(`\\b${esc(c.name)}\\b`, "gi"))].pop()?.index ?? -1 })).filter((x) => x.at >= 0).sort((a, b) => b.at - a.at)[0]?.n || null;
  const named = (w) => characters.find((c) => c.name.toLowerCase() === String(w).toLowerCase())?.name || byGender(w);
  let end = 0;
  found.forEach((m, i) => {
    const before = s.slice(end, m.index), after = s.slice(m.index + m[0].length, found[i + 1]?.index ?? s.length);
    end = m.index + m[0].length;
    const lead = before.split(/(?<=[.!?])\s+|\n/).filter((x) => x.trim()).pop() || "";
    const tag = /[,!?]$/.test(m[1].trim()) && (after.match(new RegExp(`^\\s*,?\\s*([\\p{L}]+)\\s+${VERB}\\b`, "iu")) || after.match(new RegExp(`^\\s*,?\\s*${VERB}\\s+([\\p{L}]+)`, "iu")));
    const colon = lead.match(/([\p{L}]+)\s*:\s*$/u);
    const led = new RegExp(`\\b${VERB}\\b[^.!?]*$`, "i").test(lead);
    if (!tag && !colon && !led) return; // quoted words that nobody says (a sign, a title)
    const who = tag ? named(tag[1]) : colon ? named(colon[1]) : lastNamed(lead) || named(lead.trim().split(/\s+/)[0]);
    const action = lead.replace(new RegExp(`[,:]?\\s*(and\\s+)?\\b${VERB}\\b[^.!?]*$`, "i"), "").trim();
    out.push({ text: m[1].trim().replace(/,$/, "."), who, action: tag ? "" : action });
  });
  return out;
}
function keepLines(plan, script) {
  const shots = plan.scenes || [];
  const notes = plan.notes || (plan.notes = []);
  // where each wanted line is in the plan, searching forward so repeated lines are matched in order
  const has = (i, t) => flat((shots[i].lines || []).map((l) => l.text).join(" ")).includes(t);
  let after = -1;
  for (const q of quotedLines(script, plan.characters || [])) {
    const t = flat(q.text);
    if (!t) continue;
    let at = shots.findIndex((_, i) => i >= Math.max(0, after) && has(i, t));
    if (at < 0) at = shots.findIndex((_, i) => has(i, t));
    if (at < 0 && flat(shots.flatMap((x) => (x.lines || []).map((l) => l.text)).join(" ")).includes(t)) continue; // split over two shots
    if (at >= 0) { after = at; continue; }
    if (!q.who) { notes.push(`The script's line "${q.text}" is not in the plan, and the script does not say who speaks it. Add it to a shot.`); continue; }
    const line = { who: q.who, text: q.text, feel: "", face: "", body: "" };
    const base = shots[Math.max(0, after)] || {};
    const others = (plan.characters || []).map((c) => c.name).filter((n) => n !== q.who);
    // no earlier line to follow: it goes just before the first shot where someone speaks
    if (after < 0) { const first = shots.findIndex((x) => (x.lines || []).length); after = first < 0 ? shots.length : first; } else after += 1;
    shots.splice(after, 0, { ...base, shot: "closeup", seconds: 4, lines: [line], narration: "", title: `${q.who} speaks`,
      prompt: `Close-up on the face. This shot is on ${q.who} alone${others.length ? `, speaking to ${others.join(" and ")}` : ""}. ${/\s/.test(q.action) ? `What happens: ${q.action.replace(/[.!?]+$/, "")}. ` : ""}Same place, light and clothes as the shots around it.`,
      from: "", to: "", reaction: "", continues: false, transition: "cut", text: "", textStyle: "none", sfx: [], key: false });
    notes.push(`The planner left out ${q.who}'s line "${q.text}"; it was put back in its place.`);
  }
  plan.scenes = shots;
  return plan;
}

module.exports = { quotedLines, keepLines, wantsNarrator, enforceDialogue, VOICES, normalize, castVoices, sceneSpeech, gender };
