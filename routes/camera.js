// HTTP for Camera Direction. Everything here is a lookup or a calculation (lib/camera.js): no AI call, no cost, nothing is generated.
const camera = require("../lib/camera");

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
