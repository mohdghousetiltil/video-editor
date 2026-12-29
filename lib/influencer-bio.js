// The basic bio of an influencer (gender, age, ethnicity, skin, hair, eyes, build) and which influencers suit a product.
// Everything here is free and pure: no AI call. A bio is read from the description when none was saved, so every influencer
// already has one; a saved bio always wins over what the words say.
const FIELDS = ["gender", "age", "ethnicity", "skin", "hairColor", "hairStyle", "eyes", "build"];
const LABELS = { gender: "Gender", age: "Age", ethnicity: "Ethnicity", skin: "Skin", hairColor: "Hair colour", hairStyle: "Hair style", eyes: "Eyes", build: "Build" };
const str = (v, n = 60) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

const GENDER = (v) => { const t = String(v || "").toLowerCase().trim(); return /^(f|woman|girl|lady)/.test(t) ? "female" : /^(m|man|boy|guy)/.test(t) ? "male" : /^(n|other|non)/.test(t) ? "other" : ""; };

// ---------- reading the words ----------
const FEMALE_W = /\b(woman|women|girl|female|lady|she|her|hers|feminine|mother|mum|mom|sister|actress)\b/gi, MALE_W = /\b(man|men|boy|male|guy|he|his|him|masculine|father|dad|brother|gentleman|beard|bearded)\b/gi;
function genderOf(text) {
  const f = (String(text || "").match(FEMALE_W) || []).length, m = (String(text || "").match(MALE_W) || []).length;
  return f > m ? "female" : m > f ? "male" : "";
}
function ageOf(t) {
  t = String(t || "");
  let m = t.match(/\b(\d{2})[- ]?(?:year|yr)s?[- ]?old\b/i) || t.match(/\baged?\s+(\d{2})\b/i) || t.match(/\b(\d{2})\s?(?:yo|y\/o|yrs?|years?)\b/i) || t.match(/(?:^|,|\()\s*(\d{2})\s*(?=,|\)|\.|$)/m);
  if (m && (+m[1] < 12 || +m[1] > 90)) m = null;
  if (m) return m[1];
  m = t.match(/\b(early|mid|late)[- ](\d)0s\b/i); if (m) return `${m[1].toLowerCase()} ${m[2]}0s`;
  m = t.match(/\bin (?:her|his|their) (early |mid |late )?(\d)0s\b/i); if (m) return `${(m[1] || "").trim()} ${m[2]}0s`.trim();
  m = t.match(/\b(\d)0s\b/); if (m) return `${m[1]}0s`;
  return "";
}
const ETHNICITY = [
  [/\b(east asian|chinese|japanese|korean|vietnamese|thai)\b/i, "East Asian"], [/\b(south asian|indian|pakistani|bangladeshi|sri lankan|desi)\b/i, "South Asian"],
  [/\b(southeast asian|filipino|filipina|indonesian|malay)\b/i, "Southeast Asian"], [/\b(african|afro|black (?:man|woman|male|female|person|guy|girl|boy|lady|american|british))\b/i, "Black"], [/\b(latina|latino|hispanic|latin american)\b/i, "Latino"],
  [/\b(middle eastern|arab|arabic|persian|turkish)\b/i, "Middle Eastern"], [/\b(caucasian|european|nordic|scandinavian|white (?:man|woman|male|female|person|guy|girl|boy|lady|american|british))\b/i, "White"], [/\b(mixed|biracial|multiracial)\b/i, "Mixed"],
];
const ethnicityOf = (t) => { for (const [re, name] of ETHNICITY) if (re.test(t)) return name; return ""; };
const skinOf = (t) => { const m = String(t || "").match(/((?:[\w-]+ ){0,2}[\w-]+)\s+(?:skin|complexion)\b/i); return m ? m[1].split(/\b(?:with|and|in|has|have|had|her|his|their)\b/i).pop().trim().toLowerCase() : ""; };
const COLORS = /\b(jet black|black|dark brown|light brown|chestnut|brown|brunette|auburn|copper|ginger|red|strawberry blonde|dark blonde|platinum|blonde|blond|honey|golden|silver|gr[ae]y|white|salt and pepper)\b/i;
function hairOf(t) {
  const m = String(t || "").match(/((?:[\w-]+ ){0,4}[\w-]+)\s+hair\b/i);
  if (!m) return /\b(bald|shaved head)\b/i.test(t) ? { color: "", style: "bald" } : { color: "", style: "" };
  // only the words right before "hair", back to the last comma or joining word ("a tall man with short black hair" -> "short black")
  const phrase = m[1].split(/,|\b(?:with|and|has|have|had|her|his|their|in|a|an|the|man|woman|girl|boy|guy|lady|person|male|female|old)\b/i).pop().trim().toLowerCase(), c = phrase.match(COLORS);
  return { color: c ? c[1].toLowerCase() : "", style: phrase.replace(COLORS, "").replace(/\s+/g, " ").trim() };
}
const eyesOf = (t) => { const m = String(t || "").match(/((?:[\w-]+ ){0,1}[\w-]+)\s+eyes\b/i); return m ? m[1].replace(/^(?:a|an|the|with|and|her|his|their|big|large|small)\s+/gi, "").trim().toLowerCase() : ""; };
const buildOf = (t) => { const m = String(t || "").match(/\b(petite|slim|slender|athletic|muscular|curvy|stocky|broad-shouldered|tall|short(?= (?:man|woman|stature|person))|average build|lean|heavyset)\b/i); return m ? m[1].toLowerCase() : ""; };

