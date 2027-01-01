// Editing, sound direction, provenance and the delivery package (Nova Film Director blueprint, Phase 4). Free: rules and
// text only. It describes the edit and the package from what the pipeline already made; the renderers do the pixels.
//
//   edl(shots)            the edit decision list: every take kept, why it was chosen, the transition into the next and why
//   cuts(aspect)          the platform cuts (9:16, 1:1, 16:9) as one edit re-framed: crop where the picture allows, pad where not
//   srt(cues)             the caption file
//   sound(plan)           sound direction: one voice per character for the whole film, ambience under each scene, music cut to
//                         the edit and kept under the dialogue, loudness to each platform's target
//   provenance(inputs)    where every asset came from and on what terms; missing rights is a hard fail for delivery
//   pack(rec, inputs)     the package manifest: what is ready, what is missing, and whether it may be delivered

// ---- edit decision list ----
const TRANSITION_WHY = {
  cut: "a straight cut keeps the pace",
  match: "a match cut carries the same shape or movement into the next shot",
  dissolve: "a dissolve marks time passing",
  fade: "a fade closes the film",
  whip: "a whip pan carries the energy into the next place",
};
function edl(shots = []) {
  let at = 0;
  return shots.map((s, i) => {
    const sec = Math.max(0, Number(s.seconds) || 0), next = shots[i + 1];
    let t = s.transition || (!next ? "fade" : next.scene !== s.scene ? (next.timeJump ? "dissolve" : "cut") : s.match ? "match" : "cut");
    if (!TRANSITION_WHY[t]) t = "cut";
    const take = s.take || {};
    const why = take.why || (take.passed === false ? "the best of the takes, with a warning" : take.remade ? `remade (${take.fix || "fixed"}) and passed` : "passed its checks first time");
    const row = { shot: i + 1, in: +at.toFixed(2), out: +(at + sec).toFixed(2), take: take.id || null, why, transition: t, transitionWhy: TRANSITION_WHY[t] };
    at += sec;
    return row;
  });
}

// ---- platform cuts: one edit, re-framed ----
const ASPECTS = { "9:16": [1080, 1920], "1:1": [1080, 1080], "16:9": [1920, 1080] };
function cuts(master = "9:16") {
  const [mw, mh] = ASPECTS[master] || ASPECTS["9:16"];
  return Object.entries(ASPECTS).map(([aspect, [w, h]]) => {
    if (aspect === master) return { aspect, width: w, height: h, how: "master", filter: null };
    const mr = mw / mh, r = w / h;
    // narrower target: crop the sides of the master, centred; wider target: keep the whole picture and pad with a blurred copy
    if (r < mr) return { aspect, width: w, height: h, how: "crop", filter: `scale=-2:${h},crop=${w}:${h}` };
    return { aspect, width: w, height: h, how: "pad", filter: `split[a][b];[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=20[bg];[b]scale=-2:${h}[fg];[bg][fg]overlay=(W-w)/2:0` };
  });
}

// ---- captions ----
const stamp = (t) => { const ms = Math.max(0, Math.round(t * 1000)); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, r = ms % 1000; return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(r).padStart(3, "0")}`; };
function srt(cues = []) {
  return cues.filter((c) => String(c.text || "").trim() && Number(c.end) > Number(c.start)).map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${String(c.text).trim()}\n`).join("\n");
}

// ---- sound direction ----
const LOUDNESS = { tiktok: -14, reels: -14, instagram: -14, shorts: -14, youtube: -14, tv: -23, web: -16 };
function sound(plan = {}, { platform = "tiktok" } = {}) {
  const shots = Array.isArray(plan.scenes) ? plan.scenes : [];
  const voices = plan.voices || {};
  const cast = [...new Set(shots.flatMap((s) => (s.lines || []).map((l) => l.who)))];
  const notes = [];
  const missingVoice = cast.filter((n) => !voices[n]);
  if (missingVoice.length) notes.push(`No fixed voice yet for ${missingVoice.join(", ")}: one will be chosen and kept for the whole film.`);
  const scenes = [];
  for (const s of shots) {
    const k = Number(s.scene) || 1;
    let sc = scenes.find((x) => x.scene === k);
    if (!sc) { sc = { scene: k, ambience: s.ambience || (plan.sound && plan.sound.ambience) || null, foley: [], dialogue: false }; scenes.push(sc); }
    if ((s.lines || []).length || s.narration) sc.dialogue = true;
    for (const e of s.effects || []) if (!sc.foley.includes(e)) sc.foley.push(e);
  }
  for (const sc of scenes) if (!sc.ambience) notes.push(`Scene ${sc.scene} has no room sound: a quiet ambience from the catalogue goes under it, so it never sounds empty.`);
  return {
    voices: Object.fromEntries(cast.map((n) => [n, voices[n] || null])),
    scenes,
    music: { mood: (plan.sound && plan.sound.music) || null, cutTo: "the edit", underDialogueDb: -18, elsewhereDb: -8 },
    loudness: { platform, lufs: LOUDNESS[platform] ?? -14, truePeak: -1 },
    notes,
  };
}

