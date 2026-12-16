// Core's tools call back into this same server. With a password or proxy key set, those calls must carry the server's own sign-in.
const test = require("node:test"), assert = require("node:assert");
const tools = require("../lib/agent-tools");

test("Core's calls to its own server carry the server's sign-in", async () => {
  const seen = [], real = global.fetch;
  global.fetch = async (url, o) => { seen.push({ url: String(url), cookie: (o.headers || {}).cookie }); return new Response(JSON.stringify({ error: "stop here" }), { status: 400 }); };
  const deps = { base: "http://self", headers: () => ({ cookie: "vd0_auth=t" }), extras: { plan: { scenes: [] } } };
  try {
    const format = Object.keys(require("../lib/ugc/life").FORMATS)[0];
    await tools.run("prepare_life_video", { format, topic: "a walk" }, deps);
    await tools.run("ask_orchestrator", { script: "A baker opens the shop early and finds a note on the door." }, deps);
    await tools.run("ask_director", {}, deps);
  } finally { global.fetch = real; }
  assert.deepStrictEqual(seen.map((x) => x.url.replace("http://self", "")), ["/api/studio/creators", "/api/plan", "/api/director"]);
  assert.ok(seen.every((x) => x.cookie === "vd0_auth=t"));
});
