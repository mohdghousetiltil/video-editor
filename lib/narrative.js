// The story's structure and how well the shots carry it. Free: rules over the plan's own words, no AI call, nothing is
// ever rewritten. Three jobs:
//   beats(raw)       the planner's story beats, cleaned (what happens, why, what the audience learns, what changes)
//   review(plan)     questions to ask BEFORE paying for video: missing incident, unclear motivation, repeated beats,
//                    endings that do not resolve the opening, unexplained jumps, shots that carry no information,
//                    repeated compositions, vague motion, cuts whose start does not match the previous end
//   stateNote(plan,i) what the audience already knows and what each shot inherits (see lib/story-state.js)
// Every issue is { shot, kind, area, message, shots, evidence }, the same shape as the continuity checks, so one list shows both.

const PURPOSES = ["hook", "situation", "goal", "incident", "discovery", "turn", "experiment", "production", "escalation", "payoff", "resolution"];
const clean = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const words = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N} ']/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
const STOP = new Set("the and for with that this from into onto over then than they them their there here his her she him its are was were has have had but not out off all one two who what when where which while about after before while still just very also each both some more most".split(" "));
const share = (a, b) => { const x = new Set(words(a)), y = new Set(words(b)); if (!x.size || !y.size) return 0; let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.min(x.size, y.size); };

// the planner's beats (compact keys or full), cleaned; shots point at them by number
function beats(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list.slice(0, 24).map((b, i) => {
    const p = clean(b.pu || b.purpose, 20).toLowerCase();
    const changes = (Array.isArray(b.ch) ? b.ch : Array.isArray(b.changes) ? b.changes : []).slice(0, 4)
      .map((c) => ({ item: clean(c.it || c.item, 40), before: clean(c.b || c.before, 100), after: clean(c.a || c.after, 100) })).filter((c) => c.item && (c.before || c.after));
    const dp = [...new Set((Array.isArray(b.dp) ? b.dp : Array.isArray(b.needs) ? b.needs : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= list.length && n !== i + 1))].slice(0, 6);
    const flag = (v, d) => (v === undefined || v === null || v === "" ? d : !(v === 0 || v === false || v === "0" || v === "false"));
    return { no: i + 1, purpose: PURPOSES.includes(p) ? p : p ? "situation" : "situation", event: clean(b.ev || b.event, 220), why: clean(b.mo || b.why, 160), action: clean(b.ac || b.action, 200),
      object: clean(b.ob || b.object, 80), info: clean(b.in || b.info, 200), feeling: clean(b.em || b.feeling, 80), after: clean(b.fr || b.after, 160), sets: clean(b.nx || b.sets, 160), changes,
      steps: (Array.isArray(b.cs) ? b.cs : Array.isArray(b.steps) ? b.steps : []).slice(0, 6).map((x) => clean(x, 100)).filter(Boolean),
      needs: dp, evidence: clean(b.vi || b.evidence, 200), essential: b.es !== undefined || b.essential !== undefined ? flag(b.es ?? b.essential, true) : !flag(b.op, false), combine: flag(b.cm ?? b.combine, false), flashback: flag(b.fb ?? b.flashback, false) };
  }).filter((b) => b.event || b.action).map((b, _i, all) => ({ ...b, leads: all.filter((o) => o.needs.includes(b.no)).map((o) => o.no) }));
}

// the one design (a print, a logo, a mark) the story is about, described once so every shot can use the same words
function design(raw) {
  if (!raw) return null;
  const o = typeof raw === "string" ? { text: raw } : raw;
  const f = { shape: clean(o.sh || o.shape, 120), colour: clean(o.co || o.colour || o.color, 80), orientation: clean(o.or || o.orientation, 60), size: clean(o.sz || o.size, 60), position: clean(o.po || o.position, 80), details: clean(o.dt || o.details, 120) };
  const text = clean(o.text || [f.shape, f.colour, f.orientation, f.size && `${f.size}`, f.position && `placed ${f.position}`, f.details].filter(Boolean).join(", "), 420);
  return text.length > 5 ? { ...f, text } : null;
}

