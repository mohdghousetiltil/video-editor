// Release 1 of the approved Commercial Director integration map (docs/commercial-director-integration-audit.md): free, no network.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const failure = require("../lib/ugc/failure");
const director = require("../lib/ugc/director");

test("failure classes: only a refusal to draw the person moves a shot; a safety refusal never does", () => {
  assert.equal(failure.classify("The input image contains content blocked by your safety settings for person generation."), "refused_person");
  assert.equal(failure.classify("Google Veo 3.1 Lite refused this person. Switched this shot to Seedance"), "refused_person");
  assert.equal(failure.classify("The prompt violates our usage policy (celebrity likeness)."), "refused_person");
  // a person refusal that is about a child or sexual content is a safety refusal: it stops
  assert.equal(failure.classify("Blocked: photorealistic children in person generation are not allowed"), "refused_policy");
  assert.equal(failure.classify("Content filtered: sexual content"), "refused_policy");
  assert.equal(failure.classify("This request violates Vertex AI usage guidelines. Support codes: 123"), "refused_policy");
  assert.equal(failure.classify("Request timed out after 300 s"), "timeout");
  assert.equal(failure.classify("503 Service Unavailable"), "outage");
  assert.equal(failure.classify("anything", 402), "budget");
  assert.equal(failure.classify("The monthly cap is reached"), "budget");
  assert.equal(failure.classify("The clip came back empty"), "failed");
  for (const k of ["refused_policy", "budget", "timeout", "outage"]) assert.ok(failure.SAY[k], k);
});

test("UGC Studio moves a shot only on a person refusal and says why otherwise", () => {
  const src = fs.readFileSync(path.join(__dirname, "../lib/ugc/service.js"), "utf8");
  assert.ok(!/const REFUSED = /.test(src), "the old catch-all refusal pattern is gone");
  assert.match(src, /kind !== "refused_person"/);
  assert.match(src, /failure\.SAY\[kind\]/);
});

const arcScript = (shots, lastRole = "closing") => ({ lines: shots.map((shot, i) => ({ role: i === shots.length - 1 ? lastRole : i === 0 ? "opening" : "explaining", shot, text: "Line " + (i + 1) + " says something real here." })) });

test("beat check: a story ad has its beats in order, or the plan is not filmed", () => {
  const brief = { seconds: 20, format: "hybrid" };
  const good = director.beatCheck(arcScript(["creator", "product", "hands", "creator", "lifestyle", "creator"]), brief);
  assert.equal(good.ok, true, good.problems.join(" | "));
  assert.equal(good.want, director.storyArc(20).length);
  assert.equal(director.beatCheck(arcScript(["creator", "product", "hands"]), brief).ok, false, "too few beats");
  assert.match(director.beatCheck(arcScript(["product", "product", "hands", "creator", "lifestyle", "creator"]), brief).problems.join(" "), /hook/);
  assert.match(director.beatCheck(arcScript(["creator", "lifestyle", "creator", "creator", "lifestyle", "creator"]), brief).problems.join(" "), /revealed/);
  assert.match(director.beatCheck(arcScript(["creator", "product", "hands", "creator", "lifestyle", "creator"], "demo"), brief).problems.join(" "), /call to action/);
  assert.equal(director.beatCheck(arcScript(["creator", "product", "hands", "creator"]), { seconds: 10 }).ok, true, "a short ad has four beats");
  const am = fs.readFileSync(path.join(__dirname, "../lib/ad-maker.js"), "utf8");
  assert.match(am, /x\.plan\.beats && x\.plan\.beats\.ok === false/, "the Ad Maker treats a failed beat check as an unfit plan");
});

test("shot contract: every shot says what it is for, the product's state and its checks", () => {
  const plan = director.contract({ shots: [{ type: "talking_head" }, { type: "closeup", productRef: "auto" }, { type: "demo" }, { type: "endcard" }] });
  assert.equal(plan.contract, director.CONTRACT);
  assert.deepEqual(plan.shots.map((s) => s.sequence), [1, 2, 3, 4]);
  assert.equal(plan.shots[0].purpose, "hook");
  assert.equal(plan.shots[0].productState, "not shown yet");
  assert.equal(plan.shots[2].productState, "in use");
  assert.deepEqual(plan.shots[1].qcProfile, ["product", "label"]);
  assert.ok(plan.shots.every((s) => s.purpose && s.productState && s.qcProfile.length));
});

test("a worse remake never replaces the first take, and a held cut cannot be exported", () => {
  const am = fs.readFileSync(path.join(__dirname, "../lib/ad-maker.js"), "utf8"), svc = fs.readFileSync(path.join(__dirname, "../lib/ugc/service.js"), "utf8");
  assert.match(am, /faults\(again, wordsStill\) > faults\(lk, wordsBad\)/);
  assert.match(am, /shot\/\$\{s\.id\}\/previous/);
  assert.match(svc, /function keepPrevious/);
  assert.match(am, /projects\/\$\{pid\}\/hold/);
  assert.match(svc, /if \(heldNow\(p\)\) throw fail\(409/, "export refuses a held cut, even with force");
  assert.match(svc, /const heldNow = \(p\) => !!\(p\.hold && !p\.hold\.releasedAt && p\.render && p\.hold\.input === p\.render\.input\)/, "the owner can release a hold, for that joined ad only");
});

test("a restart: a run that was joining carries on; an earlier one is closed without resending anything", () => {
  const os = require("os"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "adr-")), file = path.join(dir, "ads.json");
  const { createAdMaker } = require("../lib/ad-maker");
  const calls = [];
  const fetchImpl = async (url, o) => {
    calls.push([o.method, url.replace(/^.*\/api\/studio\//, "")]);
    const body = url.endsWith("/projects/p1") ? { render: { status: "Completed", url: "/f.mp4", seconds: 15 }, shots: [{ id: "s1", source: "video", clip: "/c.mp4", type: "demo" }] } : {};
    return { ok: true, status: 200, json: async () => body };
  };
  fs.writeFileSync(file, JSON.stringify(Object.fromEntries([
    ["a1", { id: "a1", who: "me", status: "making", seconds: 15, credits: 300, spent: 1, stages: [{ name: "Filming", status: "completed" }], resume: { project: "p1", bits: ["With Mia"], critical: [], headers: { cookie: "x" } } }],
    ["a2", { id: "a2", who: "me", status: "making", stage: "Filming", spent: 0.5, credits: 300 }],
  ])));
  const m = createAdMaker({ file, base: () => "http://x", ask: async () => ({}), fetchImpl, pollMs: 1, wait: async () => {} });
  const a2 = m.get("a2", "me");
  assert.equal(a2.status, "failed");
  assert.match(a2.error, /Filming/); assert.match(a2.error, /Nothing was sent again/);
  return new Promise((r) => setTimeout(r, 50)).then(() => {
    const a1 = m.get("a1", "me");
    assert.equal(a1.status, "done", a1.error || "");
    assert.ok(calls.some(([meth, p]) => meth === "POST" && p === "projects/p1/assemble"), "the join was done again");
    assert.ok(!calls.some(([, p]) => /generate/.test(p)), "no shot was sent again");
    assert.equal(m.jobs.get("a1").resume, undefined, "the sign-in is not kept once the run is over");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
