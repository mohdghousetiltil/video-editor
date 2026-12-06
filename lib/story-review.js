// The creative evaluation of a FINISHED film: did it tell its story? Kept apart from technical quality control (a file can
// be flawless and still say nothing) and from the AI's and the viewer's opinions. Free: it reads what was planned (the
// story beats, which shot tells which, what each depends on) together with what ffmpeg measured in the real render (how
// much each shot's picture changes over its beginning, middle and end).
//
// A planned event is NOT a shown event. Every story event is kept in separate stages:
//   planned   the plan has it
//   assigned  which shot is meant to show it (a tag on a shot, nothing more)
//   generated the shot exists in the film
//   verified  somebody or something LOOKED at the footage and says it is visibly shown: "yes" | "partly" | "no" | "unknown"
// "verified" comes only from the optional AI review of the footage (when it is switched on) or from a person pressing
// "seen" / "not shown". With neither it stays "unknown": a beat label, a payoff tag or a prompt is never counted as proof.
//
//   evaluate({ beats, shots, motion, issues, between, verify }) -> { state, events, questions, counts, summary }
//   verdict: "yes" | "partly" | "no" | "unknown"
const { shotsOf, ancestors, share } = require("./narrative");
const STILL = 0.6;     // mean frame-to-frame change below this over a third of a shot reads as stopped (lib/review.js)
const SLOW = 1.2;      // below this (measured the same way, 12 frames a second) the picture barely changes: a pose, not an action
const MOVES = ["hook", "situation", "goal"];
const EVENTS = ["incident", "discovery", "turn", "escalation"];
const ENDS = ["payoff", "resolution"];

const list = (a) => a.join(", ");
// how a shot moved: "moving", "partly" (one third barely changes) or "held" (two or three thirds barely change); null when not measured
function movement(thirds) {
  if (!Array.isArray(thirds) || thirds.length !== 3) return null;
  const still = thirds.filter((x) => x < SLOW).length;
  return still === 0 ? "moving" : still === 1 ? "partly" : "held";
}

// every story event with its stages. verify = { ai: [{ beat, seen, shot, evidence, changes }], human: { "<beat>": "yes" | "no" } }
function events(beats, shots, verify = {}) {
  const human = (verify && verify.human) || {}, ai = Array.isArray(verify && verify.ai) ? verify.ai : [];
  return beats.map((b) => {
    const at = shotsOf(shots, b.no), h = human[b.no] || human[String(b.no)], a = ai.find((x) => x.beat === b.no);
    const by = h === "yes" || h === "no" ? "person" : a ? "AI review" : null;
    // a reviewer who lists something that does not match the plan has not confirmed the event
    const seen = h === "yes" ? "yes" : h === "no" ? "no" : a ? (a.seen === "yes" && a.differs ? "partly" : a.seen) : "unknown";
    const status = !at.length ? "missing" : seen === "yes" ? "verified" : seen === "partly" ? "partly shown" : seen === "no" ? "not shown" : "unverified";
    // the reviewer may name an object differently: match by name, then by wording, then (same count) by position
    const theirs = (a && a.changes) || [];
    const changes = (b.changes || []).map((c, k) => ({ item: c.item, before: c.before, after: c.after, seen: h === "yes" ? "yes" : h === "no" ? "no" : (theirs.find((x) => x.item === c.item) || theirs.find((x) => share(x.item, c.item) >= 0.5) || (theirs.length === b.changes.length ? theirs[k] : null) || {}).seen || "unknown" }));
    return { no: b.no, purpose: b.purpose, event: b.event, essential: b.essential !== false, needs: b.needs || [], evidenceNeeded: b.evidence || "",
      planned: true, assigned: at.map((i) => i + 1), generated: at.length > 0, verified: seen, by, status,
      note: !at.length ? "No shot was made to show this event." : by ? (a && a.evidence && !h ? `${a.at ? a.at + ": " : ""}${a.evidence}${a.differs ? ` Differs from the plan: ${a.differs}` : ""} (a model's reading of the footage, not proof)` : `${by === "person" ? "You" : "The AI review"} marked it ${seen === "yes" ? "seen" : seen === "no" ? "not shown" : seen}.`) : `Planned and given to shot${at.length > 1 ? "s" : ""} ${list(at.map((i) => i + 1))}, but nobody has checked the footage yet.`,
      changes };
  });
}

