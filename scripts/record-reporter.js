// A second test reporter: saves each run, with every test's outcome, through lib/outcomes.js.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");

module.exports = async function* recordReporter(source) {
  const tests = [];
  for await (const e of source) {
    if ((e.type === "test:pass" || e.type === "test:fail") && e.data.details?.type !== "suite") {
      tests.push({ name: e.data.name, file: path.basename(e.data.file || ""), ok: e.type === "test:pass", skipped: e.data.skip != null && e.data.skip !== false, ms: Math.round(e.data.details?.duration_ms || 0) });
    }
  }
  try {
    let url = process.env.DATABASE_URL;
    if (url === undefined) url = (fs.readFileSync(path.join(root, ".env"), "utf8").match(/^DATABASE_URL=["']?([^"'\r\n]+)/m) || [])[1];
    const outcomes = require("../lib/outcomes");
    const database = url ? require("../lib/jobqueue").connect(url, { max: 1, name: "video-studio-tests" }) : null;
    outcomes.init({ dir: path.join(process.env.DATA_DIR || root, "data"), database });
    const failures = tests.filter((x) => !x.ok).map((x) => x.name), skipped = tests.filter((x) => x.skipped).length;
    await outcomes.record("test", { passed: tests.length - failures.length - skipped, failed: failures.length, skipped, failures, tests });
    await database?.end();
    yield `Saved ${tests.length} test outcomes.\n`;
  } catch (e) { yield `Test outcomes were not saved: ${e.message}\n`; }
};
