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
  const find = createProductSearch({ ask: async (need) => { seen.push(need); return { text: reply }; },
    peek: async (u) => (u.includes("none") ? { name: "", image: null } : { name: "Page name", image: "https://img.example.com/" + encodeURIComponent(u) + ".jpg" }) });
  const r = await find("moisturizer for dry skin", 4);
  assert.strictEqual(seen[0], "moisturizer for dry skin");
  assert.strictEqual(r.items.length, 2);
  assert.deepStrictEqual(Object.keys(r.items[0]).sort(), ["description", "host", "image", "name", "price", "url"]);
  assert.strictEqual(r.items[0].host, "cerave.com"); assert.match(r.items[0].image, /^https:\/\/img\.example\.com\//);
  assert.deepStrictEqual(await find(""), { error: "Say what kind of product to look for." });
  const slow = createProductSearch({ ask: async () => ({ text: reply }), peek: () => new Promise(() => {}), timeoutMs: 50 });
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
