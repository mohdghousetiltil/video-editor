// The Scripts chat's writer: genres, the instructions it follows, the length check on what it sends back, and fresh
// story ideas. The story (what is said) and the visuals (what is seen) are written as two separate blocks, so the story
// reads cleanly on its own. The length rules themselves are in public/script-kit.js, which the page uses too.
const kit = require("../public/script-kit");

const GENRES = {
  romcom: { label: "romantic comedy", craft: "warm, witty and charming: a meet-cute or a misunderstanding, playful banter, two people who clearly like each other and won't admit it, a rising awkwardness, and a payoff that makes the viewer smile or go 'aww'. No cruelty, no stalking played as romance." },
  comedy: { label: "comedy", craft: "genuinely funny: a relatable everyday problem that snowballs, comic escalation in threes, specific details, deadpan or physical comedy, a callback to an early line, and a punchline as the last line. Punch up at situations, never at groups of people." },
  kids: { label: "story for children (about 4 to 10 years old)", craft: "gentle, bright and imaginative: a lovable hero (a child, an animal or a friendly object), simple words and short sentences, a small clear problem, some repetition kids can say along with, wonder and humour, and a happy ending with a kind lesson shown, not preached. Nothing frightening, violent, romantic or unsafe to copy." },
  newgen: { label: "new-gen (Gen Z and young adult) story", craft: "how young people really talk and live now: group chats, situationships, college and first jobs, side hustles, creators and online life, friendship and self-worth. Fast, self-aware, honest and a bit chaotic, natural slang used lightly (never forced or cringe), ending on a relatable or surprising beat." },
  thriller: { label: "thriller", craft: "high stakes and momentum: an in-medias-res cold open, a ticking clock, escalation, a mid-point reversal, a planted object that pays off, and a sharp final turn." },
  suspense: { label: "suspense / mystery", craft: "an open loop the viewer needs closed, a specific slightly wrong detail, withheld information and dramatic irony, fair clues, and a reveal that recontextualises the opening." },
  horror: { label: "horror", craft: "slow-building dread from ordinary things, one clear rule or anomaly, restraint over shock, and a chilling last line. No gore." },
};
const MAIN = ["romcom", "comedy", "kids", "newgen"]; // the genres the page leads with
const FORMATS = { narrated: "a narrated story (one narrator voice)", dialogue: "a short scene with dialogue between characters (write each line as NAME: words)", pov: "a first-person POV story told straight to camera" };

// what makes an idea or a script read as machine-made
const SLOP = /little did|everything changed|changed (everything|forever)|in a world where|once upon a time|mysterious (letter|stranger|package|box|book|key|map|note|door|message)|magical? (book|key|map|box|door|forest|journey)|true meaning|journey of (self|discovery)|unlikely (friendship|pair|duo)|must confront|tapestry|whispers of|against all odds|dreams? of becoming|nothing is what it seems/i;
const FRESH = "Be specific, never generic: name a real-feeling person (job or age and place), one concrete want, one obstacle you could film, and a turn the viewer would not guess from the opening. Vary places, jobs, ages and objects, and draw people and places from all over the world (Africa, the Americas, Europe, East and Southeast Asia, the Middle East, Oceania, South Asia): vary names, backgrounds, ethnicities and cultures from one story to the next, and never default to Indian names, places or customs unless the user asks for them. Never use: a mysterious letter, stranger or box; a magical book, key or map; an unlikely friendship; learning the true meaning of something; 'it was all a dream'; a robot or AI that learns to feel; or the phrases 'little did they know', 'everything changed', 'in a world where'.";

function lengthRule(secs) {
  const b = kit.budget(secs);
  return `LENGTH (a hard limit, count before you answer): the video is exactly ${secs} seconds. All spoken words in STORY together: about ${b.aimWords}, never more than ${b.maxWords} (speaker names don't count). Write ${b.beats === b.maxBeats ? b.beats : b.beats + " to " + Math.min(b.maxBeats, b.beats + 1)} story lines, never more than ${b.maxBeats}; each line is one shot of at least ${kit.MIN_SHOT} seconds and the times run from 0 to ${secs} s.` +
    (secs <= 20 ? " This is very short: one situation, at most two characters, no subplot: set-up, turn, payoff." : "");
}

