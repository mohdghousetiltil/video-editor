// The shell shows one page at a time and opens each fresh: no page is kept alive in the background, so an old screen
// (such as a "Signed out" message) can never come back when you switch tabs.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs");
const read = (f) => fs.readFileSync(__dirname + "/../" + f, "utf8");
const shell = read("public/shell.html");

test("no page is kept alive or loaded in the background", () => {
  for (const gone of ["var frames", "function make(", "function warm(", "EARLY", "function show(", "function reveal(", "STORY_KEYS", "window.__shell.mode", "window.__shell.owns", "window.__shell.stay"]) assert.ok(!shell.includes(gone), gone + " is removed");
  assert.equal((shell.match(/document\.createElement\('iframe'\)/g) || []).length, 0, "the shell makes no extra frames");
  assert.equal((shell.match(/<iframe /g) || []).length, 1, "one frame in the page");
  assert.ok(!/__ring|keeper\(|away\(/.test(read("public/modes.js")), "the Story mode strip no longer talks to kept pages");
});
test("changing page opens it fresh in the one frame; the page already open is not reloaded unless asked", () => {
  assert.match(shell, /frame\.src = to; return true;/); assert.match(shell, /var to = u\.pathname \+ u\.search \+ u\.hash/);
  assert.match(shell, /cur\.search === u\.search && !\(opts && opts\.reload\)/);
  assert.match(shell, /window\.__shell\.go = function/); assert.match(shell, /window\.__shell\.active = function/);
});
test("the app still opens on the Story mode you were last on, and the entry screen no longer waits for background pages", () => {
  assert.match(shell, /function lastMode\(t\)/); assert.match(shell, /localStorage\.getItem\('vd0StoryMode'\)/);
  assert.match(shell, /window\.__intro\.step\(0, 0\)/);
});
test("a page change dissolves the old page, loads the next one only after that, and shows it once drawn (still one page at a time)", () => {
  assert.match(shell, /frame\.style\.opacity = '0'/); assert.match(shell, /frame\.__nav = setTimeout\(function \(\) \{ frame\.src = to; \}/);
  assert.match(shell, /d\.querySelector\('\.mring'\)/, "a Story page is shown only when its mode ring is there");
  assert.match(shell, /prefers-reduced-motion: reduce/, "no fade when motion is reduced");
  assert.equal((shell.match(/<iframe/g) || []).length, 1, "still a single frame");
});
test("go() behaves: the open page stays, another page or other settings open fresh, other sites are refused", () => {
  // run the shell's go() on its own with a stub frame: pull the function's source out of the page
  const src = shell.match(/  window\.__shell\.go = function \(url, opts\) \{[\s\S]*?\n  \};\n/)[0];
  const lastMode = shell.match(/  function lastMode\(t\) \{[\s\S]*?\n  \}\n/)[0], pathOf = shell.match(/  var pathOf = [^\n]*\n/)[0];
  const loads = [], loc = { pathname: "/scripts", search: "", hash: "" };
  const frame = { contentWindow: { location: loc }, set src(v) { loads.push(v); } };
  const sh = {}, store = {};
  new Function("window", "frame", "location", "localStorage", "sessionStorage", "URL", "var calmMotion = function () { return true; }, showFrame = function () {};\n" + lastMode + pathOf + src)(
    { __shell: sh }, frame, { href: "http://x.test/shell", origin: "http://x.test" }, { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } }, { setItem() {} }, URL);
  assert.equal(sh.go("/scripts"), true); assert.equal(loads.length, 0, "the page already open is not reloaded");
  assert.equal(sh.go("/story"), true); assert.equal(loads.at(-1), "/story", "another page opens fresh");
  loc.pathname = "/story"; sh.go("/story", { reload: true }); assert.equal(loads.at(-1), "/story");
  const n = loads.length; sh.go("/story?format=2.5d"); assert.equal(loads.length, n + 1, "the same page with other settings opens fresh");
  assert.equal(sh.go("https://other.example/x"), false, "only this site");
  loc.pathname = "/scripts"; store.vd0StoryMode = "estudio"; sh.go("/story", { nav: true }); assert.equal(loads.at(-1), "/estudio", "the Story tab reopens the mode you last used");
});
