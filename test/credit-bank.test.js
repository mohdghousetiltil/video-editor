// The VD0 credit bank (lib/credit-bank.js): AI credits and Persona credits backed by what the two services hold, the admin drawing on
// the pool, users (later) on a monthly share, every cost charged once, nothing new started when a kind is nearly out, and the
// services never named to a person (lib/hide-services.js). Run with the rate pinned at 1 (1 US dollar = 100 credits).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { createBank, kindOf } = require("../lib/credit-bank");
const { createSpend } = require("../lib/spend");
const { say, scrub } = require("../lib/hide-services");
const space = require("../lib/space");

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "bank-"));
const bankWith = (pool, more = {}) => { const told = []; const b = createBank({ DATA: more.DATA || dir(), readPool: async () => pool, notify: async (n) => { told.push(n); }, ...more }); b.told = told; return b; };

test("two kinds: the text and speech service is AI credits, everything else Persona credits", () => {
  assert.equal(kindOf("openrouter"), "ai"); assert.equal(kindOf(undefined), "ai");
  assert.equal(kindOf("fal"), "persona"); assert.equal(kindOf("byteplus"), "persona");
});

test("the admin sees the pool in credits, with what was used this month; the defaults are two balances and rollover", async () => {
  const b = bankWith({ ai: 20, persona: 50 });
  b.charge("owner", "openrouter", 0.5, "r1");
  b.charge("owner", "fal", 2, "r2");
  const v = await b.balance("owner", true);
  assert.equal(v.admin, true); assert.equal(v.combined, false); assert.equal(v.rollover, true);
  assert.equal(v.kinds.ai.name, "AI credits"); assert.equal(v.kinds.persona.name, "Persona credits");
  assert.equal(v.kinds.ai.credits, 2000); assert.equal(v.kinds.persona.credits, 5000);
  assert.equal(v.kinds.ai.month, 50); assert.equal(v.kinds.persona.month, 200);
  assert.equal(v.total, 7000);
});

test("a cost logged twice (a restart) is charged once", async () => {
  const b = bankWith({ ai: 10, persona: 10 });
  b.charge("owner", "fal", 1, "same"); b.charge("owner", "fal", 1, "same");
  assert.equal(b.ledger().filter((r) => r.type === "charge").length, 1);
});

test("low: the admin is told once a day; nearly out: new paid work of that kind waits, the other kind goes on", async () => {
  const low = bankWith({ ai: 4, persona: 100 }); // 400 AI credits, under the 500 floor
  assert.equal((await low.pool(true)).ai.state, "low");
  await low.pool(true);
  assert.equal(low.told.length, 1, "one note, not one per check");
  assert.match(low.told[0].title, /AI credits are running low/);
  assert.equal(await low.block("owner", "ai", 0.01), null, "low still works");
  const out = bankWith({ ai: 0.3, persona: 100 }); // 30 AI credits, under the 50 reserve
  assert.match(await out.block("owner", "ai", 0), /AI credits are nearly out/);
  assert.equal(await out.block("owner", "persona", 1), null);
  const tight = bankWith({ ai: 100, persona: 3 }); // 300 Persona credits: a 2-dollar clip would leave less than the 150 reserve
  assert.match(await tight.block("owner", "persona", 2), /Persona credits are nearly out/);
});

