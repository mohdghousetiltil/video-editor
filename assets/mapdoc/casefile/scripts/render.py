"""Render a V2 scene module to MP4: 2 workers -> video segments, then the sound mix, then mux."""
import os, sys, subprocess, importlib, multiprocessing as mp
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np

MOD = os.environ.get("SCENE", "cooper")
OUT = os.path.join(HERE, "out"); os.makedirs(OUT, exist_ok=True)
FPS = 30


def work(args):
    k, f0, f1 = args
    mod = importlib.import_module(MOD); mod.build()
    path = os.path.join(OUT, f"seg{k}.mp4")
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1920x1080", "-r", str(FPS), "-i", "-",
                          "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", path], stdin=subprocess.PIPE)
    for f in range(f0, f1):
        p.stdin.write(mod.frame(f).tobytes())
        if f % 100 == 0: print("w", k, f, flush=True)
    p.stdin.close(); p.wait()
    return path


if __name__ == "__main__":
    mod = importlib.import_module(MOD); mod.build()
    N = mod.END
    nw = int(os.environ.get("WORKERS", "2"))
    bounds = [(k, N * k // nw, N * (k + 1) // nw) for k in range(nw)]
    with mp.Pool(nw) as pool: segs = pool.map(work, bounds)
    lst = os.path.join(OUT, "segs.txt"); open(lst, "w").write("".join(f"file '{s}'\n" for s in segs))
    video = os.path.join(OUT, "video.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", video], check=True)
    import audio
    events = mod.plan_sfx()
    wav = audio.mix(events, N / FPS, os.path.join(HERE, "vo.mp3"), os.path.join(OUT, "mix.wav"))
    final = os.path.join(OUT, f"{MOD}.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video, "-i", wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", final], check=True)
    print("done", final, N, "frames,", len(events), "sfx events")
