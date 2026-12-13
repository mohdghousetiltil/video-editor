"""Draws a documentary film from a plan.   python doc_render.py <job folder>
The folder holds plan.json (made and checked by lib/formats/documentary.js), one voice file per beat (0.mp3, 1.mp3 ...) and,
for footage beats, the clip that was generated for it (f0.mp4 ...). A footage beat with no clip becomes a dark title plate, so a
film is always finished. Card beats are drawn here from the archive kit (doc_cards.py).
Writes mix.wav, final.mp4 (1920x1080), contact.jpg and prints PROGRESS lines."""
import json, math, os, re, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "mapdoc"))
import core, surfaces, graphics, motion, plan as kit_plan, audio as kit_audio  # noqa: E402,F401  (importing registers the kit)
import engine as E  # noqa: E402
import music  # noqa: E402
import doc_cards  # noqa: E402

JOB = sys.argv[1]
PLAN = json.load(open(os.path.join(JOB, "plan.json"), encoding="utf-8"))
BEATS = PLAN["beats"]
W, H, FPS = 1920, 1080, 24
FADE = .35   # how long one shot dissolves into the next


def load_voice():
    track, spans, t = [np.zeros(int(E.SR * .5), np.float32)], [], .5
    for i in range(len(BEATS)):
        x = E.read_wav(os.path.join(JOB, f"{i}.mp3"))
        loud = np.where(np.abs(x) > 0.01)[0]
        if len(loud):
            x = x[max(0, loud[0] - 400): loud[-1] + 2000]
        spans.append((t, len(x) / E.SR))
        gap = np.zeros(int(E.SR * .28), np.float32)
        track += [x, gap]
        t += (len(x) + len(gap)) / E.SR
    track.append(np.zeros(int(E.SR * 1.6), np.float32))
    return np.concatenate(track), spans, t + 1.6


VOICE, SPANS, TOTAL = load_voice()
# each beat owns the time from just before its line to just before the next one
CUTS = [0.0] + [max(0.0, SPANS[i][0] - .12) for i in range(1, len(BEATS))] + [TOTAL]
DUR = [max(1.6, CUTS[i + 1] - CUTS[i]) for i in range(len(BEATS))]