function evaluate({ beats = [], shots = [], motion = [], issues = [], between = [], verify = {}, design = null } = {}) {
  const n = shots.length, q = [], mv = shots.map((_, i) => movement(motion[i]));
  const measured = mv.filter(Boolean).length;
  const ask = (id, question, verdict, note, at = []) => q.push({ id, question, verdict, note, shots: at.map((i) => i + 1) });
  if (!n) return { state: "unavailable", questions: [], events: [], summary: "There are no shots to judge." };
  const ev = events(beats, shots, verify);
  const of = (no) => ev.find((e) => e.no === no);
  // what a group of events adds up to: a verdict only from what was verified
  const judge = (group) => {
    if (!group.length) return "unknown";
    if (group.some((e) => e.status === "missing" || e.status === "not shown")) return "no";
    if (group.every((e) => e.status === "verified")) return "yes";
    if (group.some((e) => e.status === "partly shown")) return "partly";
    return "unknown";
  };
  const state = (group) => group.map((e) => `${e.purpose}: ${e.status}`).join("; ");
  const unchecked = "Not yet checked against the footage: turn on the AI story review in Settings, or mark it yourself below.";

  // 1. does the opening establish the situation? (the first shot's own event)
  const first = of(Number(shots[0].beat));
  if (!beats.length) ask("opening", "Does the opening establish the situation?", "unknown", "This film was planned without story beats, so what the opening should tell is not known.", [0]);
  else if (!first) ask("opening", "Does the opening establish the situation?", "no", "The first shot tells no story beat.", [0]);
  else ask("opening", "Does the opening establish the situation?", !MOVES.includes(first.purpose) ? (judge([first]) === "unknown" ? "unknown" : "partly") : judge([first]),
    `Shot 1 is meant to show the "${first.purpose}" beat. ${first.status === "unverified" ? unchecked : first.note}${mv[0] === "held" ? " Its picture is almost still for most of the shot." : ""}`, [0]);

  // 2. is the main incident visible? (the footage, not the plan)
  const evBeats = ev.filter((e) => EVENTS.includes(e.purpose));
  if (!beats.length) ask("incident", "Is the main incident visible?", "unknown", "No story beats to compare with.");
  else if (!evBeats.length) ask("incident", "Is the main incident visible?", "no", "The plan has no incident, discovery or turn to show.");
  else ask("incident", "Is the main incident visible?", judge(evBeats), `${state(evBeats)}. ${evBeats.every((e) => e.status === "unverified") ? unchecked : ""}`.trim(), evBeats.flatMap((e) => e.assigned.map((i) => i - 1)));

  // 3. are the actions understandable? A shot whose picture is held for most of its length cannot show an action.
  const held = mv.map((m, i) => (m === "held" ? i : -1)).filter((i) => i >= 0);
  if (!measured) ask("actions", "Are the actions understandable?", "unknown", "The motion in the shots could not be measured.");
  else ask("actions", "Are the actions understandable?", !held.length ? "yes" : held.length === 1 ? "partly" : "no", held.length ? `In shot${held.length > 1 ? "s" : ""} ${list(held.map((i) => i + 1))} the picture is almost still for most of the shot, so the planned action is not played out. (Movement is measured; whether it is the right action is not.)` : "Every shot keeps moving through most of its length. (This measures movement, not whether it is the planned action.)", held);

  // 4. does each shot advance the story? (structure of the plan: every beat has a shot, no shot repeats one)
  if (!beats.length) ask("advance", "Does each shot advance the story?", "unknown", "No story beats to compare with.");
  else {
    const none = shots.map((s, i) => (Number(s.beat) ? -1 : i)).filter((i) => i >= 0);
    const seen = new Set(), dup = [];
    shots.forEach((s, i) => { const b = Number(s.beat); if (!b) return; if (seen.has(b) && !s.continues) dup.push(i); seen.add(b); });
    const bad = [...none, ...dup];
    const missing = ev.filter((e) => e.status === "missing");
    ask("advance", "Does each shot advance the story?", !bad.length && !missing.length ? "yes" : bad.length + missing.length <= 1 ? "partly" : "no",
      [none.length && `Shot${none.length > 1 ? "s" : ""} ${list(none.map((i) => i + 1))} tell no beat.`, dup.length && `Shot${dup.length > 1 ? "s" : ""} ${list(dup.map((i) => i + 1))} repeat a beat already told.`, missing.length && `${missing.length} event${missing.length > 1 ? "s were" : " was"} never given a shot (${list(missing.map((e) => e.purpose))}).`].filter(Boolean).join(" ") || "Each shot is planned to tell a different event. (A plan, not proof that the footage shows it.)", bad);
  }

  // 5. are the essential events in the right order? (cause before effect, from the plan's own dependencies)
  if (beats.length) {
    const wrong = [];
    for (const e of ev) { if (e.status === "missing" || (beats[e.no - 1] || {}).flashback) continue; for (const d of ancestors(beats, e.no)) { const p = of(d); if (p && p.assigned.length && e.assigned[0] <= p.assigned[0] && e.assigned[0] !== p.assigned[0]) wrong.push(`${e.purpose} (shot ${e.assigned[0]}) comes before ${p.purpose} (shot ${p.assigned[0]}) which it depends on`); } }
    ask("order", "Does each event come after the events that cause it?", wrong.length ? "no" : ev.some((e) => e.needs.length) ? "yes" : "unknown", wrong.length ? wrong.join("; ") + "." : ev.some((e) => e.needs.length) ? "Every event is shown after the events it depends on (checked on the plan; the rendered order follows the shot order)." : "The plan states no dependencies between events, so the order cannot be checked.", []);
  }

  // 6. are the essential events shown on screen at all? (verified only)
  const essential = ev.filter((e) => e.essential);
  if (beats.length) {
    const v = judge(essential), ok = essential.filter((e) => e.status === "verified").length;
    ask("events", "Are the essential events visibly shown?", v, v === "unknown" ? `0 of ${essential.length} essential events verified. ${unchecked}` : `${ok} of ${essential.length} essential events verified on screen. ${essential.filter((e) => e.status !== "verified").map((e) => `${e.purpose}: ${e.status}`).join("; ")}`.trim(), essential.filter((e) => e.status === "not shown" || e.status === "missing").flatMap((e) => e.assigned.map((i) => i - 1)));
  }

  // 7. do characters and objects keep their continuity? (only what is measured; faces and clothes need the AI review)
  const jumps = between.filter((x) => x && (x.severity === "fail" || x.severity === "warning"));
  ask("continuity", "Do characters and objects keep their continuity?", jumps.length ? (jumps.length > 2 ? "no" : "partly") : "unknown",
    jumps.length ? `The cuts have ${jumps.length} measured problem${jumps.length > 1 ? "s" : ""}: ${list(jumps.slice(0, 3).map((x) => `${x.problem} (shot ${x.shot})`))}.` : "No jump was measured at the cuts. Whether faces, clothes and objects stay the same is judged only by the AI visual review or by you.", jumps.map((x) => (x.shot || 1) - 1));

  // 8. object changes shown happening
  const withChanges = ev.filter((e) => e.changes.length);
  if (withChanges.length) {
    const all = withChanges.flatMap((e) => e.changes.map((c) => ({ ...c, no: e.no })));
    const bad = all.filter((c) => c.seen === "no"), good = all.filter((c) => c.seen === "yes");
    ask("changes", "Are the object changes actually shown?", bad.length ? "no" : good.length === all.length ? "yes" : good.length ? "partly" : "unknown",
      bad.length ? `Not shown: ${list(bad.map((c) => `${c.item} (${c.before || "?"} to ${c.after || "?"})`))}.` : good.length === all.length ? "Every planned change was seen." : `${good.length} of ${all.length} planned changes verified (${list(all.map((c) => c.item))}). A prompt that says an object changes is not proof that it did.`);
  }

  // 9. is the animation genuinely moving?
  if (!measured) ask("motion", "Is the animation genuinely moving?", "unknown", "The motion in the shots could not be measured.");
  else {
    const thirds = motion.filter((t) => Array.isArray(t) && t.length === 3).flat(), share = thirds.filter((x) => x >= SLOW).length / Math.max(1, thirds.length);
    ask("motion", "Is the animation genuinely moving?", share >= 0.8 ? "yes" : share >= 0.55 ? "partly" : "no", `${Math.round(share * 100)}% of the film (measured in thirds of every shot) changes from frame to frame.`, held);
  }

  // 10. repeated shots (measured: two shots whose pictures look the same)
  const same = issues.filter((x) => x.area === "camera").map((x) => x.scene - 1);
  ask("repeats", "Do shots repeat unnecessarily?", same.length ? "no" : "yes", same.length ? `Shot${same.length > 1 ? "s" : ""} ${list(same.map((i) => i + 1))} look like an earlier shot.` : "No two shots look the same.", same);

  // 10b. the chain the story is about. Every answer comes from verified events (AI review or a person), never from a beat label.
  if (beats.length) {
    const by = (purposes) => ev.filter((e) => purposes.includes(e.purpose)), seconds = (e) => e.assigned.reduce((a, i) => a + (Number((shots[i - 1] || {}).seconds) || 0), 0);
    const firstAt = (e) => (e.assigned.length ? Math.min(...e.assigned) : Infinity);
    const inc = by(["incident"]), dis = by(["discovery"]), exp = by(["experiment", "turn"]), prod = by(["production", "escalation"]), pay = by(ENDS);
    const stepsNote = inc[0] && (beats[inc[0].no - 1].steps || []).length ? ` The plan lists ${beats[inc[0].no - 1].steps.length} physical steps for it (${seconds(inc[0])} s of footage).` : "";
    if (inc.length) ask("cause", "Does the accident visibly cause the unexpected print?", judge(inc), `${state(inc)}.${stepsNote} ${inc.every((e) => e.status === "unverified") ? unchecked : "The reviewer must have seen the contact and the mark it left, not only a fall."}`.trim(), inc.flatMap((e) => e.assigned.map((i) => i - 1)));
    if (inc.length && dis.length) { const ok = firstAt(dis[0]) > firstAt(inc[0]); ask("discovery", "Does the discovery visibly follow the accident?", !ok ? "no" : judge(dis), `${ok ? "" : "The discovery is shown before the accident. "}${state(dis)}. ${dis.every((e) => e.status === "unverified") ? unchecked : ""}`.trim(), dis.flatMap((e) => e.assigned.map((i) => i - 1))); }
    if (exp.length && prod.length) { const ok = firstAt(exp[exp.length - 1]) < firstAt(prod[prod.length - 1]) && firstAt(exp[0]) < firstAt(prod[0]); ask("experiment", "Does experimentation visibly come before production?", !ok ? "no" : judge([...exp, ...prod]), `${ok ? "" : "Production is shown before the first test. "}${state([...exp, ...prod])}. ${[...exp, ...prod].every((e) => e.status === "unverified") ? unchecked : ""}`.trim(), [...exp, ...prod].flatMap((e) => e.assigned.map((i) => i - 1))); }
    // the printed design must be the same in the accident, the test and the finished shirts: only a reader of the footage can say
    const dv = verify && verify.design, dh = verify && verify.designHuman;
    if (design && design.text || dv || dh) {
      const kept = dh === "yes" || dh === "no" ? dh : dv ? dv.kept : null, byWho = dh ? "A person" : dv ? "The AI review (a model's reading, not proof)" : "";
      ask("design", "Does the final product keep the design that was discovered?", kept === "yes" || kept === "no" || kept === "partly" ? kept : "unknown", kept ? `${byWho} says: ${kept === "yes" ? "the same design appears in the accident, the test and the finished shirts" : kept === "no" ? "the finished shirts do not show the discovered design" : "it is close but not identical"}${dv && dv.evidence && !dh ? `. ${dv.evidence}` : ""}. The plan's design: ${design ? design.text : "not recorded"}.` : `The plan's design: ${design.text}. Not yet checked against the footage: the AI story review or your own look is the only way to confirm that every shot shows this same design.`);
    }
    if (pay.length) { const p = pay[pay.length - 1], sec = seconds(p), longEnough = sec >= 5; ask("presentation", "Does the final presentation actually occur, with enough time on screen?", !longEnough && judge([p]) === "yes" ? "partly" : judge([p]), `${state([p])}. The ending has ${sec} s on screen${longEnough ? "" : " (under 5 s is too brief to read the collection, the reactions and the final picture)"}. ${p.status === "unverified" ? unchecked : ""}`.trim(), p.assigned.map((i) => i - 1)); }
  }

  // 11. does the ending deliver the payoff? (the payoff event itself, verified; a payoff tag on the last shot is only a plan)
  const lastShot = shots[n - 1], payoff = [...ev].reverse().find((e) => ENDS.includes(e.purpose));
  if (!beats.length) ask("ending", "Does the ending deliver the promised payoff?", "unknown", "No story beats to compare with.", [n - 1]);
  else if (!payoff) ask("ending", "Does the ending deliver the promised payoff?", "no", "The plan has no payoff or resolution beat.", [n - 1]);
  else {
    const lastTells = payoff.assigned.includes(n);
    const v = judge([payoff]);
    ask("ending", "Does the ending deliver the promised payoff?", !lastTells && v === "yes" ? "partly" : v,
      `Planned: the "${payoff.purpose}" beat, given to shot${payoff.assigned.length > 1 ? "s" : ""} ${payoff.assigned.length ? list(payoff.assigned) : "(none)"}. ${payoff.status === "unverified" ? unchecked : `Footage: ${payoff.status}. ${payoff.note}`}${lastTells ? "" : " The last shot is not the one planned to show it."}${mv[n - 1] === "held" ? " The last shot is held almost still." : ""}`, [n - 1]);
  }

  const no = q.filter((x) => x.verdict === "no").length, partly = q.filter((x) => x.verdict === "partly").length, yes = q.filter((x) => x.verdict === "yes").length;
  const unknown = q.length - yes - partly - no;
  return { state: "done", events: ev, questions: q, counts: { yes, partly, no, unknown },
    summary: `${yes} of ${q.length} story questions answered yes${partly ? `, ${partly} partly` : ""}${no ? `, ${no} no` : ""}${unknown ? `, ${unknown} not known` : ""}. The events are verified only by the AI story review or by you; the rest is measured from the film and the plan. Not a technical score and not a rating.` };
}

module.exports = { evaluate, events, movement, STILL, SLOW };
