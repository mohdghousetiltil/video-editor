"use strict";
// Story mode for the Illustrated look: tighter scenes, a hook that is shown on screen, and a free report of
// how the finished timeline measures up. Rules adapted from a measured study of short story videos.
// Nothing here costs money: it changes the prompts and reads the timeline.

const EVERY = 2.3; // seconds of speech per scene (a standard film uses 3)
const TARGETS = { avgScene: 2.6, holdSame: 4.5, hookWords: [8, 22], loudness: -14 };

const SCRIPT_RULES = [
  "THIS IS A STORY, NOT A LESSON: it has a specific person or thing, a clever trick or surprising event, and a twist. Never open with a definition or 'Today we will'.",
  "Sentence one is the hook: 8 to 20 words that state what the story is about and carry a paradox or an impossible detail, then the next sentence turns it the other way.",
  "Build it in order: the setup, the person is doubted or things get harder, a time marker that escalates it, one 'wait, what?' beat, the twist, and one everyday comparison.",
  "Put a number in many sentences (a price, a day count, a distance). Add a small joke about every ten seconds. End on a picture that calls back to the hook. No call to action: never ask for likes, follows or subscribes.",
  "Every sentence must be drawable: a verb a person can do or a thing that can be shown. Turn an abstract idea into a physical object.",
].join("\n");

const PLAN_RULES = [
  "STORY MODE: scene 1 shows the hook sentence happening, mid-action and close enough to read, never an empty establishing shot. Scene 2 must be a new picture (a reveal, a reaction or an impact) so something new appears within the first 2.5 seconds.",
  "Give every noun and verb a picture. An abstract idea becomes a physical thing in the world (a heavy box, a locked door, a scale). Use close shots for reactions and wide shots for places, and never two wide shots in a row.",
  "Prefer a new picture for every line, and keep 'same' for a line that truly continues the moment. Make the last picture echo the first one.",
].join("\n");

const words = (s) => String(s || "").toLowerCase().match(/[a-z0-9']+/g) || [];
const STOP = new Set("the a an and or but of to in on at for with from by is are was were be been it its that this these those he she they we you i his her their our your as so not no do does did has have had will would can could just then than into over out up down".split(" "));
const content = (s) => words(s).filter((w) => w.length > 3 && !STOP.has(w));

// the free report. rows = the timeline rows, lines = the spoken lines, loudness = measured LUFS (or null)
function check(rows, lines, loudness = null) {
  const items = [];
  const add = (name, ok, value, target, note = "") => items.push({ name, ok: !!ok, value, target, ...(note ? { note } : {}) });
  const total = rows.length ? rows[rows.length - 1].end - rows[0].start : 0;
  const avg = rows.length ? total / rows.length : 0;
  add("Scene length", avg <= TARGETS.avgScene, +avg.toFixed(2) + " s", "at most " + TARGETS.avgScene + " s", avg > TARGETS.avgScene ? "Scenes are long; viewers drift. Use the Story option when planning." : "");
  // a run of scenes on one picture
  let worst = 0, worstAt = 0, run = 0, runStart = 0;
  rows.forEach((r, i) => { if (i > 0 && !r.newPicture) run += r.duration; else { run = r.duration; runStart = r.scene; } if (run > worst) { worst = run; worstAt = runStart; } });
  add("Longest time on one picture", worst <= TARGETS.holdSame, +worst.toFixed(1) + " s", "at most " + TARGETS.holdSame + " s", worst > TARGETS.holdSame ? "From scene " + worstAt : "");
  const first = String(lines[0] || ""), n = words(first).length;
  add("Hook length", n >= TARGETS.hookWords[0] && n <= TARGETS.hookWords[1], n + " words", TARGETS.hookWords.join(" to ") + " words");
  add("Second picture arrives early", !rows[1] || rows[1].newPicture || rows[1].start <= 2.5, rows[1] ? (rows[1].newPicture ? "new picture at " + rows[1].start.toFixed(1) + " s" : "same picture") : "n/a", "new picture by 2.5 s");
  const all = lines.join(" ");
  const nums = (all.match(/\d[\d,.]*/g) || []).length;
  add("Specific numbers", nums >= Math.max(2, Math.floor(lines.length / 6)), nums + " found", "about one per six lines");
  const lastWords = new Set(content(lines[lines.length - 1])), firstWords = content(first);
  add("Ending calls back to the hook", firstWords.some((w) => lastWords.has(w)), firstWords.some((w) => lastWords.has(w)) ? "yes" : "no shared word", "shares a word with the hook");
  const cta = /\b(subscribe|follow me|like (and|&) |hit the bell|comment below|link in)\b/i.test(lines.slice(-2).join(" "));
  add("No call to action", !cta, cta ? "found" : "none", "none");
  if (loudness != null) add("Loudness", Math.abs(loudness - TARGETS.loudness) <= 1.5, loudness.toFixed(1) + " LUFS", TARGETS.loudness + " LUFS");
  return { pass: items.every((x) => x.ok), items };
}

// the loudness filter used when story mode mixes the narration: -14 LUFS, true peak -2 dBTP
const LOUDNORM = "loudnorm=I=-14:TP=-2:LRA=7";

module.exports = { EVERY, TARGETS, SCRIPT_RULES, PLAN_RULES, check, LOUDNORM };
