// The Director's ear: when a film is merged from clips that speak in the video model's own voices, one call listens to all of them
// together. A character whose voice changes from shot to shot breaks the film, so those shots get one narrator instead.
"use strict";

const SYS = `You are a film sound director. You hear the speaking shots of one short film, joined in order, and you get who should be talking in each.
Decide whether the voices are STABLE: the same character sounds like the same person in every shot they speak in (same apparent speaker, age, accent and language). Different characters having different voices is correct.
Only answer stable:false when a listener would clearly notice a character's voice change, or the language or accent switch. When unsure, answer stable:true.
If stable is false, also write one narrator line per shot that tells that moment of the story in plain spoken words (third person, no quote marks, within the word limit given for the shot), and pick music and ambience from the lists.
Reply with JSON only: {"stable":true|false,"why":"one short sentence","narration":[{"shot":1,"text":""}],"music":"","ambience":""}`;

function parse(text, shots, { moods = [], ambiences = [] } = {}) {
  let j;
  try { j = JSON.parse(String(text).slice(String(text).indexOf("{"), String(text).lastIndexOf("}") + 1)); } catch { return null; }
  if (typeof j.stable !== "boolean") return null;
  const lines = {};
  for (const s of shots) {
    const got = (Array.isArray(j.narration) ? j.narration : []).find((n) => Number(n && n.shot) === s.i + 1);
    lines[s.i] = String((got && got.text) || "").replace(/["“”]/g, "").replace(/\s+/g, " ").trim().slice(0, 500) || s.lines.map((l) => `${l.who} says: ${l.text}`).join(" ");
  }
  return { stable: j.stable, why: String(j.why || "").replace(/\s+/g, " ").trim().slice(0, 200), lines,
    music: moods.includes(j.music) ? j.music : null, ambience: ambiences.includes(j.ambience) ? j.ambience : null };
}

// shots: [{ i, file, lines: [{who, text}], seconds }]. ask(messages, label, maxTokens) -> reply text
async function check({ shots, dir, run, read, ask, moods, ambiences }) {
  const parts = shots.map((_, k) => `[${k}:a]aresample=16000,aformat=channel_layouts=mono,apad=pad_dur=0.6[a${k}]`);
  parts.push(`${shots.map((_, k) => `[a${k}]`).join("")}concat=n=${shots.length}:v=0:a=1[o]`);
  await run(["-y", ...shots.flatMap((s) => ["-i", s.file]), "-filter_complex", parts.join(";"), "-map", "[o]", "-c:a", "libmp3lame", "-q:a", "6", "voices.mp3"], dir);
  const brief = shots.map((s) => `Shot ${s.i + 1} (${s.seconds.toFixed(1)} s, narrator limit ${Math.max(4, Math.floor(s.seconds * 2.2) - 1)} words): ${s.lines.map((l) => `${l.who}: ${l.text}`).join(" / ")}`).join("\n");
  const txt = await ask([{ role: "system", content: SYS }, { role: "user", content: [
    { type: "text", text: `The shots in the order you hear them:\n${brief}\nMusic choices: ${moods.join(", ")}\nAmbience choices: ${ambiences.join(", ")}` },
    { type: "input_audio", input_audio: { data: read("voices.mp3").toString("base64"), format: "mp3" } }] }], "Voice review", 900);
  return parse(txt, shots, { moods, ambiences });
}

module.exports = { check, parse };