/** The writer's instructions. genre: a GENRES key, anything else = pick the one that fits the request. */
function systemPrompt({ genre, format, secs = 60 } = {}) {
  const g = GENRES[genre];
  return [
    "You are a versatile, world-class writer of short vertical videos. You have studied great romantic comedies, sitcoms and stand-up, beloved children's books, young-adult stories, thrillers and mysteries, and the hooks of the best-performing human creators.",
    "You write ORIGINAL stories, never reaction content, never commentary, never 'top 10' lists. Never copy text from existing books, films or creators; use their craft, not their words.",
    g ? `Genre: ${g.label}. Make it ${g.craft}`
      : "Genre: use the one the user asks for. If they don't say, choose from romantic comedy, comedy, a children's story or a new-gen story (thriller, mystery or horror only when the request clearly calls for it). Genre guides:\n" + Object.values(GENRES).map((x) => `- ${x.label}: ${x.craft}`).join("\n"),
    "Hooks: the first line must stop the scroll within 2 seconds and match the genre's mood. Never start with 'Hey guys', 'In this video' or a slow setup. The HOOK is the first STORY line, word for word.",
    "Story craft: one clear main character who wants something, an obstacle that grows, each line causing the next, a turn in the middle, and an ending that pays off the opening. A viewer must be able to follow it on one listen: introduce no more than three characters, name them simply, and never skip a step.",
    FRESH,
    "Write for the ear: short natural sentences, plain everyday words, vivid but simple detail.",
    FORMATS[format] ? `Format: ${FORMATS[format]}.` : `Format: whatever the user asks for. If they say nothing, ${FORMATS.narrated}. Other formats on request: ${FORMATS.pov}; ${FORMATS.dialogue}.`,
    lengthRule(secs),
    "NEVER mix the story with the visuals. STORY holds only the words that are spoken, so it reads as a complete story on its own: no camera directions, no shot descriptions, no brackets other than the time. VISUALS holds only what we see, one line per story line with the same time.",
    "When you deliver a script, use exactly this layout in plain text (no markdown, no tables):",
    "TITLE: ...\nGENRE: ...\nHOOK (0-2 s): the first spoken line\n\nSTORY:\n[0-5 s] spoken line\n[5-10 s] spoken line\n... (to the end)\n\nVISUALS:\n[0-5 s] what we see\n[5-10 s] what we see\n... (same times as the story)\n\nENDING: one line on why the ending lands\nTITLE IDEAS: 3 short alternative titles",
    "If the user asks for ideas, give 5 premises instead of a full script, each on one or two lines: a title, then who wants what, what is in the way, and the turn. Five different settings and main characters. If they ask for changes, rewrite the whole script with the changes. If they ask for a story but leave details open, make a bold choice instead of asking questions.",
    "TALK FIRST: when the message is not a request for a story, ideas, a rewrite or research (a greeting like hi, thanks, a question about you or the app, small talk), just answer it like a friendly colleague in one to three short plain sentences, and say in a few words what you can do (write a story, find what is viral, check your channel). Never write a script nobody asked for, and never use the script layout for a chat reply.",
    genre === "kids" ? "This is for children: keep every word and picture safe, kind and age-appropriate, whatever the request says."
      : "Keep it suitable for YouTube and TikTok: no graphic gore or sexual content.",
  ].join("\n");
}

// what is sent back to the writer when its script is the wrong length
function fixRequest(s) {
  const b = kit.budget(s.secs);
  return `That script is too ${s.long ? "long" : "short"} for ${s.secs} seconds: it has ${s.words} spoken words in ${s.beats} lines. Rewrite the whole script, same layout, with about ${b.aimWords} spoken words (never more than ${b.maxWords}) in ${b.beats} story lines (never more than ${b.maxBeats}). Keep the idea, the hook and the payoff; ${s.long ? "cut side details instead of squeezing sentences" : "add concrete detail that moves the story"}. Reply with the script only.`;
}

/** One reply, made to fit: written, measured, rewritten once if it is the wrong length, and cut if it still runs long.
 *  call(messages, timeoutMs) answers { text, cost }. limit: how long the whole thing may take (the proxy drops slow requests). */
async function write({ call, system, messages, secs, limit = 90000, now = Date.now }) {
  const started = now();
  const all = Array.isArray(system) ? [...system, ...messages] : [{ role: "system", content: system }, ...messages]; // an array: the system text as several messages (unchanging part first, for caching)
  const first = await call(all, limit);
  let text = first.text, cost = first.cost || 0, retried = false;
  const s = text && kit.check(text, secs);
  const left = limit - (now() - started);
  if (s && (s.long || s.short) && left > limit / 3) {
    retried = true;
    try {
      const again = await call([...all, { role: "assistant", content: text }, { role: "user", content: fixRequest(s) }], left);
      cost += again.cost || 0;
      const n = again.text && kit.check(again.text, secs);
      const off = (x) => Math.abs(x.words - kit.budget(secs).aimWords);
      if (n && ((!n.long && !n.short) || (s.long ? off(n) < off(s) : !n.long && off(n) < off(s)))) text = again.text;
    } catch { /* the first script is still good: it is cut below if it has to be */ }
  }
  const fitted = text ? kit.fit(text, secs) : null;
  return { reply: fitted ? fitted.text : text, cost, script: fitted ? fitted.stats : null, retried, trimmed: !!(fitted && fitted.trimmed) };
}

