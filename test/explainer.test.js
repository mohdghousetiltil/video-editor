// The 2.5D Story Explainer, offline: planning, sources, identities, shot and motion plans, captions, the timeline, the
// real ffmpeg stitch (fake voices, made-up clips), the routes against a fake provider, and Intelligence. No paid call
// and no real video model: what the pictures and clips look like can only be judged from real generations.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync, execFileSync } = require("child_process");
const ex = require("../lib/formats/explainer");
const edit = require("../lib/formats/explainer-edit");
const audio = require("../lib/formats/explainer-sound");
const gfx = require("../lib/formats/explainer-graphics");
const stitch = require("../lib/stitch");
const { createIntelligence } = require("../lib/intelligence");

const FF = "ffmpeg";
let hasFF = true; try { execFileSync(FF, ["-version"], { stdio: "ignore" }); } catch { hasFF = false; }
const skip = !hasFF && "ffmpeg not installed";
const temp = async (fn) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "xp-")); try { await fn(d); } finally { fs.rmSync(d, { recursive: true, force: true }); } };
const EFFECTS = ["whoosh", "metal-clang", "door-slam"], MOODS = ["suspense", "cinematic"];

const SCRIPT = "A lump of rusty bronze sat in a museum, and nobody cared. Inside it were gears finer than anything expected from its age. " +
  "Divers had pulled it from a shipwreck near a small Greek island. Slowly, researchers began to read the teeth, one by one. " +
  "The machine could follow the Moon across the sky. So that forgotten lump was a model of the heavens.";
const raw = () => ({
  cast: [{ id: "c1", name: "Mira", head: "bean-shaped", clothes: "teal coat", expressions: ["curious"] }],
  worlds: [{ id: "w1", name: "Museum store", look: "old shelves" }, { id: "w2", name: "Sea bed", look: "a wreck" }],
  hero: { name: "Bronze mechanism", material: "corroded bronze", angles: ["front"] },
  music: "suspense",
  shots: [
    { p: [1], take: "a", world: "w1", cast: ["c1"], hero: true, framing: "wide", move: "static", t: [[0, 1, "Mira walks to the shelf"], [1, 2, "she lifts the lid"]], acting: { intent: "she suspects nothing", start: "bored", action: "lifts the lid", end: "puzzled", hold: 0.4 } },
    { p: [2], take: "a", world: "w1", cast: ["c1"], hero: true, framing: "closeup", focus: "bottom", move: "push-in", why: "reveal the gears", t: [[0.4, 0.8, "the lid drops and hits the table"]], fx: { name: "metal-clang", at: 0.6, event: "the lid hits the table" }, stress: "gears" },
    { p: [3, 4], take: "b", world: "w2", framing: "medium", move: "pan-left" }, // a move with no reason
    { p: [5], take: "c", world: "w1", cast: ["c1"], framing: "closeup", move: "static", fx: { name: "whoosh", at: 0, event: "on the cut" } },
  ],
});
const makePlan = (opts = {}) => ex.validatePlan(raw(), { script: SCRIPT, seconds: 22, opts: ex.options(opts), effects: EFFECTS, moods: MOODS });

test("format defaults and word targets; explicit choices are kept", () => {
  const d = ex.options({});
  assert.deepEqual([d.seconds, d.width, d.height, d.fps, d.aspect], [65, 1080, 1920, 30, "9:16"]);
  const t = ex.wordTarget(65);
  assert.ok(t.min >= 145 && t.min <= 155 && t.max >= 168 && t.max <= 172, JSON.stringify(t));
  const own = ex.options({ seconds: 40, height: 1280, fps: 24, shotsPerClip: 1, captions: "short" });
  assert.deepEqual([own.seconds, own.width, own.height, own.fps, own.shotsPerClip, own.captions], [40, 720, 1280, 24, 1, "short"]);
});

test("sources: nothing is called verified, and a URL the search did not return is dropped", () => {
  const claims = [{ claim: "Found in a wreck", url: "https://real.example/page", note: "n" }, { claim: "Made up link", url: "https://invented.example/x", where: "an encyclopedia" }];
  const none = ex.sourceRecords(claims);
  assert.deepEqual(none.map((c) => [c.url, c.status]), [["", "needs-checking"], ["", "needs-checking"]]);
  const some = ex.sourceRecords(claims, [{ url: "https://real.example/page", title: "Real page", content: "what it says" }]);
  assert.deepEqual(some.map((c) => c.status), ["found", "needs-checking"]);
  assert.equal(some[0].support, "what it says"); assert.equal(some[1].url, "");
  assert.equal(ex.sourceSummary(some).ready, false);
  assert.match(ex.scriptPrompt({ idea: "x", seconds: 65, research: false }).system, /Never write a URL/);
});

test("the narration is preserved exactly, whatever the planner answers", () => {
  const ph = ex.phrases(SCRIPT);
  assert.equal(ph.map((p) => p.text).join(" "), SCRIPT);
  for (const bad of [raw(), { shots: [] }, { shots: [{ p: [3] }, { p: [1] }, { p: [99] }] }, {}]) {
    const plan = ex.validatePlan(bad, { script: SCRIPT, seconds: 22, effects: EFFECTS, moods: MOODS });
    assert.equal(plan.shots.map((s) => s.narration).filter(Boolean).join(" "), SCRIPT);
  }
});

test("shot plan: clips, durations, motivated camera, physical sounds, timed motion, continuity", () => {
  const plan = makePlan();
  assert.equal(plan.takes[0].shots.length, 2, "same world, closer framing: one generated clip");
  assert.ok(plan.takes.every((t) => t.seconds <= ex.LIMITS.clip + 0.01 || t.shots.length === 1));
  assert.ok(plan.shots.every((s) => s.seconds >= 1.5));
  assert.equal(plan.shots[2].move, "static", "a camera move without a reason is not made");
  assert.equal(plan.shots[1].fx.name, "metal-clang");
  assert.equal(plan.shots[3].fx, null, "no whoosh on a cut");
  const t = plan.shots[0].timeline;
  assert.ok(t.length === 2 && t[1].to <= plan.shots[0].seconds && t[0].to <= t[1].from + 0.001);
  assert.ok(ex.motionTimeline([], { intent: "", action: "reaches", reaction: "smiles", hold: 0.4 }, 2).length === 2, "built from the acting notes");
  assert.equal(makePlan({ shotsPerClip: 1 }).takes.length, makePlan().shots.length);
  const scenes = ex.toScenes(plan);
  assert.equal(scenes.map((s) => s.narration).filter(Boolean).join(" "), SCRIPT);
  assert.match(scenes[0].prompt, /Timed action: 0-1 s: Mira walks[\s\S]*completely still|completely still/);
  assert.ok(scenes.every((s) => s.prompt.length <= 1900 && s.takeId && !s.sfx.length && !s.continues));
});

test("identities travel with every clip: references, character, location and hero object", () => {
  const plan = makePlan();
  plan.cast[0].reference = "a".repeat(16); plan.worlds[0].reference = "b".repeat(16); plan.hero.reference = "c".repeat(16);
  const clean = ex.sanitizePlan(JSON.parse(JSON.stringify(plan)));
  const [first, , third] = clean.takes;
  assert.deepEqual(ex.takeReferences(clean, first).map((r) => r.id[0]), ["b", "a", "c"]);
  assert.deepEqual(ex.takeReferences(clean, third).map((r) => r.id[0]), ["b", "a"], "the same character and room later in the episode");
  const frame = ex.framePrompt(clean, first.id);
  assert.match(frame, /Image 2 is the character Mira/); assert.match(frame, /flat 2D/); assert.match(frame, /Bronze mechanism/);
  assert.match(ex.videoPrompt(clean, first.id), /Bronze mechanism keeps exactly/);
  const d = ex.formatData(clean, first.id, "ancient invention");
  assert.deepEqual([d.shotType, d.environmentRef[0], d.heroRef[0], d.characterRefs.length], ["wide", "b", "c", 1]);
});