test("users (later): a monthly share moves out of the pool, their work is held against it and charged after, the pool can't be overspent", async () => {
  const b = bankWith({ ai: 50, persona: 100 });
  const v = await b.allocate("ava", { ai: 1000, persona: 3000 }, { plan: "Creator", renews: "2027-02-01" });
  assert.equal(v.kinds.ai.credits, 1000); assert.equal(v.kinds.persona.credits, 3000); assert.equal(v.plan, "Creator");
  assert.equal((await b.balance("owner", true)).kinds.persona.credits, 7000, "promised credits are no longer free for the admin");
  assert.match(await b.block("ava", "persona", 40), /needs about 4,000 Persona credits; you have 3,000/);
  assert.equal(await b.block("ava", "persona", 20), null);
  b.charge("ava", "fal", 12.5, "clip1");
  assert.equal((await b.balance("ava")).kinds.persona.credits, 1750);
  await assert.rejects(b.allocate("ben", { persona: 9000 }), /can't back 9,000 Persona credits/);
  await assert.rejects(b.allocate("owner", { ai: 10 }), /admin uses the bank directly/);
});

test("rollover off: unused credits expire when the month renews; on: they carry over", async () => {
  const on = bankWith({ ai: 100, persona: 100 });
  await on.allocate("ava", { ai: 500 }, { plan: "P", renews: "2027-02-01" });
  await on.allocate("ava", { ai: 500 }, { plan: "P", renews: "2027-03-01" });
  assert.equal((await on.balance("ava")).kinds.ai.credits, 1000);
  const off = bankWith({ ai: 100, persona: 100 });
  off.configure({ rollover: false });
  await off.allocate("ava", { ai: 500 }, { plan: "P", renews: "2027-02-01" });
  await off.allocate("ava", { ai: 500 }, { plan: "P", renews: "2027-03-01" });
  assert.equal((await off.balance("ava")).kinds.ai.credits, 500);
  assert.ok(off.ledger({ who: "ava" }).some((r) => r.type === "expire"));
});

test("settings are kept on disk and change easily (admin)", async () => {
  const DATA = dir();
  const a = bankWith({ ai: 1, persona: 1 }, { DATA });
  a.configure({ combined: true, floor: { ai: 900 } });
  const b = bankWith({ ai: 1, persona: 1 }, { DATA });
  assert.equal(b.config().combined, true); assert.equal(b.config().floor.ai, 900); assert.equal(b.config().rollover, true);
});

test("the spend log charges the bank, and the limit checks ask it", async () => {
  const DATA = dir();
  const b = bankWith({ ai: 0.2, persona: 100 }, { DATA });
  await b.pool(true);
  const spend = createSpend({ DATA, API: "http://x", getKey: () => "", getCap: () => 0, bank: b });
  space.run("owner", () => spend.log("Story", 0.05, "m", "job1", "fal"));
  assert.equal(b.ledger()[0].kind, "persona"); assert.equal(b.ledger()[0].credits, -5);
  assert.match(await space.run("owner", () => spend.capBlock()), /AI credits are nearly out/);
  const ok = bankWith({ ai: 0.6, persona: 1.5 }, { DATA: dir() }); await ok.pool(true);
  const s2 = createSpend({ DATA: dir(), API: "http://x", getKey: () => "", getCap: () => 0, bank: ok });
  assert.match(space.run("owner", () => s2.videoBlock(0.5)), /Neither AI credits nor Persona credits/, "a video neither kind can pay for never starts");
  const s3 = createSpend({ DATA: dir(), API: "http://x", getKey: () => "", getCap: () => 0, bank: b });
  assert.equal(space.run("owner", () => s3.videoBlock(0.5)), null, "one kind can pay: it may start");
});

test("the services are never named to a person; ids and routes pass untouched", () => {
  assert.equal(say("OpenRouter refused the request."), "The AI service refused the request.");
  assert.equal(say("OPENROUTER_API_KEY missing. Put it in .env and restart."), "The AI credits aren't connected on this server.");
  assert.equal(say("The clip went to fal.ai instead."), "The clip went to the persona service instead.");
  assert.equal(say("BytePlus ModelArk is down"), "The extra video service is down");
  const o = scrub({ error: "fal error 500", model: "fal-ai/kling", route: "fal", stages: [{ name: "Filming", note: "made through OpenRouter" }], warnings: ["fal.ai busy"] });
  assert.equal(o.model, "fal-ai/kling"); assert.equal(o.route, "fal");
  assert.equal(o.error, "The persona service error 500");
  assert.equal(o.stages[0].note, "made through the AI service"); assert.equal(o.warnings[0], "The persona service busy");
});

test("no page names the services", () => {
  const pub = path.join(__dirname, "..", "public");
  const files = fs.readdirSync(pub).filter((f) => /\.(html|js)$/.test(f));
  for (const f of files) {
    const visible = fs.readFileSync(path.join(pub, f), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n")
      .replace(/j\.openrouter|route !== 'openrouter'|openrouter:\s*or/g, "");
    assert.doesNotMatch(visible, /OpenRouter|fal\.ai|BytePlus|ModelArk|openrouter\.ai/, f);
  }
});
