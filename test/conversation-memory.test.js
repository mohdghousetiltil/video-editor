// Core's conversation memory: finding earlier chats by words and by day, and giving Core only short excerpts.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const mem = require("../lib/conversation-memory");
const agentTools = require("../lib/agent-tools");

// Wednesday 17 Dec 2025, noon local time
const NOW = new Date(2025, 11, 17, 12, 0, 0).getTime();
const at = (daysAgo, h = 10) => { const d = new Date(NOW); d.setDate(d.getDate() - daysAgo); d.setHours(h, 0, 0, 0); return d.getTime(); };

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "convmem-"));
  const file = path.join(dir, "core-chats.json");
  fs.writeFileSync(file, JSON.stringify([
    { id: "chat-backpack", u: at(1), title: "Backpack ad", msgs: [
      { role: "user", content: "Make a UGC ad for the hiking backpack", at: at(1) },
      { role: "assistant", content: "Creator-led lifestyle ad: she packs it on a trail, product close-ups of the zips, a natural recommendation at the end.", at: at(1) },
    ] },
    { id: "chat-lamp", u: at(8), title: "Desk lamp story", msgs: [
      { role: "user", content: "Write a script about a desk lamp that comes alive", at: at(8) },
      { role: "assistant", content: "Scene 1: a dark office, the lamp flickers on…", at: at(8) },
    ] },
    { id: "chat-models", u: at(3), title: "Model choice", msgs: [
      { role: "user", content: "Which video model should we use for product shots?", at: at(3) },
      { role: "assistant", content: "Use the cheaper model for wide shots and the better one for close-ups.", at: at(3) },
    ] },
    { id: "chat-gone", u: at(2), del: true },
    { id: "chat-now", u: at(0), title: "Today", msgs: [{ role: "user", content: "another backpack ad please", at: at(0) }] },
  ]));
  return { file, m: mem.create({ file, now: () => NOW }) };
}

test("dates: yesterday, a weekday, days ago and last week become ranges", () => {
  const y = mem.dateRange("the one from yesterday", NOW);
  assert.ok(y.from <= at(1) && at(1) < y.to);
  const tue = mem.dateRange("like the one last Tuesday", NOW); // 17 Dec is a Wednesday, so Tuesday is the 16th
  assert.equal(new Date(tue.from).getDate(), 16);
  const wed = mem.dateRange("on Wednesday", NOW); // said on a Wednesday: the week before
  assert.equal(new Date(wed.from).getDate(), 10);
  const ago = mem.dateRange("3 days ago", NOW);
  assert.ok(ago.from <= at(3) && at(3) < ago.to);
  const lw = mem.dateRange("last week", NOW);
  assert.ok(lw.from <= at(8) && at(8) < lw.to);
  assert.equal(mem.dateRange("make a new ad", NOW), null);
});

test("search finds the right earlier chat, skips the open chat and deleted chats", () => {
  const { m } = setup();
  const r = m.search("backpack ad", { exclude: "chat-now" });
  assert.equal(r[0].chat_id, "chat-backpack");
  assert.ok(!r.some((x) => x.chat_id === "chat-now" || x.chat_id === "chat-gone"));
  assert.match(r[0].answered, /Creator-led lifestyle/);
  assert.equal(m.search("model for close-ups")[0].chat_id, "chat-models");
});

test("Core is only handed past chats when the owner points back, and they stay short", () => {
  const { m } = setup();
  assert.deepEqual(m.relevant("Make a new ad for a water bottle", { exclude: "chat-now" }), []);
  const r = m.relevant("Make another ad like the one we discussed yesterday", { exclude: "chat-now" });
  assert.equal(r[0].chat_id, "chat-backpack");
  const text = m.contextText(r);
  assert.match(text, /FROM EARLIER CHATS/);
  assert.match(text, /Backpack ad/);
  assert.ok(text.length < 4000);
  // a wrong day still finds it at any time
  assert.equal(m.relevant("the backpack ad from last month we made before", { exclude: "chat-now" })[0].chat_id, "chat-backpack");
});

test("a date alone lists that day's chats", () => {
  const { m } = setup();
  const r = m.search("what did we do", { ...mem.dateRange("3 days ago", NOW) });
  assert.equal(r[0].chat_id, "chat-models");
});

test("the index follows the chats file when it changes", () => {
  const { file, m } = setup();
  assert.equal(m.search("volcano").length, 0);
  const chats = JSON.parse(fs.readFileSync(file, "utf8"));
  chats.push({ id: "chat-volcano", u: at(0), title: "Volcano", msgs: [{ role: "user", content: "a volcano erupting effect", at: at(0) }, { role: "assistant", content: "Ready.", at: at(0) }] });
  fs.writeFileSync(file, JSON.stringify(chats) + "\n");
  assert.equal(m.search("volcano")[0].chat_id, "chat-volcano");
});

test("the recall_chats tool: Core can look itself, and guests can't", async () => {
  const { m } = setup();
  assert.ok(agentTools.TOOLS.some((t) => t.function.name === "recall_chats"));
  const run = agentTools.run || agentTools.runTool;
  assert.equal(typeof run, "function");
  const ok = await run("recall_chats", { query: "desk lamp script" }, { chats: m, chatId: "chat-now" });
  assert.equal(ok.found[0].chat_id, "chat-lamp");
  const guest = await run("recall_chats", { query: "desk lamp" }, { chats: null });
  assert.match(guest.error, /not available/);
});
