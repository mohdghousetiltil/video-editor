// Product picks: "recommend a moisturizer for dry skin", "best budget earbuds". One web search names real products with the
// page each is sold on; then every page is read for its own name and main picture (the same reader the Ad Maker uses), so
// each card shows the real product photo. A product whose page can't be read or has no picture is left out: no made-up
// products, no stock images. Tapping a card in the chat starts the UGC ad flow for that page (make_product_ad).
const { isPublicUrl } = require("./fetchlink");

const PROMPT = (n) => "You find real products people can buy today, from the web results. Reply with JSON only, no other text:\n" +
  '{"products":[{"name":"brand and product name","why":"one plain sentence, under 18 words, on what it is and who it suits","price":"price as shown, or empty","url":"the product\'s own page on the brand site or a big shop"}]}\n' +
  `Give ${n} different products that fit the request, best first, each from a DIFFERENT brand. Only products you saw in the results, each with its real page address (https). Never a search page, a list article or a category page.`;

const clip = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

/** The products the model named, cleaned: real-looking https product pages only, no repeats. */
function parsePicks(text, n = 6) {
  let j = null; const t = String(text || "").replace(/```(?:json)?/gi, "");
  const at = t.indexOf("{"), end = t.lastIndexOf("}");
  if (at >= 0 && end > at) { try { j = JSON.parse(t.slice(at, end + 1)); } catch {} }
  const list = Array.isArray(j) ? j : j && Array.isArray(j.products) ? j.products : [];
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
function createProductSearch({ ask, peek, timeoutMs = 9000 }) {
  const withTime = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), timeoutMs))]);
  return async function findProducts(need, count = 4) {
    const n = Math.max(3, Math.min(6, Number(count) || 4));
    if (!clip(need, 200)) return { error: "Say what kind of product to look for." };
    let r; try { r = await ask(clip(need, 200), n + 4, PROMPT(n + 4)); } catch (e) { return { error: clip(e.message || "The product search failed.", 160) }; }
    if (!r || r.error) return { error: clip((r && r.error) || "The product search failed.", 160) };
    const picks = parsePicks(r.text, n + 4); // more than needed: some pages won't open or have no photo
    const read = await Promise.all(picks.map((p) => withTime(Promise.resolve().then(() => peek(p.url))).catch(() => null)));
    const items = [];
    picks.forEach((p, i) => {
      const pg = read[i]; const image = pg && typeof pg.image === "string" && /^https?:\/\//i.test(pg.image) ? pg.image : null;
      if (!image || items.length >= n) return; // no real picture, no card
      items.push({ name: p.name || clip(pg.name, 90), description: p.why, price: p.price, image, url: p.url, host: new URL(p.url).hostname.replace(/^www\./, "") });
    });
    return { items, looked: picks.length };
  };
}

module.exports = { createProductSearch, parsePicks, PROMPT };