// seconds one beat needs to be SHOWN: an action chain needs room for every step, the payoff needs room to be appreciated
const needSeconds = (b) => (["payoff", "resolution"].includes(b.purpose) ? 6 : (b.steps || []).length >= 4 ? Math.min(10, Math.ceil(b.steps.length * 1.5)) : MIN_SHOT);

// the shots a beat is shown in: the shot's own beat, and the others it also tells
const told = (s) => [Number(s.beat) || 0, ...(Array.isArray(s.also) ? s.also.map(Number) : [])].filter(Boolean);
const shotsOf = (shots, no) => shots.map((s, i) => (told(s).includes(no) ? i : -1)).filter((i) => i >= 0);
// everything an event depends on, directly or through other events
const ancestors = (bts, no, seen = new Set()) => { for (const n of (bts[no - 1] || {}).needs || []) if (!seen.has(n)) { seen.add(n); ancestors(bts, n, seen); } return [...seen]; };
const MIN_SHOT = 4; // seconds a video model needs to show one action

// Can the length asked hold the story's essential events? Free arithmetic, no AI. It never removes or adds anything; it says
// what would be lost and how long the film would need to be.
function capacity(plan, seconds) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [], bts = Array.isArray(plan.beats) ? plan.beats : [];
  const essential = bts.filter((b) => b.essential !== false);
  if (!essential.length || !shots.length) return null;
  // beats that may share a shot (both marked combine) need one shot between them
  const counted = essential.filter((b) => !essential.some((o) => o.no !== b.no && o.no < b.no && share(b.event, o.event) >= 0.5)); // a repeated event is one event
  let need = 0, i = 0; // (need counts the groups of beats; the seconds come from needSeconds below)
  while (i < counted.length) { need++; i += counted[i].combine && counted[i + 1] && counted[i + 1].combine ? 2 : 1; }
  const group = [];
  for (let k = 0; k < counted.length; k++) { const pair = counted[k].combine && counted[k + 1] && counted[k + 1].combine; group.push(pair ? Math.max(needSeconds(counted[k]), needSeconds(counted[k + 1])) + MIN_SHOT : needSeconds(counted[k])); if (pair) k++; }
  const needed = group.reduce((a, x) => a + x, 0), have = Number(seconds) || shots.reduce((a, s) => a + (Number(s.seconds) || 0), 0);
  // a beat nobody shows is only lost if no shown beat already tells the same event (a hook that previews a later moment is not a lost event)
  const shown = essential.filter((b) => shotsOf(shots, b.no).length);
  const lost = essential.filter((b) => !shotsOf(shots, b.no).length && !shown.some((o) => o.no !== b.no && share(b.event, o.event) >= 0.5)).map((b) => ({ no: b.no, purpose: b.purpose, event: b.event }));
  const total = shots.reduce((a, s) => a + (Number(s.seconds) || 0), 0);
  // a shot given less time than its event needs cannot show it, even though a shot exists
  const short = essential.map((b) => ({ b, at: shotsOf(shots, b.no).filter((i) => told(shots[i]).length === 1) })).filter((x) => x.at.length).map((x) => ({ no: x.b.no, purpose: x.b.purpose, has: x.at.reduce((a, i) => a + (Number(shots[i].seconds) || 0), 0), needs: needSeconds(x.b) })).filter((x) => x.has < x.needs - 0.5);
  const bad = lost.length > 0 || needed > have + 0.5 || short.length > 0;
  return { ok: !bad, essential: essential.length, shots: shots.length, asked: have, planned: total, needed, suggest: Math.max(have, Math.ceil(needed / 5) * 5), lost, short,
    message: bad ? `This story needs ${essential.length} essential events shown one after another, at least ${needed} s (4 s each, more for an accident with several steps or the payoff); ${have} s was asked${short.length ? `. Too short to be seen: ${short.map((x) => `${x.purpose} has ${x.has} s and needs ${x.needs} s`).join("; ")}` : ""}${lost.length ? `. Without more time these would be lost: ${lost.map((x) => `${x.purpose} (${clean(x.event, 70)})`).join("; ")}` : ""}. Make the film about ${Math.max(have, Math.ceil(needed / 5) * 5)} s, or accept a shorter, simpler story.` : "" };
}

