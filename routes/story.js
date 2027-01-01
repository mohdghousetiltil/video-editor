// Story mode routes: plan a script into scenes, lock the cast (character sheet + per-scene first frames), voice,
// stitch clips into one video, and keep story history on the server.
const fs = require("fs");
const filmIntent = require("../public/film-intent");
const camera = require("../lib/camera");
const rulebook = require("../lib/rulebook");
const captions = require("../lib/captions");
const folktale = require("../lib/formats/folktale");
const isFolk = (b, themeId) => themeId === "folktale" || !!(b && (b.theme_id === "folktale" || (typeof b.style === "string" && b.style.includes("flat 2D hand-drawn animated short in a French indie"))));
const path = require("path");
const voiceCheck = require("../lib/voice-check");
const crypto = require("crypto");
const { mixStory, AMBIENCES, EFFECTS: ALL_EFFECTS, EFFECT_HELP } = require("../lib/sound");
// AI film never plans loud suspense: no stings, risers, booms, drum rolls, heartbeats or screams, and the music is never picked as "suspense" by itself
// (a film can still be given those by hand in the sound options)
const STRONG_FX = new Set(["boom", "bass-drop", "sub-drop", "braam", "impact", "riser", "tension-riser", "reverse-cymbal", "drum-roll", "suspense-sting", "horror-sting", "dramatic-sting", "heartbeat", "clock-tick", "timer-tick", "scream", "evil-laugh", "crowd-gasp"]);
const EFFECTS = ALL_EFFECTS.filter((k) => !STRONG_FX.has(k));
const orch = require("../lib/orchestrator");
const stitch = require("../lib/stitch"); // frame-exact joining + the final-video check
const director = require("../lib/review"); // the Director looks at the finished film
const clipcheck = require("../lib/clipcheck"); // free technical checks; they only report, nothing is ever remade
const qcreport = require("../lib/qcreport");
const screenplay = require("../lib/screenplay"); // characters, their lines and voices
const shots = require("../lib/shots"); // scenes into shots, blocking, performance
const continuity = require("../lib/intelligence/continuity");
const narrative = require("../lib/narrative");
const filmDirection = require("../lib/film-direction"); // each shot's production spec and the coverage check before the plan is approved (free)
const storyReview = require("../lib/story-review");
const storyState = require("../lib/story-state");
const voicefinish = require("../lib/voicefinish");
const figures = require("../lib/narration-graphics"); // numbers the narrator says, on screen
const explainer = require("../lib/formats/explainer-edit"); // the 2.5D Story Explainer's edit
const explainerSound = require("../lib/formats/explainer-sound"); // and its own audio policy
const FONT = path.join(__dirname, "..", "fonts", "Anton-Regular.ttf");
const capability = require("../lib/capability"); // what each model can do, and what we have measured
const { MOODS } = require("../lib/music");
const hing = require("../lib/hinglish"); // Hinglish mode (X-Lang: hinglish)
const { imageCraft, APPEAL } = require("../lib/themes");

// How a scene fits its narration (vd = clip seconds, ad = narration seconds). Nothing is ever cut off: the voice is
// sped up a touch first, then the clip slowed a little, and only then does the last frame hold. D = scene length.
const BREATH = 0.35; // pause after each line so scenes don't run into each other
function fitScene(vd, ad, budget) {
  if (!ad) return { D: vd || 1, tempo: 1, slow: 1, hold: 0 };
  if (!vd) return { D: ad + BREATH, tempo: 1, slow: 1, hold: 0 };
  const need = ad + BREATH;
  if (need <= vd) return { D: vd, tempo: 1, slow: 1, hold: 0 };
  const tempo = Math.min(budget ? 1.08 : 1.12, need / vd); // a light speed-up still sounds natural
  const needT = ad / tempo + BREATH;
  const slow = Math.max(1, Math.min(budget ? 1.5 : 1.3, needT / vd));
  const hold = Math.max(0, needT - vd * slow);
  return { D: Math.max(vd, needT), tempo, slow, hold };
}

