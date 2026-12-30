// How a product and brand name is SAID, kept apart from the ordinary acronym rule ("U G C"). Learnt from a real ad: the page wrote
// "M·A·Cximal", the writer followed the acronym rule and wrote "M A C ximal", and the video model said "MAC Examin". A name is one
// spoken word unless it really is spelt out: letters joined by dots and glued to the rest of a word ("M·A·Cximal", "MACximal") are
// said as that one word ("Macximal"); a known brand written in capitals is said the way the brand says it ("MAC" is "Mac").
// The written name (captions, labels, the end card) keeps the page's spelling; only what is spoken uses these forms.
const DOTS = "[·.\\-‧•∙・\\s]";
const MARK = "\\s?[·.\\-‧•∙・]\\s?"; // a dot between letters, with or without spaces round it (never a plain space: "MAC Cosmetics" is two words)
// brands written in capitals that are said as a word, not letter by letter (a short list of the common ones; the reader's sayAs wins)
const SAID_AS_WORD = { MAC: "Mac", IKEA: "Ikea", ASOS: "Asos", LEGO: "Lego", NARS: "Nars", OPI: "O P I", ELF: "elf", NYX: "Nix", CHI: "Chi", REN: "Ren", DKNY: "D K N Y" };
const title = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

// one word of a name -> how it is said
function sayWord(word) {
  const w = String(word || "");
  // dotted capitals glued to lower-case letters: M·A·Cximal -> Macximal
  const glued = w.match(new RegExp(`^((?:[A-Z]${DOTS}){1,5}[A-Z])${DOTS}?([a-z][\\p{L}'’-]*)$`, "u"));
  if (glued) return title(glued[1].replace(new RegExp(DOTS, "g"), "") + glued[2]);
  // capitals glued to lower-case letters with no dots: MACximal -> Macximal (but not a normal capitalised word or McDonald)
  const caps = w.match(/^([A-Z]{2,5})([a-z]{2,}[\p{L}'’-]*)$/u);
  if (caps) return title(caps[1] + caps[2]);
  // dotted capitals alone: M.A.C. -> the brand's own word when known, else the letters joined (an acronym stays an acronym)
  const dotted = w.match(new RegExp(`^((?:[A-Z]${DOTS}){1,5}[A-Z])${DOTS}?$`, "u"));
  if (dotted) { const j = dotted[1].replace(new RegExp(DOTS, "g"), ""); return SAID_AS_WORD[j] || j; }
  if (/^[A-Z]{2,5}$/.test(w) && SAID_AS_WORD[w]) return SAID_AS_WORD[w];
  return w;
}
/** A name as it is said: "M·A·Cximal Silky Matte Lipstick" -> "Macximal Silky Matte Lipstick". */
function spokenName(name) {
  return String(name || "").replace(/\s+/g, " ").trim()
    .replace(new RegExp(`((?:[A-Z]${MARK}){1,5}[A-Z](?:${MARK})?[a-z][\\p{L}'’-]*)`, "gu"), (m) => m.replace(/\s+/g, "")) // "M · A · Cximal" is one word
    .split(" ").map(sayWord).join(" ");
}
// the words of a name that are said differently from how they are written, each with every split-letter way a writer may put it
function variants(written) {
  const out = [];
  for (const raw of String(written || "").split(/\s+/)) {
    const said = sayWord(raw);
    if (!raw || said === raw) continue;
    const m = raw.match(new RegExp(`^((?:[A-Z]${DOTS}?){1,6})([a-z][\\p{L}'’-]*)?${DOTS}?$`, "u"));
    if (!m) continue;
    const letters = m[1].replace(new RegExp(DOTS, "g"), "").split(""), rest = m[2] || "";
    // M A C ximal, M.A.C.ximal, M-A-C-ximal, M·A·C ximal, MAC ximal, MACximal (any case, any separators)
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${letters.join(`${DOTS}*`)}${DOTS}*${rest ? rest.split("").join("") : ""}(?![\\p{L}\\p{N}])`, "giu");
    out.push({ re, said });
  }
  return out;
}
/** Spoken words with the product's and brand's names put back as they are said ("M A C ximal" -> "Macximal"). */
function fixSpoken(text, { name = "", brand = "", sayAs = "" } = {}) {
  let t = String(text || "");
  const pairs = [...variants(name), ...variants(brand)];
  // the reader's own sayAs for the full name ("Macximal Silky Matte Lipstick") wins word for word
  if (sayAs) {
    const w = String(name).split(/\s+/), s = String(sayAs).split(/\s+/);
    if (w.length === s.length) w.forEach((x, i) => { if (x !== s[i]) pairs.push(...variants(x).map((v) => ({ ...v, said: s[i] }))); });
  }
  for (const { re, said } of pairs) t = t.replace(re, said);
  return t;
}
/** The line the writer and the video model get: the name as it is said, never spelt out. Empty when nothing is said differently. */
function sayRule(product = {}) {
  const name = String(product.name || ""), said = String(product.sayAs || "").trim() || spokenName(name);
  const brand = String((product.brand && product.brand.name) || product.brandName || ""), brandSaid = brand ? spokenName(brand) : "";
  const bits = [];
  if (said && said !== name) bits.push(`the product "${name}" is said and written in spoken lines as "${said}"`);
  if (brandSaid && brandSaid !== brand) bits.push(`the brand "${brand}" is said "${brandSaid}"`);
  return bits.length ? `SAY THE NAME: ${bits.join("; ")}: whole words, exactly so, never split into separate letters, dashes or dots.` : "";
}

module.exports = { spokenName, sayWord, fixSpoken, sayRule, variants, SAID_AS_WORD };
