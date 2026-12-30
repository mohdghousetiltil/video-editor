// The services behind the credit bank are never named in the app (lib/credit-bank.js). Messages built in many places can still
// carry a name (a provider's own error, an old note), so every JSON answer has its message fields read through say() on the way out.
// Only text meant for a person is touched: ids, model names, routes and numbers pass as they are.
const RULES = [
  [/OPENROUTER_API_KEY missing\.[^"]*?(?=$|\n)/g, "The AI credits aren't connected on this server."],
  [/\b(OPENROUTER_API_KEY|FAL_ADMIN_KEY|FAL_KEY|BYTEPLUS_KEY|BYTEPLUS_API_KEY)\b/g, "the credit bank's key"],
  [/\bOpenRouter's\b/gi, "the AI service's"],
  [/\bOpenRouter\b/gi, "the AI service"],
  [/\bfal\.ai's\b/gi, "the persona service's"],
  [/\b(the )?fal\.ai\b/gi, "the persona service"],
  [/(?<![\w/-])(the )?fal(?![\w/-])/gi, "the persona service"],
  [/\b(the )?BytePlus( ModelArk)?\b/gi, "the extra video service"],
  [/\bModelArk\b/gi, "the extra video service"],
];
const say = (t) => { if (typeof t !== "string" || !/openrouter|fal|byteplus|modelark/i.test(t)) return t; for (const [re, to] of RULES) t = t.replace(re, to); return t.replace(/(^|[.!?:]\s+)the (AI|persona|extra|credit)/g, (m, a, b) => a + "The " + b); };
const TEXT = /^(error|errors|note|notes|step|warning|warnings|message|why|problem|problems|detail|reason|hint|fix|what|say)$/;
function scrub(o, depth = 0) {
  if (!o || typeof o !== "object" || depth > 6) return o;
  if (Array.isArray(o)) { for (const x of o) scrub(x, depth + 1); return o; }
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (TEXT.test(k)) { if (typeof v === "string") o[k] = say(v); else if (Array.isArray(v)) o[k] = v.map((x) => (typeof x === "string" ? say(x) : scrub(x, depth + 1))); else scrub(v, depth + 1); }
    else if (v && typeof v === "object") scrub(v, depth + 1);
  }
  return o;
}
module.exports = { say, scrub };
