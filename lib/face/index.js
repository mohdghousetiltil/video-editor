// Face match: how close a generated picture's face is to the uploaded one. OpenCV's YuNet finds the face and SFace turns it into a
// 128-number fingerprint; the match is the cosine of two fingerprints. "structure" compares eye, nose and mouth proportions.
// Needs Python with OpenCV (the same one Map Documentary uses) and the two small models in assets/models/face.
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn, spawnSync } = require("child_process");

const MODELS = path.join(__dirname, "..", "..", "assets", "models", "face");
const SCRIPT = path.join(__dirname, "face_match.py");
const TRACK = path.join(__dirname, "face_track.py");
const NEED = ["face_detection_yunet_2023mar.onnx", "face_recognition_sface_2021dec.onnx"];
// SFace's own published line for "same person" is 0.363; above 0.55 is a strong match for generated pictures
const SAME = 0.363, STRONG = 0.55;

let python;
function findPython(env = process.env) {
  const venv = path.join(__dirname, "..", "..", "work", "mapdoc", "venv");
  const tries = [env.FACE_PYTHON, env.MAPDOC_PYTHON, path.join(venv, "Scripts", "python.exe"), path.join(venv, "bin", "python"), "python3", "python"];
  // it must really load both models: an older OpenCV can import fine and still refuse the newer detector file
  const probe = `import sys, cv2; d = sys.argv[1]; cv2.FaceDetectorYN.create(d + '/${NEED[0]}', '', (320, 320)); cv2.FaceRecognizerSF.create(d + '/${NEED[1]}', '')`;
  return tries.find((p) => p && spawnSync(p, ["-c", probe, MODELS], { timeout: 30000 }).status === 0) || null;
}
const available = () => NEED.every((f) => fs.existsSync(path.join(MODELS, f))) && !!(python === undefined ? (python = findPython()) : python);

function verdict(identity) {
  if (identity == null) return null;
  return identity >= STRONG ? "strong" : identity >= SAME ? "same" : "different";
}
const percent = (identity) => (identity == null ? null : Math.round(Math.max(0, Math.min(1, identity)) * 100));

// refs: file paths of real pictures of the person; cands: paths to compare. -> [{identity, structure, faces, refs} | {error}]
function score(refs, cands, { timeoutMs = 60000, any = false } = {}) { // any: the best match among every face in a candidate
  return new Promise((resolve) => {
    refs = refs.filter(Boolean); cands = cands.filter(Boolean);
    if (!cands.length) return resolve([]);
    const fail = (error) => resolve(cands.map(() => ({ error })));
    if (!refs.length) return fail("There is no picture of the person to compare with.");
    if (!available()) return fail("Face matching is not set up on this server.");
    const p = spawn(python, ["-I", SCRIPT, ...(any ? ["--any"] : []), MODELS, ...refs, "--", ...cands], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    let out = "", err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-500)));
    p.on("error", () => { clearTimeout(timer); fail("Face matching could not start."); });
    p.on("close", () => { clearTimeout(timer); try { const r = JSON.parse(out.trim().split("\n").pop()); resolve(r.length === cands.length ? r : cands.map(() => ({ error: "Face matching gave no answer." }))); } catch { fail("Face matching gave no answer."); } });
  });
}
// the same, for picture bytes (written to a temp file for the check)
async function scoreBuffers(refs, buffers, ext = "jpg") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "face-"));
  try {
    const files = buffers.map((b, i) => { const f = path.join(dir, `c${i}.${ext}`); fs.writeFileSync(f, b); return f; });
    return await score(refs, files);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// one face followed through a video (face_track.py): landmarks, head turn, eye openness, sunglasses, identity per frame against
// the reference pictures and against the face's own average. -> { fps, summary, frames } or { error }
function track(video, refs = [], { fps = 8, max = 240, timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    if (!available()) return resolve({ error: "Face tracking is not set up on this server." });
    if (!video || !fs.existsSync(video)) return resolve({ error: "There is no video to track." });
    const p = spawn(python, ["-I", TRACK, MODELS, video, "--fps", String(fps), "--max", String(max), ...refs.filter((r) => r && fs.existsSync(r))], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    let out = "", err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-500)));
    p.on("error", () => { clearTimeout(timer); resolve({ error: "Face tracking could not start." }); });
    p.on("close", () => { clearTimeout(timer); try { resolve(JSON.parse(out.trim().split("\n").pop())); } catch { resolve({ error: "Face tracking gave no answer." + (err ? " " + err.slice(-160) : "") }); } });
  });
}

module.exports = { available, score, scoreBuffers, track, verdict, percent, SAME, STRONG, findPython };
