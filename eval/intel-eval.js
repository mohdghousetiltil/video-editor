// Offline before-and-after on the fixed dataset: the prompts the app would send without and with the Intelligence Core,
// and the story checks against hand labels. It measures what is in the instructions, NOT how good a video comes out:
// that needs paid generations and the user's ratings. Free and repeatable: node eval/intel-eval.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const shots = require("../lib/shots");
const { createIntelligence, continuity } = require("../lib/intelligence");
const { MOVES_VIEW } = require("../lib/intelligence/prompt-engine");

const data = require("./intel-dataset.json");
const intel = createIntelligence(fs.mkdtempSync(path.join(os.tmpdir(), "vd0-eval-")), { settings: () => ({}) });
const BODY = /Body movement:|weight shifts/i, TIMED = /Timing:/;

function run(withIntel) {
  const m = { actionShots: 0, actionWithTiming: 0, actionWithBodyMovement: 0, carryExpected: 0, carryPresent: 0, quietShotsGivenMovement: 0, quietShots: 0,
    cameraContradictions: 0, linesExpected: 0, linesPreserved: 0, characters: 0, shots: 0 };
  for (const plan of data.plans) {
    plan.shots.forEach((s, i) => {
      // Fixed shot, as the app's default
      const fixed = shots.still({ ...s, lines: s.lines || [] }, s.prompt);
      const smart = withIntel ? intel.prepare({ prompt: fixed.prompt, shot: fixed.shot, model: "eval/model", cameraMode: "locked", seconds: s.seconds, previous: plan.shots.slice(0, i), cast: plan.cast }) : null;
      const out = shots.clipPrompt({ prompt: fixed.prompt, shot: fixed.shot, native: true, notes: smart?.notes });
      m.shots++; m.characters += out.length;
      if (s.kind === "action") { m.actionShots++; if (TIMED.test(out)) m.actionWithTiming++; if (BODY.test(out)) m.actionWithBodyMovement++; }
      else { m.quietShots++; if (TIMED.test(out) || BODY.test(out)) m.quietShotsGivenMovement++; }
      // state from earlier in the scene that this shot's instructions must still carry
      const added = out.slice(out.indexOf("Continuity from"));
      for (const word of s.carry || []) { m.carryExpected++; if (new RegExp(word, "i").test(s.prompt) || (out.includes("Continuity from") && new RegExp(word, "i").test(added))) m.carryPresent++; }
      if (smart && MOVES_VIEW.test(smart.notes)) m.cameraContradictions++;
      for (const l of s.lines || []) { m.linesExpected++; if (out.includes(l.text)) m.linesPreserved++; }
    });
  }
  m.averagePromptLength = Math.round(m.characters / m.shots); delete m.characters;
  return m;
}
function checks() {
  let expected = 0, found = 0, extra = 0;
  const detail = data.plans.map((p) => {
    const got = [...new Set(continuity.check({ characters: p.cast.map((name) => ({ name })), scenes: p.shots }).map((i) => i.kind))];
    expected += p.expect.length; found += p.expect.filter((k) => got.includes(k)).length; extra += got.filter((k) => !p.expect.includes(k)).length;
    return { plan: p.name, expected: p.expect, got };
  });
  return { before: { found: 0, of: expected, falseAlarms: 0 }, after: { found, of: expected, falseAlarms: extra }, detail };
}

const result = { dataset: data.version, before: run(false), after: run(true), storyChecks: checks() };
if (require.main === module) console.log(JSON.stringify(result, null, 2));
module.exports = result;
