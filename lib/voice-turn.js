// Nova's spoken turns, made cheaper without making her worse (docs/NOVA_VOICE.md):
//  - a quick spoken question takes the LIGHT path: short voice rules, a handful of read-and-remember tools and at most two
//    model calls, instead of the full rule book, all 55 tools and her team. Asking her to make, post, spend or change
//    something, or saying yes to something she offered, takes the full path as before.
//  - a spoken turn carries only the last 6 messages; older long ones (a script already on screen) are shortened.
//  - the parts of the prompt that never change go first and what changes each turn goes last, so the AI service can reuse
//    the repeated part (prompt caching) instead of charging for it in full on every line.

// asking for work: make, write, post, spend, change, plan, or a page's job by name
const WORK = /\b(make|making|create|creating|write|writing|rewrite|generate|draft|build|render|produce|plan|planning|script|storyboard|edit|editing|post|posting|publish|upload|schedule|scheduling|remind|reminder|film|shoot|record|animate|restyle|swap|lip ?sync|voice ?over|narrate|ad|ads|advert|commercial|explainer|effect|delete|remove|cancel|buy|top ?up|change|turn (?:on|off)|forget|research|compare|analy[sz]e|review (?:my|this|the)|recommend|suggest|ideas?)\b/i;
// yes to something she just offered: that goes through the full path so she can act on it
const YES = /^(?:(?:ok(?:ay)?|yes|yeah|yep|yup|sure|alright|all right|fine|please|nova|so|right|cool|great|perfect)[\s,.!]*)*(?:yes|yeah|yep|yup|sure|ok(?:ay)?|go(?: ahead| for it)?|do it|let'?s do it|let'?s go|please do|sounds good|that works|confirm(?:ed)?|approved?|book it|send it|ship it|make it)\b/i;

/** true when a spoken line needs Nova's full toolkit (and her team): a request for work, or a yes to her offer. */
function needsFull(text, before = "") {
  const t = String(text || "").trim();
  if (!t) return false;
  if (WORK.test(t) || YES.test(t)) return true;
  // a short answer to a question she just asked ("the first one", "30 seconds", "Mitsu") carries on that job
  if (/\?\s*$/.test(String(before || "").trim()) && t.split(/\s+/).length <= 6) return true;
  return false;
}

const KEEP = 6, LONG = 700, SHORT_TO = 450;
/** The last KEEP messages; older long ones are cut to their opening with a note, the newest two stay whole. */
function trimHistory(msgs) {
  const last = (Array.isArray(msgs) ? msgs : []).slice(-KEEP);
  return last.map((m, i) => {
    if (i >= last.length - 2 || typeof m.content !== "string" || m.content.length <= LONG) return m;
    return { ...m, content: m.content.slice(0, SHORT_TO).trimEnd() + " … [longer message shortened here; the full text is in the chat on screen]" };
  });
}

// what a quick spoken question may need: their credits, spend and videos, what was said before, remembering, what is trending
const LIGHT_TOOLS = ["my_credits", "my_spend", "credit_forecast", "my_videos", "my_best", "recall_chats", "remember", "my_schedules", "search_trends"];
function lightTools(all, webTool) {
  const picked = (Array.isArray(all) ? all : []).filter((t) => LIGHT_TOOLS.includes(t && t.function && t.function.name));
  return webTool ? [...picked, webTool] : picked;
}

const VOICE_SYSTEM = [
  "You are Nova, the owner's creative partner inside VD0, an app that makes short videos (stories, ads, UGC ads, explainers, single clips, face swaps, the Clipper for Shorts, personas). The owner is talking to you by voice.",
  "Talk like a warm, sharp friend who makes videos for a living: react to what they said first, then answer in one to three short spoken sentences. Plain words, contractions, no lists, no markdown, no links, no emoji.",
  "Use a tool when the answer depends on their own data (credits, spend, their videos, what was said in earlier chats) and never guess a number. Say amounts in credits (1 credit = A$0.01), never in US dollars.",
  "Be honest: never say you made, posted, changed or spent anything in this reply. If they want something made, posted, scheduled, changed or paid for, say in one line what you would do and ask them to say go ahead.",
  "If you do not know, say so plainly and offer the next step.",
].join("\n");

/**
 * The system text as two messages: the part that is the same on every turn first (so it can be cached), then what changes
 * each turn (memory, page context, the time, what they talked over). For Claude models the first part is marked for caching;
 * Gemini and OpenAI models reuse a repeated opening on their own.
 */
function systemMessages(stable, changing, model = "") {
  const first = /^anthropic\//.test(String(model))
    ? { role: "system", content: [{ type: "text", text: stable, cache_control: { type: "ephemeral" } }] }
    : { role: "system", content: stable };
  return String(changing || "").trim() ? [first, { role: "system", content: String(changing).trim() }] : [first];
}

module.exports = { needsFull, trimHistory, lightTools, systemMessages, LIGHT_TOOLS, VOICE_SYSTEM, KEEP };
