// Product picks: "recommend a moisturizer for dry skin", "best budget earbuds". One web search names real products with the
// page each is sold on; then every page is read for its own name and main picture (the same reader the Ad Maker uses), so
// each card shows the real product photo. A product whose page can't be read or has no picture is left out: no made-up
// products, no stock images. Tapping a card in the chat starts the UGC ad flow for that page (make_product_ad).
const { isPublicUrl } = require("./fetchlink");

const PROMPT = (n) => "You find real products people can buy today, from the web results. Reply with JSON only, no other text:\n" +
  '{"products":[{"name":"brand and product name","why":"one plain sentence, under 18 words, on what it is and who it suits","price":"price as shown, or empty","url":"the product\'s own page on the BRAND\'S OWN official site"}]}\n' +
  `Give ${n} different products that fit the request, best first, each from a DIFFERENT brand. Only products you saw in the results, each with its real page address (https).\n` +
  "For url use the product page on the brand's own official site (for example cosrx.com, laneige.com). Only if the brand has no shop of its own, use its Amazon page. Never a search page, a list article, a category page, or a reseller like YesStyle, Sephora, Ulta, Olive Young or Stylevana (their pages can't be read).";
// a page whose only picture is the shop's logo or an icon has no product photo
const NOT_A_PHOTO = /(^|[\/_.-])(logo|logos|sprite|icon|icons|favicon|placeholder|blank|spacer)([\/_.-]|$)/i;

const clip = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

/** The products the model named, cleaned: real-looking https product pages only, no repeats. */
function parsePicks(text, n = 6) {
  let j = null; const t = String(text || "").replace(/```(?:json)?/gi, "");
  const at = t.indexOf("{"), end = t.lastIndexOf("}");
  if (at >= 0 && end > at) { try { j = JSON.parse(t.slice(at, end + 1)); } catch {} }
  let list = Array.isArray(j) ? j : j && Array.isArray(j.products) ? j.products : [];
  // a reply cut off mid-list (or written as prose around the JSON) still gives every product it finished
  if (!list.length) for (const m of t.match(/\{[^{}]*"url"\s*:\s*"[^"]+"[^{}]*\}/g) || []) { try { list.push(JSON.parse(m)); } catch {} }
  const seen = new Set(), out = [];
  for (const p of list) {
    const url = clip(p && p.url, 600), name = clip(p && p.name, 90);
    if (!name || !isPublicUrl(url) || !/^https:/i.test(url)) continue;
    let key; try { const u = new URL(url); key = u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, ""); } catch { continue; }
    if (seen.has(key) || /\/(search|s|collections?|category|categories|blog|best-|reviews?)(\/|$|\?)/i.test(new URL(url).pathname + "/")) continue;
    seen.add(key); out.push({ name, why: clip(p.why, 140), price: clip(p.price, 24), url });
    if (out.length >= n) break;
  }
  return out;
}

/**
 * ask(need, n) -> { text, cost } : one web-backed model call (the server passes OpenRouter with the web plugin).
 * peek(url) -> { name, image } : reads one product page (ad-maker.peek).
 */
/**
 * When the page named for a product can't be read (an address the search guessed, a moved page), most brand shops can still be
 * asked for it by name: Shopify stores answer /search/suggest.json with the product's real page and photo. Free, one request.
 */
async function shopLookup(url, name, fetchImpl = fetch) {
  try {
    const u = new URL(url), q = String(name || "").replace(/^\s*[^ ]+\s+/, "").slice(0, 80) || String(name || "");
    const hosts = [u.hostname]; if (!/^us\./.test(u.hostname)) hosts.push("us." + u.hostname.replace(/^www\./, ""));
    for (const h of hosts) {
      const r = await fetchImpl(`https://${h}/search/suggest.json?q=${encodeURIComponent(q)}&resources[type]=product&resources[limit]=1`, { signal: AbortSignal.timeout(6000), headers: { accept: "application/json" } }).catch(() => null);
      if (!r || !r.ok) continue;
      const j = await r.json().catch(() => null), p = j && j.resources && j.resources.results && (j.resources.results.products || [])[0];
      const img = p && (typeof p.image === "string" ? p.image : p.featured_image && p.featured_image.url);
      if (p && p.url && img) { const page = new URL(String(p.url).split("?")[0], `https://${h}`).href; if (isPublicUrl(page)) return { url: page, image: String(img).replace(/^\/\//, "https://"), name: clip(p.title, 90) }; }
    }
  } catch {}
  return null;
}

function createProductSearch({ ask, peek, lookup = shopLookup, timeoutMs = 9000 }) {
  const withTime = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), timeoutMs))]);
  return async function findProducts(need, count = 4) {
    const n = Math.max(3, Math.min(6, Number(count) || 4));
    if (!clip(need, 200)) return { error: "Say what kind of product to look for." };
    const items = [], tried = new Set(), failed = new Set(); let looked = 0;
    // one search, and when too few pages gave a real photo, one more that names the shops that failed and the products already
    // shown, so it finds others on pages that can be read (the second search only runs when the first one fell short)
    for (let round = 0; round < 2 && items.length < Math.min(3, n); round++) {
      const sys = PROMPT(n + 4) + (round ? `\nThese pages could not be read, so do not use these shops: ${[...failed].slice(0, 8).join(", ") || "none"}. Already shown, so give OTHER products: ${items.map((x) => x.name).join("; ") || "none"}.` : "");
      let r; try { r = await ask(clip(need, 200), n + 4, sys); } catch (e) { if (round) break; return { error: clip(e.message || "The product search failed.", 160) }; }
      if (!r || r.error) { if (round) break; return { error: clip((r && r.error) || "The product search failed.", 160) }; }
      const picks = parsePicks(r.text, n + 4).filter((p) => !tried.has(p.url) && !failed.has(new URL(p.url).hostname.replace(/^www\./, ""))); // more than needed: some pages won't open or have no photo
      picks.forEach((p) => tried.add(p.url)); looked += picks.length;
      const photoOf = (pg, base) => pg && typeof pg.image === "string" && /^https?:\/\//i.test(pg.image) && !NOT_A_PHOTO.test(new URL(pg.image, base).pathname) ? pg.image.replace(/^http:\/\//i, "https://") : null;
      const read = await Promise.all(picks.map((p) => withTime(Promise.resolve().then(async () => {
        const pg = await peek(p.url); if (photoOf(pg, p.url)) return pg;
        const f = await lookup(p.url, p.name); if (f) { p.url = f.url; return { name: f.name, image: f.image }; } // the page was guessed: ask the shop
        return pg;
      })).catch(() => null)));
      picks.forEach((p, i) => {
        const pg = read[i], host = new URL(p.url).hostname.replace(/^www\./, "");
        const image = photoOf(pg, p.url);
        if (!image) { failed.add(host); return; } // no real picture, no card
        if (items.length >= n || items.some((x) => x.url === p.url)) return;
        items.push({ name: p.name || clip(pg.name, 90), description: p.why, price: p.price, image, url: p.url, host });
      });
    }
    return { items, looked };
  };
}

module.exports = { createProductSearch, parsePicks, shopLookup, PROMPT };