test("captions: whole phrases on measured pauses; short captions say their timing is estimated", () => {
  const shots = [{ narration: "A lump of rusty bronze, and nobody cared.", stress: "nobody", seconds: 3, action: [] }, { narration: "Inside it were gears.", seconds: 2, action: [] }];
  const times = edit.cuts(shots, 5, [0.06, 4.8], [3.1]);
  assert.ok(Math.abs(times[0].end - 3.1) < 0.001, "the cut sits on the pause in the voice");
  assert.equal(times[1].end, 5);
  const whole = edit.captions(shots, times, [0.06, 4.8], [3.1]);
  assert.equal(whole.map((c) => c.text).join(" ").replace(/[.,]/g, ""), shots.map((s) => s.narration).join(" ").replace(/[.,]/g, ""));
  assert.ok(whole.every((c, i) => c.end > c.start && (!i || c.start >= whole[i - 1].end - 0.001) && c.timing !== "estimated"));
  const short = edit.captions(shots, times, [0.06, 4.8], [3.1], "short");
  assert.ok(short.every((c) => c.text.split(" ").length <= 2 && c.timing === "estimated"));
  assert.equal(short.filter((c) => c.accent).length, 1, "only the stressed word is highlighted");
  assert.deepEqual(edit.captions(shots, times, null), []);
  assert.deepEqual(edit.shareWords(shots, "One two three four five six").map((s) => s.narration).join(" "), "One two three four five six", "edited narration is shared out, never lost");
});

test("pace: a scene follows its voice, keeps the planned action, and is only stretched for a long line", () => {
  const shots = [{ seconds: 3, narration: "x", action: [{ from: 0, to: 2.5, what: "reach" }] }];
  const fitScene = require("../routes/story").fitScene;
  assert.ok(Math.abs(edit.fit(shots, 4, 1.5, { fitScene }).D - 2.7) < 0.01, "the action is not cut off");
  assert.ok(Math.abs(edit.fit(shots, 4, 3.2, { fitScene }).D - 3.38) < 0.01);
  const long = edit.fit(shots, 4, 6, { fitScene });
  assert.ok(long.tempo > 1 && long.D >= 6 / long.tempo, 'the whole line is still heard');
});

// ---------------- sound restraint ----------------
const shotWith = (what) => ({ idea: "", action: [{ from: 0, to: 1, what }] });

test("sound effects are minimal by default: nothing for cuts, camera moves, decoration or unseen events", () => {
  assert.equal(ex.options({}).sound, "quiet");
  assert.match(ex.planPrompt({ script: SCRIPT, seconds: 22, opts: ex.options({}), effects: ["whoosh", "metal-clang", "clock-tick"], moods: MOODS }).system, /quiet documentary[\s\S]*Names: metal-clang\./);
  const no = (fx, event, what) => assert.equal(audio.vet({ name: fx, event }, shotWith(what || event)).use, false, `${fx}: ${event}`);
  no("whoosh", "the scene changes");
  no("metal-clang", "the camera pushes in as metal falls");
  no("glass-shatter", "none", "a glass cover is lifted");
  no("glass-shatter", "a glass cover is lifted");
  no("clock-tick", "a visible gear tooth clicks into engagement");
  no("ding", "the pointer clicks into position");
  no("water-pour", "sand and silt slide off the object");
  no("metal-clang", "a bronze plate falls to the floor", "Mira smiles at the shelf");
  const yes = audio.vet({ name: "metal-clang", event: "the bronze plate falls to the floor" }, shotWith("the plate slips and falls"));
  assert.deepEqual([yes.use, yes.linked, yes.essential], [true, true, true]);
  assert.equal(audio.vet({ name: "clock-tick", event: "the gear turns" }, shotWith("the gear turns"), "rich").use, true, "asked for: allowed");
  assert.equal(audio.vet({ name: "metal-clang", event: "the plate falls" }, shotWith("the plate falls"), "nofx").use, false);
  assert.equal(audio.wantsRich("a sound-rich film about clocks"), true); assert.equal(audio.wantsRich("the sound of a shipwreck"), false);
});

test("the sound plan: narration leads, one bed, optional ambience, a thinned list of effects, user choices respected", () => {
  const fx = (shot, name, event, t) => ({ shot, fx: name, event, t, frame: Math.round(t * 30) });
  const shot = (id, what) => ({ id, idea: "", action: [{ from: 0, to: 1, what }] });
  const takes = [[shot("a", "the plate falls"), shot("b", "the jar falls and shatters"), shot("c", "she sets the cup down on the table"), shot("d", "the chest falls")]];
  const tl = { duration: 20, narration: [{ shot: "a", text: "words", start: 0, end: 20 }], shots: [{ id: "a", world: "w1", start: 0, end: 20 }],
    sounds: [fx("a", "metal-clang", "the plate falls", 2), fx("b", "glass-shatter", "the jar shatters", 3), fx("c", "thud", "she sets the cup down", 9), fx("d", "thud", "the chest falls", 14)] };
  const spec = { takes, sound: "quiet", music: "cinematic", category: "ancient invention", chosen: {}, worlds: [{ id: "w1", text: "A museum study room" }] };
  const d = audio.design({ spec, tl, speech: [[0, 19]] });
  assert.deepEqual(audio.used(d).map((e) => e.shot), ["a", "d"], "too close, optional-over-speech and the cap thin the list");
  assert.ok(d.events.filter((e) => e.type === "sfx").every((e) => e.why && typeof e.essential === "boolean" && typeof e.overlapsNarration === "boolean" && e.action));
  assert.deepEqual([d.music.kind, d.ambience.kind], ["documentary", "room"]);
  assert.equal(audio.ambienceFor([{ world: "w1", start: 0, end: 5 }, { world: "w2", start: 5, end: 10 }], [{ id: "w1", text: "museum" }, { id: "w2", text: "sea bed" }]), "none", "mixed places: no ambience");
  assert.equal(audio.design({ spec: { ...spec, music: "none" }, tl: { ...tl, sounds: [] } }).events.filter((e) => e.type === "music" || e.type === "sfx").length, 0, "no music and no effects is a valid film");
  const voice = audio.design({ spec: { ...spec, sound: "voice" }, tl });
  assert.deepEqual([voice.music.kind, voice.ambience.kind, audio.used(voice).length], ["none", "none", 0]);
  const own = audio.design({ spec: { ...spec, chosen: { music: "lofi", ambience: "drone", sfx: false } }, tl });
  assert.deepEqual([own.music.kind, own.ambience.kind, audio.used(own).length], ["lofi", "drone", 0]);
  assert.equal(audio.used(audio.design({ spec: { ...spec, sound: "rich" }, tl, speech: [[0, 19]] })).length, 4);
  assert.deepEqual(["suspense", "chill", "epic", "cinematic"].map((m) => audio.bedFor(m, "engineering")), ["mystery", "reflective", "action", "curious"]);
  assert.ok(Object.values(audio.BEDS).every((b) => !/random/.test(b.expr)), "no noise bursts or ticking in a bed");
  assert.deepEqual(audio.check({ ...d, levels: {} }, 20), []);
  const loud = audio.check({ ...audio.design({ spec: { ...spec, sound: "rich" }, tl }), levels: { musicUnderVoice: 4, peak: -0.4, lastMoment: -10 } }, 20).map((w) => w.text).join(" ");
  assert.match(loud, /busy[\s\S]*music is close[\s\S]*clip[\s\S]*ends abruptly/);
});

