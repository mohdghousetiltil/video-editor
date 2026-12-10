// Reference roles. Every picture or clip handed to a video model has a stated job, never a guessed one:
//   a character sheet is an identity guide (not a scene), a camera-motion clip shows only how the camera moves,
//   the start frame is the first picture of the shot. Nothing here calls a provider or costs anything.
//
// gate() decides what may travel in one request. Rules:
//   - a start frame with an image reference is allowed only where the model lists image references with a first frame;
//   - a start frame together with a camera-motion VIDEO is sent only when that exact combination has been measured for the
//     model (capabilities.json, "<model>#startframe+video") or the owner switched on "allow combined" for this request;
//   - what is not sent is never dropped silently: it comes back in `dropped` with the reason, and in `notes`.
const capability = require("./capability");

const ROLES = {
  character_identity: { kind: "image", use: "Identity reference: keep this person's face, hair, build and clothing. It is not a scene or a first frame." },
  character_sheet: { kind: "image", use: "A character sheet, not a frame: it shows one character from several views and expressions. Use it only to keep that character's identity and look. Do not recreate it as a collage, contact sheet or grid, and do not treat each panel as a separate person." },
  environment: { kind: "image", use: "The location's look: architecture, colours, lighting and objects. Keep the place consistent. It is not the first frame." },
  object: { kind: "image", use: "An object that must look exactly like this when it appears." },
  style: { kind: "image", use: "The visual style only: line, colour and texture. Not its subject." },
  starting_frame: { kind: "image", use: "The first frame of the shot." },
  ending_frame: { kind: "image", use: "The last frame of the shot." },
  shot_composition: { kind: "image", use: "The intended framing and placement of subjects." },
  camera_motion: { kind: "video", use: "Camera motion only: copy how the camera moves (direction, speed, smoothness, path, parallax, acceleration) and nothing else. Take no people, faces, clothing, places, buildings, props, text, logos, colours, lighting or story from it." },
  audio_reference: { kind: "audio", use: "A sound reference." },
};
const MAX_REFS = 4; // what the provider request carries as references (frames are separate)

// one reference. Its role is stated by the caller and must suit its file type
function make(x) {
  const r = ROLES[x && x.role];
  if (!r) return { error: `unknown reference role "${x && x.role}"` };
  if (!x.id || !/^[\w-]+$/.test(String(x.id))) return { error: "a reference needs an id" };
  if (!x.url && !x.file) return { error: `reference ${x.id} has no asset` };
  if (x.type !== r.kind) return { error: `a ${x.role} reference must be a ${r.kind}, not ${x.type || "untyped"}` };
  if (x.role === "camera_motion" && !(Number(x.seconds) > 0)) return { error: "a camera-motion reference needs its duration" };
  return { ref: { id: String(x.id), role: x.role, type: x.type, url: x.url || null, file: x.file || null, width: x.width || null, height: x.height || null, seconds: x.seconds || null,
    source: x.source || "unknown", hash: x.hash || null, approval: x.approval || "unapproved", use: r.use } };
}

// is a model able to take this exact mix? Returns { state: "verified" | "unverified" | "unsupported" | "n/a", why }
function combined(model, observed = {}) {
  const frames = (model.frames || []).includes("first_frame"), video = (model.inputs || []).includes("video");
  if (!frames) return { state: "unsupported", why: `${model.name || model.id} cannot start from a picture` };
  if (!video) return { state: "unsupported", why: `${model.name || model.id} takes no video reference` };
  const o = observed[model.id + "#startframe+video"];
  if (capability.measuredGood(o)) return { state: "verified", why: `measured: worked in ${o.passed} of ${o.tried} tests` };
  return { state: "unverified", why: `${model.name || model.id} lists a start frame and a video input separately; the two together have not been shown to work` };
}

// frames: refs with role starting_frame / ending_frame. inputs: every other reference. Returns what is sent and what is not.
function gate({ model, observed = {}, frames = [], inputs = [], allowCombined = false }) {
  const send = [], dropped = [], notes = [];
  const hasFrame = frames.some((f) => f.role === "starting_frame");
  const drop = (r, reason) => { dropped.push({ id: r.id, role: r.role, reason }); notes.push(`${r.role.replace(/_/g, " ")} "${r.id}" was not sent: ${reason}`); };
  const c = combined(model, observed);
  for (const r of inputs) {
    if (!hasFrame) {
      if (r.type === "image" && (model.inputs || []).length && !model.inputs.includes("image")) drop(r, `${model.name || model.id} lists no image references`);
      else send.push(r);
      continue;
    }
    if (r.type === "video") {
      if (c.state === "unsupported") drop(r, c.why);
      else if (c.state === "verified" || allowCombined) send.push(r);
      else drop(r, `${c.why}. Switch on "allow combined" for this shot only if you approve a test; until then the written camera direction is used`);
    } else if ((model.inputs || []).includes("image") || (model.inputs || []).length === 0) { // images with a start frame
      if (c.state === "verified" || allowCombined || !(model.inputs || []).length) send.push(r);
      else drop(r, `a start frame together with ${r.role.replace(/_/g, " ")} images has not been shown to work on ${model.name || model.id}`);
    } else drop(r, `${model.name || model.id} lists no image references`);
  }
  const kept = send.slice(0, MAX_REFS);
  for (const r of send.slice(MAX_REFS)) drop(r, `the request carries at most ${MAX_REFS} references`);
  if (allowCombined && c.state === "unverified" && kept.some((r) => r.type === "video") && hasFrame) notes.push(`Sent as an unverified test: ${c.why}`);
  return { send: kept, dropped, notes, combined: c, tried: kept.some((r) => r.type === "video") && hasFrame && c.state !== "verified" };
}

// the words that tell the model what each reference is for, in the order they are sent
function instructions(refs) {
  const roles = [...new Set(refs.map((r) => r.role))];
  return roles.map((role) => `${role.replace(/_/g, " ")}: ${ROLES[role].use}`).join(" ");
}

// the provider request fields for the sent references (images and video, as OpenRouter names them)
function payload(refs, toUrl = (r) => r.url) {
  return refs.map((r) => (r.type === "video" ? { type: "video_url", video_url: { url: toUrl(r) } } : { type: "image_url", image_url: { url: toUrl(r) } }));
}

module.exports = { ROLES, MAX_REFS, make, combined, gate, instructions, payload };
