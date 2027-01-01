// Production DNA (Nova Film Director blueprint, Phase 6): one record per reference video. Every field carries its value, the
// evidence for it, a confidence, and where it came from, kept apart as the owner asked:
//   measured     ffmpeg measured it (cuts, length, pace)            high confidence
//   heard        said in the video, word for word (transcript)      high, unless marked unclear
//   paraphrased  what was said, in other words                      medium
//   shown        on screen (vision look at the keyframes)           medium
//   inferred     worked out from the rest                           low
// A field nothing supports is "unknown" with no evidence: never a guess dressed as a fact. Rules only, no AI call.

const FIELDS = ["style", "hook", "narrative", "camera", "light", "editing", "sound", "colour", "feeling", "message", "techniques"];
const CONF = { measured: 0.95, heard: 0.9, paraphrased: 0.7, shown: 0.7, inferred: 0.4 };
const f = (value, source, evidence) => ({ value, source, evidence, confidence: CONF[source] });
const unknown = () => ({ value: null, source: null, evidence: null, confidence: 0 });

/**
 * analysis: lib/reference/analyse.js output. transcript: [{ start, end, text, unclear }] (optional, paid). vision: { camera, light,
 * colour, onScreenText, style } (optional, paid, each a short phrase). ref: { id, name }.
 */
function build(analysis, { transcript = null, vision = null, ref = {} } = {}) {
  const dna = Object.fromEntries(FIELDS.map((k) => [k, unknown()]));
  const r = analysis && analysis.rhythm, facts = analysis && analysis.facts;
  if (r && facts) {
    dna.editing = f({ pace: r.pace, cutsPerMinute: r.cutsPerMinute, averageShot: r.averageShot, shots: r.count }, "measured", `${r.count} shots in ${facts.duration} s`);
    dna.hook = f({ seconds: r.hookSeconds }, "measured", `first cut at ${r.hookSeconds} s`);
    dna.sound = facts.audio ? f({ audio: true }, "measured", "the file has a sound track") : f({ audio: false }, "measured", "no sound track");
  }
  if (Array.isArray(transcript) && transcript.length) {
    const clear = transcript.filter((t) => !t.unclear && String(t.text || "").trim());
    const first = clear.find((t) => t.start <= 3);
    if (first) dna.hook = { ...dna.hook, value: { ...(dna.hook.value || {}), line: first.text }, source: "heard", evidence: `said at ${first.start.toFixed(1)} s`, confidence: CONF.heard };
    const last = clear[clear.length - 1];
    if (last) dna.message = f(last.text, "heard", `last line, at ${last.start.toFixed(1)} s`);
    const unclearN = transcript.length - clear.length;
    if (unclearN) dna.sound = { ...dna.sound, value: { ...(dna.sound.value || {}), unclearLines: unclearN } };
  }
  if (vision) for (const k of ["camera", "light", "colour", "style"]) if (vision[k]) dna[k] = f(String(vision[k]).slice(0, 160), "shown", "seen in the keyframes");
  // techniques: only what the evidence above supports, each with its reason
  const tech = [];
  if (r && r.hookSeconds <= 1.5) tech.push({ name: "fast hook", why: `the first shot lasts ${r.hookSeconds} s`, source: "measured" });
  if (r && r.cutsPerMinute >= 30) tech.push({ name: "rapid cutting", why: `${r.cutsPerMinute} cuts a minute`, source: "measured" });
  if (r && r.averageShot >= 5) tech.push({ name: "long takes", why: `shots average ${r.averageShot} s`, source: "measured" });
  if (dna.hook.source === "heard" && /\?/.test(dna.hook.value.line)) tech.push({ name: "question hook", why: `opens with a question: "${dna.hook.value.line.slice(0, 60)}"`, source: "heard" });
  if (tech.length) dna.techniques = f(tech, tech.every((t) => t.source === "measured") ? "measured" : "heard", tech.map((t) => t.why).join("; "));
  return { ref: { id: ref.id || null, name: ref.name || null }, fields: dna, known: FIELDS.filter((k) => dna[k].source) };
}

module.exports = { build, FIELDS, CONF };
