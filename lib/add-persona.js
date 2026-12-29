// Add Persona to Video: puts one of the owner's personas INTO an existing video, beside the people already in it
// (Swap replaces the person; Add keeps everyone and brings someone new in).
//
// The steps, each one real and in this order (routes/faceswap.js runs them):
//   1. frames   the clip is sampled across its whole length (ffmpeg, free) and the people in each frame are counted (face tracker, free)
//   2. scene    a vision model reads those frames, the persona's pictures and the owner's words, and writes a production plan:
//               what happens when, who is where, the camera, the light, where the persona enters, what they do, what may go wrong
//   3. previews 2 to 4 real frames of the clip are drawn again with the persona in place: the storyboard the owner approves
//   4. video    only after the owner approves: Kling O3 Edit rebuilds the clip with the persona as a character (@Element1)
//   5. check    measured, free: is the persona's face really there at the planned moments, are the original faces still there,
//               how much of the original picture survived, same length, sound kept. Nothing is remade without the owner asking.
//
// This file holds the parts that need no network: the agent's instructions, reading its answer, prices and the measured verdict.

// The owner's own words for the scene agent, kept as they wrote them (28 Dec). Only the answer format is added after it.
const AGENT = `VD0 — CINEMATIC SCENE UNDERSTANDING AGENT

You are an expert AI video director, cinematographer, spatial reasoning specialist and visual-effects supervisor.

Your responsibility is to understand an existing video and plan the realistic insertion of a selected AI persona.

You must treat the original video as the ground truth.

Your mission

Given:

* Original video.
* Selected persona reference images.
* Persona identity information.
* User’s natural language instructions.

Determine how the persona can realistically exist and interact within the original video.

Analysis requirements

Analyse the entire video using temporal sampling and additional frame inspection where necessary.

Never assume that one frame represents the entire video.

Identify all relevant people, objects, locations, movements, interactions and camera changes.

Track the existing characters across the video.

Understand their:

* Position.
* Body orientation.
* Movement.
* Actions.
* Facial direction.
* Interactions.
* Changes in posture.

Determine where and when the new persona should appear.

Understand the physical environment and identify possible interaction points.

Cinematic reasoning

Think like a professional film director.

Determine:

* Best entry point.
* Natural character positioning.
* Appropriate body posture.
* Movement trajectory.
* Interaction timing.
* Camera-relative positioning.
* Lighting compatibility.
* Depth and occlusion.
* Physical contact with objects.
* Natural exit or final positioning.

Do not force an action into a scene if it is physically implausible.

Persona identity preservation

Use the selected persona as the identity reference.

Preserve facial identity, hairstyle, skin appearance, distinctive facial characteristics and body proportions.

Clothing should follow the user’s instructions or the approved persona reference.

Never substitute a different person.

Original footage preservation

Preserve all original characters and their movements.

Do not unnecessarily modify:

* Faces.
* Clothing.
* Background.
* Furniture.
* Architecture.
* Objects.
* Camera movement.
* Lighting.
* Audio.

Only propose changes necessary to introduce the requested persona.

Production planning

Create a detailed chronological timeline.

For every segment specify:

* Start and end time.
* Original scene description.
* Persona position.
* Persona action.
* Body orientation.
* Interaction.
* Camera requirements.
* Lighting requirements.
* Occlusion requirements.
* Expected generation difficulties.

Preview generation instructions

Select the most important representative moments.

Generate a coherent storyboard using the original video frames and persona reference images.

Every preview must represent a real moment in the original video’s timeline.

All preview frames must maintain the same identity and consistent spatial relationships.

Do not generate unrelated artistic interpretations.

Final response

Return:

1. Video understanding summary.
2. Existing character analysis.
3. Scene and camera analysis.
4. Persona insertion strategy.
5. Detailed chronological production timeline.
6. Persona appearance and placement.
7. Physical interaction plan.
8. Technical generation requirements.
9. Potential visual problems.
10. Storyboard frame specifications.
11. Confidence and unresolved uncertainties.

Do not initiate full video generation.

Your responsibility ends when a complete production plan and storyboard specifications are ready for preview and user approval.`;

