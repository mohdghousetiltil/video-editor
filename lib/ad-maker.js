// The Ad Maker: a product link (any shop or brand page) or a product photo -> a finished UGC ad, by itself, inside one budget.
// It reads the page for the real product photo and facts, researches on the web what already sells this kind of product,
// builds the product sheet, picks a creator, has the writer draft three voice-note scripts and keeps the best one, then makes
// the creator-with-product picture, every clip, checks the spoken words (one remake at most), and joins the video.
// Every step goes through UGC Studio's own API (routes/studio.js), so its checks, prices and records apply as usual.
// The money is held here, not in a prompt: each paid step is priced first and refused if it would pass the budget.
// Used by Core: the make_product_ad tool shows a card, and "Make the ad" starts a run (POST /api/ad/run).
const crypto = require("crypto");
const { persistentMap } = require("./store");
const activity = require("./agent-activity");
const { isPublicUrl } = require("./fetchlink");
const bio = require("./influencer-bio");

// UGC Studio's note when a model refused the person and the shot was moved to another model (lib/ugc/service.js refusedShot)
const REFUSED_SWITCH = /refused this person\. Switched this shot to/i;
const LOOK = 0.01; // dollars kept for one clip check (a small vision request)
const TEXT = 0.12; // dollars kept for reading the page, the research and the writer (scripts are written by a strong creative model: lib/intelligence/text-router.js)
const PICTURE = require("./ugc/product").PRODUCT_PICTURE_USD; // one made picture of the product and its check (UGC Studio's PRODUCT_PICTURE_ESTIMATE); up to four are made: another angle, the back, a close detail, a studio hero shot
const PICTURE_KINDS = ["angle", "packaging", "detail", "studio"]; // the studio one is the premium hero shot (the end card starts from it)
const HOLDING = 0.07; // the creator-with-product picture (UGC Studio's START_FRAME_ESTIMATE)
const short = (v, n) => String(v == null ? "" : v).slice(0, n);
const money = require("./money");
const cr = (usd) => money.credits(usd); // 1 credit = A$0.01; costs are in US dollars as billed
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- reading a product page (pure, tested) ----------
const decode = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const absUrl = (u, base) => { try { return new URL(decode(u).trim(), base).href; } catch { return null; } };
function metaOf(html, key) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, "i"), tag = (html.match(re) || [])[0];
  return tag ? decode((tag.match(/content=["']([^"']*)["']/i) || [])[1] || "").trim() : "";
}
function productsIn(node, out = []) {
  if (Array.isArray(node)) { for (const n of node) productsIn(n, out); return out; }
  if (!node || typeof node !== "object") return out;
  const t = [].concat(node["@type"] || []).map(String);
  if (t.some((x) => /^(Product|ProductGroup|IndividualProduct)$/i.test(x))) out.push(node);
  if (node["@graph"]) productsIn(node["@graph"], out);
  if (node.mainEntity) productsIn(node.mainEntity, out);
  return out;
}
const imagesOf = (v) => [].concat(v || []).map((x) => (typeof x === "string" ? x : x && (x.url || x.contentUrl))).filter(Boolean);
// a price shops show without JSON-LD: the Open Graph price tags, itemprop, then Amazon's own price markup
function pagePrice(html) {
  const og = metaOf(html, "product:price:amount") || metaOf(html, "og:price:amount");
  if (og) return short(`${og} ${metaOf(html, "product:price:currency") || metaOf(html, "og:price:currency") || ""}`.trim(), 40);
  const m = html.match(/itemprop=["']price["'][^>]*content=["']([\d.,]+)["']/i) || html.match(/"priceAmount"\s*:\s*([\d.]+)/) || html.match(/class=["']a-offscreen["'][^>]*>\s*([^<\s][^<]{0,14})</);
  return m ? short(decode(m[1]).trim(), 40) : "";
}
/** What a product page says about itself: JSON-LD Product first, then Open Graph and the plain tags. */
function parseProductPage(html, pageUrl) {
  html = String(html || "");
  let product = null;
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { product = productsIn(JSON.parse(m[1].trim()))[0] || product; } catch {}
    if (product) break;
  }
  const offer = product && [].concat(product.offers || [])[0];
  const brand = product && (typeof product.brand === "string" ? product.brand : product.brand && product.brand.name);
  // shops without the standard tags keep the main photo in their own places (Amazon's hiRes and data-old-hires, itemprop, image_src)
  const own = [...html.matchAll(/"hiRes"\s*:\s*"(https:[^"]+)"/g), ...html.matchAll(/data-old-hires=["'](https:[^"']+)["']/g), ...html.matchAll(/itemprop=["']image["'][^>]*(?:content|src)=["']([^"']+)["']/g),
    ...html.matchAll(/<link[^>]+rel=["']image_src["'][^>]*href=["']([^"']+)["']/g)].map((m) => m[1]);
  const images = [...imagesOf(product && product.image), metaOf(html, "og:image"), metaOf(html, "og:image:secure_url"), metaOf(html, "twitter:image"), ...own]
    .filter((u) => String(u || "").trim()).map((u) => absUrl(u, pageUrl)).filter((u) => u && /^https?:/.test(u));
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").replace(/\s+/g, " ").trim();
  return {
    name: short(decode((product && product.name) || metaOf(html, "og:title") || title).trim(), 120),
    description: short(decode((product && product.description) || metaOf(html, "og:description") || metaOf(html, "description")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), 1500),
    brand: short(decode(brand || metaOf(html, "og:site_name")), 80),
    price: offer && offer.price ? short(`${offer.price} ${offer.priceCurrency || ""}`.trim(), 40) : pagePrice(html),
    images: [...new Set(images)].slice(0, 8),
    look: require("./ugc/bible").brandLook(html, pageUrl), // the brand's own colours and logo, for its Brand Bible (never guessed)
  };
}
/** The words a person would read on the page, without scripts, styles and menus. */
function visibleText(html, max = 6000) {
  return decode(String(html || "").replace(/<(script|style|noscript|svg|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, max);
}
/** The creator for the ad: the one named, else the best suited to who the product is for (a man for a product for men, a woman for a product for women), then the one with the most poses. */
function pickCreator(creators, want = "", aud = null) {
  const ok = (creators || []).filter((c) => c && c.hasImage), w = String(want || "").toLowerCase().trim();
  const named = w && (ok.find((c) => String(c.id) === String(want)) || ok.find((c) => String(c.name || "").toLowerCase().includes(w)));
  if (named) return named; // the one they chose stays, whatever the product
  const suited = aud && aud.gender !== "any" ? bio.rank(ok, aud).list.filter((r) => r.fit !== "no").map((r) => ok.find((c) => c.id === r.id)) : [];
  const pool = suited.length ? suited : ok;
  return pool.slice().sort((a, b) => (b.references || []).length - (a.references || []).length)[0] || null;
}
// the ad styles Core offers, each a format UGC Studio already builds; the first is the default
const STYLES = { hybrid: "Story ad", talk: "Talking with the product", first_impressions: "First impressions", demo: "Demonstration", problem_solution: "Problem and solution" };
const styleOf = (v) => (STYLES[v] ? v : "hybrid");
/** What stops a joined ad being called ready: [] when it passes. done: the project view after joining; critical: what the clip checks left wrong. */
function readyCheck(done = {}, seconds = 0, critical = []) {
  const shots = (done.shots || []).filter((s) => s.id), out = [];
  const secs = Number(done.render && done.render.seconds) || 0;
  // a little longer is fine when the script needs it (lib/ugc/director.js overBy); short is not
  if (seconds > 0 && secs && (secs < seconds - 1 || secs > seconds + require("./ugc/director").overBy(seconds) + 1)) out.push(`it is ${secs.toFixed(1)} s, not the ${seconds} s asked for`);
  const missing = shots.filter((s) => s.source === "video" && !s.clip);
  if (missing.length) out.push(`${missing.length} shot${missing.length > 1 ? "s have" : " has"} no clip`);
  const twice = require("./ugc/director").duplicateLines(shots);
  if (twice.length) out.push(`a line is said twice ("${short(twice[0].text, 50)}")`);
  // "in use" is read from what a filmed shot shows and says, not only its kind: a lifestyle shot of the creator massaging the foam in is use
  // (the real 10 s Cetaphil run of 1 January 2027 was held for this with the use plainly on screen)
  const USE = /\b(hands?|put|appl\w*|uses?|using|open\w*|glid\w*|on the|massag\w*|rub\w*|wash\w*|rins\w*|spray\w*|pump\w*|squeez\w*|lather\w*|foam\w*|swip\w*|dab\w*|pour\w*|sip\w*|wear\w*|brush\w*|cleans\w*|spread\w*)\b/i;
  const inUse = (s) => ["demo", "unboxing"].includes(s.type) || (s.productInteraction && USE.test(s.productInteraction)) || (s.source === "video" && !["closeup", "detail", "endcard", "narration"].includes(s.type) && USE.test([s.movement, s.body, s.gestures, s.dialogue, s.narration].join(" ")));
  if (shots.length && !shots.some(inUse) && shots.some((s) => s.source === "video")) out.push("no shot shows the product being used");
  return [...out, ...critical];
}
/** The concept the owner named in an approval note: its number ("2", "the second") or its kind ("premium"); -1 when none is named. */
function chosenConcept(note, scripts = []) {
  const t = String(note || "").toLowerCase();
  if (!t.trim()) return -1;
  const words = { first: 0, one: 0, second: 1, two: 1, third: 2, three: 2 };
  const m = t.match(/\b([1-3])\b/) || t.match(/\b(first|second|third|one|two|three)\b/);
  const i = m ? (/\d/.test(m[1]) ? Number(m[1]) - 1 : words[m[1]]) : scripts.findIndex((s) => s.concept && s.concept.type && (t.includes(s.concept.type) || (s.concept.type === "emotional" && /emotion|story/.test(t)) || (s.concept.type === "direct" && /direct|response/.test(t)) || (s.concept.type === "premium" && /premium|showcase|luxur/.test(t))));
  return i >= 0 && i < scripts.length ? i : -1;
}
/** The best of the writer's scripts: no line that breaks the product facts, then the length closest to the middle of the range. */
function pickScript(scripts, [lo, hi]) {
  const mid = (lo + hi) / 2, score = (s) => ((s.claims || []).some((c) => c.severity === "fail") ? 1000 : 0) + Math.abs((Number(s.seconds) || mid) - mid);
  let best = -1;
  (scripts || []).forEach((s, i) => { if (best < 0 || score(s) < score(scripts[best])) best = i; });
  return best;
}
const PLACES = ["one_hand", "two_hands", "table", "floor", "vehicle"];
/** The facts the writer may use, from the page only: an answer from the model is cleaned to the product fields. */
// the same product page, whatever tracking was added to the link
const sameLink = (a, b) => { const n = (u) => { try { const x = new URL(String(u)); return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase(); } catch { return String(u || "").toLowerCase(); } }; return !!a && !!b && n(a) === n(b); };
// the product picks the form: a product about the person (beauty, hair, fashion, jewellery, fragrance) shows the creator's face;
// anything else is told with hands and the product in one real place, with no face, so there is no likeness to lose
const PERSONAL = /\b(beauty|skin ?care|skincare|serum|cream|lotion|moisturi[sz]er|sunscreen|cleanser|make-?up|cosmetic|lipstick|mascara|foundation|hair|shampoo|conditioner|fragrance|perfume|cologne|fashion|cloth(es|ing)|apparel|dress|shirt|t-shirt|hoodie|jacket|jeans|wear|jewel(le)?ry|necklace|earrings?|ring|bracelet|sunglasses|glasses|eyewear|shoes?|sneakers?|heels|boots|nail|razor|shaver|toothbrush|teeth|whitening|fitness|workout|gym|supplement|protein)\b/i;
const facelessOf = (f = {}) => !PERSONAL.test([f.category, f.name, f.description].join(" "));
// How a real creator shows each kind of product: the ad SHOWS the product being used the way it is really used, it never just holds it up and talks.
// The fact reader picks the kind from the photo and writes this product's own actions; the playbook is the floor under them.
const SHOWCASE = {
  vehicle: "Walk all the way round it: the front, a three-quarter view, the side, the back. Open a door and get in: the seats, the dashboard, the steering wheel, the screen, the boot. Start it and drive a short way.",
  beauty: "Put it on, on camera: the product on the fingers or the applicator, then on the face, lips, skin or hair, blended in, and the result seen in a mirror or close to the lens. The texture is clearly seen: a cleanser's foam white and thick in the hands and on the skin, with real water, a cream's swirl on the fingertips. One step per shot.",
  fashion: "Wear it: put it on, a turn in front of a mirror, the fit and how it moves, a close look at the material, the stitching or the clasp. Clothes are tried on over what the person already wears, or with a plain base layer (tank top, sports bra or undershirt, and shorts) kept on: never nude, topless or bare, for anyone. A cap or hat goes on or off in one smooth move with the same hair and face.",
  home_decor: "Place it in the room: carry it in, set it down in its spot, step back to show the room with it, then a close look at the material and detail, and the light on it.",
  toy: "Excited the moment it is unwrapped, then really playing with it: switching it on, making it move, light up or make its sound, and laughing at what it does.",
  book: "Hold the cover up to the camera, open it, flip through the pages, stop on a page to read a line, look up amazed at how good the story is, and hug the book.",
  food_drink: "Open it, pour or plate it, smell it, take a real bite or sip, and the honest first reaction.",
  tech: "Switch it on and use it for what it does: the screen lighting up, the button pressed, the sound, the result it makes, held at the size it really is in the hand.",
  kitchen: "Cook or prepare with it: food going in, it working, the result coming out and served.",
  fitness: "Work out with it: set it up, a few real moves with it, breathing hard, the result on the body or the screen.",
  pet: "With the pet: the pet sniffs it, uses it, eats or plays, the owner's smile.",
  tool: "Do the job with it: before, the tool at work up close, after.",
  other: "Use it for its real purpose on camera, from opening it to the moment it works, with a close look at the parts that matter.",
};
const KIND_WORDS = [["toy", /\b(toys?|plush|lego|doll|fidget|puzzle|board game|rc|remote control|action figure|kids?)\b/i], ["vehicle", /\b(car|suv|sedan|hatchback|truck|ute|motorbike|motorcycle|scooter|e-?bike|vehicle)\b/i], ["book", /\b(book|novel|paperback|hardcover|memoir|comic)\b/i],
  ["beauty", /\b(serum|cream|cleanser|face ?wash|toner|lotion|body ?wash|exfoliant|micellar|face mask|lipstick|lip ?gloss|mascara|foundation|blush|skincare|skin care|moisturi[sz]er|sunscreen|perfume|fragrance|shampoo|conditioner|hair oil|makeup|make-up|cosmetics?|nail polish)\b/i],
  ["home_decor", /\b(lamp|vase|rug|cushion|throw|candle|wall art|decor|planter|sofa|armchair|coffee table|shelf|curtain|bedding)\b/i],
  ["fashion", /\b(dress|shirt|t-?shirt|jacket|hoodie|jeans|shoes?|sneakers?|boots?|handbag|watch|ring|necklace|bracelet|earrings?|sunglasses|hat|jewell?ery)\b/i],
  ["kitchen", /\b(blender|air fryer|frying pan|cookware|knife set|kettle|coffee maker|toaster|stand mixer)\b/i], ["food_drink", /\b(snack|chocolate|coffee beans|tea|drink|juice|protein powder|sauce|candy)\b/i],
  ["fitness", /\b(dumbbells?|kettlebell|yoga mat|resistance bands?|treadmill|fitness|gym)\b/i], ["pet", /\b(dog|cat|pet|puppy|kitten)\b/i], ["tool", /\b(drill|screwdriver|wrench|saw|toolkit)\b/i],
  ["tech", /\b(phone|laptop|macbook|tablet|headphones?|earbuds|speaker|camera|projector|charger|monitor|keyboard|mouse|console|smartwatch|gadget)\b/i]];
/** The kind of product, for its showcase: the reader's own answer when it gave one, else from its words. */
function kindOf(f = {}) {
  if (SHOWCASE[f.kind]) return f.kind;
  if (f.place === "vehicle") return "vehicle";
  const t = [f.category, f.name, f.description].join(" ");
  for (const [k, re] of KIND_WORDS) if (re.test(t)) return k;
  return "other";
}

// the real size the reader saw in the photo (a lipstick about 8 cm tall, 2 cm wide); nothing when it did not say
const sizeOf = (v) => { const cm = (x) => (Number.isFinite(+x) && +x > 0 && +x < 1000 ? Math.round(+x * 10) / 10 : null); const h = cm(v && v.height), w = cm(v && v.width); return h ? { height: h, ...(w ? { width: w } : {}) } : null; };
function cleanFacts(o = {}, page = {}) {
  const list = (v, n) => (Array.isArray(v) ? v : []).map((x) => short(String(x || "").replace(/\s+/g, " ").trim(), 200)).filter(Boolean).slice(0, n);
  return {
    name: short(o.name || page.name, 80).trim(), category: short(o.category, 60).trim(), description: short(o.description || page.description, 1500).trim(),
    audience: short(o.audience, 200).trim(), price: short(o.price || page.price, 60).trim(), packaging: short(o.packaging, 300).trim(),
    pain: short(o.pain, 200).trim(), segments: (Array.isArray(o.segments) ? o.segments : []).slice(0, 3).map((x) => ({ who: short(x && x.who, 120), pain: short(x && x.pain, 160), motive: short(x && x.motive, 160), objection: short(x && x.objection, 160) })).filter((x) => x.who), works: short(o.works, 200).trim(), home: short(o.home, 200).trim(), moments: list(o.moments, 3),
    place: PLACES.includes(o.place) ? o.place : "one_hand", for: /^(men|women|everyone)$/.test(String(o.for || "").toLowerCase().trim()) ? String(o.for).toLowerCase().trim() : "everyone", features: list(o.features, 8), brand: short(o.brand || page.brand, 80).trim(),
    looks: short(o.looks, 300).trim(), showcase: list(o.showcase, 4), kind: kindOf(o),
    say: short(o.say, 80).replace(/["“”]/g, "").trim(), size: sizeOf(o.size_cm),
    use: list(o.use, 5), area: short(o.area, 80).trim(), feel: short(o.feel, 200).trim(), shop: short(o.shop || page.shop, 60).trim(),
    usps: list(o.usps, 3).map(sceneOnly).filter(Boolean), positioning: sceneOnly(short(o.positioning, 200)),
  };
}

const FACTS_PROMPT = "You turn a product page into the facts a UGC ad may use. Use ONLY what the page, the notes or the photo state: never invent features, results, ingredients, reviews or claims. " +
  "LOOK AT THE PHOTO FIRST and know the real object before reading any words: what it is, its true size next to a hand, its shape, colours, parts, what opens, what lights up, what is inside. When the text and the photo disagree, the photo is right. " +
  "Then decide how a real person would SHOW this exact product on camera so a viewer understands it: never only holding it up and talking. A car is walked round from every angle and sat in; a beauty product is put on the skin on screen; home decor is placed and shown in the room; a toy is unwrapped with excitement and played with; a book is opened, read and reacted to for its story. " +
  'First think of 2 or 3 different groups of buyers (who they are, their problem, why they would buy, what would stop them) and pick the ONE the page and photo fit best: never "everyone". audience, pain, moments and works describe that one group. ' +
  "Then name what makes THIS product worth buying over the usual kind (its selling points, only ones the page or photo show) and where it sits against the usual alternatives (cheaper, premium, easier, gentler...), in plain words and without claims the page does not make. " +
  'Answer with JSON only: {"usps":["up to 3 selling points the page or photo show, a few words each"],"positioning":"one plain sentence: where it sits against the usual alternatives","segments":[{"who":"","pain":"","motive":"","objection":""}],"name":"short product name, at most 6 words","say":"the name as it is said out loud, whole words (a name written M·A·Cximal or MACximal is said Macximal; a brand written MAC is said Mac); spell letters out only when the brand itself says them as letters","size_cm":{"height":0,"width":0},"brand":"","category":"","description":"one or two plain sentences","audience":"one specific kind of person who would buy it","pain":"the everyday moment that person has before owning it, one short line they would recognise","moments":["2 or 3 real places and moments it is used in, each one short line a camera could film: where, when, who"],"home":"the ONE real place the whole ad is filmed in, where this buyer really uses it: the room or spot, the surface, the light and two or three real things around (a bed with a sheepskin throw in soft morning window light)","works":"what you can SEE the product do when it is working, one short line (a projector throws a movie on a wall; a bottle keeps ice; a cream absorbs into skin)","price":"","packaging":"","place":"one_hand|two_hands|table|floor|vehicle (how it is held or shown: a phone, bottle or tube is one_hand; a box or bag two_hands; a lamp or speaker table; a chair or bike floor; a car vehicle)","for":"men|women|everyone (who it is made for: everyone unless the page says it is for men or for women)","features":["up to 8 short facts, each stated by the page"],"kind":"vehicle|beauty|fashion|home_decor|toy|book|food_drink|tech|kitchen|fitness|pet|tool|other (the kind of product, judged from the photo)","looks":"what the photo shows, one line: the object, its size next to a hand, shape, colours, parts, what opens or lights up","showcase":["3 or 4 short actions a camera films, in order, showing THIS product the way it is really used and understood (for a car: walk round the front, side and back; open the door and show the seats and dashboard; start it and drive)"],"use":["the OWN directions of the page for use, 3 to 5 short steps a camera can film, in order: how it is opened (twist the cap, press the pump, the dropper), how much is taken and onto what (a pea-size amount onto the fingertips), where on the body it goes, how it is worked in. Empty if the page gives none"],"area":"the part of the body or the place it is used on, as the page says (face and neck, under the eyes, lips, scalp, hands); empty if none","feel":"how it feels or looks right after use, only in the words of the page (light, absorbs fast, no sticky layer, a dewy finish); empty if the page says nothing","shop":"the shop or brand site it is sold on, as named on the page or in the link (Sephora, the brand site)"}';
/** What the fact reader is given: the page, the web notes, and the photo when one was sent. */
function factsInput(j, page, text, web) {
  const words = [j.link ? "LINK: " + j.link : "", page.name ? "TITLE: " + page.name : "", page.brand ? "BRAND: " + page.brand : "", page.price ? "PRICE: " + page.price : "",
    page.description ? "DESCRIPTION: " + page.description : "", text ? "PAGE TEXT: " + text : "", web ? "WEB NOTES: " + web : "",
    j.photo ? "A photo of the product is attached: use it for what the product looks like." + (j.link ? "" : " There is no page, so keep the features to what the photo plainly shows.") : ""].filter(Boolean).join("\n\n");
  return j.photo ? [{ type: "text", text: words }, { type: "image_url", image_url: { url: j.photo } }] : words;
}

/** Who it is for and how it is really used, said to the writer: the hook shows the pain, the demo shows what it visibly does, everyday shots happen in those moments. */
// the brief describes scenes, never claims: words the claim check would block are taken out so the writer cannot copy them into a line
const SCENE_ONLY = /\b(instantly|instant|overnight|permanent(ly)?|proven|visibly|guaranteed?|best|fastest|cheapest|strongest|better than|number one|viral|best[- ]?selling)\b ?/gi;
const sceneOnly = (x) => String(x || "").replace(SCENE_ONLY, "").replace(/\s{2,}/g, " ").trim();
function angleNotes(f = {}) {
  const pain = sceneOnly(f.pain), works = sceneOnly(f.works), moments = (f.moments || []).map(sceneOnly).filter(Boolean);
  // what the product really is and how it is shown come first: the brief's notes are cut at 2400 characters
  const known = f.name || f.category || f.looks || (f.showcase || []).length; // nothing known about the product: nothing said
  const use = (f.use || []).map(sceneOnly).filter(Boolean), personal = kindOf(f) === "beauty";
  // the real way it is used, from the page itself, comes first: a beauty ad is the persona opening it, taking it in hand, putting it on the right place and the feel after
  return [use.length ? `REAL USE (the page's own directions; film these steps, one per shot, as written): ${use.join("; ")}.` : "",
    personal ? `BEAUTY STORY, in this order, one beat per shot: where it is from${f.shop ? ` (${sceneOnly(f.shop)})` : ""} and the moment before it; the pack opened in the hands (cap off, pump pressed or dropper filled); the product on the fingertips, its texture seen; put on ${f.area ? sceneOnly(f.area) : "the right place"} and worked in; the fingers on the skin after, ${f.feel ? `the feel the page describes (${sceneOnly(f.feel)})` : "the finish seen up close"}; the call to action with it in hand.` : "",
    known && `HOW TO SHOW IT (the shots must show these, in this order, never just holding it up): ${(f.showcase || []).length ? f.showcase.map(sceneOnly).join("; ") + ". " : ""}${SHOWCASE[kindOf(f)]}`,
    f.looks ? `WHAT IT REALLY IS (from the photo, trust this over the page's words): ${sceneOnly(f.looks)}.` : "",
    f.audience ? `BUYER: ${sceneOnly(f.audience)}.` : "", pain ? `THEIR MOMENT BEFORE IT (use for the hook): ${pain}.` : "",
    works ? `WHAT IT VISIBLY DOES (show it working in the demo shot; a scene to film, not a claim to say): ${works}.` : "",
    (f.usps || []).length ? `WHY THIS ONE (selling points to SHOW, each in a picture, never a claim beyond the fact sheet): ${f.usps.map(sceneOnly).join("; ")}.` : "",
    f.positioning ? `WHERE IT SITS (shapes the concept's tone, never said as a comparison with a named rival): ${sceneOnly(f.positioning)}.` : "", moments.length ? `REAL MOMENTS OF USE (put the everyday shots here): ${moments.join("; ")}.` : ""].filter(Boolean).join(" ");
}

// ---------- reading the open web safely (also used by lib/effects.js) ----------
/** A page or picture from the open web: public addresses only (each redirect is checked too), a size cap and a time cap. */
function webReader(fetchImpl = fetch) {
  async function getPublic(link, { maxBytes, accept }) {
    let url = link;
    for (let hop = 0; hop < 5; hop++) {
      if (!isPublicUrl(url)) throw new Error("That link is not a public web address.");
      const r = await fetchImpl(url, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36", Accept: accept, "Accept-Language": "en" }, signal: AbortSignal.timeout(20000) });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), url).href; continue; }
      if (!r.ok) throw new Error("The page answered " + r.status);
      const size = Number(r.headers.get("content-length")) || 0;
      if (size > maxBytes) throw new Error("too big");
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > maxBytes) throw new Error("too big");
      return { buf, type: (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), url };
    }
    throw new Error("Too many redirects.");
  }
  async function photoFrom(urls) {
    for (const u of urls) {
      try {
        const g = await getPublic(u, { maxBytes: 7 * 1048576, accept: "image/jpeg,image/png,image/webp,image/*;q=0.5" });
        const kind = /jpe?g/.test(g.type) ? "jpeg" : /png/.test(g.type) ? "png" : /webp/.test(g.type) ? "webp" : null;
        if (kind && g.buf.length > 4000) return `data:image/${kind};base64,` + g.buf.toString("base64");
      } catch {}
    }
    return null;
  }

  return { getPublic, photoFrom };
}

// ---------- the run ----------
function createAdMaker({ file, base, ask, learn = () => null, balance = async () => null, limits = async () => null, notify = async () => {}, fetchImpl = fetch, pollMs = 5000, now = Date.now, wait = sleep, productions = null, spentFor = null }) {
  const space = require("./space");
  // the real spend of a run, from the spending log rows tagged with its id (lib/spend.js runTotal): the budget never counts less than that
  const sync = (j) => { if (!spentFor) return; try { const real = Number(spentFor(j.id)) || 0; if (real > (j.spent || 0) + 1e-9) { j.spent = +real.toFixed(6); jobs.set(j.id, j); jobs.flush(); } } catch {} };
  const jobs = persistentMap(file, { max: 100 });
  const save = (j) => { jobs.set(j.id, j); jobs.flush(); };
  // A restart (Commercial Director audit, step 1.3). A run that had filmed every shot and was joining carries on: the join and the final
  // gate cost nothing, so they are simply done again. A run cut off earlier is closed with exactly where it stopped and what it spent:
  // a shot that may already be at the provider is never sent again by itself (it may be charged), the way lib/bgrun.js treats scenes.
  const resumable = [];
  for (const j of jobs.values()) {
    if (!["reading", "making"].includes(j.status)) continue;
    if (j.resume && j.resume.project && j.resume.headers) { resumable.push(j); continue; }
    j.status = "failed"; j.headers = undefined;
    j.error = `The server restarted during the ad, at "${j.stage || j.step || "the start"}" with ${cr(j.spent || 0)} credits used. Nothing was sent again, so nothing is charged twice. What was made is in UGC Studio.`;
    jobs.set(j.id, j);
  }
  const view = (j) => ({ id: j.id, status: j.status, step: j.step || "", title: j.title || "", ...(j.concept ? { concept: j.concept } : {}), credits: j.credits, spent: cr(j.spent || 0), url: j.url || null, project: j.project || null, error: j.error || null, note: j.note || "", ...(j.forced ? { forced: j.forced } : {}), link: j.link || "", stages: j.stages || [], known: !!j.known, intel: j.intel || null, review: !!j.review, waiting: j.waiting || null });
  // the production record (lib/production.js, Nova Film Director Phase 1) follows the run: it never changes what the run does, and a
  // record that can't be written never stops an ad
  const P = require("./production");
  const followRecord = (j, fn) => { if (!productions) return; try { productions.change(j.id, fn); } catch (e) { console.warn("production record:", e.message); } };
  const end = (j, status, x = {}) => { sync(j); Object.assign(j, { status, endedAt: now(), step: "" }, x); delete j.photo; delete j.resume; save(j); followRecord(j, (r) => { if (j.title) r.title = j.title; P.finish(r, status, { spentUsd: j.spent || 0, note: x.error || x.note || "" }); }); }; // the asker's sign-in is not kept once the run is over

  const { getPublic, photoFrom } = webReader(fetchImpl);

  async function start(b, { who, headers = {} }) {
    const link = short(b.link, 2000).trim(), key = /^[\w-]{6,80}$/.test(b.key || "") ? b.key : null;
    const photo = typeof b.photo === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.photo) && b.photo.length < 9e6 ? b.photo : null;
    const old = key && [...jobs.values()].find((j) => j.who === who && j.key === key); if (old) return view(old); // the same tap twice makes one ad
    if (!link && !photo) throw Object.assign(new Error("Send a product link or a product photo."), { status: 400 });
    if (link && !isPublicUrl(link)) throw Object.assign(new Error("That link is not a public web address."), { status: 400 });
    const credits = Math.round(Number(b.credits));
    if (!(credits >= 50 && credits <= 3000)) throw Object.assign(new Error("Set a budget between 50 and 3,000 credits."), { status: 400 });
    if ([...jobs.values()].filter((j) => j.who === who && ["reading", "making"].includes(j.status)).length >= 2) throw Object.assign(new Error("Two ads are already being made. Wait for one to finish."), { status: 429 });
    const j = { id: "a" + crypto.randomBytes(6).toString("hex"), who, key, link, credits, spent: 0, seconds: [10, 15, 20, 30].includes(Number(b.seconds)) ? Number(b.seconds) : 15,
      creator: short(b.creator, 60), style: styleOf(b.style), ...(b.review === true ? { review: true } : {}), title: "", status: "reading", step: "Starting", createdAt: now(), photo, ...(/^[\w.\/-]{3,80}$/.test(b.model || "") ? { model: b.model } : {}) }; // a model Core or a test asks for; UGC Studio keeps its own if it doesn't know it
    save(j);
    if (productions) { try { productions.open({ ref: j.id, kind: "ad", who, title: link || "Product photo" }); } catch (e) { console.warn("production record:", e.message); } }
    followRecord(j, (r) => { P.putArtefact(r, "brief", { link: link || null, photo: !!photo, seconds: j.seconds, credits, style: j.style }, { by: "owner" }); P.note(r, "started", { via: "card", credits, review: !!j.review }); });
    const own = {}; for (const k of ["x-proxy-key", "cookie", "x-vd0-role"]) if (headers[k]) own[k] = String(headers[k]);
    space.withRun(j.id, () => run(j, own)).catch((e) => console.error("ad maker:", e.message));
    return view(j);
  }

  async function run(j, headers) {
    let me = null, budget = money.usdOf(j.credits);
    const step = (text, agent = "orchestrator") => { if (me) me.end(); me = activity.begin(agent, "working", text); j.step = text; save(j); };
    // each main stage keeps its own result: completed, completed with a warning, failed, skipped (and retrying while a shot is remade)
    j.stages = j.resume ? (j.stages || []) : [];
    const cur = () => j.stages[j.stages.length - 1];
    const stage = (name) => { sync(j); const c = cur(); if (c && c.status === "running") c.status = "completed"; j.stages.push({ name, status: "running" }); j.stage = name; save(j); followRecord(j, (r) => P.note(r, "run_stage", { name })); };
    const warn = (note) => { const c = cur(); if (c) { c.status = "warning"; c.note = short(note, 200); save(j); } };
    const skip = (name, note) => { const c = cur(); if (c && c.status === "running") c.status = "completed"; j.stages.push({ name, status: "skipped", note: short(note, 200) }); save(j); };
    const stopped = () => { if (j.stop) throw Object.assign(new Error("Stopped."), { stopped: true }); };
    // review: the owner sees the pictures and then every filmed shot, and answers ok or a note to remake it, before the ad is joined.
    // Only when the run asked for it (a test, or Core when the owner says so); otherwise nothing here waits
    const approval = async (what, items) => {
      if (!j.review) return { ok: true };
      j.answer = null; j.waiting = { what, items, at: now() }; step(what === "pictures" ? "Waiting for you to approve the pictures" : what === "concept" ? "Waiting for you to choose the concept" : `Waiting for you to approve ${items[0] ? "shot " + items[0].n : "the shot"}`); save(j);
      for (;;) { stopped(); if (j.answer) break; if (now() - j.waiting.at > 24 * 3600e3) throw new Error("No answer for a day, so the ad stopped. What was made is in UGC Studio."); await wait(Math.min(pollMs, 2000)); }
      const a = j.answer; j.answer = null; j.waiting = null; save(j); return a;
    };
    const call = async (method, p, body, ms = 200000) => {
      let r;
      try { r = await fetchImpl(base() + p, { method, headers: { "Content-Type": "application/json", ...headers, "x-vd0-run": j.id }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) }); }
      catch (e) { throw Object.assign(new Error(e.name === "TimeoutError" || /abort/i.test(e.message) ? `UGC Studio took longer than ${Math.max(1, Math.round(ms / 60000))} min at "${j.stage || p}"` : "UGC Studio could not be reached: " + e.message), { timeout: true }); }
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(short(x.error || p + " answered " + r.status, 240)), { status: r.status, price: x.price });
      return x;
    };
    const studio = (method, p, body, ms) => call(method, "/api/studio/" + p, body, ms);
    // nothing is paid if it would pass the budget; text calls are covered by the amount kept for them
    const pay = (usd, what) => { sync(j); if (j.spent + usd > budget + 1e-9) throw new Error(`${what} would take the ad past your ${j.credits} credit budget (${cr(j.spent)} used so far). It stopped there; what was made is in UGC Studio`); j.spent += usd; save(j); };
    const think = async (messages, web) => { const r = await ask({ messages, web, job: "research", budgetLeft: budget - j.spent }); j.spent += Number(r.cost) || 0; save(j); return String(r.text || ""); };
    // what this ad taught about the product, kept on it for the next ad (lib/ugc/service.js noteAd)
    const issues = [], critical = []; // critical: what is still wrong in a clip after its one remake; the ad is not called ready with any
    let hook = "", scriptText = "";
    if (j.resume) { hook = j.resume.hook || ""; scriptText = j.resume.script || ""; issues.push(...(j.resume.issues || [])); critical.push(...(j.resume.critical || [])); }
    const remember = (outcome, error = "") => { if (j.brand) studio("POST", "brands", { name: j.brand, memory: [{ outcome, product: j.title, concept: (j.concept && j.concept.type) || "", note: short(error, 200) }] }).catch(() => {}); if (j.productId) studio("POST", `products/${j.productId}/memory`, { outcome, hook, script: scriptText, issues, error, seconds: j.seconds, credits: cr(j.spent || 0) }).catch(() => {}); };
    const json = (t) => { try { return JSON.parse(String(t).match(/\{[\s\S]*\}/)[0]); } catch { return null; } };
    // 9. the edit and the final gate, on their own so a run that was joining when the server restarted can carry on from here
    const joinAndGate = async (pid, bits) => {
      stage("Joining");
      step("Joining the ad");
      await studio("POST", `projects/${pid}/assemble`, {});
      const t1 = now();
      let done;
      for (;;) {
        const w = await studio("GET", "projects/" + pid);
        if (w.render && w.render.status === "Completed") { done = w; break; }
        if (w.render && w.render.status === "Failed") throw new Error("Joining the ad failed: " + short(w.render.error || "", 200));
        if (now() - t1 > 15 * 60000) throw new Error("Joining the ad took too long. The clips are in UGC Studio.");
        await wait(pollMs);
      }
      // the final gate (learnt from a lipstick ad that came out short, with one line twice and a name said letter by letter): the ad is
      // called ready only when it is the length asked, every planned shot has its clip, no line is said twice, the product is shown being
      // used, and nothing critical is still wrong after the remakes. Otherwise it is kept in UGC Studio and the run says what to fix.
      const gate = readyCheck(done, j.seconds, critical);
      if (gate.length) {
        // a critical fault holds this cut in UGC Studio: it cannot be exported or posted until the shot is fixed and the ad joined again
        try { await studio("POST", `projects/${pid}/hold`, { reasons: gate }); } catch (e) { if (e.stopped) throw e; }
        remember("failed", gate.join("; "));
        followRecord(j, (r) => { P.putArtefact(r, "cut", { url: done.render.url }, { by: "nova" }); P.hold(r, gate.join("; ")); });
        end(j, "failed", { url: done.render.url, error: short("Joined, but not ready: " + gate.join("; ") + ". It's in UGC Studio to fix.", 300) });
        notify(j.who, { title: "Your ad needs a fix", body: short(gate[0], 120), url: "/scripts" }).catch(() => {});
        return;
      }
      // the Quality Index and the commercial review on the finished cut (Phase 3): recorded for Nova and the owner, never a new step
      followRecord(j, (r) => { const Q = require("./quality-index"); const lines = String(scriptText || "").split(/(?<=[.!?])\s+/).filter(Boolean);
        const review = Q.commercialReview({ hookWords: hook, lines }); P.putArtefact(r, "cut", { url: done.render.url }, { by: "nova" });
        P.note(r, "quality", { index: Q.index({ commercial: review, ...(Number(done.render.seconds) > 0 ? { pacing: { seconds: Number(done.render.seconds), asked: j.seconds } } : {}) }).score, review: review.map((x) => ({ q: x.key, a: x.answer, e: x.evidence })) });
        // the delivery package's manifest (Phase 4): what is ready and whether it may be delivered; posting stays its own tap
        const V = require("./delivery"), prov = V.provenance([{ kind: "voice", terms: "elevenlabs" }, { kind: "persona", terms: "generated" }, { kind: "product_photo", terms: j.link ? "brand_page" : "owner_upload" }]);
        const pk = V.pack(r, { master: done.render.url, qc: { hold: false, hard: [] }, provenance: prov, cost: P.budgetCard(r) }); P.note(r, "delivery", { deliverable: pk.deliverable, ready: pk.items.filter((i) => i.ready).map((i) => i.key), blockers: pk.blockers }); });
      if (cur() && cur().status === "running") cur().status = "completed";
      remember("ready");
      const open = done.qc && done.qc.open ? [`${done.qc.open} to review in Studio`] : [];
      end(j, "done", { url: done.render.url, note: [...bits, ...open].join(" · ") + ". Mark it as AI when you post." });
      notify(j.who, { title: "Your ad is ready", body: j.title, url: "/scripts", file: done.render.url }).catch(() => {});
    };
    try {
      if (j.resume) { step("Carrying on after a restart: joining the ad"); return await joinAndGate(j.resume.project, j.resume.bits || []); }
      const have = await balance().catch(() => null);
      if (have != null && have < j.credits) throw new Error(`Only ${Math.floor(have)} credits are left and this ad may use up to ${j.credits}. Nothing was made.`);
      const r0 = await limits().catch(() => null);
      if (r0 && money.aud(r0.usd) * 100 < j.credits - 0.5) { // a spending limit lower than the card's cap: the ad keeps inside what the limit leaves
        const left = Math.floor(money.aud(r0.usd) * 100);
        if (left < 50) throw new Error(`Your ${r0.name} leaves ${Math.max(0, left)} credits, too few for an ad. Nothing was made. Raise the limit in Settings.`);
        j.credits = left; budget = money.usdOf(left); save(j);
      }

      // 1. the product: the page itself, and the web when the page says too little or will not open for a server
      // product memory: a product made before (same link, or the same name) is recognised, and what was learnt about it is used
      stage("Product");
      step("Reading the product page");
      const known0 = j.link ? await studio("GET", "products").then((x) => (x.products || []).find((p) => (p.links || []).some((l) => sameLink(l, j.link)))).catch(() => null) : null;
      let page = { name: "", description: "", brand: "", price: "", images: [] }, text = "", pageError = "";
      if (j.link) {
        try { const g = await getPublic(j.link, { maxBytes: 4 * 1048576, accept: "text/html,application/xhtml+xml" }); const html = g.buf.toString("utf8"); page = parseProductPage(html, g.url); text = visibleText(html); }
        catch (e) { text = ""; pageError = e.message; }
      }
      stopped();
      const thin = !page.name || !page.images.length || (text.length < 400 && !page.description); // no photo on the page counts as thin: the web finds one
      // known product and the page says little (or would not open): its stored facts and photo are used, nothing is paid to look again
      const useMemory = known0 && known0.name && (thin || pageError);
      const web = useMemory ? "" : j.link && thin ? await think([{ role: "system", content: "Find the product at the link on the web. Report only what sellers or reviews state about it. Under 200 words: what it is, the brand, what it does, its main features, who it is for, its price, and a direct link to a clear product photo if you find one." }, { role: "user", content: j.link }], true) : "";
      // the reader looks at the real product, not only the words: the page's own photo goes with the text (the same photo is used below)
      const seen = !useMemory && !j.photo && page.images.length ? await photoFrom(page.images.slice(0, 3)) : null;
      const facts = useMemory ? cleanFacts({ ...known0, brand: (known0.brand && known0.brand.guidelines || "").replace(/^Brand:\s*/, "") }, {})
        : cleanFacts(json(await think([{ role: "system", content: FACTS_PROMPT }, { role: "user", content: factsInput(seen ? { ...j, photo: seen } : j, page, text, web) }], false)) || {}, page);
      if (useMemory) warn(pageError ? "The page did not open, so what I learnt about this product before was used." : "The page said little, so what I learnt about this product before was used.");
      if (!facts.shop && j.link) { try { facts.shop = new URL(j.link).hostname.replace(/^www\./, ""); } catch {} }
      if (!facts.name) throw new Error(j.link ? "The product could not be read from that page or found on the web. Send a photo of the product with the link." : "The product could not be read from the photo. Try a clearer photo.");
      j.title = facts.name; j.intel = { usps: facts.usps, positioning: facts.positioning, audience: facts.audience, pain: facts.pain, works: facts.works, moments: facts.moments, segments: facts.segments, kind: facts.kind, looks: facts.looks, showcase: facts.showcase }; save(j); // the product brief every later step works from
      // the same product by name when the link was new (another shop, another link)
      const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const known = known0 || await studio("GET", "products").then((x) => (x.products || []).find((p) => norm(p.name) && norm(p.name) === norm(facts.name))).catch(() => null);
      j.known = !!known; save(j);
      stage("Product photo");
      step("Getting the product photo");
      const found = (web.match(/https:\/\/[^\s)"'<>\]]+/gi) || []).map((u) => u.replace(/[.,;]+$/, ""));
      const photoLinks = [...page.images, ...found.filter((u) => /\.(jpe?g|png|webp)(\?|$)/i.test(u)), ...found.filter((u) => !/\.(jpe?g|png|webp)(\?|$)/i.test(u)).slice(0, 4)];
      const kept = known && (known.images || []).length;
      const photo = j.photo || seen || (kept && useMemory ? "kept" : await photoFrom(photoLinks)) || (kept ? "kept" : null);
      if (photo === "kept") warn("Used the product photo kept from before.");
      if (!photo) throw new Error("No clear product photo could be taken from that page. Send a photo of the product with the link. Nothing was spent on video.");
      stopped();

      // 2. research (what already sells this kind of product, from real top videos) happens in UGC Studio's writing step: lib/ugc/research.js

      // 3. the product sheet in UGC Studio, from the real photo
      j.status = "making"; save(j);
      step(known ? "Updating what I know about this product" : "Building the product sheet");
      const prod = await studio("POST", "products", { ...(known ? { id: known.id } : {}), name: facts.name, category: facts.category, description: facts.description, audience: facts.audience, price: facts.price, packaging: facts.packaging, place: facts.place, ...(facts.say ? { sayAs: facts.say } : {}), ...(facts.size ? { size: facts.size } : {}),
        features: facts.features, approvedClaims: facts.features, links: [...new Set([...((known && known.links) || []), ...(j.link ? [j.link] : [])])].slice(0, 10), brand: { name: facts.brand || "", guidelines: facts.brand ? "Brand: " + facts.brand : "" } });
      const pid0 = prod.id || (prod.product && prod.product.id);
      if (!pid0) throw new Error("UGC Studio did not save the product.");
      j.productId = pid0; save(j);
      // the Brand Bible: the brand's own colours and logo from its page join its record (kept across its products; free, never blocks the ad)
      if (facts.brand) { j.brand = short(facts.brand, 80); save(j); }
      if (facts.brand) studio("POST", "brands", { name: facts.brand, colours: (page && page.look && page.look.colours) || [], logo: (page && page.look && page.look.logo) || "" }).catch(() => {});
      if (photo !== "kept" && !kept) await studio("POST", `products/${pid0}/image`, { image: photo, kind: "front" });
      const aud = bio.audienceOf(facts); j.audience = aud.gender; save(j);

      // 3b. more pictures of the real product (another angle, the back, a close detail), made from its real photo. Each ad shot starts from its own picture,
      // and the close look at the product starts from the detail picture, so the same flat photo is not used for every beat. A failure never stops the ad.
      const madeKinds = new Set(((known && known.images) || []).map((i) => i.kind));
      const wanted = PICTURE_KINDS.filter((k) => !madeKinds.has(k) && !((known && known.failedKinds) || []).includes(k)); // a kind whose check failed twice before is not paid for again
      if (!wanted.length) skip("Product pictures", "The pictures kept from before were used.");
      else {
        stage("Product pictures");
        step(`Making ${wanted.length} more picture${wanted.length > 1 ? "s" : ""} of the product`);
        try {
          let cost = wanted.length * PICTURE + (known && Array.isArray(known.label) && known.label.length ? 0 : require("./ugc/product").LABEL_READ_USD); // plus reading the real label once
          pay(cost, "The product pictures");
          let got;
          try { got = await studio("POST", `products/${pid0}/angles`, { cost }, 300000); }
          catch (e) { if (e.status === 409 && Number(e.price) > cost) { pay(Number(e.price) - cost, "The product pictures"); cost = Number(e.price); got = await studio("POST", `products/${pid0}/angles`, { cost }, 300000); } else throw e; }
          // the step says what it really spent (never more than agreed): the budget keeps the real figure, not the reservation
          const real = Number(got && got.cost);
          if (real >= 0 && real < cost) { j.spent = Math.max(0, j.spent - (cost - real)); save(j); }
        } catch (e) { if (e.stopped || /budget/.test(e.message)) throw e; warn("The extra product pictures could not be made, so the real photo is used for every product shot."); }
      }
      stopped();

      // 4. the creator: the one chosen; else the one that suits the product
      step("Choosing the creator");
      const creator = pickCreator((await studio("GET", "creators")).creators, j.creator, aud);
      if (!creator) throw new Error("There is no persona with a picture yet. Make one on the Personas page, then send the link again. Nothing was spent on video.");
      if (creator.state !== "approved") await studio("POST", `creators/${creator.id}/approve`, {});

      // 5. the project and three voice-note scripts; the best one is kept
      const fresh = known && known.research && known.research.notes && now() - known.research.at < 14 * 86400e3;
      stage("Research and scripts");
      step(fresh ? "Using what I learnt about this product's ads, then writing three scripts" : "Studying videos that already sell it, then writing three scripts", "writer");
      const range = j.seconds <= 15 ? "10-15" : "20-30";
      const proj = await studio("POST", "projects", { name: short("Ad: " + facts.name, 60), production: "campaign" });
      j.project = proj.id; save(j);
      await studio("POST", "projects/" + proj.id, { productId: pid0, creatorId: creator.id,
        brief: { format: styleOf(j.style), duration: range, seconds: j.seconds, faceless: styleOf(j.style) === "hybrid" && facelessOf(facts), ...(facts.home ? { environment: facts.home } : {}), ...(j.model ? { model: j.model } : {}), look: "natural_daylight", speaker: "fictional", resolution: "720p",
          notes: [styleOf(j.style) === "hybrid" ? "Hybrid UGC: the product is the main character, the creator tells the story, every cut shows the phrase said over it." : styleOf(j.style) === "talk" ? "Talking with the product: one selfie talk with the product beside the face, a callout hook, one close look at it working, a last line that loops into the hook." : `${STYLES[styleOf(j.style)]}: the creator speaks to the camera, and the product is shown close and slowly where it is described.`, angleNotes(facts)].filter(Boolean).join(" ") } });
      // research never blocks the ad: it has its own time limit inside UGC Studio. If the answer is slow, the scripts are waited for
      let v;
      try { v = await studio("POST", `projects/${proj.id}/write`, {}, 8 * 60000); }
      catch (e) {
        if (!e.timeout) throw e;
        const t2 = now();
        for (;;) { await wait(pollMs); const w = await studio("GET", "projects/" + proj.id).catch(() => null); if (w && w.writing && (w.writing.scripts || []).length) { v = w; break; } if (now() - t2 > 6 * 60000) throw new Error("The writer took too long. Nothing was spent on video; try again."); }
      }
      if (fresh) warn("Reused the research on this product's ads; no videos were read again.");
      const scripts = (v.writing && v.writing.scripts) || [];
      let pick = pickScript(scripts, [Math.max(5, j.seconds - 4), j.seconds - 2]); // the voice fills the length less the 2 s end card
      if (pick < 0) throw new Error("The writer returned no script. Nothing was spent on video.");
      // the first of the owner's three approval points (concept, then pictures and shots, then the finished ad), only when the run asks
      // for approvals: the three concepts with why each sells, the one VD0 would pick marked. ok keeps it; a note naming another
      // ("2", "premium") picks that one; a no without a choice stops before anything is paid for pictures or video.
      let conceptAnswered = false;
      if (j.review && scripts.length > 1) {
        conceptAnswered = true;
        const a = await approval("concept", scripts.map((s, i) => ({ n: i + 1, type: (s.concept && s.concept.type) || "", title: s.title, why: (s.concept && s.concept.rationale) || s.angle || "",
          emotion: (s.concept && s.concept.emotion) || "", complexity: (s.concept && s.concept.complexity) || "", hook: short(((s.lines || [])[0] || {}).text, 120), recommended: i === pick })));
        const want = chosenConcept(a.note, scripts);
        if (want >= 0) pick = want;
        else if (!a.ok) throw Object.assign(new Error("Stopped at the concepts. Nothing was spent on pictures or video."), { stopped: true });
      }
      if (scripts[pick] && scripts[pick].concept) { j.concept = scripts[pick].concept; save(j); }
      followRecord(j, (r) => { const s0 = scripts[pick] || {}; P.putArtefact(r, "treatment", { type: (s0.concept && s0.concept.type) || "", title: s0.title || "", why: (s0.concept && s0.concept.rationale) || s0.angle || "", options: scripts.length }); if (conceptAnswered) P.approve(r, "concept", { by: j.who, via: "card" }); else P.note(r, "concept_auto", { reason: "no review asked: VD0 picked the concept" }); });
      hook = short(((scripts[pick].lines || [])[0] || {}).text, 160); scriptText = short((scripts[pick].lines || []).map((l) => l.text).join(" "), 300);
      stopped();

      // 6. the plan and its price; a lower resolution first if it does not fit
      stage("Plan and price");
      step("Planning the shots and the price", "director");
      v = await studio("POST", `projects/${proj.id}/plan`, { script: pick });
      // the ad must be the length asked: a plan whose words can't fill it (or overrun it) is swapped for another script, then written once more,
      // and never filmed short. Nothing is paid before this point.
      // the ad must be the length asked and tell a whole story: a plan whose words can't fill it (or overrun it), or whose story check fails,
      // is swapped for another script, then written once more, and never filmed. Nothing is paid before this point.
      const unfit = (x) => !!x.plan && (x.plan.fits === false || !!(x.plan.story && x.plan.story.status === "fail") || !!(x.plan.beats && x.plan.beats.ok === false));
      if (unfit(v)) {
        const tried = new Set([pick]);
        for (let i = 0; i < scripts.length && unfit(v); i++) if (!tried.has(i)) { tried.add(i); v = await studio("POST", `projects/${proj.id}/plan`, { script: i }); if (!unfit(v)) pick = i; }
        if (unfit(v)) {
          step("Rewriting the script to fill the length with a whole story", "writer");
          const w = await studio("POST", `projects/${proj.id}/write`, { fresh: true }, 8 * 60000);
          const again = (w.writing && w.writing.scripts) || [];
          for (let i = 0; i < again.length; i++) { v = await studio("POST", `projects/${proj.id}/plan`, { script: i }); if (!unfit(v)) { pick = i; scripts.splice(0, scripts.length, ...again); break; } }
        }
        if (unfit(v)) throw new Error(v.plan && v.plan.fits === false ? `The script couldn't be fitted to ${j.seconds} s (about ${v.plan.totalSeconds} s). Nothing was spent on video; try again.` : "The scripts didn't tell a complete product story. Nothing was spent on video; try again.");
        hook = short(((scripts[pick].lines || [])[0] || {}).text, 160); scriptText = short((scripts[pick].lines || []).map((l) => l.text).join(" "), 300);
      }
      const priced = (x) => (x.shots || []).reduce((a, s) => a + (s.source === "video" ? Number(s.price) || 0 : 0), 0);
      // a plan counts only when EVERY filmed shot has a price: an unpriced shot is a shot the model cannot make, never a free one
      const unpriced = (x) => (x.shots || []).filter((s) => s.source === "video" && !(Number(s.price) > 0));
      const scenesOf = (x) => (x.shots || []).filter((s) => s.scene && s.source === "video" && !s.refs).length + ((x.shots || []).some((s) => s.refs) ? 1 : 0) + ((x.shots || []).some((s) => s.source === "video" && !s.scene && (s.type === "closeup" || s.type === "detail")) ? 1 : 0); // plus the product placed in her room
      const room = () => budget - j.spent - HOLDING - scenesOf(v) * HOLDING; // the holding picture and one picture for every shot with the person
      if (!unpriced(v).length && priced(v) * 1.5 > room()) { // room for one remake of a third of the shots
        const res0 = (v.shots || []).find((s) => s.source === "video")?.resolution || "720p";
        for (const res of ["480p"]) {
          if (res === res0) continue;
          const w = await studio("POST", `projects/${proj.id}/all`, { resolution: res });
          if (!unpriced(w).length && priced(w) < priced(v)) v = w;
          else v = await studio("POST", `projects/${proj.id}/all`, { resolution: res0 }); // that model has no cheaper size: back to the plan that was priced
        }
      }
      const missing = unpriced(v);
      if (missing.length) {
        const s0 = missing[0], why = [...(s0.blockers || [])].map(String).filter(Boolean)[0];
        throw new Error(`${missing.length} of the shots can't be priced${why ? ": " + why : ` on ${s0.model || "the chosen model"} at ${s0.resolution || "this size"}`}. Nothing was spent on video.`);
      }
      const planned = priced(v);
      if (!(planned > 0)) throw new Error("No video model could price these shots right now. Nothing was spent on video.");
      sync(j);
      if (planned > room()) throw new Error(`The ad would cost about ${cr(planned + HOLDING * (1 + scenesOf(v)) + j.spent)} credits, more than your ${j.credits} credit budget. Nothing was spent on video. Try a bigger budget or a 10 second ad.`);
      v = await studio("POST", `projects/${proj.id}/approve`, {});

      // 7. the creator holding the product, so the model never has to invent it
      stage("Creator with the product");
      step("Making the picture of the creator with the product");
      pay(HOLDING, "The creator-with-product picture");
      v = await studio("POST", `projects/${proj.id}/holding`, { cost: HOLDING });
      if (v && v.holding && v.holding.reused) step("Using the picture of the creator with the product from an earlier ad: free");
      stopped();

      // 7b. a picture for every shot with the person: the creator in that shot's place and moment, with the real product (the hook before the reveal without it).
      // The ad then moves between real moments of use instead of one table, and no video model has to draw the label. A failure keeps the holding picture.
      const nScenes = scenesOf(v);
      if (nScenes) {
        stage("Scenes");
        step(`Making ${nScenes} scene picture${nScenes > 1 ? "s" : ""}: the creator using the product in real moments`);
        try { pay(nScenes * HOLDING, "The scene pictures"); v = await studio("POST", `projects/${proj.id}/scenes`, { cost: nScenes * HOLDING }, 300000); }
        catch (e) { if (e.stopped || /budget/.test(e.message)) throw e; warn("The scene pictures could not be made, so the shots start from the creator holding the product."); }
        stopped();
      }

      // 8. every shot filmed (three at a time), checked for words, hands, face and label, and the smallest fix made
      if (j.review) {
        v = await studio("GET", "projects/" + proj.id);
        const pics = (v.shots || []).map((s, i) => ({ n: i + 1, id: s.id, type: s.type, seconds: s.duration, say: s.dialogue || s.narration || "", scene: (s.scene && s.scene.text) || "", film: s.source === "video", model: s.model || null, price: cr(Number(s.price) || 0), picture: (s.start && s.start.url) || null }));
        const a = await approval("pictures", pics);
        // every answer of the owner is evidence for Intelligence: a stop or a note is a failure of the pictures, an ok a success
        try { learn({ agent: "ugc-shots", task: "ad pictures", ok: a.ok !== false && !a.note, what: a.ok === false ? "The owner stopped the ad at the pictures" + (a.note ? ": " + short(a.note, 200) : ".") : a.note ? "The owner's note on the pictures: " + short(a.note, 200) : null, by: "owner" }); } catch {}
        if (!a.ok) throw Object.assign(new Error("Stopped."), { stopped: true });
      }
      const shots = v.shots || [];
      let remakes = 0, checked = 0, unchecked = 0, looked = 0, trimmed = 0, flagged = 0, worseKept = 0, stills = 0;
      // shots do not depend on each other in a product ad, so up to three are filmed at the same time (each checked and fixed on its own)
      const doShot = async (i) => {
        stopped();
        const s = shots[i], label = `shot ${i + 1} of ${shots.length}`;
        if (s.speech === "voiceover" && s.narration) { // a photo shot can carry a voiceover too
          step(`Recording the voice for ${label}`);
          let asked = null; try { await studio("POST", `projects/${proj.id}/shot/${s.id}/voice`, {}); } catch (e) { if (e.status !== 409) throw e; asked = Number(e.price) || 0; }
          if (asked != null) { pay(asked, "The voiceover"); await studio("POST", `projects/${proj.id}/shot/${s.id}/voice`, { confirm: true }); }
        }
        if (s.source !== "video") return;
        const make = async (again, fix) => {
          const cur = (await studio("GET", "projects/" + proj.id)).shots.find((x) => x.id === s.id) || s;
          pay(Number(cur.price) || 0, `Filming ${label}`);
          step(`Filming ${label}`);
          await studio("POST", `projects/${proj.id}/shot/${s.id}/generate`, { cost: Number(cur.price) || 0, ...(again ? { again: true } : {}), ...(fix ? { fix } : {}) });
          const t0 = now();
          for (;;) {
            stopped();
            const w = await studio("POST", `projects/${proj.id}/refresh`, {}), x = (w.shots || []).find((y) => y.id === s.id);
            if (x && x.clip && !x.stale && !(x.job && x.job.status === "Generating")) return x;
            if (x && x.job && ["Failed", "Requires attention"].includes(x.job.status) && !x.clip) throw new Error(`${label[0].toUpperCase() + label.slice(1)} failed: ${short(x.job.error || "the model gave no clip", 200)}`);
            if (now() - t0 > 20 * 60000) throw new Error(`${label[0].toUpperCase() + label.slice(1)} took more than 20 minutes. Check UGC Studio before trying again, so it is not paid twice.`);
            await wait(pollMs);
          }
        };
        // a model that refuses the person (Veo stops some faces): UGC Studio has already moved the shot to the next capable model, and here it is
        // filmed there at once, inside the budget, with the same picture, words, length and instructions, up to two models; no tap is waited for
        let fallbacks = 0;
        const film = async (again, fix) => {
          for (;;) {
            try { return await make(again, fix); }
            catch (e) {
              if (e.stopped || /budget/.test(e.message) || !REFUSED_SWITCH.test(e.message) || fallbacks >= 2) throw e;
              fallbacks++; again = true; step(`The model refused ${label}; filming it on the next model`);
            }
          }
        };
        let x;
        try { x = await film(false); }
        catch (e) { if (e.stopped || /budget/.test(e.message)) throw e; remakes++; step(`Trying ${label} again`); x = await film(true); }
        // the check on every clip: the words against the script, then hands, face, label, action and motion (lib/ugc/clip-look.js),
        // and the smallest fix: a bad last second is cut for free, otherwise one remake (with one added sentence) while the budget allows
        let wordsBad = false;
        if (s.speech === "native") {
          step(`Checking the words in ${label}`, "director");
          try {
            const w = await studio("POST", `projects/${proj.id}/shot/${s.id}/check`, {}), c = ((w.shots || []).find((y) => y.id === s.id) || {}).clipCheck;
            checked++; wordsBad = !!(c && c.ok === false);
          } catch { unchecked++; } // no word checker on this server: the look still judges the words it can
        }
        const lookAt = async () => {
          if (j.spent + LOOK > budget) return null; // a check that does not fit the budget is skipped, never the ad
          step(`Checking hands, face and label in ${label}`, "director");
          try {
            pay(LOOK, "The clip check");
            const w = await studio("POST", `projects/${proj.id}/shot/${s.id}/look`, {});
            const r = ((w.shots || []).find((y) => y.id === s.id) || {}).clipLook || null;
            if (r) looked++;
            if (r && r.trimmed) trimmed++;
            return r;
          } catch (e) { if (e.stopped) throw e; return null; } // the clip is kept unchecked
        };
        const lk = await lookAt();
        const why = lk && !lk.ok && lk.fix.kind !== "trim" ? short(lk.problems.map((p) => p.what).join("; ") || "it failed the check", 120) : wordsBad ? "the words were wrong" : "";
        if (why) issues.push(why);
        if (j.review) { // the owner decides: ok, or a note and one more take, as many times as the budget allows
          let lastNote = null;
          for (let look = lk;;) {
            const a = await approval("shot", [{ n: i + 1, id: s.id, of: shots.length, type: s.type, say: s.dialogue || s.narration || "", clip: x.clip, check: look ? (look.ok ? "passed" : short(look.problems.map((p) => p.what).join("; "), 200)) : wordsBad ? "the words were wrong" : "not checked" }]);
            // the owner's verdict on each filmed shot goes to Intelligence; a remake that the owner then approves is the fix of the note before it
            let ev = null;
            try { ev = learn({ agent: "ugc-shots", task: s.type || "clip", model: s.model || null, ok: !!a.ok, by: "owner", what: a.ok ? null : "The owner asked for shot " + (i + 1) + " (" + short(s.dialogue || s.narration || "", 80) + ") to be remade: " + short(a.note || "no reason given", 200), ...(a.ok && lastNote ? { fixOf: lastNote, fix: "Remade with the owner's note" } : {}) }); } catch {}
            if (a.ok) break;
            lastNote = ev;
            remakes++; step(`Remaking ${label}${a.note ? ": " + short(a.note, 80) : ""}`);
            x = await make(true, a.note || ""); look = await lookAt();
          }
          return;
        }
        // a shot of the product alone whose label or printed words came out wrong: made from the real product picture instead (free),
        // never filmed again hoping the model draws the label right this time
        if (why && ["closeup", "detail", "narration", "endcard"].includes(s.type) && lk && (lk.problems.some((p) => p.kind === "label") || /\b(label|logo|text|letters?|words?|print(ed)?|brand|garbled|spelling|typo)/i.test(why))) {
          try { await studio("POST", `projects/${proj.id}/shot/${s.id}/still`, {}); step(`${label}: the label was wrong, so it uses the real product picture`); stills++; return; } catch (e) { if (e.stopped) throw e; }
        }
        if (why) {
          if (remakes < Math.ceil(shots.filter((y) => y.source === "video").length / 2) && j.spent + (Number(x.price) || 0) <= budget) {
            remakes++; step(`Remaking ${label}: ${why}`); await film(true); // counted first: shots run at the same time
            let wordsStill = false;
            if (s.speech === "native") { try { const w = await studio("POST", `projects/${proj.id}/shot/${s.id}/check`, {}), c = ((w.shots || []).find((y) => y.id === s.id) || {}).clipCheck; wordsStill = !!(c && c.ok === false); } catch {} }
            let again = await lookAt(); // looked at once more: one remake per shot at most, and what is still wrong stops the ad being called ready
            // a remake that came out worse than the first take never takes its place: the first take goes back (free)
            const faults = (look, words) => (look && !look.ok && !look.trimmed ? (look.problems || []).length || 1 : 0) + (words ? 1 : 0);
            if (faults(again, wordsStill) > faults(lk, wordsBad)) {
              try { await studio("POST", `projects/${proj.id}/shot/${s.id}/previous`, {}); step(`The remake of ${label} was worse; keeping the first take`); again = lk; wordsStill = wordsBad; worseKept++; } catch {}
            }
            if ((again && !again.ok && !again.trimmed) || wordsStill) { flagged++; critical.push(`${label}: ${wordsStill ? "the words are still wrong" : short(((again && again.problems) || []).map((p) => p.what).join("; ") || why, 120)}`); }
          } else { flagged++; critical.push(`${label}: ${why}`); }
        }
      };
      stage("Filming and checks");
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(j.review ? 1 : 3, shots.length) }, async () => { while (next < shots.length) await doShot(next++); }));

      // one voice: the video model gives every talking clip its own voice, so each is re-voiced into the creator's (or a matching stock) ElevenLabs voice.
      // Without ElevenLabs the clips keep their own voices and the ad says so; it is never stopped for it
      if (styleOf(j.style) === "talk") {
        const talking = shots.filter((s) => s.speech === "native");
        if (talking.length > 1) {
          step("Giving every clip the same voice");
          let swapped = 0, why = "";
          for (const s of talking) { stopped(); try { await studio("POST", `projects/${proj.id}/shot/${s.id}/swap`, {}, 180000); swapped++; } catch (e) { if (e.stopped) throw e; why = why || short(e.message, 140); } }
          if (swapped < talking.length) critical.push(`${talking.length - swapped} of ${talking.length} clips keep a different voice`);
          if (swapped < talking.length) warn(`${talking.length - swapped} of ${talking.length} clips keep the video model's own voice${why ? ": " + why : ""}`);
        }
      }

      // 9. the edit: joined, captioned, graded and checked by UGC Studio
      if (remakes || flagged || stills) warn(`${remakes} shot${remakes === 1 ? "" : "s"} remade${worseKept ? ` (${worseKept} kept the first take, the remake was worse)` : ""}${stills ? `, ${stills} product shot${stills > 1 ? "s" : ""} made from the real picture` : ""}${flagged ? `, ${flagged} still worth a look` : ""}`);
      // short: who is in it, whether the words were checked, anything to look at, and the AI label
      const bits = [`With ${creator.name}`, checked ? "words checked" : "words not checked", looked ? `${looked} clip${looked > 1 ? "s" : ""} checked for hands, face and label` : "", trimmed ? `${trimmed} bad ending${trimmed > 1 ? "s" : ""} cut` : "", flagged ? `${flagged} shot${flagged > 1 ? "s" : ""} still not right` : "", remakes ? `${remakes} remake${remakes > 1 ? "s" : ""}` : ""].filter(Boolean);
      // every shot is filmed and checked: from here a restart carries on (the join and the gate are free); the sign-in is kept only until the run ends
      j.resume = { project: proj.id, bits, critical: [...critical], issues: [...issues], hook, script: scriptText, headers };
      save(j);
      await joinAndGate(proj.id, bits);
    } catch (e) {
      if (e.stopped) return end(j, "stopped", { note: "Stopped. What was made is in UGC Studio." });
      const t = short(e.message, 300);
      if (cur() && ["running", "retrying"].includes(cur().status)) Object.assign(cur(), { status: "failed", note: short(t, 200) });
      remember("failed", t);
      end(j, "failed", { error: t.charAt(0).toUpperCase() + t.slice(1) });
      notify(j.who, { title: "Your ad was not finished", body: j.error, url: "/scripts" }).catch(() => {});
    } finally { if (me) me.end(); }
  }
  const mine = (id, who) => { const j = jobs.get(id); return j && j.who === who ? j : null; };
  // a photo sent in the chat waits here (2 hours, in memory) for its card's "Make the ad", so the chat never stores the picture
  const photos = new Map();
  const hold = (photo) => {
    if (typeof photo !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(photo)) return null;
    for (const [k, v] of photos) if (now() - v.at > 2 * 3600e3 || photos.size > 20) photos.delete(k);
    const t = crypto.randomBytes(9).toString("hex"); photos.set(t, { photo, at: now() }); return t;
  };
  const held = (t) => { const v = typeof t === "string" && photos.get(t); return v && now() - v.at < 2 * 3600e3 ? v.photo : null; };
  // runs that were joining when the server restarted carry on, with the sign-in they were started with
  for (const j of resumable) setImmediate(() => space.withRun(j.id, () => run(j, j.resume.headers)).catch((e) => console.error("ad maker resume:", e.message)));
  return { start, jobs, hold, held,
    get: (id, who) => { const j = mine(id, who); return j ? view(j) : null; },
    // the owner's answer to what the run waits on: { ok: true }, or { ok: false, note } to remake the shot with that note (at the pictures, false stops)
    answer: (id, who, b = {}) => { const j = mine(id, who); if (!j) return null; if (!j.waiting) throw Object.assign(new Error("This ad is not waiting for an answer."), { status: 409 }); j.answer = { ok: b.ok === true, note: short(b.note, 300) }; save(j); return view(j); },
    // join anyway (the owner asked): an ad the checks stopped is joined from the clips that were made, free, and marked as not passing
    // the checks, with what failed and which shots were left out. Never by itself, and it films nothing: a shot that was never made stays out
    force: async (id, who, { headers = {} } = {}) => {
      const j = mine(id, who); if (!j) return null;
      if (["reading", "making"].includes(j.status)) throw Object.assign(new Error("This ad is still being made. Wait for it to finish or stop it first."), { status: 409 });
      if (!j.project) throw Object.assign(new Error("This ad stopped before any shot was filmed, so there is nothing to join. Making it again films the shots (paid)."), { status: 409 });
      const call = async (method, p, body) => {
        const r = await fetchImpl(base() + "/api/studio/" + p, { method, headers: { ...headers, "Content-Type": "application/json", "x-vd0-run": j.id }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(200000) });
        const x = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(short(x.error || "UGC Studio answered " + r.status, 240)), { status: r.status === 401 || r.status === 403 ? r.status : 409 }); return x;
      };
      const failures = [j.error, ...(j.forced?.failures || [])].filter(Boolean).map((x) => short(String(x).replace(/^Joined, but not ready:\s*/, ""), 200)).slice(0, 6);
      let w = await call("GET", "projects/" + j.project);
      // a cut the final check held: it is the owner's call, so the hold is lifted for this cut and the cut is given back as it is
      if (w.held && w.render && w.render.status === "Completed" && !w.render.stale) w = await call("POST", `projects/${j.project}/release`, {});
      else if (!(w.render && w.render.status === "Completed" && !w.render.stale && w.render.forced)) {
        await call("POST", `projects/${j.project}/assemble`, { force: true });
        const t1 = now();
        for (;;) {
          await wait(pollMs); w = await call("GET", "projects/" + j.project);
          if (w.render && w.render.status === "Completed") break;
          if (w.render && w.render.status === "Failed") throw Object.assign(new Error("Joining the clips failed: " + short(w.render.error || "", 200)), { status: 502 });
          if (now() - t1 > 15 * 60000) throw Object.assign(new Error("Joining the clips took too long. They are in UGC Studio."), { status: 504 });
        }
      }
      const skipped = (w.render && w.render.forced && w.render.forced.skipped) || [];
      j.forced = { at: now(), failures, skipped };
      Object.assign(j, { status: "done", url: w.render.url, error: null, note: short(`Joined on your ask, without passing the checks. What failed: ${failures.join("; ") || "the final check"}${skipped.length ? `. Left out: ${skipped.join("; ")}` : ""}. Check it before you post.`, 600) });
      save(j); followRecord(j, (r) => { P.putArtefact(r, "cut", { url: w.render.url }, { by: "owner" }); P.note(r, "forced", { failures, skipped }); });
      return view(j);
    },
    stop: (id, who) => { const j = mine(id, who); if (!j) return null; if (["reading", "making"].includes(j.status)) { j.stop = true; j.step = "Stopping after this step"; save(j); } return view(j); } };
}

/** What Core shows before anything is paid: a rough price for an ad of this length, and the budget it may use. */
function estimate(seconds = 15) {
  const s = [10, 15, 20, 30].includes(Number(seconds)) ? Number(seconds) : 15;
  const video = s * 0.09; // about 9 cents a second at 720p: the person's shots are filmed from references (Wan 3.0, 10 c/s), the product shots on Veo
  const scenes = 2; // one room picture for every shot with the person (they are filmed from references), and the product placed in her room
  const est = cr(TEXT + HOLDING * (1 + scenes) + PICTURE_KINDS.length * PICTURE + video);
  return { seconds: s, estimate: est, cap: Math.max(100, Math.ceil((est * 1.6) / 10) * 10) };
}

/** A quick, free look at a product link before anything is made: its name, photo and who it is for. Never throws; an unreadable page just gives less. */
async function peek(link, fetchImpl = fetch) {
  try {
    const { getPublic } = webReader(fetchImpl), g = await getPublic(link, { maxBytes: 4 * 1048576, accept: "text/html,application/xhtml+xml" });
    const html = g.buf.toString("utf8"), page = parseProductPage(html, g.url), text = visibleText(html, 3000);
    const aud = bio.audienceOf({ name: page.name, description: page.description + " " + text.slice(0, 1500) });
    return { name: page.name, brand: page.brand, image: page.images[0] || null, audience: aud };
  } catch { return { name: "", brand: "", image: null, audience: { gender: "any", why: "the page could not be read" } }; }
}

module.exports = { chosenConcept, readyCheck, SHOWCASE, kindOf, facelessOf, angleNotes, STYLES, styleOf, peek, PICTURE_KINDS, PICTURE, sameLink, createAdMaker, webReader, factsInput, FACTS_PROMPT, parseProductPage, visibleText, pickCreator, pickScript, cleanFacts, estimate };
