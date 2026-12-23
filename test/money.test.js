// Money is shown in Australian dollars and 1 credit = A$0.01; costs stay recorded in US dollars as billed (lib/money.js)
const test = require("node:test"), assert = require("node:assert/strict");
const money = require("../lib/money");

test("money: credits are Australian cents, rounded up, and come back to the same US dollar budget", () => {
  money._set({ rate: 1.5, at: Date.now() });
  assert.equal(money.credits(1), 150); assert.equal(money.credits(0.101), 16, "a cost is never shown smaller than it is");
  assert.equal(money.fmt(2), "A$3.00"); assert.equal(+money.usdOf(150).toFixed(6), 1);
  assert.match(money.rule(), /1 credit = A\$0\.01/); assert.match(money.rule(), /never in US dollars/);
});

test("money: a broken or missing rate never changes prices, a good one is kept", async () => {
  money._set({ rate: 1.5, at: 0 });
  const bad = async () => ({ ok: true, json: async () => ({ rates: { AUD: 42 } }) });
  assert.equal((await money.refresh({ fetchFn: bad, force: true })).rate, 1.5);
  const down = async () => { throw new Error("offline"); };
  assert.equal((await money.refresh({ fetchFn: down, force: true })).rate, 1.5);
  const good = async () => ({ ok: true, json: async () => ({ rates: { AUD: 1.5396 } }) });
  assert.equal((await money.refresh({ fetchFn: good, force: true })).rate, 1.5396);
});
