// Illustrated Story, a look of the 2.5D page: the approved narration becomes a run of still illustrations that change when
// the story changes, with slow camera moves. No video model is used. The paid parts are one text plan, the pictures
// (only where the story needs a new one) and the narration. Code owns the order and timing; the model only writes what
// each picture shows, so the scene list can never drift from the script.
const mapdoc = require("./mapdoc");
const cards = require("./illus-cards");
const story = require("./illus-story");

const MODEL = mapdoc.MODEL;
const VOICES = mapdoc.VOICES;
const WPS = 2.45; // spoken words a second
const PAUSE = 0.35; // seconds of quiet after every sentence
const MAX_SCENES = 110;
const MAX_IMAGES = 80;
const IMAGE_EST = 0.02; // an estimate per picture (the real cost is read back from each answer)

const STYLES = {
  stick: { label: "Stickman", sub: "Simple and clear", text: "Simple stickman illustration: round white head, thin black line body, expressive dot eyes, bold clean outlines, flat pale background with minimal props, high contrast, 16-bit clean vector look." },
  comic: { label: "Comic", sub: "Inked panels", text: "Comic book illustration: confident ink outlines, flat colour with halftone shading, dynamic framing, readable shapes." },
  sketch: { label: "Hand-drawn", sub: "Marker on paper", text: "Hand-drawn marker sketch on off-white paper: loose black ink lines, a few accent colours, simple shapes, whiteboard explainer feel." },
  paint: { label: "Cinematic", sub: "Painted frames", text: "Cinematic digital painting: moody lighting, rich colour, soft depth of field, storybook realism, no photographic faces." },
  flat: { label: "Infographic", sub: "Flat and bright", text: "Flat vector infographic illustration: bold geometric shapes, a limited bright palette, clean icons, plenty of space." },
};
const MOVES = ["in", "out", "left", "right", "up", "down", "still"];
const SHOTS = ["wide", "medium", "close"];

const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n).trim();