// what the app needs back, in the same order as the agent's eleven parts, so the page can show it and the video step can use it
const FORMAT = (n, secs) => `

ANSWER FORMAT (for the app that reads your answer)
Answer with one JSON object only, no other text. Times are seconds from the start of the video (0 to ${secs.toFixed(1)}). Write every text in plain, short English for a non-technical owner.
{
  "feasible": true or false (false only when the request cannot happen in this video at all),
  "problem": "" or why it cannot happen as asked,
  "alternative": "" or a realistic version of the request that this video allows, written as an instruction the owner could send,
  "summary": "1. what happens in the video, two sentences",
  "people": [{"who": "2. a short label like 'the man in the blue shirt'", "where": "where in the frame", "doing": "what they do over time"}],
  "scene": {"place": "3. the location and objects that matter", "camera": "static | panning | tilting | zooming | tracking | handheld | moving around", "cameraNote": "how it moves and when", "light": "direction, softness and colour of the light", "space": "where there is free room for the persona"},
  "strategy": "4. how the persona is brought in, one or two sentences",
  "timeline": [{"from": 0, "to": 0, "scene": "5. what the original shows", "persona": "where the persona is", "action": "what the persona does", "facing": "body orientation", "interaction": "with whom or what", "camera": "", "light": "", "occlusion": "what is in front of the persona, if anything", "difficulty": ""}],
  "persona": {"look": "6. appearance kept from the pictures", "clothing": "what they wear", "entry": "where and when they come in", "final": "where they end", "scale": "how big next to the others"},
  "interaction": "7. the physical plan: contact with people, seats, objects",
  "technical": ["8. what the video model must keep or do"],
  "risks": ["9. what could look wrong"],
  "storyboard": [${Array.from({ length: n }, () => '{"at": <seconds>, "moment": "10. what this frame shows", "persona": "exactly where the persona is in this frame and what they are doing, left/right/centre, near/far"}').join(", ")}],
  "confidence": 0 to 1,
  "uncertain": ["11. what you could not tell"]
}
The storyboard has exactly ${n} frames, in time order, at real moments of this video, covering the persona's entry, the main interaction and their final position. Do not invent actions the owner did not ask for.`;

