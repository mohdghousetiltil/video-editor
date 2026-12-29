// Creator Identity Pack: a saved influencer plus a written profile, a reference set and an approval. The influencer's
// own picture stays the anchor. Approval remembers which picture was approved, so it is never swapped silently.
const SLOTS = {
  front: "Face, front", three_quarter: "Three-quarter", side: "Side", upper_body: "Upper body", full_body: "Full body",
  holding_product: "Holding the product", environment: "Environment",
};
const LOCKS = { standard: "Standard", strong: "Strong", max: "Maximum supported" };
const TEXT_FIELDS = ["face", "body", "wardrobe", "makeup", "environments", "lighting", "personality", "gestures"];
// influencer body views and photo roles -> reference slots
const VIEW_SLOT = { front: "front", left: "three_quarter", right: "three_quarter", side: "side", side_left: "side", half: "upper_body", full: "full_body", profile: "side", profile_right: "side" }; // left and right are slight-angle face close-ups, side is the full-body side view, profile the face in true side profile
const ROLE_SLOT = { face_front: "front", face_three_quarter: "three_quarter", face_profile: "side", full_body: "full_body" };

const str = (v, n) => String(v ?? "").replace(/[ \t]+/g, " ").trim().slice(0, n);

function cleanProfile(given = {}, old = {}) {
  const g = { ...old, ...given };
  const v = { ...(old.voice || {}), ...(given.voice || {}) };
  const pace = Number(v.pace);
  return {
    ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, str(g[k], 400)])),
    lock: LOCKS[g.lock] ? g.lock : "standard",
    voice: {
      model: str(v.model, 60), voice: str(v.voice, 60), elevenId: /^[\w-]{6,40}$/.test(String(v.elevenId || "").trim()) ? String(v.elevenId).trim() : "", language: str(v.language, 30), accent: str(v.accent, 40),
      pace: Number.isFinite(pace) ? Math.min(1.25, Math.max(0.8, pace)) : 1,
      pronunciation: (Array.isArray(v.pronunciation) ? v.pronunciation : [])
        .map((p) => ({ word: str(p && p.word, 40), say: str(p && p.say, 60) })).filter((p) => p.word && p.say).slice(0, 40),
    },
    refs: (Array.isArray(old.refs) ? old.refs : []),
    approved: old.approved || null,
  };
}

// every usable reference picture, best source first: the original, then the user's photos, then generated views.
// influencer: the saved record; views: names of generated view files that exist; own: pictures added in the Studio
function referenceSet(influencer, { views = [], own = [] } = {}) {
  const out = [{ id: "anchor", slot: "front", source: "original" }];
  for (const r of influencer.refs || []) if (ROLE_SLOT[r.role]) out.push({ id: "ref:" + r.id, slot: ROLE_SLOT[r.role], source: "your photo" });
  for (const r of own) if (SLOTS[r.slot]) out.push({ id: "studio:" + r.id, slot: r.slot, source: "your photo" });
  for (const v of views) if (VIEW_SLOT[v] && (influencer.approval || {})[v] !== "rejected") out.push({ id: "view:" + v, slot: VIEW_SLOT[v], source: "generated view" });
  return out;
}
const missingSlots = (set) => Object.keys(SLOTS).filter((s) => !set.some((r) => r.slot === s));

// is the approval still about the same original picture?
function approvalState(profile, anchorHash) {
  if (!anchorHash) return "no-picture";
  if (!profile.approved) return "unapproved";
  return profile.approved.anchor === anchorHash ? "approved" : "changed";
}

const WANT = {
  closeup: ["front", "three_quarter"], medium: ["upper_body", "front", "three_quarter"], full: ["full_body", "upper_body"],
  side: ["side", "three_quarter"], holding: ["holding_product", "upper_body"], environment: ["environment"],
};
// which creator picture this shot starts from. Falls back to the original, never to someone else.
function pickReference(set, framing) {
  for (const slot of WANT[framing] || WANT.medium) {
    const hit = set.find((r) => r.slot === slot);
    if (hit) return hit;
  }
  return framing === "environment" ? null : set.find((r) => r.id === "anchor") || null;
}

// what the lock level adds to the request. It only changes pictures and words.
function lockPlan(profile, { frames = [] } = {}, framing = "medium") {
  const lock = profile.lock || "standard";
  const lines = ["The same person as the start picture for the whole clip."];
  if (lock !== "standard") {
    const about = ["face", "body", "wardrobe", "makeup"].filter((k) => profile[k]).map((k) => `${k}: ${profile[k]}`);
    lines.push("Identical face, hair, skin tone, body proportions and clothing in every frame; no change when the head turns." + (about.length ? ` ${about.join("; ")}.` : ""));
  }
  // an end picture equal to the start pulls the face back; only where the model takes one and the person stays put
  const endOnStart = lock === "max" && frames.includes("last_frame") && ["closeup", "medium"].includes(framing);
  if (lock === "max") lines.push("Keep head turns small and the face clearly visible.");
  return { text: lines.join(" "), endOnStart };
}

module.exports = { SLOTS, LOCKS, TEXT_FIELDS, VIEW_SLOT, ROLE_SLOT, cleanProfile, referenceSet, missingSlots, approvalState, pickReference, lockPlan };
