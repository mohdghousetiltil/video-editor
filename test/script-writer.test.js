const test = require("node:test");
const assert = require("node:assert");
const { GENRES, MAIN, SLOP, systemPrompt, write, ideasRequest, cleanIdeas } = require("../lib/script-writer");
const kit = require("../public/script-kit");
const IDEAS = require("../public/script-ideas");

const say = (n, w = "word") => Array.from({ length: n }, (_, i) => w + i).join(" ") + ".";
// a reply in the writer's layout, one story line per word count
function script(counts, { hook } = {}) {
  const lines = counts.map((n, i) => say(n, "l" + i + "w"));
  return `TITLE: Test\nGENRE: Comedy\nHOOK (0-2 s): ${hook || lines[0]}\n\nSTORY:\n${lines.map((l, i) => `[${i * 5}-${i * 5 + 5} s] ${l}`).join("\n")}\n\nVISUALS:\n${lines.map((_, i) => `[${i * 5}-${i * 5 + 5} s] picture ${i}`).join("\n")}\n\nENDING: it lands\nTITLE IDEAS: a, b, c`;
}
const stamps = (text) => kit.parts(text).story.map(([w]) => w.match(/\d+/g).map(Number));
function fits(text, secs) {
  const s = kit.check(text, secs), t = stamps(text);
  assert.ok(!s.long, JSON.stringify(s));
  assert.ok(s.words <= Math.floor(secs * 2.3) && s.beats <= Math.floor(secs / 4), JSON.stringify(s));
  assert.equal(t[0][0], 0);
  assert.equal(t[t.length - 1][1], secs);
  t.forEach(([a, b], i) => { assert.ok(b - a >= 4, "shot under 4 s: " + a + "-" + b); if (i) assert.equal(a, t[i - 1][1]); });
}

test("scripts: rom-com, comedy, kids and new gen lead; story and visuals are separate blocks", () => {
  assert.deepEqual(MAIN, ["romcom", "comedy", "kids", "newgen"]);
  for (const g of Object.keys(GENRES)) {
    const p = systemPrompt({ genre: g, secs: 30 });
    assert.match(p, /NEVER mix the story with the visuals/);
    assert.match(p, /\nSTORY:\n[\s\S]*\nVISUALS:\n/);
    assert.ok(p.includes(GENRES[g].label), g);
  }
  assert.match(systemPrompt({ genre: "kids" }), /safe, kind and age-appropriate/);
  assert.match(systemPrompt({ genre: "mix" }), /If they don't say, choose from romantic comedy, comedy, a children's story or a new-gen story/);
  assert.doesNotMatch(systemPrompt({ genre: "romcom" }), /suspense writer|horror:/);
});

test("length: the words and shots allowed follow the seconds", () => {
  assert.deepEqual([kit.budget(15).maxWords, kit.budget(15).maxBeats], [34, 3]);
  assert.deepEqual([kit.budget(60).maxWords, kit.budget(60).maxBeats], [138, 15]);
  assert.match(systemPrompt({ secs: 15 }), /exactly 15 seconds[\s\S]*never more than 34[\s\S]*never more than 3;/);
});

test("length: a length asked for in the message is picked up, numbers in the plot are not", () => {
  const yes = { "15 sec story about a cat": 15, "make it 15 seconds": 15, "a 30-second comedy": 30, "a cat story, 20s": 20, "Make it 15 s": 15,
    "story of 15 sec": 15, "I want a 1 minute horror": 60, "one minute story": 60, "half a minute rom-com": 30, "15sec funny video about chai": 15,
    "give me a 90s video": 90, "a 2 minute thriller": 90, "5 second clip": 8, "Rewrite it, 45 secs.": 45 };
  for (const [t, n] of Object.entries(yes)) assert.equal(kit.askedSecs(t), n, t);
  for (const t of ["a bomb has 10 seconds left", "she has only 30 seconds to run", "a 90s music kid story", "a story from the 90s", "a man in his 30s", "3 AM at a night shift",
    "he waits 10 seconds before knocking", "5 minutes later the lift moves", "make it funnier", "", ...IDEAS.map((x) => x.slice(3).join(". "))])
    assert.equal(kit.askedSecs(t), null, t);
});

test("length: speaker names and stage directions aren't spoken words; a separate hook is", () => {
  assert.equal(kit.words('MEERA: (whispers) Not the red one.'), 4);
  assert.equal(kit.check(script([5, 5]), 15).words, 10);
  assert.equal(kit.check(script([5, 5], { hook: "A different opening line" }), 15).words, 14);
  assert.equal(kit.check("1. an idea\n2. another", 15), null);
});

