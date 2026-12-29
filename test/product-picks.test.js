const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const { createProductSearch, parsePicks } = require("../lib/product-picks.js");
const tools = require("../lib/agent-tools.js");

const reply = JSON.stringify({ products: [
  { name: "CeraVe Moisturizing Cream", why: "Thick cream for dry skin.", price: "$18", url: "https://www.cerave.com/skincare/moisturizers/moisturizing-cream" },
  { name: "Search page", why: "x", url: "https://www.amazon.com/s?k=moisturizer" },
  { name: "Local", why: "x", url: "http://127.0.0.1/p" },
  { name: "Neutrogena Hydro Boost", why: "Light gel.", url: "https://www.neutrogena.com/products/hydro-boost" },
  { name: "No picture", why: "x", url: "https://shop.example.com/products/none" },
  { name: "CeraVe again", why: "x", url: "https://cerave.com/skincare/moisturizers/moisturizing-cream/" },
] });

test("only real product pages are kept: no search pages, private addresses or repeats", () => {
  const p = parsePicks("```json\n" + reply + "\n```", 6);
  assert.deepStrictEqual(p.map((x) => x.name), ["CeraVe Moisturizing Cream", "Neutrogena Hydro Boost", "No picture"]);
  assert.deepStrictEqual(parsePicks("not json"), []);
});

