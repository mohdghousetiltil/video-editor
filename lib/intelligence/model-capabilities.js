// The model registry: what each model can do, taken only from the catalogue (live where the provider answered, the app's
// own table otherwise, and marked as such). Anything the catalogue does not state is "unknown": it is never filled in by
// guessing, and a newer version number counts for nothing.
const MEASURED_ONLY = ["full-body motion", "facial animation", "character consistency", "camera control", "complex actions", "environment", "prompt adherence", "reliability", "speed"];

function entry(m) {
  const frames = Array.isArray(m.frames) ? m.frames : null, tags = Array.isArray(m.tags) ? m.tags : [];
  return {
    id: m.id, name: m.name || m.id, source: m.live ? "live provider catalogue" : "last verified table (not confirmed live)",
    capabilities: {
      durations: m.durs?.length ? m.durs : "unknown", resolutions: m.res?.length ? m.res : "unknown", aspects: m.asp?.length ? m.asp : "unknown",
      audio: m.audio === "always" ? "always" : m.audio === true ? "optional" : m.audio === false ? "none" : "unknown",
      startFrame: frames ? frames.includes("first_frame") : "unknown", endFrame: frames ? frames.includes("last_frame") : "unknown",
      referenceVideo: tags.includes("video-reference") ? true : "unknown", seed: typeof m.seed === "boolean" ? m.seed : "unknown",
      tags, editorialQuality: m.q ?? "unknown",
    },
    price: m.price || null,
    knownOnlyFromHistory: MEASURED_ONLY,
  };
}
const registry = (catalog) => Object.values(catalog).filter((m) => !m.hidden).map(entry);

// can this model do what the shot needs? an unknown capability counts as "no" when it is required
function supports(m, need = {}) {
  const c = entry(m).capabilities, missing = [];
  if (need.startFrame && c.startFrame !== true) missing.push("start picture");
  if (need.endFrame && c.endFrame !== true) missing.push("end picture");
  if (need.referenceVideo && c.referenceVideo !== true) missing.push("reference video");
  if (need.audio && !["always", "optional"].includes(c.audio)) missing.push("sound");
  if (need.seconds && (!Array.isArray(c.durations) || need.seconds > Math.max(...c.durations))) missing.push(`${need.seconds} s clips`);
  if (need.aspect && Array.isArray(c.aspects) && !c.aspects.includes(need.aspect)) missing.push(`${need.aspect} frame`);
  return { ok: !missing.length, missing };
}

module.exports = { registry, entry, supports, MEASURED_ONLY };
