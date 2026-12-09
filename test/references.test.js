// Reference roles and the combined start-frame + camera-clip gate. Everything here is a mock: no provider is called, nothing is bought.
// A pass proves the request is built and held back correctly; it does not prove any model follows a camera clip.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const refs = require("../lib/references");

const both = { id: "alibaba/happywan", name: "HappyWan", frames: ["first_frame", "last_frame"], inputs: ["text", "image", "video", "audio"] };
const noVideo = { id: "google/veo-3.1", name: "Veo 3.1", frames: ["first_frame", "last_frame"], inputs: ["text", "image"] };
const noFrame = { id: "x/y", name: "Y", frames: [], inputs: ["text", "video"] };
const video = { id: "cam-track-left", role: "camera_motion", type: "video", item: { type: "video_url" } };
const sheet = { id: "hero-sheet", role: "character_sheet", type: "image", item: { type: "image_url" } };
const start = [{ role: "starting_frame", id: "start" }];
const ids = (l) => l.map((r) => r.id);

test("roles: each reference states its role and the file type must fit it; a role is never guessed", () => {
  const ok = refs.make({ id: "cam-1", role: "camera_motion", type: "video", url: "https://x/c.mp4", seconds: 5 });
  assert.equal(ok.ref.role, "camera_motion"); assert.match(ok.ref.use, /Camera motion only/); assert.equal(ok.ref.approval, "unapproved");
  assert.match(refs.make({ id: "a", role: "camera_motion", type: "image", url: "u" }).error, /must be a video/);
  assert.match(refs.make({ id: "a", role: "character_sheet", type: "video", url: "u" }).error, /must be a image/);
  assert.match(refs.make({ id: "a", role: "banana", type: "image", url: "u" }).error, /unknown reference role/);
  assert.match(refs.make({ id: "a", role: "camera_motion", type: "video", url: "u" }).error, /duration/);
  assert.match(refs.make({ role: "style", type: "image", url: "u" }).error, /needs an id/);
  assert.match(refs.make({ id: "a", role: "style", type: "image" }).error, /no asset/);
  assert.match(refs.ROLES.character_sheet.use, /not a frame/); assert.match(refs.ROLES.character_sheet.use, /collage/);
  assert.match(refs.ROLES.camera_motion.use, /no people, faces, clothing, places/i);
});

test("gate: a camera clip next to a start frame is held back, with the reason, until it is measured or approved", () => {
  const g = refs.gate({ model: both, frames: start, inputs: [video] });
  assert.deepEqual(g.send, []); assert.equal(g.dropped[0].id, "cam-track-left"); assert.match(g.dropped[0].reason, /have not been shown to work/); assert.match(g.notes[0], /was not sent/);
  assert.equal(g.combined.state, "unverified"); assert.equal(g.tried, false);
});

test("gate: no silent dropping, on every model kind", () => {
  for (const model of [both, noVideo, noFrame]) {
    const g = refs.gate({ model, frames: start, inputs: [video, sheet] });
    assert.equal(g.send.length + g.dropped.length, 2, model.name + ": everything is sent or reported");
    for (const d of g.dropped) assert.ok(d.reason.length > 10);
  }
});

test("gate: a model with no video input, or no start frame, can never get the combination, even when approved", () => {
  const a = refs.gate({ model: noVideo, frames: start, inputs: [video], allowCombined: true });
  assert.deepEqual(a.send, []); assert.equal(a.combined.state, "unsupported"); assert.match(a.dropped[0].reason, /no video reference/);
  const b = refs.gate({ model: noFrame, frames: start, inputs: [video], allowCombined: true });
  assert.equal(b.combined.state, "unsupported"); assert.match(b.dropped[0].reason, /cannot start from a picture/);
});

test("gate: sent when measured, and when the owner approves a test (and then marked as an unverified test)", () => {
  const measured = { "alibaba/happywan#startframe+video": { tried: 3, passed: 3 } };
  const v = refs.gate({ model: both, observed: measured, frames: start, inputs: [video, sheet] });
  assert.deepEqual(ids(v.send), ["cam-track-left", "hero-sheet"]); assert.equal(v.combined.state, "verified"); assert.equal(v.tried, false);
  const weak = refs.gate({ model: both, observed: { "alibaba/happywan#startframe+video": { tried: 3, passed: 1 } }, frames: start, inputs: [video] });
  assert.deepEqual(weak.send, [], "a poor record is not proof");
  const t = refs.gate({ model: both, frames: start, inputs: [video], allowCombined: true });
  assert.deepEqual(ids(t.send), ["cam-track-left"]); assert.equal(t.tried, true); assert.match(t.notes.join(" "), /unverified test/);
});

test("gate: without a start frame nothing is held back; the reference limit is reported, not silent", () => {
  const g = refs.gate({ model: both, frames: [], inputs: [video, sheet] });
  assert.deepEqual(ids(g.send), ["cam-track-left", "hero-sheet"]); assert.deepEqual(g.dropped, []);
  const many = Array.from({ length: 6 }, (_, i) => ({ id: "env" + i, role: "environment", type: "image", item: {} }));
  const h = refs.gate({ model: both, frames: [], inputs: many });
  assert.equal(h.send.length, refs.MAX_REFS); assert.equal(h.dropped.length, 2); assert.match(h.dropped[0].reason, /at most 4/);
});

test("prompt wording and provider fields: roles are explained, video and image go in their own fields", () => {
  const text = refs.instructions([{ role: "character_sheet" }, { role: "camera_motion" }, { role: "character_sheet" }]);
  assert.equal((text.match(/character sheet:/g) || []).length, 1); assert.match(text, /camera motion:/);
  const p = refs.payload([{ type: "video", url: "https://x/c.mp4" }, { type: "image", url: "data:image/png;base64,AA" }]);
  assert.deepEqual(p, [{ type: "video_url", video_url: { url: "https://x/c.mp4" } }, { type: "image_url", image_url: { url: "data:image/png;base64,AA" } }]);
});

test("capability: the combination is unverified for every model, and the listed inputs alone do not change that", () => {
  const capability = require("../lib/capability");
  const d = capability.describe(both);
  assert.equal(d.videoReference.value, true); assert.equal(d.firstFrame.value, true);
  assert.deepEqual([d.startFrameWithVideoReference.value, d.startFrameWithVideoReference.source], [null, "unverified"]);
});

test("server: the old silent deletes are gone and the gate sits between the start frame and the provider", () => {
  const srv = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.ok(!/frame_images takes precedence/.test(srv) && !/first_frame" }];s*delete body.input_references/.test(srv), "no silent drop of references remains");
  assert.ok(srv.includes("refsLib.gate("), "the gate is used");
  assert.ok(srv.indexOf("refsLib.gate(") < srv.indexOf("every picture handed to the video model is JPEG"), "before pictures are converted");
  assert.ok(srv.includes("allow_combined_refs"), "an approved test is opt-in, per request");
  assert.ok(/references: refReport/.test(srv), "the result is reported back");
});
