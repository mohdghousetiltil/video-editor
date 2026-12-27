const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "routes/faceswap.js"), "utf8");
const klingPrompt = new Function(src.match(/function klingPrompt[\s\S]*?\r?\n}\r?\n/)[0] + "return klingPrompt;")();

test("Kling is asked for the whole person, in the influencer's clothes", () => {
  const p = klingPrompt({});
  assert.match(p, /whole person/);
  assert.match(p, /body shape/);
  assert.match(p, /clothes the person in @Image1 wears/);
  assert.doesNotMatch(p, /same clothes as the person in @Video1/);
});

test("saying keep my clothes keeps the user's clothes", () => {
  assert.match(klingPrompt({ note: "keep my clothes" }), /same clothes as the person in @Video1/);
  assert.match(klingPrompt({ note: "Keep my own outfit on" }), /same clothes as the person in @Video1/);
  assert.match(klingPrompt({ note: "take the cup away" }), /clothes the person in @Image1 wears/);
});

test("camera: full-body picture first, parts under 15 s", () => {
  const cam = fs.readFileSync(path.join(root, "public/core-camera.js"), "utf8");
  assert.match(cam, /PART = 14\.5/);
  assert.match(cam, /Math\.ceil\(dur \/ PART\)/);
  assert.match(cam, /views: \['full'\]/);
  assert.match(cam, /if \(needsBody\(p\)\) faceDeep/);
});

test("a saved influencer goes to Kling as one element: front face plus body pictures, and a real-footage prompt", () => {
  const ENGINES = new Function("klingPrompt", "return {" + src.match(/  kling: \{[\s\S]*?\} \},\r?\n/)[0] + "};")(klingPrompt);
  const k = ENGINES.kling.input("V", "FULL", { front: "FRONT", refs: ["HALF"] });
  assert.deepStrictEqual(k.elements, [{ frontal_image_url: "FRONT", reference_image_urls: ["FULL", "HALF"] }]);
  assert.strictEqual(k.image_urls, undefined);
  assert.match(k.prompt, /person from @Element1/);
  assert.match(k.prompt, /real, unedited phone-camera footage/);
  assert.match(k.prompt, /no beauty filter/);
  const u = ENGINES.kling.input("V", "PIC", {});
  assert.deepStrictEqual(u.image_urls, ["PIC"]);
  assert.match(u.prompt, /@Image1/);
  assert.ok(klingPrompt({ who: "@Element1", note: "x".repeat(200), holding: "cup", sunglasses: true }).length < 2500);
});