// ---- provenance and rights ----
const OK_TERMS = {
  music: ["generated", "cc0", "licensed"],
  voice: ["elevenlabs", "licensed", "owner"],
  persona: ["generated", "owner_consent"],
  product_photo: ["brand_page", "owner_upload"],
  reference: ["research_only"],
  stock: ["cc0", "licensed"],
  footage: ["generated", "owner_upload", "licensed"],
};
function provenance(assets = []) {
  const rows = assets.map((a) => {
    const kind = String(a.kind || ""), terms = String(a.terms || "").toLowerCase();
    const allowed = OK_TERMS[kind];
    let ok = !!allowed && allowed.includes(terms), why = "";
    if (!allowed) why = "unknown kind of asset";
    else if (!terms) why = "where it came from is not recorded";
    else if (!ok) why = `${terms} is not a cleared source for ${kind.replace("_", " ")}`;
    if (kind === "reference" && a.inFilm) { ok = false; why = "a reference video is for research only and is never used as footage"; }
    if (kind === "persona" && a.realPerson && terms !== "owner_consent") { ok = false; why = "a real person's likeness needs their consent"; }
    return { kind, name: String(a.name || "").slice(0, 120), source: String(a.source || "").slice(0, 200), terms, ok, ...(why ? { why } : {}) };
  });
  const missing = rows.filter((r) => !r.ok);
  return { rows, ok: !missing.length, hard: missing.length ? missing.map((r) => `${r.kind}${r.name ? ` "${r.name}"` : ""}: ${r.why}`) : [] };
}
/** Claims in the script must be among the product's approved claims (words shared); anything else is flagged. */
function claimsCheck(lines = [], approved = []) {
  const CLAIM = /\b(\d+%|clinically|proven|guarantee\w*|best|#1|number one|cures?|heals?|removes?|eliminat\w*|doctor|dermatologist|fda|approved|no\.? ?1)\b/i;
  const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9% ]/g, " ").split(/\s+/).filter((w) => w.length > 2);
  const ok = approved.map((c) => new Set(norm(c)));
  return lines.map(String).filter((l) => CLAIM.test(l)).filter((l) => { const w = norm(l); return !ok.some((s) => w.filter((x) => s.has(x)).length >= Math.min(3, s.size)); }).map((l) => `Not an approved claim: "${l.slice(0, 100)}"`);
}

// ---- the package ----
const ITEMS = [
  ["master", "Master video"], ["cuts", "Platform cuts (9:16, 1:1, 16:9)"], ["captions", "Captions and .srt file"], ["thumbnail", "Thumbnail and cover"],
  ["script", "Script, storyboard and shot list"], ["attribution", "Music and asset attribution"], ["cost", "Cost report"], ["qc", "QC report"], ["history", "Version history"],
];
/** inputs: { master, cuts, srt, thumbnail, qc: index result, provenance: result, cost: budget card, disclosure: bool } */
function pack(rec = {}, inp = {}) {
  const have = {
    master: !!inp.master, cuts: Array.isArray(inp.cuts) && inp.cuts.length >= 3, captions: !!inp.srt, thumbnail: !!inp.thumbnail,
    script: !!(rec.artefacts && (rec.artefacts.script || rec.artefacts.storyboard)), attribution: !!(inp.provenance && inp.provenance.rows && inp.provenance.rows.length),
    cost: !!inp.cost, qc: !!inp.qc, history: !!(rec.events && rec.events.length),
  };
  const items = ITEMS.map(([key, name]) => ({ key, name, ready: have[key] }));
  const blockers = [];
  if (!have.master) blockers.push("There is no master video yet.");
  if (inp.qc && inp.qc.hold) blockers.push(...inp.qc.hard.map((h) => h.why + "."));
  if (inp.provenance && !inp.provenance.ok) blockers.push(...inp.provenance.hard.map((h) => "Rights: " + h + "."));
  if (rec.holds && rec.holds.some((h) => !h.released)) blockers.push("A hold is open: " + rec.holds.find((h) => !h.released).reason);
  return {
    items, blockers, deliverable: !blockers.length,
    disclosure: inp.disclosure === false ? null : "Made with AI. Mark it as AI-generated when you post, where the platform asks.",
    publishing: "Posting is its own tap on the posting card; this package never posts anything.",
  };
}

module.exports = { edl, cuts, srt, sound, provenance, claimsCheck, pack, ASPECTS, LOUDNESS, OK_TERMS, ITEMS, TRANSITION_WHY };
