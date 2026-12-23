// A model that can't turn reasoning off: the call is sent again with light reasoning, and the model is remembered.
const test = require("node:test");
const assert = require("node:assert");

test("reasoning is mandatory: retried once with reasoning on, then right the first time", async () => {
  const sent = [], real = global.fetch;
  global.fetch = async (url, opts) => {
    const b = JSON.parse(opts.body); sent.push(b);
    if (b.reasoning?.enabled === false || b.reasoning?.effort === "none")
      return new Response(JSON.stringify({ error: { code: 400, message: "Reasoning is mandatory for this endpoint and cannot be disabled." } }), { status: 400 });
    return new Response(JSON.stringify({ choices: [{ message: { content: "hi" } }] }), { status: 200 });
  };
  try {
    const { orFetch } = require("../lib/openrouter");
    const call = () => orFetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", body: JSON.stringify({ model: "test/thinker", max_tokens: 300, reasoning: { enabled: false }, messages: [{ role: "user", content: "x" }] }) });
    const r = await call();
    assert.equal(r.status, 200);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1].reasoning, { effort: "low", exclude: true });
    assert.equal(sent[1].max_tokens, 1800, "room for the thinking");
    sent.length = 0;
    assert.equal((await call()).status, 200);
    assert.equal(sent.length, 1, "remembered: no failed first try");
  } finally { global.fetch = real; }
});

test("other 400s and calls that already reason are left alone", () => {
  const { _withReasoning } = require("../lib/openrouter");
  assert.equal(_withReasoning({ body: JSON.stringify({ model: "m", reasoning: { effort: "low" } }) }), null);
  assert.equal(_withReasoning({ body: "not json" }), null);
});