module.exports = function storyRoutes(ctx) {
  const { STORE, DATA, API, getKey, orFetch, orHeaders, send, readBody, run, tts, spend, settings, serveMp4, mediaDuration, hasAudio, glitchFilter, renderSlot } = ctx;
  const WORK = path.join(STORE, "work");
  const CAST = path.join(WORK, "cast");
  const QC = path.join(WORK, "qc"); // quality-control results, kept by content so nothing is checked or paid for twice
  fs.mkdirSync(CAST, { recursive: true });

  // ---------- stitch jobs: kept in memory while running and in work/<sid>/status.json, so a restart can't lose them ----------
  const stitches = new Map();
  const statusFile = (sid) => path.join(WORK, sid, "status.json");
  const saveStatus = (sid, st) => { try { fs.writeFileSync(statusFile(sid), JSON.stringify(st)); } catch {} };
  const readStatus = (sid) => stitches.get(sid) || (() => { try { return JSON.parse(fs.readFileSync(statusFile(sid), "utf8")); } catch { return null; } })();
  // anything still "running" on disk was cut off by a restart
  // (with the render queue a stitch lives on in the queue and finishes on a render worker)
  if (!renderSlot.durable) for (const d of fs.existsSync(WORK) ? fs.readdirSync(WORK) : []) {
    const st = /^[a-f0-9]{12}$/.test(d) && readStatus(d);
    if (st && st.status === "running") saveStatus(d, { ...st, status: "failed", error: "The server restarted while this was being stitched. Click the button again: finished clips are reused, nothing is charged twice." });
  }
  const busy = (sid) => stitches.get(sid)?.status === "running";

  // ---------- story history, shared by every device (data/stories.json, newest first) ----------
  // per space (lib/space.js): guests have their own saved stories
  const space = require("../lib/space");
  const STORIES = () => path.join(space.dirFor(DATA), "stories.json");
  const readStories = () => { try { return JSON.parse(fs.readFileSync(STORIES(), "utf8")); } catch { return []; } };
  const writeStories = (a) => { fs.mkdirSync(space.dirFor(DATA), { recursive: true }); fs.writeFileSync(STORIES(), JSON.stringify(a.slice(0, 40))); };

  const imageCall = async (body, feature) => {
    const t0 = Date.now(), learn = (more) => ctx.intelStill && ctx.intelStill(feature, body, { ...more, latencyMs: Date.now() - t0 });
    let r;
    try { r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(body) }, { safe: false }); }
    catch (e) { learn({ status: "failed", error: e.message }); throw e; }
    const j = await r.json().catch(() => ({}));
    const d = j.data?.[0], error = !r.ok ? j.error?.message || `Image failed (${r.status})` : !d?.b64_json ? "The image model returned no picture." : null;
    learn({ ...(error ? { status: "failed", error } : {}), cost: j.usage?.cost });
    if (error) throw Object.assign(new Error(error), r.ok ? {} : { status: r.status });
    return { d, cost: j.usage?.cost || 0 };
  };
  const castFile = (id) => /^[a-f0-9]{16}$/.test(id || "") && ["png", "jpg", "webp"].map((e) => path.join(CAST, `${id}.${e}`)).find((f) => fs.existsSync(f));
  const dataUrl = (f) => `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");

  // ---------- the stitch itself: runs through lib/render.js, in this process or on a render worker ----------
  const stitchHist = (sid, rec) => { try { ctx.history && ctx.history.put("story-" + sid, { kind: "story", url: `/api/final/${sid}`, thumb: `/api/final/${sid}/thumb.jpg`, ...rec }); } catch {} };
  const stitchFailed = ({ sid }, e) => {
    const st = stitches.get(sid) || {};
    stitches.set(sid, st);
    st.status = "failed"; st.error = String(e.message || e).slice(-500); saveStatus(sid, st); stitchHist(sid, { status: "failed", error: st.error, qc: st.qc });
  };
  async function runStitch({ sid, b, lang, clipCost, who }, { attempt = 1 } = {}) {
    // budget mode (extend): clips shorter than their narration are slowed down (up to 1.5x) and then hold their last
    // frame, instead of cutting the narration off
    const ids = b.ids, dir = path.join(WORK, sid), extend = !!b.extend;
    let nar = b.narration && Array.isArray(b.narration.lines) && b.narration.model ? b.narration : null;
    let reviewed = null; // the Director's voice review, when it replaced unsteady voices with a narrator
    const st = stitches.get(sid);
    const hist = (rec) => stitchHist(sid, rec);
    const step = (s) => { st.step = s; saveStatus(sid, st); };
    try {
      const xp = explainer.read(b.explainer, ids.length); // a production format with its own size, frame rate and edit
      const [W, H] = xp ? [xp.width, xp.height] : b.aspect === "16:9" ? [1280, 720] : b.aspect === "1:1" ? [720, 720] : [720, 1280];
      const RATE = xp ? xp.fps : stitch.FPS, shaped = [], nativeFps = [];
      // an AI film also gets a light finish (a touch of sharpness, contrast and colour) in the re-encode it needs anyway
      const vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease${xp ? ":flags=lanczos" : ""},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,${xp ? "" : "unsharp=5:5:0.35:5:5:0,eq=contrast=1.03:saturation=1.04,"}setsar=1,fps=${RATE},format=yuv420p`;
      const enc = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-ar", "44100", "-ac", "2"];
      let list = "", t = 0;
      const starts = [], durs = []; // where each scene starts in the final video and how long it is (for sound effects and the edit)
      const voiced = []; // scenes with a narration line (voice<i>.m4a), laid on the merged timeline after the merge
      const said = []; // per shot: when each spoken part is heard, relative to the shot (the cue sheet)
      // "Keep each shot's own sound": speaking shots are heard as the video model made them; the cast voice only fills
      // in for a clip that came silent
      const keepSound = b.keepSound === true, kept = new Set(), LEVEL = "loudnorm=I=-16:TP=-1.5:LRA=11,";
      // what quality checking asks of a paid model for this film: the requests made now, and answers reused from before
      const paid = [], reused = [];
      // one call to the vision model (it also hears audio and watches video): checks a clip's own voices, reviews the film
      const ask = async (messages, label, maxTokens = 1500, retries = 1) => {
        const model = settings.get().visionModel;
        const entry = { kind: label === "Voice check" ? "transcription" : "review", cost: null };
        paid.push(entry);
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, max_tokens: maxTokens, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages }), signal: AbortSignal.timeout(90000) }, { retries });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) entry.cost = 0;
        else if (typeof j.usage?.cost === "number") entry.cost = j.usage.cost;
        if (!r.ok) throw new Error(j.error?.message || label + " failed " + r.status);
        spend.log(label, j.usage?.cost, model);
        return j.choices?.[0]?.message?.content || "";
      };
      // A narration line longer than its finished shot is made shorter (same meaning, same voice), so the picture never has to be
      // slowed down or frozen to wait for the voice. null when it can't be shortened (the film then falls back to the gentle fit).
      const shorten = async (text, words, seconds) => {
        try {
          const model = settings.get().textModel;
          const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, max_tokens: 300, reasoning: { effort: "low" }, response_format: { type: "json_object" },
            messages: [{ role: "system", content: "You tighten one line of film narration so it can be spoken inside a shot. Keep the meaning, the key fact and the tone. Do not describe what the picture shows: say what the picture cannot. Plain spoken words, real full stops, no quote marks. Reply with JSON only: {\"text\":\"...\"}" },
              { role: "user", content: `The shot lasts ${seconds.toFixed(1)} seconds. Rewrite this line in at most ${words} words:\n${text}` }] }), signal: AbortSignal.timeout(60000) }, { retries: 1 });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) return null;
          spend.log("Narration fit", j.usage?.cost, model);
          const out = String(JSON.parse((j.choices?.[0]?.message?.content || "").replace(/^[^{]*|[^}]*$/g, "")).text || "").replace(/\s+/g, " ").trim();
          return out && out.split(/\s+/).length < text.split(/\s+/).length ? out : null;
        } catch { return null; }
      };
      // a shot made with the model's own voices: listen to it and compare with the script
      const listen = async (i, lines) => {
        const kept = path.join(QC, `heard-${clipcheck.hashFile(path.join(dir, `raw${i}.mp4`))}.json`);
        let heard = null;
        try { const k = JSON.parse(fs.readFileSync(kept, "utf8")); heard = String(k.words); reused.push({ kind: "transcription", cost: k.cost }); } catch {}
        if (heard === null) {
          await run(["-y", "-i", `raw${i}.mp4`, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-q:a", "5", `hear${i}.mp3`], dir);
          const data = fs.readFileSync(path.join(dir, `hear${i}.mp3`)).toString("base64");
          const txt = await ask([{ role: "user", content: [{ type: "text", text: 'Write down exactly the words spoken in this audio, nothing else. Reply with ONLY JSON: {"words":"..."} (an empty string if nobody speaks).' }, { type: "input_audio", input_audio: { data, format: "mp3" } }] }], "Voice check", 400);
          heard = String(JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)).words || "");
          fs.mkdirSync(QC, { recursive: true });
          fs.writeFileSync(kept, JSON.stringify({ words: heard, cost: paid[paid.length - 1]?.cost ?? null }));
        }
        const share = capability.heardShare(lines.map((l) => l.text).join(" "), heard);
        return { ok: share >= capability.PASS, share };
      };
      // dialogue: per scene, each character's lines in their own voice (b.dialogue = { model, voices, lines: [[...]] })
      const dlg = b.dialogue && Array.isArray(b.dialogue.lines) && b.dialogue.model ? b.dialogue : null;
      const speechFor = (i) => screenplay.sceneSpeech({ narration: nar ? nar.lines[i] : "", narratorVoice: nar && nar.voice, tone: nar && nar.instructions,
        lines: dlg && Array.isArray(dlg.lines[i]) ? dlg.lines[i] : [], voices: (dlg && dlg.voices) || {} });
      // Quality control, clip by clip, before anything is bought for the film (free; lib/clipcheck.js). A clip with a
      // problem is stitched as it is and named in the report. Only a file that can't be read stops the stitch.
      const set = settings.get(), technical = set.qcTechnical !== false;
      const meta = (k) => (Array.isArray(b.meta) && b.meta[k]) || {};
      const checked = [], rows = [], darkShots = [], unreadable = [];
      // shots that are quiet on purpose are not marked down for little movement
      const still = ids.map((_, i) => (!!xp && xp.takes[i].every((s) => s.move === "static" && !s.action.length)) || clipcheck.STILL_SHOTS.includes(meta(i).shot) || !!meta(i).speaking || !!(dlg && dlg.lines[i] && dlg.lines[i].length));
      for (let i = 0; i < ids.length; i++) {
        step(`Downloading clip ${i + 1}/${ids.length}`);
        const cached = path.join(WORK, "videos", ids[i] + ".mp4");
        if (!fs.existsSync(cached)) { // downloads once into the shared video cache (works for every provider)
          try { await ctx.ensureVideo(ids[i]); } catch (e) { throw new Error(`Clip ${i + 1} download failed (${e.status || e.message})`); }
        }
        fs.copyFileSync(cached, path.join(dir, `raw${i}.mp4`));
        step(`Checking clip ${i + 1}/${ids.length}`);
        const src = await stitch.checkFinal(path.join(dir, `raw${i}.mp4`), { FFMPEG: ctx.FFMPEG });
        if (!src.info.frames) unreadable.push(i);
        nativeFps[i] = src.info.fps || null;
        if (src.problems.some((p) => /black picture/.test(p))) darkShots.push(i);
        if (technical) {
          const made = ctx.history?.get(ids[i]) || {};
          const q = clipcheck.assess(await clipcheck.measureCached(path.join(dir, `raw${i}.mp4`), { FFMPEG: ctx.FFMPEG, cacheDir: QC }),
            { camera: camera.parse(meta(i).cam).camera || undefined, seconds: made.duration, resolution: made.res, aspect: b.aspect, still: still[i], audio: !!(Array.isArray(b.native) && b.native[i] && dlg && dlg.lines[i] && dlg.lines[i].length) });
          checked[i] = q; rows[i] = qcreport.clipRow(i, meta(i).title, q);
        }
      }
      const cutStats = { checked: 0, reused: 0 };
      const qcCost = (film) => qcreport.spend({ paid, reused, clips: checked.filter((q) => q && !q.cached).length, clipsReused: checked.filter((q) => q && q.cached).length, cuts: cutStats, film });
      if (unreadable.length) {
        const n = unreadable.map((i) => i + 1).join(", "), many = unreadable.length > 1;
        st.qc = qcreport.build({ technical, clips: rows.filter(Boolean), checks: ["Every clip was opened and decoded (free)"], cost: qcCost(),
          film: unreadable.map((i) => ({ area: "technical", severity: "fail", shot: i + 1, problem: "the clip can't be read, so the film can't be stitched safely with it" })) });
        throw new Error(`The clip${many ? "s" : ""} of scene ${n} can't be read (the provider sent a broken file), so the film can't be stitched safely. Nothing was left out or remade. Use "Remake this shot" on ${many ? "those scenes" : "that scene"}, or an earlier take, then stitch again.`);
      }
      // The Director listens to every shot that speaks in the video model's own voice. If a character's voice changes across the
      // film, those shots are told by one narrator instead, with music and background sound where the film had none.
      if (dlg && !xp) {
        const speaking = [];
        for (let i = 0; i < ids.length; i++) {
          const L = Array.isArray(dlg.lines[i]) ? dlg.lines[i] : [], file = `raw${i}.mp4`;
          if (!L.length || !(keepSound || (Array.isArray(b.native) && b.native[i])) || (nar && String(nar.lines[i] || "").trim())) continue;
          if (!(await hasAudio(path.join(dir, file)).catch(() => false))) continue;
          speaking.push({ i, file, lines: L, seconds: await mediaDuration(path.join(dir, file)) });
        }
        if (speaking.length >= 2) {
          step("Voicing: the Director is checking the voices stay the same");
          try {
            const r = await voiceCheck.check({ shots: speaking, dir, run, read: (f) => fs.readFileSync(path.join(dir, f)), ask, moods: MOODS.filter((m) => m !== "suspense"), ambiences: AMBIENCES });
            if (r && !r.stable) {
              reviewed = r;
              nar = { model: "elevenlabs/eleven-turbo-v2.5", voice: "george", ...(nar || {}), lines: ids.map((_, i) => (nar && nar.lines[i]) || "") };
              dlg.lines = dlg.lines.slice();
              for (const x of speaking) { nar.lines[x.i] = r.lines[x.i]; dlg.lines[x.i] = []; }
              st.warnings.push(`The voices did not stay the same across the film${r.why ? ` (${r.why.replace(/[.]+$/, "")})` : ""}, so the Director put one narrator on it.`);
            }
          } catch (e) { console.error("voice review:", e.message.slice(0, 300)); }
        }
      }
      for (let i = 0; i < ids.length; i++) {
        const speech = speechFor(i), hasLines = !!(dlg && dlg.lines[i] && dlg.lines[i].length);
        const line = speech.map((x) => x.text).join(" ");
        step(`Preparing clip ${i + 1}/${ids.length}`);
        const audio = await hasAudio(path.join(dir, `raw${i}.mp4`));
        let args, own = false, scene = null; // own: this shot keeps the voices the video model made; scene: a format's timing
        if (hasLines && (keepSound || (Array.isArray(b.native) && b.native[i])) && !(nar && String(nar.lines[i] || "").trim())) {
          const who = [...new Set(dlg.lines[i].map((l) => l.who))].join(" and ");
          try {
            if (!audio) throw new Error("the clip came without sound");
            if (keepSound) { // free: only that there is something to hear
              const m = checked[i] || await clipcheck.measureCached(path.join(dir, `raw${i}.mp4`), { FFMPEG: ctx.FFMPEG, cacheDir: QC });
              if (m.mean != null && m.mean < clipcheck.LIMITS.silentDb) throw new Error("the clip's sound track is silent");
              kept.add(i);
            } else {
              step(`Listening to ${who} in shot ${i + 1}`);
              const r = await listen(i, dlg.lines[i]);
              const model = ctx.history?.get(ids[i])?.model;
              if (model) capability.record(DATA, model, r.ok, ids[i]);
              if (!r.ok) throw new Error(`only ${Math.round(r.share * 100)}% of the words were heard`);
            }
            own = true;
          } catch (e) { st.warnings.push(`Shot ${i + 1}: the model's own voice for ${who} was not used (${e.message.slice(0, 100)}); the cast voice replaces it. ${keepSound ? "Remake that shot to get its own sound. " : ""}No new video was made.`); }
        }
        if (own) {
          const vd = await mediaDuration(path.join(dir, `raw${i}.mp4`)), ds = vd.toFixed(3);
          args = ["-y", "-i", `raw${i}.mp4`, "-filter_complex", `[0:v]${vf}[v];anullsrc=r=44100:cl=stereo,atrim=0:${ds}[a]`, "-map", "[v]", "-map", "[a]", "-t", ds, ...enc, `n${i}.mp4`];
          // a clip whose sound track has no readable channel layout fails the filter chain ("Cannot select channel layout"):
          // the same audio is then pulled out as plain stereo first, so one odd clip does not stop the whole stitch
          const pull = (pre) => run(["-y", "-i", `raw${i}.mp4`, "-vn", ...pre, "-af", `${keepSound ? LEVEL : ""}aresample=44100,atrim=0:${ds}`, "-c:a", "aac", "-b:a", "160k", `voice${i}.m4a`], dir);
          try { await pull([]); } catch (e1) { try { await pull(["-ac", "2"]); } catch (e2) { await run(["-y", "-i", `raw${i}.mp4`, "-vn", "-ac", "2", "-ar", "44100", "-t", ds, "-c:a", "aac", "-b:a", "160k", `voice${i}.m4a`], dir); } }
          voiced.push(i);
          said[i] = dlg.lines[i].map((l, k) => ({ who: l.who, kind: "dialogue", text: l.text, source: "model", start: (vd * k) / dlg.lines[i].length, end: (vd * (k + 1)) / dlg.lines[i].length }));
        } else if (line) {
          step(`Voicing scene ${i + 1}/${ids.length}`);
          // each speaker's part is bought once (cached) and trimmed; the parts follow each other with a short pause,
          // so nobody talks over anybody; every line must come out, or the stitch stops (clips stay, nothing re-bought)
          const reuse = attempt > 1 && fs.existsSync(path.join(dir, `nar${i}.mp3`)) && fs.statSync(path.join(dir, `nar${i}.mp3`)).size > 0;
          const buildVoice = async () => {
            const segs = [];
            for (let k = 0; k < speech.length; k++) {
              const p = speech[k], raw = `sp${i}_${k}.mp3`, cut = `spt${i}_${k}.mp3`;
              const model = p.who === "narrator" ? nar.model : dlg.model;
              fs.writeFileSync(path.join(dir, raw), await tts({ model, voice: p.voice, text: p.text, instructions: p.instructions, lang }));
              let use = raw;
              try {
                await run(["-y", "-i", raw, "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse", "-c:a", "libmp3lame", "-q:a", "2", cut], dir);
                if (await mediaDuration(path.join(dir, cut)) > 0.2) use = cut;
              } catch {}
              if (!(await mediaDuration(path.join(dir, use)) > 0.2)) throw new Error(`${p.who === "narrator" ? "The narration" : p.who + "'s line"} in scene ${i + 1} came out empty. Stitch again; nothing else is re-made.`);
              segs.push(use);
            }
            const parts = segs.map((_, k) => `[${k}:a]aresample=44100,aformat=channel_layouts=mono,apad=pad_dur=${k < segs.length - 1 ? 0.3 : 0}[s${k}]`);
            parts.push(`${segs.map((_, k) => `[s${k}]`).join("")}concat=n=${segs.length}:v=0:a=1,adelay=${hasLines ? 150 : 60}:all=1[o]`);
            await run(["-y", ...segs.flatMap((f) => ["-i", f]), "-filter_complex", parts.join(";"), "-map", "[o]", "-c:a", "libmp3lame", "-q:a", "2", `nar${i}.mp3`], dir);
          };
          if (!reuse) await buildVoice();
          const vd = await mediaDuration(path.join(dir, `raw${i}.mp4`));
          let ad = await mediaDuration(path.join(dir, `nar${i}.mp3`));
          // The shot is finished and its real length is known. If the narrator needs clearly more than the shot, the line is
          // shortened to fit it and recorded again (one retry), instead of slowing the picture down or freezing its last frame.
          if (!reuse && !xp && !hasLines && speech.length === 1 && speech[0].who === "narrator" && ad + BREATH > vd * 1.08) {
            const was = speech[0].text, wasWords = was.trim().split(/\s+/).length;
            const target = Math.max(3, Math.floor(wasWords * Math.max(0.3, ((vd - BREATH) * 0.96) / ad)));
            const shorter = await shorten(was, target, vd);
            if (shorter) {
              speech[0] = { ...speech[0], text: shorter };
              try {
                await buildVoice();
                const ad2 = await mediaDuration(path.join(dir, `nar${i}.mp3`));
                if (ad2 > 0.2 && ad2 < ad) { st.warnings.push(`Scene ${i + 1}: the narration was shortened from ${wasWords} to ${shorter.split(/\s+/).length} words so it fits the ${vd.toFixed(1)} s shot (the voice needed ${ad.toFixed(1)} s). The picture was not slowed down.`); ad = ad2; }
                else speech[0] = { ...speech[0], text: was };
              } catch { speech[0] = { ...speech[0], text: was }; }
              if (speech[0].text === was) await buildVoice().catch(() => {}); // the first recording is back, so the film uses what it had
              ad = await mediaDuration(path.join(dir, `nar${i}.mp3`));
            }
          }
          // The whole line is always heard: the scene is made long enough for it, never cut off. In order:
          // 1. the voice is sped up a touch (at most 1.12x, still sounds natural),
          // 2. the clip is slowed a little (at most 1.3x, 1.5x in budget mode),
          // 3. only then does the last frame hold for the rest.
          // Plus a short breath after the line so scenes don't run into each other.
          const plan = xp ? explainer.fit(xp.takes[i], vd, ad, { fitScene, last: i === ids.length - 1 }) : fitScene(vd, ad, extend);
          const D = plan.D, ds = D.toFixed(3);
          // the cue sheet: where each part of the speech falls in this shot (narration and dialogue stay told apart)
          let off = hasLines ? 0.15 : 0.06; const cue = [];
          for (let k = 0; k < speech.length; k++) {
            const f = [`spt${i}_${k}.mp3`, `sp${i}_${k}.mp3`].find((x) => fs.existsSync(path.join(dir, x)) && fs.statSync(path.join(dir, x)).size > 0);
            const len = f ? await mediaDuration(path.join(dir, f)) : 0;
            if (!len) continue;
            cue.push({ who: speech[k].who, kind: speech[k].who === "narrator" ? "narration" : "dialogue", text: speech[k].text, source: "cast voice", start: off / plan.tempo, end: (off + len) / plan.tempo });
            off += len + 0.3;
          }
          said[i] = cue;
          scene = { ...plan, speech: cue.length ? [cue[0].start, cue[cue.length - 1].end] : null };
          let v = "[0:v]";
          if (plan.slow > 1.001) v += `setpts=${plan.slow.toFixed(3)}*PTS,`;
          v += vf;
          if (plan.hold > 0.01) { // the last frame holds with a slow push-in, so it never looks frozen
            const t0 = (vd * plan.slow).toFixed(3), hd = Math.max(0.5, plan.hold).toFixed(3);
            v += `,tpad=stop_mode=clone:stop_duration=${(plan.hold + 0.1).toFixed(3)}`;
            // (a format with its own camera plan holds still instead: no move that nobody planned)
            if (!xp) v += `,zoompan=z='if(gt(it,${t0}),1+0.06*min(1,(it-${t0})/${hd}),1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${RATE}`;
          }
          v += "[v]";
          // every pad has a fixed length (an endless apad never stops on the server's older ffmpeg 5.1) and so does
          // the output (-t)
          // Audio comes AFTER the merge: the scene clip is made silent (video models often add talking of their own, which
          // came through as a second voice), and its narration line is kept apart (sped up as planned, cut to the scene).
          // After the clips are merged, the lines are laid on the merged timeline as one narration track (see below).
          const fc = `${v};anullsrc=r=44100:cl=stereo,atrim=0:${ds}[a]`;
          args = ["-y", "-i", `raw${i}.mp4`, "-filter_complex", fc, "-map", "[v]", "-map", "[a]", "-t", ds, ...enc, `n${i}.mp4`];
          await run(["-y", "-i", `nar${i}.mp3`, "-af", `${plan.tempo > 1.001 ? `atempo=${plan.tempo.toFixed(3)},` : ""}${keepSound && hasLines ? LEVEL + "aresample=44100," : ""}atrim=0:${ds}`, "-c:a", "aac", "-b:a", "160k", `voice${i}.m4a`], dir);
          voiced.push(i);
        } else {
          // a scene without narration keeps its own sound (quieter when the story is narrated)
          args = audio
            ? ["-y", "-i", `raw${i}.mp4`, "-vf", vf, ...(nar ? ["-af", "volume=0.6"] : []), ...enc, `n${i}.mp4`]
            : await (async () => { // silent clip: add a silent track exactly as long as the clip
              const vd = await mediaDuration(path.join(dir, `raw${i}.mp4`));
              return ["-y", "-i", `raw${i}.mp4`, "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-vf", vf, ...(vd ? ["-t", vd.toFixed(3)] : ["-shortest"]), ...enc, `n${i}.mp4`];
            })();
        }
        await run(args, dir);
        if (xp) { // the clip is cut into its shots and captioned; its own sound is left out unless the user chose it
          const t = scene || explainer.fit(xp.takes[i], await mediaDuration(path.join(dir, `raw${i}.mp4`)), 0, { fitScene, last: i === ids.length - 1 });
          step(`Cutting clip ${i + 1}/${ids.length} into shots`);
          shaped[i] = await explainer.shape(xp, i, { run, dir, FFMPEG: ctx.FFMPEG, D: t.D, slow: t.slow, hold: t.hold, tempo: t.tempo, speech: t.speech || null, line: nar ? nar.lines[i] : undefined, fonts: FONT, clipAudio: audio });
        }
        list += `file 'n${i}.mp4'\n`;
        const di = (await mediaDuration(path.join(dir, `n${i}.mp4`))) || 0;
        starts.push(t); durs.push(di); t += di;
      }
      // The Orchestrator's edit: a transition into each scene, titles and captions. A plain plan (all cuts, no text)
      // is simply joined, as before; otherwise the clips are cross-faded and the text animated in one encode.
      const ed = b.edit && typeof b.edit === "object" ? b.edit : null;
      const trans = ids.map((_, i) => (ed && Array.isArray(ed.transitions) && orch.TRANSITIONS[ed.transitions[i]] ? ed.transitions[i] : "cut"));
      const texts = ids.map((_, i) => {
        const x = ed && Array.isArray(ed.texts) ? ed.texts[i] : null;
        const style = x && orch.TEXT_STYLES.includes(x.style) ? x.style : "none", text = x ? String(x.text || "").replace(/\s+/g, " ").trim().slice(0, 40) : "";
        return style !== "none" && text ? { style, text: style === "title" ? text.toUpperCase() : text } : null;
      });
      const edited = trans.some((tr, i) => (i ? tr !== "cut" : tr === "fade")) || texts.some(Boolean);
      // every clip's true length in video frames (never the container length, which sound can stretch)
      const frames = [];
      for (let k = 0; k < ids.length; k++) {
        const n = await stitch.videoFrames(path.join(dir, `n${k}.mp4`), ctx.FFMPEG);
        if (!n) throw new Error(`Scene ${k + 1} could not be prepared (no picture). Your clips are safe; stitch again.`);
        frames.push(n);
      }
      const cuts = frames.map(() => "cut");
      // a clip that is black in places is still used (the report says so), so the finished film may be black there
      const allowed = (plan) => stitch.mergeWindows([...stitch.allowedBlack(plan), ...darkShots.map((i) => [plan.at[i] - 0.1, plan.at[i] + frames[i] / RATE + 0.1])]);
      // one render of the whole film; `safe` = plain cuts and no titles (the repair if the edited render fails its check)
      const join = async (safe) => {
        const plan = stitch.planJoin(frames, safe ? cuts : trans, RATE);
        let extra = "";
        // titles and captions: Anton, fading in with a small rise, out before the next cut; text goes through files (no escaping)
        if (!safe && texts.some(Boolean)) fs.copyFileSync(path.join(__dirname, "..", "fonts", "Anton-Regular.ttf"), path.join(dir, "font.ttf"));
        if (!safe) texts.forEach((x, i) => {
          if (!x) return;
          fs.writeFileSync(path.join(dir, `txt${i}.txt`), x.text);
          const title = x.style === "title", S = plan.at[i] + (title ? 0.15 : 0.35), E = plan.at[i] + Math.max(0.8, Math.min(frames[i] / RATE - 0.25, title ? 2.4 : 1.9));
          const size = Math.round(Math.min(W * (title ? 0.12 : 0.075), (W * (title ? 1.5 : 1.25)) / Math.max(6, x.text.length)));
          const alpha = `if(lt(t,${S.toFixed(2)}),0,if(lt(t,${(S + 0.25).toFixed(2)}),(t-${S.toFixed(2)})/0.25,if(gt(t,${(E - 0.25).toFixed(2)}),max(0,(${E.toFixed(2)}-t)/0.25),1)))`;
          const rise = `14*max(0,1-(t-${S.toFixed(2)})/0.35)`;
          const y = title ? `(h-text_h)/2+${rise}` : `h*0.70+${rise}`;
          extra += `,drawtext=fontfile=font.ttf:textfile=txt${i}.txt:fontsize=${size}:fontcolor=white:x=(w-text_w)/2:y='${y}':alpha='${alpha}':enable='between(t,${S.toFixed(2)},${E.toFixed(2)})'` +
            (title ? ":borderw=6:bordercolor=black@0.55:shadowcolor=0x00E5FF@0.55:shadowx=0:shadowy=4" : ":box=1:boxcolor=black@0.5:boxborderw=18");
        });
        const inputs = [];
        ids.forEach((_, k) => inputs.push("-i", `n${k}.mp4`));
        await run(["-y", ...inputs, "-filter_complex", stitch.finishJoin(plan, extra).join(";"), "-map", "[vo]", "-map", "[ao]", ...enc, "-movflags", "+faststart", "joined.mp4"], dir);
        const chk = await stitch.checkFinal(path.join(dir, "joined.mp4"), { FFMPEG: ctx.FFMPEG, width: W, height: H, duration: plan.total, allow: allowed(plan) });
        return { plan, chk };
      };
      step("Editing: joining the scenes");
      let made = null, why = "";
      try { made = await join(false); if (!made.chk.ok) why = made.chk.problems.join("; "); } catch (e) { why = e.message.slice(0, 200); }
      if (why) {
        console.error("stitch check failed, rendering again with plain cuts:", why);
        step("The render did not pass its check, rendering again safely");
        made = await join(true);
        if (!made.chk.ok) throw new Error("The finished video failed its check (" + made.chk.problems.join("; ").slice(0, 300) + "). Your clips are safe: press Stitch again, no new video is generated or charged.");
        st.warnings.push("The first edit failed its quality check, so the film was rendered with plain cuts and no titles.");
      }
      const at = made.plan.at, planned = made.plan;
      // figures the narrator says appear on screen by themselves (the explainer draws its own graphics)
      const cards = xp ? [] : figures.plan({ said, at, seconds: frames.map((n) => n / RATE), texts });
      if (cards.length) {
        step("Adding the figures the narrator says");
        try {
          await figures.draw({ cards, W, H, fps: RATE, run, dir, input: "joined.mp4", output: "figured.mp4" });
          const chk = await stitch.checkFinal(path.join(dir, "figured.mp4"), { FFMPEG: ctx.FFMPEG, width: W, height: H, duration: planned.total, allow: allowed(planned) });
          if (!chk.ok) throw new Error(chk.problems.join("; "));
          fs.renameSync(path.join(dir, "figured.mp4"), path.join(dir, "joined.mp4"));
        } catch (e) {
          fs.rmSync(path.join(dir, "figured.mp4"), { force: true });
          st.warnings.push("The on-screen figures could not be added, so the film was made without them.");
          console.error("narration graphics:", e.message.slice(0, 300));
        }
      }
      // Zelva Yellow Kinetic Captions (opt-in, free): the spoken words, 1 to 4 at a time, the spoken one in yellow. Timed from where each line is heard;
      // exact word times are used when a cue carries them, otherwise the words are spread over the line and the film's report says "estimated"
      if (!xp && b.captionStyle === "zelva") {
        const cues = [];
        at.forEach((start, i) => { for (const part of said[i] || []) if (part && part.text && (part.kind === "narration" || part.kind === "dialogue")) cues.push({ text: part.text, start: start + part.start, end: Math.min(start + part.end, start + frames[i] / RATE), ...(Array.isArray(part.words) ? { words: part.words.map((x) => ({ w: x.w, start: start + x.start, end: start + x.end })) } : {}) }); });
        if (cues.length) {
          step("Adding the captions");
          try {
            const made = await captions.draw({ cues, W, H, aspect: ["9:16", "16:9", "1:1"].includes(b.aspect) ? b.aspect : W < H ? "9:16" : "16:9", ...(isFolk(b, settings.get().themeId) ? { style: folktale.CAPTIONS } : {}), run, dir, input: "joined.mp4", output: "captioned.mp4" });
            const chk = await stitch.checkFinal(path.join(dir, "captioned.mp4"), { FFMPEG: ctx.FFMPEG, width: W, height: H, duration: planned.total, allow: allowed(planned) });
            if (!chk.ok) throw new Error(chk.problems.join("; "));
            fs.renameSync(path.join(dir, "captioned.mp4"), path.join(dir, "joined.mp4"));
            st.captions = { style: "zelva", groups: made.groups, timing: made.timing };
            if (made.timing === "estimated") st.warnings.push("The captions were timed by spreading each line's words over the time it is heard (no word-level timing was available), so a word can be a little early or late.");
          } catch (e) {
            fs.rmSync(path.join(dir, "captioned.mp4"), { force: true });
            st.warnings.push("The captions could not be added, so the film was made without them.");
            console.error("captions:", e.message.slice(0, 300));
          }
        }
      }
      if (b.look === "glitch") { // neon-glitch look over the whole video (needs one re-encode)
        step("Adding the glitch look");
        const total = await mediaDuration(path.join(dir, "joined.mp4"));
        await run(["-y", "-i", "joined.mp4", "-filter_complex", glitchFilter("[0:v]", "[v]", W, H, total, total), "-map", "[v]", "-map", "0:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20", "-c:a", "copy", "-movflags", "+faststart", "final.mp4"], dir);
      } else fs.renameSync(path.join(dir, "joined.mp4"), path.join(dir, "final.mp4"));
      // ---- audio post-production, on the merged video only ----
      const total = await mediaDuration(path.join(dir, "final.mp4"));
      // 1. one narration track: every line, in the same voice, at the moment its scene starts in the merged video
      let narration = null;
      if (voiced.length) {
        step("Laying the narration on the timeline");
        const ins = [], parts = [];
        // the voice finish (and any pitch the user set for a character) goes on each shot's speech
        const rubber = await run(["-v", "error", "-f", "lavfi", "-i", "anullsrc=d=0.1", "-af", "rubberband=pitch=1.05", "-f", "null", "-"], dir).then(() => true, () => false);
        const roomy = await run(["-v", "error", "-f", "lavfi", "-i", "sine=d=0.3", "-af", voicefinish.room("p"), "-f", "null", "-"], dir).then(() => true, () => false);
        voiced.forEach((i, k) => {
          // a shot's own soundtrack is left as it is: the voice finish is for the added cast voices
          const fx = kept.has(i) ? "" : voicefinish.shotFilter({ roomy, lines: dlg && Array.isArray(dlg.lines[i]) ? dlg.lines[i] : [], narrated: !!(nar && String(nar.lines[i] || "").trim()),
            tag: k, finish: b.voiceFinish !== false, pitch: (b.pitch && typeof b.pitch === "object" && b.pitch) || {}, rubber });
          ins.push("-i", `voice${i}.m4a`);
          parts.push(`[${k}:a]${fx ? fx + "," : ""}aformat=sample_rates=48000:channel_layouts=stereo,adelay=${Math.round(at[i] * 1000)}:all=1[n${k}]`);
        });
        parts.push(`${voiced.map((_, k) => `[n${k}]`).join("")}amix=inputs=${voiced.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${total.toFixed(3)},atrim=0:${total.toFixed(3)}[nar]`);
        await run(["-y", ...ins, "-filter_complex", parts.join(";"), "-map", "[nar]", "-c:a", "aac", "-b:a", "160k", "narration.m4a"], dir);
        narration = "narration.m4a";
      }
      // 2. never a silent film: no narration, no sound plan and silent clips get music at least
      let snd = b.sound && typeof b.sound === "object" ? b.sound : null;
      if (!narration && b.speech !== true && (!snd || !snd.music || snd.music === "none") && !(await hasAudio(path.join(dir, "final.mp4")).catch(() => false))) {
        snd = { ...(snd || {}), music: "cinematic" };
        st.warnings.push("The clips have no sound and there was no narration, so background music was added.");
      }
      if (reviewed) {
        const none = (v) => !v || v === "none";
        snd = { ...(snd || {}) };
        if (none(snd.music)) snd.music = reviewed.music || "cinematic";
        if (none(snd.ambience) && reviewed.ambience) snd.ambience = reviewed.ambience;
      }
      // 3. effects across the timeline, music + ambience ducked under the narration, fades, and the loudness master
      step(snd ? "Adding sound effects, music and the final mix" : "Mixing and mastering the sound");
      // a format with its own timeline has its own audio policy: its sound plan decides what is heard
      const production = xp ? explainer.timeline(xp, shaped, at, total, { nativeFps }) : null;
      let soundDesign = null;
      const cues = !snd || xp ? [] : orch.cueTimes(Array.isArray(snd.sfx) ? snd.sfx : [], at, durs);
      try {
        if (xp) {
          soundDesign = await explainerSound.mix({ run, dir, FFMPEG: ctx.FFMPEG, spec: xp, tl: production, narration, total });
          production.sounds = explainerSound.used(soundDesign).map((e) => ({ shot: e.shot, fx: e.fx, event: e.description, t: e.t, frame: e.frame, essential: e.essential, timing: "planned contact time; check it against the picture" }));
          fs.renameSync(path.join(dir, "mixed.mp4"), path.join(dir, "final.mp4"));
        } else if (await mixStory(run, dir, { input: "final.mp4", output: "mixed.mp4", total, music: snd && snd.music, ambience: kept.size ? null : snd && snd.ambience, cues, hasVoice: !!narration || b.speech === true, narration }))
          fs.renameSync(path.join(dir, "mixed.mp4"), path.join(dir, "final.mp4"));
      } catch (e) {
        if (production) production.sounds = [];
        st.warnings.push("The sound mix failed (" + e.message.slice(0, 120) + ").");
        // the narration must never be lost: lay it on its own
        if (narration) try { await run(["-y", "-i", "final.mp4", "-i", narration, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", "mixed.mp4"], dir); fs.renameSync(path.join(dir, "mixed.mp4"), path.join(dir, "final.mp4")); } catch {}
      }
      // the file the user will watch is checked once more: nothing blank or broken is ever marked as finished
      step("Checking the finished video");
      const last = await stitch.checkFinal(path.join(dir, "final.mp4"), { FFMPEG: ctx.FFMPEG, width: W, height: H, duration: planned.total, allow: b.look === "glitch" ? [[-1, planned.total + 1]] : allowed(planned) });
      if (!last.ok) throw new Error("The finished video failed its check (" + last.problems.join("; ").slice(0, 300) + "). Your clips are safe: press Stitch again, no new video is generated or charged.");
      // the cue sheet on the film's timeline: who is heard when, narration and dialogue kept apart
      const timeline = [];
      said.forEach((list, i) => (list || []).forEach((c) => timeline.push({ shot: i, who: c.who, kind: c.kind, text: c.text, source: c.source, start: +(at[i] + c.start).toFixed(3), end: +(at[i] + c.end).toFixed(3) })));
      if (timeline.length) { st.timeline = timeline; fs.writeFileSync(path.join(dir, "timeline.json"), JSON.stringify(timeline)); }
      // Quality control of the finished film. Free: the file itself, motion in every shot, repeated pictures, every
      // planned line heard, neighbouring clips. Paid and off unless switched on: one AI review per film. Both only
      // report; remaking a shot is always the user's own click.
      const filmShots = ids.map((_, i) => { const x = (Array.isArray(b.shots) && b.shots[i]) || {};
        return { start: at[i], length: (i + 1 < ids.length ? at[i + 1] : planned.total) - at[i], prompt: (Array.isArray(b.prompts) && b.prompts[i]) || "", from: x.from, to: x.to, reaction: x.reaction }; });
      let film = null, between = [], measuredFilm = null;
      // the story's events, for the optional AI review to confirm from the footage itself (no extra call: part of the same one)
      const storyBeats = narrative.beats(b.beats), storyDesign = narrative.design(b.design), storyEvents = storyBeats.filter((e) => e.essential).map((e) => ({ no: e.no, purpose: e.purpose, event: e.event, evidence: e.evidence, changes: e.changes }));
      const checks = ["The finished file plays to the end, in the right size, with sound and picture the same length (free)"];
      if (technical) {
        step("Checking the quality of the film");
        try {
          const m = await clipcheck.measure(path.join(dir, "final.mp4"), { FFMPEG: ctx.FFMPEG });
          const heard = await director.measure({ file: path.join(dir, "final.mp4"), speech: narration && path.join(dir, narration), shots: filmShots, cues: timeline, FFMPEG: ctx.FFMPEG });
          measuredFilm = heard;
          const expected = ids.map((_, i) => ({ dialogue: !!(dlg && dlg.lines[i] && dlg.lines[i].length), narration: !!(nar && String(nar.lines[i] || "").trim()) }));
          film = qcreport.filmIssues({ last, m, measured: heard.issues, shots: filmShots, expected, cues: timeline, size: [W, H], duration: planned.total, still });
          // the Zelva rulebook on what was actually joined (camera, transitions, speech): advice, never a failure
          try {
            const rb = rulebook.check(ids.map((_, i) => ({ seconds: Number(meta(i).seconds) || 5, move: meta(i).cam && meta(i).cam.move, speed: meta(i).cam && meta(i).cam.speed, speaking: !!meta(i).speaking, continues: !!meta(i).continues, transition: trans[i] })), { captions: st.captions ? "zelva" : "off", captionTiming: st.captions && st.captions.timing });
            for (const x of rb.findings) if (x.rule !== "captions-estimated") film.push({ area: "continuity", severity: "info", problem: "Rulebook: " + x.problem + " (" + x.fix + ")", part: "transitions", ...(x.shot ? { shot: x.shot } : {}) });
            st.rulebook = rb.summary;
          } catch (e) { console.error("rulebook:", e.message.slice(0, 200)); }
          between = clipcheck.continuity(ids.map((id, i) => ({ id, m: checked[i], scene: Number(meta(i).scene) || 0, continues: !!meta(i).continues })), { cacheDir: QC, stats: cutStats });
          checks.push("Each clip: readable, length, size, frame rate, black, frozen, still or repeated frames, damage, sound (free)",
            "Neighbouring clips: repeated shots, jumps, sharp changes of light or colour, black edges, scene order (free)",
            "The film: black or held sections, loudness peaks, silences, motion in every shot, every planned line heard (free)",
            "Character faces and clothes are only compared by the AI visual review");
        } catch (e) { console.error("quality control:", e.message); st.warnings.push("The quality check could not finish (" + e.message.slice(0, 120) + "). The film itself is fine to watch."); }
      } else checks.push("The other free checks are switched off in Settings");
      const scope = [set.qcAiVisual && "visual", set.qcAiStory && "story"].filter(Boolean).join("+");
      let ai = { state: "off" };
      if (scope) {
        const capped = await spend.capBlock();
        if (b.review === false) ai = { state: "skipped", scope, error: "turned off for this stitch" };
        else if (!getKey() || !filmShots.every((s) => s.prompt)) ai = { state: "unavailable", scope, error: !getKey() ? "no API key" : "the plan was not sent with this film" };
        else if (capped) ai = { state: "skipped", scope, error: capped };
        else {
          step("The Director is reviewing the film");
          const model = set.visionModel;
          // music, effects and the voice finish are not part of the key: remixing the sound pays for no new review
          const key = director.reviewKey({ model, scope, clips: ids.map((_, i) => clipcheck.hashFile(path.join(dir, `raw${i}.mp4`))),
            plan: filmShots.map((s) => [s.prompt, s.from, s.to, s.reaction]), events: storyEvents.map((e) => [e.no, e.event, e.evidence]), asked: storyEvents.length ? 3 : 0, design: storyDesign ? storyDesign.text : "", // 2 = the sceptical wording of the event question; an older answer is not reused for it
            said: timeline.map((c) => [c.shot, c.who, c.kind, c.text]), edit: [trans, texts, b.look, b.aspect] });
          ai = await director.reviewOnce({ cacheDir: QC, key, costOf: () => [...paid].reverse().find((x) => x.kind === "review")?.cost ?? null, run, dir, file: "final.mp4", scope, video: /^google\//.test(model), events: storyEvents, design: storyDesign ? storyDesign.text : "",
            scenes: filmShots.map((s, i) => ({ ...s, cues: timeline.filter((c) => c.shot === i) })), call: (messages) => ask(messages, "Director review", 1500, 0) });
          if (ai.state === "reused") reused.push({ kind: "review", cost: ai.cost });
          if (ai.state === "done" || ai.state === "reused") st.review = { verdict: ai.verdict, summary: ai.summary, scores: ai.scores, issues: ai.issues, method: ai.method, ...(ai.events ? { events: ai.events } : {}), ...(ai.design ? { design: ai.design } : {}) };
          checks.push(ai.state === "reused" ? "AI review: reused from the earlier stitch of the same clips (no new charge)" : ai.state === "done" ? "AI review of the finished film (one paid request)" : "AI review did not run");
        }
      }
      st.qc = qcreport.build({ technical, clips: rows.filter(Boolean), continuity: between, film, ai, checks, cost: qcCost(!!film) });
      // Did the film tell its story? Free, kept apart from the technical score, the AI's opinion and the viewer's ratings.
      // An event counts as shown only when the AI story review (if it ran) or a person says the footage shows it.
      try {
        const input = { beats: storyBeats, shots: ids.map((_, i) => ({ beat: meta(i).beat, also: meta(i).also, continues: !!meta(i).continues, seconds: filmShots[i].length })), motion: measuredFilm ? measuredFilm.motion || [] : [], issues: measuredFilm ? measuredFilm.issues || [] : [], between, verify: { ai: st.review && st.review.events, design: st.review && st.review.design, human: {} }, design: storyDesign };
        st.storyReview = measuredFilm ? storyReview.evaluate(input) : { ...storyReview.evaluate({ ...input, motion: [] }), note: "The free film check was off or did not finish, so movement could not be measured." };
        fs.writeFileSync(path.join(dir, "story-review.json"), JSON.stringify(st.storyReview));
        fs.writeFileSync(path.join(dir, "story-review-input.json"), JSON.stringify(input));
      } catch (e) { console.error("story review:", e.message); }
      try { ctx.intelFilm && ctx.intelFilm({ filmId: "story-" + sid, ids, qc: st.qc, who }); } catch (e) { console.error("intelligence film:", e.message); }
      try { fs.writeFileSync(path.join(dir, "qc.json"), JSON.stringify(st.qc)); } catch {}
      if (xp) try { // contact sheet, phone sheet, shot-by-shot report and the production record (free)
        step("Making the review sheets");
        const sheets = await explainer.sheets(run, dir, production.duration, FONT);
        const report = explainer.report(production, st.qc, st.review, xp, soundDesign);
        const native = [...new Set(nativeFps.filter(Boolean))];
        const delivery = { size: `${W}x${H}`, fps: RATE, nativeFps: native, note: `Delivered at ${W}x${H}, ${RATE} fps. The clips came at ${native.join(" / ") || "an unreported"} fps and were converted${native.some((f) => f < RATE) ? " by repeating frames; no new motion was created" : ""}; push-ins, pans and captions are drawn at ${RATE} fps.` };
        fs.writeFileSync(path.join(dir, "explainer.json"), JSON.stringify(explainer.record(xp, production, { report, delivery, sound: soundDesign })));
        st.explainer = { report, delivery, sheets: sheets.map((f) => `/api/explainer/sheet/${sid}/${f.replace(".jpg", "")}.jpg`), record: `/api/explainer/record/${sid}`, sounds: production.sounds, graphics: production.graphics,
          sound: soundDesign && { label: soundDesign.label, music: soundDesign.music.label, ambience: soundDesign.ambience.kind, levels: soundDesign.levels, leftOut: soundDesign.events.filter((e) => e.type === "sfx" && !e.used).map((e) => ({ t: e.t, fx: e.fx, why: e.why })) } };
      } catch (e) { console.error("explainer review:", e.message); st.warnings.push("The review sheets could not be made (" + e.message.slice(0, 120) + "). The film itself is fine."); }
      // keep only what's needed to replay / re-stitch
      for (const f of fs.readdirSync(dir)) if (/^(n\d+\.mp4|joined\.mp4|captioned\.mp4|txt\d+\.txt|font\.ttf|voice\d+\.m4a|narration\.m4a|sp\d+_\d+\.mp3|spt\d+_\d+\.mp3|hear\d+\.mp3)$/.test(f)) fs.rm(path.join(dir, f), { force: true }, () => {});
      st.status = "completed"; st.step = "Done"; saveStatus(sid, st);
      hist({ status: "completed", duration: Math.round(await mediaDuration(path.join(dir, "final.mp4"))), cost: clipCost || undefined, qc: st.qc });
    } catch (e) { stitchFailed({ sid }, e); }
  }
  ctx.renderSlot.define("stitch", {
    ref: ({ sid }) => "story-" + sid,
    run: (job, o) => space.run(job.who, () => runStitch(job, o)),
    onError: stitchFailed,
    state: ({ sid }) => stitches.get(sid),
    setState: ({ sid }, st) => stitches.set(sid, st),
    // the finished clips come from the shared video cache; the web service fetches them first (prepare), since only
    // it knows where clips from other providers live
    prepare: async ({ b }) => { for (const id of b.ids) await ctx.ensureVideo(id).catch(() => {}); },
    inputs: ({ sid, b }) => [`work/${sid}/`, "data/settings.json", ...b.ids.map((id) => `work/videos/${id}.mp4`)],
    outputs: ({ sid }) => [`work/${sid}/`],
  });

  return { busy, handle: async function handle(req, res, url) {
    let m;
    // ---- plan a script into scenes ----
    if (req.method === "POST" && url.pathname === "/api/plan") {
      const b = await readBody(req);
      if (!b.script || !b.script.trim()) return send(res, 400, { error: "Paste a script first." }), true;
      const H = hing.isHinglish(req), autoLen = b.total === "auto", total = autoLen ? null : Number(b.total) || 30, model = H ? settings.get().directorModel || "google/gemini-3.5-flash" : settings.get().orchestratorModel || settings.get().textModel;
      // the Director's choices: the look (when the request says auto) and the length (auto); a saved influencer as the hero
      const hero = typeof b.influencer_id === "string" && b.influencer_id ? await ctx.influencerProfile(b.influencer_id) : null;
      // "video with sound / speaking characters": the shots carry the voices, so EVERY shot has a character who speaks in it
      const speakAll = b.speak_all === true || /\b(with (sound|voices?|speech|dialogue)|sound(ed)? shots?|shots? (with )?sound|(characters?|people) (should )?(speak|talk)|talking|speaking|dialogue)\b/i.test(String(b.script || "").slice(0, 4000));
      const movingShot = (b.camera === "look" || b.camera === "locked" ? b.camera : settings.get().camera) === "look";
      const revise = b.revise && typeof b.revise === "object" && Array.isArray(b.revise.scenes) ? b.revise : null;
      // the budget the user chose buys this many seconds: the story is adapted to fit them
      const cap = Number(b.max_seconds) > 0 ? Math.max(6, Math.min(180, Math.round(Number(b.max_seconds)))) : null;
      const sys = [
        // what the owner asked for comes first: their events, camera directions, characters and setting are kept (public/film-intent.js)
        filmIntent.RULES + "\nThis request is a " + ({ sequence: "VISUAL SEQUENCE", screenplay: "SCREENPLAY", idea: "LOOSE STORY IDEA" })[filmIntent.kind(b.script)] + ".",
        "You are a feature-film director and cinematographer planning a short film for an AI text-to-video model. Plan it shot by shot so it looks and feels like a real movie, not a slideshow. First work out what the story is really about, who these people are to each other and what each wants (output \"idea\", and \"rl\" for each cast member).",
        "SCENES AND SHOTS: a SCENE is one place and moment (number it sn); a SHOT is one generated clip, and each entry of sc is one shot. A scene usually needs several shots; never turn a paragraph into a single shot by habit. Give every shot its type st: establishing, wide, two, medium, ots, closeup, extreme, pov, tracking, pushin, reaction or insert, chosen for what the moment needs. Keep geography consistent: who stands left and right, which way they face and where things are stay the same from shot to shot within a scene.",
        "BLOCKING: for every shot give a (where each body is and its posture at the start) and z (where they are when the action has finished). A shot that continues (c) starts exactly where the previous one's z left off. The prompt covers: the action step by step, secondary movement, how characters touch or respond to each other and to the place, and the camera.",
        "SHOT LENGTH: give each shot the seconds its own moment needs, a whole number from 4 to 12: a quick reaction or insert 4 or 5; an action that plays out 6 to 8; a long line, a walk, an arrival or a slow emotional beat 8 to 12. Vary them with the pace of the story; never give every shot the same length. Split only when the place, time, speaker or main action really changes. The seconds add up to the total length; never drop part of the script to make it shorter.",
        "STORY PROGRESSION: every scene must move the story forward with a new action or event, and the last scene shows the concluding action (never just a held close-up). Never two similar compositions in a row, no repeated action, at most one close-up in a row. Show a wider shot to establish a place before close-ups there. A new character is introduced clearly on screen (who they are, what they do) before they matter; nobody appears unexplained. Hair, clothing and props stay the same unless the story changes them, and then a scene shows the change (changing clothes, arriving somewhere).",
        "VISUAL THEME: first decide one look for the whole film that fits the story's mood: colour palette (2-3 named colours), lighting (time of day, light sources, contrast), era and texture. Every scene uses it, so the film feels like one piece.",
        "CAST: every person, animal or creature the script names or mentions must be in the bible and must be SHOWN: whenever the narration talks about a character, that scene's prompt puts that character on screen (never only the narrator's words, never a character who is mentioned but never seen). No extra characters beyond the script; props, furniture and plants have no faces or eyes.",
        "EMOTION: this is a story about feelings, so show them: in every scene say the character's exact emotion and how it shows (eyes wide, jaw dropped, trembling hands, a proud smirk, tears welling, a slow turn of the head). At least half of the shots are close-ups or medium close-ups of faces, with a clear change of emotion from one beat to the next. Never a character just standing still with a blank face.",
        "BRAIN ROT: if the Visual style says brain rot or meme, every character of the script (the narrator's family, the investor and so on) becomes a funny fruit, animal or bird character with a big expressive face, keeping the role and age as personality (a small clever banana kid, a grumpy crocodile dad, a posh peacock investor). Keep the same character for the same person in every scene, and still show each named character.",
        "VISUAL NOTES: when the script gives a 'VISUAL:' line or a '(Camera: ...)' note for a beat, that is binding (the note is that beat's camera): one scene per beat (or more), and the scene prompt must show exactly that: the same people with their stated ages (a child looks like a child, never a teenager), the same objects and props (a mug, a tablet, a laptop, a phone) and the same action. Never swap a described person for another character.",
        "BIBLE: write a 'bible' with, for EACH recurring character, one sentence with name, age, build, face, hair and exact clothing with colours (" + APPEAL + "); one sentence for the main setting; and one sentence starting 'Look:' with the visual theme. It is added to every scene so they stay consistent.",
        "SHOTS: plan coverage like a film editor: open with an establishing wide shot, move to medium shots for action, close-ups for emotion and reveals, and insert shots (an object, a hand, a screen) for clues. Vary the shot size from cut to cut; never two identical framings in a row. Compose with intent: rule of thirds, depth (foreground, subject, background), motivated light.",
        "MOTION (the most important rule): every scene is a COMPLETE ACTION, never a pose or a reaction. Bad: 'a man stands in a room and looks around'. Good: 'a man walks into the room, crosses to the table, picks up a glass, studies it, turns to the window and sets the glass down, shifting his weight'. Characters move their whole body from the first frame to the last (walking, turning, reaching, sitting down, standing up, gesturing), and the surroundings keep moving as fits the place (people passing, traffic, wind, flickering light, steam, rain). Write each shot's prompt as a motion script with a start, a main action and an end: START (each body's position and pose at the first frame), MAIN ACTION (concrete verbs with a direction and a path: who reaches where, which hand touches which object, what the object does), REACTION (what the face and body do when it happens) and END (the final pose). Never vague words such as \"moves naturally\", \"looks around\" or \"stands there\"; for example \"Daniel reaches past Maya with his right hand, his sleeve catches the inked block, it tips onto the folded cloth and leaves a smeared mark, he freezes with his hand in the air and Maya leans in to look\". For every important action write the start position of the body, the exact CONTACT POINT (which hand or foot touches which object, which part of the object touches which surface), the object's movement and path, the state of the object afterwards (where it rests, what mark it left) and the character's reaction and end position; contact between hand and object or object and surface must be visible, never skipped. Every body and object that matters moves along a path across the clip, and the camera does one stated thing; never move the camera to hide animation that is static, and keep the camera steady during a contact action. Natural speed and real physics; never only blinking, a small head turn or an idle loop. When the story needs walking, running, dancing, embracing, working or fighting, show that activity happening and finishing, never a still composition. A character talks on screen ONLY in a shot that has a line for them in dl.",
        movingShot ? "CAMERA: give most scenes one smooth, motivated camera move that follows the action (tracking alongside, slow push-in on a realisation, pull-back reveal, gentle orbit, crane up), written in plain words; never two of the same kind in a row, and the background stays physically stable." : "CAMERA: FIXED SHOT. The camera is locked off in every shot: no pan, tilt, zoom, push-in, tracking, orbit or crane, anywhere in the film (this overrides every other camera or coverage advice). Never use st tracking or pushin, and never write a camera move in a prompt: only the people and the surroundings move.",
        "PROMPT CRAFT: each scene prompt is 60 to 95 words and always contains, in this order: 1) the main subject named by their bible look; 2) where they start and in what position; 3) the primary action, step by step, filling the whole clip; 4) secondary movement (hands, hair, clothes, objects they touch); 5) environmental movement around them; 6) the camera (fixed angle, or the one move); 7) where they end up or how the action finishes; 8) continuity (same face, clothes and objects as the bible and the previous scene, steady lighting). Add the emotion shown in face and body, one light source and two or three named colours. Name the characters by their bible look in every prompt, never 'he' or 'the character' alone. No abstract words (epic, amazing), no on-screen text, nothing that needs a cut inside the clip.",
        "SCENE PROMPT: self-contained present-tense sentences describing what HAPPENS through the clip, not just how it looks: shot size and lens feel first (e.g. 'Medium shot, 35mm'), then the eight parts above, then the setting's light and colours and the mood. Keep it positive: say what the viewer sees, not a list of things to avoid. End EVERY scene prompt with the same short style tag taken from the Look sentence (for example '3D animated film, warm golden light'), so no scene drifts to another style.",
        "CONTINUITY: c:1 only when a scene directly continues the previous one in the same place with the same characters and uninterrupted action (it starts from the previous scene's last frame); leave c out for the first scene and any cut to a new place or time. k:1 ONLY for the roughly 30% that matter most visually (hook, reveal, twist, emotional peak); leave k out for the rest.",
        "SCREENPLAY: first understand the story (who, where, what they want, how it ends), then write it as shots. List every character in \"cast\" with gender, age and voice style.",
        ...(speakAll ? ["EVERY SHOT SPEAKS (the user asked for video with sound): in EVERY shot at least one visible character says a short line out loud, put in \"dl\" with the speaker, fitted to the shot (about 2 words a second, so a 4 s shot has 5 to 8 words), in that character's own voice and feeling, matching the action and the story beat (no narrator-only shots, no silent shot, no line that repeats another shot's line). The speaker is on screen with their face visible and speaking while the line is said (a close or medium shot, not their back)."] : []),
        "DIALOGUE (most important): whenever the script has speech, a conversation, or two people meeting where words are expected, the CHARACTERS SPEAK: put each line in \"dl\" with its speaker, keeping the user's own quoted lines word for word and in order; write short natural lines only where the script implies them. NEVER turn a character's words into narration and never narrate a conversation. Exactly one speaking character per shot (the reply is the next shot: shot / reverse shot, over-the-shoulder), and when the story has more than one person a speaking shot shows ONLY the speaker's face (st closeup, or ots with the listener seen from behind), with e, f and b describing how it is performed and rx saying what the listener does; lines must fit the shot (about 2.3 words per second). Cover a conversation like a film: first an establishing or two shot, then speaker shots from alternating angles, a reaction shot where a line lands, and a closing shot of both. Reverse angles do not use c.",
        "CUTS: every cut has a reason. Cut on action (the next shot starts in the pose and place the last one ended in: its a repeats the previous z), match cut (the same object or shape in the same part of the frame), reaction cut (to the face that feels what just happened), establishing shot when the place changes, and a stated time cue (\"later that evening\") when time passes. Never an unexplained jump: nobody and nothing appears in a new position without a shown movement. Between shots of one scene, plan the end of one shot and the start of the next together.",
        "COVERAGE: choose each shot for its purpose: establishing first, medium for action, over-the-shoulder and close-ups for replies and emotion, tracking for travel, push-in for a realisation, point-of-view for discovery; never the same framing twice in a row.",
        "SHOT BUDGET: every shot is paid for and lasts at least 4 s. When the request says COVERAGE: budget (it overrides the coverage advice above), use as few shots as tell the story well, one shot for each story beat, usually one per 4 to 6 seconds of the total: the opening shot, the speaking shots (consecutive lines of one speaker share a shot), and the shots that SHOW the incident, the discovery and the payoff. Never merge those away to save a shot, and never drop a beat the story's cause-and-effect chain needs: if the length asked is too short for every essential beat, still write them all (the server will report the conflict and suggest a longer film) and merge only beats marked cm. COVERAGE: cinematic allows more angles.",
        "NARRATION is a choice, not a habit. First decide \"vo\" for the whole film from the kind of story: \"none\" (acted stories, where people talk or the action, faces and sound tell it: drama, comedy, romance, horror, action, mood pieces, product shots); \"pov\" (a POV or first-person story: the hero's own short thoughts, in the first person, only on the shots that need them); \"narrator\" (the script is written to be told or asks for voiceover: storytime, documentary, history, explainer, a fable). A script told in the first person (I, my, we outside the quotes) is ALWAYS \"pov\" or \"narrator\", even when its beats could be acted: its own sentences are the voiceover, kept in the user's words and laid over the shots in order. With \"none\" no shot has \"v\". With \"pov\" or \"narrator\", leave \"v\" off the shots that play better without words. At most 2.3 words per second of the shot.",
        "NARRATIVE BEATS (do this first, in \"bt\"): for a visual sequence or a screenplay the beats are the owner's own moments in their order (a hook, goal and incident only shape them, never add events); before any shot, write the story as beats, each a real event the audience can SEE and HEAR. A complete story has: a hook (an intriguing opening moment), the situation (who, where, what they are making or doing), a goal (what the character wants and why), an incident (something goes wrong, is found or changes), a discovery or turn (how they understand it, what it means), what they do with it (the consequence), and a payoff that resolves the opening premise. Every beat says the visible event, the character's motivation, their physical action, the prop that matters, what the audience learns, how feelings change, how it follows the previous beat and what it sets up. Every object whose look or condition changes in the story (blank cloth to printed cloth, a clean shirt to a stained one, a closed box to an open one) MUST be listed in that beat's \"ch\" with its exact before and after, and the beat shows how the change happens (the cause, then the result) before any later shot shows it changed. Write the beats the STORY needs, whatever length was asked: ONE visible event per beat (never put two events that happen one after the other in one beat: making a thing and then presenting it are two beats; the accident, seeing what it looks like, deciding to use it, trying it, doing it again and showing the result are separate beats), and include every step of the cause and effect even if that makes more beats than the length can hold, because the server then reports the conflict honestly. The hook is the story's own first event, never a preview of a later one. A flash-forward is allowed ONLY when the beat has \"fb\" 1, shows a recognisable preview of the final design (the same one described in \"ds\"), is marked on screen (a title such as \"Later that week\", a caption, or a clear transition) and the very next shot returns to the earlier moment with a stated cue (\"Earlier that day\", a fade) and a visible change of place or time; otherwise open chronologically with the workshop, the characters and what they are making, and never show the finished product before the beats that produce it. The accident (incident) beat carries \"cs\", 3 to 6 short physical steps in order, each the direct cause of the next, every one visible (for example: Daniel walks toward the table carrying the cloth; his foot catches the stool; the stool tips and he grabs the table edge; the inked block slides off its tray; the block lands face-down on the cloth and presses ink into the fabric; he lifts it away and a blue mark is left; Maya turns and looks at the mark). Never imply the accident by a fall or a change of pose; if the steps do not fit one shot of at least 6 s, give the cause and the contact/result to two shots. Keep the accidental discovery apart from the deliberate making: the unexpected mark appears, the characters inspect it (a discovery beat), react, DECIDE to reproduce it (a turn beat), print a test (experiment), then print several (production), and only then the finished collection (payoff). Describe the printed design only in the words of \"ds\" (shape, colour, orientation, size, position on the fabric, distinctive details) in every shot that shows it: the accidental stain, the test print, the production shirts and the payoff must all be that same design, and the stain stage (a messy mark) is shown before any clean version. The payoff beat shows the completed collection, the characters displaying the shirts, the crowd noticing, a clear final composition and why the discovery mattered, and needs at least 6 s. Write the beats as a CAUSAL CHAIN: each beat's \"dp\" lists the earlier beats that must already have been shown for it to happen (a finished product depends on its production, production on the discovery and on trying it out, the discovery on the accident), and nothing that depends on an event may be shown before that event, unless \"fb\" 1 marks a deliberate flashback or flash-forward. Never show the RESULT of a change (the stained cloth, the finished shirt, the opened box) before the beat that causes it. Give every beat \"vi\", the visual evidence the camera must show so the audience sees it happen (not that a character says or implies it). Never drop an essential beat to save a shot: write every beat the chain needs, one shot for each (a shot is at least 4 s), and merge two beats into one shot (\"bs\") only when both are marked \"cm\" 1 and the shot is long enough to show both actions one after the other; the server reports it when the length asked cannot hold the story, so do NOT delete the discovery, the working-it-out or the payoff to make the film fit. The FINAL shot must show the payoff's \"vi\" itself (the finished work presented, the reaction seen), never characters walking away or a vague closing mood. Every shot (\"b\") tells one beat and must add NEW information: never two shots showing the same event; a close-up reveals one meaningful detail, a wide shot shows where things are or how people interact, a reaction shot shows a reaction. The shots that show the incident, the discovery and the payoff are key shots (k 1). Use only events the script establishes: if the title promises something (an accident, a secret) show it from the script's own words and never invent a different incident; the ending must resolve the opening premise.",
        "STORY LOGIC: before writing shots, know each character's motivation, the conflict, how the story opens, its climax and its ending. Events happen in order: nobody reacts to something that has not happened yet, an object is shown being taken before it is used, and every important action has a setup, the act itself and its visible consequence. Do not change the story the user gave.",
        orch.brief({ effects: EFFECTS, moods: MOODS.filter((m) => m !== "suspense"), ambiences: AMBIENCES }),
        ...(H ? [hing.RULE + " In the JSON, each scene's \"v\" (narration) is the Hinglish part; \"title\", \"bible\", every \"h\" and every scene \"p\" (what the video model reads) stay plain English, and nobody speaks on screen."] : []),
        // (the camera rule above follows the Fixed shot / Moving shot choice)
        ctx.themes.lookRule(),
        "TOTAL LENGTH: when the request says TOTAL LENGTH: auto, work out the real running time this script needs from its actions and spoken words: any whole number of seconds that fits (such as 23, 38, 52 or 71), never rounded to a standard 15, 30, 45 or 60. Do not pad a short idea and do not rush a long one. Output it as \"len\" and make the shots add up to it. Otherwise \"len\" is the given total.",
        "NARRATION FITS ITS SHOT: the narration \"v\" of a shot is spoken inside that shot, so it must take less time than the shot: at most 2.3 words for every second of the shot's s, minus 1 second (a 5 s shot carries at most 9 words, never more). Narration never describes what the picture already shows: it adds what the picture cannot (why, what it means, what is coming). If a moment needs more words, give it a longer shot or move the idea to another shot; never leave narration longer than its shot.",
        "NARRATOR: output \"narrator\": \"female\" or \"male\" ONLY when the script itself identifies who is telling the story (for example 'I am a mother...', 'the narrator, an old man'); the gender of characters in the story does not count. Otherwise \"neutral\".",
        "MAIN CHARACTER: when the request names a MAIN CHARACTER, that person IS the story's protagonist: cast them as the script's hero and use their name for the hero, describe them in the bible with the words given: keep who they are (age, gender, face shape, hair, skin tone, build and the colours they wear) but draw them in the film's visual style, so in an illustrated or animated look they are an illustrated character that is clearly them, never a photograph pasted into a drawing. Put them in the story as its hero, in most scenes, under their own name.",
        "REVISE: when the request gives a CURRENT PLAN and a CHANGE, return the whole plan again in the same format, keeping the story, characters, bible, titles, narration and wording wherever they still fit, and changing only what the change needs: for a new length add, merge or drop scenes and adjust seconds and narration to the new total; for a new look rewrite the visual words (medium, light, colours, texture, style tag) and the bible's Look sentence, keeping every action and character.",
        ...(isFolk(b, settings.get().themeId) ? [folktale.PLAN_RULES] : []),
        "Reply with ONLY valid JSON, no markdown: " + orch.SHAPE,
      ].join("\n");
      const r = await orFetch(`${API}/chat/completions`, {
        method: "POST", headers: orHeaders(),
        body: JSON.stringify({ model, max_tokens: 9000, reasoning: { effort: H ? "low" : "none" }, response_format: { type: "json_object" },
          // this video's numbers come after the fixed instructions, so those can be cached between plans
          messages: [{ role: "system", content: sys }, { role: "user", content: `TOTAL LENGTH: ${autoLen ? "auto" : total + " seconds"}. Aspect ratio ${b.aspect || "9:16"}. COVERAGE: ${b.coverage === "cinematic" ? "cinematic" : "budget"}.` +
            (b.look === "auto" || !b.style ? " LOOK: auto." : " Visual style: " + b.style) +
            (hero ? `\nMAIN CHARACTER: ${hero.name}, who they are: ${hero.desc || "the person in their saved picture"} (keep this person recognisable but draw them in the film's visual style)` : typeof b.character === "string" && b.character.trim() ? `\nMain character from the Look bar: ${b.character.trim().slice(0, 1200)}` : "") +
            (revise ? `\nCURRENT PLAN: ${JSON.stringify({ title: revise.title || "", bible: revise.bible || "", ...(Array.isArray(revise.beats) && revise.beats.length ? { bt: revise.beats.slice(0, 24).map((x) => ({ pu: x.purpose, ev: x.event, mo: x.why, ac: x.action, ob: x.object, in: x.info, em: x.feeling, fr: x.after, nx: x.sets, ch: (x.changes || []).map((c) => ({ it: c.item, b: c.before, a: c.after })) })) } : {}), sc: revise.scenes.slice(0, 40).map((x) => ({ ...(x.beat ? { b: x.beat } : {}), sn: x.scene, st: x.shot, a: x.from || undefined, z: x.to || undefined, rx: x.reaction || undefined, dl: x.lines && x.lines.length ? x.lines.map((l) => ({ w: l.who, t: l.text, e: l.feel, f: l.face, b: l.body })) : undefined, h: x.title, p: x.prompt, s: x.seconds, v: x.narration, ...(x.key ? { k: 1 } : {}), ...(x.continues ? { c: 1 } : {}), ...(x.transition && x.transition !== "cut" ? { tr: x.transition } : {}), ...(x.text ? { ts: x.textStyle, tx: x.text } : {}), ...(x.sfx && x.sfx.length ? { fx: x.sfx.map((e) => e.fx + (e.at && e.at !== "cut" ? "@" + e.at : "")) } : {}) })) }).slice(0, 16000)}\nCHANGE: ${String(revise.change || "").slice(0, 300)}` : "") +
            (!autoLen && !cap ? `\nFIT THE LENGTH: the finished video is exactly ${total} seconds and must look as good as possible. If the script holds more story than ${total} seconds can carry well, REWRITE the story to ${total} seconds like a good editor instead of cramming it: keep the hook, the one conflict and a clear ending, merge or drop the weakest beats, use fewer and better shots (quality over quantity), and cut narration to what each shot can say. Quoted dialogue stays word for word only if it fits; otherwise keep the strongest lines. The shots must add up to ${total}, and the story must still feel complete, never cut off.` : "") +
            (cap ? `\nBUDGET LIMIT: the user's budget pays for at most ${cap} seconds of video (this overrides the total length and never dropping parts of the script). Adapt the story to it like a good editor: keep the hook, the conflict and a clear ending, merge or drop the weakest beats, use fewer shots, and tighten narration and any lines the script does not quote. It must still feel complete, not cut off.` : "") +
            "\n\nSCRIPT:\n" + b.script.trim() }] }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return send(res, r.status, { error: j.error?.message || "Planning failed" }), true;
      spend.log("Orchestrator", j.usage?.cost, model);
      const txt = j.choices?.[0]?.message?.content || "";
      try {
        const plan = orch.expand((H ? hing.scrubDeep : (x) => x)(JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1))));
        if (!Array.isArray(plan.scenes) || !plan.scenes.length) throw new Error("no scenes");
        // only sounds, transitions and text this server can make
        orch.validate(plan, { effects: EFFECTS, moods: MOODS.filter((m) => m !== "suspense"), ambiences: AMBIENCES });
        plan.sound.music = orch.score(plan, b.script, MOODS.filter((m) => m !== "suspense")); // every film gets music that fits, unless the script says no
        if (H) delete plan.voiceover; // Hinglish speech is carried by the narration
        screenplay.normalize(plan);
        // every quoted line is spoken, unless the change being made asks to take dialogue out
        if (!(revise && /\b(remove|cut|drop|delete|without|no)\b[^.;]*\b(lines?|dialogue|talking|speech)\b/i.test(String(b.change || "")))) screenplay.keepLines(plan, b.script);
        screenplay.enforceDialogue(plan, b.script);
        shots.direct(plan); // scenes into shots: coverage for conversations, room for every line, varied framing
        if (!movingShot) for (const s of plan.scenes) { const x = shots.still(s, s.prompt); s.shot = x.shot.shot; s.prompt = x.prompt; }
        plan.idea = String(plan.idea || "").slice(0, 300);
        // the story's beats, and the questions its structure raises (free; nothing is rewritten)
        plan.beats = narrative.beats(plan.beats); plan.design = narrative.design(plan.design);
        for (const s of plan.scenes) if (!(Number(s.beat) >= 1 && Number(s.beat) <= plan.beats.length)) delete s.beat;
        for (const s of plan.scenes) if (Array.isArray(s.also)) { s.also = [...new Set(s.also.map(Number))].filter((n) => n >= 1 && n <= plan.beats.length && n !== Number(s.beat)); if (!s.also.length || !s.beat) delete s.also; }
        plan.narrator = orch.narratorGender(plan.narrator);
        plan.narratorVoice = orch.voiceFor(plan.narrator, String(b.tts_model || ""));
        plan.voices = screenplay.castVoices(plan.characters, String(b.tts_model || ""), { narratorVoice: plan.narratorVoice || String(b.tts_voice || "") });
        plan.look = typeof plan.look === "string" && ctx.themes.get(plan.look) ? ctx.themes.get(plan.look).id : null;
        shots.fitLength(plan, cap || total, cap ? false : autoLen, { budget: !!cap || b.coverage !== "cinematic" });
        if (isFolk(b, settings.get().themeId)) folktale.fitSeconds(plan); // each scene as long as its 2-second shots, never over 10
        // can the length asked hold every essential event? Said plainly; nothing is silently removed, and the price is shown before anything is paid
        const asked = cap || (autoLen ? null : total);
        try { const c = narrative.capacity(plan, asked || plan.len); if (c) { plan.capacity = c; if (!c.ok) (plan.notes || (plan.notes = [])).push(c.message); } } catch (e) { console.error("capacity:", e.message); }
        // the director's pre-production check, before the owner approves the plan: every shot's spec (purpose, camera, lens, start and end,
        // what QC must see) and what is missing from the coverage. Free, nothing is rewritten; real faults are said in the plan's notes.
        try { const dr = filmDirection.check(plan); plan.direction = { specs: dr.specs, notes: filmDirection.notes(dr) }; const faults = dr.problems.filter((x) => ["costume", "direction"].includes(x.kind)).slice(0, 2).map((x) => x.note); if (faults.length) (plan.notes || (plan.notes = [])).push(...faults); } catch (e) { console.error("film direction:", e.message); }
        if (cap) plan.len = plan.scenes.reduce((a, s) => a + (Number(s.seconds) || 0), 0); // what the shots really add up to
        // the scene graph and the story-logic questions: worked out here from the plan itself, no AI call
        try { plan.sceneGraph = continuity.sceneGraph(plan); plan.storyChecks = [...narrative.review(plan, { script: b.script, speakAll }), ...continuity.check(plan)]; plan.states = storyState.track(plan).map((x) => x.note); } catch (e) { console.error("scene graph:", e.message); }
        return send(res, 200, { ...plan, orchestrator: model, mainCharacter: hero }), true;
      } catch {
        return send(res, 502, { error: "Planner returned invalid JSON. Try again." }), true;
      }
    }

    // ---- scene breakdown and story checks of the shots as they are now (free) ----
    if (req.method === "POST" && url.pathname === "/api/scene-graph") {
      const b = await readBody(req, 1e6);
      if (!Array.isArray(b.scenes)) return send(res, 400, { error: "No scenes." }), true;
      const plan = { title: String(b.title || "").slice(0, 120), beats: narrative.beats(b.beats), design: narrative.design(b.design), bible: String(b.bible || "").slice(0, 4000), characters: (Array.isArray(b.characters) ? b.characters : []).slice(0, 20).filter((c) => c && c.name).map((c) => ({ name: String(c.name).slice(0, 40) })),
        scenes: b.scenes.slice(0, 40).map((s) => ({ beat: Number(s.beat) || undefined, also: Array.isArray(s.also) ? s.also.map(Number).filter((n) => n >= 1).slice(0, 4) : undefined, title: String(s.title || "").slice(0, 80), prompt: String(s.prompt || "").slice(0, 1400), seconds: Number(s.seconds) || 5, scene: Number(s.scene) || undefined, shot: String(s.shot || ""),
          from: String(s.from || "").slice(0, 200), to: String(s.to || "").slice(0, 200), energy: s.energy, continues: !!s.continues, transition: String(s.transition || "cut"), narration: String(s.narration || "").slice(0, 600), lines: (Array.isArray(s.lines) ? s.lines : []).slice(0, 4).map((l) => ({ who: String(l.who || "").slice(0, 40), text: String(l.text || "").slice(0, 300), feel: String(l.feel || "").slice(0, 60) })) })) };
      return send(res, 200, { graph: continuity.sceneGraph(plan), checks: [...narrative.review(plan), ...continuity.check(plan)], states: storyState.track(plan).map((x) => x.note), capacity: narrative.capacity(plan, Number(b.length) || undefined) }), true;
    }

    // ---- Core's word between two steps of a film: it reads what was just made and tells the next step what to do better ----
    if (req.method === "POST" && url.pathname === "/api/core/advise") {
      const b = await readBody(req);
      const stage = b.stage === "pictures" ? "pictures" : "character";
      const list = (Array.isArray(b.scenes) ? b.scenes : []).slice(0, 40).map((s, i) => `${i + 1}. ${String(s || "").slice(0, 500)}`);
      if (!list.length) return send(res, 400, { error: "No scenes to look at." }), true;
      const next = stage === "character" ? "The character sheet is drawn. Next, one still picture is drawn per scene. Advise on framing, light, place and how the characters stay the same." : "The scene pictures are drawn. Next, each picture is animated into a video clip. Advise on the movement: what moves, how fast, what the camera does, how one shot leads into the next.";
      try {
        const model = settings.get().textModel;
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, max_tokens: 1500, reasoning: { effort: "low" }, response_format: { type: "json_object" },
          messages: [{ role: "system", content: 'You are Nova, the director who checks an AI film between its production steps. Give only advice that visibly improves the result. Never change the story, the look, the characters or what is said. Reply with JSON only: {"say":"one short plain sentence to the user about what you will improve","notes":[{"scene":1,"add":"at most 25 words added to that scene\'s prompt"}]}. Skip scenes that are already good.' },
            { role: "user", content: `${next}\nCharacters and setting: ${String(b.bible || "").slice(0, 1500)}\nScenes:\n${list.join("\n")}` }] }), signal: AbortSignal.timeout(45000) }, { retries: 1 });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error?.message || "Nova failed " + r.status);
        spend.log("Nova advice", j.usage?.cost, model);
        const o = JSON.parse((j.choices?.[0]?.message?.content || "").replace(/^[^{]*|[^}]*$/g, ""));
        const notes = (Array.isArray(o.notes) ? o.notes : []).map((n) => ({ scene: Number(n.scene), add: String(n.add || "").replace(/\s+/g, " ").trim().slice(0, 220) })).filter((n) => Number.isInteger(n.scene) && n.scene >= 1 && n.scene <= list.length && n.add);
        return send(res, 200, { say: String(o.say || "").slice(0, 240), notes }), true;
      } catch (e) { return send(res, 502, { error: e.message }), true; }
    }

    // ---- character lock 1/2: one reference sheet of the whole cast (optionally built on saved influencers) ----
    if (req.method === "POST" && url.pathname === "/api/cast") {
      const b = await readBody(req);
      const bible = String(b.bible || "").trim().slice(0, 2500);
      if (!bible) return send(res, 400, { error: "The character bible is empty." }), true;
      const model = settings.get().imageModel;
      // refine: the current sheet is the reference and only what was asked changes
      if (b.refine) {
        const base = castFile(b.refine), changes = String(b.changes || "").trim().slice(0, 600);
        if (!base) return send(res, 400, { error: "That character sheet is no longer on the server. Draw it again." }), true;
        if (!changes) return send(res, 400, { error: "Write what you want changed." }), true;
        const rp = `Image 1 is the current character reference sheet. Make a new version of the SAME sheet with only this change: ${changes}. ` +
          "Keep everything not named exactly as in the image: the same people, faces, age, hair, body shape, skin tone, clothing and colours, the same layout (side by side, full body, front view, plain light-grey background). " +
          `Characters and setting for reference: ${bible}` + (b.style ? ` Visual style: ${String(b.style).slice(0, 300)}` : "") + imageCraft(b.style) + " No text or labels.";
        try {
          const { d, cost } = await imageCall({ model, prompt: rp, n: 1, aspect_ratio: "16:9", input_references: [{ type: "image_url", image_url: { url: dataUrl(base) } }] }, "Character sheet change");
          const id = crypto.randomBytes(8).toString("hex"), ext = /jpe?g/.test(d.media_type || "") ? "jpg" : /webp/.test(d.media_type || "") ? "webp" : "png";
          fs.writeFileSync(path.join(CAST, `${id}.${ext}`), Buffer.from(d.b64_json, "base64"));
          spend.log("Story", cost, model);
          return send(res, 200, { id, url: `/api/cast/${id}`, cost }), true;
        } catch (e) { return send(res, e.status || 502, { error: "Redraw failed: " + e.message }), true; }
      }
      const refs = (Array.isArray(b.influencer_ids) ? b.influencer_ids : []).slice(0, 3).map((id) => /^[\w-]+$/.test(id) && ctx.imgFile(id)).filter(Boolean);
      const prompt = "Character reference sheet for an animated or filmed story. Show every character described below standing side by side, full body, front view, neutral pose, evenly lit, on a plain light-grey studio background, " +
        "so their faces, hair, body shape and exact clothing colors are clearly visible. No text, no labels, no panels or borders. " +
        (refs.length ? `Image${refs.length > 1 ? "s 1-" + refs.length : " 1"} show${refs.length > 1 ? "" : "s"} real reference photo(s) of the main character(s). Redraw each of them in the visual style given below, not as a photograph: keep them clearly recognisable (face shape, hair, skin tone, age, build, signature clothing colours) and let the style decide how they are drawn. If the style is photographic or live-action, keep them photographic. ` : "") +
        "Only characters have faces and eyes; props and furniture are plain. " + `Characters and setting: ${bible}` + (b.style ? ` Visual style: ${String(b.style).slice(0, 300)}` : "") + imageCraft(b.style);
      try {
        const { d, cost } = await imageCall({ model, prompt, n: 1, aspect_ratio: "16:9", ...(refs.length ? { input_references: refs.map((f) => ({ type: "image_url", image_url: { url: dataUrl(f) } })) } : {}) }, "Character sheet");
        const id = crypto.randomBytes(8).toString("hex"), ext = /jpe?g/.test(d.media_type || "") ? "jpg" : /webp/.test(d.media_type || "") ? "webp" : "png";
        fs.writeFileSync(path.join(CAST, `${id}.${ext}`), Buffer.from(d.b64_json, "base64"));
        spend.log("Story", cost, model);
        return send(res, 200, { id, url: `/api/cast/${id}`, cost }), true;
      } catch (e) { return send(res, e.status || 502, { error: "Cast sheet failed: " + e.message }), true; }
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/cast\/([a-f0-9]{16})$/))) {
      const f = castFile(m[1]);
      if (!f) { res.writeHead(404); return res.end("Not found"), true; }
      res.writeHead(200, { "Content-Type": "image/" + path.extname(f).slice(1).replace("jpg", "jpeg"), "Cache-Control": "private, max-age=604800" });
      return fs.createReadStream(f).pipe(res), true;
    }
    // ---- character lock 2/2: a first frame for one scene, drawn from the cast sheet ----
    if (req.method === "POST" && url.pathname === "/api/keyframe") {
      const b = await readBody(req);
      const f = castFile(b.cast);
      if (!f) return send(res, 400, { error: "Make the cast sheet first." }), true;
      const p = String(b.prompt || "").trim().slice(0, 1500);
      if (!p) return send(res, 400, { error: "Scene prompt is empty." }), true;
      const ar = ["9:16", "16:9", "1:1"].includes(b.aspect_ratio) ? b.aspect_ratio : "9:16";
      const model = settings.get().imageModel;
      const prompt = `Image 1 is the character reference sheet. Create the opening frame of this scene: ${p} ` +
        "Every character must look exactly like on the sheet: same face, hair, skin tone, body shape and the same clothes and colors. " +
        `One single full-frame cinematic film still composed for ${ar}, characters at natural size in the scene (not a lineup), no text, no panels, no borders.` +
        " Only characters have faces and eyes; props and furniture are plain." + (b.style ? ` Visual style: ${String(b.style).slice(0, 300)}` : "") + imageCraft(b.style);
      try {
        const { d, cost } = await imageCall({ model, prompt, n: 1, aspect_ratio: ar, input_references: [{ type: "image_url", image_url: { url: dataUrl(f) } }] }, "Scene frame");
        spend.log("Story", cost, model);
        return send(res, 200, { image: `data:${d.media_type || "image/png"};base64,${d.b64_json}`, cost }), true;
      } catch (e) { return send(res, e.status || 502, { error: "Scene frame failed: " + e.message }), true; }
    }

    // ---- storyboard: one still per scene, drawn in the theme (and from the character sheet / saved character),
    //      approved or swapped before any video is paid for; the video then starts from it ----
    if (req.method === "POST" && url.pathname === "/api/still") {
      const b = await readBody(req);
      const p = String(b.prompt || "").trim().slice(0, 1500);
      if (!p) return send(res, 400, { error: "Scene prompt is empty." }), true;
      const ar = ["9:16", "16:9", "1:1"].includes(b.aspect_ratio) ? b.aspect_ratio : "9:16";
      const st = settings.get(), model = st.imageModel;
      const theme = b.no_theme ? null : ctx.themes.get(typeof b.theme_id === "string" ? b.theme_id : st.themeId);
      const infId = /^[\w-]+$/.test(b.influencer_id || "") ? b.influencer_id : null;
      const inf = infId && ctx.readInf().find((x) => x.id === infId);
      const refs = [], said = [];
      const cast = castFile(b.cast);
      // the picture that first shows the printed design: later pictures copy it instead of drawing a new pattern
      const dref = /^s[a-f0-9]{16}$/.test(b.design_ref || "") && ctx.stillFile(b.design_ref);
      if (cast) { refs.push(dataUrl(cast)); said.push(`Image ${refs.length} is the character reference sheet: every character looks exactly like on it (face, hair, body, clothes, colours).`); }
      if (dref) { refs.push(dataUrl(dref)); said.push(`Image ${refs.length} shows the printed design of this story${b.design ? ` (${String(b.design).slice(0, 300)})` : ""}: every print, graphic or mark on the clothes or cloth in the new picture must be this exact design, copied as it is (same shape, colour, orientation and details), never a different or simplified pattern.`); }
      const infImg = inf && ctx.imgFile(inf.id);
      if (infImg && !cast) { refs.push(dataUrl(infImg)); said.push(`Image ${refs.length} is the main character: keep the same face, hair and look.`); }
      const prompt = `${said.join(" ")} Create the opening frame of this scene as one single full-frame film still composed for ${ar}: ${p}` +
        (inf && inf.desc ? ` Main character, exactly: ${inf.desc}.` : "") + ctx.themeText(theme, (inf && inf.desc) || (b.no_theme ? "" : st.character)) +
        (b.style ? ` Visual style: ${String(b.style).slice(0, 300)}` : "") + " Characters at natural size in the scene, no text, no panels, no borders." + imageCraft(b.style || (theme && theme.style));
      try {
        const { d, cost } = await imageCall({ model, prompt, n: 1, aspect_ratio: ar, ...(refs.length ? { input_references: refs.map((u) => ({ type: "image_url", image_url: { url: u } })) } : {}) }, "Storyboard");
        const id = "s" + crypto.randomBytes(8).toString("hex"), ext = /jpe?g/.test(d.media_type || "") ? "jpg" : /webp/.test(d.media_type || "") ? "webp" : "png";
        fs.writeFileSync(path.join(ctx.STILLS, `${id}.${ext}`), Buffer.from(d.b64_json, "base64"));
        spend.log("Storyboard", cost, model);
        return send(res, 200, { id, url: `/api/still/${id}`, cost }), true;
      } catch (e) { return send(res, e.status || 502, { error: "Storyboard picture failed: " + e.message }), true; }
    }
    // swap a scene's picture for your own (an AI-made image; photos of real people get blocked by the video models)
    if (req.method === "POST" && url.pathname === "/api/stills/upload") {
      const b = await readBody(req, 12e6);
      const mm = String(b.image || "").match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!mm) return send(res, 400, { error: "Use a JPG, PNG or WEBP picture." }), true;
      const id = "s" + crypto.randomBytes(8).toString("hex");
      fs.writeFileSync(path.join(ctx.STILLS, `${id}.${mm[1] === "jpeg" ? "jpg" : mm[1]}`), Buffer.from(mm[2], "base64"));
      return send(res, 200, { id, url: `/api/still/${id}` }), true;
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/still\/(s[a-f0-9]{16})$/))) {
      const f = ctx.stillFile(m[1]);
      if (!f) { res.writeHead(404); return res.end("Not found"), true; }
      res.writeHead(200, { "Content-Type": "image/" + path.extname(f).slice(1).replace("jpg", "jpeg"), "Cache-Control": "private, max-age=604800" });
      return fs.createReadStream(f).pipe(res), true;
    }

    // ---- what each video model can do for dialogue, and where that is known from ----
    if (req.method === "GET" && url.pathname === "/api/capabilities") {
      const observed = capability.read(DATA), catalog = await ctx.liveModels();
      return send(res, 200, { models: Object.fromEntries(Object.values(catalog).filter((x) => !x.hidden).map((x) => [x.id, capability.describe(x, observed)])), needed: capability.NEED_TRIES, shotTypes: shots.SHOT_TYPES }), true;
    }

    // ---- voice preview ----
    if (req.method === "POST" && url.pathname === "/api/tts") {
      const b = await readBody(req);
      if (!b.text || !b.model) return send(res, 400, { error: "text and model required" }), true;
      try {
        const buf = await tts({ model: b.model, voice: b.voice, text: String(b.text).slice(0, 600), instructions: b.instructions, lang: hing.isHinglish(req) ? "hinglish" : undefined });
        res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": buf.length });
        return res.end(buf), true;
      } catch (e) { return send(res, 502, { error: e.message }), true; }
    }

    // ---- stitch: download finished clips, voice them, normalise, join, optional glitch look ----
    if (req.method === "POST" && url.pathname === "/api/stitch") {
      const b = await readBody(req);
      const ids = Array.isArray(b.ids) ? b.ids : [];
      if (!ids.length || !ids.every((i) => /^[\w-]+$/.test(i))) return send(res, 400, { error: "Bad job ids." }), true;
      const sid = crypto.randomBytes(6).toString("hex");
      const q = renderSlot.stats ? renderSlot.stats() : null, ahead = q ? q.waiting + (q.active >= q.slots ? 1 : 0) : 0;
      const st = { status: "running", step: ahead ? `Waiting for ${ahead} other video${ahead > 1 ? "s" : ""} to finish rendering…` : "Starting…", warnings: [], createdAt: Date.now() };
      const lang = hing.isHinglish(req) ? "hinglish" : undefined;
      const dir = path.join(WORK, sid);
      fs.mkdirSync(dir, { recursive: true });
      stitches.set(sid, st);
      const hist = (rec) => { try { ctx.history && ctx.history.put("story-" + sid, { kind: "story", url: `/api/final/${sid}`, thumb: `/api/final/${sid}/thumb.jpg`, ...rec }); } catch {} };
      hist({ status: "running", title: String(b.title || "Story").slice(0, 140), duration: undefined, retry: { endpoint: "/api/stitch", body: { ...b } } });
      const step = (s) => { st.step = s; saveStatus(sid, st); };
      step(st.step);
      const clipCost = ids.reduce((a, i) => a + (ctx.history?.get(i)?.cost || 0), 0); // the clips' own cost, for History
      renderSlot.submit("stitch", { sid, b, lang, clipCost, who: space.current() }).finally(() => setTimeout(() => stitches.delete(sid), 3600000).unref());
      return send(res, 202, { id: sid }), true;
    }
    // a person's own check of the footage: "seen" / "not shown" per story event. Free; re-reads the saved inputs, nothing is remade.
    if (req.method === "POST" && (m = url.pathname.match(/^\/api\/story-review\/([a-f0-9]{12})$/))) {
      const b = await readBody(req), dir = path.join(WORK, m[1]);
      let input; try { input = JSON.parse(fs.readFileSync(path.join(dir, "story-review-input.json"), "utf8")); } catch { return send(res, 404, { error: "This film has no story check saved." }), true; }
      const human = { ...((input.verify && input.verify.human) || {}) };
      for (const [k, v] of Object.entries(b.human || {})) if (/^\d{1,2}$/.test(k)) { if (v === "yes" || v === "no") human[k] = v; else delete human[k]; }
      input.verify = { ...input.verify, human };
      if (b.design === "yes" || b.design === "no" || b.design === "partly") input.verify.designHuman = b.design; else if (b.design === null) delete input.verify.designHuman;
      const out = storyReview.evaluate(input);
      try { fs.writeFileSync(path.join(dir, "story-review-input.json"), JSON.stringify(input)); fs.writeFileSync(path.join(dir, "story-review.json"), JSON.stringify(out)); const st = readStatus(m[1]); if (st) { st.storyReview = out; saveStatus(m[1], st); } } catch {}
      return send(res, 200, out), true;
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/stitch\/([a-f0-9]{12})$/))) {
      const st = readStatus(m[1]);
      // "running" on disk but not in memory: the server restarted mid-stitch, so it will never finish on its own
      if (st && st.status === "running" && !stitches.has(m[1]) && !renderSlot.durable) return send(res, 200, { ...st, status: "interrupted", step: "The server restarted", url: null }), true;
      return (st ? send(res, 200, { ...st, url: st.status === "completed" ? `/api/final/${m[1]}` : null }) : send(res, 404, { error: "Unknown stitch" })), true;
    }
    if ((req.method === "GET" || req.method === "HEAD") && (m = url.pathname.match(/^\/api\/final\/(\w+)$/))) {
      return serveMp4(req, res, path.join(WORK, m[1], "final.mp4"), url.searchParams.has("download") ? "story.mp4" : false), true;
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/final\/(\w+)\/thumb\.jpg$/))) {
      return ctx.serveThumb(res, path.join(WORK, m[1], "final.mp4"), path.join(WORK, m[1], "thumb.jpg")), true;
    }

    // ---- finished stitched videos still on disk ----
    if (req.method === "GET" && url.pathname === "/api/finals") {
      const out = [];
      for (const d of fs.existsSync(WORK) ? fs.readdirSync(WORK) : []) {
        const f = path.join(WORK, d, "final.mp4");
        if (!/^\w+$/.test(d) || !fs.existsSync(f)) continue;
        const files = fs.readdirSync(path.join(WORK, d));
        out.push({ id: d, ts: fs.statSync(f).mtimeMs, size: fs.statSync(f).size, clips: files.filter((x) => /^raw\d+\.mp4$/.test(x)).length, narrated: files.some((x) => /^nar\d+\.mp3$/.test(x)), url: `/api/final/${d}` });
      }
      return send(res, 200, { finals: out.sort((a, b) => b.ts - a.ts) }), true;
    }

    // ---- story history ----
    if (req.method === "GET" && url.pathname === "/api/stories") return send(res, 200, { stories: readStories() }), true;
    if ((m = url.pathname.match(/^\/api\/stories\/(p[a-z0-9]{4,20})$/))) {
      if (req.method === "PUT") {
        const b = await readBody(req, 2e6);
        if (!b || !Array.isArray(b.scenes)) return send(res, 400, { error: "Bad story." }), true;
        const all = readStories().filter((x) => x.id !== m[1]);
        all.unshift({ ...b, id: m[1], ts: Date.now() });
        writeStories(all);
        return send(res, 200, { ok: true }), true;
      }
      if (req.method === "DELETE") { writeStories(readStories().filter((x) => x.id !== m[1])); return send(res, 200, { ok: true }), true; }
    }
    return false;
  } };
};

module.exports.fitScene = fitScene;
