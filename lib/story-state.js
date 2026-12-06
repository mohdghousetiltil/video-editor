// The story's persistent scene state. A video model is given one shot at a time and knows nothing of the others, so each
// shot's prompt is given what the audience has already seen: where everyone and everything stood when the last shot ended,
// what has changed (blank cloth to printed cloth), what already happened and what the next shot must set up.
// Free: it only reads the plan (the beats' object changes, each shot's start and end, and the continuity rules of
// lib/intelligence/continuity.js). Nothing is guessed: a line is written only for what the plan actually says.
const continuity = require("./intelligence/continuity");
const { share } = require("./narrative");

const clean = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const lower = (s) => { s = clean(s); return /^(The|A|An|By|He|She|They|It|As|When|Then|Both)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; };
const dot = (s) => clean(s).replace(/[.;,\s]+$/, "");

// the state going into shot i (what the viewer already knows) and what it must hand on
function track(plan) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [], beats = Array.isArray(plan.beats) ? plan.beats : [];
  const cast = (plan.characters || []).map((c) => c.name).filter(Boolean);
  const graph = shots.length ? continuity.sceneGraph(plan) : { shots: [] };
  const objects = {}; // item -> { state, since }  (only what the beats say changes)
  const done = [];    // the events already shown
  const out = [], seenBeat = new Set();
  shots.forEach((s, i) => {
    const prev = shots[i - 1], row = graph.shots[i] || {}, b = beats[(Number(s.beat) || 0) - 1] || null;
    const lines = [];
    // 1. where the last shot left everyone: this shot starts there, unless it is a cut to somewhere else
    // (when the shot states its own start and it disagrees with that, the plan is asked about it instead: see narrative.review "match")
    if (prev && (s.continues || (prev.scene && s.scene && prev.scene === s.scene)) && clean(prev.to) && (!clean(s.from) || share(prev.to, s.from) >= 0.25)) lines.push(`This shot starts exactly where the previous one ended: ${dot(prev.to)}.`);
    // 2. what is held, worn, where it happens: the continuity rules, same scene only
    if (row.inherits) lines.push(row.inherits.replace(/^Continuity from the previous shot: /, "Same as before: ").replace(/\.$/, "") + ".");
    // 3. objects that change: the state they are in now, and the change if this beat is the one that makes it
    const changing = [];
    if (b) for (const c of b.changes || []) {
      if (!seenBeat.has(b.no)) changing.push(`the ${c.item} goes from ${dot(c.before) || "its first state"} to ${dot(c.after) || "its new state"} in this shot, and the viewer sees how`);
      const same = Object.keys(objects).find((k) => k !== c.item && share(k, c.item) >= 0.6); // the planner named one thing two ways
      objects[same || c.item] = { state: c.after || c.before, beat: b.no };
    }
    const first = !!b && !seenBeat.has(b.no);
    for (const [item, o] of Object.entries(objects)) if (!(first && o.beat === b.no)) lines.push(`The ${item} now looks like this: ${dot(o.state)}.`);
    if (changing.length) lines.push(`Change: ${changing.join("; ")}.`);
    // 3b. the printed design is one fixed thing: the same words in every shot that shows it
    const dz = plan.design && plan.design.text;
    if (dz && /\b(print(ed|s)?|design|pattern|mark|smear|stain|stamp(ed)?|shirts?|cloth)\b/i.test(`${s.prompt || ""} ${b ? b.event : ""}`)) lines.push(`The printed design is always exactly this: ${dot(dz)}. Never draw a different pattern; while it is only an accidental stain it is a rough smear of this same shape.`);
    // 3c. a flash-forward is announced and left; the shot after it comes back with a visible cue
    if (b && b.flashback && !seenBeat.has(b.no)) lines.push("This is a FLASH-FORWARD preview of the ending: show a clear on-screen marker (a soft glow, a title or a fade) so the audience knows it is not happening now, and end on a fade out.");
    const pb = prev ? beats[(Number(prev.beat) || 0) - 1] : null;
    if (pb && pb.flashback && (!b || b.no !== pb.no)) lines.push("This shot returns to the earlier moment before the preview: open with a clear time cue (fade in, a title such as \"Earlier that day\") and an establishing view of the workshop.");
    // 3d. the physical chain this shot must show, in order, with the contact and the result
    if (b && (b.steps || []).length && first) lines.push(`Show these steps in this order, each causing the next, with every contact visible: ${b.steps.map((x, k) => `${k + 1}) ${dot(x)}`).join("; ")}. Show where hand or foot touches the object, how the object moves, and what it looks like afterwards.`);
    // 4. the beat's event and motivation: what this shot tells, and why the character acts
    if (first && b.why) lines.push(`Why: ${dot(b.why)}.`);
    // 5. what already happened, and what the next shot picks up
    if (done.length) lines.push(`Already shown: ${done.slice(-2).map((e) => lower(dot(e))).join("; ")}.`);
    const nextShot = shots[i + 1], nb = nextShot ? beats[(Number(nextShot.beat) || 0) - 1] : null;
    if (nb && (!b || nb.no !== b.no) && clean(nb.event)) lines.push(`Next the story shows: ${lower(dot(nb.event))}, so end this shot ready for that.`);
    if (b && !seenBeat.has(b.no)) { seenBeat.add(b.no); if (clean(b.event)) done.push(b.event); }
    out.push({ note: clean(lines.join(" "), 1300), objects: Object.fromEntries(Object.entries(objects).map(([k, v]) => [k, v.state])), done: done.slice(), heldBy: row.endsWith ? row.endsWith.holding : {}, ends: clean(s.to) });
  });
  return out;
}

module.exports = { track };