const TITLE_PROMISES = [
  { re: /\baccident(al|ally)?\b/i, seen: /\b(accident(al|ally)?|spill(s|ed)?|knock(s|ed)?|drop(s|ped)?|slip(s|ped)?|mistake|oops|by chance|unintended(ly)?|smudge[sd]?|stumbl\w+|trip(s|ped)?|bump(s|ed)?)\b/i, what: "an accident" },
  { re: /\b(secret|hidden)\b/i, seen: /\b(secret|hidden|reveal(s|ed)?|uncover(s|ed)?|find(s)?|found|discover(s|ed)?)\b/i, what: "a secret" },
  { re: /\b(discover(y|ed)?|found)\b/i, seen: /\b(discover(s|ed|y)?|finds?|found|notices?|noticed|realis(es|ed)|realiz(es|ed)|spots?)\b/i, what: "a discovery" },
  { re: /\b(mystery|missing|lost)\b/i, seen: /\b(mystery|missing|lost|search(es|ed)?|clue|vanish\w*|disappear\w*)\b/i, what: "something lost or unexplained" },
  { re: /\b(surprise|unexpected)\b/i, seen: /\b(surprise[sd]?|unexpected(ly)?|suddenly|gasps?|startled|astonish\w*)\b/i, what: "a surprise" },
];
const CLOSE = new Set(["closeup", "extreme", "insert", "reaction"]);
const ANYTIME = /\b(later|next (day|morning|evening|night)|hours? later|days? later|weeks? later|months? later|years? later|that (night|evening|morning|afternoon)|by (morning|evening|night)|meanwhile|the following)\b/i;
const VAGUE = /\b(moves? naturally|natural(ly)? movement|looks? around|stands? (there|still)|poses?|smiles? (and|at the camera)|idles?|stays?|remains?|simply|just stands?)\b/i;

// the concrete things a prompt says someone does (verbs that move a body or an object)
const DO = /\b(walks?|runs?|steps?|reaches?|grabs?|picks? up|lifts?|presses?|stamps?|pushes?|pulls?|turns?|bends?|kneels?|crouches?|sits?|stands? up|rises?|opens?|closes?|spreads?|unfolds?|folds?|holds? up|hands?|passes?|points?|nods?|laughs?|gasps?|spills?|knocks?|drops?|dips?|wipes?|cuts?|sews?|prints?|paints?|pours?|carries?|places?|sets? down|puts?|leans?|steps back|moves? (towards?|to|across|into)|rushes?|hurries|enters?|exits?|leaves?|arrives?|hugs?|embraces?|shows?|reveals?|lifts? up|flips?|smooths?|presses down|peels?)\b/gi;

