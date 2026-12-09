// Explanation cards for Illustrated Story: a number, a short list, steps, a comparison or a definition drawn over the
// picture while the narrator says it. Drawn by FFmpeg (libass), free, no model call here. The planner may suggest a card;
// the code only keeps one whose numbers the narration really says, so a card can never add a fact.
const TYPES = { title: "Title", stat: "Big number", points: "Key points", steps: "Steps", compare: "Comparison", definition: "Definition" };
const MIN_SCENE = 2.0; // seconds a scene needs to carry a card

const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>{}\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).trim();
const digits = (t) => (String(t).replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) || []);

// whatever the planner wrote -> a card of a known shape, or null
function cleanCard(raw, narration) {
  if (!raw || typeof raw !== "object" || !TYPES[raw.type]) return null;
  const type = raw.type, head = clean(raw.head, 30), value = clean(raw.value, 14);
  const lines = (Array.isArray(raw.lines) ? raw.lines : []).map((x) => clean(x, type === "definition" ? 100 : 34)).filter(Boolean).slice(0, type === "compare" ? 2 : type === "definition" ? 1 : 4);
  const ok = type === "title" ? !!head : type === "stat" ? !!value : type === "points" || type === "steps" ? lines.length >= 2 : type === "compare" ? lines.length === 2 : lines.length === 1 && !!head;
  if (!ok) return null;
  const said = new Set(digits(narration));
  if (![head, value, ...lines].every((t) => digits(t).every((d) => said.has(d)))) return null; // a figure the narrator never said
  return { type, head, lines: type === "stat" || type === "title" ? [] : lines, value: type === "stat" ? value : "" };
}

const stamp = (t) => { const c = Math.max(0, Math.round(t * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, "0")}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`; };

// break text into lines of at most `max` characters
function wrap(text, max) {
  const out = [];
  let cur = "";
  for (const w of String(text).split(" ")) {
    if (cur && (cur + " " + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
  }
  if (cur) out.push(cur);
  return out;
}

const YELLOW = "&H4AD5FF&", WHITE = "&HFFFFFF&", PANEL = "&H1A0E0B&";

// the ASS file for one scene's card (times are inside the scene: 0 .. seconds). null when the scene is too short.
function script(card, seconds, W, H) {
  if (!card || seconds < MIN_SCENE) return null;
  const tall = H > W, base = Math.min(W, H), pad = Math.round(base * 0.034), bar = Math.round(base * 0.01);
  const headSize = Math.round(base * 0.072), bodySize = Math.round(base * 0.057), big = Math.round(base * (tall ? 0.2 : 0.22));
  const pw = Math.round(W * (tall ? 0.88 : card.type === "stat" || card.type === "title" || card.type === "compare" ? 0.5 : 0.56));
  const inner = pw - pad * 2 - bar, cpl = (size) => Math.max(8, Math.floor(inner / (size * 0.5)));
  const rows = []; // { text, size, color, gap }
  const add = (text, size, color, gapBefore = 0, indent = "") => wrap(text, cpl(size)).forEach((t, i) => rows.push({ text: (i ? indent : "") + t, size, color, gap: i ? 0 : gapBefore }));
  if (card.type === "stat") { add(card.value, big, WHITE); if (card.head) add(card.head, headSize, YELLOW, Math.round(base * 0.01)); }
  else if (card.type === "title") add(card.head, Math.round(base * 0.095), WHITE);
  else if (card.type === "compare") { if (card.head) add(card.head, Math.round(headSize * 0.8), YELLOW); add(card.lines[0], bodySize + 4, WHITE, Math.round(base * 0.012)); add("VS", Math.round(bodySize * 0.8), YELLOW, Math.round(base * 0.008)); add(card.lines[1], bodySize + 4, WHITE, Math.round(base * 0.008)); }
  else {
    if (card.head) add(card.head, headSize, YELLOW);
    card.lines.forEach((l, i) => add(card.type === "steps" ? `${i + 1}   ${l}` : `•  ${l}`, bodySize, WHITE, i ? Math.round(base * 0.012) : Math.round(base * 0.014), "     "));
  }
  const center = card.type === "stat" || card.type === "title" || card.type === "compare";
  const ph = rows.reduce((h, r) => h + r.gap + Math.round(r.size * 1.12), 0) + pad * 2;
  const px = center ? Math.round((W - pw) / 2) : Math.round(W * 0.06), bottom = Math.round(H * (tall ? 0.88 : 0.9)), py = bottom - ph;
  const a = 0.35, b = Math.max(a + 1.2, seconds - 0.15), when = `${stamp(a)},${stamp(Math.min(b, seconds - 0.05))}`, rise = Math.round(base * 0.03);
  const ev = [];
  const move = (x, y) => `\\move(${x},${y + rise},${x},${y},0,260)\\fad(200,220)`;
  ev.push(`Dialogue: 0,${when},Card,,0,0,0,,{\\an7${move(px, py)}\\1c${PANEL}\\1a&H1F&\\p1}m 0 0 l ${pw} 0 ${pw} ${ph} 0 ${ph}{\\p0}`);
  ev.push(`Dialogue: 1,${when},Card,,0,0,0,,{\\an7${move(px, py)}\\1c${YELLOW}\\p1}m 0 0 l ${bar} 0 ${bar} ${ph} 0 ${ph}{\\p0}`);
  let y = py + pad;
  for (const r of rows) {
    y += r.gap;
    const x = center ? px + Math.round(pw / 2) + Math.round(bar / 2) : px + bar + pad;
    ev.push(`Dialogue: 2,${when},Card,,0,0,0,,{\\${center ? "an8" : "an7"}\\q2${move(x, y)}\\fs${r.size}\\1c${r.color}}${r.text}`);
    y += Math.round(r.size * 1.12);
  }
  return ["[Script Info]", "ScriptType: v4.00+", `PlayResX: ${W}`, `PlayResY: ${H}`, "WrapStyle: 2", "ScaledBorderAndShadow: yes", "", "[V4+ Styles]",
    "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
    `Style: Card,Anton,${bodySize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`, "", "[Events]", "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text", ...ev, ""].join("\n");
}

// the planner's instruction, added to the picture plan when cards are on
const RULES = `CARDS: for lines where a viewer would want to read something, add "card" (otherwise null):
{"type": "stat | points | steps | compare | definition | title", "head": "max 28 characters", "lines": ["max 30 characters each"], "value": "stat only"}
stat = one figure the narrator says (value exactly as said, head says what it is); points = 2 to 4 short items; steps = 2 to 4 steps in order; compare = exactly 2 lines, the two things being compared; definition = head is the term, one line explains it; title = a chapter title, head only.
Use only words and numbers the narration says. Never add a fact, a number or a claim. At most one card in every four lines, never on two lines in a row, never on the first line.`;

module.exports = { TYPES, MIN_SCENE, RULES, cleanCard, script, wrap, digits };
