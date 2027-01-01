// Reference collections (Nova Film Director blueprint, Phase 5, decision 6): the videos the owner wants VD0 to learn from.
// Three ways in, in this order, and no other:
//   1. upload        the owner's own file (the primary way). One to ten files per collection.
//   2. official      a platform's own access that the owner has connected (their own YouTube or TikTok account).
//   3. link          a link is checked for an authorised route; if there is none, Nova asks for the file instead.
// Downloading from a link is never the foundation of the library: the quick one-off look (watch_link_video) stays as it
// is and is not used here. A reference is for research only and is never used as footage.
//
// Collections are JSON through lib/store.js (data/references.json); their files live under work/references/<collection>/.

const crypto = require("crypto"), fs = require("fs"), path = require("path");

const MAX_FILES = 10;
const VIDEO = /\.(mp4|mov|m4v|webm|mkv)$/i;

/** How a link can come in. connected: the platforms the owner has linked in Settings (e.g. ["youtube","tiktok"]). own: is it their own post. */
function routeFor(link, { connected = [], own = false } = {}) {
  let u; try { u = new URL(String(link)); } catch { return { route: "none", why: "That is not a web link." }; }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const platform = /(^|\.)youtube\.com$|^youtu\.be$/.test(host) ? "youtube" : /(^|\.)tiktok\.com$/.test(host) ? "tiktok" : /(^|\.)instagram\.com$/.test(host) ? "instagram" : null;
  if (platform && connected.includes(platform) && own) return { route: "official", platform, why: `Your connected ${platform === "youtube" ? "YouTube" : platform === "tiktok" ? "TikTok" : "Instagram"} account gives VD0 this video.` };
  if (/\.(mp4|mov|webm)(\?|$)/i.test(u.pathname) && !platform) return { route: "ask", platform: null, why: "VD0 can't confirm it may use this file from the link. Please upload it instead." };
  return { route: "ask", platform, why: platform ? `VD0 only uses ${platform === "youtube" ? "YouTube" : platform === "tiktok" ? "TikTok" : "Instagram"} videos from your own connected account. For anyone else's, please upload the file you have.` : "There is no authorised way to take this video from the link. Please upload the file." };
}

function createCollections({ file, workDir, max = 100 } = {}) {
  const { persistentMap } = require("../store");
  const m = persistentMap(file, { max });
  const dirOf = (id) => path.join(workDir, id);
  return {
    create({ who = "owner", name = "", brief = "" } = {}) {
      const c = { id: "c" + crypto.randomBytes(5).toString("hex"), who, name: String(name).slice(0, 80) || "References", brief: String(brief).slice(0, 500), items: [], createdAt: Date.now() };
      m.set(c.id, c); return c;
    },
    get: (id) => m.get(id) || null,
    list: (who) => [...m.values()].filter((c) => !who || c.who === who).sort((a, b) => b.createdAt - a.createdAt),
    /** Adds the owner's own file (copied into the collection's folder). */
    addUpload(id, src, { name } = {}) {
      const c = m.get(id); if (!c) throw Object.assign(new Error("No such collection."), { status: 404 });
      if (c.items.length >= MAX_FILES) throw Object.assign(new Error(`A collection holds up to ${MAX_FILES} videos.`), { status: 400 });
      if (!VIDEO.test(src) || !fs.existsSync(src)) throw Object.assign(new Error("That is not a video file VD0 can read."), { status: 400 });
      fs.mkdirSync(dirOf(id), { recursive: true });
      const itemId = "v" + crypto.randomBytes(4).toString("hex"), dest = path.join(dirOf(id), itemId + path.extname(src).toLowerCase());
      fs.copyFileSync(src, dest);
      const it = { id: itemId, via: "upload", name: String(name || path.basename(src)).slice(0, 120), file: dest, use: "research_only", addedAt: Date.now() };
      c.items.push(it); m.set(id, c); return it;
    },
    /** A link: kept only when it has an authorised route; otherwise the answer says to upload the file. */
    addLink(id, link, opts = {}) {
      const c = m.get(id); if (!c) throw Object.assign(new Error("No such collection."), { status: 404 });
      const r = routeFor(link, opts);
      if (r.route !== "official") return { added: false, ...r };
      if (c.items.length >= MAX_FILES) throw Object.assign(new Error(`A collection holds up to ${MAX_FILES} videos.`), { status: 400 });
      const it = { id: "v" + crypto.randomBytes(4).toString("hex"), via: "official", platform: r.platform, link: String(link).slice(0, 500), file: null, use: "research_only", addedAt: Date.now() };
      c.items.push(it); m.set(id, c); return { added: true, item: it, ...r };
    },
    /** Saves an item's analysis (and later its DNA) on it. */
    update(id, itemId, patch) { const c = m.get(id); const it = c && c.items.find((x) => x.id === itemId); if (!it) return null; Object.assign(it, patch); m.set(id, c); return it; },
    flush: () => m.flush(),
  };
}

module.exports = { routeFor, createCollections, MAX_FILES };
