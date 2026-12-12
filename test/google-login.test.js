const test = require("node:test");
const assert = require("node:assert/strict");
const g = require("../lib/google-login");

const env = { GOOGLE_CLIENT_ID: "cid.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s", GOOGLE_ALLOWED_EMAILS: "Me@Gmail.com, you@gmail.com" };
const tok = (c) => "x." + Buffer.from(JSON.stringify(c)).toString("base64url") + ".y";

test("google login is on only with id, secret and an allowed e-mail", () => {
  assert.equal(g.enabled(env), true);
  assert.equal(g.enabled({ ...env, GOOGLE_ALLOWED_EMAILS: "" }), false);
  assert.equal(g.enabled({ ...env, GOOGLE_CLIENT_SECRET: "" }), false);
  assert.equal(g.enabled({}), false);
});
test("the sign-in link carries the state and asks only for e-mail", () => {
  const u = new URL(g.authUrl({ clientId: "c", redirectUri: "http://h/auth/google/callback", state: "abc" }));
  assert.equal(u.hostname, "accounts.google.com");
  assert.equal(u.searchParams.get("state"), "abc"); assert.equal(u.searchParams.get("scope"), "openid email");
  assert.equal(g.newState().length, 36);
});
test("only a verified, allowed address issued to this app gets in", () => {
  const ok = { aud: env.GOOGLE_CLIENT_ID, iss: "https://accounts.google.com", exp: Date.now() / 1000 + 600, email: "me@gmail.com", email_verified: true };
  assert.deepEqual(g.verdict(ok, env), { ok: true, email: "me@gmail.com" });
  assert.equal(g.verdict({ ...ok, email: "stranger@gmail.com" }, env).ok, false);
  assert.equal(g.verdict({ ...ok, aud: "other" }, env).ok, false);
  assert.equal(g.verdict({ ...ok, email_verified: false }, env).ok, false);
  assert.equal(g.verdict({ ...ok, iss: "https://evil.example" }, env).ok, false);
  assert.equal(g.verdict({ ...ok, exp: 1 }, env).ok, false);
  assert.equal(g.verdict(null, env).ok, false);
});
test("the code exchange reads the id token and reports Google's refusal", async () => {
  const c = { email: "me@gmail.com" };
  const good = await g.exchange({ code: "c", clientId: "a", clientSecret: "b", redirectUri: "r", fetchFn: async () => ({ ok: true, json: async () => ({ id_token: tok(c) }) }) });
  assert.equal(good.email, "me@gmail.com");
  await assert.rejects(g.exchange({ code: "c", clientId: "a", clientSecret: "b", redirectUri: "r", fetchFn: async () => ({ ok: false, json: async () => ({ error: "invalid_grant" }) }) }), /invalid_grant/);
});
