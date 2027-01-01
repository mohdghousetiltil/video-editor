// Nova Film Director, Phase 5: reference ingestion (upload first, official access, links checked) and the free ffmpeg pass.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path");
const { execFileSync } = require("child_process");
const I = require("../lib/reference/ingest");
const A = require("../lib/reference/analyse");
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const hasFF = (() => { try { execFileSync(FFMPEG, ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("links: only the owner's own connected account is an authorised route; anything else asks for the file", () => {
  assert.strictEqual(I.routeFor("https://www.youtube.com/watch?v=abc", { connected: ["youtube"], own: true }).route, "official");
  const other = I.routeFor("https://www.tiktok.com/@someone/video/1", { connected: ["tiktok"], own: false });
  assert.strictEqual(other.route, "ask");
  assert.match(other.why, /please upload/i);
  assert.strictEqual(I.routeFor("https://www.instagram.com/reel/x", {}).route, "ask");
  assert.strictEqual(I.routeFor("https://cdn.example.com/clip.mp4").route, "ask");
  assert.strictEqual(I.routeFor("not a link").route, "none");
});

test("collections: uploads are copied in, research only, ten at most; a link without a route is not added", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "refs-")), src = path.join(dir, "a.mp4");
  fs.writeFileSync(src, "x");
  const c = I.createCollections({ file: path.join(dir, "references.json"), workDir: path.join(dir, "work") });
  const col = c.create({ name: "Watch ads" });
  const it = c.addUpload(col.id, src);
  assert.strictEqual(it.via, "upload");
  assert.strictEqual(it.use, "research_only");
  assert.ok(fs.existsSync(it.file) && it.file.startsWith(path.join(dir, "work")));
  assert.throws(() => c.addUpload(col.id, path.join(dir, "notes.txt")), /not a video/);
  for (let i = 0; i < 9; i++) c.addUpload(col.id, src);
  assert.throws(() => c.addUpload(col.id, src), /up to 10/);
  const col2 = c.create({});
  assert.strictEqual(c.addLink(col2.id, "https://www.tiktok.com/@x/video/1").added, false);
  assert.strictEqual(c.addLink(col2.id, "https://youtu.be/abc", { connected: ["youtube"], own: true }).added, true);
  c.flush();
  assert.strictEqual(I.createCollections({ file: path.join(dir, "references.json"), workDir: dir }).get(col.id).items.length, 10);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("rhythm: cut rate, average shot, hook and pace from the boundaries", () => {
  const r = A.rhythm([1.2, 2.5, 4], 6);
  assert.deepStrictEqual(r.shots.map((s) => s.seconds), [1.2, 1.3, 1.5, 2]);
  assert.strictEqual(r.hookSeconds, 1.2);
  assert.strictEqual(r.averageShot, 1.5);
  assert.strictEqual(r.cutsPerMinute, 30);
  assert.strictEqual(r.pace, "fast");
});

test("the free pass on a real file: facts, three shots found, a contact sheet, the paid steps priced and not run", { skip: !hasFF && "ffmpeg not installed" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "refa-")), file = path.join(dir, "three.mp4");
  execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "color=c=red:s=320x568:d=1.5:r=25", "-f", "lavfi", "-i", "color=c=blue:s=320x568:d=1.5:r=25", "-f", "lavfi", "-i", "color=c=white:s=320x568:d=2:r=25",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=5",
    "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file]);
  const out = await A.analyse(file, { FFMPEG, sheet: path.join(dir, "sheet.jpg") });
  assert.strictEqual(out.facts.width, 320);
  assert.strictEqual(out.facts.audio, true);
  assert.ok(Math.abs(out.facts.duration - 5) < 0.2, String(out.facts.duration));
  assert.strictEqual(out.rhythm.count, 3, JSON.stringify(out.rhythm.shots));
  assert.ok(Math.abs(out.rhythm.hookSeconds - 1.5) < 0.1);
  assert.ok(out.sheet && fs.statSync(out.sheet).size > 500);
  assert.deepStrictEqual(out.paid.map((p) => [p.step, p.credits]), [["transcript", 1], ["vision", 3]]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("analyse_references: links without an authorised route ask for the file; Nova's Researcher has the tool", async () => {
  const tools = require("../lib/agent-tools");
  const out = await tools.run("analyse_references", { links: ["https://www.tiktok.com/@someone/video/1"] }, { history: { get: () => null } });
  assert.deepStrictEqual(out.references.map((r) => r.route), ["ask"]);
  const none = await tools.run("analyse_references", { ids: ["nope"] }, { history: { get: () => null } });
  assert.match(none.references[0].error, /No video/);
  assert.match(require("fs").readFileSync(require("path").join(__dirname, "..", "lib", "core-team.js"), "utf8"), /"read_transcript", "analyse_references"/);
});
