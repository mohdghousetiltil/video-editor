// Core talks like a person: no fixed answer formula, no forced follow-up line, no recital of the machine's steps.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs");
const read = (f) => fs.readFileSync(__dirname + "/../" + f, "utf8");
const { AGENT_RULES } = require("../lib/script-agent"), team = require("../lib/core-team");

test("Core has a voice: a friend who makes videos, with opinions, no stock openers, no narrated tools", () => {
  assert.match(AGENT_RULES, /HOW YOU TALK/); assert.match(AGENT_RULES, /Have opinions/); assert.match(AGENT_RULES, /never start with Certainly/);
  assert.match(AGENT_RULES, /Never narrate your tools/);
});
test("the answer has no fixed formula: the length follows the question and the NEXT line is optional", () => {
  assert.doesNotMatch(AGENT_RULES, /ALWAYS finish with a line that says NEXT/);
  assert.doesNotMatch(AGENT_RULES, /then at most 3 short lines of points/);
  assert.match(AGENT_RULES, /Only when there is a natural next move/); assert.match(AGENT_RULES, /Leave the NEXT line off for small talk/);
  assert.doesNotMatch(AGENT_RULES, /BE INTERACTIVE/); assert.match(AGENT_RULES, /KEEP IT MOVING/);
  assert.match(read("public/scripts.html"), /if\(!m\) return \{body:String\(t\)\.trim\(\),next:\[\]\}/, "a reply with no NEXT line still shows");
});
test("small talk gets a real reply, not a menu of features", () => {
  assert.match(team.coreSystem(), /Small talk, greetings and thanks get a real, human reply/);
});
test("the cards' notes ask for a person's words, not the pipeline's steps", () => {
  const t = read("lib/agent-tools.js");
  assert.doesNotMatch(t, /read the product, research what sells, write three scripts/);
  assert.match(t, /Do not list the steps the Ad Maker takes/); assert.match(t, /use their bio, not a label/);
});
test("a failure is said in plain words in the chat", () => {
  const page = read("public/scripts.html");
  assert.match(page, /const friendlyErr=/); assert.match(page, /textContent=friendlyErr\(e\.message\)/);
  const f = new Function("return " + page.match(/const friendlyErr=(m=>\{.*?\});/)[1])();
  assert.match(f("The writer took too long, try again."), /longer than it should/);
  assert.match(f("Failed to fetch"), /lost the connection/);
  assert.equal(f("Pick a budget between 50 and 3,000 credits."), "Pick a budget between 50 and 3,000 credits.", "a clear message is kept as it is");
});