test("pictures progress: repeated compositions are reframed, moves don't repeat, people stay grounded", () => {
  const same = { world: "w1", cast: ["c1"], hero: true, framing: "medium", move: "push-in", why: "look" };
  const plan = ex.validatePlan({ ...raw(), shots: [{ ...same, p: [1], take: "a" }, { ...same, p: [2], take: "a" }, { ...same, p: [3, 4], take: "b", move: "pull-out" }, { ...same, p: [5], take: "c" }] },
    { script: SCRIPT, seconds: 22, effects: EFFECTS, moods: MOODS });
  const s = plan.shots;
  assert.ok(s.every((x, i) => !i || x.framing !== s[i - 1].framing), s.map((x) => x.framing).join());
  assert.ok(ex.FRAMINGS[s[1].framing].size >= ex.FRAMINGS[s[0].framing].size, "inside one clip only a closer framing");
  assert.ok(s.every((x, i) => !i || x.move === "static" || s[i - 1].move === "static"), "no zoom after zoom");
  assert.ok(plan.notes.some((n) => /framing was changed/.test(n)) && plan.notes.some((n) => /stay still/.test(n)));
  const frame = ex.framePrompt(plan, plan.takes[0].id);
  assert.match(frame, /Mira appears once/); assert.match(frame, /contact shadow/); assert.match(frame, /same size relative to the Bronze mechanism/); assert.match(frame, /captions go there/);
  assert.match(ex.videoPrompt(plan, plan.takes[0].id), /nothing floats or slides/);
  assert.match(ex.framePrompt(ex.validatePlan({ ...raw(), cast: [{ id: "c1", name: "Mira", hair: "short black bob" }] }, { script: SCRIPT, seconds: 22 }), "tk01"), /hair: short black bob/);
});

test("captions are short pieces with one highlighted word a clip, in one place", () => {
  const line = "The Antikythera mechanism, recovered from a wreck near Greece, is a device from around one hundred BCE.";
  const shots = [{ narration: line, stress: "wreck", seconds: 7, action: [] }];
  const caps = edit.captions(shots, [{ start: 0, end: 7 }], [0.05, 6.9]);
  assert.ok(caps.every((c) => c.text.split(" ").length <= 6 && c.text.length <= 36), caps.map((c) => c.text).join(" | "));
  assert.ok(caps.every((c) => !/ (a|the|of|from)$/i.test(c.text)), caps.map((c) => c.text).join(" | "));
  assert.equal(caps.map((c) => c.text).join(" ").replace(/[.,]/g, ""), line.replace(/[.,]/g, ""));
  assert.equal(caps.filter((c) => c.accent).length, 1);
  const twice = edit.read({ takes: [1, 2, 3].map((n) => ({ shots: [{ narration: "gears turn", stress: "gears" }] })) }, 3);
  assert.deepEqual(twice.takes.map((t) => t[0].stress), ["gears", "", "gears"], "never on two clips running");
  assert.deepEqual(edit.pieces("recovered from a wreck near Greece", 3), ["recovered from a wreck", "near Greece"]);
  const ev = gfx.captionEvents(caps, 1080, 1920, edit.wrap);
  assert.equal(ev.filter((e) => e.includes("&H4AD5FF&")).length, 1, "one word is coloured, not whole captions");
  const spots = ev.map((e) => e.match(/\\an2\\move\((\d+),(\d+),(\d+),(\d+),0,140\)/));
  assert.ok(spots.every((m) => m && +m[3] === 540 && +m[4] > 1200 && +m[4] <= 1536), "centred, in the lower safe area, sliding into place");
  const w = edit.warnings({ shots: [{ id: "sh1", start: 0, end: 2, world: "w1", framing: "extreme", cast: ["c1"], hero: false, focus: "center" }, { id: "sh2", start: 2, end: 4, world: "w1", framing: "extreme", cast: ["c1"], hero: false, focus: "center" }], captions: [{ start: 0.1, end: 1 }] },
    { cast: [{ id: "c1", name: "Mira", approved: false }] });
  assert.deepEqual([...new Set(w.map((x) => x.area))], ["composition", "continuity", "captions"]);
});

// ---------------- animated graphics ----------------
const LINE = "Inside it were gears finer than anything expected from its age.";
const gshot = (more = {}) => ({ id: "sh01", narration: LINE, seconds: 4, framing: "medium", focus: "center", move: "static", marks: [], ...more });
const GEARS = { type: "circle", on: "gears", target: "the gear train", label: "Gears" };

test("graphics are planned from the narration: a spoken word, a named target, no invented numbers, no places guessed", () => {
  const withMarks = (dir) => {
    const r = raw();
    r.shots[0].marks = [{ type: "title", on: "rusty bronze", label: "A forgotten lump" }, { type: "arrow", on: "museum", label: "x" }];
    r.shots[2].marks = [{ ...GEARS, x: 0.5, y: 0.5 }, { type: "circle", on: "dinosaur", target: "t" }, { type: "count", on: "gears", value: 37, label: "gears" }];
    return ex.validatePlan(r, { script: SCRIPT, seconds: 22, opts: ex.options({ direction: dir }), effects: EFFECTS, moods: MOODS });
  };
  const plan = withMarks("educational"), marks = plan.shots.flatMap((s) => s.marks);
  assert.deepEqual(marks.map((m) => m.type), ["title", "circle"], "no target, unspoken word or unspoken number: left out");
  assert.ok(marks.every((m) => m.x === null && m.y === null), "the planner has not seen the picture");
  assert.ok(plan.notes.some((n) => /graphic/.test(n)));
  assert.ok(withMarks("cinematic").shots.flatMap((s) => s.marks).length <= marks.length);
  assert.deepEqual(["cinematic", "balanced", "educational"].map((d) => withMarks(d).takes.length), [plan.takes.length, plan.takes.length, plan.takes.length], "direction never changes the clips to pay for");
  assert.equal(ex.options({}).direction, "balanced"); assert.equal(ex.options({ direction: "wild" }).direction, "balanced");
  assert.match(ex.planPrompt({ script: SCRIPT, seconds: 22, opts: ex.options({ direction: "educational" }), effects: EFFECTS, moods: MOODS }).system, /Explain actively[\s\S]*never changes how many shots/);
  const kept = ex.sanitizePlan(JSON.parse(JSON.stringify(plan)));
  assert.deepEqual(kept.shots.flatMap((s) => s.marks.map((m) => m.type)), ["title", "circle"]);
  assert.deepEqual(gfx.suggest({ id: "s", narration: "It was made around 100 BCE.", hero: true }, null).map((m) => [m.type, m.label]), [["title", "100 BCE"]]);
  assert.deepEqual(gfx.suggest({ id: "s", narration: "The mechanism still turns.", hero: true }, { name: "Antikythera mechanism" }).map((m) => m.type), ["label"]);
  assert.deepEqual(gfx.suggest({ id: "s", narration: "Nobody cared." }, null), []);
});