test("length: a long script is cut to fit, keeping the opening and the ending", () => {
  for (const [secs, counts] of [[15, [14, 12, 15, 13, 11, 9]], [15, [60]], [15, [20, 7, 7]], [30, [9, 30, 25, 20, 12, 8, 14, 10, 9]], [8, [30, 30]], [60, Array(20).fill(9)]]) {
    const before = script(counts), out = kit.fit(before, secs);
    assert.ok(out.trimmed, secs + " " + counts);
    fits(out.text, secs);
    const story = kit.parts(out.text).story;
    assert.match(story[0][1], /^l0w0/);
    if (counts.length > 1) assert.ok(story[story.length - 1][1].includes("l" + (counts.length - 1) + "w"), "ending kept: " + out.text);
    assert.equal(kit.parts(out.text).visuals.length, story.length);
    assert.match(out.text, /ENDING: it lands/);
    assert.ok(kit.words(kit.spoken(out.text).replace(/\n/g, " ")) <= Math.floor(secs * 2.3));
  }
});

test("length: a script that fits keeps its words and gets times that add up", () => {
  const text = script([10, 11, 10]), out = kit.fit(text, 15);
  assert.equal(out.trimmed, false);
  assert.deepEqual(kit.parts(out.text).story.map((b) => b[1]), kit.parts(text).story.map((b) => b[1]));
  fits(out.text, 15);
});

test("length: a long reply is sent back once, then cut if it still runs long", async () => {
  const calls = [];
  const writer = (...replies) => (messages) => { calls.push(messages); return Promise.resolve({ text: replies.shift(), cost: 0.01 }); };
  const ask = [{ role: "user", content: "15 sec story" }];
  let out = await write({ call: writer(script([20, 20, 20, 20]), script([10, 10, 10])), system: "s", messages: ask, secs: 15 });
  assert.deepEqual([calls.length, out.retried, out.trimmed, out.cost], [2, true, false, 0.02]);
  assert.match(calls[1].at(-1).content, /too long for 15 seconds[\s\S]*never more than 34/);
  fits(out.reply, 15);
  out = await write({ call: writer(script([20, 20, 20, 20]), script([18, 18, 18, 18])), system: "s", messages: ask, secs: 15 });
  assert.ok(out.retried && out.trimmed);
  fits(out.reply, 15);
  // a failed second try still gives a script that fits
  let n = 0;
  out = await write({ call: async () => { if (n++) throw new Error("down"); return { text: script([30, 30, 30]) }; }, system: "s", messages: ask, secs: 15 });
  fits(out.reply, 15);
  calls.length = 0;
  out = await write({ call: writer(script([10, 10, 10])), system: "s", messages: ask, secs: 15 });
  assert.deepEqual([calls.length, out.retried], [1, false]);
  // ideas and chat are left alone
  out = await write({ call: writer("1. an idea"), system: "s", messages: ask, secs: 15 });
  assert.deepEqual([out.reply, out.script], ["1. an idea", null]);
});

test("length: no second try when there isn't time for one", async () => {
  let n = 0, t = 0;
  const out = await write({ call: async () => { n++; t += 70000; return { text: script([30, 30, 30]) }; }, system: "s", messages: [], secs: 15, now: () => t });
  assert.equal(n, 1);
  fits(out.reply, 15);
});

test("ideas: the built-in ones are complete, varied and free of cliches", () => {
  assert.ok(IDEAS.length >= 28);
  for (const x of IDEAS) {
    assert.equal(x.length, 8);
    assert.ok(x[3].length <= 34, "card line too long: " + x[3]);
    assert.ok(GENRES[x[0]] && x.every((v) => v), x[2]);
    assert.doesNotMatch(x.join(" "), SLOP, x[2]);
  }
  for (const g of Object.keys(GENRES)) assert.ok(IDEAS.filter((x) => x[0] === g).length >= 3, g);
  assert.equal(new Set(IDEAS.map((x) => x[2])).size, IDEAS.length);
});

test("ideas: fresh ones get different places, and thin or cliched ones are dropped", () => {
  const q = ideasRequest({ genre: "mix", secs: 15, avoid: ["Old one"] });
  const places = q.user.match(/place: [^;]+/g);
  assert.equal(new Set(places).size, 6);
  assert.match(q.user, /Old one/);
  assert.match(q.system, /15 second video: one situation/);
  const good = { genre: "comedy", title: "Lift Pickle", who: "a nervous tenant", want: "to return a jar", obstacle: "the lift stops between floors", turn: "the owner is already inside" };
  const raw = JSON.stringify({ ideas: [good, good, { ...good, title: "Old One" }, { ...good, title: "Box", obstacle: "a mysterious box appears there" }, { ...good, title: "Thin", turn: "" }] });
  assert.deepEqual(cleanIdeas(raw, { avoid: ["Old one"] }).map((x) => x.title), ["Lift Pickle"]);
  assert.deepEqual(cleanIdeas("not json"), []);
});
