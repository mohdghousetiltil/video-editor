// Fusion and the originality check (Nova Film Director blueprint, Phase 6). Rules only.
//   fuse(dnas, brief)       3 to 10 references and the brief become a NEW treatment: the techniques that agree and fit the brief,
//                           the conflicts named, every choice with its reason. Numbers from the references are kept with the time
//                           they were read, and their link to results is "may be linked", never "caused by".
//   originality(plan, refs) before the fused treatment is shown: it rejects a copied shot sequence, copied script lines, or a
//                           real creator's face or voice.

const median = (xs) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); if (!v.length) return null; const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

function fuse(dnas = [], brief = {}) {
  if (dnas.length < 3) return { ok: false, why: `Fusion needs at least 3 references; there ${dnas.length === 1 ? "is 1" : `are ${dnas.length}`}.` };
  const list = dnas.slice(0, 10);
  const ed = list.map((d) => d.fields.editing.value).filter(Boolean);
  const paces = ed.map((e) => e.pace);
  const count = {}; for (const p of paces) count[p] = (count[p] || 0) + 1;
  const common = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  const conflicts = [];
  if (Object.keys(count).length > 1) conflicts.push({ about: "pace", what: Object.entries(count).map(([p, n]) => `${n} ${p}`).join(", "), chosen: common && common[0], why: "the pace most of the references share" });
  // the brief wins over the references where they disagree: a short film can't hold slow long takes
  let pace = common ? common[0] : null;
  if (Number(brief.seconds) && Number(brief.seconds) <= 15 && pace === "slow") { conflicts.push({ about: "pace", what: "the references are slow, the film is very short", chosen: "moderate", why: "the length asked leaves no room for long takes" }); pace = "moderate"; }
  const hook = median(list.map((d) => d.fields.hook.value && d.fields.hook.value.seconds));
  const avgShot = median(ed.map((e) => e.averageShot));
  // a technique is taken when at least half the references show it
  const tally = {};
  for (const d of list) for (const t of (d.fields.techniques.value || [])) { (tally[t.name] = tally[t.name] || []).push(t.why); }
  const techniques = Object.entries(tally).filter(([, w]) => w.length >= Math.ceil(list.length / 2)).map(([name, w]) => ({ name, why: `${w.length} of ${list.length} references: ${w[0]}` }));
  const opposed = [["rapid cutting", "long takes"]];
  for (const [a, b] of opposed) if (techniques.some((t) => t.name === a) && techniques.some((t) => t.name === b)) {
    const keep = pace === "slow" ? b : a; conflicts.push({ about: "cutting", what: `${a} and ${b} both appear`, chosen: keep, why: `it matches the ${pace || "chosen"} pace` });
    techniques.splice(techniques.findIndex((t) => t.name === (keep === a ? b : a)), 1);
  }
  return {
    ok: true,
    treatment: { pace, hookSeconds: r1(hook), averageShot: r1(avgShot), techniques, fromReferences: list.length, brief: { objective: brief.objective || null, audience: brief.audience || null, seconds: brief.seconds || null } },
    conflicts,
    reasons: [pace && `Pace: ${pace}, as most references cut.`, hook != null && `Hook: the first shot lasts about ${r1(hook)} s, the references' middle value.`, ...techniques.map((t) => `${t.name}: ${t.why}.`)].filter(Boolean),
    caution: "The references' results may be linked to these choices; they do not prove the choices caused them.",
  };
}

// ---- originality ----
const words = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean);
function sharedRun(a, b) { // the longest run of words the two texts share, in order
  const A = words(a), B = words(b); let best = 0;
  const idx = new Map(); B.forEach((w, i) => { if (!idx.has(w)) idx.set(w, []); idx.get(w).push(i); });
  for (let i = 0; i < A.length; i++) for (const j of idx.get(A[i]) || []) { let k = 0; while (A[i + k] && A[i + k] === B[j + k]) k++; if (k > best) best = k; }
  return best;
}
/**
 * plan: { shots: [{ type, seconds }], lines: [text], people: [{ name, realPerson, creatorOf }], voices: [{ name, clonedFrom }] }
 * refs: [{ name, shots: [{ type, seconds }], lines: [text], creator }]
 */
function originality(plan = {}, refs = []) {
  const problems = [];
  const sig = (s) => `${s.type || "?"}:${Math.round(Number(s.seconds) || 0)}`;
  const mine = (plan.shots || []).map(sig);
  for (const r of refs) {
    const theirs = (r.shots || []).map(sig); let run = 0;
    for (let i = 0; i < mine.length; i++) for (let j = 0; j < theirs.length; j++) { let k = 0; while (mine[i + k] && mine[i + k] === theirs[j + k]) k++; if (k > run) run = k; }
    if (run >= 4) problems.push({ kind: "sequence", ref: r.name, note: `${run} shots in a row copy "${r.name}" shot for shot (same framing, same lengths). Change the order or the coverage.` });
    for (const l of plan.lines || []) for (const t of r.lines || []) { const n = sharedRun(l, t); if (n >= 7) problems.push({ kind: "lines", ref: r.name, note: `A line repeats ${n} words of "${r.name}" in order: "${String(l).slice(0, 80)}". Write it in new words.` }); }
  }
  for (const p of plan.people || []) if (p.realPerson || p.creatorOf) problems.push({ kind: "face", note: `${p.name || "A person"} looks like a real creator${p.creatorOf ? ` from "${p.creatorOf}"` : ""}. Use one of your personas instead.` });
  for (const v of plan.voices || []) if (v.clonedFrom) problems.push({ kind: "voice", note: `The voice for ${v.name || "a character"} copies a real creator's voice. Use a stock or your own voice.` });
  return { ok: !problems.length, problems };
}

module.exports = { fuse, originality, sharedRun };
