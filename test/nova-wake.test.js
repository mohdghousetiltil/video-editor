const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(root, "public", "nova-wake.js"), "utf8");

function load({ files = {}, scores = [] } = {}) {
  const seen = { mel: [], emb: [], word: [] };
  const sess = (kind, out) => ({ inputNames: ["x"], outputNames: ["y"], run: async (feeds) => { const t = feeds.x; seen[kind].push(t.dims.slice()); return { y: out(t) }; } });
  let wordCalls = 0;
  const sessions = {
    mel: sess("mel", (t) => { const frames = Math.floor((t.dims[1] - 400) / 160) + 1; return { dims: [1, 1, frames, 32], data: new Float32Array(frames * 32).fill(10) }; }),
    emb: sess("emb", () => ({ dims: [1, 1, 1, 96], data: new Float32Array(96).fill(0.5) })),
    word: sess("word", () => ({ dims: [1, 1], data: [scores[wordCalls++] ?? 0] })),
  };
  const win = { ort: { Tensor: function (type, data, dims) { this.type = type; this.data = data; this.dims = dims; } } };
  const ctx = { window: win, document: {}, fetch: async (f) => ({ ok: !!files[f], headers: { get: () => files[f] || "text/html" } }), Float32Array, Date, Promise, console };
  vm.runInNewContext(SRC, ctx);
  return { W: win.NovaWake, sessions, seen };
}

test("Hey Nova (own model) stays off until all three ONNX files are on the site", async () => {
  assert.equal(await load().W.isReady(), false);
  assert.equal(await load({ files: { "/wake/melspectrogram.onnx": "application/octet-stream", "/wake/embedding_model.onnx": "application/octet-stream" } }).W.isReady(), false, "the trained model is still missing");
  const all = { "/wake/melspectrogram.onnx": "application/octet-stream", "/wake/embedding_model.onnx": "application/octet-stream", "/wake/hey_nova.onnx": "application/octet-stream" };
  assert.equal(await load({ files: all }).W.isReady(), true);
  assert.equal(await load({ files: { ...all, "/wake/hey_nova.onnx": "text/html" } }).W.isReady(), false, "a page served in place of a missing file does not count");
});

test("the detector follows openWakeWord's streaming steps and fires once per Hey Nova, then keeps quiet for 2 s", async () => {
  const scores = Array(40).fill(0); scores[20] = 0.9; scores[21] = 0.95; scores[30] = 0.2;
  const { W, sessions, seen } = load({ scores });
  const fired = [];
  const d = W.detector(sessions, (s) => fired.push(s));
  for (let i = 0; i < 40; i++) await d.feed(new Float32Array(1280).fill(0.01));
  assert.deepEqual(seen.mel[0], [1, 1280], "the first chunk has no earlier sound yet");
  assert.deepEqual(seen.mel[5], [1, 1760], "later chunks carry 480 samples of context, as openWakeWord does");
  assert.deepEqual(seen.emb[0], [1, 76, 32, 1]);
  assert.equal(seen.word.length, 40 - 15, "the wake model waits for 16 embeddings");
  assert.deepEqual(seen.word[0], [1, 16, 96]);
  assert.deepEqual(fired, [0.9], "one Hey Nova, not two in a row");
});

test("sound arrives in any size and is scored in whole 80 ms chunks, in order", async () => {
  const { W, sessions, seen } = load();
  const d = W.detector(sessions, () => {});
  await d.feed(new Float32Array(2048)); await d.feed(new Float32Array(2048)); await d.feed(new Float32Array(1024));
  assert.equal(seen.mel.length, 4, "5120 samples are four chunks of 1280");
});

test("Nova's standby uses the own model first, then Picovoice, and lets either one stop cleanly", () => {
  const v = fs.readFileSync(path.join(root, "public", "nova-voice.js"), "utf8");
  assert.ok(v.indexOf("window.NovaWake.isReady()") < v.indexOf("PorcupineWorker.create"), "the ONNX model is tried before Picovoice");
  assert.match(v, /if \(onnxOk\) \{ const w = await window\.NovaWake\.listen\(woke\); wake = \{ stop: w\.stop \}; return true; \}/);
  assert.match(v, /if \(x\.stop\) await x\.stop\(\); else \{ await x\.WebVoiceProcessor\.unsubscribe/);
  assert.match(v, /if \(wakeCfg !== null \|\| onnxOk\) \{ await standby\(\);/, "30 s of quiet goes back to Hey Nova with the own model too");
});