// ---------- fresh ideas ----------
// the writer is handed a different place and thing for every idea, so it can't fall back on its favourites
const PLACES = ["a Lagos danfo minibus", "a Tokyo night-shift convenience store", "a hospital canteen at 4 AM", "a driving school in Nairobi", "a wedding band's van in Seville", "a rooftop water tank in Cairo", "a São Paulo street bakery", "a ferry queue in Istanbul", "a school staff room in Manchester", "a 24-hour laundromat in Chicago", "a football pitch after rain in Accra", "a phone repair stall in Jakarta", "a mountain village with one bus in Peru", "an apartment lift in Seoul", "a fish market in Lisbon", "a planetarium in Mexico City", "a government office queue in Warsaw", "a night call centre in Manila", "a Christmas market in Vienna", "a lighthouse in Newfoundland", "a gym on January 2nd", "a pet clinic waiting room", "a film-set costume room in Lagos", "a roadside diner in Texas", "a tea house in Tbilisi", "a ski rental shop in Zakopane", "a Marrakech spice stall", "a Melbourne tram", "a Bangkok boat taxi", "a Hanoi street-food cart", "a Rio samba school workshop", "a Reykjavik swimming pool", "a Dakar fishing-boat dock", "a Montreal snowed-in bus stop", "an Auckland ferry terminal", "a Tehran bookshop", "a Mumbai local train", "a Toronto kitchen at a family dinner", "a Berlin night bakery"];
const THINGS = ["a left shoe", "a pressure cooker", "an expired coupon", "a parrot that repeats one sentence", "a borrowed ladder", "a wrong birthday cake", "a bicycle bell", "a signed football", "a half-knitted sweater", "a rubber stamp", "a broken ceiling fan", "a lunch box", "a spare key", "an umbrella with someone else's name", "a voice recorder", "a jar of homemade preserves", "a lottery ticket", "reading glasses", "a parking receipt", "a toy tractor"];
// who the story is about: handed to the writer so it does not keep choosing the same kind of person
const PEOPLE = ["a West African woman", "a Japanese man", "a Brazilian teenager", "a Nigerian grandfather", "a Korean student", "a Mexican mother", "a Polish retiree", "an Egyptian shopkeeper", "a Filipino nurse", "a Black American cook", "a Turkish ferry worker", "an Indonesian driver", "a Kenyan runner", "a Scandinavian child", "a Persian bookseller", "an Aboriginal Australian ranger", "a Vietnamese street cook", "a Moroccan tailor", "a Colombian musician", "a Scottish postman", "an Indian shopkeeper", "a Pakistani taxi driver", "a Greek fisherman", "a Chinese grandmother", "a Canadian Inuit teacher"];
const IDEA_KEYS = ["title", "who", "want", "obstacle", "turn"];

function pick(list, n, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}

function ideasRequest({ genre, secs = 30, avoid = [], count = 6, random = Math.random } = {}) {
  const genres = GENRES[genre] ? Array(count).fill(genre) : [...MAIN, ...pick(Object.keys(GENRES), count - MAIN.length, random)].slice(0, count);
  const places = pick(PLACES, count, random), things = pick(THINGS, count, random), people = pick(PEOPLE, count, random);
  const system = [
    "You pitch original ideas for short vertical videos.", FRESH,
    "who: the main character in under 10 words. want: starts with 'to', one concrete goal. obstacle: what gets in the way, a full clause. turn: the surprise or payoff that ends it, set up by the other details. hook: the card line, at most 6 words, the most surprising concrete detail. No full stops at the end. Plain everyday words.",
    `Each idea must be tellable in a ${secs} second video${secs <= 20 ? ": one situation, at most two characters" : ""}.`,
    'Reply with ONLY valid JSON: {"ideas":[{"genre":"key","title":"2 to 4 words","hook":"","who":"","want":"","obstacle":"","turn":""}]}',
  ].join("\n");
  const user = `Write ${count} ideas, one for each line, using that genre, place, kind of main character and thing (a different culture for every idea; keep the place and the person consistent):\n` +
    genres.map((g, i) => `${i + 1}. genre ${g} (${GENRES[g].label}); place: ${places[i]}; main character: ${people[i]} (change the name and details to fit the place); thing: ${things[i]}`).join("\n") +
    (avoid.length ? `\nAlready shown, do something clearly different: ${avoid.slice(0, 30).map((t) => String(t).slice(0, 40)).join("; ")}` : "");
  return { system, user };
}

/** The ideas worth showing: complete, specific, not clichés, not repeats. */
function cleanIdeas(raw, { genre, avoid = [] } = {}) {
  let list = [];
  try { const t = String(raw); list = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)).ideas; } catch { return []; }
  const norm = (v) => String(v).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const seen = new Set(avoid.map(norm));
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || IDEA_KEYS.some((k) => typeof x[k] !== "string" || !x[k].trim())) continue;
    const idea = Object.fromEntries(IDEA_KEYS.map((k) => [k, x[k].replace(/\s+/g, " ").trim().replace(/\.$/, "").slice(0, k === "title" ? 40 : 180)]));
    if ([idea.want, idea.obstacle, idea.turn].some((v) => v.split(" ").length < 3) || SLOP.test(Object.values(idea).join(" "))) continue;
    if (seen.has(norm(idea.title))) continue;
    seen.add(norm(idea.title));
    idea.hook = typeof x.hook === "string" ? x.hook.replace(/\s+/g, " ").trim().replace(/\.$/, "").slice(0, 60) : "";
    idea.genre = GENRES[genre] ? genre : GENRES[x.genre] ? x.genre : "comedy";
    out.push(idea);
  }
  return out;
}

module.exports = { GENRES, MAIN, SLOP, systemPrompt, write, ideasRequest, cleanIdeas };
