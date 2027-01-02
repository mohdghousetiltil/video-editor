// Cloudflare Worker entry (the site is deployed as a Worker with static assets, which ignores functions/).
// Same behaviour as the Pages Functions: password gate on everything, /api/* proxied to the Railway backend,
// everything else served from ./public. The logic lives in functions/ so both deploy styles share it.
import { onRequest as gate } from "./functions/_middleware.js";
import { onRequest as proxy } from "./functions/api/[[path]].js";

// Pages get their own scripts and style sheets stamped with this deploy's id (?v=…), so phones can cache those files
// for a year and a freshly deployed page can never run with yesterday's CSS/JS.
async function servePage(request, env) {
  const v = (env.CF_VERSION_METADATA && env.CF_VERSION_METADATA.id || "").slice(0, 8);
  const url = new URL(request.url);
  if (/^\/[\w\/.-]+\.(css|js)$/.test(url.pathname) && url.searchParams.get("v")) { // versioned: safe to keep for a year
    const a = await env.ASSETS.fetch(new Request(new URL(url.pathname, url), request));
    const r = new Response(a.body, a);
    if (a.ok) r.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    return r;
  }
  const isPage = request.method === "GET" && !/\.[a-z0-9]+$/i.test(url.pathname);
  if (!v || !isPage) return env.ASSETS.fetch(request);
  // always send the full page: a 304 would keep the browser's copy with an older ?v=
  const h = new Headers(request.headers);
  h.delete("if-none-match"); h.delete("if-modified-since");
  const res = await env.ASSETS.fetch(new Request(request, { headers: h }));
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  // every script and style sheet of our own gets this deploy's id, so a page can never run with an older copy of any of
  // them (an iPhone app kept in the background was running the camera and the orb from a week before); the page also
  // carries the id, so the app shell can tell a new version has gone out (see shell.html)
  const stamp = (attr) => ({ element: (e) => { const x = e.getAttribute(attr) || ""; if (/^\/[\w\/.-]+\.(css|js)$/.test(x)) e.setAttribute(attr, x + "?v=" + v); } });
  const out = new HTMLRewriter()
    .on('script[src^="/"]', stamp("src"))
    .on('link[rel="stylesheet"][href^="/"]', stamp("href"))
    .on("head", { element: (e) => e.append('<meta name="vd0-version" content="' + v + '">', { html: true }) })
    .transform(res);
  const r = new Response(out.body, out);
  r.headers.delete("etag"); r.headers.delete("last-modified");
  r.headers.set("Cache-Control", "no-cache");
  return r;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    // the gate hands on the request tagged with who it is (owner / guest); /auth/me is answered by the backend
    return gate({
      request,
      env,
      next: (req = request) => (path.startsWith("/api/") || path === "/auth/me" ? proxy({ request: req, env }) : servePage(req, env)),
    });
  },
};
