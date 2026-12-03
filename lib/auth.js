// Password screen login (APP_PASSWORD). The /login page posts the password to /auth/login; a right password gets a signed
// session cookie (vd0_auth, HttpOnly; ends when the browser or app closes, 12 hours at most) plus a short-lived
// vd0_intro cookie that tells the shell to play the entry screen once.
// Same token format as functions/_middleware.js (the Cloudflare side), so both behave alike. Changing the password signs
// everyone out. The old browser login (an Authorization: Basic header with APP_USER:APP_PASSWORD) still works for scripts.
// Two roles: "owner" (the password) and "guest" ("Continue without passcode": a separate space and a daily spending cap,
// see lib/space.js). The role is part of the signed token (a guest token starts with g), so it can't be changed by hand.
const crypto = require("crypto");

// Guest mode ("Continue without passcode") is switched off: no guest sign-ins are given, and a guest token still around
// counts as signed out. The owner / guest spaces stay in place (lib/space.js), so it can be switched back on here.
const GUESTS = false;
const TTL = 12 * 3600000; // a sign-in token lasts 12 hours at most; the cookie itself ends when the browser or app closes
const MAX_FAILS = 8, FAIL_WINDOW = 10 * 60000; // 8 wrong tries per address in 10 minutes, then a pause

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

function createAuth({ password = "", user = "admin", secret = "" } = {}) {
  const pw = String(password || "").trim();
  const key = sha(`vd0-auth2|${pw}|${secret}`); // "2": the older 30-day sign-ins no longer count
  const sign = (exp, role = "owner") => crypto.createHmac("sha256", key).update(role === "guest" ? "vd0:g:" + exp : "vd0:" + exp).digest("hex");
  const fails = new Map(); // ip -> [times]

  const issue = (now = Date.now(), role = "owner") => { const exp = now + TTL; return `${role === "guest" ? "g" : ""}${exp}.${sign(exp, role)}`; };
  // the token's role ("owner" / "guest"), or "" when it is not valid
  const valid = (tok, now = Date.now()) => {
    const m = /^(g?)(\d{10,16})\.([a-f0-9]{64})$/.exec(String(tok || ""));
    const role = m && m[1] ? "guest" : "owner";
    return m && Number(m[2]) > now && same(m[3], sign(m[2], role)) ? role : "";
  };
  const cookie = (req, name) => {
    const m = String(req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  };
  const basicOk = (req) => {
    const m = String(req.headers.authorization || "").match(/^Basic\s+(.+)$/i);
    return !!m && same(Buffer.from(m[1], "base64").toString("utf8"), `${String(user || "admin").trim()}:${pw}`);
  };
  // who this request is: "owner", "guest", or "" (not signed in). With no password set everyone is the owner.
  const authed = (req) => {
    if (!pw) return "owner";
    const r = valid(cookie(req, "vd0_auth")) || (basicOk(req) ? "owner" : "");
    return r === "guest" && !GUESTS ? "" : r;
  };

  const recent = (ip, now) => (fails.get(ip) || []).filter((t) => now - t < FAIL_WINDOW);
  const blocked = (ip, now = Date.now()) => recent(ip, now).length >= MAX_FAILS;
  // returns { ok } or { ok: false, status, error }
  const check = (ip, given, now = Date.now()) => {
    if (blocked(ip, now)) return { ok: false, status: 429, error: "Too many tries. Wait a few minutes, then try again." };
    if (pw && typeof given === "string" && same(given, pw)) { fails.delete(ip); return { ok: true }; }
    fails.set(ip, [...recent(ip, now), now]);
    if (fails.size > 5000) fails.clear(); // a flood of addresses must not grow memory forever
    return { ok: false, status: 401, error: "Wrong password. Try again." };
  };

  const secure = (req) => (req.headers["x-forwarded-proto"] === "https" || req.socket?.encrypted ? "; Secure" : "");
  const signInCookies = (req, now, role = "owner") => [
    `vd0_auth=${issue(now, role)}; Path=/; HttpOnly; SameSite=Lax${secure(req)}`, // no Max-Age: asks again every time the app starts
    `vd0_intro=1; Path=/; Max-Age=300; SameSite=Lax${secure(req)}`,
  ];
  const signOutCookies = (req) => [`vd0_auth=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure(req)}`, `vd0_intro=; Path=/; Max-Age=0; SameSite=Lax`];

  return { on: !!pw, issue, valid, authed, check, blocked, signInCookies, signOutCookies };
}

// only same-site paths after login (never "//evil.com" or a full address)
const safeNext = (n) => (typeof n === "string" && /^\/(?![\/\\])/.test(n) && n.length < 500 && !/^\/(login|auth\/)/.test(n) ? n : "/");

module.exports = { createAuth, safeNext, TTL, GUESTS };