/** What a description says about the person; empty fields are left empty, never guessed. */
function fromText(text) {
  const t = String(text || ""), h = hairOf(t);
  return { gender: genderOf(t), age: ageOf(t), ethnicity: ethnicityOf(t), skin: skinOf(t), hairColor: h.color, hairStyle: h.style, eyes: eyesOf(t), build: buildOf(t) };
}
/** A bio given by a person or the page: known fields only, short strings, gender as male / female / other. */
function clean(b = {}) {
  const o = {}; for (const k of FIELDS) o[k] = k === "gender" ? GENDER(b[k]) : str(b[k], k === "hairStyle" ? 60 : 40);
  const a = str(b.age, 20); o.age = /^\d{1,3}$/.test(a) || /\d0s$/.test(a) ? a : a.replace(/[^\w\s-]/g, "").slice(0, 20);
  return o;
}
/** Asked of the picture reader along with its other questions: the same fields as a bio. */
const VISION_ASK = '"bio" is an object about the first picture\'s person with the keys "gender" ("male" or "female"), "age" (a number or "mid 20s"), "ethnicity", "skin" (skin tone), "hairColor", "hairStyle", "eyes" (colour) and "build"; use "" for anything you cannot see.';
/** The bio the picture reader gave back (inside its JSON answer), cleaned; {} when there is none. */
function fromVision(text) {
  let j; try { j = typeof text === "string" ? JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]) : text; } catch { return {}; }
  return j && typeof j.bio === "object" && j.bio ? clean(j.bio) : {};
}
/** The bio of a saved influencer, field by field: what the owner typed in Identity, else what the pictures show, else what the description says. */
function ofInfluencer(inf = {}) {
  const read = fromText(`${inf.desc || ""}`), seen = clean(inf.bioAuto || {}), saved = clean(inf.bio || {}), out = {};
  for (const k of FIELDS) out[k] = saved[k] || seen[k] || read[k] || "";
  return out;
}
/** One plain line for a prompt or a card: "a woman, about 26, ...". */
function line(bio = {}) {
  const b = clean(bio), who = b.gender === "female" ? "woman" : b.gender === "male" ? "man" : "person";
  const bits = [b.age && (/^\d+$/.test(b.age) ? `${b.age} years old` : b.age), b.ethnicity, b.skin && `${b.skin} skin`, (b.hairColor || b.hairStyle) && `${[b.hairStyle, b.hairColor].filter(Boolean).join(" ")} hair`, b.eyes && `${b.eyes} eyes`, b.build].filter(Boolean);
  return [who, ...bits].join(", ");
}

