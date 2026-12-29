// Add Persona to Video: the plan, the storyboard, the approval gate and the measured check, all with fakes (nothing is paid).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const ap = require("../lib/add-persona");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("the scene agent is told the owner's own instructions, word for word, then the answer format", () => {
  for (const line of ["VD0 — CINEMATIC SCENE UNDERSTANDING AGENT", "You must treat the original video as the ground truth.", "Never assume that one frame represents the entire video.",
    "Do not force an action into a scene if it is physically implausible.", "Never substitute a different person.", "11. Confidence and unresolved uncertainties.", "Do not initiate full video generation."])
    assert.ok(ap.AGENT.includes(line), line);
  const msg = ap.agentMessages({ secs: 8, frames: [{ at: 0.4, url: "data:image/jpeg;base64,AA" }, { at: 4, url: "data:image/jpeg;base64,BB" }], persona: { name: "Emma", bio: "woman, 25", pictures: ["data:image/jpeg;base64,CC"] }, action: "sit beside the man", faces: [1, 2], n: 3, W: 720, H: 1280 });
  const parts = msg[0].content, first = parts[0].text;
  assert.ok(first.startsWith(ap.AGENT), "the agent's text comes first, unchanged");
  assert.match(first, /The storyboard has exactly 3 frames/);
  assert.match(first, /The owner's instructions: "sit beside the man"/);
  assert.match(first, /0\.4 s: 1, 4 s: 2/, "the people counted in each frame go along");
  assert.equal(parts.filter((x) => x.type === "image_url").length, 3, "every frame and the persona's picture");
});

test("2 to 4 preview frames, picked by the length of the clip; the agent sees the whole clip", () => {
  assert.deepEqual([3, 6, 6.5, 10, 11, 15].map(ap.previewCount), [2, 2, 3, 3, 4, 4]);
  const t = ap.sampleTimes(12);
  assert.equal(t.length, 10); assert.ok(t[0] > 0 && t[t.length - 1] < 12, "spread across the clip, inside it");
  assert.equal(ap.sampleTimes(3).length, 6);
});

test("the agent's answer is checked: times kept inside the clip, the storyboard always has the planned count, junk survives", () => {
  const p = ap.readPlan(JSON.stringify({ feasible: true, summary: "A man reads on a sofa.", timeline: [{ from: -2, to: 99, persona: "left", action: "walks in" }], storyboard: [{ at: 50, persona: "far" }, { at: 2, persona: "near" }] }), 8, 3);
  assert.equal(p.timeline[0].from, 0); assert.ok(p.timeline[0].to < 8);
  assert.equal(p.storyboard.length, 3);
  assert.ok(p.storyboard.every((f) => f.at >= 0 && f.at < 8));
  assert.deepEqual(p.storyboard.map((f) => f.at), [...p.storyboard.map((f) => f.at)].sort((a, b) => a - b), "in time order");
  const junk = ap.readPlan("not json at all", 6, 2);
  assert.equal(junk.feasible, true); assert.equal(junk.storyboard.length, 2);
  const no = ap.readPlan({ feasible: false, problem: "There is no chair.", alternative: "Stand beside the man." }, 6, 2);
  assert.equal(no.feasible, false); assert.equal(no.alternative, "Stand beside the man.");
});

test("the video instruction adds the persona and keeps everyone and everything else", () => {
  const plan = ap.readPlan({ timeline: [{ from: 0, to: 3, persona: "enters from the left", action: "walks to the sofa" }, { from: 3, to: 8, action: "sits beside the man", interaction: "smiles at him" }], persona: { clothing: "a white shirt" } }, 8, 3);
  const v = ap.videoPrompt(plan, "Sit beside the man", { name: "Emma" });
  assert.match(v, /^Add the person from @Element1 into @Video1/);
  assert.match(v, /Everyone already in @Video1 stays exactly as they are/);
  assert.match(v, /0-3s: enters from the left, walks to the sofa/);
  assert.match(v, /wears a white shirt/);
  assert.ok(v.length <= 1500);
  assert.match(ap.previewPrompt(plan, plan.storyboard[0], { name: "Emma" }), /Do not move, remove or change anyone/);
});

