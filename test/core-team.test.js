// Core does its own work with all its tools and can hand jobs to a team of agents, each with only its own tools. No network.
const test = require("node:test");
const assert = require("node:assert");
const { AGENTS, coreSystem, runCore } = require("../lib/core-team");
const { TOOLS, WEB_TOOL } = require("../lib/script-agent");

const job = (agent, task, direct) => ({ id: "c" + agent + Math.random(), function: { name: "give_job", arguments: JSON.stringify({ agent, task, ...(direct ? { reply_is_answer: true } : {}) }) } });
const call = (name, args = {}) => ({ id: "t" + name, function: { name, arguments: JSON.stringify(args) } });
const messages = [{ role: "system", content: coreSystem() }, { role: "user", content: "hello" }];

test("every tool belongs to an agent or to Core's memory, and no agent names a tool that doesn't exist", () => {
  const all = new Set([...TOOLS, WEB_TOOL].map((t) => t.function.name)), owned = new Set(["remember", "forget", "recall_chats", "project_note", "project_open", "my_influencers", ...require("../lib/core-auto").TOOLS.map((t) => t.function.name), ...Object.values(AGENTS).flatMap((a) => a.tools)]);
  assert.deepEqual([...all].filter((n) => !owned.has(n)), []);
  assert.deepEqual([...owned].filter((n) => !all.has(n)), []);
});

test("Core keeps all its own tools and is also offered the team", async () => {
  let offered;
  await runCore({ messages, deps: {}, chat: async (m, tools) => { offered = tools.map((t) => t.function.name).sort(); return { message: { content: "hi" } }; } });
  assert.deepEqual(offered, ["give_job", "consult", ...TOOLS.map((t) => t.function.name).filter((n) => !["ask_orchestrator", "ask_director"].includes(n))].sort());
});

test("a job goes to the agent with its own tools, and the report comes back to Core", async () => {
  const seen = []; let core = 0;
  const chat = async (m, tools) => {
    if (m[0].content.startsWith("You are Nova")) { if (core++ === 0) return { message: { tool_calls: [job("database", "what is stored?")] }, cost: 1 }; seen.push(m.at(-1).content); return { message: { content: "You have two tables." }, cost: 1 }; }
    seen.push(tools.map((t) => t.function.name).sort().join()); return { message: { content: "videos and users" }, cost: 1 };
  };
  const r = await runCore({ messages, deps: {}, chat });
  assert.equal(seen[0], "db_change,db_query,db_tables");
  assert.match(seen[1], /videos and users/);
  assert.equal(r.text, "You have two tables.");
  assert.equal(r.cost, 3);
});

test("an agent can't use another agent's tool by naming it", async () => {
  let ran = false, n = 0, reply = "";
  const chat = async (m) => {
    if (m[0].content.startsWith("You are Nova")) return { message: { tool_calls: [job("researcher", "look", true)] } };
    if (n++ === 0) return { message: { tool_calls: [call("db_change", { sql: "delete from t where 1=1" })] } };
    reply = m.at(-1).content; return { message: { content: "report" } };
  };
  await runCore({ messages, deps: { coreDb: { run: async () => { ran = true; return {}; } } }, chat });
  assert.equal(ran, false);
  assert.match(reply, /not one of your tools/);
});

test("Core does everyday work itself, without an agent; web search only when Search is on", async () => {
  let n = 0, told = "", ran = false;
  const chat = async (m) => { if (n++ === 0) return { message: { tool_calls: [call("db_query", { sql: "select 1" }), call("web_search", { query: "x" })] } }; told = m.slice(-2).map((x) => x.content).join(" | "); return { message: { content: "ok" } }; };
  const r = await runCore({ messages, deps: { coreDb: { run: async () => { ran = true; return { count: 1 }; } } }, chat });
  assert.equal(ran, true);
  assert.match(told, /not one of your tools/);
  assert.equal(r.text, "ok");
});

test("a script from the Writer reaches the owner word for word, with no extra Core call", async () => {
  let core = 0;
  const chat = async (m) => (m[0].content.includes("You are Nova,") && !m[0].content.includes("You are the Writer") ? (core++, { message: { tool_calls: [job("writer", "a 30 s story")] } }) : { message: { content: "TITLE: The goat" } });
  const r = await runCore({ messages, deps: {}, chat, writerSystem: "write well" });
  assert.equal(r.text, "TITLE: The goat");
  assert.equal(core, 1);
});

test("the next agent is handed what the one before it returned", async () => {
  let core = 0, brief = "";
  const chat = async (m) => {
    const s = m[0].content;
    if (s.startsWith("You are Nova")) return ++core === 1 ? { message: { tool_calls: [{ id: "w", function: { name: "give_job", arguments: JSON.stringify({ agent: "writer", task: "story", reply_is_answer: false }) } }] } } : core === 2 ? { message: { tool_calls: [job("orchestrator", "plan it")] } } : { message: { content: "planned" } };
    if (s.includes("You are the Orchestrator")) { brief = m.at(-1).content; return { message: { content: "6 shots" } }; }
    return { message: { content: "TITLE: The goat" } };
  };
  const r = await runCore({ messages, deps: {}, chat });
  assert.match(brief, /TITLE: The goat/);
  assert.equal(r.text, "planned");
});
