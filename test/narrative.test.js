const test = require("node:test");
const assert = require("node:assert");
const nar = require("../lib/narrative");
const orch = require("../lib/orchestrator");

// the old "The Accidental Print" plan: lovely shots, no story
const OLD = { title: "The Accidental Print", beats: [], scenes: [
  { scene: 1, shot: "wide", seconds: 8, prompt: "A man and a woman in a textile workshop; the man bends down near the worktable.", from: "man enters at the door", to: "man bends down" },
  { scene: 1, shot: "wide", seconds: 7, prompt: "A man and a woman in a textile workshop; the man bends down near the worktable.", from: "man bends down", to: "man at the table" },
  { scene: 2, shot: "closeup", seconds: 7, prompt: "The woman smiles and handles cream fabric.", from: "woman smiles", to: "woman holds cloth" },
  { scene: 2, shot: "closeup", seconds: 7, prompt: "The woman smiles and handles cream fabric.", from: "woman smiles", to: "woman holds cloth" },
  { scene: 3, shot: "medium", seconds: 5, prompt: "They hold up printed shirts.", from: "they stand together", to: "they hold shirts" },
] };

test("narrative: a plan with no beats, no incident and a repeated shot is questioned, never rewritten", () => {
  const before = JSON.stringify(OLD);
  const kinds = nar.review(OLD).map((x) => x.kind);
  assert.ok(kinds.includes("beats"), "no beats at all");
  assert.ok(kinds.includes("title"), "the title promises an accident nothing shows");
  assert.ok(kinds.includes("size"), "two close-ups in a row");
  assert.ok(kinds.includes("repeat"), "the same framing and action twice");
  assert.strictEqual(JSON.stringify(OLD), before, "the plan is only read");
});

const BEATS = nar.beats([
  { pu: "hook", ev: "Asha stamps a block onto plain cloth in the workshop", mo: "she must finish ten shirts by evening", ac: "presses the inked block down", ob: "wooden block", in: "they print shirts by hand", em: "calm to rushed" },
  { pu: "incident", ev: "Ravi knocks the inked block onto the cloth, leaving a smeared face-shaped mark", mo: "he reaches past her in a hurry", ac: "his sleeve catches the block", ob: "inked block", in: "an accidental smear on the cloth", em: "rushed to dismayed", ch: [{ it: "cloth", b: "plain cream cloth", a: "cloth with a smeared blue face" }] },
  { pu: "discovery", ev: "Asha lifts the cloth and sees the smear looks like a face", mo: "she wants to see the damage", ac: "holds the cloth up to the light", in: "the accident made a striking print", em: "dismay to delight" },
  { pu: "turn", ev: "They print the same face on a shirt on purpose", mo: "they want to repeat it", ac: "press the block again, on the shirt", in: "the print can be made again", em: "delight to confidence" },
  { pu: "payoff", ev: "They hold up the finished face-print shirts in the doorway", mo: "show the result", ac: "lift two shirts", in: "the accident became their signature print", em: "pride" },
]);
const NEW = { title: "The Accidental Print", beats: BEATS, scenes: [
  { scene: 1, beat: 1, shot: "establishing", seconds: 6, prompt: "Asha presses an inked block onto plain cloth; Ravi hurries in.", from: "Asha at the table", to: "Ravi reaches past her" },
  { scene: 1, beat: 2, shot: "medium", seconds: 5, prompt: "Ravi's sleeve catches the inked block and it drops onto the cloth, smearing a mark.", from: "Ravi reaches past her", to: "the block lies on the cloth" },
  { scene: 1, beat: 3, shot: "insert", seconds: 4, prompt: "Asha lifts the cloth and a smeared face shape shows in the light.", from: "the block lies on the cloth", to: "Asha holds the cloth up" },
  { scene: 2, beat: 4, shot: "wide", seconds: 6, prompt: "They press the block onto a shirt, lift it and smooth the print.", from: "Asha holds the cloth up", to: "a printed shirt on the table" },
  { scene: 2, beat: 5, shot: "two", seconds: 5, prompt: "They hold up two printed shirts and laugh at the doorway.", from: "a printed shirt on the table", to: "both hold shirts" },
] };

