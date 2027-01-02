// Product Truth Engine: what the user has verified, what they claim, what is only mentioned, and what must never be
// said. Scripts are checked sentence by sentence. This is keyword matching, not understanding: it catches the common
// risky claim shapes and cannot promise to catch every one.
const IMAGE_KINDS = { front: "Front", angle: "Another angle", packaging: "Packaging", detail: "Detail", in_use: "In use", studio: "Studio" };
const LISTS = ["features", "specs", "approvedClaims", "prohibitedClaims", "unverified", "links"];
const str = (v, n) => String(v ?? "").replace(/[ \t]+/g, " ").trim().slice(0, n);
const list = (v) => (Array.isArray(v) ? v : String(v ?? "").split(/\r?\n/)).map((x) => str(x, 240)).filter(Boolean).slice(0, 40);

const sizeOf = (v) => { const cm = (x) => (Number.isFinite(+x) && +x > 0 && +x < 1000 ? Math.round(+x * 10) / 10 : null); const h = cm(v && v.height), w = cm(v && v.width); return h ? { height: h, ...(w ? { width: w } : {}) } : null; };
function cleanProduct(given = {}, old = {}) {
  const g = { ...old, ...given };
  const brand = { ...(old.brand || {}), ...(given.brand || {}) };
  const colour = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : "");
  return {
    name: str(g.name, 80), category: str(g.category, 60), description: str(g.description, 1500), packaging: str(g.packaging, 300),
    price: str(g.price, 60), audience: str(g.audience, 200), cta: str(g.cta, 120),
    place: ["one_hand", "two_hands", "table", "floor", "vehicle"].includes(g.place) ? g.place : "",
    // how the name is said (lib/ugc/say-name.js) and how big it really is in cm (lib/product-size.js): both reach every picture, clip and voice
    sayAs: str(g.sayAs, 80).replace(/["“”]/g, ""), size: sizeOf(g.size),
    ...Object.fromEntries(LISTS.map((k) => [k, list(g[k])])),
    brand: { name: str(brand.name, 80), color: colour(brand.color), accent: colour(brand.accent), guidelines: str(brand.guidelines, 600) },
    images: old.images || [], videos: old.videos || [],
  };
}

const norm = (t) => String(t || "").toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9%$.' ]+/g, " ").replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();
const STOP = new Set("a an and are as at be but by for from has have i in is it its it's my of on or so that the this to was with you your we our they just really very also can will".split(" "));
const words = (t) => norm(t).split(" ").filter((w) => w && !STOP.has(w));
// how much of `claim` is inside `sentence`
const covers = (sentence, claim) => {
  const c = words(claim), s = new Set(words(sentence));
  return c.length ? c.filter((w) => s.has(w)).length / c.length : 0;
};

const RISKS = [
  ["medical", /\b(cur(e|es|ed)|heals?|treats?|prevents?|clinically|dermatologist|doctor[- ]?recommended|anti[- ]?ag(e|ing|eing)|acne|eczema|weight loss|lose weight|burns? fat|pain relief|relieves?|boosts? immunity|detox|therapeutic)\b/i],
  ["guarantee", /\b(guarantee[ds]?|money[- ]back|refund|warranty|risk[- ]free|always works|never (breaks|fails))\b/i],
  ["certification", /\b(certified|fda|tga|iso ?\d+|organic|vegan|cruelty[- ]free|hypoallergenic|bpa[- ]free|waterproof|water[- ]resistant|lab[- ]tested|award[- ]winning|patented)\b/i],
  ["results", /\b(results?|before and after|instantly|overnight|permanent(ly)?|proven|visibly|(in|within) (just )?\d+ (minutes?|hours?|days?|weeks?))\b/i],
  ["popularity", /\b(best[- ]?sell(er|ing)|number one|no\.? ?1|#1|everyone('s| is)? (loves?|using|buying)|thousands|millions|\d+(\.\d+)? stars?|rated|reviews?|sold out|viral)\b/i],
  ["figure", /(\$ ?\d|\d+(\.\d+)? ?(%|percent|x\b|hours?|hrs?|days?|weeks?|months?|years?|mah|gb|ml|mg|g\b|kg|cm|mm|inch(es)?|watts?|w\b|spf))/i],
  ["ingredient", /\b(contains?|made (of|from|with)|infused|ingredients?|formula(ted)?)\b/i],
  ["comparison", /\b(better than|best|cheapest|strongest|fastest|only one|unlike (other|any)|more than any)\b/i],
];
const EXPERIENCE = /\b(i('ve| have)( been)? (using|used|had|tried|worn)|i (bought|ordered|paid|tried|used|switched)|after (a|\d+|one|two|three|a few) (days?|weeks?|months?)|changed my life|my (skin|hair|sleep|back|body|routine) (has|is|feels|looks)|as a (customer|user|buyer)|my own money|not (sponsored|an ad|paid))\b/i;
const OPINION = /^(honestly|personally|for me|to me|i (think|like|love|feel|reckon|guess)|i'm obsessed|okay so i (like|love)|what i (like|love))\b/i;

const sentences = (text) => String(text || "").replace(/\[pause[^\]]*\]/gi, " ").split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

// -> [{ sentence, kind: verified|marketing|unverified|opinion|experience|prohibited|unsupported|general, severity, why }]
function checkClaims(text, product, { experience = "" } = {}) {
  const verified = [...product.features, ...product.specs, product.price ? `price ${product.price}` : "", product.name, product.packaging].filter(Boolean);
  const backing = [...verified, ...product.approvedClaims, experience].filter(Boolean).map(norm);
  return sentences(text).map((sentence) => {
    const out = (kind, severity, why) => ({ sentence, kind, severity, why });
    const banned = product.prohibitedClaims.find((c) => norm(sentence).includes(norm(c)) || (words(c).length > 1 && covers(sentence, c) >= 0.75));
    if (banned) return out("prohibited", "fail", `matches a claim you prohibited: "${banned}"`);
    const m = sentence.replace(/’/g, "'").match(EXPERIENCE);
    if (m) {
      if (experience && covers(sentence, experience) >= 0.3) return out("experience", "info", "uses the experience you supplied and authorised");
      return out("unsupported", "fail", `"${m[0]}" presents a personal experience or purchase that was not supplied. Rewrite it, or add the authorised experience in the brief.`);
    }
    for (const [type, re] of RISKS) {
      const hit = sentence.match(re);
      if (!hit) continue;
      const term = norm(hit[0]);
      // supported only when a verified fact or approved claim says the same thing
      if (!backing.some((b) => b.includes(term) && covers(sentence, b) > 0)) return out("unsupported", "fail", `${type} claim "${hit[0]}" is not in the verified facts or approved claims`);
    }
    if (product.approvedClaims.some((c) => covers(sentence, c) >= 0.6)) return out("marketing", "info", "your approved marketing claim");
    if (verified.some((c) => c !== product.name && covers(sentence, c) >= 0.6)) return out("verified", "info", "a verified fact");
    const loose = product.unverified.find((c) => covers(sentence, c) >= 0.6);
    if (loose) return out("unverified", "warning", `based on unverified information: "${loose}"`);
    if (OPINION.test(sentence.replace(/’/g, "'"))) return out("opinion", "info", "creator opinion");
    return out("general", "info", "no factual claim recognised");
  });
}

// what the writer is told it may and may not say
function factSheet(product, { experience = "" } = {}) {
  const block = (title, items) => `${title}:\n${items.length ? items.map((x) => "- " + x).join("\n") : "- none"}`;
  return [`PRODUCT: ${product.name}${product.category ? ` (${product.category})` : ""}`, require("./say-name").sayRule(product),
    product.size ? `REAL SIZE: about ${product.size.height} cm${product.size.width ? ` by ${product.size.width} cm` : ""}.` : "",
    block("VERIFIED FACTS (may be stated)", [...product.features, ...product.specs, ...(product.price ? [`Price: ${product.price}`] : [])]),
    block("APPROVED MARKETING CLAIMS (may be stated as worded)", product.approvedClaims),
    block("UNVERIFIED (do not state as fact)", [...product.unverified, ...(product.description ? [product.description] : [])]),
    block("PROHIBITED (never say or imply)", product.prohibitedClaims),
    experience ? `AUTHORISED EXPERIENCE (the only personal experience that may be spoken): ${experience}` : "There is NO personal experience: never say or imply the speaker bought, used or tested it.",
    product.brand.guidelines ? `BRAND GUIDELINES: ${product.brand.guidelines}` : "",
    product.audience ? `AUDIENCE: ${product.audience}` : "", product.cta ? `CALL TO ACTION: ${product.cta}` : "",
  ].filter(Boolean).join("\n");
}

// the real price of one made product picture and its fidelity check together, in US dollars (the studio and the Ad Maker both use it)
const PRODUCT_PICTURE_USD = 0.08;
// reading the real label's printed words once (a small vision request), so every later picture is checked word by word
const LABEL_READ_USD = 0.01;

module.exports = { PRODUCT_PICTURE_USD, LABEL_READ_USD, IMAGE_KINDS, cleanProduct, checkClaims, factSheet, sentences, covers };