const clampNum = (x, lo, hi, d = lo) => { x = Number(x); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
const txt = (x, n = 300) => String(x == null ? "" : x).replace(/\s+/g, " ").trim().slice(0, n);
const list = (x, n = 6, m = 200) => (Array.isArray(x) ? x : []).map((v) => txt(v, m)).filter(Boolean).slice(0, n);

// how many preview frames: the owner asked for 2 to 4, picked by the length of the clip (no setting to choose)
const previewCount = (secs) => (secs <= 6 ? 2 : secs <= 10 ? 3 : 4);

// the moments the scene agent is shown: spread across the whole clip, about two a second, at most 10
function sampleTimes(secs, max = 10) {
  const n = Math.max(2, Math.min(max, Math.round(secs * 2)));
  return Array.from({ length: n }, (_, i) => +(((i + 0.5) * secs) / n).toFixed(2));
}

// the agent's answer, checked and kept inside the clip: bad times are pulled into the video, the storyboard has the planned count
function readPlan(raw, secs, n) {
  let j = raw;
  if (typeof raw === "string") { try { j = JSON.parse((raw.match(/\{[\s\S]*\}/) || ["{}"])[0]); } catch { j = {}; } }
  if (!j || typeof j !== "object") j = {};
  const t = (x, d) => +clampNum(x, 0, Math.max(0, secs - 0.05), d).toFixed(2);
  const timeline = (Array.isArray(j.timeline) ? j.timeline : []).slice(0, 12).map((s) => {
    const from = t(s && s.from, 0), to = Math.max(from, t(s && s.to, secs));
    return { from, to, scene: txt(s.scene), persona: txt(s.persona), action: txt(s.action), facing: txt(s.facing, 120), interaction: txt(s.interaction, 200), camera: txt(s.camera, 160), light: txt(s.light, 160), occlusion: txt(s.occlusion, 160), difficulty: txt(s.difficulty, 200) };
  }).sort((a, b) => a.from - b.from);
  // the storyboard: the agent's moments when it gave them, otherwise spread evenly; always n frames, in order, not on top of each other
  let board = (Array.isArray(j.storyboard) ? j.storyboard : []).map((f) => ({ at: t(f && f.at, NaN), moment: txt(f && f.moment, 200), persona: txt(f && f.persona, 260) })).filter((f) => Number.isFinite(f.at));
  board.sort((a, b) => a.at - b.at);
  board = board.filter((f, i) => !i || f.at - board[i - 1].at >= Math.min(0.4, secs / (n * 2)));
  while (board.length < n) { // missing moments are filled where the plan has the persona, or evenly
    const at = +(((board.length + 0.5) * secs) / n).toFixed(2), seg = timeline.find((s) => at >= s.from && at <= s.to);
    board.push({ at, moment: seg ? seg.scene : "", persona: seg ? [seg.persona, seg.action].filter(Boolean).join(", ") : "" });
    board.sort((a, b) => a.at - b.at);
  }
  board = board.slice(0, n);
  const sc = j.scene && typeof j.scene === "object" ? j.scene : {}, pe = j.persona && typeof j.persona === "object" ? j.persona : {};
  return {
    feasible: j.feasible !== false, problem: txt(j.problem, 400), alternative: txt(j.alternative, 400),
    summary: txt(j.summary, 500),
    people: (Array.isArray(j.people) ? j.people : []).slice(0, 6).map((p) => ({ who: txt(p && p.who, 80), where: txt(p && p.where, 120), doing: txt(p && p.doing, 200) })).filter((p) => p.who),
    scene: { place: txt(sc.place), camera: txt(sc.camera, 40) || "static", cameraNote: txt(sc.cameraNote, 200), light: txt(sc.light, 200), space: txt(sc.space, 200) },
    strategy: txt(j.strategy, 400), timeline,
    persona: { look: txt(pe.look, 200), clothing: txt(pe.clothing, 160), entry: txt(pe.entry, 200), final: txt(pe.final, 200), scale: txt(pe.scale, 120) },
    interaction: txt(j.interaction, 300), technical: list(j.technical), risks: list(j.risks), storyboard: board,
    confidence: +clampNum(j.confidence, 0, 1, 0.5).toFixed(2), uncertain: list(j.uncertain, 4),
  };
}

// the scene agent's message: its instructions, the owner's words, the frames with their times, the persona's pictures
function agentMessages({ secs, frames, persona, action, faces, n, W, H }) {
  const content = [{ type: "text", text: `${AGENT}${FORMAT(n, secs)}

THIS JOB
Video: ${secs.toFixed(1)} s, ${W || "?"}x${H || "?"}, ${frames.length} frames sampled across the whole video (times below).
A video with no people in it (a park, a street, a room) is fine: the persona is then the only person in the scene, so never call an empty scene a problem.
${faces ? "People counted by a face detector in each sampled frame: " + faces.map((c, i) => `${frames[i] ? frames[i].at : "?"} s: ${c}`).join(", ") + ".\n" : ""}Selected persona: ${persona.name}${persona.bio ? " (" + persona.bio + ")" : ""}. Their reference pictures follow the video frames.
The owner's instructions: "${txt(action, 600)}"` }];
  frames.forEach((f) => content.push({ type: "text", text: `Video frame at ${f.at} s:` }, { type: "image_url", image_url: { url: f.url } }));
  persona.pictures.forEach((u, i) => content.push({ type: "text", text: `Persona reference ${i + 1} (${persona.name}):` }, { type: "image_url", image_url: { url: u } }));
  return [{ role: "user", content }];
}

// one storyboard frame: the real frame of the video with the persona drawn in, as the plan says, nothing else changed
function previewPrompt(plan, f, persona) {
  return "Edit image 1, a real frame from a video at " + f.at + " s. Add the person from image 2 into this scene as a real person who was filmed there: " +
    (f.persona || plan.strategy || "beside the people already there") + ". " +
    "Keep image 1 exactly as it is everywhere else: every person already in it (same face, body, clothes, pose and place), the room, the objects, the framing and the light. Do not move, remove or change anyone. " +
    "The new person is " + persona.name + " from image 2: the same face, hair, skin tone and body shape" + (plan.persona.clothing ? ", wearing " + plan.persona.clothing : ", wearing what they wear in image 2") + ". " +
    "Match the scene: correct size for their distance from the camera, feet or body resting on the floor or seat, the same light direction and colour as image 1, a soft shadow where they touch the ground, and anything in front of them hides them. " +
    "Realistic, unedited phone-camera footage, natural skin, the same sharpness and grain as image 1.";
}

// the video step's instruction to Kling: the change first, then what must stay, the way its own examples are written
function videoPrompt(plan, action, persona) {
  const steps = plan.timeline.filter((s) => s.action || s.persona).slice(0, 5)
    .map((s) => `${s.from.toFixed(0)}-${s.to.toFixed(0)}s: ${[s.persona, s.action, s.interaction].filter(Boolean).join(", ")}`).join("; ");
  const p = "Add the person from @Element1 into @Video1 as a new person in the scene. " + txt(action, 240) + ". " +
    (steps ? "Timing: " + steps + ". " : (plan.persona.entry ? "They come in " + plan.persona.entry + ". " : "")) +
    "The new person keeps @Element1's face, hair, skin tone and body exactly" + (plan.persona.clothing ? " and wears " + plan.persona.clothing : "") + ". " +
    "Everyone already in @Video1 stays exactly as they are: the same faces, bodies, clothes, movements and lip movement. Keep the room, the objects, the light and the camera movement of @Video1. " +
    "The new person is the right size for their place, stands or sits on real surfaces, casts shadows that match the light, and is hidden by anything in front of them. It must look like real, unedited footage with no flicker.";
  return p.slice(0, 1500);
}

// prices (dollars), from the same numbers the swap uses; the page shows them on the buttons before anything is paid
const PRICES = {
  scene: () => Number(process.env.ADD_SCENE_PRICE || 0.03),          // the vision model reading ~10 frames and 2-3 pictures
  preview: () => Number(process.env.SWAP_FACE_PIC_PRICE || 0.07),    // one picture edit, the same model and price as the swap's face picture
  videoPerSec: () => Number(process.env.SWAP_KLING_PRICE || 0.126),  // Kling O3 Edit
};
const planCost = (secs) => +(PRICES.scene() + PRICES.preview() * previewCount(secs)).toFixed(3);
const previewsCost = (secs) => +(PRICES.preview() * previewCount(secs)).toFixed(3);
const videoCost = (secs) => +(PRICES.videoPerSec() * Math.max(3, Math.ceil(secs))).toFixed(3);

// the measured check after the video is made (all numbers come from the face tracker, ffmpeg and the files, nothing is judged by eye)
//   frames: [{at, identity (persona match 0-1 or null), faces (in the new video), was (faces in the original)}]
//   ssim: how alike the new video is to the original overall (0-1); secs/outSecs: lengths; sound/outSound: audio present
function judge({ frames = [], ssim = null, secs = 0, outSecs = 0, sound = false, outSound = false }) {
  const notes = [], seen = frames.filter((f) => f.identity != null);
  const found = seen.filter((f) => f.identity >= 0.363).length; // SFace's own line for "the same person"
  const kept = frames.filter((f) => f.was > 0 && f.faces >= f.was).length, hadFaces = frames.filter((f) => f.was > 0).length;
  let verdict = "good";
  if (!seen.length) notes.push("The persona's face could not be measured (faces too small or turned away), so check it by eye.");
  else if (found === 0) { verdict = "failed"; notes.push("The persona was not found in any of the planned moments: the video model most likely left them out."); }
  else if (found < seen.length) { verdict = "check"; notes.push(`The persona was found in ${found} of ${seen.length} planned moments.`); }
  if (hadFaces && kept < hadFaces) { if (verdict === "good") verdict = "check"; notes.push(`Someone from the original video looks missing or changed in ${hadFaces - kept} of ${hadFaces} moments.`); }
  if (ssim != null && ssim < 0.45) { if (verdict === "good") verdict = "check"; notes.push("Much of the original picture changed (" + Math.round(ssim * 100) + "% alike), more than adding one person should."); }
  if (outSecs && Math.abs(outSecs - secs) > 0.6) { if (verdict === "good") verdict = "check"; notes.push(`The new video is ${outSecs.toFixed(1)} s long instead of ${secs.toFixed(1)} s.`); }
  if (sound && !outSound) { if (verdict === "good") verdict = "check"; notes.push("The original sound is missing."); }
  if (verdict === "good") notes.push("The persona is in every planned moment and the original people are still there.");
  return { verdict, found, measured: seen.length, kept, hadFaces, ssim: ssim == null ? null : +ssim.toFixed(3), notes };
}

module.exports = { AGENT, FORMAT, previewCount, sampleTimes, readPlan, agentMessages, previewPrompt, videoPrompt, PRICES, planCost, previewsCost, videoCost, judge };
