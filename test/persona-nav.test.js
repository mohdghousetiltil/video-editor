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

test("Nova's message box: camera and send are the same frosted glass circle with a white icon; both only move on a tap", () => {
  const s = read("public/scripts.html");
  assert.match(s, /\.cbox #camBtn\{width:40px !important;[^}]*background:rgba\(255,255,255,\.07\) !important;[^}]*backdrop-filter:blur\(8px\);color:#fff !important/);
  assert.match(s, /\.cbox #send\{width:40px !important;height:40px !important;border-radius:50% !important;border:0 !important;background:rgba\(255,255,255,\.07\) !important;-webkit-backdrop-filter:blur\(8px\);backdrop-filter:blur\(8px\);color:#fff !important/, "send looks just like the camera");
  assert.match(s, /:is\(#send,#camBtn\):active:not\(:disabled\)\{transform:scale\(\.92\)\}/);
});

test("Nova page: the idea chips sit just above the message box, and the orb rests above them while they show", () => {
  const s = read("public/scripts.html");
  const compose = s.indexOf('<div class="compose">'), chips = s.indexOf('<div class="ideas" id="starters"'), box = s.indexOf('<div class="cbox">');
  assert.ok(compose > 0 && compose < chips && chips < box, "inside the compose area, before the message box");
  assert.match(read("public/nova-voice.js"), /const ideas = document\.getElementById\('starters'\), r = ideas && ideas\.offsetParent \? ideas\.getBoundingClientRect\(\) : null;/);
});

test("Nova page: the idea chips fade away as soon as you type, come back if the box is cleared, and are gone once a chat has messages", () => {
  const s = read("public/scripts.html");
  assert.match(s, /\.compose\.typing #starters,html body \.compose\.typing #ideasNote\{opacity:0;visibility:hidden;pointer-events:none;transition:opacity \.25s ease/);
  assert.match(s, /const fit=\(\)=>\{ const t=\$\('input'\); document\.querySelector\('\.compose'\)\.classList\.toggle\('typing',!!t\.value\.trim\(\)\|\|document\.activeElement===t\);/);
  assert.match(s, /\['input','focus','blur'\]\.forEach\(ev=>\$\('input'\)\.addEventListener\(ev,typing\)\)/, "tapping the box hides them too");
  assert.match(s, /body:is\(:has\(#chat \.msg\),\.has-wk\) :is\(\.ideas-head,#starters,#ideasNote\)\{display:none !important\}/);
});

test("Nova header: the title sits in the middle, schedule on its left, past chats and new chat on its right", () => {
  const s = read("public/scripts.html");
  assert.match(s, /\.wrap>\.pagehead h1,html body \.wrap>\.pagehead>p\{text-align:center;margin-left:auto;margin-right:auto\}/);
  assert.match(s, /#calpill\{right:auto;left:0\}/);
  assert.match(s, /calPill=document\.createElement\('span'\); calPill\.id='calpill'; calPill\.innerHTML=\(GUEST\|\|window\.vd0Guest\?'':'<button type="button" id="calBtn"/);
  assert.doesNotMatch(s, /chatPill\.innerHTML=[^\n]*id="calBtn"/, "schedule is no longer in the right-hand pill");
});

test("Nova page: connected accounts aren't in the chat any more; and the info button that showed them is gone from the header", () => {
  const s = read("public/scripts.html");
  assert.match(s, /el\.hidden=true; ACCTS=on\.map/);
  assert.match(s, /<b>Connected accounts<\/b><\/div><ul class="acc-list">[\s\S]*?<a class="btn" href="\/settings">Manage in Settings<\/a>/);
  assert.match(s, /p\.innerHTML=acctCard\(\)\+\(MORNING\?morningCard\(MORNING\):''\);/);
  assert.match(s, /function moIcon\(\)\{ return;/, "no info button");
});

test("Nova chat: the scroll-down button rises and fades in when there is chat below, and sinks and fades out at the newest message", () => {
  const s = read("public/scripts.html");
  assert.match(s, /\.jump\.off\{opacity:0;transform:translateY\(10px\) scale\(\.85\);pointer-events:none;visibility:hidden;/);
  assert.match(s, /\.jump\.on\{opacity:1;transform:none;visibility:visible;transition:opacity \.25s ease-out/);
  assert.match(s, /jumpBtn\.classList\.toggle\('on',show\); jumpBtn\.classList\.toggle\('off',!show\);/);
});

test("Nova idea chips: none in guest mode; signed in, one cheap AI list a day for everyone, with the built-in ideas as the fallback", () => {
  const s = read("public/scripts.html"), srv = read("server.js");
  assert.match(s, /html:is\(\.no-ideas,\.is-guest\) body #starters#starters,html:is\(\.no-ideas,\.is-guest\) body #ideasNote#ideasNote\{display:none !important\}/);
  assert.match(s, /if\(ideasGuest\(\)\) document\.documentElement\.classList\.add\('no-ideas'\);/);
  assert.match(s, /if\(!Array\.isArray\(j\.ideas\)\|\|j\.ideas\.length<6\|\|msgs\.length\) return; drawIdeas\(j\.ideas\.slice\(0,12\)\);/, "too few or none: the built-in ideas stay");
  assert.match(srv, /const DAILY_IDEAS_MODEL = process\.env\.DAILY_IDEAS_MODEL \|\| "nvidia\/nemotron-3\.5-lightning";/);
  assert.match(srv, /url\.pathname === "\/api\/scripts\/daily-ideas"/);
  assert.match(srv, /if \(dailyIdeas\.list && dailyIdeas\.list\.day === day\) return send\(res, 200, \{ day, ideas: dailyIdeas\.list\.ideas \}\);/, "made once a day, then served from the saved list");
  assert.match(srv, /if \(!KEY\) return send\(res, 200, \{ day, ideas: \[\] \}\);/);
  assert.match(srv, /if \(dailyIdeas\.making\.failed\) return send\(res, 200, \{ day, ideas: \[\] \}\);/, "a failure is not retried on every visit");
});

test("Nova header: titled VD0, no subtitle, no info button", () => {
  const s = read("public/scripts.html");
  assert.match(s, /<body data-title="VD0" data-sub="">/);
  assert.match(s, /h\.insertAdjacentHTML\('beforeend','<span class="tdot" aria-hidden="true">\.<\/span>'\)/, "VD0. with its full stop");
  assert.match(s, /@keyframes tdot\{from\{opacity:1\}to\{opacity:\.15\}\}@media \(prefers-reduced-motion:reduce\)/, "a soft blink, still for reduced motion");
  assert.match(s, /\.wrap>\.pagehead>p:empty\{display:none\}/);
  assert.match(s, /function moIcon\(\)\{ return;/);
});

test("three quick taps clear the Nova box and the Story script boxes on phones too (counted by hand, not by click detail)", () => {
  const s = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(s, /const box=document\.getElementById\('input'\)/);
  assert.match(s, /document\.addEventListener\('pointerdown',\(e\)=>\{/);
  assert.match(s, /now-last\.t>500/, "taps within half a second");
  assert.match(s, /if\(taps\.length>=3\)\{ taps=\[\]; setTimeout\(open,0\); \}/);
  assert.match(s, /if\(!box\.value \|\| box\.disabled \|\| box\.readOnly\) return;/, "nothing to clear, no button");
  assert.match(s, /box\.value=''; box\.dispatchEvent\(new Event\('input',\{bubbles:true\}\)\)/);
  const st = fs.readFileSync(path.join(__dirname, "..", "public", "story-script.js"), "utf8");
  assert.doesNotMatch(st, /e\.detail !== 3/, "phones never report a third click");
  assert.match(st, /if \(taps\.length >= 3\) \{ taps = \[\]; setTimeout\(\(\) => openClear\(\{ target: b \}\), 0\); \}/);
  assert.match(st, /document\.addEventListener\('pointerdown', \(e\) => \{ if \(!veil \|\| !veil\.contains\(e\.target\)\) tripleClear\(e\); \}, true\);/);
});

test("Nova does the job in chat, and for jobs that need a page it hands over a card with an Open button (no jump)", () => {
  const team = fs.readFileSync(path.join(__dirname, "..", "lib", "core-team.js"), "utf8");
  assert.match(team, /DO IT HERE, OR HAND OVER A PAGE/);
  assert.match(team, /end the reply with exactly one tag \[\[page:PATH\]\]/);
  for (const p of ["/shorts", "/motion", "/single", "/estudio", "/ugc-studio", "/influencers", "/history", "/settings", "/guide"]) assert.ok(team.includes(p + ";") || team.includes(p + ")"), p);
  const v = fs.readFileSync(path.join(__dirname, "..", "public", "nova-voice.js"), "utf8");
  assert.match(v, /pagePath = pg && OPEN_OK\.has\(pg\[1\]\.toLowerCase\(\)\)/, "only the app's own pages");
  assert.ok(v.includes("\\[\\[(?:open|page|chat):"), "the tags are never shown or spoken");
  assert.match(v, /'\/guide', 'How it works'/);
  const s = fs.readFileSync(path.join(__dirname, "..", "public", "scripts.html"), "utf8");
  assert.match(s, /if\(tag&&tag\.page\) m\.page=tag\.page;/);
  assert.match(s, /\+\(m\.page\?pageCard\(m\.page,i\):''\)/);
  assert.match(s, /function pageCard\(p,i\)\{ const c=PAGE_CARD\[p\]; if\(!c\) return '';/);
  assert.match(s, /if\(b\.dataset\.pagego\)\{ const m=msgs\[b\.dataset\.pagego\], to=m&&m\.page; if\(!to\|\|!PAGE_CARD\[to\]\) return;/);
});
