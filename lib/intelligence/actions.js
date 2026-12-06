// A small local normaliser: common English, Hindi (Devanagari) and Hinglish (romanised) motion wording -> one
// structured action. Rules only: nothing is translated, nothing is sent anywhere, and the text itself is never changed.
// Quoted speech is skipped. Wording that matches nothing is reported as unknown and left exactly as written.

const { HINDI } = require("../hinglish");

// family: the motion family the Motion Director already knows (null: a movement of the head or eyes only)
// The Hindi patterns are in lib/hinglish.js, the one file that holds Devanagari.
// order matters: a more specific action takes its words before a general one can ("haath uthata" is not "picks up")
const ACTIONS = [
  { id: "look-back", label: "Looking back", family: null,
    en: /\b(look(s|ed|ing)?|glanc(es|ed|ing|e)|peer(s|ed|ing)?|star(es|ed|ing|e)) (back\b|over (his|her|their|one) shoulder)/i,
    hinglish: /\bpee?che\s+(mud\w*\s+(kar|ke)?\s*|palat\w*\s+(kar|ke)?\s*)?dekh\w*|\bmud\s*(kar|ke)\s+(pee?che\s+)?dekh\w*/i, },
  { id: "raise-arm", label: "Raising an arm", family: "hands",
    en: /\b(rais(es|ed|ing|e)|lift(s|ed|ing)?) (up )?(his|her|their|an|the|one|both) ((right|left) )?(hands?|arms?)\b|\b(hands?|arms?) (goes|go|shoots?) up\b/i,
    hinglish: /\b(haath|hath|baah|baazu|bazu)\s+(upar\s+)?(utha\w*|upar\s+kar\w*)/i, },
  { id: "open-door", label: "Opening a door", family: "hands",
    en: /\b(open(s|ed|ing)?|push(es|ed|ing)? open|pull(s|ed|ing)? open|swing(s|ing)? open) (the |a |an |his |her |their )?([a-z-]+ ){0,2}door\b|\bdoor (swings?|slides?|creaks?) open\b/i,
    hinglish: /\b(darwaz\w*|darwaaz\w*|dwaar|dwar)\s+(\w+\s+){0,2}?khol\w*/i, },
  { id: "hug", label: "Hugging", family: "contact",
    en: /\b(hug(s|ged|ging)?|embrac(es|ed|ing|e))\b/i,
    hinglish: /\bgale\s+(se\s+)?(lag\w*|mil\w*)|\bjhappi\b/i, },
  { id: "point", label: "Pointing", family: "hands",
    en: /\bpoint(s|ed|ing)? (at|to|towards?|up|down|his finger|her finger)\b/i,
    hinglish: /\b(ishara|ishaara)\s+(kar\w*|ki\w*)|\bungli\s+(se\s+)?(dikha\w*|utha\w*|ishar\w*)/i, },
  { id: "stand-up", label: "Standing up", family: "posture",
    en: /\b(stand(s|ing)?|stood|get(s|ting)?|got) up\b|\bris(es|ing|e) (from|to (his|her|their) feet)\b/i,
    hinglish: /\bkhad[aei]\s+(ho\w*|hua|hui|hue)|\buth\s*(kar\s+)?khad\w*|\buth\s+(jaa?t\w+|gay\w+|pad\w+)/i, },
  { id: "sit-down", label: "Sitting down", family: "posture",
    en: /\b(sit(s|ting)?|sat)( back)? down\b|\btak(es|ing|e) a seat\b|\bsits? (on|in|at|beside) (the|a|an|his|her|their)\b|\b(settles|sinks|drops) (down )?(into|onto) (the|a|an|his|her|their) (chair|seat|sofa|couch|bench|bed)\b/i,
    hinglish: /\b(baith\w*|beth(t[aie]|kar|na|ne)|beth\s+(jaa?t\w+|gay\w+))/i, },
  { id: "look-at", label: "Looking towards someone or something", family: null,
    en: /\b(look(s|ed|ing)?|gaz(es|ed|ing|e)|star(es|ed|ing|e)|glanc(es|ed|ing|e)) (at|towards?|into)\b/i,
    hinglish: /\b(ki\s+(taraf|or)|ko)\s+dekh\w*/i, },
  { id: "pick-up", label: "Picking up an object", family: "hands",
    en: /\bpick(s|ed|ing)? ([a-z'-]+ ){0,5}?up\b|\bgrab(s|bed|bing)?\b|\blift(s|ed|ing)? (the|a|an|his|her|their) /i,
    hinglish: /\butha(t[aie]|kar|ke|ya|yi|ye|ne|\s+(let|liy|rah)\w*)\b/i, },
  { id: "run", label: "Running", family: "locomotion",
    en: /\b(run(s|ning)?|ran|sprint(s|ed|ing)?|dash(es|ed|ing)?|jog(s|ged|ging)?|rac(es|ing) (to|towards?|across|down|after))\b/i,
    hinglish: /\b(daud\w*|bhaag\w*|bhag(t[aie]|kar|na|ne)\b)/i, },
  { id: "walk", label: "Walking", family: "locomotion",
    en: /\b(walk(s|ed|ing)?|stroll(s|ed|ing)?|strid(es|ing|e)|amble(s|d)?|saunter(s|ed|ing)?|march(es|ed|ing)?|wander(s|ed|ing)?|step(s|ped|ping)? (towards?|forward|into|out|across|up to))\b/i,
    hinglish: /\b(chal(t[aie]|kar|ne)\b|chal\s+(rah\w+|pad\w+|det\w+|diy\w+|kar)\b|tehel\w*|tahal\w*)/i, },
  { id: "turn", label: "Turning", family: null,
    en: /\b(turn(s|ed|ing)?( (around|round|away|back|to|towards?|left|right))?|spin(s|ning)? around|swivel(s|led|ling)?)\b/i,
    hinglish: /\b(mud(t[aie]|kar|na|ne)\b|mud\s+(kar|ke|jaa?t\w+|gay\w+)\b|palat(t[aie]|a|kar|na|ne)?\b|palat\s+(kar|ke|jaa?t\w+)|ghoom\s+(kar|ke|jaa?t\w+))/i, },
];

const NEGATED = new RegExp("\\b(not|never|no longer|without|nahi|nahin|nahee|mat)\\b|n['’]t\\b|" + HINDI.negated, "i");
// the nukta is written both ways, so it is left out of the copy that is matched (never of the text itself)
const flatten = (s) => String(s ?? "").normalize("NFD").replace(/\u093C/g, "").normalize("NFC");
const HI = ACTIONS.map((a) => new RegExp(flatten(HINDI.actions[a.id])));
// quoted speech and narration are what is said, not what is done
const unquoted = (s) => String(s ?? "").replace(/["“][^"“”]*["”]/g, " ");
const CLAUSE = new RegExp(`(?<=[.!?;${HINDI.stop}])\\s+|[,;${HINDI.stop}]\\s*|\\s+(?:and then|then|aur phir|phir|${HINDI.then})\\s+`, "i");
const END = new RegExp(`[.!?;${HINDI.stop}]+$`);
const clausesOf = (s) => unquoted(s).split(CLAUSE).map((c) => c.replace(END, "").trim()).filter(Boolean);

// the actions in one clause: [{ id, label, family, lang }]
function inClause(clause) {
  let rest = flatten(clause);
  const out = [];
  ACTIONS.forEach((a, i) => {
    for (const [lang, re] of [["hi", HI[i]], ["en", a.en], ["hinglish", a.hinglish]]) {
      const m = rest.match(re);
      if (!m) continue;
      // "does not sit", "nahi baithta": nothing is done
      const around = rest.slice(Math.max(0, m.index - 24), m.index + m[0].length + 8);
      rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index + m[0].length);
      if (!NEGATED.test(around)) out.push({ id: a.id, label: a.label, family: a.family, lang });
      break;
    }
  });
  return out;
}

// -> { text (as given), actions: [{ id, label, family, lang, clause }], unknown: [clauses that matched nothing] }
function normalise(text) {
  const actions = [], unknown = [];
  for (const clause of clausesOf(text)) {
    const found = inClause(clause);
    if (!found.length) unknown.push(clause);
    else for (const f of found) actions.push({ ...f, clause });
  }
  return { text: String(text ?? ""), actions, unknown };
}
const ids = (text) => [...new Set(normalise(text).actions.map((a) => a.id))];
const label = (id) => (ACTIONS.find((a) => a.id === id) || {}).label || id;

module.exports = { ACTIONS, normalise, inClause, ids, label, flatten };