test("prices: plan with its previews, new previews, and the video at Kling's rate", () => {
  assert.equal(ap.planCost(8), +(0.03 + 0.07 * 3).toFixed(3));
  assert.equal(ap.previewsCost(4), 0.14);
  assert.equal(ap.videoCost(8), +(0.126 * 8).toFixed(3));
  assert.equal(ap.videoCost(2), +(0.126 * 3).toFixed(3), "Kling bills at least 3 seconds");
});

test("the measured check: found, missing, changed people, too much changed, sound lost", () => {
  const f = (identity, faces, was) => ({ at: 1, identity, faces, was });
  assert.equal(ap.judge({ frames: [f(0.6, 2, 1), f(0.5, 2, 1)], ssim: 0.8, secs: 8, outSecs: 8, sound: true, outSound: true }).verdict, "good");
  assert.equal(ap.judge({ frames: [f(0.1, 1, 1), f(0.2, 1, 1)], secs: 8, outSecs: 8 }).verdict, "failed");
  const some = ap.judge({ frames: [f(0.6, 2, 1), f(0.1, 1, 1)], secs: 8, outSecs: 8 });
  assert.equal(some.verdict, "check"); assert.match(some.notes[0], /1 of 2 planned moments/);
  assert.match(ap.judge({ frames: [f(0.6, 1, 2)], secs: 8, outSecs: 8 }).notes.join(" "), /missing or changed/);
  assert.match(ap.judge({ frames: [f(0.6, 2, 1)], ssim: 0.3, secs: 8, outSecs: 8 }).notes.join(" "), /Much of the original picture changed/);
  assert.match(ap.judge({ frames: [f(0.6, 2, 1)], secs: 8, outSecs: 8, sound: true, outSound: false }).notes.join(" "), /sound is missing/);
  assert.match(ap.judge({ frames: [f(null, 0, 0)], secs: 8, outSecs: 8 }).notes[0], /could not be measured/);
});

// the whole route, with a fake server around it
function harness(t, answer) {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), "addp-")); t.after(() => fs.rmSync(store, { recursive: true, force: true }));
  const dir = path.join(store, "work", "swap"); fs.mkdirSync(dir, { recursive: true });
  const token = "a".repeat(24); fs.writeFileSync(path.join(dir, token + ".mp4"), "video");
  const pic = path.join(store, "emma.jpg"); fs.writeFileSync(pic, "jpeg");
  const asked = { chat: [], images: 0, submitted: [] }, jobs = new Map();
  const orFetch = async (u, o) => {
    const body = JSON.parse(o.body);
    if (/chat\/completions$/.test(u)) { asked.chat.push(body); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }], usage: { cost: 0.01 } })); }
    asked.images++; return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from("picture").toString("base64") }], usage: { cost: 0.07 } }));
  };
  const h = require("../routes/faceswap")({
    STORE: store, API: "http://api", FFMPEG: path.join(store, "no-ffmpeg"), send: (res, code, o) => { res.code = code; res.body = o; }, readBody: async (req) => req.body || {},
    run: async (args) => { const out = args[args.length - 1]; if (/\.(jpg|mp4)$/.test(out)) fs.writeFileSync(out, "x"); }, mediaDuration: async () => 8, hasAudio: async () => true,
    readInf: () => [{ id: "emma", name: "Emma" }], imgFile: (id) => (id === "emma" ? pic : null), viewFile: () => undefined, frameToJpeg: async (d) => d,
    orFetch, orHeaders: () => ({}), spend: { log() {}, videoBlock: () => null }, jobs, history: { put() {} }, settings: { get: () => ({ directorModel: "test-model" }) },
    providers: { configured: () => ({ fal: true }), falUpload: async () => "https://fal/file", submitFalApp: async (app, input) => { asked.submitted.push({ app, input }); return { id: "fal_job_" + asked.submitted.length, job: {} }; } },
  });
  const call = async (p, body, method = "POST") => { const res = {}; await h({ method, body, resume() {} }, res, new URL("http://x" + p)); return res; };
  const until = async (id, stage) => { for (let i = 0; i < 300; i++) { const r = await call("/api/swap/add/" + id, null, "GET"); if (r.body.stage === stage || r.body.stage === "failed") return r.body; await new Promise((ok) => setTimeout(ok, 20)); } throw new Error("never reached " + stage); };
  return { call, until, asked, jobs, token, pic };
}

