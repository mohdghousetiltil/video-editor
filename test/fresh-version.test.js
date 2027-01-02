// An iPhone app kept in the background ran a week-old camera and orb: every script of our own is stamped with the
// deploy's id, and the shell starts again when it comes back on screen after a new version went out.
const test = require("node:test"), assert = require("node:assert"), fs = require("fs");
const src = fs.readFileSync(__dirname + "/../worker.js", "utf8");
const shell = fs.readFileSync(__dirname + "/../public/shell.html", "utf8");

// a small stand-in for Cloudflare's HTMLRewriter: enough for tag attributes and appending to <head>
class HTMLRewriter {
  constructor() { this.h = []; }
  on(sel, handler) { this.h.push([sel, handler]); return this; }
  transform(res) {
    const h = this.h;
    const done = res.text().then((html) => {
      for (const [sel, handler] of h) {
        if (sel === "head") { html = html.replace("</head>", () => { let add = ""; handler.element({ append: (x) => { add += x; } }); return add + "</head>"; }); continue; }
        const tag = /^\w+/.exec(sel)[0], attr = /\[(\w+)\^=/.exec(sel)[1], need = sel.includes('rel="stylesheet"');
        html = html.replace(new RegExp("<" + tag + "\\b[^>]*>", "g"), (t) => {
          const m = new RegExp(attr + '="([^"]*)"').exec(t); if (!m || !m[1].startsWith("/") || (need && !/rel="stylesheet"/.test(t))) return t;
          let val = m[1]; handler.element({ getAttribute: () => val, setAttribute: (_, x) => { val = x; } });
          return t.replace(m[0], attr + '="' + val + '"');
        });
      }
      return html;
    });
    return new Response(new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode(await done)); c.close(); } }), res);
  }
}
const servePage = new Function("HTMLRewriter", src.match(/async function servePage[\s\S]*?\n}\n/)[0] + "return servePage;")(HTMLRewriter);
const page = '<html><head><link rel="stylesheet" href="/tokens.css"><link rel="icon" href="/icon.svg"><script src="https://x.com/a.js"></script></head><body><script src="/core-camera.js"></script><script src="/nova-voice.js"></script><script src="/app.js"></script></body></html>';
const env = (asked) => ({ CF_VERSION_METADATA: { id: "abcdef123456" }, ASSETS: { fetch: async (r) => { asked.push(r.url); return /\.(js|css)$/.test(new URL(r.url).pathname) ? new Response("x", { headers: { "content-type": "text/javascript" } }) : new Response(page, { headers: { "content-type": "text/html", etag: "e1" } }); } } });

test("a page's own scripts and style sheets carry the deploy id, and the page carries it too", async () => {
  const html = await (await servePage(new Request("https://v.test/scripts"), env([]))).text();
  for (const f of ["/core-camera.js", "/nova-voice.js", "/app.js", "/tokens.css"]) assert.ok(html.includes(f + "?v=abcdef12"), f);
  assert.ok(html.includes('href="/icon.svg"') && html.includes('src="https://x.com/a.js"'), "icons and other sites are left alone");
  assert.ok(html.includes('<meta name="vd0-version" content="abcdef12">'));
});
test("a stamped file is kept for a year; the same file without the stamp is asked for fresh", async () => {
  const asked = [], r = await servePage(new Request("https://v.test/nova-voice.js?v=abcdef12"), env(asked));
  assert.equal(r.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(asked[0], "https://v.test/nova-voice.js");
  const plain = await servePage(new Request("https://v.test/nova-voice.js"), env([]));
  assert.notEqual(plain.headers.get("cache-control"), "public, max-age=31536000, immutable");
});
test("the shell starts again when it comes back on screen after a new version, never mid-recording or with a window open", () => {
  assert.match(shell, /var m = \/<meta name="vd0-version" content="\(\[\^"\]\+\)"\/\.exec\(t \|\| ''\);/);
  assert.match(shell, /if \(m && m\[1\] && m\[1\] !== mine && !busy\(\)\) location\.reload\(\);/);
  assert.match(shell, /d\.querySelector\('dialog\[open\], \.cam\.rec, \[data-recording="1"\]'\)/);
  assert.match(shell, /document\.addEventListener\('visibilitychange', check\)/);
  assert.match(shell, /Date\.now\(\) - last < 60000/, "at most once a minute");
});
