// Core tells the owner when a whole video is made or failed (never per shot), and remembers how they like to work.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { videoNews } = require("../lib/video-news");

function fakes() {
  const told = [], pushed = [];
  return { told, pushed, core: { tell: (title, body, say, cards) => (told.push({ title, body, say, cards }), Promise.resolve()) }, push: { notify: (who, n) => (pushed.push({ who, n }), Promise.resolve()) } };
}

test("a finished video: Core says it is made, offers one next step, and links it", async () => {
  const f = fakes();
  await videoNews("owner", { title: "Your ad is ready", body: "Backpack ad", url: "/scripts" }, f);
  assert.equal(f.told.length, 1); assert.equal(f.pushed.length, 0); // Core's tell sends the phone notification itself
  assert.match(f.told[0].say, /Your ad is made: Backpack ad/);
  assert.match(f.told[0].say, /post it/);
  assert.deepEqual(f.told[0].cards.video, { url: "/scripts", failed: false });
});

test("a failed video: Core says so plainly and how to try again", async () => {
  const f = fakes();
  await videoNews("owner", { title: "Your UGC video could not be finished", body: "ffmpeg stopped", url: "/ugc-studio" }, f);
  assert.match(f.told[0].say, /Your UGC video could not be finished: ffmpeg stopped/);
  assert.match(f.told[0].say, /try again/);
  assert.equal(f.told[0].cards.video.failed, true);
});

test("someone else's video only goes to their phone; nothing breaks before Core's clock exists", async () => {
  const f = fakes();
  await videoNews("guest-1", { title: "Your film is ready", body: "x" }, f);
  assert.equal(f.told.length, 0); assert.equal(f.pushed[0].who, "guest-1");
  await videoNews("owner", { title: "Your film is ready" }, { push: f.push, core: null });
  assert.equal(f.pushed.length, 2);
});

test("server: the server's own shots never notify one by one", () => {
  const src = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
  assert.match(src, /const fromPage = \/mozilla\/i\.test\(req\.headers\["user-agent"\]/);
  assert.match(src, /if \(feature !== "Story" && fromPage\) watchClip\(/);
  assert.equal((src.match(/notify: \(who, n\) => webPush\.notify\(who, n\)/g) || []).length, 0, "ads, effects and films report through videoNews");
  const ugc = fs.readFileSync(path.join(__dirname, "../lib/ugc/service.js"), "utf8");
  assert.match(ugc, /deps\.finished\?\.\(\{ title: "Your UGC video is ready"/);
  assert.match(ugc, /deps\.finished\?\.\(\{ title: "Your UGC video could not be finished"/);
});

test("brain.md has a place for how the owner likes to work, and Core is told to learn and match it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brain-"));
  const brain = require("../lib/core-brain").createBrain(dir);
  assert.ok(brain.add("Short and direct: just do it, don't ask lots of questions", "attitude").ok);
  const file = path.join("agent", "brain.md");
  assert.match(fs.readFileSync(path.join(dir, file), "utf8"), /## How you like to work[\s\S]*Short and direct/);
  assert.match(brain.promptText(), /How you like to work:\n1\. Short and direct/);
  const tool = require("../lib/agent-tools").TOOLS.find((t) => t.function.name === "remember");
  assert.ok(tool.function.parameters.properties.section.enum.includes("attitude"));
  assert.ok(require("../lib/script-agent").AGENT_RULES.includes("THEIR ATTITUDE"));
});

test("Core page: a fresh page after 6 hours away, and the finished video's Open button", () => {
  const page = fs.readFileSync(path.join(__dirname, "../public/scripts.html"), "utf8");
  assert.match(page, /Date\.now\(\)-last<6\*3600e3\) return;\n  if\(putAway\(\)\)\{ msgs=\[\]; save\(\); setIdeas\(true,true\); \}/);
  assert.match(page, /\.\.\.\(x\.video\?\{video:x\.video\}:\{\}\)/);
  assert.match(page, /m\.video&&!m\.video\.failed/);
});
