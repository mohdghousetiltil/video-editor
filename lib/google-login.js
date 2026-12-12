// "Continue with Google" on the login page. Plain OAuth 2.0 authorization-code flow against Google, no extra packages.
// It only switches on when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set, and ONLY the e-mail addresses listed in
// GOOGLE_ALLOWED_EMAILS (comma separated) may sign in: this app is the owner's, so any Google account must not get in.
// A right Google sign-in gives the same session cookie as the password (see lib/auth.js).
const crypto = require("crypto");

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

const allowedList = (env) => String(env.GOOGLE_ALLOWED_EMAILS || "").split(/[,\s;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
// on only with the client id, the secret and at least one allowed address
const enabled = (env) => !!(String(env.GOOGLE_CLIENT_ID || "").trim() && String(env.GOOGLE_CLIENT_SECRET || "").trim() && allowedList(env).length);
const newState = () => crypto.randomBytes(18).toString("hex");

function authUrl({ clientId, redirectUri, state }) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email", state, prompt: "select_account", access_type: "online" });
  return AUTH_URL + "?" + q;
}

// the claims of an id_token. It came straight from Google over TLS in the code exchange, so it is trusted without checking the signature.
function claims(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8")); } catch { return null; }
}

// who may come in: a verified address on the allowed list, issued to this app
function verdict(c, env) {
  if (!c) return { ok: false, error: "Google sent no identity. Try again." };
  if (c.aud !== String(env.GOOGLE_CLIENT_ID || "").trim()) return { ok: false, error: "That sign-in was not meant for this app." };
  if (!/^https:\/\/accounts\.google\.com$|^accounts\.google\.com$/.test(String(c.iss || ""))) return { ok: false, error: "Google sign-in could not be verified." };
  if (c.exp && Number(c.exp) * 1000 < Date.now()) return { ok: false, error: "That sign-in expired. Try again." };
  const email = String(c.email || "").toLowerCase();
  if (!email || c.email_verified === false || c.email_verified === "false") return { ok: false, error: "Your Google e-mail is not verified." };
  if (!allowedList(env).includes(email)) return { ok: false, error: "This Google account is not allowed to use this app." };
  return { ok: true, email };
}

// swaps the one-time code for the user's id_token. fetchFn is injectable for tests.
async function exchange({ code, clientId, clientSecret, redirectUri, fetchFn = fetch }) {
  const r = await fetchFn(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id_token) throw new Error(j.error_description || j.error || "Google did not accept the sign-in.");
  return claims(j.id_token);
}

module.exports = { enabled, allowedList, newState, authUrl, claims, verdict, exchange };