test("narrative: a plan with beats, an incident, a discovery and a payoff raises no structural question", () => {
  const issues = nar.review(NEW).filter((x) => ["beats", "incident", "situation", "ending", "motivation", "information", "consequence", "title", "beat"].includes(x.kind));
  assert.deepStrictEqual(issues, []);
});

test("narrative: an ending that is not a payoff, missing motivation and a shot with no beat are flagged", () => {
  const bad = JSON.parse(JSON.stringify(NEW));
  bad.beats[4].purpose = "incident"; bad.beats[1].why = ""; delete bad.scenes[2].beat;
  const kinds = nar.review(bad).map((x) => x.kind);
  assert.ok(kinds.includes("ending") && kinds.includes("motivation") && kinds.includes("beat"));
});

test("narrative: the planner's compact beats are read, an unknown purpose is made safe, and shots point at them", () => {
  const plan = orch.expand({ title: "T", bt: [{ pu: "weird", ev: "x happens" }], sc: [{ sn: 1, b: 1, st: "wide", h: "a", p: "p", s: 5 }] });
  assert.strictEqual(plan.scenes[0].beat, 1);
  const b = nar.beats(plan.beats);
  assert.strictEqual(b[0].purpose, "situation");
  assert.strictEqual(b[0].no, 1);
});

test("narrative: vague or static motion is asked to be written as concrete actions", () => {
  const plan = { title: "x", beats: [], scenes: [
    { scene: 1, shot: "medium", seconds: 7, prompt: "The man moves naturally and looks around the room." },
    { scene: 1, shot: "wide", seconds: 7, prompt: "She stands near the window.", from: "a", to: "b" },
    { scene: 1, shot: "wide", seconds: 7, prompt: "He reaches towards the fabric, presses the inked block onto it, notices the mark and turns to her.", from: "he stands", to: "he turns" },
  ] };
  const m = nar.review(plan).filter((x) => x.area === "motion");
  assert.deepStrictEqual(m.map((x) => x.shot), [1, 2]);
});

const state = require("../lib/story-state");
test("story state: each shot inherits where the last one ended, what changed, what already happened and what comes next", () => {
  const plan = { ...NEW, characters: [{ name: "Asha" }, { name: "Ravi" }] };
  const st = state.track(plan);
  assert.strictEqual(st.length, 5);
  assert.match(st[1].note, /starts exactly where the previous one ended: Ravi reaches past her/i);
  assert.match(st[1].note, /Change: the cloth goes from plain cream cloth to cloth with a smeared blue face/i);
  assert.match(st[2].note, /The cloth now looks like this: cloth with a smeared blue face/i);
  assert.match(st[2].note, /Already shown:.*knocks the inked block/i);
  assert.match(st[3].note, /Next the story shows: they hold up the finished/i);
  assert.ok(st[4].note.length <= 900);
  assert.ok(!/Change:/.test(st[3].note), "the change is shown once");
  assert.deepStrictEqual(state.track({ scenes: [] }), []);
});

const shotsLib = require("../lib/shots");
test("budget coverage never drops the shot that shows the incident, the discovery or the payoff", () => {
  const plan = JSON.parse(JSON.stringify(NEW));
  plan.scenes.push({ scene: 3, shot: "insert", seconds: 4, prompt: "extra detail", title: "extra" });
  plan.scenes.splice(2, 0, { scene: 1, shot: "reaction", seconds: 4, prompt: "extra reaction", title: "extra reaction" });
  shotsLib.trimShots(plan, 12);
  const left = plan.scenes.map((s) => s.beat);
  for (const b of [2, 3, 5]) assert.ok(left.includes(b), "beat " + b + " stays");
  assert.ok(!plan.scenes.some((s) => s.title === "extra reaction"), "the extra angle goes first");
});

test("narrative: a shot that does not show the event of its own beat is flagged", () => {
  const plan = JSON.parse(JSON.stringify(NEW));
  plan.scenes[3].prompt = "A quiet street at dusk with parked bicycles and a sleeping dog under a lamp post, nothing moving at all.";
  assert.ok(nar.review(plan).some((x) => x.kind === "mismatch" && x.shot === 4));
  assert.ok(!nar.review(NEW).some((x) => x.kind === "mismatch"));
});
