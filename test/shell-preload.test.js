// The shell loads every page when the app starts (one frame per page), so changing tab never shows a page loading.
// The entry screen waits for them at most 1.5 s; the camera AI starts once they are all in. A frame that ended up on the
// password screen or an error is never shown: it is opened fresh, so an old "signed out" screen cannot come back.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs");
const read = (f) => fs.readFileSync(__dirname + "/../" + f, "utf8");
const shell = read("public/shell.html");

test("every page is loaded at the start, one frame each, and the camera AI follows", () => {
  const list = shell.match(/var PAGES = \[([^\]]+)\]/)[1];
  for (const p of ["/story", "/scripts", "/ugc-studio", "/influencers", "/estudio", "/story?format=2.5d", "/single", "/motion", "/shorts", "/history", "/intelligence", "/settings"]) assert.ok(list.includes("'" + p + "'"), p + " is loaded at the start");
  assert.match(shell, /warm\(4, window\.__intro \? window\.__intro\.step : null\)/, "four at a time, next to the first page");
  assert.match(shell, /postMessage\(\{ shell: 'warm-ai' \}/, "the shell asks Core to load the camera AI");
  assert.match(shell, /function end\(\) \{[^}]*warmAI\(\)/, "once every page is in");
  const cam = read("public/core-camera.js");
  assert.match(cam, /e\.data\.shell === 'warm-ai'\) warmAI\(\)/); assert.match(cam, /shell: 'ai-ready'/);
  assert.match(cam, /setTimeout\(warmAI, 20000\)/, "never later than 20 s, whatever the shell does");
});
test("the logo opening plays at every start for about 1.7 s and never holds the app longer than 2 s", () => {
  assert.ok(!/vd0_intro=1\/\.test\(document\.cookie\)\) return el\.remove\(\)/.test(shell), "not only right after the password");
  assert.match(shell, /var left = MIN - \(Date\.now\(\) - started\)/);
  assert.match(shell, /'normal' \? 1700 : 1200\), MAX = 2000;/);
  assert.match(shell, /html\[data-ui-theme="normal"\] #intro \.mark\{display:block/, "the logo is shown");
  assert.match(shell, /eyeOpen[^;]*\.55s forwards,eyeBlink/, "the eye opens, then blinks once");
  assert.ok(!/class="word"|haloOnce|class="sheen"|class="ring"/.test(shell), "no text, halo, sweep or border");
  assert.match(shell, /if \(window\.__intro\) window\.__intro\.main\(\)/);
});
test("pages kept out of sight stay quiet and do not change the saved Story mode", () => {
  assert.match(read("public/app.js"), /const offScreen = \(\) => \{ if \(document\.hidden\) return true; try \{ const sh = window\.parent !== window && window\.parent\.__shell; return !!\(sh && sh\.active && sh\.active\(\) !== window\)/);
  assert.match(read("public/modes.js"), /sh\.active\(\) !== window\) return; \} catch/);
  assert.match(read("public/intelligence.html"), /if \(!document\.hidden && !back\)/);
  assert.match(shell, /f\.style\.display = 'none'/, "put away once loaded: not drawn, nothing animating");
});
test("password screen: the pages start downloading as soon as the password is right", () => {
  assert.match(read("public/login.html"), /l\.rel = 'prefetch'/);
});

// run the shell's page switching on its own, with stub frames
function boot() {
  const src = shell.match(/  \/\/ ---- Every page is loaded when the app starts[\s\S]*?\n  warm\(4, window\.__intro \? window\.__intro\.step : null\);\n/)[0];
  const made = [];
  const mkFrame = (path) => {
    const f = { style: {}, attrs: {}, loads: 0, removed: false, listeners: {}, contentWindow: { location: { pathname: path || "", search: "", hash: "", href: "" }, document: { title: "", body: {} }, postMessage() {}, pageYOffset: 0, scrollTo() {} },
      getAttribute(k) { return this.attrs[k] || ""; }, setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }, remove() { this.removed = true; },
      get offsetWidth() { return 1; } };
    Object.defineProperty(f, "src", { set(v) { const u = new URL(v, "http://x.test"); Object.assign(f.contentWindow.location, { pathname: u.pathname, search: u.search, hash: u.hash, href: u.href }); f.loads++; f.srcSet = v; } });
    f.fire = () => (f.listeners.load || []).splice(0).forEach((fn) => fn());
    return f;
  };
  const frame = mkFrame(), stage = { appendChild(f) { made.push(f); } }, store = {};
  const sh = {};
  const win = { __shell: sh, matchMedia: () => ({ matches: true }) };
  new Function("window", "frame", "location", "localStorage", "sessionStorage", "URL", "document", "navigator", "matchMedia", "setTimeout", "clearTimeout", "addEventListener", "fit", "push", "remeasure",
    src)(win, frame, { href: "http://x.test/shell", origin: "http://x.test", search: "", pathname: "/shell" }, { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } }, { setItem() {} }, URL,
    { getElementById: () => stage, createElement: () => mkFrame() }, { connection: null }, () => ({ matches: true }), (fn) => { fn(); return 0; }, () => {}, () => {}, () => {}, () => {}, () => {});
  return { sh, frame, made, store };
}
test("switching tab shows the page already loaded, with no reload; other settings or a reload open it fresh", () => {
  const { sh, frame, made } = boot();
  assert.equal(frame.srcSet, "/scripts", "the app opens on Nova");
  assert.ok(made.length >= 11, "every other page has its own frame, loading");
  made.forEach((f) => f.fire()); frame.fire();
  const story = made.find((f) => f.srcSet === "/story"), loads = story.loads;
  assert.equal(sh.go("/story"), true);
  assert.equal(sh.active(), story.contentWindow, "Story is on screen"); assert.equal(story.loads, loads, "and was not loaded again");
  assert.equal(story.style.display, "block");
  sh.go("/scripts", { nav: true }); assert.equal(sh.active(), frame.contentWindow); assert.equal(frame.loads, 1, "Nova is shown again, not reloaded");
  sh.go("/ugc-studio?project=p1&stage=director", { reload: true });
  const fresh = made.filter((f) => f.srcSet && f.srcSet.startsWith("/ugc-studio?project=p1"));
  assert.equal(fresh.length, 1, "a page asked with other settings is opened fresh in a new frame");
  assert.equal(sh.go("https://other.example/x"), false, "only this site");
});
test("a frame that ended up on the password screen is dropped and the page is opened fresh", () => {
  const { sh, made } = boot();
  made.forEach((f) => f.fire());
  const hist = made.find((f) => f.srcSet === "/history");
  hist.contentWindow.location.pathname = "/login"; hist.contentWindow.location.href = "http://x.test/login";
  sh.go("/history", { nav: true });
  assert.ok(hist.removed, "the stale frame is gone");
  assert.equal(sh.active().location.pathname, "/history", "History is opened fresh");
});
