// HTTP for Camera Direction. Everything here is a lookup or a calculation (lib/camera.js): no AI call, no cost, nothing is generated.
const camera = require("../lib/camera");
const cinematic = require("../lib/cinematic");
const rulebook = require("../lib/rulebook");

const fs = require("fs");

module.exports = function cameraRoutes({ send, readBody, refs }) {
  return async (req, res, url) => {
    if (!url.pathname.startsWith("/api/camera/")) return false;
    const p = url.pathname.slice("/api/camera/".length);
    try {
      if (req.method === "GET" && p === "options") {
        return send(res, 200, {
          moves: Object.entries(camera.MOVES).map(([id, m]) => ({ id, label: m.label, axes: m.axes })),
          speeds: camera.SPEEDS, purposes: camera.PURPOSES,
          cinematic: { defaults: cinematic.DEFAULTS, choices: cinematic.CHOICES },
          intensity: ["subtle", "moderate", "strong"], distance: ["extreme close", "close", "medium", "wide", "extreme wide"],
          // a reference clip is offered only for a model whose support has been shown (none has yet)
          reference: { available: false, library: !!refs, why: "No model has been shown to follow a camera-only reference clip yet, so the written camera direction is used." },
        }), true;
      }
      if (refs && req.method === "GET" && p === "refs") return send(res, 200, { refs: refs.list() }), true;
      const vid = refs && p.match(/^refs\/([\w-]+)\.mp4$/);
      if (vid && req.method === "GET") {
        if (!refs.get(vid[1])) return send(res, 404, { error: "No such reference clip." }), true;
        const f = refs.file(vid[1]), size = fs.statSync(f).size;
        res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": size }); fs.createReadStream(f).pipe(res); return true;
      }
      if (req.method !== "POST") return send(res, 404, { error: "Not found." }), true;
      const b = await readBody(req, 20000);
      if (refs && p === "refs/make") { const rec = await refs.make(String(b.move || "")); return send(res, 200, { ref: rec }), true; }
      if (p === "cinematic") {
        // a story-wide camera plan from the shots (Zelva Cinematic). Free: plain code, nothing is generated and nothing is changed until the page applies it
        if (!Array.isArray(b.shots) || !b.shots.length) return send(res, 400, { error: "No shots to plan." }), true;
        const shots = b.shots.slice(0, 60).map((s) => ({ seconds: Number(s.seconds) || 5, beat: String(s.beat || "").slice(0, 20), speaking: !!s.speaking, continues: !!s.continues, tight: !!s.tight, hasStartFrame: !!s.hasStartFrame }));
        return send(res, 200, cinematic.plan(shots, b.settings || {})), true;
      }
      if (p === "rulebook") {
        // the Zelva rulebook as checks on the current plan (lib/rulebook.js). Free, plain code; changes nothing.
        if (!Array.isArray(b.shots) || !b.shots.length) return send(res, 400, { error: "No shots to check." }), true;
        const shots = b.shots.slice(0, 60).map((s) => ({ seconds: Number(s.seconds) || 5, move: String(s.move || "").slice(0, 30), speed: String(s.speed || "").slice(0, 10), speaking: !!s.speaking, continues: !!s.continues, transition: String(s.transition || "").slice(0, 20), cast: Array.isArray(s.cast) ? s.cast.filter((x) => typeof x === "string").slice(0, 8) : [], text: String(s.text || "").slice(0, 600) }));
        const cast = {}; for (const e of (b.cast && typeof b.cast === "object" ? Object.entries(b.cast) : []).slice(0, 40)) cast[e[0]] = { name: String(e[1].name || "").slice(0, 60), approval: e[1].approval === "approved" ? "approved" : "unapproved", kind: e[1].kind === "location" ? "location" : "character" };
        return send(res, 200, rulebook.check(shots, { settings: b.settings || {}, cast, captions: b.captions === "zelva" ? "zelva" : "off", captionTiming: b.captionTiming, startFrame: b.startFrame, combined: b.combined })), true;
      }
      if (p === "recommend") return send(res, 200, camera.recommend({ purpose: String(b.purpose || ""), seconds: Number(b.seconds) || undefined })), true;
      if (p === "prompt") {
        const { camera: c, error } = camera.parse(b.camera);
        if (error) return send(res, 400, { error }), true;
        return send(res, 200, { camera: c, ...camera.prompt(c, { hasStartFrame: !!b.hasStartFrame, replaces: true }) }), true;
      }
      return send(res, 404, { error: "Not found." }), true;
    } catch (e) { return send(res, e.status || 500, { error: e.message }), true; }
  };
};
