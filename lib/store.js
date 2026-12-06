// A Map that is also kept in a JSON file, so in-progress video jobs survive a server restart or redeploy.
// Writes are batched (at most one per second), go to a temporary file first, and are tried again if they fail. A file
// that can't be read is never silently written over: it is kept aside as <name>.corrupt-<time>, and the newest readable
// copy (a half-finished write, or the backup refreshed after every write, so deleted entries stay deleted) is used.
// A file that was removed on purpose stays removed: only a first write that never got its name is picked up.
const fs = require("fs");
const path = require("path");

const waiting = new Set(); // flushes not yet written, so a deliberate exit loses nothing
let hooked = false;

const readEntries = (file) => {
  const v = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not a saved map");
  return Object.entries(v);
};

function load(file) {
  try { const e = readEntries(file); try { fs.copyFileSync(file, file + ".bak"); } catch {} return e; }
  catch (e) {
    if (e.code !== "ENOENT") {
      const aside = `${file}.corrupt-${Date.now()}`;
      try { fs.copyFileSync(file, aside); console.error(`${path.basename(file)} could not be read (${e.message}); kept as ${path.basename(aside)}`); }
      catch (x) { console.error(`${path.basename(file)} could not be read or copied:`, x.message); }
    }
    // missing although a backup shows it existed: someone removed it
    const spares = e.code !== "ENOENT" ? [file + ".tmp", file + ".bak"] : fs.existsSync(file + ".bak") ? [] : [file + ".tmp"];
    for (const spare of spares) {
      try { const v = readEntries(spare); console.error(`${path.basename(file)}: restored from ${path.basename(spare)}`); return v; } catch {}
    }
    return [];
  }
}

function persistentMap(file, { max = 500, retryMs = 5000 } = {}) {
  const m = new Map(load(file));
  let t = null;
  const flush = () => {
    clearTimeout(t); t = null; waiting.delete(flush);
    try {
      const entries = [...m.entries()].slice(-max);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + ".tmp", JSON.stringify(Object.fromEntries(entries)));
      fs.renameSync(file + ".tmp", file);
      try { fs.copyFileSync(file, file + ".bak"); } catch (e) { console.error("backing up", path.basename(file), "failed:", e.message); }
      return true;
    } catch (e) {
      console.error("saving", path.basename(file), "failed:", e.message);
      waiting.add(flush); t = setTimeout(flush, retryMs); t.unref?.();
      return false;
    }
  };
  const save = () => { if (!t) { waiting.add(flush); t = setTimeout(flush, 1000); } };
  const set = m.set.bind(m), del = m.delete.bind(m);
  m.set = (k, v) => { set(k, v); save(); return m; };
  m.delete = (k) => { const r = del(k); save(); return r; };
  m.save = save; // call after changing a stored object in place
  m.flush = flush;
  if (!hooked) { hooked = true; process.on("exit", () => { for (const f of [...waiting]) f(); }); }
  return m;
}

module.exports = { persistentMap };
