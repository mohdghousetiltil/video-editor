const test = require("node:test");
const assert = require("node:assert");
const path = require("path"), fs = require("fs"), os = require("os");
const { spawnSync } = require("child_process");
const director = require("../lib/ugc/director");
const stitch = require("../lib/stitch");
const adMaker = require("../lib/ad-maker");

test("a shot that changes clothes is never nude: over the outfit, or a base layer stays on (women and men alike)", () => {
  const r = director.wardrobeRule({ movement: "takes off her hoodie and tries on the new tee in front of the mirror" });
  assert.match(r, /never nude, topless or bare at any moment/);
  assert.match(r, /pulled on over what they already wear/);
  assert.match(r, /a plain fitted base layer stays on the whole time \(a tank top, sports bra or undershirt, and shorts or underwear\)/);
  assert.match(director.wardrobeRule({ productInteraction: "he pulls the shirt off and swaps into the jacket" }), /never nude/);
  assert.strictEqual(director.wardrobeRule({ movement: "holds the serum up and smiles" }), "", "nothing is said when no clothes change");
});

test("a cap on or off keeps the same hair and face", () => {
  const r = director.wardrobeRule({ movement: "takes off the cap and runs a hand through the hair" });
  assert.match(r, /same length, colour, parting and style/);
  assert.match(r, /face shape, hairline, ears and features stay exactly the same/);
  assert.ok(!/base layer/.test(r), "a cap alone needs no clothing rule");
});

test("every person prompt carries the rule early, before anything can cut it off", () => {
  const shot = { type: Object.keys(director.SHOT_TYPES)[0], movement: "tries on the tee over her top", expression: "happy", body: "standing", startPose: "a", endPose: "b", camera: "phone", continuity: "same room", duration: 5 };
  const p = director.shotPrompt(shot, { profile: {}, product: { name: "Tee" }, lockText: "Same face." });
  assert.ok(p.indexOf("never nude") > 0 && p.indexOf("never nude") < 900);
  const q = director.quickPrompt({ quickPrompt: "she tries the tee on", movement: "" }, { product: { name: "Tee" } });
  assert.match(q, /never nude/);
  assert.match(adMaker.SHOWCASE.fashion, /never nude, topless or bare, for anyone/);
});

test("UGC: 0.1 s of black at each hard cut, in whole frames, none at a real transition", () => {
  const plan = stitch.planJoin([72, 72, 72], ["cut", "cut", "cut"], 24);
  const f = stitch.cutBlack(plan, 24, 0.1);
  assert.strictEqual(f, ",drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='between(n,72,73)+between(n,144,145)'");
  assert.match(stitch.cutBlack(stitch.planJoin([90, 90], ["cut", "cut"], 30), 30, 0.1), /between\(n,90,92\)/, "3 frames at 30 fps");
  assert.strictEqual(stitch.cutBlack(stitch.planJoin([72], ["cut"], 24), 24), "", "one shot: no cut");
  assert.match(fs.readFileSync(path.join(__dirname, "..", "lib", "ugc", "post.js"), "utf8"), /subtitles=subs\.ass:fontsdir=fonts\$\{stitch\.cutBlack\(plan, fps, 0\.1\)\},format=yuv420p\[vo\]/);
});

test("the black beat renders: the frames at the cut are black, the shots either side are not, and the length is unchanged", (t) => {
  if (spawnSync("ffmpeg", ["-version"]).status !== 0) return t.skip("no ffmpeg");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cutblack-"));
  const mk = (name, color) => spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", `color=c=${color}:s=64x64:r=24:d=1`, "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", path.join(dir, name)]);
  mk("a.mp4", "red"); mk("b.mp4", "blue");
  const plan = stitch.planJoin([24, 24], ["cut", "cut"], 24);
  const graph = [...plan.parts, `${plan.v}null${stitch.cutBlack(plan, 24, 0.1)},format=yuv420p[vo]`];
  const r = spawnSync("ffmpeg", ["-y", "-i", "a.mp4", "-i", "b.mp4", "-filter_complex", graph.join(";"), "-map", "[vo]", "-map", plan.a, "-c:v", "libx264", "-pix_fmt", "yuv420p", "out.mp4"], { cwd: dir });
  assert.strictEqual(r.status, 0, String(r.stderr).slice(-400));
  const px = (n) => { const o = spawnSync("ffmpeg", ["-v", "error", "-i", "out.mp4", "-vf", `select=eq(n\\,${n}),scale=1:1`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { cwd: dir }); return [...o.stdout]; };
  const bright = (n) => px(n).reduce((a, b) => a + b, 0);
  assert.ok(bright(23) > 100, "the last frame of the first shot shows");
  assert.ok(bright(24) < 40 && bright(25) < 40, "two black frames at the cut");
  assert.ok(bright(26) > 100, "the next shot shows right after");
  const fr = spawnSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", "out.mp4"], { cwd: dir });
  assert.strictEqual(String(fr.stdout).trim(), "48", "nothing is added to the length");
});

test("ordinary product moves are not taken for a change of clothes", () => {
  for (const m of ["puts it on the table", "takes the cap off the serum bottle and presses the pump", "pulls the box over and opens it", "swaps hands and smiles"])
    assert.ok(!/base layer/.test(director.wardrobeRule({ movement: m })), m);
});

test("Personas: Animate and the outfit swap effect never show a persona nude", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "influencers.html"), "utf8");
  const src = html.match(/function wardrobeLine\(t\)\{[\s\S]*?\n\}/)[0];
  const real = html.match(/const REAL_PERSON='[^']*';/)[0];
  const wardrobeLine = new Function(real + src + "; return wardrobeLine;")();
  assert.match(wardrobeLine("tries on a red summer dress"), /never nude, topless or bare/);
  assert.match(wardrobeLine("takes off his jacket"), /base layer stays on the whole time/);
  assert.match(wardrobeLine("puts on a cap"), /same length, colour, parting and style/);
  assert.match(wardrobeLine("waves at the camera"), /^Same face, hair and clothes as the first frame\. Photoreal footage of a real person/);
  assert.match(html, /'The person '\+\$\('animPrompt'\)\.value\.trim\(\)\+'\. '\+wardrobeLine\(\$\('animPrompt'\)\.value\)/);
  assert.match(require("../lib/effects").RECIPES ? JSON.stringify(require("../lib/effects").RECIPES.outfit || {}) : fs.readFileSync(path.join(__dirname, "..", "lib", "effects.js"), "utf8"), /never nude, topless, bare or see-through/);
});