test("gestures need something to point at, and the background is asked to live", () => {
  const r = raw();
  r.shots[0].gesture = { kind: "point", target: "bronze lump" }; r.shots[1].gesture = { kind: "point", target: "" }; r.shots[0].moves = ["dust drifting", "a lamp flickering", "a third thing"];
  const plan = ex.validatePlan(r, { script: SCRIPT, seconds: 22, effects: EFFECTS, moods: MOODS });
  assert.deepEqual([plan.shots[0].gesture.kind, plan.shots[1].gesture, plan.shots[0].moves.length], ["point", null, 2]);
  assert.ok(plan.shots.every((s) => s.moves.length >= 1));
  assert.match(plan.shots[2].moves.join(), /particles|light rays/, "a sea bed moves like water");
  const video = ex.videoPrompt(plan, "tk01");
  assert.match(video, /points with one arm extended straight at the bronze lump/); assert.match(video, /background is alive[\s\S]*dust drifting/);
  assert.match(ex.framePrompt(plan, "tk01"), /finger leads[\s\S]*foreground element/);
  assert.ok(plan.takes.every((t) => ex.videoPrompt(plan, t.id).length < 1900), "nothing is cut off the end");
});

test("graphics appear on their word, leave before the next idea, and only point where they were placed", () => {
  const times = [{ start: 0, end: 4 }], caps = [{ text: "Inside it were gears", start: 0.1, end: 1.6 }, { text: "finer than anything expected", start: 1.6, end: 3 }];
  const run = (mark, more) => gfx.schedule([gshot({ marks: [gfx.mark(mark)], ...more })], times, caps, [0.1, 3.8])[0];
  const waiting = run(GEARS);
  assert.equal(waiting.status, "needs placing");
  assert.ok(waiting.spoken > 0.9 && waiting.spoken < 1.6 && waiting.start <= waiting.spoken && waiting.end <= 3.96, JSON.stringify(waiting));
  assert.match(waiting.timing, /estimated/);
  assert.equal(run({ ...GEARS, x: 0.5, y: 0.5 }).status, "drawn");

  const tight = gfx.schedule([gshot({ framing: "wide", seconds: 2, narration: "A wide view." }), gshot({ framing: "closeup", marks: [gfx.mark({ ...GEARS, x: 0.05, y: 0.5 })] })], [{ start: 0, end: 2 }, { start: 2, end: 4 }], [], [0, 4])[0];
  assert.equal(tight.status, "outside this framing");
  assert.equal(run({ ...GEARS, on: "volcano" }).status, "its word is no longer said");
  assert.equal(run({ type: "title", on: "gears", label: "Fine gears" }).status, "drawn", "a title points at nothing");
  assert.equal(gfx.mark({ type: "measure", x: 0.1, y: 0.1 }) && gfx.placed(gfx.mark({ type: "measure", x: 0.1, y: 0.1 })), false, "two places for a line");
  // the camera of the edit carries the place with it
  const c = gfx.camera({ framing: "medium", focus: "center", move: "push-in" }, { framing: "medium" }, 1), [u, v] = gfx.onScreen(0.5, 0.5, c);
  assert.ok(Math.abs(u - 0.5) < 1e-9 && Math.abs(v - 0.5) < 1e-9);
  assert.ok(gfx.onScreen(0.7, 0.5, c)[0] > 0.72);
});

test("every graphic type draws, keeps its text on screen and above the captions, and follows its object", () => {
  const P = { x: 0.5, y: 0.45, x2: 0.8, y2: 0.35, target: "t", on: "gears" };
  const marks = Object.keys(gfx.TYPES).map((type, i) => gfx.mark({ ...P, type, label: type === "compare" ? "one|two" : "A label", value: 30, items: ["one", "two"] }, i));
  assert.ok(marks.every(Boolean));
  for (const m of marks) {
    const shots = [gshot({ marks: [m] })], times = [{ start: 0, end: 4 }];
    const d = gfx.graphicEvents(shots, times, gfx.schedule(shots, times, [], [0, 4]), 1080, 1920, 30);
    assert.ok(d.events.length > 0 && d.events.every((e) => /^Dialogue: \d+,0:00:\d\d\.\d\d,/.test(e) && !/NaN|undefined/.test(e)), m.type + " " + d.events[0]);
    assert.ok(d.boxes.every((b) => b.left >= 0 && b.right <= 1 && b.top >= 0 && b.bottom <= 0.66), m.type + " " + JSON.stringify(d.boxes));
  }
  assert.match(gfx.script(1080, 1920, []), /Style: Base,Anton/);
  assert.equal(gfx.mark({ type: "title", label: "{\\pos(0,0)}x", on: "gears" }).label, "pos(0,0)x", "text cannot carry drawing commands");
  // a textured square that drifts right, then vanishes
  const frame = (dx, there = true) => { const f = new Uint8Array(270 * 480).fill(60); if (there) for (let y = 220; y < 260; y++) for (let x = 115; x < 155; x++) f[y * 270 + x + dx] = ((x * 37 + y * 91) % 200) + 30; return f; };
  const moving = gfx.follow([0, 3, 6, 9, 12, 15].map((d) => frame(d)), 135 / 270, 240 / 480, 0);
  assert.ok(Math.abs(gfx.offsetAt(moving.path, 0.4)[0] * 270 - 12) < 2, JSON.stringify(moving.path));
  assert.equal(moving.lost, null);
  assert.ok(gfx.follow([frame(0), frame(0), frame(0, false), frame(0, false)], 0.5, 0.5, 0).lost !== null);
});

test("graphics never add sound, and their warnings only explain", () => {
  const tl = { duration: 10, narration: [], shots: [{ id: "sh01", world: "w1", start: 0, end: 10 }], sounds: [], graphics: [{ shot: "sh01", type: "arrow", status: "drawn", start: 1, end: 3 }] };
  const d = audio.design({ spec: { takes: [[gshot({ marks: [gfx.mark(GEARS)] })]], sound: "rich", chosen: {} }, tl });
  assert.equal(d.events.filter((e) => e.type === "sfx").length, 0, "an arrow appearing is not a sound");
  const w = gfx.check({ captions: [{ start: 0, end: 9 }], graphics: [{ shot: "a", type: "label", status: "needs placing", start: 1, end: 2 }, { shot: "a", type: "circle", status: "drawn", start: 1, end: 3, lost: true, modelCamera: true }],
    boxes: [{ shot: "a", type: "label", start: 1, end: 2, left: 0.1, right: 0.5, top: 0.6, bottom: 0.68 }, { shot: "a", type: "circle", start: 1, end: 2, left: 0.2, right: 0.4, top: 0.62, bottom: 0.66 }],
    motion: [{ clip: 1, share: 0.001, start: 0, end: 4 }, { clip: 2, share: 0.2, start: 4, end: 8 }] }).map((x) => x.text).join(" | ");
  assert.match(w, /no place on the picture[\s\S]*followed[\s\S]*camera the video model moves[\s\S]*caption area[\s\S]*overlap[\s\S]*clip 1 hardly moves/);
  assert.doesNotMatch(w, /clip 2/);
});

