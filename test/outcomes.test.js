// Outcomes: calls and test runs are kept (file and database) and turned into plain advice.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const outcomes = require("../lib/outcomes");

test("outcomes are saved to the file and the database, and a database outage loses nothing", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "out-")), saved = [], error = console.error;
  let down = false;
  const database = { query: async (sql, p) => { if (down) throw new Error("down"); if (/^INSERT/.test(sql)) saved.push(JSON.parse(p[2])); return { rows: saved.map((data) => ({ data })).reverse() }; } };
  try {
    outcomes.init({ dir, database });
    await outcomes.record("call", { task: "text", provider: "A", model: "a", ok: true, ms: 100 });
    assert.equal(saved.length, 1);
    assert.equal((await outcomes.summary()).from, "database");
    down = true; console.error = () => {};
    await outcomes.record("call", { task: "text", provider: "A", model: "a", ok: false, why: "HTTP 503", ms: 5 });
    const s = await outcomes.summary();
    assert.equal(s.from, "this computer"); assert.equal(s.calls[0].calls, 2);
  } finally { console.error = error; fs.rmSync(dir, { recursive: true, force: true }); }
});

test("advice needs 5 calls, names the slow and the failing, and lists failing tests", () => {
  const call = (model, ms, ok = true) => ({ kind: "call", task: "text", provider: "p", model, ok, ms });
  assert.deepEqual(outcomes.report([call("slow", 9000)]).improve, []);
  const items = [...Array(5)].flatMap(() => [call("fast", 1000), call("slow", 9000), call("bad", 1000, false)]);
  items.push({ kind: "test", passed: 1, failed: 1, skipped: 0, failures: ["x breaks"] });
  const text = outcomes.report(items).improve.join(" ");
  assert.match(text, /x breaks/); assert.match(text, /slow is slow/); assert.match(text, /bad \(text\) fails 100%/);
});
