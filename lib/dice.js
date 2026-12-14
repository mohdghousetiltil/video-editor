"use strict";
// The dice, shared by every mode: what it is told about the page, and which ideas it may hand out.
// Free and pure. A dice idea is a short line, so the checks are about repeats (the same story in other words),
// about staying near what the person has already started writing, and about fitting the chosen look.

const STOP = new Set("the a an and or but of to in on at for with from by is are was were be been it its that this these those he she they we you i his her their our your as so not no do does did has have had will would who what why how when where which than then into over after before about while".split(" "));
const terms = (s) => [...new Set((String(s || "").toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, "")))];

// two ideas about the same thing in other words: share most of their content words
function similar(a, b, limit = 0.5) {
  const x = terms(a), y = terms(b);
  if (!x.length || !y.length) return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  const set = new Set(y), inter = x.filter((w) => set.has(w)).length;
  return inter / (x.length + y.length - inter) >= limit;
}

// the list a page sends back as "already shown": plain short strings, newest last, no more than `n`
function avoidList(list, n = 40) {
  return (Array.isArray(list) ? list : []).filter((t) => typeof t === "string" && t.trim()).map((t) => t.replace(/\s+/g, " ").trim().slice(0, 140)).slice(-n);
}

// keep only ideas that are new: not like anything shown, not like the person's own words, not like each other
function fresh(ideas, { avoid = [], current = "", text = (x) => (typeof x === "string" ? x : x && (x.title ? x.title + " " + (x.hook || "") : "")) } = {}) {
  const out = [], seen = [...avoidList(avoid, 200), ...(String(current).trim().length > 12 ? [String(current)] : [])];
  for (const x of Array.isArray(ideas) ? ideas : []) {
    const t = text(x);
    if (!t || seen.some((s) => similar(t, s))) continue;
    seen.push(t); out.push(x);
  }
  return out;
}

// the person's own words on the page, when they are enough to steer by (a few words, not a whole script)
function started(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  return t.split(" ").filter(Boolean).length >= 3 ? t.slice(0, 280) : "";
}

// what each look is for, so the ideas suit it (the id is the look's id in lib/themes.js)
const HINTS = {
  folktale: "folk tales, fables and legends told simply by a calm narrator, each with one clear moral and a twist near the end",
  anime: "big feelings, heroes, school and first love, powers and promises",
  pixar: "warm family stories, talking animals or objects, comedy with heart",
  toon: "silly slapstick and simple jokes for small children",
  gametrailer: "quests, virtual worlds and science fiction",
  epicfilm: "legends, war and huge stakes with crowds and sweeping scale",
  travel: "journeys where the place is the point: food, landscapes, a destination",
  brainrot: "absurd internet humour, memes and chaos",
  surreal: "dreams, symbols and impossible events",
  real: "grounded, believable drama and everyday life",
};

// what the dice is told about the page. look: { name, desc }, character: the main character in words, secs: the length chosen.
function context({ text, look, character, secs, aspect, language } = {}) {
  const lines = [];
  const t = started(text);
  if (t) lines.push(`The person has already started on this idea: "${t}". Every idea must clearly keep this subject (its main character, object or place), each from a clearly different angle; do not repeat it word for word and do not drift to an unrelated subject.`);
  if (look && look.name) lines.push(`The video will be made in the "${look.name}" look${look.desc ? ` (${String(look.desc).replace(/\.$/, "").slice(0, 140)})` : ""}: choose ideas that this look can show well and that suit its mood${HINTS[look.id] ? `, which is for ${HINTS[look.id]}` : ""}.`);
  if (character && String(character).trim()) lines.push(`The main character is already chosen: ${String(character).replace(/\s+/g, " ").trim().slice(0, 240)}. Build the ideas around this person.`);
  if (secs) lines.push(`Each idea must fit a ${Math.round(secs)} second video.`);
  if (aspect === "16:9") lines.push("The picture is wide (16:9): prefer ideas with places and landscapes over one close face.");
  if (language && !/^en/i.test(language)) lines.push(`The person works in ${String(language).slice(0, 30)}; keep names and places natural for that language.`);
  return lines.join("\n");
}

// a shuffled walk through a fixed list: every item once before any repeats, and the same item never twice in a row across rounds
function bag(items) {
  let order = [], last = null;
  return () => {
    if (!order.length) {
      order = items.map((x, i) => [Math.random(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
      if (items.length > 1 && order[0] === last) order.push(order.shift());
    }
    last = order.shift();
    return items[last];
  };
}

module.exports = { HINTS, terms, similar, avoidList, fresh, started, context, bag };