// ---------------- directing: entrances, scale, places, the ending ----------------
test("a character walks in along the floor, stays where they were, and never drops in from above", () => {
  const r = raw();
  r.shots = [
    { p: [1], take: "a", world: "w1", cast: ["c1"], framing: "wide", move: "static", positions: "left of the table, beside the lamp" },
    { p: [2], take: "b", world: "w1", cast: ["c1"], framing: "medium", move: "static" },
    { p: [3, 4], take: "c", world: "w2", cast: ["c1"], framing: "full", move: "static" },
    { p: [5], take: "d", world: "w2", cast: ["c1"], framing: "closeup", move: "static", link: "she walks down the steps" },
  ];
  const plan = ex.validatePlan(r, { script: SCRIPT, seconds: 22, effects: EFFECTS, moods: MOODS });
  const firsts = plan.takes.map((t) => t.shots[0].entry && t.shots[0].entry.kind);
  assert.equal(firsts[0], "walk-in"); assert.equal(plan.takes[0].shots[0].entry.side, "left");
  assert.equal(firsts[1], "continues", "already there from the shot before");
  assert.equal(firsts[2], "walk-in", "new place: she arrives walking, from the other side"); assert.equal(plan.takes[2].shots[0].entry.side, "right");
  assert.ok(plan.notes.some((n) => /no stated way of getting there/.test(n)), "the change of place without a link is said");
  const frame = ex.framePrompt(plan, plan.takes[0].id), video = ex.videoPrompt(plan, plan.takes[0].id), again = ex.videoPrompt(plan, plan.takes[1].id);
  assert.match(frame, /stands on the floor close to the left edge[\s\S]*feet on the ground/); assert.match(frame, /nobody in the sky/);
  assert.match(video, /walks calmly in along the floor from the left edge/); assert.match(video, /never jump, fly, fall in or appear suddenly/);
  assert.match(again, /already in place from the previous shot: nobody appears, drops in or jumps/); assert.match(ex.framePrompt(plan, plan.takes[1].id), /exactly where they were in the previous shot \(.*lamp\)/);
  for (const t of plan.takes) assert.match(ex.videoPrompt(plan, t.id).slice(-420), /Avoid: .*dropping in from above, flying, floating, jumping, teleporting/, "the avoid list is never cut off");
  assert.match(ex.planPrompt({ script: SCRIPT, seconds: 22, opts: ex.options({}), effects: EFFECTS, moods: MOODS }).system, /never dropping in from above[\s\S]*PLACES[\s\S]*ENDING/);
  const kept = ex.sanitizePlan(JSON.parse(JSON.stringify(plan)));
  assert.deepEqual(kept.takes.map((t) => t.shots[0].entry.kind), firsts, "a plan sent back from the page keeps its entrances");
  assert.equal(kept.takes[3].shots[0].link, "she walks down the steps");
});

test("one person keeps one size, a place is not shown from the same side twice, and the ending is the payoff", () => {
  const r = raw();
  r.shots = [
    { p: [1], take: "a", world: "w1", cast: ["c1"], framing: "wide", move: "static", focus: "left" },
    { p: [2], take: "b", world: "w1", cast: ["c1"], framing: "extreme", move: "static", focus: "left" },
    { p: [3], take: "c", world: "w1", cast: ["c1"], framing: "medium", move: "static", focus: "center" },
    { p: [4], take: "d", world: "w1", cast: ["c1"], framing: "medium", move: "static", focus: "center" },
    { p: [5], take: "e", world: "w1", cast: ["c1"], framing: "closeup", move: "static" },
  ];
  const plan = ex.validatePlan(r, { script: SCRIPT, seconds: 22, effects: EFFECTS, moods: MOODS }), s = plan.shots;
  for (let i = 1; i < s.length; i++) {
    const a = ex.FRAMINGS[s[i - 1].framing].size, b = ex.FRAMINGS[s[i].framing].size;
    assert.ok(Math.max(a / b, b / a) <= 1.61, `${s[i - 1].framing} to ${s[i].framing}`);
  }
  assert.ok(s.every((x, i) => !i || !(x.framing === s[i - 1].framing && x.focus === s[i - 1].focus && x.world === s[i - 1].world)), "never the same framing and side twice running");
  assert.equal(s[s.length - 1].purpose, "significance"); assert.equal(s[s.length - 1].hero, true, "the hero object is the last thing seen");
  assert.ok(plan.notes.some((n) => /jumped too far in size/.test(n)));
  assert.match(ex.framePrompt(plan, plan.takes[0].id), /Scale: a standing person is about a fifth of the picture height/);
  assert.match(ex.framePrompt(plan, plan.takes[0].id), /same key light[\s\S]*rim light[\s\S]*flat 2D/);
});

// ---------------- diagrams and captions ----------------
test("diagrams: planned only for what is said, gears mesh and turn, the panel stays in the picture, none makes a sound", () => {
  assert.equal(gfx.mark({ type: "gears", items: ["Sun"], on: "gears" }), null, "one gear is not a train");
  assert.equal(gfx.mark({ type: "orbit", items: ["Sun", "Earth", "Moon", "Mars"], on: "x" }).items.length, 3);
  assert.deepEqual(gfx.DIAGRAMS.sort(), ["gears", "orbit", "timeline"]);
  const shots = [{ id: "sh01", narration: "The Sun and the Moon moved through interlocking gears.", marks: [] }, { id: "sh02", narration: "Nothing else.", marks: [] }];
  const raws = [[{ type: "gears", on: "interlocking", items: ["Sun", "Moon"] }, { type: "orbit", on: "moved", items: ["Dragon", "Unicorn"] }], [{ type: "timeline", on: "Nothing", items: ["Sun", "Moon"] }]];
  gfx.planMarks(raws, shots, "educational");
  assert.deepEqual(shots.map((s) => s.marks.map((m) => m.type)), [["gears"], []], "a diagram of things the line never names is left out");
  const m = shots[0].marks[0], g = { mark: m, type: "gears", status: "drawn", start: 0, end: 3 };
  const frameAt = (age) => gfx.graphicEvents([{ ...shots[0], seconds: 3, framing: "medium", focus: "center", move: "static" }], [{ start: 0, end: 3 }], [{ ...g, k: 0, shot: "sh01" }], 1080, 1920, 30).events;
  const ev = frameAt();
  assert.ok(ev.length > 40 && ev.every((e) => !/NaN|undefined/.test(e)), "a new picture for most frames: it turns");
  assert.notEqual(ev.find((e) => /^Dialogue: 3,0:00:01\.00/.test(e)), ev.find((e) => /^Dialogue: 3,0:00:02\.00/.test(e)), "the gear shape differs a second later");
  const d = gfx.graphicEvents([{ ...shots[0], framing: "medium", focus: "center", move: "static" }], [{ start: 0, end: 3 }], [{ ...g, k: 0, shot: "sh01", mark: { ...m, x: 0.99, y: 0.99 } }], 1080, 1920, 30);
  assert.ok(d.boxes.every((b) => b.left >= 0.04 && b.right <= 0.96 && b.bottom <= 0.62), "a panel moved to the corner is kept inside the picture: " + JSON.stringify(d.boxes));
  assert.equal(audio.design({ spec: { takes: [[{ ...shots[0], marks: [m] }]], sound: "rich", chosen: {} }, tl: { duration: 5, narration: [], shots: [{ id: "sh01", world: "w1", start: 0, end: 5 }], sounds: [], graphics: [g] } }).events.filter((e) => e.type === "sfx").length, 0);
  assert.match(gfx.check({ captions: [], graphics: [{ shot: "a", type: "gears", status: "drawn", start: 1, end: 2.2 }], boxes: [], motion: [] }).map((x) => x.text).join(), /Gears turning together[\s\S]*short/);
});

test("captions: one soft shade under every scene keeps one place and one look whatever the picture holds", () => {
  const s = gfx.scrimEvents(1080, 1920, 0, 5);
  assert.equal(s.length, 16);
  const alpha = s.map((e) => parseInt(e.match(/\\1a&H([0-9A-F]{2})&/)[1], 16));
  assert.ok(alpha.every((a, i) => !i || a <= alpha[i - 1]), "darker towards the bottom (lower alpha value = more opaque)");
  const ys = s.map((e) => +e.match(/m 0 (\d+) l/)[1]);
  assert.ok(ys[0] >= 1920 * 0.59 && ys.every((y, i) => !i || y > ys[i - 1]), "only the lower part of the picture");
  const caps = gfx.captionEvents([{ text: "Inside it were gears", start: 0.1, end: 1.6, accent: "gears" }], 1080, 1920, edit.wrap);
  assert.match(caps[0], /\\an2/); assert.match(gfx.script(1080, 1920, []), /Style: Base,Anton[\s\S]*&H00FFFFFF[\s\S]*&H26000000/, "white letters, dark outline");
});