test("route: consent and words first; the plan runs its real steps; nothing is made before the owner approves; one job per approval", { timeout: 60000 }, async (t) => {
  const answer = { feasible: true, summary: "A man reads on a sofa.", strategy: "Emma walks in from the left and sits down.", timeline: [{ from: 0, to: 4, persona: "left", action: "walks in" }, { from: 4, to: 8, action: "sits beside the man" }], storyboard: [{ at: 1, persona: "entering left" }, { at: 4, persona: "sitting down" }, { at: 7, persona: "seated, smiling" }] };
  const { call, until, asked, jobs, token } = harness(t, answer);
  assert.equal((await call("/api/swap/add", { token, influencer_id: "emma", action: "sit beside the man" })).code, 400, "no consent, no plan");
  assert.equal((await call("/api/swap/add", { token, influencer_id: "emma", action: "", consent: true })).code, 400, "no words, no plan");
  const price = await call("/api/swap/add?secs=8", null, "GET");
  assert.deepEqual(price.body, { plan: ap.planCost(8), previews: ap.previewsCost(8), video: ap.videoCost(8), previewCount: 3 });
  const start = await call("/api/swap/add", { token, influencer_id: "emma", action: "sit beside the man", consent: true });
  assert.equal(start.code, 202); assert.match(start.body.id, /^[a-f0-9]{16}$/);
  assert.equal(start.body.plan, null); assert.equal(start.body.costs.video, ap.videoCost(8));
  const v = await until(start.body.id, "ready");
  assert.equal(v.stage, "ready", v.error);
  assert.equal(asked.chat.length, 1); assert.equal(asked.chat[0].model, "test-model");
  assert.ok(asked.chat[0].messages[0].content[0].text.startsWith(ap.AGENT));
  assert.equal(v.storyboard.length, 3); assert.ok(v.storyboard.every((f) => f.preview && f.frame));
  assert.equal(asked.images, 3, "one picture per storyboard frame");
  assert.equal(asked.submitted.length, 0, "no video before approval");
  assert.ok(!JSON.stringify(v).includes("CINEMATIC"), "the page is never sent the agent's instructions");
  const ok = await call("/api/swap/add/" + v.id + "/approve", {});
  assert.equal(ok.code, 202); assert.equal(asked.submitted.length, 1);
  const s = asked.submitted[0];
  assert.equal(s.app, "fal-ai/kling-video/o3/standard/video-to-video/edit");
  assert.equal(s.input.keep_audio, true); assert.ok(Array.isArray(s.input.elements) && s.input.elements[0].frontal_image_url);
  assert.match(s.input.prompt, /^Add the person from @Element1 into @Video1/);
  const job = jobs.get(ok.body.jobId);
  assert.equal(job.feature, "Place persona"); assert.deepEqual(job.addCheck.at, [1, 4, 7]); assert.equal(job.voicePlan.mode, "restore", "the original sound goes back on");
  assert.equal((await call("/api/swap/add/" + v.id + "/approve", {})).body.jobId, ok.body.jobId); assert.equal(asked.submitted.length, 1, "approving twice is the same job");
  const again = await call("/api/swap/add/" + v.id + "/approve", { again: true });
  assert.equal(asked.submitted.length, 2, "Make it again is a new video, only when asked"); assert.notEqual(again.body.jobId, ok.body.jobId);
  const pv = await call("/api/swap/add/" + v.id + "/previews", {});
  assert.equal(pv.code, 202); assert.equal(pv.body.jobId, null, "changing the storyboard unlocks the approval");
  const v2 = await until(v.id, "ready"); assert.equal(asked.images, 6); assert.equal(asked.chat.length, 1, "new previews keep the same plan");
  const ed = await call("/api/swap/add/" + v.id + "/edit", { action: "stand behind the sofa" });
  assert.equal(ed.code, 202); const v3 = await until(v.id, "ready"); assert.equal(v3.action, "stand behind the sofa"); assert.equal(asked.chat.length, 2);
});

