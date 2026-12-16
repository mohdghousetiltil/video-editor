const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const vc = require("../lib/voice-check");

const shots = [{ i: 0, lines: [{ who: "Sam", text: "Come in." }] }, { i: 2, lines: [{ who: "Sam", text: "Sit down." }] }];

test("voice review: reads the verdict, one narrator line per shot, and only known music and ambience", () => {
  const r = vc.parse(JSON.stringify({ stable: false, why: "Sam changes", narration: [{ shot: 1, text: "Sam opens the door." }], music: "chill", ambience: "made-up" }), shots, { moods: ["chill"], ambiences: ["rain"] });
  assert.equal(r.stable, false);
  assert.equal(r.lines[0], "Sam opens the door.");
  assert.equal(r.lines[2], "Sam says: Sit down.");
  assert.deepEqual([r.music, r.ambience], ["chill", null]);
  assert.equal(vc.parse("not json", shots), null);
  assert.equal(vc.parse('{"why":"no verdict"}', shots), null);
});

test("voice review: the speaking shots' sound is joined and sent as one recording", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vc-"));
  try {
    for (const k of [0, 2]) execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=s=64x64:d=1", "-f", "lavfi", "-i", `sine=f=${300 + k * 100}:d=1`, "-shortest", path.join(dir, `raw${k}.mp4`)]);
    let sent = null;
    const r = await vc.check({ shots: shots.map((s) => ({ ...s, file: `raw${s.i}.mp4`, seconds: 1 })), dir, moods: [], ambiences: [],
      run: async (a, cwd) => execFileSync("ffmpeg", ["-v", "error", ...a], { cwd }), read: (f) => fs.readFileSync(path.join(dir, f)),
      ask: async (m) => { sent = m; return '{"stable":true}'; } });
    assert.equal(r.stable, true);
    assert.ok(sent[1].content[1].input_audio.data.length > 1000);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
