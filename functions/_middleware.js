// Optional password screen for the whole site (pages + /api). Set APP_PASSWORD in Cloudflare to require it (APP_USER only
// matters for the old browser login, still accepted for scripts); leave it unset and the site is open to anyone with the address.
// Same as the Node server (lib/auth.js): /login is the password screen, /auth/login checks the password and sets a signed
// session cookie (vd0_auth; asks again every time the app starts) plus vd0_intro (plays the entry screen once), /auth/guest
// signs in as a guest ("Continue without passcode"), /auth/logout signs out. Changing the password (or AUTH_SECRET) signs
// everyone out. Every request passed on to the backend says who it is in x-vd0-role (owner / guest): the backend only
// believes it together with PROXY_KEY, and a visitor's own x-vd0-role header is always replaced here.
const GUESTS = true; // guest mode: look around only, as in lib/auth.js (the backend refuses anything a guest tries to make or spend)
const TTL = 12 * 3600; // seconds: a sign-in lasts 12 hours at most, and the cookie ends when the browser or app closes
const OPEN = /^\/(login(\.html)?|terms(\.html)?|privacy(\.html)?|manifest\.webmanifest|icon[\w-]*\.(svg|png)|favicon-32\.png|apple-touch-icon\.png|orb-voice\.mp3|sw\.js)$/; // sw.js: the push-notification worker holds nothing private, and the browser fetches it on its own
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function sha(s) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
async function same(a, b) { return (await sha(a)) === (await sha(b)); } // compares fixed-length digests, not the raw strings
async function sign(env, exp, role = "owner") {
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(`vd0-auth2|${String(env.APP_PASSWORD).trim()}|${env.AUTH_SECRET || ""}`)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(role === "guest" ? "vd0:g:" + exp : "vd0:" + exp)));
}
// the token's role ("owner" / "guest"), or "" when it is not valid (same format as lib/auth.js)
async function valid(env, tok) {
  const m = /^(g?)(\d{10,16})\.([a-f0-9]{64})$/.exec(tok || "");
  if (!m || Number(m[2]) <= Date.now()) return "";
  const role = m[1] ? "guest" : "owner";
  return (await same(m[3], await sign(env, m[2], role))) ? role : "";
}
const cookie = (req, name) => { const m = (req.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)")); return m ? decodeURIComponent(m[1]) : ""; };
const safeNext = (n) => (typeof n === "string" && /^\/(?![\/\\])/.test(n) && n.length < 500 && !/^\/(login|auth\/)/.test(n) ? n : "/");
const json = (status, obj, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
// the request handed on, saying who it is (a visitor can't set this themselves: it is always overwritten)
const tagged = (request, role) => { const h = new Headers(request.headers); h.set("x-vd0-role", role); return new Request(request, { headers: h }); };
async function signIn(env, role, next) {
  const exp = Date.now() + TTL * 1000, h = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  h.append("Set-Cookie", `vd0_auth=${role === "guest" ? "g" : ""}${exp}.${await sign(env, exp, role)}; Path=/; HttpOnly; Secure; SameSite=Lax`);
  h.append("Set-Cookie", "vd0_intro=1; Path=/; Max-Age=300; Secure; SameSite=Lax");
  return new Response(JSON.stringify({ ok: true, next: safeNext(next) }), { status: 200, headers: h });
}

export async function onRequest({ request, env, next }) {
  if (!env.APP_PASSWORD || !String(env.APP_PASSWORD).trim()) return next(tagged(request, "owner"));
  const url = new URL(request.url), pw = String(env.APP_PASSWORD).trim();
  const role = async () => (await valid(env, cookie(request, "vd0_auth"))) ||
    ((await same(request.headers.get("Authorization") || "", "Basic " + btoa(`${env.APP_USER || "admin"}:${pw}`))) ? "owner" : "");

  if (url.pathname === "/auth/login" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (typeof b.password !== "string" || !(await same(b.password, pw))) {
      await new Promise((ok) => setTimeout(ok, 400)); // a small pause slows guessing
      return json(401, { error: "Wrong password. Try again." });
    }
    return signIn(env, "owner", b.next);
  }
  // "Continue without passcode": a guest (own space and a small daily spending cap, both kept by the backend)
  if (GUESTS && url.pathname === "/auth/guest" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    return signIn(env, "guest", b.next);
  }
  if (url.pathname === "/auth/logout") {
    const h = new Headers({ Location: "/login", "Cache-Control": "no-store" });
    h.append("Set-Cookie", "vd0_auth=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
    h.append("Set-Cookie", "vd0_intro=; Path=/; Max-Age=0; Secure; SameSite=Lax");
    return new Response(null, { status: 302, headers: h });
  }
  const who0 = await role(), who = who0 === "guest" && !GUESTS ? "" : who0; // a leftover guest sign-in counts as signed out
  if (url.pathname === "/login" && who === "owner") return Response.redirect(new URL(safeNext(url.searchParams.get("next")), url).toString(), 302);
  if (who) {
    // a guest is the owner's guest: Settings needs the password
    if (who === "guest" && /^\/settings(\.html)?$/.test(url.pathname)) return Response.redirect(new URL("/login?next=%2Fsettings", url).toString(), 302);
    if (url.pathname === "/auth/me" && who === "owner") return json(200, { role: "owner" });
    return next(tagged(request, who));
  }
  if (OPEN.test(url.pathname)) return next(tagged(request, "guest"));
  // a page goes to the password screen and comes back after; everything else just gets 401
  if (request.method === "GET" && /text\/html/.test(request.headers.get("Accept") || "") && !url.pathname.startsWith("/api/")) {
    const to = new URL("/login", url); if (url.pathname !== "/") to.searchParams.set("next", url.pathname + url.search);
    return new Response(null, { status: 302, headers: { Location: to.toString(), "Cache-Control": "no-store" } });
  }
  return json(401, { error: "Signed out. Open the app again and enter the password.", signedOut: true });
}
