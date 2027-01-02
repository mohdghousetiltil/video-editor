// HTTP for UGC Studio (/ugc-studio). The work is in lib/ugc/service.js. Paid steps reuse the app's own endpoints
// (/api/startframe, /api/generate, /api/jobs), so the spending cap, video limits, History and Intelligence all apply.
const fs = require("fs");
const path = require("path");
const director = require("../lib/ugc/director");
const life = require("../lib/ugc/life");
const creatorLib = require("../lib/ugc/creator");
const { IMAGE_KINDS } = require("../lib/ugc/product");
const { PRESETS } = require("../lib/ugc/post");
const { MOODS } = require("../lib/music");

const TYPES = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".cube": "text/plain; charset=utf-8" };

module.exports = function studioRoutes({ studio, send, readBody, serveMp4, models, voices, defaultModel, preview }) {
  const rawBody = async (req, max = 120e6) => {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error("Video too large (120 MB at most)."), { status: 413 }); chunks.push(c); }
    return Buffer.concat(chunks);
  };
  return async (req, res, url) => {
    if (!url.pathname.startsWith("/api/studio/")) return false;
    const p = url.pathname.slice("/api/studio/".length), verb = req.method;
    const done = (body, code = 200) => { send(res, code, body); return true; };
    let m;
    try {
      if ((verb === "GET" || verb === "HEAD") && (m = p.match(/^file\/((?:assets|clips|voice|renders|motion)(?:\/[\w-]+)*\/[\w-]+\.(mp4|jpg|png|webp|mp3|m4a|cube))$/))) {
        const file = path.join(studio.root(), m[1]);
        if (!fs.existsSync(file)) return done({ error: "That file is gone." }, 404);
        if (m[2] === "mp4") { serveMp4(req, res, file, url.searchParams.has("download") ? "ugc.mp4" : false); return true; }
        res.writeHead(200, { "Content-Type": TYPES[path.extname(file)], "Cache-Control": "private, max-age=3600", ...(url.searchParams.has("download") ? { "Content-Disposition": `attachment; filename="voice${path.extname(file)}"` } : {}) });
        fs.createReadStream(file).pipe(res);
        return true;
      }
      if (verb === "GET" && p === "meta") {
        const list = Object.values(await models().catch(() => ({}))).map((x) => ({ id: x.id, name: x.name, route: x.route, price: x.price, ...director.capabilities(x) }));
        return done({ formats: director.FORMATS, looks: Object.fromEntries(Object.entries(director.LOOKS).map(([k, v]) => [k, v.label])), durations: Object.keys(director.DURATIONS), shotTypes: director.SHOT_TYPES,
          eleven: require("../lib/elevenlabs").available(), check: true, slots: creatorLib.SLOTS, locks: creatorLib.LOCKS, imageKinds: IMAGE_KINDS, presets: PRESETS, moods: MOODS, wps: director.DEFAULT_WPS, life: { formats: Object.fromEntries(Object.entries(life.FORMATS).map(([k, v]) => [k, { label: v.label, blurb: v.blurb, places: v.places, seconds: v.seconds, behaviour: v.behaviour, copyMotion: v.copyMotion }])), places: Object.fromEntries(Object.entries(life.PLACES).map(([k, v]) => [k, v.label])) }, models: list, defaultModel, voices });
      }
      if (p === "creators" && verb === "GET") return done({ creators: studio.creators() });
      if ((m = p.match(/^creators\/([\w-]+)(?:\/(approve|refs|preview)(?:\/([\w-]+))?)?$/))) {
        const [, cid, what, rid] = m;
        if (!what && verb === "POST") return done(studio.saveCreator(cid, await readBody(req, 100000)));
        if (what === "approve" && verb === "POST") return done(studio.approveCreator(cid));
        if (what === "refs" && verb === "POST") { const b = await readBody(req, 12e6); return done(studio.addCreatorRef(cid, b.slot, b.image)); }
        if (what === "refs" && verb === "DELETE" && rid) return done(studio.removeCreatorRef(cid, rid));
        if (what === "preview" && verb === "POST") {
          const audio = await preview(await readBody(req, 4000));
          res.writeHead(200, { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" }); res.end(audio); return true;
        }
      }
      if (p === "products/design" && verb === "POST") return done(await studio.designProduct(await readBody(req, 20000), req));
      if (p === "products/autofill" && verb === "POST") return done(await studio.autofill(await readBody(req, 12e6), req));
      if (p === "products") {
        if (verb === "GET") return done({ products: studio.products() });
        if (verb === "POST") return done(studio.saveProduct(await readBody(req, 100000)));
      }
      if ((m = p.match(/^products\/([\w-]+)\/memory$/)) && verb === "POST") return done(studio.noteAd(m[1], await readBody(req, 8000)));
      if ((m = p.match(/^products\/([\w-]+)\/(image|video|files|angles)(?:\/([\w-]+))?$/))) {
        if (m[2] === "image" && verb === "POST") { const b = await readBody(req, 12e6); return done(studio.addProductImage(m[1], b.image, b.kind)); }
        if (m[2] === "angles" && verb === "POST") return done(await studio.productAngles(m[1], await readBody(req, 20000), req));
        if (m[2] === "video" && verb === "POST") return done(await studio.addProductVideo(m[1], await rawBody(req)));
        if (m[2] === "files" && verb === "DELETE" && m[3]) return done(studio.removeProductFile(m[1], m[3]));
      }
      if (p === "brands" && verb === "POST") return done({ brand: studio.saveBrand(await readBody(req, 20000)) }); // the Brand Bible (free)
      if (p === "projects") {
        if (verb === "GET") return done({ projects: studio.projects() });
        if (verb === "POST") return done(await studio.create(await readBody(req, 4000)));
      }
      if ((m = p.match(/^projects\/([\w-]+)(?:\/([\w-]+))?(?:\/([\w-]+))?(?:\/([\w-]+))?$/))) {
        const [, pid, what, sid, action] = m;
        if (!what && verb === "GET") return done(await studio.view(pid));
        if (!what && verb === "DELETE") return done(studio.remove(pid));
        if (what === "compare" && verb === "GET") return done({ items: studio.compare(pid) });
        if (what === "shot" && action === "upload" && verb === "POST") return done(await studio.uploadClip(pid, sid, await rawBody(req)));
        if (what === "motion" && verb === "DELETE") return done(studio.removeMotion(pid));
        if (what === "motion" && verb === "POST") return done(await studio.uploadMotion(pid, await rawBody(req)));
        // joined on the phone: the finished file comes back here (raw MP4 body), measured and checked like a server render
        if (what === "phone" && sid && !action && verb === "PUT") return done(await studio.phoneResult(pid, sid, await rawBody(req)));
        if (verb !== "POST") return done({ error: "Not found." }, 404);
        const b = await readBody(req, 100000);
        if (!what) return done(await studio.update(pid, b));
        if (what === "duplicate") return done(await studio.duplicate(pid, b.name));
        if (what === "quick" && sid === "motion") return done(studio.quickMotion(pid, b));
        if (what === "quick" && sid === "concepts") return done(await studio.quickConcepts(pid, b));
        if (what === "quick" && sid === "generate") return done(await studio.quickGenerate(pid, b, req));
        if (what === "quick" && !sid) return done(studio.quickSave(pid, b));
        if (what === "promote") return done(studio.promote(pid));
        if (what === "write") return done(await studio.writeScripts(pid, b));
        if (what === "plan") return done(await studio.makePlan(pid, b));
        if (what === "approve") return done(await studio.approve(pid, { weak: b.weak === true }));
        if (what === "all") return done(await studio.setAll(pid, b));
        if (what === "holding") return done(await studio.holdingPicture(pid, b, req));
        if (what === "scenes") return done(await studio.scenePictures(pid, b, req));
        if (what === "refresh") return done(await studio.refresh(pid, req));
        if (what === "assemble") return done(await studio.assemble(pid, { force: b.force === true })); // force: only on the owner's ask (the clips that exist, checks not passed)
        if (what === "phone" && !sid) return done(await studio.phonePlan(pid));
        if (what === "phone" && sid && action === "failed") return done(await studio.phoneFallback(pid, sid, String(b.why || "The phone stopped.").slice(0, 160)));
        if (what === "decide") return done(await studio.decide(pid, String(b.key || ""), String(b.decision || "")));
        if (what === "export") return done(await studio.exportVideo(pid, b));
        if (what === "hold") return done(studio.holdAd(pid, b));
        if (what === "release") return done(studio.releaseHold(pid)); // the owner looked and lifts the hold on this joined ad
        if (what === "bible") return done(studio.bibleChange(pid, b)); // free: a place, light, outfit or props change with its reach // the Ad Maker's final gate: this cut may not be exported or posted
        if (what === "shot" && sid && !action) return done(await studio.editShot(pid, sid, b));
        if (what === "shot" && action === "generate") return done(await studio.generate(pid, sid, b, req));
        if (what === "shot" && action === "voice") return done(await studio.makeVoice(pid, sid, b));
        if (what === "shot" && action === "check") return done(await studio.checkWords(pid, sid));
        if (what === "shot" && action === "look") return done(await studio.lookShot(pid, sid, req)); // paid: one small vision check
        if (what === "shot" && action === "previous") return done(studio.keepPrevious(pid, sid)); // free: the earlier take goes back
        if (what === "shot" && action === "still") return done(studio.toStill(pid, sid)); // free: the real product picture, moved slowly
        if (what === "shot" && action === "swap") return done(await studio.swapVoice(pid, sid));
        if (what === "shot" && action === "revert") return done(studio.revertVoice(pid, sid));
      }
      return done({ error: "Not found." }, 404);
    } catch (e) {
      const extra = Object.fromEntries(["needsConfirm", "price", "cap", "limit", "openFindings", "weakStory", "score"].filter((k) => e[k] !== undefined).map((k) => [k, e[k]]));
      return done({ error: e.message, ...extra }, e.status || 500);
    }
  };
};
