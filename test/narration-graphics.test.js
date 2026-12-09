const test = require("node:test");
const assert = require("node:assert");
const g = require("../lib/narration-graphics");

test("narration graphics: only figures the narrator says, in digits, are picked up", () => {
  assert.equal(g.figure("Sales rose 40 percent that spring.").text, "40%");
  assert.equal(g.figure("Sales rose 40 percent that spring.").share, 40);
  assert.equal(g.figure("It cost $2.5 million to build.").text, "$2.5 MILLION");
  assert.equal(g.figure("In 1969 they landed.").text, "1969");
  assert.equal(g.figure("The wall runs 21,196 km.").text, "21,196 KM");
  assert.equal(g.figure("Prices grew 300% overnight.").share, null); // no bar past full
  assert.equal(g.figure("She had 3 cats and one dream."), null);
});

test("narration graphics: timed to the narration, one a scene, never over a title, never past the scene", () => {
  const said = [[{ kind: "narration", text: "In 1969 they landed.", start: 0.06, end: 2 }], [{ kind: "dialogue", text: "I owe $50.", start: 0, end: 2 }],
    [{ kind: "narration", text: "Nearly all of it, about 90%", start: 0.06, end: 3 }], [{ kind: "narration", text: "By 2001 it was gone.", start: 0, end: 2 }]];
  const cards = g.plan({ said, at: [0, 4, 8, 12], seconds: [4, 4, 4, 4], texts: [null, null, null, { style: "title", text: "THE END" }] });
  assert.deepEqual(cards.map((c) => c.scene), [0, 2]);
  assert.ok(cards[1].start > 9.5 && cards[1].end <= 11.9);
  const ass = g.script(cards, 720, 1280);
  assert.match(ass, /\}1969\n/);
  assert.ok(ass.includes("\\fscx90)\\p1"), "the bar fills to the share that was said");
});

const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
const FF = process.env.FFMPEG_PATH || "ffmpeg";
const run = async (args, cwd) => { execFileSync(FF, ["-v", "error", ...args], { cwd }); };
const pixel = (file, t) => execFileSync(FF, ["-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", "crop=200:60:80:98,scale=1:1", "-f", "rawvideo", "-pix_fmt", "gray", "-"])[0];
const cards = [{ text: "70%", share: 70, start: 0.5, end: 1.7 }, { text: "1969", share: null, start: 2.2, end: 3.4 }];
for (const [name, eng] of [["ffmpeg", null], ["hyperframes", g.engine()]]) {
  test(`narration graphics: ${name} draws each card at its own time only`, { skip: name === "hyperframes" && !eng && "HyperFrames or Chrome not here" }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cards-"));
    try {
      await run(["-y", "-f", "lavfi", "-i", "color=white:s=360x640:r=24:d=4", "-f", "lavfi", "-i", "anullsrc=d=4", "-shortest", "in.mp4"], dir);
      // HyperFrames is allowed to fall back to FFmpeg (it hung now and then on Windows); the picture must be right either way
      const used = await g.draw({ cards, W: 360, H: 640, fps: 24, run, dir, input: "in.mp4", output: "out.mp4" }, eng);
      assert.ok(name === "ffmpeg" ? used === "ffmpeg" : ["hyperframes", "ffmpeg"].includes(used));
      if (used !== name) console.log("   (HyperFrames fell back to FFmpeg in this run)");
      const out = path.join(dir, "out.mp4");
      assert.ok(pixel(out, 1.2) < 200 && pixel(out, 2.9) < 200, "cards are on screen");
      assert.ok(pixel(out, 0.2) > 240 && pixel(out, 1.95) > 240 && pixel(out, 3.8) > 240, "and nowhere else");
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
}
