// UGC Studio: projects, creators, products, job records, costs, variations and exports, kept in data/ugc/ (guests in
// data/guest/ugc/). Everything that can spend money comes in through `deps`, runs only on the user's action with the
// price they accepted, is never retried and never moved to another provider or model.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { persistentMap } = require("../store");
const identity = require("../identity-package");
const { PLACES } = require("../product-size");
const creatorLib = require("./creator");
const productLib = require("./product");
const { PRODUCT_PICTURE_USD, LABEL_READ_USD } = productLib;
// the real label's words, read once from the product photo (lib/ugc/fidelity.js readLabel): every picture check compares word by word
const labelOf = (pr) => (pr && Array.isArray(pr.label) && pr.label.length ? pr.label : null);
const exactWords = (pr) => (labelOf(pr) ? ` The printed words on it are exactly: ${labelOf(pr).map((l) => `"${l}"`).join("; ").slice(0, 900)}. Copy each one letter for letter, seals and small print too, never mirrored or made up.` : "");
const research = require("./research");
const look = require("./clip-look");
const director = require("./director");
const fidelity = require("./fidelity");
const storyCheck = require("./story-check");
const sayName = require("./say-name");
const failure = require("./failure");
const bible = require("./bible");
const bioLib = require("../influencer-bio");
const life = require("./life");
const post = require("./post");
const qc = require("./qc");
const ugcWriter = require("../ugc-director");
const motion = require("../motion-behaviours");
const faceMatch = require("../face");
const { execFile } = require("child_process");
const os = require("os");

const SCHEMA = 2; // 1 = projects saved before Quick Create existed (no `schema` field); they open as Full Campaign

const STATUS = { ready: "Ready", approval: "Waiting for approval", generating: "Generating", done: "Completed", failed: "Failed", attention: "Requires attention" };
const START_FRAME_ESTIMATE = 0.07; // what the existing UGC page quotes for the same picture
const IMAGE_MAX = 8e6, VIDEO_MAX = 120e6, MAX_PRODUCT_IMAGES = 10;

const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const id = (p) => p + crypto.randomBytes(6).toString("hex");
const sha = (v) => crypto.createHash("sha1").update(typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v)).digest("hex").slice(0, 20);
const round = (n) => +Number(n || 0).toFixed(4);
const mime = (f) => "image/" + path.extname(f).slice(1).replace("jpg", "jpeg");
const dataUrl = (f) => `data:${mime(f)};base64,` + fs.readFileSync(f).toString("base64");

// an uploaded picture: the right kind of data URL whose bytes really are that kind
function readImage(url) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(url || ""));
  if (!m) throw fail(400, "Use a JPG, PNG or WebP picture.");
  const buf = Buffer.from(m[2], "base64");
  const real = buf.length > 12 && (m[1] === "jpeg" ? buf[0] === 0xff && buf[1] === 0xd8 : m[1] === "png" ? buf.subarray(1, 4).toString() === "PNG" : buf.subarray(8, 12).toString() === "WEBP");
  if (!real) throw fail(400, "That file is not a readable picture.");
  if (buf.length > IMAGE_MAX) throw fail(413, "That picture is too large (8 MB at most).");
  return { buf, ext: m[1] === "jpeg" ? "jpg" : m[1] };
}