// ---------------- the real stitch ----------------
function studio(root, plan) {
  const calls = { net: [], tts: [], ff: [] };
  const settings = require("../lib/settings")(path.join(root, "data"));
  const run = (args, cwd) => new Promise((ok, no) => { calls.ff.push(args.join(" ")); let e = ""; const p = spawn(FF, ["-nostdin", "-v", "error", ...args], { cwd }); p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c ? no(new Error(e.slice(-600))) : ok())); });
  const info = (f) => new Promise((ok) => { let e = ""; const p = spawn(FF, ["-hide_banner", "-i", f]); p.stderr.on("data", (d) => (e += d)); p.on("close", () => ok(e)); });
  const done = [];
  const renderSlot = require("../lib/render").createRenderer({ slots: 1, log: { log() {}, error() {} } });
  const submit = renderSlot.submit;
  renderSlot.submit = (...a) => { const p = submit(...a); done.push(p); return p; };
  const story = require("../routes/story")({
    STORE: root, DATA: path.join(root, "data"), API: "http://fake", getKey: () => "k", orHeaders: () => ({}), run, settings, renderSlot, FFMPEG: FF,
    orFetch: async (url) => { calls.net.push(url); throw new Error("no network in this test"); },
    send: (res, code, obj) => Object.assign(res, { code, obj }), readBody: async (req) => req.body, serveMp4() {},
    // two tones with a pause between them stand in for a spoken line
    tts: async ({ text }) => { calls.tts.push(text); const f = path.join(root, "v.mp3"); spawnSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", `aevalsrc='0.3*sin(2*PI*400*t)*(lt(t,1.1)+gt(t,1.4))':d=${(text.split(" ").length / 3).toFixed(2)}`, f]); return fs.readFileSync(f); },
    spend: { log() {}, capBlock: async () => null }, glitchFilter: () => "", ensureVideo: async () => { throw new Error("nothing to download"); },
    mediaDuration: async (f) => { const m = (await info(f)).match(/Duration: (\d+):(\d+):([\d.]+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; },
    hasAudio: async (f) => /Audio:/.test(await info(f)), history: { get: () => null, put() {} },
  });
  const videos = path.join(root, "work", "videos");
  fs.mkdirSync(videos, { recursive: true });
  const scenes = ex.toScenes(plan);
  const ids = plan.takes.map((t, i) => {
    execFileSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=720x1280:r=24`, "-t", String(Math.max(4, Math.ceil(t.seconds))), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", path.join(videos, `clip${i}.mp4`)]);
    return "clip" + i;
  });
  const go = async (extra) => {
    const res = {};
    await story.handle({ method: "POST", headers: {}, body: { ids, aspect: "9:16", prompts: scenes.map((s) => s.prompt), meta: scenes.map((s) => ({ title: s.title, scene: s.scene, shot: s.shot })),
      narration: { model: "m", voice: "v", lines: scenes.map((s) => s.narration) }, sound: { music: "suspense", ambience: "none", sfx: scenes.map(() => []) }, ...extra } }, res, new URL("http://x/api/stitch"));
    await Promise.all(done);
    const dir = path.join(root, "work", res.obj.id);
    return { st: JSON.parse(fs.readFileSync(path.join(dir, "status.json"), "utf8")), dir };
  };
  return { calls, go, scenes };
}
const spec = (plan, more = {}) => ({ takes: plan.takes.map((t) => ({ shots: t.shots })), music: plan.music, height: 1920, fps: 30, captions: "phrase", title: "T", category: "ancient invention",
  sources: [{ id: "c1", claim: "Found in a wreck", status: "needs-checking" }], ...more });

test("stitch: 1080x1920 at 30 fps with captions, one timeline, sounds on the planned contact, review sheets", { skip, timeout: 600000 }, () => temp(async (root) => {
  const plan = makePlan(), s = studio(root, plan);
  plan.takes[1].shots[0].marks = [gfx.mark({ ...GEARS, x: 0.5, y: 0.5 }), gfx.mark({ type: "magnify", on: "gears", target: "gears", label: "Close", x: 0.45, y: 0.55 }, 1),
    gfx.mark({ type: "label", on: "shipwreck", target: "wreck", label: "The wreck" }, 2)];
  const r = await s.go({ explainer: spec(plan) });
  assert.equal(r.st.status, "completed", r.st.error);
  assert.deepEqual(r.st.warnings, []);
  const c = await stitch.checkFinal(path.join(r.dir, "final.mp4"), { FFMPEG: FF, width: 1080, height: 1920 });
  assert.ok(c.ok, c.problems.join("; ")); assert.equal(c.info.fps, 30); assert.ok(c.info.audio);
  assert.equal(s.calls.net.length, 0, "no video, picture or AI call during the stitch");
  assert.deepEqual(s.calls.tts, s.scenes.map((x) => x.narration), "one voice line per clip, the approved words");
  const rec = JSON.parse(fs.readFileSync(path.join(r.dir, "explainer.json"), "utf8")), tl = rec.timeline;
  assert.equal(tl.narration.map((n) => n.text).join(" "), SCRIPT);
  assert.ok(tl.captions.length >= tl.shots.length);
  assert.ok(tl.shots.every((x, i) => x.endFrame > x.startFrame && (!i || Math.abs(x.start - tl.shots[i - 1].end) < 0.05) && x.startFrame === Math.round(x.start * 30)));
  assert.equal(tl.sounds.length, 1);
  const second = tl.shots[1];
  assert.ok(tl.sounds[0].t > second.start - 0.6 && tl.sounds[0].t < second.end + 0.6 && tl.sounds[0].t > tl.shots[0].start + 0.5, "on the contact, not on the first cut");
  assert.deepEqual(tl.nativeFps, plan.takes.map(() => 24));
  assert.match(r.st.explainer.delivery.note, /came at 24 fps[\s\S]*repeating frames/);
  assert.equal(rec.sources[0].status, "needs-checking"); assert.equal(rec.sourceSummary.ready, false);
  for (const f of ["contact.jpg", "phone.jpg"]) assert.ok(fs.statSync(path.join(r.dir, f)).size > 1000, f);
  assert.ok(r.st.explainer.report.issues.every((x) => x.change && x.keep && x.to > x.from));
  assert.ok(!fs.readdirSync(r.dir).some((f) => /^cap|^shape|^s\d+\.mp4|^premix/.test(f)), "working files are cleared");
  // the sound: made once, on the merged film
  const withFx = s.calls.ff.filter((a) => /assets[\\/]sfx/.test(a) && !/volumedetect/.test(a));
  assert.equal(withFx.length, 1, "effects are mixed in one pass");
  assert.match(withFx[0], /-i final\.mp4[\s\S]*premix\.mp4$/);
  assert.ok(s.calls.ff.filter((a) => /raw\d+\.mp4/.test(a) && /n\d+\.mp4$/.test(a)).every((a) => /anullsrc/.test(a) && !/amix|music|sfx/.test(a)), "no clip carries its own or any added sound");
  assert.ok(!s.calls.ff.some((a) => /loudnorm=I=-14/.test(a)), "this format levels itself");
  assert.deepEqual([rec.sound.policy, rec.sound.music.kind, rec.sound.ambience.kind, rec.sound.clipSound], ["quiet", "mystery", "none", false]);
  const lv = rec.sound.levels;
  assert.deepEqual([lv.musicUnderVoice, lv.ambienceUnderVoice], [audio.LEVELS.music, null]);
  assert.ok(lv.peak <= -1, "no clipping: " + lv.peak); assert.ok(lv.film < -13 && lv.film > -20, "documentary loudness: " + lv.film);
  assert.ok(rec.sound.events.some((e) => e.type === "narration") && rec.sound.events.some((e) => e.type === "music"));
  assert.ok(Array.isArray(r.st.explainer.report.warnings));
  // the graphics: drawn by libass on the placed spot, the unplaced one left out and said so
  assert.deepEqual(tl.graphics.map((g) => [g.type, g.status]), [["circle", "drawn"], ["magnify", "drawn"], ["label", "needs placing"]]);
  assert.ok(tl.graphics.every((g) => g.start >= tl.shots.find((x) => x.id === g.shot).start - 0.01 && g.end <= tl.shots.find((x) => x.id === g.shot).end + 0.01));
  assert.ok(s.calls.ff.some((a) => /ass=draw1.ass:fontsdir=type/.test(a) && /overlay=/.test(a)));
  assert.ok(r.st.explainer.report.warnings.some((w) => /no place on the picture/.test(w.text)));
  assert.equal(tl.motion.length, plan.takes.length); assert.equal(tl.direction.length, tl.shots.length);
  assert.ok(!fs.existsSync(path.join(r.dir, "type")));
}));

test("stitch: without the format nothing changes (720x1280, 24 fps, no production record)", { skip, timeout: 300000 }, () => temp(async (root) => {
  const plan = makePlan(), s = studio(root, plan);
  const r = await s.go({});
  assert.equal(r.st.status, "completed", r.st.error);
  const c = await stitch.checkFinal(path.join(r.dir, "final.mp4"), { FFMPEG: FF, width: 720, height: 1280 });
  assert.ok(c.ok, c.problems.join("; ")); assert.equal(c.info.fps, 24);
  assert.equal(r.st.explainer, undefined); assert.ok(!fs.existsSync(path.join(r.dir, "explainer.json")));
  assert.ok(s.calls.ff.some((a) => /loudnorm=I=-14:TP=-1\.5/.test(a) && /threshold=0\.02:ratio=10:attack=15:release=450/.test(a) && /volume=0\.5,afade/.test(a)), "other films keep their mix");
  assert.ok(!s.calls.ff.some((a) => /premix|volume=0\.15|ass=|\.ass|rawvideo/.test(a)), "no format graphics or checks on other films");
}));

// ---------------- routes against a fake provider ----------------
function api(root, answers) {
  const calls = [], spent = [];
  const handle = require("../routes/explainer")({
    STORE: root, DATA: path.join(root, "data"), STILLS: path.join(root, "stills"), API: "http://fake", getKey: () => "k", orHeaders: () => ({}),
    orFetch: async (url, o) => { calls.push({ url, body: JSON.parse(o.body) }); return { ok: true, status: 200, json: async () => answers(url) }; },
    send: (res, code, obj) => Object.assign(res, { code, obj }), readBody: async (req) => req.body,
    spend: { log: (...a) => spent.push(a), capBlock: async () => null }, settings: { get: () => ({ textModel: "t", orchestratorModel: "o", imageModel: "img" }) },
  });
  const call = async (method, p, body) => { const res = {}; await handle({ method, headers: {}, body }, res, new URL("http://x/api/explainer" + p)); return res; };
  return { call, calls, spent };
}
const chat = (obj, annotations) => ({ usage: { cost: 0.004 }, choices: [{ message: { content: JSON.stringify(obj), annotations } }] });

test("routes: script, plan, reference and first frame, each one paid request with its cost recorded", () => temp(async (root) => {
  let next;
  const a = api(root, () => next);
  next = chat({ title: "The lump", category: "ancient invention", script: SCRIPT, claims: [{ claim: "From a wreck", url: "https://invented.example", where: "a museum" }] });
  const script = await a.call("POST", "/script", { idea: "a bronze lump", seconds: 22 });
  assert.equal(script.code, 200, JSON.stringify(script.obj));
  assert.equal(script.obj.sources[0].url, ""); assert.equal(a.calls[0].body.plugins, undefined);
  assert.ok(script.obj.notes.some((n) => /need checking/.test(n)));
  next = chat({ title: "The lump", script: SCRIPT, claims: [{ claim: "From a wreck", url: "https://real.example/a" }] }, [{ type: "url_citation", url_citation: { url: "https://real.example/a", title: "A" } }]);
  const looked = await a.call("POST", "/script", { idea: "a bronze lump", seconds: 22, research: true });
  assert.deepEqual(a.calls[1].body.plugins, [{ id: "web", max_results: 5 }]); assert.equal(looked.obj.sources[0].status, "found");
  next = chat(raw());
  const planned = await a.call("POST", "/plan", { script: SCRIPT, title: "The lump", category: "ancient invention", seconds: 22 });
  assert.equal(planned.code, 200, JSON.stringify(planned.obj));
  assert.equal(planned.obj.scenes.length, planned.obj.plan.takes.length);
  const png = Buffer.alloc(64, 1).toString("base64");
  next = { usage: { cost: 0.01 }, data: [{ b64_json: png, media_type: "image/png" }] };
  const ref = await a.call("POST", "/ref", { kind: "character", item: planned.obj.plan.cast[0] });
  assert.equal(ref.code, 200, JSON.stringify(ref.obj));
  const plan = planned.obj.plan; plan.cast[0].reference = ref.obj.id;
  const frame = await a.call("POST", "/frame", { plan, take: plan.takes[0].id });
  assert.equal(frame.code, 200, JSON.stringify(frame.obj));
  assert.match(frame.obj.id, /^s[a-f0-9]{16}$/); assert.equal(a.calls.at(-1).body.input_references.length, 1, "the approved character picture goes in");
  const free = await a.call("POST", "/scenes", { plan });
  assert.equal(free.obj.scenes.length, plan.takes.length);
  assert.equal(a.calls.length, 5); assert.equal(a.spent.length, 5);
  const saved = await a.call("PUT", "/characters", { character: plan.cast[0] });
  assert.match(saved.obj.id, /^ch/); assert.equal(saved.obj.characters[0].reference, ref.obj.id);
  plan.worlds[0].reference = "f".repeat(16);
  assert.equal((await a.call("POST", "/frame", { plan, take: plan.takes[0].id })).code, 400, "a missing reference is not silently dropped");
  assert.equal((await a.call("POST", "/script", { idea: "" })).code, 400);
}));

// ---------------- Intelligence ----------------
test("Intelligence keeps this format apart and adds nothing to its timed prompt", () => temp(async (dir) => {
  const intel = createIntelligence(dir, {});
  const shot = { shot: "closeup", lines: [], timed: [{ from: 0, to: 1, what: "Mira reaches for the lid" }], camera: "push-in", why: "reveal" };
  const made = intel.prepare({ prompt: "Mira reaches for the lid and lifts it.", shot, model: "m/x", feature: "Story", format: "explainer", seconds: 4 });
  assert.equal(made.task, "explainer"); assert.equal(made.notes, ""); assert.equal(made.motion.mode, "action"); assert.equal(made.motion.planned, true);
  assert.equal(made.shape.category, "explainer");
  const other = intel.prepare({ prompt: "Mira walks to the door.", shot: { shot: "medium", lines: [] }, model: "m/x", feature: "Story", seconds: 4 });
  assert.notEqual(other.task, "explainer"); assert.ok(other.notes.length > 0, "standard shots are planned as before");
  intel.record({ id: "j1", feature: "Story", model: "m/x", prompt: "p", shot, task: made.task, format: "explainer", formatData: { shotType: "closeup", camera: "push-in", storyCategory: "history", characterRefs: ["a".repeat(16)] } });
  intel.record({ id: "j2", feature: "Story", model: "m/x", prompt: "Mira walks to the door.", task: other.task });
  intel.finish("j1", { status: "completed", cost: 0.12 }); intel.feedback("j1", { rating: "excellent" });
  const rep = intel.formatReport("explainer");
  assert.deepEqual([rep.shots, rep.rated, rep.cost], [1, 1, 0.12]);
  assert.deepEqual(rep.shotTypes.map((x) => x.value), ["closeup"]);
  assert.equal(intel.get("j1").formatData.storyCategory, "history"); assert.equal(intel.get("j2").format, null);
  assert.equal(intel.summary().models[0].tasks.explainer.shots, 1);
}));

test("server and page: the format has its own page under the Story tab, paid routes are guarded, nothing is regenerated by itself", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const server = read("server.js"), page = read("public/story.html"), panel = read("public/explainer.js"), editor = read("lib/formats/explainer-edit.js");
  const paid = new RegExp(server.match(/^const PAID = \/(.*)\/;\r?$/m)[1]);
  for (const p of ["script", "plan", "ref", "frame"]) assert.ok(paid.test("/api/explainer/" + p), p);
  assert.match(server, /explainer && live && !\(live\.frames \|\| \[\]\)\.includes\("first_frame"\)/);
  assert.match(page, /explainer\.js/);
  assert.match(panel, /goTo\('\/story\?format=2\.5d'\)/, 'a look card opens the 2.5D page from the Story page'); assert.match(panel, /goTo\('\/story'\); return; \}/, 'the AI film card goes back to the Story page'); assert.match(page, /S\.persistForm\(FORM,/);
  assert.match(panel, /get\('format'\) === '2\.5d'/);
  assert.match(read("public/shell.html"), /p === '\/story' && u\.searchParams\.get\('format'\) \? p \+ '\?' \+ u\.searchParams\.get\('format'\)/, "the 2.5D page (another address on the same path) has its own frame, not the AI film one");
  assert.match(panel, /id="xpDir"/); assert.match(panel, /page\.restitch\(\)/); assert.ok(!paid.test("/api/explainer/suggest"), "suggesting graphics is free");
  assert.match(page, /jobs:\(\)=>jobs,restitch:/);
  assert.doesNotMatch(editor + read("lib/formats/explainer-graphics.js") + read("lib/formats/explainer-sound.js"), /api\/generate|orFetch|\/videos|chat\/completions/, "the edit, the sound plan and the review never ask a provider for anything");
  assert.match(panel, /id="xpSound"/); assert.match(panel, /generate_audio: X\.opts\.sound === 'clips'/);
});

test("motion: frozen shots drift, diagram parts appear on their words, labels are cut at a word, still and repeated shots are reported", () => {
  const sh = (id, move) => ({ id, move, why: move === "static" ? "" : "reason" });
  const shots = [sh("a", "static"), sh("b", "static"), sh("c", "pan-left"), sh("d", "static")];
  const times = [{ start: 0, end: 3 }, { start: 3, end: 6 }, { start: 6, end: 9 }, { start: 9, end: 10 }];
  edit.drift(shots, times);
  assert.deepEqual(shots.map((s) => s.move), ["push-in", "pull-out", "pan-left", "static"], "neighbours alternate; a planned move and a short shot are left alone");
  assert.ok(shots[0].drifted && !shots[2].drifted);
  assert.equal(gfx.mark({ type: "gears", items: ["Sun", "Moon", "The date of the eclipse"] }).items[2], "The date of", "cut at a word, not mid-word");
  const s = { id: "s1", narration: "Inside were gears that tracked the Sun then the Moon", marks: [gfx.mark({ type: "gears", on: "gears", items: ["Sun", "Moon"] })] };
  const g = gfx.schedule([s], [{ start: 0, end: 6 }], [], [0, 6])[0];
  assert.ok(g.reveal[0] !== null && g.reveal[1] > g.reveal[0], "Moon appears after Sun, on its own word");
  const tl = { shots: [{ id: "a", start: 0, end: 3, world: "w", framing: "medium", focus: "left", cast: ["x"] }, { id: "b", start: 3, end: 6, world: "w", framing: "medium", focus: "left", cast: ["x"] }],
    camera: [{ move: "static", shot: "a" }, { move: "push-in", shot: "b", drifted: true }], graphics: [], actions: [], boxes: [], captions: [], motion: [] };
  const audit = gfx.motionAudit(tl);
  assert.ok(audit[0].still && !audit[1].still && audit[1].sameAsPrevious);
  const w = gfx.check(tl);
  assert.ok(w.some((x) => x.area === "motion") && w.some((x) => x.area === "composition"));
});

test("ideas: the dice asks the model for five fresh ideas, never repeats the ones shown, and records the cost", () => temp(async (root) => {
  let next = chat({ ideas: ["How did a bronze box predict eclipses?", "How did a bronze box predict eclipses?", "Why did Roman concrete outlast every modern road?", "x"] });
  const a = api(root, () => next);
  const r = await a.call("POST", "/idea", { avoid: ["Old idea one"] });
  assert.equal(r.code, 200, JSON.stringify(r.obj));
  assert.deepEqual(r.obj.ideas.slice(0, 2), ["How did a bronze box predict eclipses?", "Why did Roman concrete outlast every modern road?"], "duplicates and fragments dropped");
  assert.equal(new Set(r.obj.ideas).size, r.obj.ideas.length, "no repeats, even after the free story bank tops the list up");
  assert.ok(!r.obj.ideas.includes("x"));
  assert.match(a.calls[0].body.messages[1].content, /Old idea one/); assert.ok(a.spent.length >= 1, "every model call is costed (a second ask runs when fewer than three came back)");
  next = chat({ ideas: [] });
  const empty = await a.call("POST", "/idea", {}); // the model gave nothing: the free story bank still hands out ideas
  assert.equal(empty.code, 200); assert.ok(empty.obj.ideas.length >= 3);
  const typed = await a.call("POST", "/idea", { text: "a lighthouse keeper and a storm at sea" }); // typed words are never answered from the bank
  assert.equal(typed.code, 502);
}));

test("graphics by model: the cheap and the best model each propose, the same rules keep only what the narration says", () => temp(async (root) => {
  let next = chat(raw());
  const a = api(root, () => next);
  const planned = await a.call("POST", "/plan", { script: SCRIPT, title: "The lump", category: "ancient invention", seconds: 22 });
  const plan = planned.obj.plan, shot = plan.takes.flatMap((t) => t.shots).find((s) => s.narration && !s.marks.length);
  const word = shot.narration.split(" ").find((w) => w.length > 4).replace(/[^\p{L}\p{N}]+/gu, "");
  next = chat({ shots: { [shot.id]: [{ type: "label", on: word, label: word, target: "the object" }], nope: [{ type: "circle", on: "x", target: "y" }] } });
  const r = await a.call("POST", "/graphics", { plan, tier: "best" });
  assert.equal(r.code, 200, JSON.stringify(r.obj));
  assert.equal(a.calls.at(-1).body.model, "o", "best = the planner's model");
  assert.equal(r.obj.plan.shots.find((s) => s.id === shot.id).marks[0].x, null, "never placed by the model");
  await a.call("POST", "/graphics", { plan, tier: "cheap" });
  assert.equal(a.calls.at(-1).body.model, "t", "cheap = the everyday text model");
}));
