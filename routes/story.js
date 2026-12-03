// Story mode routes: plan a script into scenes, lock the cast (character sheet + per-scene first frames), voice,
// stitch clips into one video, and keep story history on the server.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { mixStory, AMBIENCES, EFFECTS, EFFECT_HELP } = require("../lib/sound");
const orch = require("../lib/orchestrator");
const stitch = require("../lib/stitch"); // frame-exact joining + the final-video check
const director = require("../lib/review"); // the Director looks at the finished film
const screenplay = require("../lib/screenplay"); // characters, their lines and voices
const lips = require("../lib/lipsync");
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

  const imageCall = async (body) => {
    const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(body) }, { safe: false });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error?.message || `Image failed (${r.status})`), { status: r.status });
    const d = j.data?.[0];
    if (!d?.b64_json) throw new Error("The image model returned no picture.");
    return { d, cost: j.usage?.cost || 0 };
  };
  const castFile = (id) => /^[a-f0-9]{16}$/.test(id || "") && ["png", "jpg", "webp"].map((e) => path.join(CAST, `${id}.${e}`)).find((f) => fs.existsSync(f));
  const dataUrl = (f) => `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");

  // ---------- the stitch itself: runs through lib/render.js, in this process or on a render worker ----------
  const stitchHist = (sid, rec) => { try { ctx.history && ctx.history.put("story-" + sid, { kind: "story", url: `/api/final/${sid}`, thumb: `/api/final/${sid}/thumb.jpg`, ...rec }); } catch {} };
  const stitchFailed = ({ sid }, e) => {
    const st = stitches.get(sid) || {};
    stitches.set(sid, st);
    st.status = "failed"; st.error = String(e.message || e).slice(-500); saveStatus(sid, st); stitchHist(sid, { status: "failed", error: st.error });
  };
  async function runStitch({ sid, b, lang, clipCost }, { attempt = 1 } = {}) {
    // budget mode (extend): clips shorter than their narration are slowed down (up to 1.5x) and then hold their last
    // frame, instead of cutting the narration off
    const ids = b.ids, dir = path.join(WORK, sid), extend = !!b.extend;
    const nar = b.narration && Array.isArray(b.narration.lines) && b.narration.model ? b.narration : null;
    const st = stitches.get(sid);
    const hist = (rec) => stitchHist(sid, rec);
    const step = (s) => { st.step = s; saveStatus(sid, st); };
    try {
      const [W, H] = b.aspect === "16:9" ? [1280, 720] : b.aspect === "1:1" ? [720, 720] : [720, 1280];
      const vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p`;
      const enc = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-ar", "44100", "-ac", "2"];
      let list = "", t = 0;
      const starts = [], durs = []; // where each scene starts in the final video and how long it is (for sound effects and the edit)
      const voiced = []; // scenes with a narration line (voice<i>.m4a), laid on the merged timeline after the merge
      // dialogue: per scene, each character's lines in their own voice (b.dialogue = { model, voices, lines: [[...]] })
      const dlg = b.dialogue && Array.isArray(b.dialogue.lines) && b.dialogue.model ? b.dialogue : null;
      const speechFor = (i) => screenplay.sceneSpeech({ narration: nar ? nar.lines[i] : "", narratorVoice: nar && nar.voice, tone: nar && nar.instructions,
        lines: dlg && Array.isArray(dlg.lines[i]) ? dlg.lines[i] : [], voices: (dlg && dlg.voices) || {} });
      for (let i = 0; i < ids.length; i++) {
        const speech = speechFor(i), hasLines = !!(dlg && dlg.lines[i] && dlg.lines[i].length);
        const line = speech.map((x) => x.text).join(" ");
        step(`Downloading clip ${i + 1}/${ids.length}`);
        const cached = path.join(WORK, "videos", ids[i] + ".mp4");
        if (!fs.existsSync(cached)) { // downloads once into the shared video cache (works for every provider)
          try { await ctx.ensureVideo(ids[i]); } catch (e) { throw new Error(`Clip ${i + 1} download failed (${e.status || e.message})`); }
        }
        fs.copyFileSync(cached, path.join(dir, `raw${i}.mp4`));
        const src = await stitch.checkFinal(path.join(dir, `raw${i}.mp4`), { FFMPEG: ctx.FFMPEG });
        const srcSecs = src.info.fps ? src.info.frames / src.info.fps : 0;
        const blackFor = src.problems.reduce((a, p) => { const m = p.match(/black picture from ([\d.]+) s to ([\d.]+) s/); return a + (m ? m[2] - m[1] : 0); }, 0);
        if (!src.info.frames) throw new Error(`Scene ${i + 1}'s clip has no picture (the provider sent a broken file). Retry that scene only; the others are kept.`);
        if (srcSecs && blackFor > srcSecs * 0.8) throw new Error(`Scene ${i + 1}'s clip came out black from the provider. Retry that scene only; the others are kept.`);
        step(`Preparing clip ${i + 1}/${ids.length}`);
        const audio = await hasAudio(path.join(dir, `raw${i}.mp4`));
        let args;
        if (line) {
          step(`Voicing scene ${i + 1}/${ids.length}`);
          // each speaker's part is bought once (cached) and trimmed; the parts follow each other with a short pause,
          // so nobody talks over anybody; every line must come out, or the stitch stops (clips stay, nothing re-bought)
          const reuse = attempt > 1 && fs.existsSync(path.join(dir, `nar${i}.mp3`)) && fs.statSync(path.join(dir, `nar${i}.mp3`)).size > 0;
          if (!reuse) {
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
          }
          const vd = await mediaDuration(path.join(dir, `raw${i}.mp4`)), ad = await mediaDuration(path.join(dir, `nar${i}.mp3`));
          // The whole line is always heard: the scene is made long enough for it, never cut off. In order:
          // 1. the voice is sped up a touch (at most 1.12x, still sounds natural),
          // 2. the clip is slowed a little (at most 1.3x, 1.5x in budget mode),
          // 3. only then does the last frame hold for the rest.
          // Plus a short breath after the line so scenes don't run into each other.
          const plan = fitScene(vd, ad, extend);
          const D = plan.D, ds = D.toFixed(3);
          let v = "[0:v]";
          if (plan.slow > 1.001) v += `setpts=${plan.slow.toFixed(3)}*PTS,`;
          v += vf;
          if (plan.hold > 0.01) { // the last frame holds with a slow push-in, so it never looks frozen
            const t0 = (vd * plan.slow).toFixed(3), hd = Math.max(0.5, plan.hold).toFixed(3);
            v += `,tpad=stop_mode=clone:stop_duration=${(plan.hold + 0.1).toFixed(3)}` +
              `,zoompan=z='if(gt(it,${t0}),1+0.06*min(1,(it-${t0})/${hd}),1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=24`;
          }
          v += "[v]";
          // every pad has a fixed length (an endless apad never stops on the server's older ffmpeg 5.1) and so does
          // the output (-t)
          // Audio comes AFTER the merge: the scene clip is made silent (video models often add talking of their own, which
          // came through as a second voice), and its narration line is kept apart (sped up as planned, cut to the scene).
          // After the clips are merged, the lines are laid on the merged timeline as one narration track (see below).
          const fc = `${v};anullsrc=r=44100:cl=stereo,atrim=0:${ds}[a]`;
          args = ["-y", "-i", `raw${i}.mp4`, "-filter_complex", fc, "-map", "[v]", "-map", "[a]", "-t", ds, ...enc, `n${i}.mp4`];
          await run(["-y", "-i", `nar${i}.mp3`, "-af", `${plan.tempo > 1.001 ? `atempo=${plan.tempo.toFixed(3)},` : ""}atrim=0:${ds}`, "-c:a", "aac", "-b:a", "160k", `voice${i}.m4a`], dir);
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
        const speakers = hasLines ? [...new Set(dlg.lines[i].map((l) => l.who))] : [];
        if (b.lipsync && speakers.length === 1 && !(nar && String(nar.lines[i] || "").trim())) {
          try {
            const capped = await spend.capBlock(); if (capped) throw new Error(capped);
            if (!ctx.providers.configured().fal) throw new Error("fal.ai is not set up (FAL_KEY)");
            step(`Lip-syncing ${speakers[0]} in scene ${i + 1}`);
            const len = await mediaDuration(path.join(dir, `n${i}.mp4`));
            await run(["-y", "-i", `voice${i}.m4a`, "-af", `apad=whole_dur=${len.toFixed(3)},atrim=0:${len.toFixed(3)}`, "-c:a", "aac", `lsa${i}.m4a`], dir);
            const r = await lips.lipsync({ providers: ctx.providers, video: path.join(dir, `n${i}.mp4`), audio: path.join(dir, `lsa${i}.m4a`), out: path.join(dir, `ls${i}.mp4`), cacheDir: path.join(WORK, "lipsync-cache"), seconds: len });
            if (r.cost) spend.log("Lip-sync", r.cost, lips.APP, "ls-" + sid + "-" + i, "fal", "video");
            // back to exactly the scene's format and length; the scene stays silent (speech is added after the merge)
            await run(["-y", "-i", `ls${i}.mp4`, "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-vf", vf + `,tpad=stop_mode=clone:stop_duration=2`, "-map", "0:v:0", "-map", "1:a", "-t", len.toFixed(3), ...enc, `lsn${i}.mp4`], dir);
            const chk = await stitch.checkFinal(path.join(dir, `lsn${i}.mp4`), { FFMPEG: ctx.FFMPEG });
            if (!chk.ok) throw new Error(chk.problems.join("; "));
            fs.renameSync(path.join(dir, `lsn${i}.mp4`), path.join(dir, `n${i}.mp4`));
          } catch (e) { console.error("lip-sync scene " + (i + 1), e.message); st.warnings.push(`Lip-sync for scene ${i + 1} (${speakers[0]}) did not work (${e.message.slice(0, 100)}); the voice is still timed to the scene.`); }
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
      // one render of the whole film; `safe` = plain cuts and no titles (the repair if the edited render fails its check)
      const join = async (safe) => {
        const plan = stitch.planJoin(frames, safe ? cuts : trans);
        let extra = "";
        // titles and captions: Anton, fading in with a small rise, out before the next cut; text goes through files (no escaping)
        if (!safe && texts.some(Boolean)) fs.copyFileSync(path.join(__dirname, "..", "fonts", "Anton-Regular.ttf"), path.join(dir, "font.ttf"));
        if (!safe) texts.forEach((x, i) => {
          if (!x) return;
          fs.writeFileSync(path.join(dir, `txt${i}.txt`), x.text);
          const title = x.style === "title", S = plan.at[i] + (title ? 0.15 : 0.35), E = plan.at[i] + Math.max(0.8, Math.min(frames[i] / stitch.FPS - 0.25, title ? 2.4 : 1.9));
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
        const chk = await stitch.checkFinal(path.join(dir, "joined.mp4"), { FFMPEG: ctx.FFMPEG, width: W, height: H, duration: plan.total, allow: stitch.allowedBlack(plan) });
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
        voiced.forEach((i, k) => { ins.push("-i", `voice${i}.m4a`); parts.push(`[${k}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${Math.round(at[i] * 1000)}:all=1[n${k}]`); });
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
      // 3. effects across the timeline, music + ambience ducked under the narration, fades, and the loudness master
      step(snd ? "Adding sound effects, music and the final mix" : "Mixing and mastering the sound");
      const cues = snd ? orch.cueTimes(Array.isArray(snd.sfx) ? snd.sfx : [], at, durs) : [];
      try {
        if (await mixStory(run, dir, { input: "final.mp4", output: "mixed.mp4", total, music: snd && snd.music, ambience: snd && snd.ambience, cues, hasVoice: !!narration || b.speech === true, narration }))
          fs.renameSync(path.join(dir, "mixed.mp4"), path.join(dir, "final.mp4"));
      } catch (e) {
        st.warnings.push("The sound mix failed (" + e.message.slice(0, 120) + ").");
        // the narration must never be lost: lay it on its own
        if (narration) try { await run(["-y", "-i", "final.mp4", "-i", narration, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", "mixed.mp4"], dir); fs.renameSync(path.join(dir, "mixed.mp4"), path.join(dir, "final.mp4")); } catch {}
      }
      // the file the user will watch is checked once more: nothing blank or broken is ever marked as finished
      step("Checking the finished video");
      const last = await stitch.checkFinal(path.join(dir, "final.mp4"), { FFMPEG: ctx.FFMPEG, width: W, height: H, duration: planned.total, allow: b.look === "glitch" ? [[-1, planned.total + 1]] : stitch.allowedBlack(planned) });
      if (!last.ok) throw new Error("The finished video failed its check (" + last.problems.join("; ").slice(0, 300) + "). Your clips are safe: press Stitch again, no new video is generated or charged.");
      // keep only what's needed to replay / re-stitch
      for (const f of fs.readdirSync(dir)) if (/^(n\d+\.mp4|joined\.mp4|txt\d+\.txt|font\.ttf|voice\d+\.m4a|narration\.m4a|sp\d+_\d+\.mp3|spt\d+_\d+\.mp3|lsa\d+\.m4a|ls\d+\.mp4)$/.test(f)) fs.rm(path.join(dir, f), { force: true }, () => {});
      // the Director watches the finished film (a few frames per scene): continuity, motion, transitions, story.
      // It only reports; remaking a scene is the user's choice. Under a cent; a failure never blocks the video.
      if (Array.isArray(b.prompts) && b.prompts.length === ids.length && getKey() && b.review !== false) {
        step("The Director is reviewing the film");
        try {
          const model = settings.get().visionModel;
          const scenes = ids.map((_, i) => ({ start: at[i], length: (i + 1 < ids.length ? at[i + 1] : planned.total) - at[i], prompt: b.prompts[i] }));
          st.review = await director.review({ run, dir, file: "final.mp4", scenes, call: async (messages) => {
            const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, max_tokens: 1500, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages }), signal: AbortSignal.timeout(60000) }, { retries: 1 });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j.error?.message || "review failed " + r.status);
            spend.log("Director review", j.usage?.cost, model);
            return j.choices?.[0]?.message?.content || "";
          } });
        } catch (e) { console.error("director review:", e.message); }
      }
      st.status = "completed"; st.step = "Done"; saveStatus(sid, st);
      hist({ status: "completed", duration: Math.round(await mediaDuration(path.join(dir, "final.mp4"))), cost: clipCost || undefined });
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
      const LOOK_LIST = ctx.themes.all().map((l) => `${l.id} (${l.name}: ${String(l.desc || "").replace(/\.$/, "")})`).join("; ");
      const hero = typeof b.influencer_id === "string" && b.influencer_id ? await ctx.influencerProfile(b.influencer_id) : null;
      const revise = b.revise && typeof b.revise === "object" && Array.isArray(b.revise.scenes) ? b.revise : null;
      const sys = [
        "You are a feature-film director and cinematographer planning a short narrated film for an AI text-to-video model. Plan it shot by shot so it looks and feels like a real movie scene, not a slideshow.",
        "LENGTH: the total length given in the request (in seconds). Prefer fewer, longer, coherent scenes: each 5 to 10 seconds (integers), split only when the place, time or main action really changes; a quick beat may be 4. The seconds must add up to about that total; never drop part of the script to make it shorter.",
        "STORY PROGRESSION: every scene must move the story forward with a new action or event, and the last scene shows the concluding action (never just a held close-up). Never two similar compositions in a row, no repeated action, at most one close-up in a row. Show a wider shot to establish a place before close-ups there. A new character is introduced clearly on screen (who they are, what they do) before they matter; nobody appears unexplained. Hair, clothing and props stay the same unless the story changes them, and then a scene shows the change (changing clothes, arriving somewhere).",
        "VISUAL THEME: first decide one look for the whole film that fits the story's mood: colour palette (2-3 named colours), lighting (time of day, light sources, contrast), era and texture. Every scene uses it, so the film feels like one piece.",
        "CAST: every person, animal or creature the script names or mentions must be in the bible and must be SHOWN: whenever the narration talks about a character, that scene's prompt puts that character on screen (never only the narrator's words, never a character who is mentioned but never seen). No extra characters beyond the script; props, furniture and plants have no faces or eyes.",
        "EMOTION: this is a story about feelings, so show them: in every scene say the character's exact emotion and how it shows (eyes wide, jaw dropped, trembling hands, a proud smirk, tears welling, a slow turn of the head). At least half of the shots are close-ups or medium close-ups of faces, with a clear change of emotion from one beat to the next. Never a character just standing still with a blank face.",
        "BRAIN ROT: if the Visual style says brain rot or meme, every character of the script (the narrator's family, the investor and so on) becomes a funny fruit, animal or bird character with a big expressive face, keeping the role and age as personality (a small clever banana kid, a grumpy crocodile dad, a posh peacock investor). Keep the same character for the same person in every scene, and still show each named character.",
        "VISUAL NOTES: when the script gives a 'VISUAL:' line for a beat, that is binding: one scene per beat (or more), and the scene prompt must show exactly that: the same people with their stated ages (a child looks like a child, never a teenager), the same objects and props (a mug, a tablet, a laptop, a phone) and the same action. Never swap a described person for another character.",
        "BIBLE: write a 'bible' with, for EACH recurring character, one sentence with name, age, build, face, hair and exact clothing with colours (" + APPEAL + "); one sentence for the main setting; and one sentence starting 'Look:' with the visual theme. It is added to every scene so they stay consistent.",
        "SHOTS: plan coverage like a film editor: open with an establishing wide shot, move to medium shots for action, close-ups for emotion and reveals, and insert shots (an object, a hand, a screen) for clues. Vary the shot size from cut to cut; never two identical framings in a row. Compose with intent: rule of thirds, depth (foreground, subject, background), motivated light.",
        "MOTION (the most important rule): every scene is a COMPLETE ACTION, never a pose or a reaction. Bad: 'a man stands in a room and looks around'. Good: 'a man walks into the room, crosses to the table, picks up a glass, studies it, turns to the window and sets the glass down, shifting his weight'. Characters move their whole body from the first frame to the last (walking, turning, reaching, sitting down, standing up, gesturing), and the surroundings keep moving as fits the place (people passing, traffic, wind, flickering light, steam, rain). Natural speed and real physics; never only blinking, a small head turn or an idle loop. No one talks on screen: the narrator tells the story, characters do not speak or mouth words.",
        (b.camera === "look" || b.cinematic) ? "CAMERA: give most scenes one smooth, motivated camera move that follows the action (tracking alongside, slow push-in on a realisation, pull-back reveal, gentle orbit, crane up), written in plain words; never two of the same kind in a row, and the background stays physically stable." : "CAMERA: the camera holds one fixed angle in each shot (the action and the surroundings move, the camera does not), unless one move is essential to the story's biggest moment.",
        "PROMPT CRAFT: each scene prompt is 60 to 95 words and always contains, in this order: 1) the main subject named by their bible look; 2) where they start and in what position; 3) the primary action, step by step, filling the whole clip; 4) secondary movement (hands, hair, clothes, objects they touch); 5) environmental movement around them; 6) the camera (fixed angle, or the one move); 7) where they end up or how the action finishes; 8) continuity (same face, clothes and objects as the bible and the previous scene, steady lighting). Add the emotion shown in face and body, one light source and two or three named colours. Name the characters by their bible look in every prompt, never 'he' or 'the character' alone. No abstract words (epic, amazing), no on-screen text, nothing that needs a cut inside the clip.",
        "SCENE PROMPT: self-contained present-tense sentences describing what HAPPENS through the clip, not just how it looks: shot size and lens feel first (e.g. 'Medium shot, 35mm'), then the eight parts above, then the setting's light and colours and the mood. Keep it positive: say what the viewer sees, not a list of things to avoid. End EVERY scene prompt with the same short style tag taken from the Look sentence (for example '3D animated film, warm golden light'), so no scene drifts to another style.",
        "CONTINUITY: c:1 only when a scene directly continues the previous one in the same place with the same characters and uninterrupted action (it starts from the previous scene's last frame); leave c out for the first scene and any cut to a new place or time. k:1 ONLY for the roughly 30% that matter most visually (hook, reveal, twist, emotional peak); leave k out for the rest.",
        "SCREENPLAY: first understand the story (who, where, what they want, how it ends), then write it as shots. List every character in \"cast\" with gender, age and voice style.",
        "DIALOGUE (most important): whenever the script has speech, a conversation, or two people meeting where words are expected, the CHARACTERS SPEAK: put each line in \"dl\" with its speaker, keeping the user's own quoted lines word for word and in order; write short natural lines only where the script implies them. NEVER turn a character's words into narration and never narrate a conversation. One speaking character per shot (the reply is the next shot: shot / reverse shot, over-the-shoulder), showing the listener's reaction; lines must fit the shot (about 2.3 words per second).",
        "COVERAGE: choose shots for their purpose: establishing wide first, then medium, over-the-shoulder and close-ups for emotion and replies; tracking for movement; never the same framing twice in a row.",
        "NARRATION: use \"v\" ONLY when the story really has a narrator (first or third person storytelling, documentary, inner thoughts, a time jump that cannot be shown). A story told through conversation or pure action gets no narration. At most 2.3 words per second of the scene.",
        orch.brief({ effects: EFFECTS, moods: MOODS, ambiences: AMBIENCES }),
        ...(H ? [hing.RULE + " In the JSON, each scene's \"v\" (narration) is the Hinglish part; \"title\", \"bible\", every \"h\" and every scene \"p\" (what the video model reads) stay plain English, and nobody speaks on screen."] : []),
        // (the camera rule above follows the Camera choice and the Cinematic camera box)
        "LOOK: when the request says LOOK: auto, choose the one look id from this list that best fits the story's genre, mood and audience, output it as \"look\", and write every prompt and the bible's 'Look:' sentence in that look's visual language. When the request gives a visual style instead, use it and output the matching id from the list (or null). Looks: " + LOOK_LIST + ".",
        "LENGTH: when the request says TOTAL LENGTH: auto, choose 15, 30, 45 or 60 seconds, whichever tells this script best (about 2.3 narration words per second; a short idea 15-30), output it as \"len\", and make the scenes add up to it. Otherwise \"len\" is the given total.",
        "NARRATOR: output \"narrator\": \"female\" or \"male\" ONLY when the script itself identifies who is telling the story (for example 'I am a mother...', 'the narrator, an old man'); the gender of characters in the story does not count. Otherwise \"neutral\".",
        "MAIN CHARACTER: when the request names a MAIN CHARACTER, that person IS the story's protagonist: cast them as the script's hero and use their name for the hero, describe them in the bible with exactly the words given (never change their look, age or gender), and show them in most scenes.",
        "REVISE: when the request gives a CURRENT PLAN and a CHANGE, return the whole plan again in the same format, keeping the story, characters, bible, titles, narration and wording wherever they still fit, and changing only what the change needs: for a new length add, merge or drop scenes and adjust seconds and narration to the new total; for a new look rewrite the visual words (medium, light, colours, texture, style tag) and the bible's Look sentence, keeping every action and character.",
        "Reply with ONLY valid JSON, no markdown: " + orch.SHAPE,
      ].join("\n");
      const r = await orFetch(`${API}/chat/completions`, {
        method: "POST", headers: orHeaders(),
        body: JSON.stringify({ model, max_tokens: 9000, reasoning: { effort: H ? "low" : "none" }, response_format: { type: "json_object" },
          // this video's numbers come after the fixed instructions, so those can be cached between plans
          messages: [{ role: "system", content: sys }, { role: "user", content: `TOTAL LENGTH: ${autoLen ? "auto" : total + " seconds"}. Aspect ratio ${b.aspect || "9:16"}.` +
            (b.look === "auto" || !b.style ? " LOOK: auto." : " Visual style: " + b.style) +
            (hero ? `\nMAIN CHARACTER: ${hero.name}, exactly: ${hero.desc || "the person in their saved picture"}` : typeof b.character === "string" && b.character.trim() ? `\nMain character from the Look bar: ${b.character.trim().slice(0, 1200)}` : "") +
            (revise ? `\nCURRENT PLAN: ${JSON.stringify({ title: revise.title || "", bible: revise.bible || "", sc: revise.scenes.slice(0, 40).map((x) => ({ h: x.title, p: x.prompt, s: x.seconds, v: x.narration, ...(x.key ? { k: 1 } : {}), ...(x.continues ? { c: 1 } : {}), ...(x.transition && x.transition !== "cut" ? { tr: x.transition } : {}), ...(x.text ? { ts: x.textStyle, tx: x.text } : {}), ...(x.sfx && x.sfx.length ? { fx: x.sfx.map((e) => e.fx + (e.at && e.at !== "cut" ? "@" + e.at : "")) } : {}) })) }).slice(0, 16000)}\nCHANGE: ${String(revise.change || "").slice(0, 300)}` : "") +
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
        orch.validate(plan, { effects: EFFECTS, moods: MOODS, ambiences: AMBIENCES });
        screenplay.normalize(plan);
        screenplay.enforceDialogue(plan, b.script);
        plan.narrator = orch.narratorGender(plan.narrator);
        plan.narratorVoice = orch.voiceFor(plan.narrator, String(b.tts_model || ""));
        plan.voices = screenplay.castVoices(plan.characters, String(b.tts_model || ""), { narratorVoice: plan.narratorVoice || String(b.tts_voice || "") });
        plan.look = typeof plan.look === "string" && ctx.themes.get(plan.look) ? ctx.themes.get(plan.look).id : null;
        const sum = plan.scenes.reduce((a, x) => a + (Number(x.seconds) || 0), 0);
        plan.len = autoLen ? [15, 30, 45, 60].reduce((best, n) => (Math.abs(n - (Number(plan.len) || sum)) < Math.abs(best - (Number(plan.len) || sum)) ? n : best), 30) : total;
        return send(res, 200, { ...plan, orchestrator: model, mainCharacter: hero }), true;
      } catch {
        return send(res, 502, { error: "Planner returned invalid JSON. Try again." }), true;
      }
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
          const { d, cost } = await imageCall({ model, prompt: rp, n: 1, aspect_ratio: "16:9", input_references: [{ type: "image_url", image_url: { url: dataUrl(base) } }] });
          const id = crypto.randomBytes(8).toString("hex"), ext = /jpe?g/.test(d.media_type || "") ? "jpg" : /webp/.test(d.media_type || "") ? "webp" : "png";
          fs.writeFileSync(path.join(CAST, `${id}.${ext}`), Buffer.from(d.b64_json, "base64"));
          spend.log("Story", cost, model);
          return send(res, 200, { id, url: `/api/cast/${id}`, cost }), true;
        } catch (e) { return send(res, e.status || 502, { error: "Redraw failed: " + e.message }), true; }
      }
      const refs = (Array.isArray(b.influencer_ids) ? b.influencer_ids : []).slice(0, 3).map((id) => /^[\w-]+$/.test(id) && ctx.imgFile(id)).filter(Boolean);
      const prompt = "Character reference sheet for an animated or filmed story. Show every character described below standing side by side, full body, front view, neutral pose, evenly lit, on a plain light-grey studio background, " +
        "so their faces, hair, body shape and exact clothing colors are clearly visible. No text, no labels, no panels or borders. " +
        (refs.length ? `Image${refs.length > 1 ? "s 1-" + refs.length : " 1"} show${refs.length > 1 ? "" : "s"} real reference(s) for the main character(s): keep their faces identical. ` : "") +
        "Only characters have faces and eyes; props and furniture are plain. " + `Characters and setting: ${bible}` + (b.style ? ` Visual style: ${String(b.style).slice(0, 300)}` : "") + imageCraft(b.style);
      try {
        const { d, cost } = await imageCall({ model, prompt, n: 1, aspect_ratio: "16:9", ...(refs.length ? { input_references: refs.map((f) => ({ type: "image_url", image_url: { url: dataUrl(f) } })) } : {}) });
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
        const { d, cost } = await imageCall({ model, prompt, n: 1, aspect_ratio: ar, input_references: [{ type: "image_url", image_url: { url: dataUrl(f) } }] });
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
      if (cast) { refs.push(dataUrl(cast)); said.push(`Image ${refs.length} is the character reference sheet: every character looks exactly like on it (face, hair, body, clothes, colours).`); }
      const infImg = inf && ctx.imgFile(inf.id);
      if (infImg && !cast) { refs.push(dataUrl(infImg)); said.push(`Image ${refs.length} is the main character: keep the same face, hair and look.`); }
      const prompt = `${said.join(" ")} Create the opening frame of this scene as one single full-frame film still composed for ${ar}: ${p}` +
        (inf && inf.desc ? ` Main character, exactly: ${inf.desc}.` : "") + ctx.themeText(theme, (inf && inf.desc) || (b.no_theme ? "" : st.character)) +
        (b.style ? ` Visual style: ${String(b.style).slice(0, 300)}` : "") + " Characters at natural size in the scene, no text, no panels, no borders." + imageCraft(b.style || (theme && theme.style));
      try {
        const { d, cost } = await imageCall({ model, prompt, n: 1, aspect_ratio: ar, ...(refs.length ? { input_references: refs.map((u) => ({ type: "image_url", image_url: { url: u } })) } : {}) });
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
      renderSlot.submit("stitch", { sid, b, lang, clipCost, who: space.current() }).finally(() => setTimeout(() => stitches.delete(sid), 3600000));
      return send(res, 202, { id: sid }), true;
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