test("no paid swap runs by itself: no automatic remake, an unchanged result is failed not done, stuck jobs close after 3 hours", () => {
  const sw = fs.readFileSync(path.join(__dirname, "..", "routes", "faceswap.js"), "utf8");
  const srv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const check = sw.slice(sw.indexOf("async function checkStep"), sw.indexOf("async function voiceStep"));
  assert.doesNotMatch(check, /submitFalApp/); // the face check never pays for another swap
  assert.match(check, /r\.identity\.low >= 0\.8/); assert.match(check, /job\.didNotTake = "The swap did not take/);
  assert.match(srv, /if \(j\.status === "completed" && job\.didNotTake\) \{ tookNothing = true; j = \{ \.\.\.j, status: "failed", error: job\.didNotTake \}; \}/);
  assert.match(srv, /logSpend\("Face swap \(did not take\)"/); // what was paid is still counted, so the cap sees it
  assert.match(srv, /const STUCK_MS = 3 \* 3600e3/); assert.match(srv, /providers\.cancel\(id, job\)\.catch/);
  assert.match(srv, /if \(known && known\.timedOut\) return send\(res, 200, \{ status: 'failed'/);
});

test("nothing pays again without a tap: effect remakes and drafts, UGC fallback starts and Director remakes are gone", () => {
  const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
  const fx = read("lib/effects.js"), ugc = read("lib/ugc/service.js"), bg = read("lib/bgrun.js");
  assert.doesNotMatch(fx, /clip = await make\(1\)/); assert.match(fx, /const plan = \[\] \|\| draftPlan\(/);
  assert.match(ugc, /const cheap = false;/);
  assert.match(bg, /if \(true\) return settle\(run, i, "it needs a remake: tap Remake on the shot to make it again"\), false;/);
});

test("the swap is checked before paying, and Kling is asked short with the change first", () => {
  const sw = fs.readFileSync(path.join(root, "routes", "faceswap.js"), "utf8"), cam = fs.readFileSync(path.join(root, "public", "core-camera.js"), "utf8");
  assert.match(sw, /seen < 0\.15 \? "No face was found in this video/); assert.match(sw, /seen < 0\.5 \? "Your face is visible in only/);
  assert.match(cam, /if \(one\.blocked\) \{ verdict = /);
  const p = klingPrompt({ who: "@Element1" });
  assert.match(p, /^Change the whole person in @Video1 into the person from @Element1/); assert.ok(p.length < 600, String(p.length));
});

test("the phone checks a take before Send: no face, a small face, dark, turned away or too short blocks it, with the fix", () => {
  const src = fs.readFileSync(path.join(root, "public", "camera-ai.js"), "utf8");
  const R = new Function(src.match(/const SWAP_RULES = [^\n]+/)[0] + "\n" + src.match(/function swapReady[\s\S]*?\n  \}\n/)[0] + "return { swapReady, SWAP_RULES };")();
  const take = (n, f) => Array.from({ length: n }, (_, i) => ({ t: i / 10, face: 1, size: 0.3, yaw: 0.05, luma: 120, ...f(i) }));
  assert.equal(R.swapReady(take(60, () => ({})), [0, 6]).ok, true, "a good take passes");
  const zero = R.swapReady(take(60, () => ({ face: 0, size: 0, yaw: null })), [0, 6]);
  assert.equal(zero.ok, false); assert.match(zero.problems[0].why, /0% of the take/); assert.match(zero.problems[0].fix, /whole face in the frame/);
  assert.equal(R.swapReady(take(60, (i) => ({ face: i % 3 ? 1 : 0 })), [0, 6]).ok, false, "a face in only two thirds of the take is not enough");
  assert.match(R.swapReady(take(60, () => ({ size: 0.08 })), [0, 6]).problems[0].fix, /Move closer/);
  assert.match(R.swapReady(take(60, () => ({ luma: 30 })), [0, 6]).problems[0].why, /too dark/);
  assert.match(R.swapReady(take(60, () => ({ yaw: 0.5 })), [0, 6]).problems[0].why, /turned away/);
  assert.match(R.swapReady(take(20, () => ({})), [0, 2]).problems[0].why, /shorter than 3 seconds/);
  const cam = fs.readFileSync(path.join(root, "public", "core-camera.js"), "utf8");
  assert.match(cam, /q\('\[data-go\]'\)\.disabled = !!bad;/); assert.match(cam, /finally \{ go\.disabled = !!\(verdict && !verdict\.ok\);/);
});

test("a swap up to 16 s is sent whole (one drawing of the person), and the parts of a longer one are asked for the same way", () => {
  const cam = fs.readFileSync(path.join(root, "public", "core-camera.js"), "utf8");
  assert.match(cam, /const ONE = 14\.8, WHOLE_UP_TO = 16;/);
  assert.match(cam, /const n = dur <= WHOLE_UP_TO \? 1 : Math\.ceil\(dur \/ PART\)/);
  assert.match(cam, /n > 1 \|\| cut \|\| trimmed \? \['start='/, "the trimmed length is sent, so it stays under Kling's 15 s");
  assert.match(cam, /parts\.forEach\(\(x\) => Object\.assign\(x, one\)\);/);
  const n = (dur) => (dur <= 16 ? 1 : Math.ceil(dur / 14.5));
  assert.equal(n(15.2), 1); assert.equal(n(14), 1); assert.equal(n(20), 2); assert.equal(n(45), 4);
});