// ---------- who a product is for ----------
const W_STRONG = /\b(for (?:women|her|ladies|girls)|women'?s|ladies'?|girls'?|female|feminine|maternity|bridal|lipstick|mascara|eyeliner|foundation|blush|nail polish|bra|bikini|skirt|dress|heels|handbag|purse|hair clip|scrunchie|period|menstrual|perfume for her|serum for women|pregnan\w*)\b/gi;
const M_STRONG = /\b(for (?:men|him|guys|gentlemen)|men'?s|mens|boys'?|male|masculine|beard|shaving|razor|aftershave|boxers?|jockstrap|cologne for men|trimmer|testosterone|barber|pomade|mustache|moustache)\b/gi;
/** Who the product suits: "male", "female" or "any", from the facts (the reader's own answer in `for` first, then the words). */
function audienceOf(p = {}) {
  const say = String(p.for || "").toLowerCase();
  if (/^(men|male|man|him)/.test(say)) return { gender: "male", why: "made for men" };
  if (/^(women|female|woman|her)/.test(say)) return { gender: "female", why: "made for women" };
  const text = [p.name, p.category, p.description, p.audience, ...(Array.isArray(p.features) ? p.features : [])].filter(Boolean).join(" . ");
  const f = (text.match(W_STRONG) || []).length, m = (text.match(M_STRONG) || []).length;
  if (f > m) return { gender: "female", why: "its page speaks to women" };
  if (m > f) return { gender: "male", why: "its page speaks to men" };
  return { gender: "any", why: say.startsWith("every") || say.startsWith("any") ? "for everyone" : "for everyone, no gender stated" };
}
/** Influencers for this product, the suited ones first. A product for men shows men, for women shows women. */
function rank(creators, aud = { gender: "any" }) {
  const rows = (creators || []).filter((c) => c && c.hasImage !== false).map((c) => {
    const g = GENDER(c.bio && c.bio.gender) || GENDER(ofInfluencer(c).gender);
    const fit = aud.gender === "any" ? "ok" : !g ? "unsure" : g === aud.gender ? "best" : "no";
    const refs = (c.references || []).length + (c.state === "approved" ? 2 : 0);
    return { c, g, fit, refs };
  });
  const rankOf = { best: 0, ok: 1, unsure: 2, no: 3 };
  rows.sort((a, b) => rankOf[a.fit] - rankOf[b.fit] || b.refs - a.refs);
  const suited = rows.filter((r) => r.fit !== "no");
  const show = suited.length ? suited : rows; // no one fits: everyone is shown, and the card says so
  return { audience: aud, none: !suited.length && rows.length > 0, hidden: rows.length - show.length,
    list: show.map((r) => ({ id: r.c.id, name: r.c.name, image: r.c.image || null, fit: r.fit, bio: r.c.bio || ofInfluencer(r.c),
      reason: r.fit === "best" ? (aud.gender === "male" ? "A man, for a product for men" : "A woman, for a product for women") : r.fit === "unsure" ? "Gender not saved yet" : r.fit === "no" ? "Not the usual fit for this product" : "Suits any product" })) };
}

// a persona that is plainly not a real-looking person (a cartoon, anime, 3D or clay figure, a doll, robot, alien, elf or animal character):
// UGC lists leave it out, because a product ad needs a person who could be real. "photorealistic" or "realistic" in the words keeps it real.
const UNREAL = /\b(cartoon\w*|anime|manga|chibi|pixar|disney|3d (render\w*|model|character|animat\w*)|cgi|animated|animation|illustrated|comic book|clay(mation)?|claymation|plasticine|lego|doll (figure|character)|porcelain doll|figurine|toy figure|robot\w*|cyborg|alien|elf|elven|fairy|mermaid|vampire|demon|monster|creature|orc|goblin|superhero|mascot|anthropomorphic|talking (cat|dog|animal)|pixel art|low.?poly|stylized|stylised|fantasy character|video game character|avatar style)\b/i;
function unreal(inf = {}) {
  const t = [inf.desc, inf.name, inf.analysis && inf.analysis.data && [inf.analysis.data.skin, inf.analysis.data.quality].join(" ")].filter(Boolean).join(" ");
  return UNREAL.test(t.replace(/\b(photo-?realistic|hyper-?realistic|realistic|real)\s+(\w+\s+){0,2}(cartoon|anime|doll|3d)\b/gi, "")) && !/\bphoto-?realistic\b/i.test(t);
}

module.exports = { FIELDS, LABELS, GENDER, VISION_ASK, fromText, fromVision, clean, ofInfluencer, line, audienceOf, rank, unreal };
