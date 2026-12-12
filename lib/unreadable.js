"use strict";
// Why a planner answer could not be read, in plain words, so the page can show the reason instead of "try again".
function unreadable(j, model, txt) {
  const ch = (j && j.choices && j.choices[0]) || {}, msg = ch.message || {}, fin = ch.finish_reason || ch.native_finish_reason || "";
  const text = String(txt != null ? txt : msg.content || "");
  const who = model ? " (" + String(model).split("/").pop() + ")" : "";
  let why;
  if (/length|max_tokens/i.test(fin)) why = "the answer was cut off because it was too long";
  else if (msg.refusal || /content_filter|safety/i.test(fin)) why = "the model declined this topic" + (msg.refusal ? ": " + String(msg.refusal).slice(0, 120) : "");
  else if (!text.trim()) why = "the model returned nothing" + (msg.reasoning ? " (it spent its time thinking)" : "");
  else if (text.indexOf("{") < 0) why = "the model answered in plain text instead of the plan: \u201c" + text.trim().slice(0, 90).replace(/\s+/g, " ") + "\u201d";
  else why = "the plan was broken part-way through (finish: " + (fin || "unknown") + ")";
  return "The planner" + who + " returned an unreadable answer: " + why + ". Try again.";
}
module.exports = { unreadable };

// A provider error with what OpenRouter tells us about it: which provider, its own words, the code. "Provider returned error" alone says nothing.
function providerWhy(e, fallback) {
  if (!e) return fallback || "failed";
  const m = e.metadata || {}, bits = [];
  let raw = m.raw; if (raw && typeof raw !== "string") { try { raw = JSON.stringify(raw); } catch { raw = ""; } }
  const msg = String(e.message || fallback || "failed");
  if (m.provider_name) bits.push("provider " + m.provider_name);
  if (e.code) bits.push("code " + e.code);
  if (Array.isArray(m.reasons) && m.reasons.length) bits.push("flagged: " + m.reasons.join(", "));
  if (raw) bits.push(String(raw).replace(/\s+/g, " ").slice(0, 220));
  if (/credit|insufficient|payment|quota|limit/i.test(msg + " " + (raw || "")) || e.code === 402) bits.push("this one is about credits or limits at the provider");
  return msg + (bits.length ? " (" + bits.join("; ") + ")" : "");
}
module.exports.providerWhy = providerWhy;
