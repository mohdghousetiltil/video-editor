// "Influencer" is called "Persona" wherever it is shown; the phone bar is Nova, Story, UGC, Persona; Nova's chat starts fresh after
// 3 quiet hours; Past chats are grouped by day with search. Page addresses (/influencers, /api/influencers) and saved data keep their names.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("the phone bar and the menu start with Nova, Story, UGC, Persona", () => {
  const app = read("public/app.js");
  assert.match(app, /const PRIMARY = \['\/scripts', '\/story', '\/ugc-studio', '\/influencers'\];/);
  const order = [...app.slice(app.indexOf("const items = ["), app.indexOf("];", app.indexOf("const items = ["))).matchAll(/\['(\/[a-z-]+)', '([^']+)'/g)].map((m) => m[2]);
  assert.deepEqual(order.slice(0, 4), ["Nova", "Story mode", "UGC Studio", "Persona"]);
});

test("no page shows the word Influencer any more, outside code and addresses", () => {
  for (const f of ["public/influencers.html", "public/ugc-classic.html", "public/motion.html", "public/guide.html", "public/shorts.html"]) {
    const text = read(f).replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]*>/g, " ");
    assert.doesNotMatch(text, /\binfluencers?\b/i, f);
  }
  assert.match(read("public/influencers.html"), /<title>Persona<\/title>/);
  assert.match(read("public/nova-voice.js"), /personas\?\|influencers\?\)\\b\/, '\/influencers', 'Personas'/, "Nova opens the page when you say persona (or influencer)");
  assert.match(read("server.js"), /"Personas": "influencer", "Influencers": "influencer"/, "older spend lines still count as persona work");
});

test("Nova's chat: 3 quiet hours start a new chat (the old one goes to Past chats); Past chats are newest first, by day, with search", () => {
  const s = read("public/scripts.html");
  assert.match(s, /const IDLE_NEW=3\*3600e3;/);
  assert.match(s, /if\(!l\|\|!l\.at\|\|Date\.now\(\)-l\.at<IDLE_NEW\|\|\$\('send'\)\.disabled\) return;/, "never while Nova is still answering");
  assert.match(s, /if\(!putAway\(\)\) return;\s*msgs=\[\];/, "the old chat is saved before the new one opens");
  assert.match(s, /pastChats\(\)\.sort\(\(a,b\)=>b\.at-a\.at\)/);
  assert.match(s, /'Today':n<2\?'Yesterday':n<7\?'This week':n<31\?'This month':'Older'/);
  assert.match(s, /placeholder="Search your chats"/);
});

test("the app opens on Nova: /, /index and a bare /shell all start there", () => {
  const shell = read("public/shell.html");
  assert.match(shell, /\/\^\\\/shell\/\.test\(location\.pathname\) \? '\/scripts'/);
  assert.match(shell, /t = '\/scripts' \+ t\.replace\(\/\^\\\/\(index/);
  assert.match(shell, /return !p \|\| p === '\/' \? '\/scripts' : p;/);
  assert.match(read("public/index.html"), /location\.replace\('\/scripts' \+ location\.search/);
});
