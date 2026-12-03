// The Director's quality review: after the film is rendered (and has passed the technical check), a vision model looks
// at a few frames of every scene, in order, with what each scene was meant to show, and reports continuity (face, hair,
// clothes, places), motion and repetition, unexplained characters, ghosted transitions and the story's progression.
// It never regenerates anything by itself: the report names the scenes, and the user decides which one to remake.
// Costs well under a cent; if it fails, the film is still delivered (the technical check already passed).
const fs = require("fs");
const path = require("path");

const AREAS = ["characters", "continuity", "motion", "camera", "transitions", "story", "rendering"];
const SYS = [
  "You are the director and editor reviewing a finished short film made of AI-generated scenes. You get, for every scene in order, three frames (start, middle, end) and what the scene was meant to show.",
  "Judge the WHOLE film as one production: same characters (face, hair, clothes, body) unless the story explains a change; places and time that connect; characters who appear without being introduced; scenes that repeat each other or barely move (start and end frames nearly identical); long held close-ups; ghosted or double-exposed frames; whether each scene moves the story forward and the ending concludes it. Do not flag intentional story progression.",
  "Report only real problems a viewer would notice. Reply with ONLY JSON: {\"verdict\":\"good\"|\"fix\",\"summary\":\"one sentence\",\"scores\":{\"characters\":1-10,\"continuity\":1-10,\"motion\":1-10,\"camera\":1-10,\"transitions\":1-10,\"story\":1-10,\"rendering\":1-10},\"issues\":[{\"scene\":1,\"area\":\"motion\",\"problem\":\"short\",\"fix\":\"a sentence to add to that scene's prompt\"}]}. At most 6 issues, most important first; verdict \"fix\" only when a scene clearly needs remaking. A motion fix describes a complete physical action (walking, turning, reaching, interacting), never just blinking or a head tilt.",
].join(" ");

// three frames per scene from the finished film, small (cheap to look at)
async function frames(run, dir, file, scenes) {
  const out = [];
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i], pics = [];
    for (const p of [0.15, 0.5, 0.88]) {
      const name = `rv${i}_${pics.length}.jpg`;
      await run(["-y", "-ss", Math.max(0, s.start + s.length * p).toFixed(3), "-i", file, "-frames:v", "1", "-vf", "scale=256:-2", "-q:v", "5", name], dir);
      const f = path.join(dir, name);
      if (fs.existsSync(f)) { pics.push("data:image/jpeg;base64," + fs.readFileSync(f).toString("base64")); fs.rmSync(f, { force: true }); }
    }
    out.push(pics);
  }
  return out;
}

function parse(text, count) {
  const j = JSON.parse(String(text).slice(String(text).indexOf("{"), String(text).lastIndexOf("}") + 1));
  const scores = {};
  for (const a of AREAS) { const n = Math.round(Number(j.scores && j.scores[a])); if (n >= 1 && n <= 10) scores[a] = n; }
  const issues = (Array.isArray(j.issues) ? j.issues : []).map((x) => ({ scene: Math.round(Number(x.scene)), area: AREAS.includes(x.area) ? x.area : "story",
    problem: String(x.problem || "").slice(0, 200), fix: String(x.fix || "").slice(0, 300) })).filter((x) => x.scene >= 1 && x.scene <= count && x.problem).slice(0, 6);
  return { verdict: j.verdict === "fix" && issues.length ? "fix" : "good", summary: String(j.summary || "").slice(0, 240), scores, issues };
}

// scenes: [{ start, length, prompt }]; call(messages) -> text
async function review({ run, dir, file, scenes, call }) {
  const pics = await frames(run, dir, file, scenes);
  const content = [{ type: "text", text: `The film has ${scenes.length} scenes.` }];
  scenes.forEach((s, i) => {
    content.push({ type: "text", text: `SCENE ${i + 1} (${s.length.toFixed(1)} s), meant to show: ${String(s.prompt || "").slice(0, 500)}` });
    for (const url of pics[i]) content.push({ type: "image_url", image_url: { url } });
  });
  return parse(await call([{ role: "system", content: SYS }, { role: "user", content }]), scenes.length);
}

module.exports = { review, parse, AREAS };