test("each card carries the product's own photo; a page with no photo is left out", async () => {
  const seen = [];
  const find = createProductSearch({ lookup: async () => null, ask: async (need) => { seen.push(need); return { text: reply }; },
    peek: async (u) => (u.includes("none") ? { name: "", image: null } : { name: "Page name", image: "https://img.example.com/" + encodeURIComponent(u) + ".jpg" }) });
  const r = await find("moisturizer for dry skin", 4);
  assert.strictEqual(seen[0], "moisturizer for dry skin");
  assert.strictEqual(r.items.length, 2);
  assert.deepStrictEqual(Object.keys(r.items[0]).sort(), ["description", "host", "image", "name", "price", "url"]);
  assert.strictEqual(r.items[0].host, "cerave.com"); assert.match(r.items[0].image, /^https:\/\/img\.example\.com\//);
  assert.deepStrictEqual(await find(""), { error: "Say what kind of product to look for." });
  const slow = createProductSearch({ lookup: async () => null, ask: async () => ({ text: reply }), peek: () => new Promise(() => {}), timeoutMs: 50 });
  assert.deepStrictEqual((await slow("x")).items, [], "a page that never answers is dropped, not waited on");
});

test("the recommend_products tool puts the products card beside the reply", async () => {
  const items = [{ name: "A", description: "d", price: "", image: "https://i/a.jpg", url: "https://a.com/p", host: "a.com" }, { name: "B", description: "d", price: "$5", image: "https://i/b.jpg", url: "https://b.com/p", host: "b.com" }];
  const extras = {};
  const out = await tools.run("recommend_products", { need: "earbuds" }, { productSearch: async () => ({ items }), extras }, {});
  assert.strictEqual(out.card_shown, true); assert.strictEqual(out.count, 2);
  assert.deepStrictEqual(extras.products, { need: "earbuds", items });
  assert.match((await tools.run("recommend_products", { need: "x" }, { guest: true }, {})).error, /sign in/);
  const none = await tools.run("recommend_products", { need: "x" }, { productSearch: async () => ({ items: [] }), extras: {} }, {});
  assert.strictEqual(none.count, 0);
  assert.ok(tools.TOOLS.some((t) => t.function.name === "recommend_products"));
});

test("the chat shows products in a swipe row and a tap starts the UGC ad for that product", () => {
  const html = fs.readFileSync(require.resolve("../public/scripts.html"), "utf8"), server = fs.readFileSync(require.resolve("../server.js"), "utf8");
  assert.match(server, /products: extras\.products \|\| null/);
  assert.match(server, /webSearch: webOn \? webSearch : null, productSearch,/);
  assert.match(html, /\.prods-row\{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory/);
  assert.match(html, /\(m\.products\?productsCard\(m\.products,i\):''\)/);
  assert.match(html, /send\(`Make a UGC ad for \$\{x\.name\}: \$\{x\.url\}`\)/);
});

test("K-beauty: pages that can't be read and shop logos are dropped, and one more search fills the cards from other shops", async () => {
  const { createProductSearch, PROMPT } = require("../lib/product-picks");
  assert.match(PROMPT(6), /brand's own official site/);
  const asks = [];
  const first = { products: [
    { name: "COSRX Snail Mucin", why: "a", url: "https://www.yesstyle.com/en/cosrx/info.html/pid.1" },
    { name: "Laneige Lip Mask", why: "b", url: "https://www.sephora.com/product/laneige-P1" },
    { name: "Round Lab Toner", why: "c", url: "https://global.oliveyoung.com/product/detail?prdtNo=1" },
    { name: "Anua Heartleaf Toner", why: "d", url: "https://anua.us/products/heartleaf-77-toner" } ] };
  const second = { products: [
    { name: "COSRX Snail Mucin", why: "a", url: "https://www.cosrx.com/products/snail-96" },
    { name: "Beauty of Joseon Sun", why: "e", url: "https://beautyofjoseon.com/products/relief-sun" },
    { name: "Sephora again", why: "f", url: "https://www.sephora.com/product/other-P2" } ] };
  const pics = { "anua.us": "https://anua.us/cdn/shop/files/toner.jpg", "www.cosrx.com": "http://www.cosrx.com/cdn/shop/files/snail.jpg",
    "beautyofjoseon.com": "https://beautyofjoseon.com/cdn/shop/files/sun.jpg", "global.oliveyoung.com": "https://edge.oliveyoung.com/bi/logo.png" };
  const find = createProductSearch({ lookup: async () => null,
    ask: async (need, n, sys) => { asks.push(sys); return { text: JSON.stringify(asks.length === 1 ? first : second) }; },
    peek: async (u) => ({ name: "", image: pics[new URL(u).hostname] || null }) });
  const r = await find("k beauty product suggestions", 4);
  assert.strictEqual(asks.length, 2, "one more search only because the first gave too few cards");
  assert.match(asks[1], /do not use these shops: [^\n]*yesstyle\.com/);
  assert.match(asks[1], /global\.oliveyoung\.com/, "a page whose only picture is a logo counts as failed");
  assert.match(asks[1], /Already shown, so give OTHER products: Anua Heartleaf Toner/);
  assert.deepStrictEqual(r.items.map((x) => x.host), ["anua.us", "cosrx.com", "beautyofjoseon.com"]);
  assert.ok(r.items.every((x) => /^https:/.test(x.image)), "pictures load over https");
});

test("product picks: a full first search makes no second call", async () => {
  const { createProductSearch } = require("../lib/product-picks");
  let calls = 0;
  const find = createProductSearch({ lookup: async () => null,
    ask: async () => { calls++; return { text: JSON.stringify({ products: ["a", "b", "c", "d"].map((x) => ({ name: x, why: x, url: "https://" + x + ".com/products/" + x })) }) }; },
    peek: async (u) => ({ image: u + ".jpg" }) });
  const r = await find("moisturizer", 4);
  assert.strictEqual(calls, 1); assert.strictEqual(r.items.length, 4);
});

test("a guessed page is found again in the brand's own shop by name; a cut-off reply keeps the products it finished", async () => {
  const { createProductSearch, parsePicks } = require("../lib/product-picks");
  assert.deepStrictEqual(parsePicks('{"products":[{"name":"A","url":"https://a.com/products/a"},{"name":"B","url":"https://b.com/products/b"},{"name":"C","ur').map((x) => x.name), ["A", "B"]);
  const looked = [];
  const find = createProductSearch({
    ask: async () => ({ text: JSON.stringify({ products: [
      { name: "Laneige Lip Sleeping Mask", why: "w", url: "https://www.laneige.com/us/en/made-up.html" },
      { name: "COSRX Snail Mucin", why: "w", url: "https://www.cosrx.com/products/snail" },
      { name: "Anua Toner", why: "w", url: "https://anua.us/products/toner" } ] }) }),
    peek: async (u) => ({ image: /made-up/.test(u) ? null : u + ".jpg" }),
    lookup: async (u, name) => { looked.push(name); return { url: "https://us.laneige.com/products/lip-sleeping-mask", image: "https://cdn.shopify.com/lsm.jpg", name: "Lip Sleeping Mask" }; } });
  const r = await find("k beauty", 3);
  assert.deepStrictEqual(looked, ["Laneige Lip Sleeping Mask"], "only the page that could not be read is looked up");
  assert.strictEqual(r.items[0].url, "https://us.laneige.com/products/lip-sleeping-mask");
  assert.strictEqual(r.items[0].host, "us.laneige.com");
  assert.strictEqual(r.items.length, 3);
});

test("the server asks for a JSON reply with room for every product", () => {
  const sv = require("fs").readFileSync(require.resolve("../server.js"), "utf8");
  assert.match(sv, /max_tokens: 2000, temperature: 0\.2, reasoning: \{ effort: "low" \}, response_format: \{ type: "json_object" \}, plugins: \[\{ id: "web", max_results: 8 \}\]/);
});
