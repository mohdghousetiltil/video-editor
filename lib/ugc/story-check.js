// A free story and hook check for an ad script. No network, no cost: it reads the lines and says what is weak, in plain words, with a fix.
// It judges what the viewer meets first (the hook), whether the story has a start, a middle and an end, whether each picture shows its
// words, whether any line is filler, and whether the ending says what to do and where. It never rewrites anything.
const words = (x) => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").split(/\s+/).filter(Boolean);
const STOP = new Set("a an the and or but so to of in on at for with is are was be it its it's this that these those i you your my me we our they their he she his her as by from just very really more most can will would could should do does did not no yes have has had than then there here what when which who how about into over out up down".split(" "));
const stem = (w) => w.replace(/(ing|ed|es|s|ly)$/, "");
const content = (x) => words(x).filter((w) => !STOP.has(w) && w.length > 2).map(stem);

// a hook that opens with a template or a general statement instead of a moment
const TEMPLATE_HOOK = /^(hi guys|hey guys|hello everyone|welcome back|a closer look|let'?s talk|today (i|we)|one detail|try it|check this out|so,? this is)\b/i;
const GENERAL_HOOK = /\b(can|could|will|may) (ruin|change|make|help|transform|improve)\b|\bgood day\b|\beveryone (needs|wants)\b|\bgame.?changer\b/i;
// what makes a hook something you can picture: a number, a time, a feeling about "I", "you" or "my", or a named thing going wrong
const MOMENT = /\b(\d+|once|twice|again|still|every|never|always|tonight|today|yesterday|morning|monday|week|weekend|noon|midnight|last|third|second|first|finally|suddenly|ago)\b/i;
const PERSON = /\b(i|i'm|i've|my|me|you|your|you're|we)\b/i;
const FEELING = /\b(tired|sick|stuck|broke|ruined|hate|love|scared|embarrass\w*|stress\w*|waited|forgot|couldn'?t|can'?t|won'?t|nobody|honestly|okay|wait)\b/i;
const FILLER = /\b(give your \w+ (an? )?\w+ option|designed for|an option|elevate|game.?changer|must.?have|next level|take your .{1,20} to|revolution\w*|unleash|discover the|experience the)\b/i;
const PROBLEM = /\b(dull|dry|frizz\w*|flak\w*|stain\w*|mess\w*|broken|tired|sore|itch\w*|greasy|oily|tangle\w*|crack\w*|weak|stuck|late|expensive|heavy|slow|noisy|cold|hot|sweat\w*|leak\w*|rough|damaged|straw)\b/i;
const CTA_CONCRETE = /\b(link|shop|order|buy|get (it|yours|one)|find (it|yours)|tap|search|available|grab|try (it|yours)|visit|at [a-z0-9]+)\b/i;
const CTA_VAGUE = /\b(option|routine|consider|maybe|might|perhaps|think about|something new)\b/i;

function check(script = {}) {
  const lines = (script.lines || []).filter((l) => l && l.text), items = [];
  if (!lines.length) return { score: 0, status: "fail", items: [{ severity: "fail", code: "empty", problem: "The script has no lines.", fix: "Write the script first." }] };
  let score = 100;
  const hit = (severity, code, cost, problem, fix, line) => { score -= cost; items.push({ severity, code, problem, fix, ...(line != null ? { line } : {}) }); };

  // the hook
  const hook = String(lines[0].text), hw = words(hook);
  const moment = MOMENT.test(hook) || FEELING.test(hook), person = PERSON.test(hook);
  if (TEMPLATE_HOOK.test(hook)) hit("warning", "template-hook", 25, `The hook "${hook}" is a stock opener, so people scroll past it.`, "Open on a real moment: what went wrong, when, and how it felt.", 0);
  else if (GENERAL_HOOK.test(hook) || (!moment && !person)) hit("warning", "generic-hook", 25, `The hook "${hook}" is a general statement. There is nothing to picture.`, "Say a specific moment: 'Third wash this week and it still feels like straw.'", 0);
  else if (!moment) hit("info", "soft-hook", 8, "The hook talks about you but names no moment, number or feeling.", "Add a time, a number or a feeling.", 0);
  if (hw.length > 12) hit("warning", "long-hook", 10, `The hook is ${hw.length} words. The first 2 seconds hold about 6 to 9.`, "Cut it to one short sentence.", 0);

  // the story: a start, a middle that shows the product working, and an end
  const roles = lines.map((l) => l.role), body = lines.slice(1, -1);
  if (lines.length < 4) hit("warning", "short-story", 15, "Fewer than four lines is a slogan, not a story.", "Add the moment the problem is felt and one thing the product does about it.");
  if (!roles.includes("demo") && !lines.some((l) => /hands|detail/.test(l.shot || ""))) hit("warning", "no-demo", 12, "Nothing shows the product actually doing something.", "Add one line where it is used and the result is seen.");
  const first = lines.findIndex((l) => PROBLEM.test(l.text) || PROBLEM.test(l.visual || ""));
  if (first < 0) hit("warning", "no-problem", 15, "No line says or shows what is wrong before the product arrives.", "Make the first lines about the problem, then bring in the product.");

  // filler and repeats
  let filler = 0;
  lines.forEach((l, i) => { if (FILLER.test(l.text) && filler < 3) { filler++; hit("warning", "filler", 8, `Line ${i + 1} ("${l.text}") is filler. It says nothing about this product.`, "Replace it with a fact from the product sheet or a moment of use.", i); } });
  for (let i = 1; i < lines.length; i++) {
    const a = new Set(content(lines[i - 1].text)), b = content(lines[i].text);
    if (b.length >= 3 && b.filter((w) => a.has(w)).length / b.length >= 0.6) hit("warning", "repeat", 8, `Line ${i + 1} repeats line ${i}.`, "Say something new or cut it.", i);
  }

  // does each picture show its words
  lines.forEach((l, i) => {
    if (!l.visual) return;
    if (PROBLEM.test(l.text) && !PROBLEM.test(l.visual) && /creator|hands|lifestyle/.test(l.shot || "creator")) hit("warning", "problem-not-shown", 8, `Line ${i + 1} is about a problem ("${l.text}") but its picture does not show it.`, "Make the picture show the problem plainly.", i);
    else if (!/product|detail/.test(l.shot || "") && content(l.text).length >= 3 && !content(l.text).some((w) => content(l.visual).includes(w)) && !PROBLEM.test(l.text)) hit("info", "picture-off", 4, `Line ${i + 1}: the picture and the words share nothing.`, "Make the picture show what the words say.", i);
  });

  // the ending
  const last = lines.at(-1).text;
  if (lines.length > 1 && (CTA_VAGUE.test(last) || !CTA_CONCRETE.test(last))) hit("warning", "vague-cta", 20, `The last line ("${last}") does not say what to do or where.`, "End with a clear step: 'Link below.' or where to get it.", lines.length - 1);

  score = Math.max(0, Math.min(100, score));
  return { score, status: score >= 75 ? "pass" : score >= 55 ? "weak" : "fail", items };
}
const best = (scripts) => scripts.reduce((bi, s, i, a) => ((s.story?.score ?? -1) > (a[bi].story?.score ?? -1) ? i : bi), 0);
module.exports = { check, best };
