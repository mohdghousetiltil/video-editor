// Characters and places: stored pictures, approval, and the references that go with a shot. No provider, nothing bought.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
const castRefs = require("../lib/cast-refs"), refs = require("../lib/references");

const FF = process.env.FFMPEG_PATH || "ffmpeg", dir = fs.mkdtempSync(path.join(os.tmpdir(), "cast-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const png = (c = "red") => { const f = path.join(dir, c + ".png"); execFileSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${c}:s=64x96`, "-frames:v", "1", f]); return "data:image/png;base64," + fs.readFileSync(f).toString("base64"); };
const mk = () => castRefs.create({ dir: fs.mkdtempSync(path.join(dir, "s-")), FFMPEG: FF });

test("cast: a character or place needs a name, duplicates are refused, and kinds are checked", () => {
  const s = mk();
  assert.ok(s.add({ kind: "dog", name: "Rex" }).error); assert.ok(s.add({ kind: "character", name: "  " }).error);
  const a = s.add({ kind: "character", name: "Meera", description: "a fair, pretty woman in a green kurta" }); assert.equal(a.entity.approval, "unapproved");
  assert.ok(s.add({ kind: "character", name: "meera" }).error, "same name twice");
  assert.ok(s.add({ kind: "location", name: "Meera" }).entity, "a place may share a name with a character");
});

test("cast: pictures are checked (type, size, readable, view name) and a new picture needs approving again", async () => {
  const s = mk(), e = s.add({ kind: "character", name: "Meera" }).entity;
  assert.ok((await s.addView(e.id, "wide", png())).error, "a place view on a character");
  assert.ok((await s.addView(e.id, "front", "data:text/plain;base64,aGk=")).error, "not a picture type");
  assert.ok((await s.addView(e.id, "front", "data:image/png;base64,AAAA")).error, "unreadable");
  assert.ok(s.approve(e.id).error, "nothing to approve yet");
  const ok = await s.addView(e.id, "sheet", png()); assert.equal(ok.entity.views[0].width, 64);
  assert.equal(s.approve(e.id).entity.approval, "approved");
  assert.equal((await s.addView(e.id, "sheet", png("blue"))).entity.approval, "unapproved", "a changed picture is looked at again");
  assert.equal(s.get(e.id).views.length, 1, "same view replaces, not piles up");
});

test("cast: only approved pictures go to a shot, each under its own role; the rest are reported with the reason", async () => {
  const s = mk(), a = s.add({ kind: "character", name: "Meera" }).entity, b = s.add({ kind: "character", name: "Ravi" }).entity, p = s.add({ kind: "location", name: "Old fort" }).entity;
  await s.addView(a.id, "sheet", png()); await s.addView(a.id, "front", png("blue")); await s.addView(b.id, "front", png("green")); await s.addView(p.id, "wide", png("gray"));
  s.approve(a.id); s.approve(p.id);
  const r = s.forShot([a.id, b.id, p.id, "c-nope", a.id]);
  assert.deepEqual(r.refs.map((x) => [x.name, x.role]), [["Meera", "character_sheet"], ["Old fort", "environment"]]);
  assert.deepEqual(r.used.sort(), [a.id, p.id].sort());
  assert.equal(r.held.length, 2); assert.match(r.held.find((h) => h.name === "Ravi").reason, /not approved/); assert.match(r.held.find((h) => h.id === "c-nope").reason, /no such/);
  s.approve(b.id); assert.equal(s.forShot([b.id]).refs[0].role, "character_identity", "a single identity picture is an identity reference");
  assert.ok(fs.existsSync(r.refs[0].file));
});

test("cast: removing deletes the pictures, and the gate holds images back from a model that takes none", async () => {
  const s = mk(), e = s.add({ kind: "character", name: "Meera" }).entity; await s.addView(e.id, "front", png());
  const f = s.fileOf(e.id, "front"); assert.ok(fs.existsSync(f)); assert.ok(s.remove(e.id)); assert.ok(!fs.existsSync(f)); assert.equal(s.list().length, 0);
  const item = { type: "image_url" }, inputs = [{ id: "c:front", role: "character_identity", type: "image", item }];
  const none = refs.gate({ model: { id: "m", inputs: ["text"] }, observed: {}, frames: [], inputs });
  assert.equal(none.send.length, 0); assert.equal(none.dropped.length, 1); assert.match(none.dropped[0].reason, /lists no image/);
  assert.equal(refs.gate({ model: { id: "m", inputs: ["image"] }, observed: {}, frames: [], inputs }).send.length, 1);
});

test("cast: the server wires cast pictures through the gate and reports what was held", () => {
  const s = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(s, /castStore\.forShot\(/); assert.match(s, /held: castHeld/); assert.match(s, /require\("\.\/routes\/castrefs"\)/);
  assert.ok(s.indexOf("b.input_references.slice(0, 4)") < s.indexOf("if (camPick) {\n        // an optional camera-reference") || s.indexOf("b.input_references.slice(0, 4)") < s.indexOf("// an optional camera-reference clip"), "client references are set before the camera clip is added to them");
});

test("cast: Intelligence compares shots with and without approved pictures, counts held ones apart, and draws no conclusion from few shots", () => {
  const { castStats } = require("../lib/intelligence/analytics");
  const l = [{ references: { characters: ["c1"], held: [] }, signals: { remade: false } }, { references: { characters: [], held: [{ id: "c2" }] }, signals: { remade: true } }, { references: null }, { references: { characters: [], location: "l-1", held: [] }, signals: { remade: true } }];
  const s = castStats(l);
  assert.equal(s.shots, 3, "shots that recorded no references are not counted"); assert.equal(s.withCast.shots, 2); assert.equal(s.withoutCast.shots, 1); assert.equal(s.held, 1);
  assert.equal(s.withCast.remade, 1); assert.equal(s.withCast.ratedWell, null, "too few ratings: no rate"); assert.equal(s.withCast.level, "insufficient");
  assert.deepEqual(castStats([]).withCast.shots, 0);
});
