// "Continue with Google" on the live site (functions/_middleware.js, the Cloudflare Worker's gate): off until the three keys are set,
// only allowed addresses get in, a forged or stale state is refused, and a right sign-in gets the same owner cookie as the password.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { pathToFileURL } = require("url");

const load = () => import(pathToFileURL(path.join(__dirname, "..", "functions", "_middleware.js")).href);
const ENV = { APP_PASSWORD: "pw", AUTH_SECRET: "s", GOOGLE_CLIENT_ID: "cid.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "sec", GOOGLE_ALLOWED_EMAILS: "owner@example.com, second@example.com" };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const idToken = (c) => `${b64({ alg: "RS256" })}.${b64(c)}.sig`;
const run = async (url, env = ENV, headers = {}) => {
  const { onRequest } = await load();
  return onRequest({ request: new Request("https://app.test" + url, { headers }), env, next: async () => new Response("page") });
};
const cookies = (r) => (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")]).join("\n");

test("the button shows only when the client id, the secret and an allowed address are all set", async () => {
  assert.deepEqual(await (await run("/auth/providers")).json(), { google: true });
  assert.deepEqual(await (await run("/auth/providers", { ...ENV, GOOGLE_ALLOWED_EMAILS: "" })).json(), { google: false });
  const off = await run("/auth/google", { APP_PASSWORD: "pw" });
  assert.equal(off.status, 302); assert.match(off.headers.get("location"), /err=Google%20sign-in%20is%20not%20set%20up/);
});

test("starting sends the browser to Google with a one-time state, and remembers where to return", async () => {
  const r = await run("/auth/google?next=%2Fscripts");
  const to = new URL(r.headers.get("location"));
  assert.equal(to.host, "accounts.google.com");
  assert.equal(to.searchParams.get("client_id"), ENV.GOOGLE_CLIENT_ID);
  assert.equal(to.searchParams.get("redirect_uri"), "https://app.test/auth/google/callback");
  assert.equal(to.searchParams.get("scope"), "openid email");
  assert.match(cookies(r), new RegExp(`vd0_gstate=${to.searchParams.get("state")};.*HttpOnly; Secure`));
  assert.match(cookies(r), /vd0_gnext=%2Fscripts/);
});

test("the answer: a forged state is refused; an allowed address signs in as the owner; anyone else is refused", async (t) => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const answer = (claims) => { globalThis.fetch = async (u, o) => { assert.equal(String(u), "https://oauth2.googleapis.com/token"); assert.match(String(o.body), /grant_type=authorization_code/); return new Response(JSON.stringify({ id_token: idToken(claims) }), { status: 200 }); }; };
  const good = { aud: ENV.GOOGLE_CLIENT_ID, iss: "https://accounts.google.com", exp: Math.floor(Date.now() / 1000) + 300, email: "Owner@Example.com", email_verified: true };
  const back = (state = "abc") => run(`/auth/google/callback?code=c1&state=${state}`, ENV, { Cookie: "vd0_gstate=abc; vd0_gnext=%2Fscripts" });

  answer(good);
  const forged = await back("zzz");
  assert.match(forged.headers.get("location"), /^\/login\?err=Google%20sign-in%20was%20cancelled/);

  const ok = await back();
  assert.equal(ok.status, 302); assert.equal(ok.headers.get("location"), "/scripts");
  const c = cookies(ok); assert.match(c, /vd0_auth=\d{13}\.[a-f0-9]{64}; Path=\/; HttpOnly; Secure/);
  const tok = c.match(/vd0_auth=([^;]+)/)[1];
  const after = await run("/auth/me", ENV, { Cookie: "vd0_auth=" + tok });
  assert.deepEqual(await after.json(), { role: "owner" }, "the Google cookie works exactly like the password one");

  answer({ ...good, email: "someone@else.com" });
  assert.match((await back()).headers.get("location"), /not%20allowed/);
  answer({ ...good, aud: "other-app" });
  assert.match((await back()).headers.get("location"), /not%20meant%20for%20this%20app/);
  answer({ ...good, email_verified: false });
  assert.match((await back()).headers.get("location"), /not%20verified/);
});