// one sentence per entry; very short ones ride with the one before
function sentences(script) {
  const raw = String(script || "").replace(/\s+/g, " ").trim().match(/[^.!?]+(?:[.!?]+["'”’)]*(?=\s|$)|$)/g) || [];
  const out = [];
  for (const s of raw.map((x) => x.trim()).filter(Boolean)) {
    const prev = out[out.length - 1];
    if (prev && s.split(" ").length < 4) out[out.length - 1] = prev + " " + s;
    else out.push(s);
  }
  return out;
}

// split one sentence into n runs of words, cutting at a comma or dash when one is near the even spot
function cut(sentence, n) {
  const w = sentence.split(" ");
  if (n <= 1 || w.length < 6) return [sentence];
  n = Math.min(n, Math.floor(w.length / 3));
  const at = [];
  for (let k = 1; k < n; k++) {
    const ideal = Math.round((w.length * k) / n);
    let best = ideal;
    for (let d = 0; d <= 2; d++) {
      const hit = [ideal - d, ideal + d].find((p) => p > (at[at.length - 1] || 0) + 2 && p < w.length - 2 && /[,;:—–-]$/.test(w[p - 1]));
      if (hit) { best = hit; break; }
    }
    at.push(Math.max(best, (at[at.length - 1] || 0) + 3));
  }
  const edges = [0, ...at.filter((p) => p < w.length - 2), w.length];
  return edges.slice(1).map((e, i) => w.slice(edges[i], e).join(" "));
}

// the scene list: a picture slot about every `every` seconds of speech, never cutting inside a few words
function scenesOf(script, every = 3, storyMode = false) {
  if (storyMode) every = Math.min(every, story.EVERY);
  const lines = sentences(script);
  for (let e = every; e < 40; e += 0.5) {
    const per = Math.max(4, Math.round(WPS * e));
    const out = [];
    lines.forEach((s, i) => cut(s, Math.max(1, Math.round(s.split(" ").length / per))).forEach((t) => out.push({ sentence: i, text: t })));
    if (out.length <= MAX_SCENES) return { lines, scenes: out.map((s, n) => ({ n: n + 1, ...s })) };
  }
  return { lines, scenes: [] };
}

function planPrompt({ title, style, scenes, cards: withCards = false, story: storyMode = false }) {
  const st = STYLES[style] || STYLES.stick;
  const system = `You plan the pictures of a narrated illustrated video. Every numbered narration line gets one entry, same order, same count. ${st.text}
Answer with JSON only:
{"bible": {"character": "the recurring hero in one exact description: body, hair, clothes, colours (empty string when nobody recurs)",
           "world": "the look every picture shares: setting style, light, palette, in one sentence"},
 "scenes": [{"prompt": "what this one picture shows, max 220 characters: who, where, what they do, the key object",
             "same": false,   // true when the picture before still shows what this line says: it is then kept on screen with a different camera move and no new picture is made
             "shot": "wide | medium | close",
             "action": false,   // true only when something physically happens in this line (a person walks, reaches, falls, a thing opens or breaks) and a short video would add life; at most one line in three
             "motion": "what moves, one sentence, max 140 characters (empty when action is false)",
             "move": "in | out | left | right | up | down | still"${withCards ? ',\n             "card": null' : ""}}]}
Rules: change the picture only when the story gives a new idea, place, action, reaction or reveal; use "same": true for a line that continues the same moment. Aim for about one new picture for every two lines or fewer.
Show the thing being said, as a viewer would picture it. Describe the recurring hero the same way every time. Never include words, letters, numbers, captions or labels in a picture.${withCards ? "\n" + cards.RULES : ""} Never state a fact that is not in the narration. People are original cartoon figures, never a real person's likeness.${storyMode ? "\n" + story.PLAN_RULES : ""}`;
  const user = `Title: ${title}\n` + scenes.map((s) => `${s.n}. ${s.text}`).join("\n");
  return { system, user };
}

// whatever the model answered, the renderer only ever gets this shape
function cleanPlan(raw, { title, style, scenes, story: storyMode = false }) {
  const r = raw && typeof raw === "object" ? raw : {};
  const list = Array.isArray(r.scenes) ? r.scenes : [];
  const st = STYLES[style] ? style : "stick";
  let image = -1, prevMove = "";
  const spin = ["in", "left", "out", "right", "up", "down"];
  const said = scenes.map((s) => s.text).join(" ");
  let lastCard = -9;
  const out = scenes.map((s, i) => {
    const b = list[i] && typeof list[i] === "object" ? list[i] : {};
    const prompt = clean(b.prompt, 260);
    const same = i > 0 && (b.same === true || !prompt) && !(storyMode && i === 1); // story mode: a new picture within the first seconds
    if (!same) image++;
    let move = MOVES.includes(b.move) ? b.move : spin[i % spin.length];
    if (move === prevMove && move !== "still") move = spin[(spin.indexOf(move) + 1 + i) % spin.length];
    prevMove = move;
    const action = b.action === true && clean(b.motion, 160).length > 5;
    let card = i > 0 && i - lastCard >= 2 ? cards.cleanCard(b.card, s.text) : null; // its figures must be in this line
    if (card) lastCard = i;
    return { n: s.n, sentence: s.sentence, text: s.text, prompt: same ? null : prompt || clean(s.text, 200), same, shot: SHOTS.includes(b.shot) ? b.shot : "medium", move, image, ...(action ? { action: true, motion: clean(b.motion, 160) } : {}), ...(card ? { card } : {}) };
  });
  const images = image + 1;
  if (images > MAX_IMAGES) throw Object.assign(new Error(`That plan needs ${images} pictures (the limit is ${MAX_IMAGES}). Shorten the script.`), { status: 400 });
  const bible = { character: clean(r.bible?.character, 400), world: clean(r.bible?.world, 300) };
  return { title: clean(r.title, 60) || clean(title, 60), style: st, bible, scenes: out, images, ...(storyMode ? { story: true } : {}) };
}

const imagePrompt = (plan, scene) => clean(`${STYLES[plan.style].text} ${plan.bible.world}. ${plan.bible.character ? "Recurring character: " + plan.bible.character + "." : ""} Picture: ${scene.prompt}. Empty of any text, letters, numbers, captions, labels or watermarks.`, 1500);
const sheetPrompt = (plan) => clean(`${STYLES[plan.style].text} ${plan.bible.world}. Character sheet on a plain background: the same character from the front, from the side and in three expressions. ${plan.bible.character}. Empty of any text, letters, numbers or labels.`, 1500);

// what it will cost before anything is bought
function estimate(plan, perSecond) {
  const sentencesText = [...new Set(plan.scenes.map((s) => s.sentence))].length;
  const words = plan.scenes.reduce((n, s) => n + s.text.split(" ").length, 0);
  const sheet = plan.bible.character ? 1 : 0;
  const seconds = Math.round(words / WPS + PAUSE * sentencesText);
  const pictures = +((plan.images + sheet) * IMAGE_EST).toFixed(3);
  const voice = +((words * 6) / 15 * perSecond).toFixed(4); // about 6 characters a word, 15 characters a second
  return { pictures: plan.images, sheet, seconds, imageCost: pictures, voiceCost: voice, total: +(pictures + voice).toFixed(3) };
}

// each scene's place in the narration. `lengths` = seconds of each spoken sentence (without the pause)
function timeline(plan, lengths) {
  const rows = [];
  let t = 0;
  const bySentence = new Map();
  plan.scenes.forEach((s) => { if (!bySentence.has(s.sentence)) bySentence.set(s.sentence, []); bySentence.get(s.sentence).push(s); });
  for (const [si, group] of [...bySentence.entries()].sort((a, b) => a[0] - b[0])) {
    const total = (Number(lengths[si]) || 0) + PAUSE;
    const words = group.map((g) => g.text.split(" ").length), sum = words.reduce((a, b) => a + b, 0);
    group.forEach((g, k) => {
      const share = k === group.length - 1 ? total - words.slice(0, k).reduce((a, b) => a + (b / sum) * total, 0) : (words[k] / sum) * total;
      const flags = [];
      if (share > 9) flags.push("Long hold on one picture");
      if (share < 1.2) flags.push("Very short");
      rows.push({ scene: g.n, sentence: si, image: g.image, newPicture: !g.same, text: g.text, start: +t.toFixed(3), end: +(t + share).toFixed(3), duration: +share.toFixed(3), shot: g.shot, move: g.move, flags, ...(g.card ? { card: g.card } : {}) });
      t += share;
    });
  }
  return rows;
}

// the camera move of one scene as a zoompan filter; `d` frames long, output W x H
function moveFilter(move, d, W, H, fps) {
  const Z = 0.12, cx = "iw/2-(iw/zoom/2)", cy = "ih/2-(ih/zoom/2)", p = `on/${Math.max(1, d - 1)}`;
  const f = {
    in: [`1+${Z}*${p}`, cx, cy], out: [`1+${Z}-${Z}*${p}`, cx, cy],
    left: [`1.1`, `(iw-iw/zoom)*(1-${p})`, cy], right: [`1.1`, `(iw-iw/zoom)*${p}`, cy],
    up: [`1.1`, cx, `(ih-ih/zoom)*(1-${p})`], down: [`1.1`, cx, `(ih-ih/zoom)*${p}`],
    still: [`1+0.03*${p}`, cx, cy],
  }[move] || [`1`, cx, cy];
  return `zoompan=z='${f[0]}':x='${f[1]}':y='${f[2]}':d=${d}:s=${W}x${H}:fps=${fps}`;
}

// scene pictures + the spoken lines become the film. `run(args, cwd)` is the server's ffmpeg runner.
// `clips`: scene number -> a video file (in dir) made from that scene's picture; it replaces the still for that scene
async function assemble({ dir, rows, files, sentenceFiles, W, H, fps = 30, run, clips = {}, story: storyMode = false, onProgress = () => {} }) {
  const path = require("path"), fs = require("fs");
  const font = path.join(__dirname, "..", "..", "fonts", "Anton-Regular.ttf");
  const hasCards = rows.some((r) => r.card && fs.existsSync(font));
  if (hasCards) { fs.mkdirSync(path.join(dir, "type"), { recursive: true }); fs.copyFileSync(font, path.join(dir, "type", "Anton.ttf")); }
  // a card is drawn over this scene's picture or clip while it plays
  const overlay = (r, i) => { const s = hasCards && r.card ? cards.script(r.card, r.end - r.start, W, H) : null; if (!s) return ""; fs.writeFileSync(path.join(dir, `card${i}.ass`), s); return `,ass=card${i}.ass:fontsdir=type`; };
  const audio = [];
  sentenceFiles.forEach((f, i) => audio.push("-i", path.basename(f)));
  const n = sentenceFiles.length;
  const chain = sentenceFiles.map((_, i) => `[${i}:a]aresample=48000,apad=pad_dur=${PAUSE}[a${i}]`).join(";") + ";" + sentenceFiles.map((_, i) => `[a${i}]`).join("") + `concat=n=${n}:v=0:a=1${storyMode ? "," + story.LOUDNORM : ""}[out]`;
  await run(["-y", ...audio, "-filter_complex", chain, "-map", "[out]", "-c:a", "aac", "-b:a", "160k", "audio.m4a"], dir);
  const list = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], a = Math.round(r.start * fps), b = i === rows.length - 1 ? Math.max(a + 1, Math.round(r.end * fps)) : Math.round(rows[i + 1].start * fps);
    const d = Math.max(1, b - a), name = `clip${String(i).padStart(3, "0")}.mp4`;
    if (clips[r.scene]) {
      const cvf = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${fps},tpad=stop_mode=clone:stop_duration=${(d / fps).toFixed(2)}${overlay(r, i)},format=yuv420p`;
      await run(["-y", "-i", path.basename(clips[r.scene]), "-vf", cvf, "-frames:v", String(d), "-r", String(fps), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-an", name], dir);
      list.push(`file '${name}'`);
      onProgress((i + 1) / (rows.length + 1));
      continue;
    }
    const vf = `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},${moveFilter(r.move, d, W, H, fps)}${overlay(r, i)},format=yuv420p`;
    await run(["-y", "-i", path.basename(files[r.image]), "-vf", vf, "-frames:v", String(d), "-r", String(fps), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-an", name], dir);
    list.push(`file '${name}'`);
    onProgress((i + 1) / (rows.length + 1));
  }
  fs.writeFileSync(path.join(dir, "clips.txt"), list.join("\n"));
  await run(["-y", "-f", "concat", "-safe", "0", "-i", "clips.txt", "-i", "audio.m4a", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", "final.mp4"], dir);
  for (let i = 0; i < rows.length; i++) fs.rmSync(path.join(dir, `clip${String(i).padStart(3, "0")}.mp4`), { force: true });
  fs.rmSync(path.join(dir, "clips.txt"), { force: true });
  fs.rmSync(path.join(dir, "type"), { recursive: true, force: true });
  rows.forEach((_, i) => fs.rmSync(path.join(dir, `card${i}.ass`), { force: true }));
  onProgress(1);
}

const IDEAS = "You suggest topics for narrated illustrated videos of 2 to 5 minutes. Each is a curiosity-driven hook that can be told as one story of escalating events with a surprise at the end, and drawn simply: a hypothetical 'what if' scenario told in second person, a true story, or a simple explanation of how something works. Reply only as JSON {\"ideas\":[\"...\"]}: five ideas, each one sentence of at most 14 words, never a generic subject.";
const AREAS = ["survival and extreme situations", "alternate history", "time travel", "sudden wealth and its consequences", "the human body", "space and the universe", "how money and economies work", "superpowers and their physics", "famous mysteries", "ancient civilisations", "everyday science", "disasters and what really happens"];

// the script is written to be drawn: second person, chronological, one clear picture per sentence
function scriptPrompt(base, { seconds, story: storyMode = false }) {
  const words = Math.round(seconds * 2.45);
  return {
    ...base,
    system: [
      ...(storyMode ? [story.SCRIPT_RULES, ""] : []),
      "THIS FILM IS AN ILLUSTRATED STORY: the viewer sees one simple drawing at a time, changing every few seconds, while the narrator speaks. These rules override any other advice about what can be shown.",
      `Write about ${words} spoken words (${seconds} seconds). Short, concrete sentences; each sentence names something that can be drawn: a person doing a thing in a place, an object, a number shown as a picture.`,
      "Open with a hook within the first five seconds. Develop the story in order (hour 1, day 1, day 7 when it suits), add escalating events, a surprising turn and a thought-provoking end. Speak to the viewer as 'you' when the idea is hypothetical.",
      "Keep science and history plausible and say what is true. No camera or picture directions, no scene labels, no headings.",
      "",
      base.system,
    ].join("\n"),
  };
}

module.exports = { cards, story, MODEL, VOICES, STYLES, MOVES, WPS, PAUSE, MAX_SCENES, MAX_IMAGES, IMAGE_EST, IDEAS, AREAS, sentences, cut, scenesOf, planPrompt, cleanPlan, imagePrompt, sheetPrompt, estimate, timeline, moveFilter, assemble, scriptPrompt };
