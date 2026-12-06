// Web Push without a package: VAPID (RFC 8292) with node:crypto, and pushes that carry no payload (so no encryption is
// needed). The service worker (public/sw.js) shows the message itself, asking /api/push/note for the words.
// Subscriptions are kept per space in data/push.json; the VAPID key pair is made once and kept in data/vapid.json
// (or taken from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY when the host has no persistent data folder).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const b64u = (b) => Buffer.from(b).toString("base64url");

function createWebPush({ dir, subject, fetchImpl = fetch }) {
  const keyFile = path.join(dir, "vapid.json"), subFile = path.join(dir, "push.json");
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
  const writeJson = (f, v) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f + ".tmp", JSON.stringify(v)); fs.renameSync(f + ".tmp", f); };

  let keys = null;
  function vapid() {
    if (keys) return keys;
    const pub = (process.env.VAPID_PUBLIC_KEY || "").trim(), priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
    let k = pub && priv ? { pub, priv } : readJson(keyFile, null);
    if (!k || !k.pub || !k.priv) {
      const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
      const j = publicKey.export({ format: "jwk" });
      k = { pub: b64u(Buffer.concat([Buffer.from([4]), Buffer.from(j.x, "base64url"), Buffer.from(j.y, "base64url")])), priv: privateKey.export({ format: "jwk" }).d };
      try { writeJson(keyFile, k); } catch (e) { console.error("saving VAPID keys failed:", e.message); }
    }
    const raw = Buffer.from(k.pub, "base64url");
    const privateKey = crypto.createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: k.priv, x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33, 65)) } });
    return (keys = { pub: k.pub, privateKey });
  }

  // the Authorization header for one push service (the token names the service it is for)
  function authHeader(endpoint, now = Date.now()) {
    const { pub, privateKey } = vapid();
    const head = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
    const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
    const sig = crypto.sign("sha256", Buffer.from(head + "." + claims), { key: privateKey, dsaEncoding: "ieee-p1363" });
    return `vapid t=${head}.${claims}.${b64u(sig)}, k=${pub}`;
  }

  const all = () => readJson(subFile, {});
  const subsOf = (who) => (all()[who] || []);
  function add(who, sub) {
    if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000) throw Object.assign(new Error("That is not a push subscription."), { status: 400 });
    const a = all(), list = (a[who] || []).filter((s) => s.endpoint !== sub.endpoint);
    list.unshift({ endpoint: sub.endpoint, added: Date.now() });
    a[who] = list.slice(0, 8);
    writeJson(subFile, a);
  }
  function remove(who, endpoint) {
    const a = all(); a[who] = (a[who] || []).filter((s) => s.endpoint !== endpoint); writeJson(subFile, a);
  }

  // one empty push to every device of this space; a subscription the service says is gone (404/410) is dropped
  // the words for the next notification of this space (the push carries none: the service worker asks for them)
  const notes = new Map();
  async function notify(who, note) {
    if (note) notes.set(who, { ...note, at: Date.now() });
    const list = subsOf(who);
    let sent = 0;
    for (const s of list) {
      try {
        const r = await fetchImpl(s.endpoint, { method: "POST", headers: { Authorization: authHeader(s.endpoint), TTL: "86400", Urgency: "normal", "Content-Length": "0" }, signal: AbortSignal.timeout(15000) });
        if (r.status === 404 || r.status === 410) remove(who, s.endpoint);
        else if (r.ok) sent++;
        else console.error("push refused:", r.status);
      } catch (e) { console.error("push failed:", e.message); }
    }
    return sent;
  }

  return { publicKey: () => vapid().pub, authHeader, add, remove, count: (who) => subsOf(who).length, notify, note: (who) => { const n = notes.get(who); return n && Date.now() - n.at < 6 * 3600000 ? n : null; } };
}

module.exports = { createWebPush };