function createStudio(deps) {
  const stores = new Map();
  const active = new Set(); // renders and submits running in this process
  const phoneJobs = new Map(); // job id -> a video being joined on the phone (its timeline, and the timer that hands it to the server)
  const polling = new Set();
  const store = () => {
    const root = deps.dir();
    let s = stores.get(root);
    if (!s) {
      const open = (n) => persistentMap(path.join(root, n + ".json"), { max: 100000 });
      stores.set(root, (s = { root, projects: open("projects"), products: open("products"), creators: open("creators"), brands: open("brands"), pictures: open("pictures") }));
    }
    return s;
  };
  const abs = (rel) => path.join(store().root, rel);
  // ---------- pictures kept for the next ad ----------
  // A picture of this creator with this product (holding it, in a scene, or the product in her room) is kept under what it was made from
  // (the creator's photo, the product photo, the scene's words), in its own folder, so a later ad, or the same ad tried again, uses it
  // for free instead of paying for it again. A clip is already reused when its request is the same (generate), and the request includes the
  // start picture, so a kept picture also lets an ad tried again reuse the clips it had filmed.
  const fileHash = (rel) => { try { return sha(fs.readFileSync(abs(rel))); } catch { return ""; } };
  const picKey = (...parts) => sha(["picture", ...parts]);
  function keptPicture(key) {
    const k = store().pictures.get(key);
    if (!k || !k.file || !fs.existsSync(abs(k.file))) return null;
    return { file: write(`assets/${id("r")}${path.extname(k.file)}`, fs.readFileSync(abs(k.file))), cost: 0, reused: true };
  }
  function keepPicture(key, rel) {
    try { const kept = write(`kept/${key}${path.extname(rel)}`, fs.readFileSync(abs(rel))); store().pictures.set(key, { file: kept, at: Date.now() }); } catch {} // never stops the ad
  }
  // a file inside the studio folder as its link (a start picture shown for approval); null for anything outside it
  const fileUrl = (file) => { if (!file) return null; const r = path.relative(store().root, path.isAbsolute(file) ? file : abs(file)).split(path.sep).join("/"); return r && !r.startsWith("..") && /^(assets|clips|voice|renders|motion)\//.test(r) ? `/api/studio/file/${r}` : null; };
  const write = (rel, buf) => { fs.mkdirSync(path.dirname(abs(rel)), { recursive: true }); fs.writeFileSync(abs(rel), buf); return rel; };

  // ---------- creators ----------
  const influencer = (iid) => deps.influencers().find((x) => x.id === iid) || null;
  const faceOf = (iid) => { try { const f = deps.imgFile(iid); return f ? dataUrl(f) : null; } catch { return null; } }; // the creator's own photo, for the face check
  const anchorHash = (iid) => { const f = deps.imgFile(iid); return f ? sha(fs.readFileSync(f)) : null; };
  const profileOf = (iid) => store().creators.get(iid) || creatorLib.cleanProfile({});
  function creatorView(inf) {
    const p = profileOf(inf.id), views = creatorLib.VIEW_SLOT;
    const set = creatorLib.referenceSet(inf, { views: Object.keys(views).filter((v) => deps.viewFile(inf.id, v)), own: p.refs });
    const image = (r) => r.id === "anchor" ? `/api/influencers/${inf.id}/image` : r.id.startsWith("view:") ? `/api/influencers/${inf.id}/view/${r.id.slice(5)}`
      : r.id.startsWith("ref:") ? `/api/influencers/${inf.id}/refs/${r.id.slice(4)}` : `/api/studio/file/${p.refs.find((x) => "studio:" + x.id === r.id).file}`;
    return { id: inf.id, name: inf.name, desc: inf.desc || "", bio: bioLib.ofInfluencer(inf), real: !bioLib.unreal(inf), hasImage: !!deps.imgFile(inf.id), image: deps.imgFile(inf.id) ? `/api/influencers/${inf.id}/image` : null,
      profile: { ...p, voice: { ...p.voice, voice: p.voice.voice || inf.voice || "" } }, state: creatorLib.approvalState(p, anchorHash(inf.id)),
      references: set.map((r) => ({ ...r, image: image(r) })), missing: creatorLib.missingSlots(set),
      // how close the generated profiles are to the real pictures (set on the Influencers page)
      face: Object.fromEntries(Object.entries(inf.face || {}).map(([v, m]) => [v, { percent: faceMatch.percent(m.identity), verdict: faceMatch.verdict(m.identity) }])) };
  }
  const creators = () => deps.influencers().map(creatorView);
  function mustCreator(iid) { const inf = influencer(iid); if (!inf) throw fail(404, "That creator no longer exists."); return inf; }
  function saveCreator(iid, patch) {
    const inf = mustCreator(iid);
    store().creators.set(iid, creatorLib.cleanProfile(patch, profileOf(iid)));
    return creatorView(inf);
  }
  function approveCreator(iid) {
    const inf = mustCreator(iid), hash = anchorHash(iid);
    if (!hash) throw fail(400, "Save a picture for this creator first.");
    store().creators.set(iid, { ...profileOf(iid), approved: { at: Date.now(), anchor: hash } });
    return creatorView(inf);
  }
  function addCreatorRef(iid, slot, url) {
    const inf = mustCreator(iid), p = profileOf(iid);
    if (!creatorLib.SLOTS[slot]) throw fail(400, "Pick what the picture shows.");
    if (p.refs.length >= identity.MAX_REFS * 2) throw fail(400, "That is enough reference pictures; remove one first.");
    const { buf, ext } = readImage(url), rid = id("r");
    p.refs.push({ id: rid, slot, file: write(`assets/${rid}.${ext}`, buf) });
    store().creators.set(iid, p);
    return creatorView(inf);
  }
  function removeCreatorRef(iid, rid) {
    const inf = mustCreator(iid), p = profileOf(iid), r = p.refs.find((x) => x.id === rid);
    if (r) { fs.rmSync(abs(r.file), { force: true }); p.refs = p.refs.filter((x) => x !== r); store().creators.set(iid, p); }
    return creatorView(inf);
  }
  function creatorRefFile(iid, rid) {
    const [kind, key] = String(rid).split(":");
    if (rid === "anchor") return deps.imgFile(iid);
    if (kind === "view") return deps.viewFile(iid, key);
    if (kind === "ref") return deps.refFile(iid, key);
    if (kind === "studio") { const r = profileOf(iid).refs.find((x) => x.id === key); return r ? abs(r.file) : null; }
    return null;
  }

  // ---------- products ----------
  const productView = (p) => ({ ...p, images: p.images.map((i) => ({ ...i, url: `/api/studio/file/${i.file}` })), videos: p.videos.map((v) => ({ ...v, url: `/api/studio/file/${v.file}` })) });
  const mustProduct = (pid) => { const p = store().products.get(pid); if (!p) throw fail(404, "That product no longer exists."); return p; };
  const products = () => [...store().products.values()].sort((a, b) => b.updated - a.updated).map(productView);
  function saveProduct(body) {
    const old = body.id ? mustProduct(body.id) : { id: id("pr"), created: Date.now() };
    const next = { ...old, ...productLib.cleanProduct(body, old), id: old.id, updated: Date.now() };
    if (!next.name) throw fail(400, "Give the product a name.");
    store().products.set(next.id, next);
    return productView(next);
  }
  // what earlier ads for this product taught: kept on the product, last 10, and given to the writer next time
  function noteAd(pid, e = {}) {
    const p = mustProduct(pid), cut = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
    const entry = { t: Date.now(), outcome: e.outcome === "ready" ? "ready" : "failed", hook: cut(e.hook, 160), script: cut(e.script, 300), issues: (Array.isArray(e.issues) ? e.issues : []).map((x) => cut(x, 120)).filter(Boolean).slice(0, 5), error: cut(e.error, 200), seconds: Number(e.seconds) || null, credits: Number(e.credits) || null };
    p.adHistory = [...(p.adHistory || []), entry].slice(-10); p.updated = Date.now(); store().products.set(pid, p);
    return { adHistory: p.adHistory };
  }
  function addProductImage(pid, url, kind) {
    const p = mustProduct(pid);
    if (p.images.length >= MAX_PRODUCT_IMAGES) throw fail(400, `${MAX_PRODUCT_IMAGES} pictures at most.`);
    const { buf, ext } = readImage(url), iid = id("pi");
    p.images.push({ id: iid, kind: productLib.IMAGE_KINDS[kind] ? kind : p.images.length ? "angle" : "front", file: write(`assets/${iid}.${ext}`, buf) });
    p.updated = Date.now(); store().products.set(pid, p);
    return productView(p);
  }
  // ---- product pictures and the form, filled by the AI ----
  // one product picture (about US$0.068 on the image model) and its paid fidelity check (about US$0.012), measured on a real run, 2 January 2027
  const PRODUCT_PICTURE_ESTIMATE = PRODUCT_PICTURE_USD;
  const ANGLE_SHOTS = [
    ["angle", "the same product from a three-quarter angle, turned about 40 degrees to the left and seen slightly from above"],
    ["packaging", "the same product from the back or other side, showing the back panel and any details exactly as a real product would have"],
    ["detail", "a close-up detail of the same product: its material, texture, cap or opening, filling the frame"],
    ["studio", "the same product as a premium studio hero shot, the kind a brand puts on its own website and billboards: label towards the camera, standing on a smooth surface with a soft, true reflection under it, against a seamless backdrop in a colour taken from the product's own palette with a gentle gradient, one large soft key light from the front-left, a thin rim light tracing its edges, real soft contact shadow, shot on a 100mm lens at eye level"],
  ];
  const PICTURE_RULES = "Professional product photography: tack-sharp focus across the whole product, true-to-life colours and materials, clean highlights, no blown whites, no AI smoothing. Unless told otherwise, a plain soft light-grey studio background with even soft light. One single product centred, no hands, no people, no props, no extra text or watermarks.";
  const autofill = (body, as) => deps.productAutofill(body, as);
  // design a product from a few words (or none): the AI writes the listing, makes the front picture and saves it
  async function designProduct({ idea = "", cost } = {}, as) {
    const words = String(idea).trim().slice(0, 600);
    confirmed(cost, PRODUCT_PICTURE_ESTIMATE);
    const f = await autofill({ idea: words || "Invent one simple, appealing everyday consumer product that suits a short video ad." }, as);
    const r = await deps.productImage({ prompt: `A realistic photograph of a product: ${f.name}. ${f.description} Front view, straight on. ${PICTURE_RULES} Do not use a real brand's logo.` }, as);
    const saved = saveProduct({ name: f.name, description: f.description, category: f.category, features: [] });
    return addProductImage(saved.id, r.image, "front");
  }
  // more pictures of a real product photo, so close-ups and angle shots have something true to start from
  async function productAngles(pid, { cost } = {}, as) {
    const p = mustProduct(pid), photo = p.images.find((i) => i.kind === "front") || p.images[0];
    if (!photo) throw fail(400, "Add the product photo first.");
    const room = MAX_PRODUCT_IMAGES - p.images.length;
    if (room <= 0) throw fail(400, `${MAX_PRODUCT_IMAGES} pictures at most.`);
    // a kind whose check failed twice on an earlier ad is not tried (or paid for) again
    const shots = ANGLE_SHOTS.filter(([k]) => !p.images.some((i) => i.kind === k) && !(p.failedKinds || []).includes(k)).slice(0, room);
    if (!shots.length) throw fail(400, "Those pictures are already made.");
    confirmed(cost, PRODUCT_PICTURE_ESTIMATE * shots.length + (labelOf(p) ? 0 : LABEL_READ_USD));
    const ref = dataUrl(abs(photo.file));
    // the agreed amount is a hard limit: every try is counted at what it really cost, and no picture or remake starts that
    // could take the step past it. The first try of each kind is covered by the price; a remake only by money earlier kinds left
    const agreed = Number(cost);
    let made = 0, lastErr = null, spent = 0;
    // the real label is read once and kept on the product; the pictures copy it and the checks compare against it
    if (!labelOf(p) && deps.look) { const lb = await fidelity.readLabel((x) => deps.look(x, as), ref); spent += lb.cost; if (lb.lines.length) { const q = mustProduct(pid); q.label = lb.lines; store().products.set(pid, q); } }
    const label = labelOf(mustProduct(pid));
    // a try fits when it, and the first try of every kind still to come, stay inside the agreed amount
    const fits = (after) => spent + PRODUCT_PICTURE_ESTIMATE * (1 + after) <= agreed + 0.0005;
    for (const [n, [kind, what]] of shots.entries()) {
      try {
        // made, compared with the real photo, and made once more if the product or its label changed; a second failure is not kept
        let kept = null;
        for (let k = 0; k < 2 && !kept; k++) {
          if (!fits(shots.length - 1 - n)) { lastErr = lastErr || fail(402, "The pictures used the amount agreed for them, so no more were made."); break; }
          const r = await deps.productImage({ prompt: `Image 1 is the real product. Show ${what}. It must be the exact same item: same shape, proportions, colours, material, finish, logo and label artwork. Copy any printed words exactly and never invent new ones.${exactWords({ label })} ${PICTURE_RULES}`, refs: [ref] }, as);
          spent += Number(r.cost) > 0 ? Number(r.cost) : PRODUCT_PICTURE_ESTIMATE * 0.85;
          const v = await fidelity.check(deps.look && ((x) => deps.look(x, as)), ref, r.image, what, label);
          spent += Number(v.cost) || 0;
          if (v.ok) kept = r.image; else lastErr = fail(502, `The ${kind} picture changed the product (${v.why || "label or shape"}), so it was not kept.`);
          if (!v.ok && k === 1) { const q = mustProduct(pid); q.failedKinds = [...new Set([...(q.failedKinds || []), kind])]; store().products.set(pid, q); }
        }
        if (kept) { addProductImage(pid, kept, kind); made++; }
      } catch (e) { lastErr = e; }
    }
    spent = +spent.toFixed(6);
    if (!made) throw Object.assign(lastErr || fail(502, "No pictures came back, try again."), { spent });
    return { ...productView(mustProduct(pid)), cost: spent };
  }
  async function addProductVideo(pid, buf) {
    const p = mustProduct(pid);
    if (p.videos.length >= 4) throw fail(400, "4 videos at most.");
    const rel = await saveVideo(id("pv"), buf, "assets");
    p.videos.push({ id: path.basename(rel, ".mp4"), file: rel }); p.updated = Date.now(); store().products.set(pid, p);
    return productView(p);
  }
  function removeProductFile(pid, fid) {
    const p = mustProduct(pid);
    for (const k of ["images", "videos"]) { const f = p[k].find((x) => x.id === fid); if (f) { fs.rmSync(abs(f.file), { force: true }); p[k] = p[k].filter((x) => x !== f); } }
    store().products.set(pid, p);
    return productView(p);
  }
  async function saveVideo(name, buf, folder) {
    if (!buf?.length) throw fail(400, "Empty upload.");
    if (buf.length > VIDEO_MAX) throw fail(413, "Video too large (120 MB at most).");
    const rel = `${folder}/${name}.mp4`;
    write(rel, buf);
    const ok = (await deps.duration(abs(rel))) > 0 && (await deps.run(["-i", abs(rel), "-frames:v", "1", "-an", "-f", "null", "-"]).then((log) => /Video:/.test(String(log)), () => false));
    if (!ok) { fs.rmSync(abs(rel), { force: true }); throw fail(400, "That file is not a readable video."); }
    return rel;
  }

  // ---------- projects ----------
  // an older record is upgraded in memory when it is read and written back the next time it is saved; nothing else changes
  const upgrade = (p) => { if (p.schema !== SCHEMA) { p.schema = SCHEMA; p.production = p.production === "quick" ? "quick" : "campaign"; p.quick = p.quick || null; } return p; };
  const must = (pid) => { const p = store().projects.get(pid); if (!p) throw fail(404, "That project no longer exists."); return upgrade(p); };
  const save = (p) => { p.updated = Date.now(); store().projects.set(p.id, p); return p; };
  const blank = (name, mode, production) => ({
    id: id("ug"), schema: SCHEMA, production: ["quick", "life"].includes(production) ? production : "campaign", quick: null, motion: null,
    name: String(name || "New UGC video").slice(0, 80), mode: mode === "advanced" ? "advanced" : "simple", created: Date.now(), variantOf: null,
    creatorId: "", productId: "", brief: cleanBrief({}), writing: null, script: null, plan: null, approved: null,
    assets: {}, voice: {}, holding: null, jobs: [], post: {}, render: null, qc: null, exports: [],
  });
  function cleanBrief(given, old = {}) {
    const g = { ...old, ...given }, s = (v, n) => String(v || "").trim().slice(0, n), wps = Number(g.wps);
    return {
      format: director.FORMATS[g.format] || life.FORMATS[g.format] ? g.format : "demo", topic: s(g.topic, 400), places: life.cleanPlaces(g.places), look: director.LOOKS[g.look] ? g.look : "natural_daylight",
      duration: director.DURATIONS[g.duration] ? g.duration : "20-30", seconds: [10, 15, 20, 30].includes(Number(g.seconds)) && !(given.duration && given.seconds == null) ? Number(g.seconds) : 0, wps: wps >= 1.5 && wps <= 3.5 ? wps : director.DEFAULT_WPS,
      speaker: g.speaker === "spokesperson" ? "spokesperson" : "fictional", faceless: g.faceless === true, experience: s(g.experience, 600), notes: s(g.notes, 2400),
      language: s(g.language, 30), environment: s(g.environment, 200), model: s(g.model, 80), resolution: ["480p", "720p", "1080p"].includes(g.resolution) ? g.resolution : "720p",
    };
  }
  const productOf = (p) => (p.productId && store().products.get(p.productId)) || { ...productLib.cleanProduct({}), id: "" };
  const isLife = (p) => p.production === "life";
  // a Life video has no product; its one formats check is that the format is a life format
  const blockOf = (p) => (isLife(p) ? (life.FORMATS[p.brief.format] ? null : "Pick a kind of video.") : director.formatBlock(p.brief.format, p.brief));
  const wantsCopy = (p, s) => isLife(p) && !!s.copyMotion && !!p.motion && s.source === "video";
  const planHash = (p) => sha([p.plan?.shots, p.creatorId, p.creatorId ? anchorHash(p.creatorId) : "", p.productId]);
  const isApproved = (p) => !!p.approved && !!p.plan && p.approved.hash === planHash(p);
  const addJob = (p, job) => { const j = { id: id("j"), created: Date.now(), started: Date.now(), finished: null, estimate: 0, actual: null, status: STATUS.generating, error: null, references: [], settings: {}, ...job }; p.jobs.push(j); return j; };
  const finishJob = (j, status, extra = {}) => Object.assign(j, { status, finished: Date.now() }, extra);

  function costs(p) {
    const spent = (j) => (j.reused ? 0 : j.actual ?? (j.status === STATUS.done || j.status === STATUS.generating || j.status === STATUS.attention ? j.estimate : 0));
    const perShot = {};
    for (const j of p.jobs) if (j.shotId) perShot[j.shotId] = round((perShot[j.shotId] || 0) + spent(j));
    const planned = {};
    const models = deps.cachedModels();
    for (const s of p.plan?.shots || []) if (s.source === "video" && models[s.model] && !current(p, s, models)) planned[s.id] = director.shotPrice(models[s.model], s) || 0;
    return { total: round(p.jobs.reduce((a, j) => a + spent(j), 0)), reused: round(p.jobs.filter((j) => j.reused).reduce((a, j) => a + (j.actual ?? j.estimate), 0)), perShot, planned, toGo: round(Object.values(planned).reduce((a, b) => a + b, 0)) };
  }

  // ---------- what a shot is made from ----------
  // Life videos run on: each shot starts from the last frame of the shot before it (shot 1 ends on frame 2, shot 2 starts on frame 2, ...)
  function shotBefore(p, shot) {
    if (!isLife(p) || wantsCopy(p, shot)) return null;
    const i = (p.plan?.shots || []).findIndex((s) => s.id === shot.id), prev = i > 0 ? p.plan.shots[i - 1] : null;
    return prev && prev.source === "video" ? prev : null;
  }
  function lastFrameOf(file) {
    try {
      const out = `${file}.${Math.round(fs.statSync(file).mtimeMs)}.last.jpg`;
      if (!fs.existsSync(out)) require("child_process").execFileSync(deps.FFMPEG || "ffmpeg", ["-v", "error", "-y", "-sseof", "-0.25", "-i", file, "-update", "1", "-q:v", "2", out], { timeout: 20000, windowsHide: true });
      return fs.statSync(out).size > 0 ? out : null;
    } catch { return null; }
  }
  // A start picture that is not 9:16 (a 3:4 product picture) came back from the video model with black bars above and below (a real Veo
  // shot, 25 Dec 2026). So it is made 9:16 first: a plain studio background is extended in its own colour, anything else gets a soft
  // blurred fill of the same picture. A picture already 9:16 is only resized. Made once per picture and kept beside it.
  function verticalStart(file) {
    try {
      const out = `${file}.${Math.round(fs.statSync(file).mtimeMs)}.v916.jpg`;
      if (fs.existsSync(out) && fs.statSync(out).size > 0) return out;
      const cp = require("child_process"), ff = deps.FFMPEG || "ffmpeg";
      const edge = (y) => cp.execFileSync(ff, ["-v", "error", "-i", file, "-vf", `crop=iw:6:0:${y},scale=8:1:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { timeout: 20000, windowsHide: true });
      const px = Buffer.concat([edge(0), edge("ih-6")]), c = [0, 1, 2].map((k) => { const v = []; for (let i = k; i < px.length; i += 3) v.push(px[i]); return v; });
      const plain = px.length === 48 && c.every((v) => Math.max(...v) - Math.min(...v) <= 18);
      // the plain edge is continued from the picture's own first and last rows (no seam where a flat colour would meet a soft gradient)
      const info = String(cp.spawnSync(ff, ["-hide_banner", "-i", file], { timeout: 20000, windowsHide: true }).stderr || ""), [, w, h] = (info.match(/Video:.*?(\d{2,5})x(\d{2,5})/) || []).map(Number);
      if (!w || !h) return file;
      const k = Math.min(1080 / w, 1920 / h), sw = Math.round(w * k / 2) * 2, sh = Math.round(h * k / 2) * 2, x = (1080 - sw) / 2, y = Math.floor((1920 - sh) / 4) * 2;
      const vf = plain ? `scale=${sw}:${sh},pad=1080:1920:${x}:${y},fillborders=left=${x}:right=${1080 - sw - x}:top=${y}:bottom=${1920 - sh - y}:mode=smear`
        : "split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:2[bg];[b]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2";
      cp.execFileSync(ff, ["-v", "error", "-y", "-i", file, "-vf", vf, "-frames:v", "1", "-q:v", "2", out], { timeout: 30000, windowsHide: true });
      return fs.statSync(out).size > 0 ? out : file;
    } catch { return file; }
  }
  // the picture a product-only shot starts from: the one it names, else its own made picture (the close look from the detail picture, a product close-up from another angle), else the front. The same flat photo is not used for every beat.
  const productPicture = (product, shot) => product.images.find((i) => i.id === shot.productRef)
    || (shot.type === "detail" && product.images.find((i) => i.kind === "detail"))
    || (shot.type === "endcard" && product.images.find((i) => i.kind === "studio"))
    || (shot.type === "closeup" && shot.source === "video" && (product.images.find((i) => i.kind === "angle") || product.images.find((i) => i.kind === "packaging")))
    || product.images.find((i) => i.kind === "front") || product.images[0];
  // a scene picture counts only while it still matches the shot, the creator and the product it was made for
  function sceneOf(p, shot) {
    const sc = shot && shot.scene && p.scenes && p.scenes[shot.id];
    return sc && shot.scene.text === sc.text && !!shot.scene.product === !!sc.product && !!shot.scene.faceless === !!sc.faceless && sc.productId === p.productId && sc.anchor === anchorHash(p.creatorId) && fs.existsSync(abs(sc.file)) ? sc : null;
  }
  // The product's own stage: the reveal and close looks start from the real product placed in the creator's room (from a scene
  // picture), or a clean studio set when there is none, instead of the shop's white photo. Same label check; a failure keeps the real photo.
  const needsSet = (p) => !isLife(p) && (p.plan?.shots || []).some((s) => s.source === "video" && director.PRODUCT_ONLY.includes(s.type));
  function roomOf(p) {
    const pics = [...Object.values(p.scenes || {}).filter((x) => x.product), ...Object.values(p.scenes || {}), p.holding].filter((x) => x && x.file && x.productId === p.productId && fs.existsSync(abs(x.file)));
    return pics[0] ? abs(pics[0].file) : null;
  }
  function setOf(p) {
    const st = p.set, room = roomOf(p);
    return st && st.productId === p.productId && st.room === (room ? sha(fs.readFileSync(room)) : "studio") && fs.existsSync(abs(st.file)) ? st : null;
  }
  async function productSet(p, front, as) {
    const room = roomOf(p), roomUrl = room ? dataUrl(room) : null;
    const setKey = picKey("set", sha(front), room ? sha(fs.readFileSync(room)) : "studio"), keptSet = keptPicture(setKey);
    if (keptSet) { p.set = { file: keptSet.file, productId: p.productId, room: room ? sha(fs.readFileSync(room)) : "studio", where: room ? "room" : "studio", cost: 0, reused: true }; save(p); return; }
    const where = roomUrl
      ? "Image 2 shows a room. Put the product in exactly that room: the same walls, furniture, decor, colours and window light as image 2, on the most natural surface there for it (a desk, table or shelf), with nobody in the picture."
      : "Put the product on a clean, premium studio set: a seamless backdrop in a soft colour that suits the product, one soft key light, a gentle rim light and a subtle reflection under it.";
    const prompt = `Image 1 is the real product. ${where} The product is the exact same item as image 1: same shape, proportions, colours, material, finish, logo and label artwork, every printed word copied exactly, label towards the camera.${exactWords(productOf(p))} It sits at its true real-world size next to the things around it, centred and filling about half of a vertical frame, sharp, like a premium product shot. No hands, no people, no text or watermarks, no other brand's logo or screen.`;
    const job = addJob(p, { type: "image", provider: "openrouter", model: "google/gemini-3.1-flash-image", estimate: START_FRAME_ESTIMATE, references: ["product", ...(room ? ["room"] : [])], settings: { set: room ? "room" : "studio" } });
    active.add(job.id); save(p);
    try {
      let kept = null, why = "";
      for (let k = 0; k < 2 && !kept; k++) {
        const r = await deps.productImage({ prompt, refs: [front, ...(roomUrl ? [roomUrl] : [])], aspect: "9:16" }, as);
        const v = await fidelity.check(deps.look && ((x) => deps.look(x, as)), front, r.image, "the product on its own in a room or studio", labelOf(productOf(p)));
        if (v.ok) kept = r; else why = v.why || "label or shape";
      }
      if (!kept) throw fail(502, `The product's room picture changed the product (${why}); the reveal starts from the real photo.`);
      const { buf, ext } = readImage(kept.image), old = p.set;
      p.set = { file: write(`assets/${job.id}.${ext}`, buf), productId: p.productId, room: room ? sha(fs.readFileSync(room)) : "studio", where: room ? "room" : "studio", cost: kept.cost || 0 };
      keepPicture(setKey, p.set.file);
      if (old && old.file !== p.set.file) fs.rmSync(abs(old.file), { force: true });
      job.prompt = "product set: " + p.set.where;
      finishJob(job, STATUS.done, { actual: kept.cost ?? null });
    } catch (e) { finishJob(job, STATUS.failed, { error: e.message }); throw e; }
    finally { active.delete(job.id); save(p); }
  }
  function startPicture(p, shot, models) {
    if (shot.refs && shot.model === REF_MODEL && p.creatorId && !isLife(p)) {
      const person = creatorRefFile(p.creatorId, "anchor"), photo = productPicture(productOf(p), shot), room = adRoom(p);
      if (person && photo && room && fs.existsSync(person)) return { kind: "refs", ids: ["anchor", "product:" + photo.id, "room"], file: room, files: [person, abs(photo.file), room] };
    }
    const before = shotBefore(p, shot), clip = before && p.assets[before.id];
    if (clip && clip.file && fs.existsSync(abs(clip.file))) {
      const file = lastFrameOf(abs(clip.file));
      if (file) return { kind: "previous", ids: ["previous:" + before.id], file };
    }
    const product = productOf(p), photo = productPicture(product, shot);
    if (!isLife(p) && director.PRODUCT_ONLY.includes(shot.type)) {
      const st = shot.source === "video" && setOf(p); // a filmed product shot starts in her room (or the studio set); the end card keeps the real photo
      if (st) return { kind: "product", ids: ["set:" + st.where], file: abs(st.file) };
      return photo ? { kind: "product", ids: ["product:" + photo.id], file: abs(photo.file) } : null;
    }
    if (!p.creatorId) return null;
    const sc = sceneOf(p, shot); // this shot's own picture: the person in its place, with the real product when it is in the shot
    if (sc) return { kind: sc.product ? "holding" : "scene", ids: ["scene:" + shot.id], file: abs(sc.file) };
    if (shot.faceless) { const st = setOf(p); if (st) return { kind: "scene", ids: ["set:" + st.where], file: abs(st.file) }; } // hands only never falls back to a picture with the face
    const holding = p.holding && p.holding.productId === p.productId && p.holding.anchor === anchorHash(p.creatorId) && fs.existsSync(abs(p.holding.file)) ? p.holding : null;
    if (shot.creatorRef === "auto" && holding && ["medium", "holding"].includes(shot.framing)) return { kind: "holding", ids: ["creator+product"], file: abs(holding.file) };
    const who = influencer(p.creatorId); if (!who) return null; // the creator is gone: no picture of them, never an error while the page is only drawing
    const view = creatorView(who);
    const ref = shot.creatorRef === "auto" || shot.creatorRef === "none" ? creatorLib.pickReference(view.references, shot.framing) || view.references.find((r) => r.id === "anchor") : view.references.find((r) => r.id === shot.creatorRef);
    const file = ref && creatorRefFile(p.creatorId, ref.id);
    return file ? { kind: "creator", ids: [ref.id], slot: ref.slot, file } : null;
  }
  function request(p, shot, models) {
    const m = models[shot.model], product = productOf(p), profile = p.creatorId ? profileOf(p.creatorId) : creatorLib.cleanProfile({});
    const start = startPicture(p, shot, models);
    if (!m || !start) return null;
    const hasPerson = start.kind !== "product";
    const lock = hasPerson ? creatorLib.lockPlan(profile, m, shot.framing) : { text: "", endOnStart: false };
    let prompt = isLife(p) ? life.shotPrompt(shot, { profile, lockText: lock.text, copyMotion: wantsCopy(p, shot) }) : shot.quickPrompt ? director.quickPrompt(shot, { product, lockText: lock.text, hasPerson }) : director.shotPrompt(shot, { profile, product, lockText: lock.text, hasPerson, holding: start.kind === "holding" });
    if (shot.fix) prompt = prompt + " " + shot.fix; // the smallest fix the clip check asked for (lookShot)
    if (start.kind === "refs") prompt = "REFERENCES: image 1 is the person: the same face, hair, skin, outfit and jewellery. Image 2 is the exact product: the same shape, colours, finish, logo and every word on the label. Image 3 is the room this ad is filmed in: the same walls, window, furniture, surface, objects and light. One continuous real shot in that room, never a collage or a picture inside the picture. " + prompt;
    const seconds = director.genSeconds(m, shot.duration);
    const settings = { duration: seconds, resolution: shot.resolution, aspect_ratio: "9:16", generate_audio: shot.speech === "native", lock: hasPerson ? profile.lock : null, endPicture: lock.endOnStart, copyMotion: wantsCopy(p, shot) };
    if (start.kind === "previous") settings.endPicture = false; // it must be free to move on from the last shot's frame
    if (start.kind === "refs") settings.endPicture = false;
    return { start, prompt, settings, endOnStart: lock.endOnStart && !["previous", "refs"].includes(start.kind), fingerprint: sha([shot.model, prompt, settings, ...(start.files || [start.file]).map((f) => sha(fs.readFileSync(f))), wantsCopy(p, shot) ? p.motion.hash : ""]) };
  }
  // does the clip we have still match the shot as written?
  function current(p, shot, models = deps.cachedModels()) {
    const a = p.assets[shot.id];
    if (!a) return false;
    if (a.kind === "upload" || !models[shot.model]) return true;
    return request(p, shot, models)?.fingerprint === a.fingerprint;
  }
  function shotProblems(p, shot, models) {
    const blockers = director.validateShot(shot, models), warnings = [];
    if (shot.source === "photo" && !productOf(p).images.length) blockers.push("Add a product photo for this shot.");
    if (shot.speech === "native") { warnings.push(...director.scriptWarnings(shot.dialogue)); const pace = director.paceWarning(shot); if (pace) warnings.push(pace); }
    else { const act = director.actionWarning(shot); if (act) warnings.push(act); }
    if (shot.source === "video") {
      const start = startPicture(p, shot, models);
      if (!start) blockers.push(director.PRODUCT_ONLY.includes(shot.type) ? "Add a product photo for this shot." : "Pick a creator with a picture.");
      else if (["demo", "unboxing"].includes(shot.type) && !["holding", "refs"].includes(start.kind)) blockers.push("Make the picture of the creator with your product first (Production), so the model doesn't invent the product.");
      else if (start.kind === "creator" && !isLife(p)) warnings.push("The product is not in this shot's start picture, so the model may draw it wrongly or not at all.");
    }
    if (isLife(p) && shot.copyMotion) {
      const m = models[shot.model];
      if (!p.motion) blockers.push("Add the movement clip for this shot (Production), or switch 'copy the movement' off.");
      else if (m && !((m.tags || []).includes("video-reference") || (m.inputs || []).includes("video"))) blockers.push(`${m.name} can't copy the movement from a clip. Pick a model that takes a video reference, or switch it off.`);
      else if (!(deps.publicUrl && deps.publicUrl())) blockers.push("Copying a movement needs the server's public address (PUBLIC_URL), so the model can fetch the clip. It works on the live server, not on this computer.");
    }
    return { blockers, warnings };
  }

  function stageStatus(p, view) {
    const out = {};
    out.creator = !p.creatorId ? STATUS.ready : view.creator?.state === "approved" ? STATUS.done : view.creator?.state === "unapproved" ? STATUS.approval : STATUS.attention;
    const pr = productOf(p);
    out.product = !p.productId ? STATUS.ready : pr.images.length ? STATUS.done : STATUS.attention;
    out.director = !p.plan ? STATUS.ready : isApproved(p) ? STATUS.done : STATUS.approval;
    const shots = p.plan?.shots || [], latest = (sid) => [...p.jobs].reverse().find((j) => j.shotId === sid && j.type === "video");
    const have = (s) => (s.source === "photo" ? pr.images.length > 0 : !!p.assets[s.id]) && (s.speech !== "voiceover" || !s.narration || !!p.voice[s.id]);
    out.production = p.jobs.some((j) => ["video", "image", "voice"].includes(j.type) && j.status === STATUS.generating) ? STATUS.generating
      : shots.some((s) => !p.assets[s.id] && latest(s.id)?.status === STATUS.failed) ? STATUS.failed
        : view.shots?.some((s) => s.stale) || p.jobs.some((j) => j.status === STATUS.attention) ? STATUS.attention
          : shots.length && shots.every(have) ? STATUS.done : STATUS.ready;
    const r = p.render;
    out.post = !r ? STATUS.ready : r.status === STATUS.done ? (r.input === renderInput(p) ? STATUS.done : STATUS.attention) : r.status;
    const open = openIssues(p);
    out.review = !p.qc ? STATUS.ready : out.post !== STATUS.done || open.some((i) => i.severity === "fail") ? STATUS.attention : p.exports.some((e) => e.input === p.render.input) ? STATUS.done : STATUS.approval;
    return out;
  }

  // a render or submit that was cut off by a restart is not silently repeated: it is shown for the user to check
  function settle(p) {
    for (const j of p.jobs) if (j.status === STATUS.generating && !j.jobId && !active.has(j.id) && !phoneJobs.has(j.id)) finishJob(j, STATUS.attention, { error: "The server stopped while this was being sent. Check History before trying again, so you don't pay twice." });
    if (p.render?.status === STATUS.generating && !active.has(p.id) && !phoneJobs.has(p.render.job)) p.render = { ...p.render, status: STATUS.attention, error: "The server stopped during the assembly. Assemble again (free)." };
  }

  async function view(pid) {
    const p = must(pid);
    settle(p);
    if (p.creatorId && !influencer(p.creatorId) && deps.influencers().length) { p.creatorId = ""; p.holding = null; save(p); } // the creator was deleted: the project is asked for a new one instead of failing on every step
    const models = await deps.models().catch(() => ({}));
    const creator = p.creatorId && influencer(p.creatorId) ? creatorView(influencer(p.creatorId)) : null;
    const product = p.productId && store().products.get(p.productId) ? productView(store().products.get(p.productId)) : null;
    const shots = (p.plan?.shots || []).map((s) => {
      const a = p.assets[s.id], problems = shotProblems(p, s, models), start = s.source === "video" ? startPicture(p, s, models) : null;
      return { ...s, price: s.source === "video" && models[s.model] ? director.shotPrice(models[s.model], s) : 0, provider: models[s.model]?.route || null,
        genSeconds: models[s.model] ? director.genSeconds(models[s.model], s.duration) : null, maxSeconds: models[s.model]?.durs?.at(-1) || null, start: start ? { kind: start.kind, slot: start.slot || null, url: fileUrl(start.file) } : null, ...problems,
        clip: a ? `/api/studio/file/${a.file}` : null, clipCheck: a?.check || null, clipLook: a?.look || null, clipVoice: a?.voice || null, clipOriginal: !!a?.original, stale: s.source === "video" && !!a && !current(p, s, models),
        job: [...p.jobs].reverse().find((j) => j.shotId === s.id && j.type === "video") || null,
        voiceTrack: p.voice[s.id] ? { url: `/api/studio/file/${p.voice[s.id].file}`, seconds: p.voice[s.id].seconds, timing: p.voice[s.id].timing, stale: p.voice[s.id].text !== s.narration } : null };
    });
    const claims = p.plan && !isLife(p) ? productLib.checkClaims(p.plan.shots.map((s) => s.dialogue || s.narration).join(" "), productOf(p), { experience: p.brief.experience }) : [];
    const out = { ...p, creator, product, shots, claims, approvedNow: isApproved(p), formatProblem: blockOf(p), post: post.settings(p.post, productOf(p)),
      holding: p.holding ? { ...p.holding, url: `/api/studio/file/${p.holding.file}` } : null, holdingEstimate: START_FRAME_ESTIMATE,
      render: p.render ? { ...p.render, url: p.render.file ? `/api/studio/file/${p.render.file}` : null, stale: p.render.status === STATUS.done && p.render.input !== renderInput(p) } : null,
      held: heldNow(p) ? p.hold.reasons : null,
      qc: p.qc ? { ...p.qc, open: openIssues(p).length } : null,
      exports: p.exports.map((e) => ({ ...e, url: `/api/studio/file/${e.file}` })), costs: costs(p) };
    out.motion = p.motion ? { ...p.motion, url: `/api/studio/file/${p.motion.file}` } : null;
    out.publicUrl = !!(deps.publicUrl && deps.publicUrl());
    out.stages = stageStatus(p, out);
    return out;
  }

  // a blank quick clip (nothing chosen, nothing made) is not kept in a pile: only the newest one stays
  const isBlank = (p) => !p.productId && !p.creatorId && !p.plan && !p.jobs.length && !p.exports.length && !p.holding;
  // production: remove every blank project of that kind; without it, keep only the newest blank of each kind
  function pruneBlank(production) {
    const blanks = [...store().projects.values()].map(upgrade).filter(isBlank).sort((x, y) => y.updated - x.updated);
    const seen = new Set();
    for (const p of blanks) {
      if (production ? p.production === production : seen.has(p.production)) store().projects.delete(p.id);
      seen.add(p.production);
    }
  }
  const projects = () => (pruneBlank(), [...store().projects.values()]).sort((a, b) => b.updated - a.updated)
    .map((p) => upgrade(p)).map((p) => ({ id: p.id, name: p.name, mode: p.mode, production: p.production, empty: !p.productId && !p.creatorId && !p.plan && !p.jobs.length && !p.exports.length, updated: p.updated, variantOf: p.variantOf, cost: costs(p).total, shots: p.plan?.shots.length || 0, exports: p.exports.length }));
  const create = (body = {}) => { pruneBlank(["campaign", "life"].includes(body.production) ? body.production : "quick"); const p = blank(body.name, body.mode, body.production); if (p.production === "life") p.brief = cleanBrief({ format: "hi_guys", duration: "10-15" }, p.brief); if (body.creatorId) { mustCreator(body.creatorId); p.creatorId = body.creatorId; } if (body.productId) { mustProduct(body.productId); p.productId = body.productId; } save(p); return view(p.id); };
  function update(pid, patch = {}) {
    const p = must(pid);
    if (typeof patch.name === "string") p.name = patch.name.slice(0, 80) || p.name;
    if (["simple", "advanced"].includes(patch.mode)) p.mode = patch.mode;
    if (typeof patch.creatorId === "string") { if (patch.creatorId) mustCreator(patch.creatorId); p.creatorId = patch.creatorId; }
    if (typeof patch.productId === "string") { if (patch.productId) mustProduct(patch.productId); p.productId = patch.productId; }
    if (patch.brief) p.brief = cleanBrief(patch.brief, p.brief);
    if (patch.post) p.post = post.settings({ ...p.post, ...patch.post }, productOf(p));
    save(p);
    return view(pid);
  }
  function remove(pid) {
    const p = must(pid);
    if (p.jobs.some((j) => j.status === STATUS.generating)) throw fail(409, "Something is still being made for this project. Wait for it to finish.");
    store().projects.delete(pid);
    fs.rmSync(abs(`renders/${pid}`), { recursive: true, force: true });
    const used = new Set([...store().projects.values()].flatMap((x) => [...Object.values(x.assets).map((a) => a.file), ...Object.values(x.voice).map((v) => v.file), ...Object.values(x.scenes || {}).map((v) => v.file), x.set?.file, x.holding?.file]));
    for (const f of [...Object.values(p.assets).map((a) => a.file), ...Object.values(p.voice).map((v) => v.file), ...Object.values(p.scenes || {}).map((v) => v.file), p.set?.file, p.holding?.file]) if (f && !used.has(f)) fs.rmSync(abs(f), { force: true });
    return { ok: true };
  }
  // a variation reuses every clip and voice that already exists; they cost it nothing
  function duplicate(pid, name) {
    const from = must(pid), p = structuredClone(from);
    p.id = id("ug"); p.name = String(name || `${from.name} (variation)`).slice(0, 80); p.created = Date.now(); p.variantOf = from.variantOf || from.id;
    p.jobs = p.jobs.filter((j) => j.status === STATUS.done).map((j) => ({ ...j, reused: true }));
    p.render = null; p.qc = null; p.exports = [];
    save(p);
    return view(p.id);
  }
  function compare(pid) {
    const p = must(pid), root = p.variantOf || p.id;
    return [...store().projects.values()].filter((x) => x.id === root || x.variantOf === root).sort((a, b) => a.created - b.created).map((x) => {
      const c = costs(x);
      return { id: x.id, name: x.name, hook: x.plan?.hook || "", format: director.FORMATS[x.brief.format], cost: c.total, reused: c.reused,
        seconds: x.render?.seconds || x.plan?.totalSeconds || null, score: x.qc?.report?.score ?? null, qc: x.qc?.report?.status || "unchecked", exports: x.exports.length };
    });
  }

  // ---------- Creative Director ----------
  // the study of real selling videos for a project's product: reused for 14 days, made again when the product changes. Never blocks writing.
  // every attempt goes to the Intelligence agent (lib/intelligence/agent-learning.js); recording never stops the studio
  const learn = (e) => { try { return deps.learn ? deps.learn.record(e) : null; } catch { return null; } };
  // earlier ads for this product, for the writer: keep the hooks that made a finished ad, never repeat what failed, write a fresh one
  function pastAds(pr) {
    const h = (pr && pr.adHistory) || [];
    if (!h.length) return "";
    const ok = h.filter((x) => x.outcome === "ready" && x.hook), bad = h.filter((x) => x.outcome !== "ready");
    return ["EARLIER ADS FOR THIS SAME PRODUCT (write a new angle; do not repeat a hook word for word):",
      ok.length ? "Finished ads opened with: " + ok.slice(-3).map((x) => "\"" + x.hook + "\"").join("; ") : "",
      bad.length ? "Went wrong before: " + [...new Set(bad.slice(-3).flatMap((x) => x.issues.length ? x.issues : [x.error]).filter(Boolean))].slice(0, 4).join("; ") : ""].filter(Boolean).join("\n");
  }
  async function studyProduct(p) {
    const pr = p.productId && store().products.get(p.productId);
    if (!pr || !deps.research) return null;
    if (research.fresh(pr, pr.research)) return pr.research;
    // the same product (or one just like it) was studied before under another entry: use that, never pay to read the same videos again
    const twin = [...store().products.values()].find((o) => o.id !== pr.id && research.fresh(pr, o.research));
    if (twin) { store().products.set(pr.id, { ...pr, research: twin.research }); return twin.research; }
    const job = addJob(p, { type: "text", provider: "openrouter", model: "", prompt: "Research: what sells " + (pr.category || pr.name) });
    active.add(job.id); save(p);
    try {
      const r = await research.study(pr, deps.research);
      finishJob(job, r.notes ? STATUS.done : STATUS.failed, { actual: r.cost || 0, ...(r.notes ? {} : { error: "No selling videos or web findings were found." }) });
      if (r.notes) { const now = store().products.get(pr.id); if (now) store().products.set(pr.id, { ...now, research: r }); }
      return r;
    } catch (e) { finishJob(job, STATUS.failed, { error: e.message }); return null; }
    finally { active.delete(job.id); save(p); }
  }
  // every spoken line says the product's and brand's names as words (lib/ugc/say-name.js), never letter by letter
  function sayNames(parsed, pr) {
    if (!parsed || !pr) return parsed;
    const names = { name: pr.name, brand: (pr.brand && pr.brand.name) || "", sayAs: pr.sayAs || "" };
    return { ...parsed, scripts: (parsed.scripts || []).map((sc) => ({ ...sc, lines: (sc.lines || []).map((l) => (l.text ? { ...l, text: sayName.fixSpoken(l.text, names) } : l)) })) };
  }
  async function writeScripts(pid, { fresh = false } = {}) {
    const p = must(pid);
    if (!p.productId && !isLife(p)) throw fail(400, "Choose the product first.");
    const block = blockOf(p);
    if (block) throw fail(400, block);
    // research before writing: what already sells this kind of product (lib/ugc/research.js), studied once and kept on the product
    const studied = isLife(p) ? null : await studyProduct(p);
    const learnt = deps.learn ? await deps.learn.briefFor({ agent: "writer", task: "ugc script", text: [productOf(p)?.name, productOf(p)?.category, p.brief.format, p.brief.notes].filter(Boolean).join(" ") }).catch(() => "") : "";
    const brief = { ...p.brief, notes: [p.brief.notes, studied && studied.notes, pastAds(productOf(p)), learnt].filter(Boolean).join("\n\n") };
    const messages = isLife(p) ? life.writerMessages(p.brief, p.creatorId ? profileOf(p.creatorId) : {}) : director.writerMessages(productOf(p), brief, p.creatorId ? profileOf(p.creatorId) : {});
    // brand memory (release 7): how this brand's earlier ads went, as evidence for the writer; nothing when there is too little
    const lessons = !isLife(p) && bible.brandLessons(brandOf(productOf(p).brand && (productOf(p).brand.name || productOf(p).brand)));
    if (lessons && Array.isArray(messages) && messages[0] && typeof messages[0].content === "string") messages[0] = { ...messages[0], content: messages[0].content + "\n\n" + lessons };
    const key = sha([messages]);
    if (!fresh && p.writing?.key === key) return view(pid);
    const job = addJob(p, { type: "text", provider: "openrouter", model: "", prompt: messages[1].content });
    active.add(job.id); save(p);
    try {
      const r = await deps.ask({ messages, job: "script" });
      const parsed = sayNames(director.parseWriting(r.text), productOf(p));
      if (deps.noteModel) deps.noteModel("script", r.model, !!parsed);
      learn({ agent: "writer", task: "ugc script", model: r.model, ok: !!parsed, what: parsed ? null : "The writer's answer was not readable JSON with three scripts.", cost: r.cost });
      if (!parsed) { finishJob(job, STATUS.failed, { actual: r.cost || 0, model: r.model, error: "The writer's answer was unreadable." }); throw fail(502, "The writer's answer was unreadable. Try again."); }
      finishJob(job, STATUS.done, { actual: r.cost || 0, provider: r.provider, model: r.model });
      const exp = { experience: p.brief.experience };
      p.writing = { key, ...parsed, scripts: parsed.scripts.map((s) => ({ ...s, story: storyCheck.check(s), seconds: director.speakingSeconds(s.lines.map((l) => l.text).join(" "), p.brief.wps), claims: isLife(p) ? [] : productLib.checkClaims(s.lines.map((l) => l.text).join(" "), productOf(p), exp).filter((c) => c.severity !== "info") })) };
    } catch (e) { if (job.status === STATUS.generating) finishJob(job, STATUS.failed, { error: e.message }); throw e; }
    finally { active.delete(job.id); save(p); }
    return view(pid);
  }
  // pick one of the three (optionally with another hook), or use your own text; both rebuild the plan
  // the writer's lines without any sentence the claim check fails; a line left empty goes, but never every line
  function dropUnbacked(lines, product, experience) {
    const out = (lines || []).map((l) => {
      const bad = new Set(productLib.checkClaims(l.text, product, { experience }).filter((c) => c.severity === "fail").map((c) => c.sentence));
      return bad.size ? { ...l, text: productLib.sentences(l.text).filter((x) => !bad.has(x)).join(" ") } : l;
    }).filter((l) => String(l.text || "").trim());
    return out.length ? out : lines;
  }
  async function makePlan(pid, { script: index = null, hook = null, text = null } = {}) {
    const p = must(pid);
    if (!p.productId && !isLife(p)) throw fail(400, "Choose the product first.");
    const block = blockOf(p);
    if (block) throw fail(400, block);
    let script = p.script;
    if (typeof text === "string" && text.trim()) { script = director.scriptFromText(text); learn({ agent: "writer", task: "ugc script", ok: false, by: "owner", what: "The owner wrote their own script instead of using the three offered.", text: (p.writing?.scripts || []).map((s) => s.lines.map((l) => l.text).join(" ")).join(" | "), fix: "The owner's script: " + text }); }
    else if (index != null) {
      script = structuredClone(p.writing?.scripts?.[index]);
      if (!script) throw fail(400, "Write the scripts first.");
      delete script.claims; delete script.seconds;
      if (!isLife(p)) script.lines = dropUnbacked(script.lines, productOf(p), p.brief.experience); // a writer's sentence the claim check would block is taken out here, so an ad never stops on it
    }
    if (!script?.lines?.length) throw fail(400, "Choose a script or type your own.");
    if (typeof hook === "string" && hook.trim()) script.lines[0] = { ...script.lines[0], text: hook.trim().slice(0, 300), role: "opening" };
    if (!isLife(p)) script = sayNames({ scripts: [script] }, productOf(p)).scripts[0]; // the name as it is said, however it was typed ("M A C ximal" -> "Macximal")
    const models = await deps.models().catch(() => ({}));
    const model = models[p.brief.model] ? p.brief.model : models[deps.defaultModel] ? deps.defaultModel : Object.keys(models)[0] || "";
    const res = models[model]?.res?.includes(p.brief.resolution) ? p.brief.resolution : models[model]?.res?.[0] || p.brief.resolution;
    p.script = script;
    p.plan = isLife(p) ? life.buildPlan({ script, brief: p.brief, concept: p.writing?.concept, audience: p.writing?.audience, model, resolution: res, maxSeconds: models[model]?.durs?.at(-1) || 0 }) : director.buildPlan({ script, brief: p.brief, product: productOf(p), hasPhoto: productOf(p).images.length > 0, concept: p.writing?.concept, audience: p.writing?.audience, model, resolution: res, maxSeconds: models[model]?.durs?.at(-1) || 0, durs: models[model]?.durs || [], speaks: !!director.capabilities(models[model])?.speaks });
    if (!isLife(p)) { useReferences(p.plan, models); cheapWhereItFits(p.plan, models); }
    p.bible = { world: bible.worldOf(p.plan, p.brief), versions: [] }; // a new plan is a new world; changes to it are versioned (bibleChange)
    p.approved = null; p.assets = {}; p.voice = {}; p.render = null; p.qc = null;
    save(p);
    return view(pid);
  }
  // ---------- Production Bible: brands and the ad's world (lib/ugc/bible.js) ----------
  const brandOf = (name) => { const k = String(name || "").trim().toLowerCase(); return k ? store().brands.get(k) || null : null; };
  function saveBrand(b = {}) {
    const name = String(b.name || "").trim();
    if (!name) throw fail(400, "Give the brand's name.");
    const rec = bible.mergeBrand(brandOf(name) || { name }, { ...b, name });
    store().brands.set(rec.key, rec);
    return rec;
  }
  // a change to the ad's place, light, outfit or props, for one shot, the rest of the ad or all of it; the shots it touches need approving again
  function bibleChange(pid, b = {}) {
    const p = must(pid);
    if (!p.plan) throw fail(400, "Plan the shots first.");
    const r = bible.applyChange(p.bible || { world: bible.worldOf(p.plan, p.brief), versions: [] }, p.plan.shots, b);
    p.bible = r.bible; p.plan.shots = r.shots;
    save(p);
    return view(pid);
  }
  // the ad's highlight colour: the brand's own, when it reads well on screen (lib/ugc/bible.js accentFor)
  const withAccent = (opts, pr) => { const a = bible.accentFor(brandOf(pr && pr.brand && (pr.brand.name || pr.brand))); return a ? { ...opts, accent: a } : opts; };
  // Reference video (proven in a real test, 25 Dec 2026): Wan 3.0 given the creator's photo, the real product photo and the ad's room keeps the
  // room, the outfit and the product the same in every shot, with no picture made for each shot (which is where collages and rooms that change
  // came from). Only a shot where nobody speaks on camera; when the model is missing or unpriced, shots keep their own start pictures.
  const REF_MODEL = "alibaba/wan-3.0";
  // the good model where it shows, a cheaper one where it fits: a b-roll shot (the person moving through a moment, not talking, not the
  // product's reveal) goes to the cheapest model that starts from the picture, offers its length and size, and is at most one step below
  // the ad's model in quality. The face, the hands with the product and the reveal keep the ad's model. Nothing is filmed twice for it.
  function cheapWhereItFits(plan, models) {
    for (const shot of plan?.shots || []) { const c = director.cheaperFor(shot, models); if (c) { shot.cheaper = { from: shot.model, saves: c.saves }; shot.model = c.model; } }
  }
  function useReferences(plan, models) {
    const m = models[REF_MODEL];
    if (!plan || !m || !m.price) return;
    for (const s of plan.shots || []) {
      if (!s.scene || s.source !== "video" || s.speech === "native" || director.PRODUCT_ONLY.includes(s.type)) continue;
      s.model = REF_MODEL; s.refs = true;
      if (!(m.res || []).includes(s.resolution)) s.resolution = (m.res || []).includes("720p") ? "720p" : m.res?.[0] || s.resolution;
    }
  }
  // the ad's room for reference shots: the one picture made for them (the first), then the product's room, then none
  function adRoom(p) {
    for (const s of p.plan?.shots || []) { const sc = s.refs && sceneOf(p, s); if (sc && sc.file && fs.existsSync(abs(sc.file))) return abs(sc.file); }
    return null;
  }
  function editShot(pid, sid, patch = {}) {
    const p = must(pid), shots = p.plan?.shots || [], i = shots.findIndex((s) => s.id === sid);
    if (patch.add) shots.splice(i + 1 || shots.length, 0, { ...director.editShot(shots[i] || shots.at(-1), {}), id: id("s"), dialogue: "", narration: "", speech: "none", type: "broll", framing: "medium" });
    else if (i < 0) throw fail(404, "That shot no longer exists.");
    else if (patch.remove) { if (shots.length < 2) throw fail(400, "A video needs at least one shot."); shots.splice(i, 1); }
    else if (patch.move) { const k = i + (patch.move < 0 ? -1 : 1); if (k >= 0 && k < shots.length) shots.splice(k, 0, ...shots.splice(i, 1)); }
    else if (patch.perform) { const p2 = director.PERFORMANCE[patch.perform]; if (p2) Object.assign(shots[i], p2, { role: patch.perform }); }
    else {
      const before = shots[i].place;
      shots[i] = director.editShot(shots[i], patch);
      // a new place brings its own scene and light, unless they were edited by hand in the same save
      if (isLife(p) && life.PLACES[shots[i].place] && shots[i].place !== before) {
        if (!("environment" in patch)) shots[i].environment = life.PLACES[shots[i].place].scene;
        if (!("lighting" in patch)) shots[i].lighting = life.PLACES[shots[i].place].light;
      }
    }
    p.plan.totalSeconds = shots.reduce((a, s) => a + s.duration, 0);
    p.plan.hook = shots[0].dialogue || shots[0].narration;
    save(p);
    return view(pid);
  }
  function setAll(pid, { model, resolution }) {
    const p = must(pid);
    if (!p.plan) throw fail(400, "Make the plan first.");
    p.brief = cleanBrief({ ...(model ? { model } : {}), ...(resolution ? { resolution } : {}) }, p.brief);
    for (const s of p.plan.shots) { if (s.cheaper) { s.model = s.cheaper.from; delete s.cheaper; } if (model) s.model = model; if (resolution) s.resolution = resolution; }
    if (!model && !isLife(p)) { try { cheapWhereItFits(p.plan, deps.cachedModels()); } catch {} } // a new size: the cheaper model is chosen again for it
    save(p);
    return view(pid);
  }
  async function approve(pid, { weak = false } = {}) {
    const p = must(pid);
    if (!p.plan) throw fail(400, "Make the plan first.");
    if (!p.creatorId) throw fail(400, "Choose a creator first.");
    if (creatorLib.approvalState(profileOf(p.creatorId), anchorHash(p.creatorId)) !== "approved") throw fail(400, "Approve the creator first (Creator stage).");
    const block = blockOf(p);
    if (block) throw fail(400, block);
    const bad = isLife(p) ? [] : productLib.checkClaims(p.plan.shots.map((s) => s.dialogue || s.narration).join(" "), productOf(p), { experience: p.brief.experience }).filter((c) => c.severity === "fail");
    if (bad.length) throw fail(400, `Fix this line first. "${bad[0].sentence}": ${bad[0].why}`);
    // Approving is what lets paid clips be made, so a script the free story check fails is held here first. Nothing is blocked for good:
    // the owner can fix the script, or approve it anyway.
    const story = isLife(p) ? null : storyCheck.check(p.script || { lines: [] });
    if (story && story.status === "fail" && !weak) throw fail(409, "The story check failed (" + story.score + " of 100), and clips cost money. " + story.items.filter((i) => i.severity === "warning").slice(0, 3).map((i) => i.problem + " " + i.fix).join(" "), { weakStory: true, score: story.score, items: story.items });
    p.approved = { at: Date.now(), hash: planHash(p), plan: structuredClone(p.plan) };
    save(p);
    return view(pid);
  }
  const mustApproved = (p) => { if (!isApproved(p)) throw fail(409, "Approve the plan first. It changed or was never approved."); if (p.production !== "quick" && creatorLib.approvalState(profileOf(p.creatorId), anchorHash(p.creatorId)) !== "approved") throw fail(409, "The creator needs approval again."); };
  // the user accepted this price; anything dearer is asked again
  const confirmed = (given, price) => { if (!(Number(given) >= price - 0.0005)) throw fail(409, "Confirm the cost first.", { needsConfirm: true, price }); };

  // ---------- Production ----------
  // the product's real size goes to every picture, and the size measured for a picture is kept on the product so it is measured once
  const sizeCm = (pr) => (pr && pr.size && pr.size.height ? { size_cm: pr.size } : {});
  function keepSize(p, size) {
    const pr = p.productId && store().products.get(p.productId);
    if (!pr || (pr.size && pr.size.height) || !size || !(Number(size.height) > 0)) return;
    store().products.set(pr.id, { ...pr, size: { height: Number(size.height), ...(Number(size.width) > 0 ? { width: Number(size.width) } : {}) } });
  }
  async function holdingPicture(pid, { cost } = {}, as) {
    const p = must(pid);
    if (!p.creatorId || !p.productId) throw fail(400, "Choose the creator and the product first.");
    mustCreator(p.creatorId);
    if (p.production !== "quick" && creatorLib.approvalState(profileOf(p.creatorId), anchorHash(p.creatorId)) !== "approved") throw fail(409, "Approve the creator first.");
    const product = productOf(p), photo = product.images.find((i) => i.kind === "front") || product.images[0];
    if (!photo) throw fail(400, "Add a product photo first.");
    const holdKey = picKey("holding", anchorHash(p.creatorId), fileHash(photo.file), product.place || "auto", JSON.stringify(sizeCm(product)));
    const kept = keptPicture(holdKey); // made for an earlier ad of this creator and product: free
    if (kept) {
      p.holding = { file: kept.file, productId: p.productId, anchor: anchorHash(p.creatorId), cost: 0, reused: true };
      addJob(p, { type: "image", provider: "openrouter", model: "google/gemini-3.1-flash-image", status: STATUS.done, finished: Date.now(), actual: 0, reused: true, prompt: "creator holding the product (kept from an earlier ad)" });
      save(p); return view(pid);
    }
    confirmed(cost, START_FRAME_ESTIMATE);
    if (p.jobs.some((j) => j.type === "image" && j.status === STATUS.generating)) throw fail(409, "That picture is already being made.");
    const job = addJob(p, { type: "image", provider: "openrouter", model: "google/gemini-3.1-flash-image", estimate: START_FRAME_ESTIMATE, references: ["anchor", "product:" + photo.id], settings: { place: product.place || "auto" } });
    active.add(job.id); save(p);
    try {
      const angles = product.images.filter((i) => i !== photo).slice(0, 2).map((i) => dataUrl(abs(i.file))), front = dataUrl(abs(photo.file));
      const lookFn = deps.look && ((x) => deps.look(x, as));
      let r = null;
      for (let k = 0; k < 2; k++) { // compared with the real photo, its real size included; made once more if the product changed or came out too big
        r = await deps.startFrame({ influencer_id: p.creatorId, product: front, ...(PLACES[product.place] ? { place: product.place } : {}), ...sizeCm(productOf(p)), angles, model: job.model }, as);
        keepSize(p, r.size);
        const v = await fidelity.check(lookFn, front, r.image, "The person holding the product. " + director.sizeLine(productOf(p)), labelOf(productOf(p)));
        if (v.ok) break;
      }
      const { buf, ext } = readImage(r.image);
      p.holding = { file: write(`assets/${job.id}.${ext}`, buf), productId: p.productId, anchor: anchorHash(p.creatorId), cost: r.cost || 0 };
      keepPicture(holdKey, p.holding.file);
      job.prompt = "creator holding the product (existing UGC start frame)";
      finishJob(job, STATUS.done, { actual: r.cost ?? null });
    } catch (e) { finishJob(job, STATUS.failed, { error: e.message }); throw e; }
    finally { active.delete(job.id); save(p); }
    return view(pid);
  }

  // One first picture for every shot with the person (shot.scene, from the plan): the same creator in that shot's place and moment, using the real product
  // (copied from its photo and the other pictures of it), or without it for a hook before the reveal. Three at a time; a picture that fails leaves that
  // shot on the holding picture, and only when none come back is it an error. cost: START_FRAME_ESTIMATE for each picture still missing.
  async function scenePictures(pid, { cost } = {}, as) {
    const p = must(pid);
    if (!p.creatorId || !p.productId) throw fail(400, "Choose the creator and the product first.");
    mustCreator(p.creatorId);
    const product = productOf(p), photo = product.images.find((i) => i.kind === "front") || product.images[0];
    if (!photo) throw fail(400, "Add a product photo first.");
    const key = (s) => [s.scene.text, !!s.scene.product, !!s.scene.faceless].join("|");
    const pending = (p.plan?.shots || []).filter((s) => s.scene && s.source === "video" && !sceneOf(p, s));
    const roomShot = adRoom(p) ? null : pending.find((s) => s.refs); // reference shots need one picture only: the room, made with the first of them
    const wantAll = pending.filter((s, i) => pending.findIndex((x) => key(x) === key(s)) === i && (!s.refs || s === roomShot)); // shots with the same scene share one picture (a talk's clips are one take)
    // a scene already made for an earlier ad of this creator and product, with the same words, is used again for free
    const anchor = anchorHash(p.creatorId), front0 = fileHash(photo.file), sceneKey = (s) => picKey("scene", anchor, front0, key(s), product.place || "auto");
    p.scenes = p.scenes || {};
    let reused = 0;
    const want = wantAll.filter((s) => {
      const kept = !s.refs && keptPicture(sceneKey(s));
      if (!kept) return true;
      p.scenes[s.id] = { file: kept.file, text: s.scene.text, product: !!s.scene.product, faceless: !!s.scene.faceless, productId: p.productId, anchor, cost: 0, reused: true };
      reused++; return false;
    });
    if (reused) save(p);
    const needSet = needsSet(p) && !setOf(p);
    if (!want.length && !needSet) { for (const s of pending) { const twin = wantAll.find((x) => key(x) === key(s)); if (twin && twin !== s && p.scenes[twin.id] && sceneOf(p, twin)) p.scenes[s.id] = { ...p.scenes[twin.id] }; } save(p); return view(pid); }
    confirmed(cost, START_FRAME_ESTIMATE * (want.length + (needSet ? 1 : 0)));
    const angles = product.images.filter((i) => i !== photo && i.kind !== "packaging").slice(0, 2).map((i) => dataUrl(abs(i.file))), front = dataUrl(abs(photo.file));
    let made = 0, lastErr = null, next = 0;
    const one = async (s) => {
      const job = addJob(p, { type: "image", provider: "openrouter", model: "google/gemini-3.1-flash-image", estimate: START_FRAME_ESTIMATE, references: ["anchor", ...(s.scene.product ? ["product:" + photo.id] : [])], settings: { shot: s.id, scene: s.scene.text } });
      active.add(job.id); save(p);
      try {
        let r = null, v = null;
        const look = deps.look && ((x) => deps.look(x, as)), face = faceOf(p.creatorId);
        for (let k = 0; k < 2; k++) { // compared with the real product photo and the creator's photo; made once more if the product, its label or the person changed
          r = await deps.startFrame({ influencer_id: p.creatorId, product: front, angles, ...(PLACES[product.place] ? { place: product.place } : {}), ...sizeCm(productOf(p)), scene: s.scene.text, bare: !s.scene.product, faceless: !!s.scene.faceless, ...(roomRef && roomRef.id !== s.id ? { room: roomRef.url } : {}), model: job.model }, as);
          const who = s.scene.faceless ? { ok: true } : await fidelity.checkFace(look, face, r.image); // hands only: no face to compare
          keepSize(p, r.size);
          v = !who.ok ? { ...who, what: "the person" } : s.scene.product ? { ...(await fidelity.check(look, front, r.image, (s.scene.faceless ? "Hands only, no face. " : "") + s.scene.text + " " + director.sizeLine(productOf(p)), labelOf(productOf(p)))), what: "the product" } : who;
          if (v.ok) break;
        }
        if (!v.ok) throw fail(502, `The picture for ${s.id} changed ${v.what} (${v.why || "it did not match"}); that shot keeps the holding picture.`);
        const { buf, ext } = readImage(r.image);
        const old = p.scenes[s.id];
        p.scenes[s.id] = { file: write(`assets/${job.id}.${ext}`, buf), text: s.scene.text, product: !!s.scene.product, faceless: !!s.scene.faceless, productId: p.productId, anchor: anchorHash(p.creatorId), cost: r.cost || 0 };
        if (!s.refs) keepPicture(sceneKey(s), p.scenes[s.id].file);
        if (old && old.file !== p.scenes[s.id].file && !Object.entries(p.scenes).some(([k, v]) => k !== s.id && v.file === old.file)) fs.rmSync(abs(old.file), { force: true });
        job.prompt = "scene picture: " + s.scene.text;
        finishJob(job, STATUS.done, { actual: r.cost ?? null }); made++;
      } catch (e) { lastErr = e; finishJob(job, STATUS.failed, { error: e.message }); }
      finally { active.delete(job.id); save(p); }
    };
    // the first picture sets the room; every other is made in that same room (from a picture already kept, when there is one)
    const kept = Object.values(p.scenes).find((x) => x.productId === p.productId && x.file && fs.existsSync(abs(x.file)));
    let roomRef = kept ? { id: null, url: dataUrl(abs(kept.file)) } : null;
    if (!roomRef && want.length) { const first = want[next++]; await one(first); const sc = p.scenes[first.id]; if (sc && sc.file && fs.existsSync(abs(sc.file))) roomRef = { id: first.id, url: dataUrl(abs(sc.file)) }; }
    await Promise.all(Array.from({ length: Math.min(3, want.length) }, async () => { while (next < want.length) await one(want[next++]); }));
    for (const s of pending) { const twin = wantAll.find((x) => key(x) === key(s)); if (twin && twin !== s && p.scenes[twin.id] && sceneOf(p, twin)) p.scenes[s.id] = { ...p.scenes[twin.id] }; }
    if (needSet) { try { await productSet(p, front, as); made++; } catch (e) { lastErr = e; } } // after the scenes, so it can use her room
    if (!made && !reused) throw lastErr || fail(502, "No scene pictures came back, try again.");
    return view(pid);
  }

  // ---------- when a model refuses the person (Google Veo on Vertex AI stops some faces and looks) ----------
  // The same shot is moved to another model that can do the same job (starts from a picture, speaks if the shot speaks, offers the length and
  // resolution), once for each model, and only started again by itself when it costs about what the first one did.
  // Only a refusal to draw the generated person (a limit of that model) is moved. A refusal for what the shot shows stops there and is
  // reported: another model is never used to get round a safety block (lib/ugc/failure.js).
  function fallbackFor(p, shot, models) {
    const tried = new Set([shot.model, ...((p.fallbacks || {})[shot.id] || [])]);
    const old = models[shot.model], oldPrice = old ? director.shotPrice(old, shot) : null;
    const prefer = String((deps.fallbackModel && deps.fallbackModel()) || "");
    const ok = Object.entries(models).filter(([id, m]) => {
      if (tried.has(id) || m.live === false || !director.genSeconds(m, shot.duration) || !(m.res || []).includes(shot.resolution)) return false;
      const c = director.capabilities(m);
      return c.startPicture && (shot.speech !== "native" || c.speaks) && director.shotPrice(m, shot) != null && !/veo/i.test(id);
    }).map(([id, m]) => ({ id, m, price: director.shotPrice(m, shot) }));
    ok.sort((a, b) => (a.id === prefer ? -1 : b.id === prefer ? 1 : 0) || (b.m.q || 5) - (a.m.q || 5) || a.price - b.price);
    return ok[0] ? { ...ok[0], oldPrice } : null;
  }
  async function refusedShot(pid, sid, job, message, as) {
    const p = must(pid), shot = p.plan?.shots.find((x) => x.id === sid);
    const kind = failure.classify(message);
    if (job) job.failure = kind;
    if (!shot || kind !== "refused_person") {
      if (job && failure.SAY[kind] && !String(job.error || "").includes(failure.SAY[kind])) { job.error = `${String(job.error || message || "").slice(0, 200)} ${failure.SAY[kind]}`.trim(); save(p); }
      return false;
    }
    learn({ agent: "ugc-shots", task: shot.type || "clip", model: shot.model, ok: false, what: "The model refused this person: " + String(message || "").slice(0, 200) });
    const models = await deps.models(), next = fallbackFor(p, shot, models);
    const from = models[shot.model]?.name || shot.model;
    if (!next) { Object.assign(job, { error: `${from} refused this person (${String(message).slice(0, 140)}). No other model here can make this shot, so make it with your own clip (Upload).` }); save(p); return false; }
    (p.fallbacks || (p.fallbacks = {}))[sid] = [...((p.fallbacks || {})[sid] || []), shot.model];
    const wasApproved = isApproved(p);
    shot.model = next.id;
    if (wasApproved) { p.approved.hash = planHash(p); p.approved.plan = structuredClone(p.plan); } // the switch is made by the app, so the approval you gave stays
    const cheap = false; // never started by itself: the switch is shown, and the owner taps to make it (no paid run without a tap)
    Object.assign(job, { error: `${from} refused this person. ${cheap ? "Started again with" : "Switched this shot to"} ${next.m.name}${cheap ? "" : " (" + next.price + " credits: confirm to make it)"}.` });
    save(p);
    if (!cheap) return true;
    try { await generate(pid, sid, { cost: next.price, again: true }, as); } catch (e) { console.error("ugc fallback:", e.message); }
    return true;
  }
  async function generate(pid, sid, { cost, again = false, fix } = {}, as) {
    const p = must(pid), shot = p.plan?.shots.find((s) => s.id === sid);
    if (!shot) throw fail(404, "That shot no longer exists.");
    if (shot.source !== "video") throw fail(400, "This shot is not generated: it uses your photo or upload.");
    mustApproved(p);
    // the owner's note on a remake ("she should plug the cable in"): added to this shot's prompt like the clip check's fix; the approval stays
    if (typeof fix === "string" && fix.trim()) { const was = isApproved(p); shot.fix = fix.replace(/\s+/g, " ").trim().slice(0, 300); if (was) { p.approved.hash = planHash(p); p.approved.plan = structuredClone(p.plan); } save(p); }
    const models = await deps.models();
    const { blockers } = shotProblems(p, shot, models);
    if (blockers.length) throw fail(400, blockers[0]);
    const before = shotBefore(p, shot);
    if (before && !p.assets[before.id]) throw fail(409, `Make shot ${p.plan.shots.indexOf(before) + 1} first: this shot starts from its last frame, so the video runs on smoothly.`);
    if (p.jobs.some((j) => j.shotId === sid && j.type === "video" && j.status === STATUS.generating)) throw fail(409, "This shot is already being made.");
    const rq = request(p, shot, models);
    // the same request that already produced a clip (here or in a variation) is not bought again
    if (!again) {
      const old = [...store().projects.values()].flatMap((x) => Object.values(x.assets)).find((a) => a.fingerprint === rq.fingerprint && fs.existsSync(abs(a.file)));
      if (old) { p.assets[sid] = { ...old }; addJob(p, { type: "video", shotId: sid, provider: models[shot.model].route, model: shot.model, status: STATUS.done, finished: Date.now(), actual: 0, reused: true, fingerprint: rq.fingerprint }); save(p); return view(pid); }
    }
    const price = director.shotPrice(models[shot.model], shot);
    if (price == null) throw fail(400, "There is no price for this model right now, so it is not started.");
    confirmed(cost, price);
    const job = addJob(p, { type: "video", shotId: sid, provider: models[shot.model].route, model: shot.model, estimate: price, references: rq.start.ids, prompt: rq.prompt, settings: rq.settings, fingerprint: rq.fingerprint });
    active.add(job.id); save(p);
    try {
      const picture = dataUrl(rq.start.kind === "refs" ? rq.start.file : verticalStart(rq.start.file));
      // what Intelligence learnt about shots like this one (the owner's lessons included); added when sent, so the shot's fingerprint stays the same
      let learnt = ""; try { learnt = deps.learn && deps.learn.brief ? deps.learn.brief({ agent: "ugc-shots", task: shot.type || "clip", model: shot.model }) : ""; } catch { learnt = ""; }
      const r = await deps.generate({ strict: true, no_theme: true, compose: false, ...(p.creatorId ? { persona_id: p.creatorId } : {}), model: shot.model, prompt: learnt ? (rq.prompt + "\n\n" + learnt).slice(0, 3600) : rq.prompt, duration: rq.settings.duration, resolution: shot.resolution, aspect_ratio: "9:16",
        generate_audio: rq.settings.generate_audio, ...(rq.start.kind === "refs" ? { input_references: rq.start.files.map((f) => ({ type: "image_url", image_url: { url: dataUrl(f) } })) } : rq.settings.copyMotion ? { input_references: motionReferences(p, rq.start.file) } : { frame_image: picture }), ...(rq.endOnStart && !rq.settings.copyMotion ? { last_frame_image: picture } : {}), title: `UGC: ${isLife(p) ? "Life" : productOf(p).name} · ${director.SHOT_TYPES[shot.type]}` }, as);
      Object.assign(job, { jobId: r.id, provider: r.provider || job.provider });
    } catch (e) {
      finishJob(job, STATUS.failed, { error: e.message });
      active.delete(job.id); save(p);
      if (e.status === 402 || e.cap) job.failure = "budget";
      else if (await refusedShot(pid, sid, job, e.message, as)) return view(pid);
      throw e;
    }
    finally { active.delete(job.id); save(p); }
    return view(pid);
  }

  // a request that has been "Generating" far too long, or whose shot now has another clip, must not hold the shot (and the assembly) as busy for ever
  const STUCK_MS = 45 * 60 * 1000;
  function releaseJobs(p, sid, why) {
    for (const j of p.jobs) if (j.shotId === sid && j.type === "video" && j.status === STATUS.generating && !active.has(j.id) && !polling.has(j.id)) finishJob(j, STATUS.attention, { error: why });
  }
  async function refresh(pid, as) {
    const p = must(pid);
    for (const job of p.jobs.filter((j) => j.type === "video" && j.status === STATUS.generating && j.jobId)) {
      if (polling.has(job.id)) continue;
      if (Date.now() - (job.started || job.created || Date.now()) > STUCK_MS) { finishJob(job, STATUS.attention, { error: "No answer from the provider for a long time. Check History before trying again, so you don't pay twice." }); save(p); continue; }
      polling.add(job.id);
      try {
        const s = await deps.jobStatus(job.jobId, as);
        if (s.status === "completed") {
          const rel = `clips/${job.jobId}.mp4`;
          write(rel, fs.readFileSync(await deps.fetchVideo(job.jobId)));
          // a remake REPLACES the shot's take: one clip per shot, the old take marked replaced (kept on disk, paid for) so History lists it once
          const was = p.assets[job.shotId];
          if (was && was.jobId && was.jobId !== job.jobId) { try { deps.history?.()?.put(was.jobId, { replacedBy: job.jobId }); } catch {} for (const o of p.jobs) if (o.jobId === was.jobId) o.replacedBy = job.jobId; }
          // the take it replaces is kept as `previous` (one level), so a remake that checks worse can be undone (keepPrevious)
          p.assets[job.shotId] = { kind: "video", file: rel, jobId: job.jobId, fingerprint: job.fingerprint, ...(was && was.file && was.jobId !== job.jobId ? { previous: { ...was, previous: undefined } } : {}) };
          finishJob(job, STATUS.done, { actual: s.cost ?? null, error: null, quality: s.quality?.status || null, issues: (s.quality?.issues || []).filter((i) => i.severity !== "info").map((i) => i.problem) });
        } else if (["failed", "cancelled", "expired"].includes(s.status)) {
          finishJob(job, STATUS.failed, { actual: s.cost ?? 0, error: s.error || "Generation failed" });
          save(p); polling.delete(job.id);
          await refusedShot(pid, job.shotId, job, s.error, as);
        }
        save(p);
      } catch (e) { job.error = "Couldn't check yet: " + e.message; }
      finally { polling.delete(job.id); }
    }
    return view(pid);
  }

  async function uploadClip(pid, sid, buf) {
    const p = must(pid), shot = p.plan?.shots.find((s) => s.id === sid);
    if (!shot) throw fail(404, "That shot no longer exists.");
    const rel = await saveVideo(id("up"), buf, "clips");
    const was = isApproved(p);
    p.assets[sid] = { kind: "upload", file: rel };
    shot.source = "upload";
    releaseJobs(p, sid, "Replaced by your own clip. If this request was already sent it may still be billed: check History.");
    if (was) p.approved.hash = planHash(p); // bringing your own clip costs nothing and keeps the approval
    save(p);
    return view(pid);
  }

  // ---------- ElevenLabs: check what a clip says, and give its speech the creator's voice ----------
  // The clip's own speech is re-voiced (speech to speech), so the timing and the lips stay as the model made them.
  async function speechOf(p, sid, voiceChange) {
    const shot = p.plan?.shots.find((s) => s.id === sid), a = p.assets[sid];
    if (!shot) throw fail(404, "That shot no longer exists.");
    if (shot.speech !== "native") throw fail(400, "Only a shot where the person speaks has speech to check.");
    if (!a || !fs.existsSync(abs(a.file))) throw fail(400, "Make this clip first.");
    if (voiceChange ? !deps.eleven?.available() : !(deps.eleven?.canCheck ? deps.eleven.canCheck() : deps.eleven?.available())) throw fail(400, voiceChange ? "Changing a voice needs your own ELEVENLABS_API_KEY (OpenRouter has no voice changer). Add it to .env or the server's variables and restart." : "Checking the words needs the OpenRouter key.");
    const dir = abs(path.join("tmp", id("el"))); fs.mkdirSync(dir, { recursive: true });
    try { await deps.run(["-y", "-i", abs(a.file), "-vn", "-ac", "1", "-ar", "44100", "-b:a", "128k", "speech.mp3"], dir); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw fail(400, "This clip has no sound to work on."); }
    return { shot, a, dir, audio: fs.readFileSync(path.join(dir, "speech.mp3")) };
  }
  // a remake that came out worse than the take before it: the earlier take goes back in the shot, the remake is kept on disk and in History
  // a product-alone shot whose label the video model got wrong is made from the real product picture instead: moved slowly on the
  // timeline (a free push-in), so the label is the real one. Nothing is paid; the approval stays, as the app made the change.
  function toStill(pid, sid) {
    const p = must(pid), shot = p.plan?.shots.find((s) => s.id === sid);
    if (!shot) throw fail(404, "That shot no longer exists.");
    if (!director.PRODUCT_ONLY.includes(shot.type)) throw fail(400, "Only a shot of the product alone can use the still picture.");
    if (!productOf(p).images.length) throw fail(400, "Add a product photo for this shot.");
    const was = isApproved(p);
    Object.assign(shot, { source: "photo", speech: shot.speech === "native" ? "none" : shot.speech, still: "the real product picture, moved slowly, so the label is exact" });
    if (was) { p.approved.hash = planHash(p); p.approved.plan = structuredClone(p.plan); }
    save(p);
    return view(pid);
  }
  function keepPrevious(pid, sid) {
    const p = must(pid), a = p.assets[sid];
    if (!a || !a.previous || !a.previous.file || !fs.existsSync(abs(a.previous.file))) throw fail(400, "There is no earlier take of this shot to go back to.");
    const { previous, ...worse } = a;
    p.assets[sid] = { ...previous, previous: undefined, worse: { ...worse, clipLook: undefined } };
    for (const o of p.jobs) if (o.jobId === previous.jobId) delete o.replacedBy;
    save(p);
    return view(pid);
  }
  async function checkWords(pid, sid) {
    const p = must(pid), { shot, a, dir, audio } = await speechOf(p, sid);
    try {
      const heard = await deps.eleven.scribe({ audio });
      p.assets[sid] = { ...a, check: { at: Date.now(), ...deps.eleven.compareWords(director.spoken(shot.dialogue), heard, await deps.duration(abs(a.file)).catch(() => 0)), heard: heard.filter((w) => !w.event).map((w) => w.text).join(" ").slice(0, 600) } };
      save(p);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    return view(pid);
  }
  // the check on a finished clip (lib/ugc/clip-look.js): hands, face, label, action, motion and the words, and the smallest fix.
  // A trim is done here at once (free). A remake is only prepared: the fix sentence is added to the shot, the approval kept,
  // and the caller decides whether to pay for it.
  const learnt = {}; // the last failed look of each shot, to pair its fix with
  async function lookShot(pid, sid, as) {
    const p = must(pid), shot = (p.plan?.shots || []).find((x) => x.id === sid), a = p.assets[sid];
    if (!shot) throw fail(404, "That shot no longer exists.");
    if (!a || !a.file || !fs.existsSync(abs(a.file))) throw fail(400, "Make this clip first.");
    if (!deps.look) throw fail(400, "No vision checker is set up on this server.");
    const blocked = deps.capBlock && (await deps.capBlock());
    if (blocked) throw fail(402, blocked, { cap: true });
    const models = deps.cachedModels(), rq = models[shot.model] ? request(p, shot, models) : null;
    const seconds = (await deps.duration(abs(a.file)).catch(() => 0)) || shot.duration || 5;
    const dir = abs(path.join("tmp", id("lk"))); fs.mkdirSync(dir, { recursive: true });
    try {
      // a shot of the product alone is read at twice the size, so small print on the label can be checked line by line (the real 10 s
      // Cetaphil run of 1 January 2027 passed a close-up whose small print the video model had rewritten)
      const closeup = !isLife(p) && director.PRODUCT_ONLY.includes(shot.type);
      const frames = await look.clipFrames({ run: deps.run, file: abs(a.file), seconds, dir, fs, path, ...(closeup ? { width: 896 } : {}) });
      if (!frames.length) throw fail(422, "No frames could be read from this clip.");
      const product = isLife(p) ? null : productOf(p), photo = product && (product.images.find((i) => i.kind === "front") || product.images[0]);
      const anchor = p.creatorId && deps.imgFile(p.creatorId);
      const pics = { frames, creator: anchor && fs.existsSync(anchor) ? dataUrl(anchor) : null, product: photo && fs.existsSync(abs(photo.file)) ? dataUrl(abs(photo.file)) : null };
      const line = shot.speech === "native" ? director.spoken(shot.dialogue) : "";
      const r = await deps.look({ messages: look.lookMessages({ prompt: rq ? rq.prompt : shot.action || "", closeup, line, heard: a.check ? a.check.heard : null, wordsOk: a.check ? a.check.ok : undefined }, pics) }, as);
      const v = look.parseLook(r.text, seconds);
      if (!v) throw fail(502, "The clip check's answer was unreadable.");
      let trimmed = false;
      if (v.fix.kind === "trim" && v.fix.keepSeconds) { // free: cut the bad ending, keep the original
        const rel = `clips/${id("tr")}-trim.mp4`;
        fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
        await deps.run(["-y", "-i", abs(a.file), "-t", String(v.fix.keepSeconds), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-b:a", "160k", abs(rel)], dir);
        p.assets[sid] = { ...a, file: rel, original: a.original || a.file };
        trimmed = true;
      }
      const before = learnt[sid] || null; // a remade clip that now passes is the fix for the failure before it (the remade clip is a new asset)
      const ev = learn({ agent: "ugc-shots", task: shot.type || "clip", model: shot.model, ok: v.ok, cost: r.cost, job: p.id, what: v.ok ? null : v.problems.map((x) => x.kind + ": " + x.what).join("; ") || "failed the clip check",
        ...(v.ok && before ? { fixOf: before, fix: shot.fix ? "Remade with: " + shot.fix : "Made again with the same request" } : {}), ...(trimmed ? { fix: "Cut to " + v.fix.keepSeconds + " s" } : {}) });
      if (!v.ok && ev && !trimmed) learnt[sid] = ev; else if (v.ok) delete learnt[sid];
      p.assets[sid] = { ...p.assets[sid], look: { at: Date.now(), ...v, trimmed, cost: Number(r.cost) || 0 } };
      if (!v.ok && v.fix.kind === "remake" && v.fix.add) { // ready for the remake; the app made this change, so the approval stays
        const was = isApproved(p);
        shot.fix = v.fix.add;
        if (was) { p.approved.hash = planHash(p); p.approved.plan = structuredClone(p.plan); }
      }
      save(p);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    return view(pid);
  }
  // ElevenLabs' own young voices, for a talk ad whose creator has no voice saved: every clip is re-voiced into the same one
  const STOCK = { female: "cgSgspJ2msm6clMCkdW9", male: "bIHbv24MWmeRgasZH58o" };
  function stockVoice(p) {
    if (p.brief.format !== "talk" || !p.creatorId) return "";
    const inf = influencer(p.creatorId), g = String(inf ? bioLib.ofInfluencer(inf).gender : "").toLowerCase();
    return /^f/.test(g) ? STOCK.female : /^m/.test(g) ? STOCK.male : "";
  }
  async function swapVoice(pid, sid) {
    const p = must(pid);
    if (active.has(p.id)) throw fail(409, "Something is already being made for this project.");
    const voiceId = String((p.creatorId ? profileOf(p.creatorId) : {}).voice?.elevenId || "").trim() || stockVoice(p);
    if (!voiceId) throw fail(400, "Add the creator's ElevenLabs voice ID first (Creator profile, Advanced).");
    const { a, dir, audio } = await speechOf(p, sid, true);
    active.add(p.id);
    const job = addJob(p, { type: "voice", shotId: sid, provider: "elevenlabs", model: "speech to speech", settings: { voiceId }, estimate: 0 });
    try {
      const out = await deps.eleven.speechToSpeech({ voiceId, audio });
      fs.writeFileSync(path.join(dir, "voice.mp3"), out);
      const rel = `clips/${job.id}-voice.mp4`;
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true });
      await deps.run(["-y", "-i", abs(a.file), "-i", "voice.mp3", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", abs(rel)], dir);
      p.assets[sid] = { ...a, file: rel, original: a.original || a.file, voice: voiceId, check: null };
      finishJob(job, STATUS.done);
    } catch (e) { finishJob(job, STATUS.failed, { error: e.message }); throw e; }
    finally { active.delete(p.id); fs.rmSync(dir, { recursive: true, force: true }); save(p); }
    return view(pid);
  }
  function revertVoice(pid, sid) {
    const p = must(pid), a = p.assets[sid];
    if (!a?.original || !fs.existsSync(abs(a.original))) throw fail(400, "There is no earlier voice to go back to.");
    p.assets[sid] = { ...a, file: a.original, original: null, voice: null, check: null };
    save(p);
    return view(pid);
  }

  // ---------- voice ----------
  // A saved voice has to fit the film: a Hindi voice only for a Hindi film, and the creator's own gender. Otherwise the default English voice
  // (a Hindi female voice was reading English over a man). The creator's own ElevenLabs/profile choice is kept when it fits.
  const HINDI = /^h[fm]_/, FEMALE = /^(af|bf|hf)_/, MALE = /^(am|bm|hm)_/;
  const wantsHindi = (lang) => /hindi|hinglish|india/i.test(lang || "");
  function fitVoice(voice, creator, brief, fallback) {
    const g = String(creator?.gender || "").toLowerCase(), want = /^f/.test(g) ? FEMALE : /^m/.test(g) ? MALE : null;
    if (HINDI.test(voice) && !wantsHindi(brief?.language)) voice = fallback;
    if (want && /^[a-z]{2}_/.test(voice) && !want.test(voice)) voice = want.test(fallback) ? fallback : want === FEMALE ? "af_sarah" : "am_michael"; // a Kokoro voice of the other gender: the default if it fits, else a friendly voice of the creator's gender
    return voice;
  }
  function voiceSettings(p) {
    const profile = p.creatorId ? profileOf(p.creatorId) : creatorLib.cleanProfile({});
    const inf = influencer(p.creatorId), voice = fitVoice(profile.voice.voice || inf?.voice || deps.defaultVoice(), inf && { ...inf, gender: bioLib.ofInfluencer(inf).gender }, p.brief, deps.defaultVoice());
    const model = profile.voice.model || deps.voiceModel(voice);
    return { ...profile.voice, voice, model };
  }
  async function makeVoice(pid, sid, { confirm = false } = {}) {
    const p = must(pid), shot = p.plan?.shots.find((s) => s.id === sid);
    if (!shot) throw fail(404, "That shot no longer exists.");
    if (shot.speech !== "voiceover" || !shot.narration) throw fail(400, "Only a voiceover shot with a line gets a voice. Talking shots are spoken by the video model.");
    mustApproved(p);
    const voice = voiceSettings(p);
    const price = round(deps.voicePrice(voice.model, shot.narration));
    if (!confirm) throw fail(409, "Confirm the cost first.", { needsConfirm: true, price });
    const blocked = await deps.capBlock();
    if (blocked) throw fail(402, blocked, { cap: true });
    const name = sha([voice, shot.narration]), rel = `voice/${name}.mp3`;
    const cached = Object.values(p.voice).find((v) => v.file === rel);
    if (cached && fs.existsSync(abs(rel))) { p.voice[sid] = { ...cached }; save(p); return view(pid); }
    const job = addJob(p, { type: "voice", shotId: sid, provider: "openrouter", model: voice.model, estimate: price, prompt: shot.narration, settings: { voice: voice.voice, pace: voice.pace } });
    active.add(job.id); save(p);
    try {
      fs.mkdirSync(abs("voice"), { recursive: true });
      const out = await post.buildVoice({ run: deps.run, duration: deps.duration, tts: deps.tts, dir: abs("voice"), out: `${name}.mp3`, text: shot.narration, voice });
      p.voice[sid] = { file: rel, seconds: out.seconds, timing: out.timing, text: shot.narration, model: voice.model, voice: voice.voice };
      finishJob(job, STATUS.done);
    } catch (e) { finishJob(job, STATUS.failed, { error: e.message }); throw e; }
    finally { active.delete(job.id); save(p); }
    return view(pid);
  }

  // ---------- Post-production ----------
  function renderInput(p) {
    const pr = productOf(p);
    return sha([p.plan?.shots, p.assets, Object.values(p.voice).map((v) => v.file), post.settings(p.post, pr), p.plan?.look, pr.images.map((i) => i.id), p.brief.speaker]);
  }
  function renderShots(p, { skip = null } = {}) {
    const pr = productOf(p);
    if (skip) return p.plan.shots.map((s, i) => { try { return renderShots({ ...p, plan: { ...p.plan, shots: [s] } }).map((x) => ({ ...x, name: `Shot ${i + 1} (${director.SHOT_TYPES[s.type]})` }))[0]; } catch (e) { skip.push(`Shot ${i + 1}: ${String(e.message).replace(/^Shot 1 \([^)]*\):\s*/, "")}`); return null; } }).filter(Boolean);
    return p.plan.shots.map((s, i) => {
      const photo = pr.images.find((x) => x.id === s.productRef) || (s.type === "detail" && pr.images.find((x) => x.kind === "detail")) || (s.type === "endcard" && pr.images.find((x) => x.kind === "studio")) || pr.images.find((x) => x.kind === "front") || pr.images[0];
      const a = p.assets[s.id], v = p.voice[s.id], name = `Shot ${i + 1} (${director.SHOT_TYPES[s.type]})`;
      if (s.speech === "voiceover" && s.narration && !v) throw fail(400, `${name}: make the voiceover first (Production → Make voice).`);
      return { id: s.id, name, source: s.source, file: s.source === "photo" ? photo && abs(photo.file) : a && abs(a.file), speech: s.speech, text: s.dialogue || s.narration,
        duration: s.duration, voice: v ? { file: abs(v.file), seconds: v.seconds, timing: v.timing } : null, insert: s.insert, card: s.card || "", title: s.title || "", sub: s.sub || "", tight: !!s.tight, act: !!s.act, exact: !!s.exact, transition: s.transition };
    });
  }
  // the shots of a video that may be joined now (the same rules wherever it is joined: here, or on the phone)
  function joinable(p, { force = false } = {}) {
    if (!p.plan) throw fail(400, "Make the plan first.");
    if (active.has(p.id)) throw fail(409, "This video is already being assembled.");
    // forced (only when the owner asks, after the checks stopped the ad): the shots that have a clip are joined as they are,
    // the rest are left out and named; nothing is filmed or paid for here
    if (force) {
      const skipped = [], said = new Set(), shots = renderShots(p, { skip: skipped }).filter((s) => {
        if (!s.file || !fs.existsSync(s.file)) { skipped.push(`${s.name}: no clip was made`); return false; }
        const words = String(s.text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        if (words && said.has(words)) { skipped.push(`${s.name}: says the words of an earlier shot`); return false; }
        if (words) said.add(words); return true;
      });
      if (!shots.length) throw fail(409, "No shot of this ad was filmed, so there is nothing to join. Making it again films the shots (paid).");
      return Object.assign(shots, { skipped });
    }
    const shots = renderShots(p), missing = shots.filter((s) => !s.file || !fs.existsSync(s.file));
    if (missing.length) throw fail(400, `Missing clip for ${missing.map((s) => s.name).join(", ")}.`);
    const twice = director.duplicateLines(p.plan.shots); // one line said in two shots is never joined into an ad
    if (twice.length) throw fail(400, `${twice.map((d) => `Shot ${p.plan.shots.findIndex((x) => x.id === d.id) + 1}`).join(", ")} repeat${twice.length > 1 ? "" : "s"} the words of an earlier shot (\"${String(twice[0].text).slice(0, 60)}\"). Change or remove it first.`);
    return shots;
  }
  async function assemble(pid, { wait = false, force = false } = {}) {
    const p = must(pid), shots = joinable(p, { force });
    if (phoneJobs.has(p.render?.job)) { clearTimeout(phoneJobs.get(p.render.job).timer); phoneJobs.delete(p.render.job); } // the server takes over from a phone
    const pr = productOf(p), opts = withAccent(post.settings(p.post, pr), pr), input = renderInput(p), root = store().root;
    const job = addJob(p, { type: "render", provider: "this server", model: "ffmpeg", settings: opts, actual: 0 });
    active.add(job.id); active.add(p.id);
    p.render = { status: STATUS.generating, input, started: Date.now(), previous: p.render?.file || p.render?.previous || null };
    p.qc = null;
    save(p);
    const space = deps.spaceName();
    const work = () => deps.inSpace(space, async () => {
      try {
        const dir = path.join(root, "renders", p.id, job.id);
        const photo = pr.images.find((x) => x.kind === "front") || pr.images[0];
        const out = await post.render({ run: deps.run, duration: deps.duration, hasAudio: deps.hasAudio, FFMPEG: deps.FFMPEG, dir, shots, opts, productImage: photo ? abs(photo.file) : null,
          look: p.plan.look, musicMood: p.plan.music, price: String(pr.price || "").slice(0, 24), captions: p.brief.format === "talk" ? "keyword" : p.brief.faceless ? "quiet" : "bold", header: p.brief.format === "talk" ? String(p.script?.header || p.plan?.header || "").slice(0, 60) : "", note: opts.disclosure && p.brief.speaker === "fictional" ? "AI-generated creator" : "" });
        const rel = (f) => path.relative(root, f).split(path.sep).join("/");
        // still "Generating" until the checks are done, so a page never sees a finished video without its report
        p.render = { status: STATUS.generating, input, file: rel(out.file),seconds: out.seconds, fps: out.fps, width: out.width, height: out.height, size: fs.statSync(out.file).size,
          captions: out.captions, music: out.music, graphics: out.graphics, notes: out.notes, maxSeconds: post.PRESETS[opts.preset].maxSeconds || null,
          shots: out.shots.map((s, i) => ({ ...s, segment: rel(s.segment), needsAudio: shots[i].speech !== "none", still: shots[i].source === "photo" || director.PRODUCT_ONLY.includes((p.plan.shots.find((x) => x.id === shots[i].id) || {}).type) })),
          ...(force ? { forced: { at: Date.now(), skipped: shots.skipped || [] } } : {}) };
        await check(p);
        if (force && p.hold && !p.hold.releasedAt) p.hold.releasedAt = Date.now();
        p.render.status = STATUS.done;
        finishJob(job, STATUS.done);
        try { deps.finished?.({ title: "Your UGC video is ready", body: String(p.name || productOf(p).name || "UGC video").slice(0, 80), url: "/ugc-studio" }); } catch {}
        // renders before this one are dropped unless an export still points at them
        const keep = new Set([job.id, ...p.exports.map((e) => e.job)]);
        for (const d of fs.readdirSync(path.join(root, "renders", p.id))) if (!keep.has(d)) fs.rmSync(path.join(root, "renders", p.id, d), { recursive: true, force: true });
      } catch (e) {
        console.error("ugc render:", e.message);
        p.render = { status: STATUS.failed, input, error: e.message };
        finishJob(job, STATUS.failed, { error: e.message });
        try { deps.finished?.({ title: "Your UGC video could not be finished", body: String(e.message || "").slice(0, 120), url: "/ugc-studio" }); } catch {}
      } finally { active.delete(job.id); active.delete(p.id); save(p); }
    });
    const done = deps.queue(work);
    if (wait) await done; else done.catch((e) => console.error("ugc render:", e.message));
    return view(pid);
  }

  // ---------- on the phone: the same ad joined by the phone from the shared timeline (lib/timeline.js) ----------
  // The page asks for the timeline when its phone can do the job (public/phone-render.js canRender); nothing is encoded
  // here. The finished file comes back, is measured, cut into its shots and put through the same checks as a server
  // render. A phone that fails, sends a bad file or goes quiet hands the job to the server, which joins it as before.
  const phoneWait = () => Number(process.env.VD0_PHONE_WAIT_MS) || 8 * 60000;
  async function phonePlan(pid) {
    const p = must(pid), shots = joinable(p);
    const old = phoneJobs.get(p.render?.job); // asked again: the newest plan is the one the phone works on
    if (old) { clearTimeout(old.timer); phoneJobs.delete(p.render.job); const o = p.jobs.find((x) => x.id === p.render.job); if (o) finishJob(o, STATUS.failed, { error: "Replaced by a newer try." }); }
    const pr = productOf(p), opts = withAccent(post.settings(p.post, pr), pr), input = renderInput(p), root = store().root;
    const job = addJob(p, { type: "render", provider: "this phone", model: "webcodecs", settings: opts, actual: 0 });
    const dir = path.join(root, "renders", p.id, job.id);
    const photo = pr.images.find((x) => x.kind === "front") || pr.images[0];
    let planned;
    try { planned = await post.planAd({ run: deps.run, duration: deps.duration, hasAudio: deps.hasAudio, dir, shots, opts, productImage: photo ? abs(photo.file) : null, look: p.plan.look, musicMood: p.plan.music }); }
    catch (e) { finishJob(job, STATUS.failed, { error: e.message }); save(p); throw e; }
    p.render = { status: STATUS.generating, input, on: "phone", job: job.id, started: Date.now(), previous: p.render?.file || p.render?.previous || null };
    p.qc = null;
    const timer = setTimeout(() => phoneFallback(p.id, job.id, "The phone did not finish in time, so the server joined it.").catch(() => {}), phoneWait());
    timer.unref?.();
    phoneJobs.set(job.id, { timer, planned, shots, opts, input, dir, pid: p.id });
    save(p);
    const rel = (f) => path.relative(root, f).split(path.sep).join("/");
    return { job: job.id, timeline: require("../timeline").mapSources(planned.timeline, (f) => "/api/studio/file/" + rel(f)) };
  }
  // the phone could not do it (or its file was bad): the server joins the same video, the user waits a little longer
  async function phoneFallback(pid, jobId, why) {
    const j = phoneJobs.get(jobId); if (!j) return view(pid);
    clearTimeout(j.timer); phoneJobs.delete(jobId);
    const p = must(pid), jobRec = p.jobs.find((x) => x.id === jobId);
    if (jobRec) finishJob(jobRec, STATUS.failed, { error: String(why || "The phone stopped.").slice(0, 200) });
    if (p.render?.job === jobId) p.render = { status: STATUS.generating, input: j.input, previous: p.render.previous || null };
    save(p);
    return assemble(pid);
  }
  async function phoneResult(pid, jobId, buf) {
    const p = must(pid), j = phoneJobs.get(jobId);
    if (!j || p.render?.on !== "phone" || p.render.job !== jobId) throw fail(409, "This video is no longer waiting for the phone.");
    clearTimeout(j.timer); phoneJobs.delete(jobId);
    const root = store().root, tl = j.planned.timeline, job = p.jobs.find((x) => x.id === jobId);
    const rel = (f) => path.relative(root, f).split(path.sep).join("/");
    const back = (why) => { phoneJobs.set(jobId, { ...j, timer: null }); return phoneFallback(pid, jobId, why); };
    if (!buf || buf.length < 1000) return back("The phone sent no video.");
    const file = path.join(j.dir, "final.mp4");
    fs.writeFileSync(file, buf);
    const fin = await require("../stitch").checkFinal(file, { FFMPEG: deps.FFMPEG, width: tl.width, height: tl.height, duration: tl.seconds, allow: require("../stitch").allowedBlack({ fadeIn: false, joins: [] }) }).catch((e) => ({ ok: false, problems: [e.message] }));
    // the beats of black at hard cuts are on purpose; anything else wrong sends the job to the server
    const real = (fin.problems || []).filter((x) => !/black/i.test(x));
    if (!fin.ok && real.length) return back("The phone's video did not pass the check: " + real.join("; ").slice(0, 160));
    // each shot cut out of the finished film (small and quick) so the usual per-shot checks run exactly as for a server render
    const shots = [];
    for (const [i, s] of j.planned.segs.entries()) {
      const seg = path.join(j.dir, `seg${i}.mp4`);
      await deps.run(["-y", "-ss", s.start.toFixed(3), "-i", file, "-t", s.length.toFixed(3), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "26", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", path.basename(seg)], j.dir);
      shots.push({ ...s, segment: rel(seg), needsAudio: j.shots[i].speech !== "none", still: j.shots[i].source === "photo" || director.PRODUCT_ONLY.includes(p.plan.shots[i]?.type) });
    }
    p.render = { status: STATUS.generating, input: j.input, file: rel(file), seconds: tl.seconds, fps: tl.fps, width: tl.width, height: tl.height, size: buf.length,
      captions: { count: tl.text.length, level: "", events: tl.text }, music: j.planned.mood, graphics: "phone", notes: j.planned.notes, maxSeconds: post.PRESETS[j.opts.preset].maxSeconds || null, shots, on: "phone" };
    try {
      await check(p);
      p.render.status = STATUS.done;
      if (job) finishJob(job, STATUS.done);
      try { deps.finished?.({ title: "Your UGC video is ready", body: String(p.name || productOf(p).name || "UGC video").slice(0, 80), url: "/ugc-studio" }); } catch {}
      const keep = new Set([jobId, ...p.exports.map((e) => e.job)]);
      for (const d of fs.readdirSync(path.join(root, "renders", p.id))) if (!keep.has(d)) fs.rmSync(path.join(root, "renders", p.id, d), { recursive: true, force: true });
    } finally { save(p); }
    return view(pid);
  }

  // ---------- Quick Create: one clip from the user's own prompt, on the same project, shot, job and cost records ----------
  const QUICK_MOTION = ["natural", "talk", "walk", "product", "lifestyle", "fashion", "action", "custom"];
  // free: the movement plan is rules only
  function quickMotion(pid, b = {}) {
    const p = must(pid), seconds = Math.max(2, Math.min(15, Number(b.seconds) || 6)), place = productOf(p).place || "";
    return { text: motion.motionPlan({ behaviour: QUICK_MOTION.includes(b.behaviour) ? b.behaviour : "talk", intensity: b.intensity, camera: b.camera, seconds, place, custom: b.custom }) };
  }
  // four concepts from the same writer and rules as the old UGC page; a small paid text request, logged like any writer call
  async function quickConcepts(pid, { idea = "" } = {}) {
    const p = must(pid), product = productOf(p);
    if (!product.name) throw fail(400, "Choose or add the product first.");
    const seconds = Math.max(2, Math.min(15, Number(p.quick?.settings?.duration) || 6));
    const messages = [{ role: "system", content: ugcWriter.MASTER + "\n\n" + ugcWriter.conceptsFor(product.place) },
      { role: "user", content: `${String(idea).trim().slice(0, 600) || "Write four concepts."} Product: ${product.name}. ${product.description || ""} ${product.features.slice(0, 6).join("; ")}. Length: ${seconds} seconds, at most ${Math.floor(seconds * 2.5)} spoken words.`.slice(0, 1500) }];
    const job = addJob(p, { type: "text", provider: "openrouter", model: "", prompt: messages[1].content });
    active.add(job.id); save(p);
    try {
      const r = await deps.ask({ messages, job: "concept" });
      const concepts = ugcWriter.parseConcepts(r.text);
      if (deps.noteModel) deps.noteModel("concept", r.model, concepts.length > 0);
      if (!concepts.length) { finishJob(job, STATUS.failed, { actual: r.cost || 0, model: r.model, error: "The writer's answer was unreadable." }); throw fail(502, "The writer's answer was unreadable. Try again."); }
      finishJob(job, STATUS.done, { actual: r.cost || 0, provider: r.provider, model: r.model });
      return { concepts };
    } catch (e) { if (job.status === STATUS.generating) finishJob(job, STATUS.failed, { error: e.message }); throw e; }
    finally { active.delete(job.id); save(p); }
  }
  // saves the prompt and settings as the project's one shot. Nothing is paid here.
  function quickSet(p, b = {}) {
    const q = p.quick?.settings || {}, g = { ...q, ...b }, n = (v, d) => (Number(v) > 0 ? Number(v) : d);
    const prompt = String(b.prompt ?? p.quick?.prompt ?? "").trim().slice(0, 2400);
    const settings = { model: String(g.model || deps.defaultModel || "").slice(0, 80), duration: n(g.duration, 6), resolution: ["480p", "720p", "1080p"].includes(g.resolution) ? g.resolution : "720p", audio: g.audio !== false && g.audio !== "false", behaviour: g.behaviour || "talk" };
    const old = p.plan?.shots?.[0];
    const shot = { id: "q1", type: "talking_head", source: "video", speech: settings.audio ? "native" : "none", dialogue: settings.audio ? prompt.slice(0, 400) : "", narration: "", duration: settings.duration, framing: "medium",
      movement: String(b.movement ?? old?.movement ?? "").trim().slice(0, 1200), productInteraction: "", expression: "natural", body: "relaxed", gestures: "", camera: "handheld phone", startPose: "as in the first frame", endPose: "", environment: "", lighting: "", continuity: "",
      creatorRef: "auto", productRef: "auto", model: settings.model, resolution: settings.resolution, insert: false, transition: "cut", quickPrompt: prompt };
    p.quick = { prompt, settings };
    p.brief = cleanBrief({ model: settings.model, resolution: settings.resolution }, p.brief);
    p.plan = { concept: "Quick clip", audience: "", hook: prompt.slice(0, 120), title: p.name, scenes: ["Clip"], productRequirements: ["exact shape, colours, logo and label as photographed"], camera: "creator-style handheld phone", voice: "", continuity: "one clip",
      cta: "", music: "chill", look: p.brief.look, totalSeconds: settings.duration, targetSeconds: [settings.duration, settings.duration], shots: [shot], warnings: [] };
    p.approved = null;
    return shot;
  }
  function quickSave(pid, b = {}) { const p = must(pid); if (p.production !== "quick") throw fail(400, "This is a Full Campaign project."); quickSet(p, b); save(p); return view(pid); }
  // the user's yes (the price they accepted) is the approval for this one clip; it never retries or switches model
  async function quickGenerate(pid, b = {}, as) {
    const p = must(pid);
    if (p.production !== "quick") throw fail(400, "This is a Full Campaign project.");
    if (!p.productId) throw fail(400, "Choose or add the product first.");
    if (!p.creatorId) throw fail(400, "Choose a creator first.");
    if (!String(b.prompt ?? p.quick?.prompt ?? "").trim()) throw fail(400, "Write the prompt first.");
    quickSet(p, b);
    p.approved = { at: Date.now(), hash: planHash(p), plan: structuredClone(p.plan) };
    save(p);
    return generate(pid, "q1", { cost: b.cost, again: b.again }, as);
  }
  // Full Campaign keeps the product, creator, start picture, clip and cost records; the single shot stays as shot 1 to edit or add to
  function promote(pid) {
    const p = must(pid);
    if (p.production === "campaign") return view(pid);
    p.production = "campaign";
    save(p);
    return view(pid);
  }

  // ---------- Life: the clip whose movement a shot copies ----------
  // The model gets the creator's picture for who she is and the clip for how she moves; never a start frame with it (not shown to work together).
  const motionUrl = (p) => `${String(deps.publicUrl ? deps.publicUrl() : "").replace(/\/$/, "")}/api/studio/file/motion/${p.id}.mp4`;
  const motionReferences = (p, imageFile) => [{ type: "image_url", image_url: { url: dataUrl(imageFile) } }, { type: "video_url", video_url: { url: motionUrl(p) } }];
  async function uploadMotion(pid, buf) {
    const p = must(pid);
    if (!isLife(p)) throw fail(400, "Only a Life video copies a movement.");
    if (!buf.length || buf.length > VIDEO_MAX) throw fail(400, "Use a video up to 120 MB.");
    const rel = `motion/${p.id}.mp4`;
    write(rel, buf);
    let seconds = 0;
    try { seconds = Number(await deps.duration(abs(rel))) || 0; } catch { /* unreadable: caught just below */ }
    if (!(seconds > 0)) { fs.rmSync(abs(rel), { force: true }); throw fail(400, "That file is not a video this server can read."); }
    if (seconds > 30) { fs.rmSync(abs(rel), { force: true }); throw fail(400, "Use a movement clip up to 30 seconds."); }
    p.motion = { file: rel, seconds: +seconds.toFixed(1), size: buf.length, hash: sha(buf), t: Date.now() };
    save(p);
    return view(pid);
  }
  function removeMotion(pid) {
    const p = must(pid);
    if (p.motion) fs.rmSync(abs(p.motion.file), { force: true });
    p.motion = null;
    for (const s of p.plan?.shots || []) s.copyMotion = false;
    save(p);
    return view(pid);
  }

  // ---------- Review ----------
  // free: three frames of every generated clip are compared with the creator's real pictures
  async function faceItems(p) {
    if (!p.creatorId || !faceMatch.available()) return null;
    const inf = influencer(p.creatorId);
    const real = [deps.imgFile(p.creatorId), ...((inf && inf.refs) || []).map((r) => deps.refFile(p.creatorId, r.id))].filter(Boolean);
    const shots = (p.plan?.shots || []).filter((s) => s.source === "video" && p.assets[s.id] && fs.existsSync(abs(p.assets[s.id].file)));
    if (!real.length || !shots.length) return null;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ugcface-")), frames = [];
    try {
      for (const s of shots) for (const f of [0.2, 0.5, 0.8]) {
        const out = path.join(dir, `${s.id}-${f}.jpg`);
        await new Promise((res) => execFile(deps.FFMPEG, ["-v", "error", "-ss", String(+(s.duration * f).toFixed(2)), "-i", abs(p.assets[s.id].file), "-frames:v", "1", "-y", out], { timeout: 30000 }, () => res()));
        if (fs.existsSync(out)) frames.push({ shot: s.id, out });
      }
      if (!frames.length) return null;
      const scores = await faceMatch.score(real, frames.map((x) => x.out), { timeoutMs: 120000 });
      const items = [];
      for (const s of shots) {
        const got = frames.map((x, i) => (x.shot === s.id && scores[i] && scores[i].identity != null ? scores[i].identity : null)).filter((v) => v != null);
        if (!got.length) continue; // no face on screen in this shot (product shot, b-roll)
        const low = Math.min(...got), avg = got.reduce((a, b) => a + b, 0) / got.length, n = shots.indexOf(s) + 1;
        const code = "face", key = [code, s.id].join(":");
        if (low < faceMatch.SAME) items.push({ key, area: "creator", severity: "warning", shot: s.id, problem: `Shot ${n}: the face drifts from the creator (lowest match ${faceMatch.percent(low)}%).`, fix: "Make this shot again, or use a clip where the face stays clear." });
        else if (avg < faceMatch.STRONG) items.push({ key, area: "creator", severity: "info", shot: s.id, problem: `Shot ${n}: the face is the same person but not a strong match (${faceMatch.percent(avg)}%).`, fix: "Fine for most uses; make the shot again if it looks off." });
      }
      return items;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  async function check(p) {
    const r = p.render;
    const render = { ...r, shots: r.shots.map((s) => ({ ...s, segment: abs(s.segment) })) };
    const tech = await qc.technical({ file: abs(r.file), render, FFMPEG: deps.FFMPEG, cacheDir: abs("qc") });
    const u = qc.ugc({ project: p, product: productOf(p), creatorState: p.creatorId ? creatorLib.approvalState(profileOf(p.creatorId), anchorHash(p.creatorId)) : "unapproved", render: r });
    const faces = await faceItems(p).catch(() => null); // null: could not be checked, so it stays in the "not checked" list
    if (faces) u.items.push(...faces);
    // A video shot that failed the free picture check (frozen, black) is prepared for a remake at once: the fix sentence is added to the shot and the
    // approval kept. Nothing is paid here; the remake itself runs when the owner starts it (the price shows first).
    const remake = [];
    for (const i of tech.report.critical || []) {
      const sid = i.shot && r.shots[i.shot - 1] && r.shots[i.shot - 1].id, shot = sid && (p.plan?.shots || []).find((x) => x.id === sid);
      if (!shot || shot.source !== "video" || !/frozen|black|still/i.test(i.problem || "")) continue;
      if (!shot.fix) { const was = isApproved(p); shot.fix = "The picture keeps moving for the whole clip: a visible, natural camera or subject movement, never a frozen or black frame."; if (was) { p.approved.hash = planHash(p); p.approved.plan = structuredClone(p.plan); } }
      remake.push(sid);
    }
    p.qc = { t: Date.now(), input: r.input, report: tech.report, ugc: u.items, notChecked: faces ? u.notChecked.filter((x) => !/face matches/i.test(x)) : u.notChecked, decisions: p.qc?.decisions || p.decisions || {}, audio: tech.info.audio, ...(remake.length ? { remake } : {}) };
    reportFindings(p);
  }
  // each problem the final check found is a finding for Intelligence (lib/intelligence/quality.js): a warning until the owner
  // agrees or it comes back in another video; the owner's "fix" confirms it and "ignore" says it is not a problem
  function reportFindings(p) {
    if (!deps.learn || typeof deps.learn.finding !== "function") return;
    for (const i of issueList(p)) {
      if (i.area === "creator" || !["fail", "warning", "critical"].includes(i.severity)) continue;
      try { deps.learn.finding({ what: i.problem, job: p.id, ref: i.key }); } catch {}
    }
  }
  function issueList(p) {
    if (!p.qc) return [];
    const tech = [...p.qc.report.critical, ...p.qc.report.warnings].map((i) => ({ key: sha([i.area, i.problem, i.shot || 0]), area: i.area, severity: i.severity, problem: i.problem, shot: i.shot }));
    return [...tech, ...p.qc.ugc.filter((i) => i.severity !== "info")];
  }
  const openIssues = (p) => issueList(p).filter((i) => !["accepted", "ignored"].includes(p.qc.decisions[i.key]));
  function decide(pid, key, decision) {
    const p = must(pid);
    if (!p.qc) throw fail(400, "Assemble the video first.");
    if (!["accepted", "ignored", "fix", ""].includes(decision) || !issueList(p).concat(p.qc.ugc).some((i) => i.key === key)) throw fail(400, "Unknown finding.");
    if (decision) p.qc.decisions[key] = decision; else delete p.qc.decisions[key];
    try { if (deps.learn && deps.learn.verdict) deps.learn.verdict({ job: p.id, ref: key, verdict: decision === "fix" ? "confirmed" : decision === "ignored" ? "rejected" : null }); } catch {}
    p.decisions = p.qc.decisions; // kept across re-assemblies
    save(p);
    return view(pid);
  }
  async function reviewView(pid) { const p = must(pid), v = await view(pid); v.issues = issueList(p).concat((p.qc?.ugc || []).filter((i) => i.severity === "info")); v.decisions = p.qc?.decisions || {}; return v; }

  // A critical fault found by the Ad Maker's final gate holds THIS cut: it cannot be exported (so it never reaches History or a Post card),
  // not even with force. The hold is tied to the cut: fixing a shot and joining again makes a new cut, which the hold does not cover.
  function holdAd(pid, { reasons = [] } = {}) {
    const p = must(pid);
    const list = [].concat(reasons).map((x) => String(x || "").replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean).slice(0, 8);
    if (!list.length) throw fail(400, "Say why the ad is held.");
    if (!p.render?.input) throw fail(409, "There is no joined ad to hold.");
    p.hold = { reasons: list, input: p.render.input, at: Date.now() };
    save(p);
    return view(pid);
  }
  const heldNow = (p) => !!(p.hold && !p.hold.releasedAt && p.render && p.hold.input === p.render.input);
  // the owner looked at the held ad and says it is fine (a check can be wrong): the hold is lifted for this joined ad only, and kept on
  // record; a new join is checked afresh
  function releaseHold(pid) {
    const p = must(pid);
    if (!heldNow(p)) throw fail(409, "This ad is not held.");
    p.hold.releasedAt = Date.now();
    save(p);
    return view(pid);
  }
  function exportVideo(pid, { force = false } = {}) {
    const p = must(pid), r = p.render;
    if (r?.status !== STATUS.done || r.input !== renderInput(p) || !p.qc) throw fail(409, "Assemble the video again first: it changed since the last assembly.");
    if (heldNow(p)) throw fail(409, `This ad has a critical fault, so it is not exported or posted: ${p.hold.reasons[0]}. Fix that shot and join the ad again.`, { held: p.hold.reasons });
    const open = openIssues(p).filter((i) => i.severity === "fail");
    if (open.length && !force) throw fail(409, `${open.length} serious finding(s) are open. Fix, accept or ignore them first.`, { openFindings: open.length });
    const eid = id("ex"), opts = post.settings(p.post, productOf(p)), file = `renders/${pid}/${path.basename(path.dirname(r.file))}/${eid}.mp4`;
    fs.copyFileSync(abs(r.file), abs(file));
    const c = costs(p);
    const rec = { id: eid, t: Date.now(), job: path.basename(path.dirname(r.file)), input: r.input, file, preset: post.PRESETS[opts.preset].label, seconds: r.seconds, width: r.width, height: r.height, fps: r.fps,
      size: fs.statSync(abs(file)).size, audio: !!p.qc.audio, qc: { status: p.qc.report.status, score: p.qc.report.score, open: openIssues(p).length }, cost: c.total, perShot: c.perShot };
    p.exports.push(rec);
    save(p);
    const shotsNow = (p.plan?.shots || []).filter((x) => x.duration > 0), firstLine = (p.script?.lines || [])[0];
    // the creative choices travel with the video, so its real numbers can later say which choices work (lib/intelligence/performance.js)
    deps.history()?.put("ugc-" + eid, { kind: "ugc", title: p.name, status: "completed", cost: c.total, duration: Math.round(r.seconds), res: `${r.width}x${r.height}`, url: `/api/studio/file/${file}`,
      format: p.brief?.format || undefined, hook: firstLine ? String(firstLine.text || "").slice(0, 160) : undefined, shots: shotsNow.length || undefined,
      shotSecs: shotsNow.length ? +(shotsNow.reduce((n, x) => n + x.duration, 0) / shotsNow.length).toFixed(2) : undefined });
    return view(pid);
  }

  return {
    STATUS, creators, saveCreator, approveCreator, addCreatorRef, removeCreatorRef,
    products, saveProduct, noteAd, addProductImage, addProductVideo, removeProductFile, designProduct, productAngles, autofill, PRODUCT_PICTURE_ESTIMATE, ANGLE_SHOTS,
    projects, create, view: reviewView, update, remove, duplicate, compare, uploadMotion, removeMotion, quickMotion, quickConcepts, quickSave, quickGenerate, promote, SCHEMA,
    writeScripts, makePlan, editShot, setAll, approve, holdingPicture, scenePictures, generate, refresh, uploadClip, checkWords, lookShot, keepPrevious, toStill, releaseHold, holdAd, saveBrand, brandOf, bibleChange, swapVoice, revertVoice, makeVoice, voiceSettings: (pid) => voiceSettings(must(pid)),
    assemble, phonePlan, phoneResult, phoneFallback, decide, exportVideo, root: () => store().root,
    flush: () => { for (const s of stores.values()) for (const m of [s.projects, s.products, s.creators]) m.flush(); },
  };
}

module.exports = { createStudio, STATUS, readImage };