test("every persona video says real phone footage of a real person, the same person in every frame", () => {
  const { REAL_PERSON } = require("../lib/real-person");
  assert.match(REAL_PERSON, /The same person in every frame: identical face, skin tone, hair and body, no drift or morphing/);
  const shot = { type: Object.keys(director.SHOT_TYPES)[0], movement: "waves", expression: "happy", body: "standing", startPose: "a", endPose: "b", camera: "phone", continuity: "same room", duration: 5 };
  assert.ok(director.shotPrompt(shot, { profile: {}, product: { name: "Tee" }, lockText: "Same face." }).includes(REAL_PERSON));
  assert.ok(!director.shotPrompt(shot, { profile: {}, product: { name: "Tee" }, hasPerson: false }).includes(REAL_PERSON), "product-only shots have no person");
  assert.ok(director.quickPrompt({ quickPrompt: "she waves" }, { product: { name: "Tee" } }).includes(REAL_PERSON));
  assert.ok(director.phoneShotPrompt({ ...shot, tpl: 2 }, { profile: {}, product: { name: "Tee" }, lockText: "" }).includes(REAL_PERSON));
  assert.ok(require("../lib/ugc/life").shotPrompt({ ...shot, place: "x" }, {}).includes(REAL_PERSON));
  const fx = require("../lib/effects");
  const person = Object.values(fx.RECIPES).find((r) => r.needs === "person"), thing = Object.values(fx.RECIPES).find((r) => r.needs !== "person");
  assert.ok(fx.promptFor(person, { target: "a red dress" }).includes(REAL_PERSON));
  assert.ok(!fx.promptFor(thing, {}).includes(REAL_PERSON));
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "influencers.html"), "utf8");
  assert.ok(html.includes("const REAL_PERSON='" + REAL_PERSON + "';"), "Animate uses the very same line");
});

test("Meet: expired videos are remembered and their Meet button is not shown", () => {
  const sv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(sv, /markGone\(id, e\); throw e;/);
  assert.match(sv, /history\.get\(c\.id\)\?\.status === "completed" && !videoGone\(c\.id\)/);
  assert.match(sv, /video: p\.video && !videoGone\(p\.video\) \? `\/api\/video\/\$\{p\.video\}` : null/);
  assert.match(sv, /checkVideos\(all\.flatMap\(\(p\) => \[p\.video, \.\.\.\(p\.clips \|\| \[\]\)\.map\(\(c\) => c\.id\)\]\)\)/);
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "influencers.html"), "utf8");
  assert.match(html, /toast\('That video has expired\.','err'\); load\(\);/);
});

test("personas get both sides: the body facing left and right, the face in profile both ways, never mirrored", () => {
  const ip = require("../lib/identity-prompt");
  const sv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(sv, /const INF_VIEWS = \["front", "left", "right", "back", "half", "full", "side", "side_left", "profile", "profile_right", "backhead"\]/);
  const src = fs.readFileSync(path.join(__dirname, "..", "lib", "identity-prompt.js"), "utf8");
  assert.match(src, /side_left:\n\s*"REQUESTED VIEW: full-body side view framed head to toe, the whole body turned 90 degrees so it faces screen-LEFT/);
  assert.match(src, /profile_right:\n\s*"REQUESTED VIEW: face close-up in TRUE SIDE PROFILE[^"]*screen-RIGHT/);
  assert.strictEqual((src.match(/never a mirror image: the hair parting/g) || []).length, 2);
  const creator = fs.readFileSync(path.join(__dirname, "..", "lib", "ugc", "creator.js"), "utf8");
  assert.match(creator, /side_left: "side"/); assert.match(creator, /profile_right: "side"/);
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "influencers.html"), "utf8");
  assert.match(html, /\['side_left','Other side'\]/); assert.match(html, /\['profile_right','Face, other side'\]/);
  assert.ok(!/id="descPic"/.test(html), "no fill-description button");
  assert.match(html, /await autoDesc\(\);\n\s*const r=await fetch\('\/api\/influencers',/, "the description fills itself on Save when left empty");
});

test("the Personas list puts the most used persona first, counting finished videos made with each", () => {
  const sv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(sv, /const personas = \[\.\.\.new Set\(\[b\.influencer_id, b\.ref_influencer_id, b\.pose_of, b\.persona_id\]/);
  assert.match(sv, /\.\.\.\(personas\.length \? \{ personas \} : \{\}\)/);
  assert.match(sv, /sort\(\(a, b\) => uses\[b\[0\]\.id\] - uses\[a\[0\]\.id\] \|\| a\[1\] - b\[1\]\)/);
  assert.match(fs.readFileSync(path.join(__dirname, "..", "lib", "ugc", "service.js"), "utf8"), /persona_id: p\.creatorId/);
  const fsw = fs.readFileSync(path.join(__dirname, "..", "routes", "faceswap.js"), "utf8");
  assert.match(fsw, /persona: r\.influencerId/); assert.match(fsw, /persona: b\.influencer_id/);
});