test("route: a request the video cannot hold shows the problem and a realistic version, draws nothing and cannot be approved", { timeout: 60000 }, async (t) => {
  const { call, until, asked, token } = harness(t, { feasible: false, problem: "There is no seat next to him.", alternative: "Stand beside the man and wave." });
  const start = await call("/api/swap/add", { token, influencer_id: "emma", action: "sit beside the man", consent: true });
  const v = await until(start.body.id, "ready");
  assert.equal(v.plan.feasible, false); assert.equal(v.plan.alternative, "Stand beside the man and wave.");
  assert.equal(asked.images, 0, "no pictures are paid for");
  assert.equal((await call("/api/swap/add/" + v.id + "/approve", {})).code, 400); assert.equal(asked.submitted.length, 0);
});

test("wiring: paid steps go through the spend checks, the check runs when the video is ready, both places show the card", () => {
  const server = read("server.js"), sw = read("routes/faceswap.js"), card = read("public/add-persona.js"), nova = read("public/scripts.html"), life = read("public/ugc-studio.js");
  assert.match(server, /swap\\\/add\(\\\/\[a-f0-9\]\{16\}\\\/\(edit\|previews\|approve\)\)\?\|/, "in the PAID list: the cap and guest checks apply");
  assert.match(server, /job\.voicePlan \|\| job\.crop \|\| job\.faceCheck \|\| job\.addCheck\) && !job\.voiceDone/);
  assert.match(sw, /if \(job\.addCheck && !job\.addCheck\.result\) await addCheckStep\(id, job\)/);
  assert.match(sw, /if \(b\.consent !== true\) return send\(res, 400, \{ error: "Confirm first that you may use this video and that the persona is yours\." \}\);/);
  for (const s of ["Your scene is ready for review.", "Approve and make the video", "Edit instructions", "New previews", "What would you like ${esc(s.who.name)} to do in this video?", "Reading the whole video", "Finding the people in it"]) assert.ok(card.includes(s), s);
  assert.match(nova, /data-rmadd="\$\{esc\(b\.dataset\.pid\)\}"[^`]*Place persona/);
  assert.match(nova, /\(m\.addp&&window\.AddPersona\?AddPersona\.card\(m\.addp\):''\)/);
  assert.match(nova, /<script src="\/add-persona\.js"><\/script>/);
  assert.match(life, /h \+= addPanel\(\);/); assert.match(life, /apVideo: async \(el\) =>/);
  assert.match(read("public/ugc-studio.html"), /<script src="\/add-persona\.js"><\/script>\s*<script src="\/ugc-studio\.js"><\/script>/);
  assert.match(read("lib/agent-tools.js"), /\(Add into my video\) the persona is ADDED into the shared video/);
});

test("route: a persona whose picture is gone since the plan stops the approval before anything is uploaded or paid", { timeout: 60000 }, async (t) => {
  const { call, until, asked, token, pic } = harness(t, { feasible: true, storyboard: [{ at: 1 }, { at: 4 }, { at: 7 }] });
  const start = await call("/api/swap/add", { token, influencer_id: "emma", action: "wave at the camera", consent: true });
  const v = await until(start.body.id, "ready");
  fs.rmSync(pic); // the persona's picture was deleted after the plan was made
  const r = await call("/api/swap/add/" + v.id + "/approve", {});
  assert.equal(r.code, 400); assert.match(r.body.error, /no longer has a picture/); assert.equal(asked.submitted.length, 0);
});

test("Place persona: a video with nobody in it (a park) is planned, never refused for having no face, and the labels say Place persona", () => {
  const fs = require("fs"), lib = require("../lib/add-persona");
  const msg = lib.agentMessages({ secs: 6, frames: [{ at: 1, url: "data:image/jpeg;base64,AA" }], persona: { name: "Maya", pictures: [] }, action: "walks past the bench", faces: [0], n: 2, W: 1080, H: 1920 });
  assert.match(msg[0].content[0].text, /no people in it .* is fine: the persona is then the only person in the scene/);
  const v = lib.judge({ frames: [{ at: 1, identity: 0.6, faces: 1, was: 0 }], secs: 6, outSecs: 6 });
  assert.equal(v.verdict, "good", "no original people to keep is not a fault");
  assert.match(fs.readFileSync(require.resolve("../public/scripts.html"), "utf8"), /\$\{ic\('user'\)\}Place persona<\/button>/);
  assert.match(fs.readFileSync(require.resolve("../public/ugc-studio.js"), "utf8"), /<h2>Place persona: /);
  assert.match(fs.readFileSync(require.resolve("../routes/faceswap.js"), "utf8"), /feature: "Place persona"/);
});
