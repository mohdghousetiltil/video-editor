// Core talks like a person: no fixed answer formula, no forced follow-up line, no recital of the machine's steps.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs");
const read = (f) => fs.readFileSync(__dirname + "/../" + f, "utf8");
const { AGENT_RULES } = require("../lib/script-agent"), team = require("../lib/core-team");

test("Core has a voice: a friend who makes videos, with opinions, no stock openers, no narrated tools", () => {
  assert.match(AGENT_RULES, /HOW YOU TALK/); assert.match(AGENT_RULES, /Have opinions/); assert.match(AGENT_RULES, /never start with Certainly/);
  assert.match(AGENT_RULES, /Never narrate your tools/);
});
test("the answer has no fixed formula: the length follows the question and the NEXT line is optional", () => {
  assert.doesNotMatch(AGENT_RULES, /ALWAYS finish with a line that says NEXT/);
  assert.doesNotMatch(AGENT_RULES, /then at most 3 short lines of points/);
  assert.match(AGENT_RULES, /Only when there is a natural next move/); assert.match(AGENT_RULES, /Leave the NEXT line off for small talk/);
  assert.doesNotMatch(AGENT_RULES, /BE INTERACTIVE/); assert.match(AGENT_RULES, /KEEP IT MOVING/);
  assert.match(read("public/scripts.html"), /if\(!m\) return \{body:String\(t\)\.trim\(\),next:\[\]\}/, "a reply with no NEXT line still shows");
});
test("small talk gets a real reply, not a menu of features", () => {
  assert.match(team.coreSystem(), /Small talk, greetings and thanks get a real, human reply/);
});
test("the cards' notes ask for a person's words, not the pipeline's steps", () => {
  const t = read("lib/agent-tools.js");
  assert.doesNotMatch(t, /read the product, research what sells, write three scripts/);
  assert.match(t, /Do not list the steps the Ad Maker takes/); assert.match(t, /use their bio, not a label/);
});
test("a failure is said in plain words in the chat", () => {
  const page = read("public/scripts.html");
  assert.match(page, /const friendlyErr=/); assert.match(page, /textContent=friendlyErr\(e\.message\)/);
  const f = new Function("return " + page.match(/const friendlyErr=(m=>\{.*?\});/)[1])();
  assert.match(f("The writer took too long, try again."), /longer than it should/);
  assert.match(f("Failed to fetch"), /lost the connection/);
  assert.equal(f("Pick a budget between 50 and 3,000 credits."), "Pick a budget between 50 and 3,000 credits.", "a clear message is kept as it is");
});

test("Core's page keeps a reply that is still being made, keeps a failed message with a retry, and allows zoom", () => {
  const fs = require("fs"), path = require("path");
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  const shell = fs.readFileSync(path.join(__dirname, "..", "public", "shell.html"), "utf8");
  assert.match(page, /vd0CorePend/, "the reply being made is remembered while you are away");
  assert.match(page, /resumePending\(\);/, "and collected when you come back");
  assert.match(page, /id="retry"/, "a failed send offers Try again");
  assert.match(page, /data-person=/, "an influencer card can be tapped");
  for (const [n, s] of [["scripts", page], ["shell", shell]]) assert.doesNotMatch(s.match(/<meta name="viewport"[^>]*>/)[0], /user-scalable=no|maximum-scale/, n + " must allow pinch-zoom");
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /known: !!p/, "the progress route says whether it knows the reply");
  assert.match(server, /The writer's service had a problem/, "a provider's own error words are not shown");
});

test("a finished video is told once and plays in the chat; the chat keeps its scroll place", () => {
  const { videoNews } = require("../lib/video-news");
  const said = [], core = { tell: (t, b, say, c) => { said.push({ say, video: c.video }); return Promise.resolve(); } };
  let t = 1e6; const o = { core, now: () => t };
  return (async () => {
    await videoNews("owner", { title: "Your UGC video is ready", body: "Ad: Smart Projector", url: "/ugc-studio" }, o); // the ad's inner video: silent
    await videoNews("owner", { title: "Your ad is ready", body: "Smart Projector", url: "/scripts", file: "/api/studio/file/a.mp4" }, o);
    assert.equal(said.length, 1);
    assert.match(said[0].say, /^Your ad is made/);
    assert.equal(said[0].video.file, "/api/studio/file/a.mp4");
    await videoNews("owner", { title: "Your ad was not finished", body: "x", url: "/scripts" }, o);
    await videoNews("owner", { title: "Your UGC video could not be finished", body: "x", url: "/ugc-studio" }, o);
    assert.equal(said.length, 2, "an ad and its UGC video failing together are one message");
    await videoNews("owner", { title: "Your ad is ready", body: "B", url: "/scripts", file: "https://evil.example/x.mp4" }, o);
    assert.equal(said[2].video.file, undefined, "only files this app serves are kept");
    const page = require("fs").readFileSync(require("path").join(__dirname, "..", "public", "scripts.html"), "utf8");
    assert.doesNotMatch(page, /Open it/);
    assert.match(page, /function vidTag/);
    assert.match(page, /function follow\(\)\{ if\(pinned\) toBottom\(\); \}/);
    assert.match(page, /renderRaw\(typeLast\)/);
  })();
});
