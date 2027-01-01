// What kind of memory a thing is (Nova Film Director blueprint, Phase 6, section 8), so an unusual single request can't leak
// into every future film:
//   preference     the owner said "always" / "never" / "from now on", or has asked for it before: it goes to their brain file
//   one_time       a request for this production only: it stays in the project record
//   experimental   a technique seen in references or one of our results: tried, not trusted yet
//   validated      a technique with evidence across several productions AND the owner's approval (the existing lesson gate)
// Rules only.

const LASTING = /\b(always|never|every time|everytime|from now on|in future|going forward|by default|all (my|our) (videos|films|ads)|each (video|film|ad)|don'?t ever|as a rule)\b/i;
const THIS_ONE = /\b(this (one|video|film|ad|time|scene|shot|clip)|for now|today|just (this|once|here)|only (this|here)|in this (one|video|film|ad)|right now|tonight)\b/i;

/** seen: how many times the owner has asked for much the same thing before (counting this one). */
function kindOf(text, { seen = 1 } = {}) {
  const t = String(text || "");
  if (LASTING.test(t)) return "preference";
  if (THIS_ONE.test(t)) return "one_time";
  return seen >= 2 ? "preference" : "one_time";
}

/** A technique's standing: validated needs at least `need` productions where it worked, and the owner's yes. */
function techniqueKind({ worked = 0, approved = false, need = 3 } = {}) {
  return worked >= need && approved ? "validated" : "experimental";
}

module.exports = { kindOf, techniqueKind, LASTING, THIS_ONE };
