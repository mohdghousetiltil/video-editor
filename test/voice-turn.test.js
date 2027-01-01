const test = require("node:test");
const assert = require("node:assert/strict");
const vt = require("../lib/voice-turn");
const sa = require("../lib/script-agent");

test("quick spoken questions take the light path", () => {
  for (const q of ["How many credits do I have left?", "What did I spend this week?", "How are my videos doing?", "What did we talk about yesterday?", "What's trending on TikTok right now?", "Check my credits"])
    assert.equal(vt.needsFull(q), false, q);
});

test("asking for work, or saying yes to her offer, takes the full path", () => {
  for (const q of ["Make a 20 second ad for my lipstick", "Write me a story about a cat", "Post my last video to TikTok", "Schedule a video for Sunday", "Give me some ideas", "Yes, go ahead", "Okay do it", "Sure", "Delete that draft"])
    assert.equal(vt.needsFull(q), true, q);
  assert.equal(vt.needsFull("the second one", "Which of these two hooks do you like?"), true); // a short answer to her question carries on the job
  assert.equal(vt.needsFull("the second one", "Here are your videos."), false);
});

test("spoken history keeps the last 6 messages and shortens older long ones", () => {
  const long = "x".repeat(5000);
  const msgs = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: i === 6 || i === 9 ? long : "m" + i }));
  const out = vt.trimHistory(msgs);
  assert.equal(out.length, 6);
  assert.equal(out[0].content, "m4");
  assert.ok(out[2].content.length < 600 && /shortened/.test(out[2].content)); // message 6: older and long
  assert.equal(out[5].content, long); // the newest two stay whole
  assert.equal(msgs[6].content, long); // the original is not changed
});

test("the light toolkit is a handful of read-and-remember tools, much smaller than the full list", () => {
  const light = vt.lightTools(sa.TOOLS, null);
  assert.ok(light.length >= 5 && light.length <= 9);
  assert.deepEqual(light.map((t) => t.function.name).sort(), [...vt.LIGHT_TOOLS].sort()); // every name is a real tool
  for (const t of light) assert.ok(!/make_|post_|schedule_video|schedule_run|propose_film|db_change/.test(t.function.name));
  assert.ok(JSON.stringify(light).length < JSON.stringify(sa.TOOLS).length / 5);
  assert.equal(vt.lightTools(sa.TOOLS, sa.WEB_TOOL).length, light.length + 1);
});

test("the unchanging system text comes first, what changes comes second", () => {
  const two = vt.systemMessages("RULES", "memory and time", "google/gemini-3.5-flash");
  assert.deepEqual(two, [{ role: "system", content: "RULES" }, { role: "system", content: "memory and time" }]);
  assert.equal(vt.systemMessages("RULES", "  ", "x").length, 1);
  const claude = vt.systemMessages("RULES", "m", "anthropic/claude-sonnet-5-5");
  assert.deepEqual(claude[0].content, [{ type: "text", text: "RULES", cache_control: { type: "ephemeral" } }]);
  assert.ok(vt.VOICE_SYSTEM.length < 2000);
});

test("the writer accepts the system text as several messages", async () => {
  const w = require("../lib/script-writer");
  let seen = null;
  await w.write({ call: async (m) => { seen = m; return { text: "Sure, you have 300 credits.", cost: 0 }; }, system: vt.systemMessages("A", "B", ""), messages: [{ role: "user", content: "hi" }], secs: 30 });
  assert.deepEqual(seen.map((m) => m.role), ["system", "system", "user"]);
  await w.write({ call: async (m) => { seen = m; return { text: "ok", cost: 0 }; }, system: "plain", messages: [{ role: "user", content: "hi" }], secs: 30 });
  assert.deepEqual(seen[0], { role: "system", content: "plain" });
});

test("decimals are spoken as 'point', money and sentence ends are left alone", () => {
  const { speakable } = require("../lib/nova-voice");
  assert.equal(speakable("Version 3.1 is fast."), "Version 3 point 1 is fast.");
  assert.equal(speakable("Kling 2.5.1 works"), "Kling 2 point 5 point 1 works");
  assert.equal(speakable("It costs $4.50."), "It costs $4.50.");
  assert.equal(speakable("Step 3. Then go."), "Step 3. Then go.");
});

test("on the phone, 3.1 is never split into two sentences", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../public/nova-voice.js"), "utf8");
  const clean = eval(src.match(/const clean = (\(t\) => \{[^\n]*\});/)[1]);
  const split = eval(src.match(/const sentences = (\(t\) => [^\n]*);/)[1]);
  const said = split(clean("version 3.1 is fast. Try it."));
  assert.deepEqual(said, ["version 3 point 1 is fast.", "Try it."]);
});
