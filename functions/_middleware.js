// Optional password screen for the whole site (pages + /api). Set APP_PASSWORD in Cloudflare to require it (APP_USER only
// matters for the old browser login, still accepted for scripts); leave it unset and the site is open to anyone with the address.
// Same as the Node server (lib/auth.js): /login is the password screen, /auth/login checks the password and sets a signed
// session cookie (asks again every time the app starts) (vd0_auth) plus vd0_intro (plays the entry screen once), /auth/logout signs out. Changing the password
// (or AUTH_SECRET) signs everyone out.
const TTL = 12 * 3600; // seconds: a sign-in lasts 12 hours at most, and the cookie ends when the browser or app closes
const OPEN = /^\/(login(\.html)?|manifest\.webmanifest|icon[\w-]*\.(svg|png)|favicon-32\.png|apple-touch-icon\.png)$/;
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function sha(s) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
async function same(a, b) { return (await sha(a)) === (await sha(b)); } // compares fixed-length digests, not the raw strings
async function sign(env, exp) {
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(`vd0-auth2|${String(env.APP_PASSWORD).trim()}|${env.AUTH_SECRET || ""}`)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode("vd0:" + exp)));
}
async function valid(env, tok) {
  const m = /^(\d{10,16})\.([a-f0-9]{64})$/.exec(tok || "");
  return !!m && Number(m[1]) > Date.now() && same(m[2], await sign(env, m[1]));
}
const cookie = (req, name) => { const m = (req.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)")); return m ? decodeURIComponent(m[1]) : ""; };
const safeNext = (n) => (typeof n === "string" && /^\/(?![\/\\])/.test(n) && n.length < 500 && !/^\/(login|auth\/)/.test(n) ? n : "/");
const json = (status, obj, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });

export async function onRequest({ request, env, next }) {
  if (!env.APP_PASSWORD || !String(env.APP_PASSWORD).trim()) return next();
  const url = new URL(request.url), pw = String(env.APP_PASSWORD).trim();
  const authed = async () => (await valid(env, cookie(request, "vd0_auth"))) ||
    (await same(request.headers.get("Authorization") || "", "Basic " + btoa(`${env.APP_USER || "admin"}:${pw}`)));

  if (url.pathname === "/auth/login" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (typeof b.password !== "string" || !(await same(b.password, pw))) {
      await new Promise((ok) => setTimeout(ok, 400)); // a small pause slows guessing
      return json(401, { error: "Wrong password. Try again." });
    }
    const exp = Date.now() + TTL * 1000, h = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
    h.append("Set-Cookie", `vd0_auth=${exp}.${await sign(env, exp)}; Path=/; HttpOnly; Secure; SameSite=Lax`);
    h.append("Set-Cookie", "vd0_intro=1; Path=/; Max-Age=300; Secure; SameSite=Lax");
    return new Response(JSON.stringify({ ok: true, next: safeNext(b.next) }), { status: 200, headers: h });
  }
  if (url.pathname === "/auth/logout") {
    const h = new Headers({ Location: "/login", "Cache-Control": "no-store" });
    h.append("Set-Cookie", "vd0_auth=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
    h.append("Set-Cookie", "vd0_intro=; Path=/; Max-Age=0; Secure; SameSite=Lax");
    return new Response(null, { status: 302, headers: h });
  }
  if (url.pathname === "/login" && (await authed())) return Response.redirect(new URL(safeNext(url.searchParams.get("next")), url).toString(), 302);
  if (OPEN.test(url.pathname) || (await authed())) return next();
  // a page goes to the password screen and comes back after; everything else just gets 401
  if (request.method === "GET" && /text\/html/.test(request.headers.get("Accept") || "") && !url.pathname.startsWith("/api/")) {
    const to = new URL("/login", url); if (url.pathname !== "/") to.searchParams.set("next", url.pathname + url.search);
    return new Response(null, { status: 302, headers: { Location: to.toString(), "Cache-Control": "no-store" } });
  }
  return json(401, { error: "Signed out. Open the app again and enter the password.", signedOut: true });
}