def clip_seconds(path):
    p = subprocess.run([E.FFMPEG, "-hide_banner", "-i", path], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", p.stderr)
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 0.0


GRADE = ("eq=contrast=1.1:saturation=.72:brightness=-.035:gamma=.95,"
         "colorchannelmixer=rr=.9:rg=.02:gb=.04:gg=1:bb=1.08,curves=all='0/0 .22/.17 .75/.78 1/.97'")


def footage_segment(i, length):
    src = os.path.join(JOB, f"f{i}.mp4")
    out = os.path.join(JOB, f"seg{i}.mp4")
    have = clip_seconds(src)
    slow = min(1.7, length / have) if have and have < length else 1.0
    vf = (f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setpts=PTS*{slow:.4f},fps={FPS},{GRADE},"
          f"tpad=stop_mode=clone:stop_duration=12,trim=duration={length:.3f},setpts=PTS-STARTPTS,format=yuv420p")
    r = subprocess.run([E.FFMPEG, "-v", "error", "-y", "-i", src, "-vf", vf, "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", out], capture_output=True)
    return out if r.returncode == 0 and os.path.exists(out) else None


def card_segment(i, length, card):
    out = os.path.join(JOB, f"seg{i}.mp4")
    ff = subprocess.Popen([E.FFMPEG, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", out], stdin=subprocess.PIPE)
    n = int(length * FPS) + 1
    raw = b""
    for k in range(n):   # drawn on twos: every second frame is the one before it
        if k % 2 == 0:
            raw = doc_cards.card_frame(card, k / FPS, length, seed=i * 5 + 3).tobytes()
        ff.stdin.write(raw)
    ff.stdin.close()
    if ff.wait():
        sys.exit("ffmpeg could not write a card")
    return out


def beat_card(b):
    """The card a beat is drawn as; footage that could not be made falls back to a title plate."""
    c = dict(b.get("card") or {})
    if b.get("kind") == "footage" or not c.get("type"):
        return {"type": "mood", "title": b.get("title", "")}
    return c


def audio():
    mix = np.zeros(int(TOTAL * E.SR) + E.SR, np.float32)
    mix[: len(VOICE)] += VOICE
    peak = float(np.abs(VOICE).max()) or 1
    for i, b in enumerate(BEATS):
        if i and b.get("kind") != "footage":
            x = kit_audio.synth("paper-slide", i).astype(np.float32)
            n = int(len(x) * E.SR / kit_audio.SR)
            x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)
            x = x / (np.abs(x).max() or 1) * peak * .22
            s = int(max(0, CUTS[i] - .1) * E.SR)
            mix[s: s + len(x)] += x[: max(0, len(mix) - s)]
    mix = mix[: int(TOTAL * E.SR)]
    bed = np.pad(music.theme(len(mix) / E.SR, PLAN.get("mood") or "mystery"), (0, 4))[: len(mix)]
    talk = np.zeros(len(mix), np.float32)
    for start, dur in SPANS:
        talk[int(start * E.SR): int((start + dur) * E.SR)] = 1
    win = int(E.SR * .35)
    c = np.cumsum(np.concatenate([np.zeros(win // 2), talk, np.zeros(win - win // 2)]))
    talk = np.pad((c[win:] - c[:-win]) / win, (0, 4))[: len(mix)]
    mix += (bed * peak * (.16 - .1 * talk)).astype(np.float32)
    E.write_wav(os.path.join(JOB, "mix.wav"), mix / max(1, np.abs(mix).max()))


def main():
    print("PROGRESS 0.02", flush=True)
    audio()
    segs, n = [], len(BEATS)
    for i, b in enumerate(BEATS):
        length = DUR[i] + (FADE if i < n - 1 else 0)
        seg = footage_segment(i, length) if b.get("kind") == "footage" and os.path.exists(os.path.join(JOB, f"f{i}.mp4")) else None
        if not seg:
            seg = card_segment(i, length, beat_card(b))
        segs.append(seg)
        print(f"PROGRESS {0.05 + 0.8 * (i + 1) / n:.2f}", flush=True)
    out = os.path.join(JOB, "final.mp4")
    ins = []
    for s in segs:
        ins += ["-i", s]
    ins += ["-i", os.path.join(JOB, "mix.wav")]
    parts, last, acc = [], "[0:v]", 0.0
    for k in range(1, n):
        acc += DUR[k - 1]
        parts.append(f"{last}[{k}:v]xfade=transition=fade:duration={FADE}:offset={acc:.3f}[x{k}]")
        last = f"[x{k}]"
    post = f"{last}noise=alls=6:allf=t,vignette=PI/6,fade=t=in:d=0.6,fade=t=out:st={max(0, TOTAL - .8):.2f}:d=0.8,format=yuv420p[v]"
    graph = ";".join(parts + [post]) if parts else f"[0:v]noise=alls=6:allf=t,format=yuv420p[v]"
    cmd = [E.FFMPEG, "-v", "error", "-y", *ins, "-filter_complex", graph, "-map", "[v]", "-map", f"{n}:a",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
           "-af", "loudnorm=I=-15:TP=-1.5,afade=t=out:st=%.2f:d=0.6" % max(0, TOTAL - .7), "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out]
    if subprocess.run(cmd).returncode:
        # the crossfade join holds every shot open at once and can run a small server out of memory:
        # cut the shots together one after another instead (a straight cut, one shot in memory at a time)
        print("crossfade join failed, cutting the shots together instead", file=sys.stderr, flush=True)
        lst = os.path.join(JOB, "cuts.txt")
        with open(lst, "w") as fh:
            for k, sg in enumerate(segs):
                fh.write("file '%s'\n" % sg.replace("\\", "/").replace("'", "'\\''"))
                if k < n - 1:
                    fh.write("outpoint %.3f\n" % DUR[k])
        post2 = f"noise=alls=6:allf=t,vignette=PI/6,fade=t=in:d=0.6,fade=t=out:st={max(0, TOTAL - .8):.2f}:d=0.8,format=yuv420p"
        cmd2 = [E.FFMPEG, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-i", os.path.join(JOB, "mix.wav"), "-vf", post2, "-map", "0:v", "-map", "1:a",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-threads", "2", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                "-af", "loudnorm=I=-15:TP=-1.5,afade=t=out:st=%.2f:d=0.6" % max(0, TOTAL - .7), "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out]
        if subprocess.run(cmd2).returncode:
            sys.exit("ffmpeg could not join the shots")
    print("PROGRESS 0.95", flush=True)
    subprocess.run([E.FFMPEG, "-v", "error", "-y", "-i", out, "-vf", f"fps=20/{TOTAL:.2f},scale=384:-1,tile=5x4", "-frames:v", "1", os.path.join(JOB, "contact.jpg")])
    for i in range(n):
        try:
            os.remove(os.path.join(JOB, f"seg{i}.mp4"))
        except OSError:
            pass
    print("PROGRESS 1", flush=True)


main()