function review(plan, { script = "", speakAll = false } = {}) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [], bts = Array.isArray(plan.beats) ? plan.beats : [], out = [];
  const quote = (i) => `Shot ${i + 1}: "${clean(`${shots[i].prompt || ""}`, 150)}"`;
  const add = (shotIdx, kind, area, message, from) => {
    const list = (Array.isArray(from) ? from : from == null ? [shotIdx] : [from, shotIdx]).filter((i) => i != null && shots[i]);
    out.push({ shot: (shotIdx == null ? 0 : shotIdx) + 1, kind, area, message, shots: list.map((i) => i + 1), evidence: list.map(quote).slice(0, 3), source: "story" });
  };
  if (shots.length < 2) return out;
  const text = (s) => `${s.title || ""} ${s.prompt || ""} ${s.from || ""} ${s.to || ""} ${s.narration || ""}`;
  const beatOf = (s) => bts[(Number(s.beat) || 0) - 1] || null;

  // ---- structure ----
  if (!bts.length) add(0, "beats", "story", "The plan has no story beats (what happens, why, what the audience learns), so its structure can't be checked. Plan the story again to get them.");
  else {
    const has = (...p) => bts.some((b) => p.includes(b.purpose));
    if (!has("incident", "discovery", "turn", "escalation")) add(0, "incident", "story", "No incident, problem or discovery in the plan: nothing happens that changes the situation.");
    if (!has("goal", "situation", "hook")) add(0, "situation", "story", "The opening never establishes the situation or what the character is trying to do.");
    const last = bts[bts.length - 1];
    if (last && !["payoff", "resolution"].includes(last.purpose)) add(shots.length - 1, "ending", "story", `The last beat is "${last.purpose}", not a payoff or resolution: the ending may not resolve the opening.`, [shots.length - 1]);
    for (const b of bts) if (!shotsOf(shots, b.no).length) add(shots.length - 1, "unshown", "story", `Beat ${b.no} (${b.purpose}: ${clean(b.event, 90)}) is not shown by any shot, so the audience never sees it.`, null);
    bts.forEach((b, i) => {
      if ((b.action || b.event) && !b.why && i > 0 && ["goal", "incident", "discovery", "turn", "escalation"].includes(b.purpose)) add(firstShotOf(shots, b.no), "motivation", "story", `Beat ${b.no} (${b.purpose}): why does the character do this? No motivation is stated.`, null);
      if (!b.info) add(firstShotOf(shots, b.no), "information", "story", `Beat ${b.no} tells the audience nothing new: what should they learn here?`, null);
      if (["incident", "discovery"].includes(b.purpose) && i === bts.length - 1) add(firstShotOf(shots, b.no), "consequence", "story", `Beat ${b.no} (${b.purpose}) has no consequence: nothing follows it.`, null);
      for (let j = 0; j < i; j++) {
        if (share(b.event, bts[j].event) > 0.75 && share(b.info, bts[j].info) > 0.6) { add(firstShotOf(shots, b.no), "repeat", "story", `Beat ${b.no} repeats beat ${bts[j].no}: the same event and the same information.`, null); break; }
      }
    });
    // an object that is shown changing must change in an earlier beat than the one that shows it changed
    bts.forEach((b, i) => { for (const c of b.changes) if (i > 0 && bts.slice(0, i).some((p) => p.changes.some((q) => q.item === c.item && share(q.after, c.after) > 0.8))) add(firstShotOf(shots, b.no), "repeat", "story", `Beat ${b.no} changes the ${c.item} to the state it was already in.`, null); });
  }

  // a story that visibly changes an object must say how it looks before and after
  if (bts.length && !bts.some((b) => b.changes.length) && bts.some((b) => /\b(ruin\w*|smear\w*|mark(ed)?|print(ed)?|broken|break|spill\w*|stain\w*|torn|tear|empty|full|open(s|ed)?|lit|burn\w*|cracked?)\b/i.test(`${b.event} ${b.info}`))) add(0, "state", "story", "An object changes during the story, but no beat says what it looks like before and after, so the shots may show it inconsistently.", null);

  // ---- cause before effect: nothing is shown before the events it depends on, nor its result before it is caused ----
  if (bts.length) {
    const first = (no) => { const x = shotsOf(shots, no); return x.length ? x[0] : -1; };
    for (const b of bts) {
      const at = first(b.no); if (at < 0 || b.flashback) continue;
      for (const n of ancestors(bts, b.no)) { const p = bts[n - 1], pa = p ? first(n) : -1; if (p && pa >= 0 && at <= pa && !(at === pa)) add(at, "order", "story", `Beat ${b.no} (${b.purpose}: ${clean(b.event, 70)}) is shown in shot ${at + 1}, before beat ${n} (${clean(p.event, 70)}) in shot ${pa + 1}, which it depends on. The story is out of order: ${clean(b.event, 50)} cannot happen before it is caused.`, [pa, at]); }
    }
    // beat numbers should rise through the shots; a drop with no flashback is a jump back in time
    let top = 0, topAt = -1;
    shots.forEach((s, i) => { const b = beatOf(s); if (!b) return; if (b.no < top && !b.flashback && !bts[top - 1]?.flashback) add(i, "order", "story", `Shot ${i + 1} tells beat ${b.no} after shot ${topAt + 1} already told beat ${top}: the story goes back in time with no flashback.`, [topAt, i]); else if (b.no > top) { top = b.no; topAt = i; } });
    // an object's result must not appear in a shot before the beat that makes it
    bts.forEach((b) => { const at = first(b.no); if (at <= 0) return; for (const c of b.changes) {
      const beforeW = new Set(words(c.before)), fresh = words(c.after).filter((w) => !beforeW.has(w)).join(" "); // what the result has that the start did not
      if (words(fresh).length < 2) continue;
      for (let j = 0; j < at; j++) { const seenEarlier = shotsOf(shots, b.no).includes(j); if (!seenEarlier && share(fresh, `${shots[j].prompt || ""} ${shots[j].to || ""}`) >= 0.85) { add(at, "early", "story", `The ${c.item} already looks "${clean(c.after, 70)}" in shot ${j + 1}, before beat ${b.no} (shot ${at + 1}) shows how it got that way. The result comes before its cause.`, [j, at]); break; } }
    } });
    // a transformation told in steps must hand over cleanly: where one step ends the next begins
    const chain = {};
    bts.forEach((b) => { for (const c of b.changes) { const prev = chain[c.item]; if (prev && c.before && prev.after && share(prev.after, c.before) < 0.25) add(first(b.no) < 0 ? 0 : first(b.no), "gap", "story", `The ${c.item} ends beat ${prev.no} as "${clean(prev.after, 60)}" but starts beat ${b.no} as "${clean(c.before, 60)}": a step of its change is missing.`, null); chain[c.item] = { no: b.no, after: c.after || prev?.after }; } });
    // two beats in one shot only when both may be combined and the shot is long enough for both actions
    shots.forEach((s, i) => { const t = told(s); if (t.length > 1) {
      const unfit = t.filter((n) => bts[n - 1] && !bts[n - 1].combine);
      if (unfit.length) add(i, "merge", "story", `Shot ${i + 1} tells beats ${t.join(" and ")} together, but beat ${unfit.join(" and ")} cannot be combined: its event needs its own shot, so it will not be seen.`, null);
      else if ((Number(s.seconds) || 0) < MIN_SHOT * t.length - 1) add(i, "merge", "story", `Shot ${i + 1} (${s.seconds} s) tells ${t.length} beats; each needs about ${MIN_SHOT} s, so one of them will be rushed or not shown.`, null);
    } });
    // an opening that previews a later event must say so (flash-forward) and come back with a clear cue; otherwise it reads as the story's own first step
    bts.forEach((b) => {
      const later = bts.find((o) => o.no > b.no && share(b.event, o.event) >= 0.5), at = first(b.no);
      if (b.flashback) {
        const nx = shots[at + 1];
        if (nx && !nx.continues && !(nx.transition && nx.transition !== "cut") && !nx.text && !ANYTIME.test(`${nx.title || ""} ${nx.prompt || ""} ${nx.from || ""}`)) add(at + 1, "return", "transitions", `Shot ${at + 1} is a flash-forward; shot ${at + 2} must come back to the earlier moment with a clear cue (a fade, a title such as "Earlier that day", a time word), or the audience will think the preview happens in order.`, [at, at + 1]);
      } else if (later && at >= 0 && first(later.no) > at) add(at, "preview", "story", `Beat ${b.no} shows the same event as beat ${later.no} later on, so it is an unmarked flash-forward and reads as the story's real first step. Mark it as a flash-forward (and plan the way back), or open on the first real event.`, [at, first(later.no)]);
    });
    // an event with a chain of physical steps must show each step, in order, in its shot
    shots.forEach((s, i) => { const b = beatOf(s); if (!b || (b.steps || []).length < 3 || told(s)[0] !== b.no) return;
      const miss = b.steps.filter((x) => share(x, `${s.prompt || ""} ${s.to || ""}`) < 0.3);
      if (miss.length > Math.floor(b.steps.length * 0.4)) add(i, "steps", "motion", `This shot should show the chain of events step by step, but the description leaves out: ${miss.map((x) => clean(x, 60)).join("; ")}. The viewer must see what caused what.`, null); });
    // contact: an object that lands, hits or presses must say where it touches and what it looks like afterwards
    shots.forEach((s, i) => { const t = `${s.prompt || ""}`;
      if (/\b(lands?|falls?|drops?|hits?|knocks?|slams?|presses?|stamps?|taps?|smashes?)\b/i.test(t) && !(/\b(onto|against|into|across|on top of|touch(es|ing)?|contact)\b/i.test(t) && /\b(leav(es|ing)|marks?|smears?|prints?|imprints?|stains?|spreads?|ripples?|ends?|now|afterwards?)\b/i.test(t))) add(i, "contact", "motion", "An object lands, hits or presses something, but the description does not say where the two touch and what the surface looks like afterwards. Without that the model shows the result without the contact.", null); });
    // design continuity: the same words, never a new pattern
    const dz = plan.design && plan.design.text ? plan.design : null;
    if (dz) {
      const mention = /\b(print(ed|s)?|design|pattern|mark|smear|stain|stamp(ed)?)\b/i;
      shots.forEach((s, i) => { const t = `${s.prompt || ""} ${s.to || ""}`; if (!mention.test(t)) return;
        const rival = (t.match(/\b(dots?|polka|stripes?|striped|checks?|checkered|flowers?|floral|geometric|stars?|zigzag|paisley)\b/gi) || []).find((w) => !new RegExp(`\\b${w}`, "i").test(dz.text));
        if (rival) add(i, "design", "continuity", `Shot ${i + 1} describes the print as "${rival}", but the design is "${clean(dz.shape || dz.text, 80)}". The audience must see the same design in every shot.`, null);
        else if (share(`${dz.shape} ${dz.colour}`, t) < 0.15) add(i, "design", "continuity", `Shot ${i + 1} shows a print without describing it as the design ("${clean(dz.shape || dz.text, 80)}"), so the model may draw a different one.`, null); });
    }
    // the user asked for sound: every shot needs a character who speaks
    if (speakAll) shots.forEach((s, i) => { if (!(Array.isArray(s.lines) && s.lines.length)) add(i, "silent", "story", `Shot ${i + 1} has no spoken line, but the film was asked to have the characters speak in every shot.`, null); });
    // time on screen: the payoff and a multi-step accident cannot be rushed
    shots.forEach((s, i) => { const b = beatOf(s); if (b && told(s).length === 1 && (Number(s.seconds) || 0) < needSeconds(b) - 0.5) add(i, "short", "story", `Shot ${i + 1} is ${s.seconds} s long, but the ${b.purpose} beat needs about ${needSeconds(b)} s to be understood.`, null); });
    // the last shot must present the payoff itself, not people leaving or a mood
    const last = shots[shots.length - 1], end = [...bts].reverse().find((b) => ["payoff", "resolution"].includes(b.purpose));
    if (end && last && !told(last).includes(end.no)) add(shots.length - 1, "payoff", "story", `The payoff (${clean(end.event, 80)}) is planned for shot ${(shotsOf(shots, end.no)[0] ?? -1) + 1 || "none"}, not for the last shot, so the film ends on something else. The ending must present the payoff itself.`, null);
    if (end && last && told(last).includes(end.no)) {
      const lookFor = end.evidence || end.event;
      if (share(lookFor, `${last.prompt || ""} ${last.to || ""}`) < 0.3) add(shots.length - 1, "payoff", "story", `The last shot is meant to show the payoff ("${clean(lookFor, 90)}"), but its description barely mentions it. Say what the camera shows: the finished work, the reaction.`, null);
      else if (/\b(walks? (away|off|out)|leaves?|exits?|departs?|heads? (out|off|away))\b/i.test(`${last.to || ""}`) && !/\b(hold|holds|holding|show|shows|showing|present|presents|presenting|display|displays|unveil\w*|raises?|lifts?|reveals?)\b/i.test(`${last.prompt || ""}`)) add(shots.length - 1, "payoff", "story", "The last shot ends with people leaving. Walking away is not presenting the finished work: show it first.", null);
    }
  }

  // ---- the promise of the title, and what the script establishes ----
  const everything = `${shots.map(text).join(" ")} ${bts.map((b) => `${b.event} ${b.action}`).join(" ")}`;
  for (const t of TITLE_PROMISES) if (t.re.test(plan.title || "") && !t.seen.test(everything)) add(0, "title", "story", `The title promises ${t.what}, but no shot or beat shows it. Add it to the script (nothing is invented for you).`, null);

  // ---- shots ----
  shots.forEach((s, i) => {
    const b = beatOf(s), prev = shots[i - 1];
    if (bts.length && !b) add(i, "beat", "story", "This shot belongs to no story beat: what does it add to the story?", null);
    if (b && b.event && words(s.prompt).length > 8 && share(s.prompt, b.event) < 0.12) add(i, "mismatch", "story", `This shot does not show its story beat ("${clean(b.event, 90)}"): the audience would not see that event here.`, null);
    if (b && CLOSE.has(s.shot) && !b.info) add(i, "detail", "story", `A ${s.shot === "reaction" ? "reaction shot" : "close-up"} should reveal one meaningful detail or feeling; this beat says nothing to reveal.`, null);
    if (prev) {
      if (s.scene && prev.scene && s.scene !== prev.scene && !s.continues) {
        if (["closeup", "extreme", "insert", "reaction"].includes(s.shot) && !ANYTIME.test(text(s)) && !(s.transition && s.transition !== "cut")) add(i, "transition", "transitions", "A new scene opens on a detail, with no establishing shot, time cue or transition to say where and when we are.", i - 1);
      } else if (!s.continues && prev.to && s.from && share(prev.to, s.from) < 0.12 && words(prev.to).length > 3 && words(s.from).length > 3) {
        add(i, "match", "transitions", "This shot starts in a different arrangement from where the previous one ended, with no cut or time cue that explains it.", i - 1);
      }
    }
    // concrete motion
    const acts = (String(s.prompt || "").match(DO) || []).length;
    if (VAGUE.test(s.prompt || "") && acts < 2) add(i, "vague", "motion", "The action is vague (\"moves naturally\", \"looks around\"): say what each body does, step by step, from first frame to last.", null);
    else if ((Number(s.seconds) || 0) >= 6 && acts < 2 && !(s.lines && s.lines.length)) add(i, "static", "motion", `A ${s.seconds} s shot with ${acts ? "one action" : "no clear action"} will probably hold almost still: give it a start, a main action and an end.`, null);
  });

  // ---- repeated shots ----
  for (let i = 1; i < shots.length; i++) {
    const a = shots[i - 1], s = shots[i];
    if (s.shot && a.shot && s.shot === a.shot && CLOSE.has(s.shot) && !s.continues) add(i, "size", "camera", `Two ${s.shot === "reaction" ? "reaction shots" : "close-ups"} in a row.`, i - 1);
    for (let j = Math.max(0, i - 3); j < i; j++) {
      if (shots[j].scene === s.scene && s.shot === shots[j].shot && share(shots[j].prompt, s.prompt) > 0.7 && !(j === i - 1 && s.continues)) { add(i, "repeat", "camera", `The same framing and the same action as shot ${j + 1}: it adds no new information.`, j); break; }
    }
  }
  return out.slice(0, 24);
}

function firstShotOf(shots, no) { const i = shotsOf(shots, no)[0]; return i === undefined ? 0 : i; }

module.exports = { beats, design, needSeconds, review, capacity, told, shotsOf, ancestors, MIN_SHOT, PURPOSES, share, words };
