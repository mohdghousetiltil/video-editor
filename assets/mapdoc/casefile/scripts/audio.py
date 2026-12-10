"""Sound for the V2 look: CC0 SFX Kit sounds placed on events, an original ambient music bed, the voice, one mix."""
import os, json, subprocess, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 48000
FPS = 30
SFX_DIR = os.environ.get("SFX_KIT", os.path.join(HERE, "sfxkit"))   # unpacked @fastmotion/sfx package

# event name -> (sound id(s) from the SFX Kit, base gain)
MAP = {
    "whoosh": ["whoosh-medium-medium"], "sheet": ["foley-paper-slide", "whoosh-fast-soft"], "push": ["whoosh-medium-hard"], "type": ["keyboard-letter-soft"], "type_heavy": ["keyboard-letter-firm"],
    "marker": ["writing-marker-draw"], "highlight": ["writing-highlighter"], "jet_taxi": ["bass-rumble-short"],
    "pop": ["foley-paper-touch"], "paper": ["foley-paper-slide"], "thud": ["impact-medium-soft"], "cash": ["money-notes"],
    "jet_takeoff": ["whoosh-slow-medium", "bass-rumble-medium"], "rain": [], "thunder": ["cinematic-thunder-big"],
    "wind": ["whoosh-slow-soft"], "stairs": ["mechanical-slider-heavy"], "chute": ["foley-fabric-slide", "whoosh-slow-soft"],
    "pin": ["click-snap-soft"], "tape": ["props-tape"], "count": ["data-countup-medium"], "stamp": ["impact-heavy-firm"],
    "sting": ["cinematic-drum-big"],
}


def decode(path, sr=SR):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def catalogue():
    d = json.load(open(os.path.join(SFX_DIR, "sounds.json")))
    return {s["id"]: s for s in d["sounds"]}


def music_bed(seconds, seed=7):
    """Original dark ambient bed: D-minor drone, slow pad chords, sparse low piano. Generated here, no licence needed."""
    n = int(seconds * SR); t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    out = np.zeros(n, np.float32)
    def hz(m): return 440 * 2 ** ((m - 69) / 12)
    # drone
    for m, a in [(38, 0.22), (45, 0.12), (50, 0.06)]:
        f = hz(m); out += a * (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * f * 2.003 * t)) * (0.85 + 0.15 * np.sin(2 * np.pi * 0.07 * t + m))
    # pad chords, 8 s each, soft attack/release
    chords = [[62, 65, 69], [58, 62, 65], [55, 58, 62], [57, 61, 64]]
    seg = 8.0
    for k in range(int(seconds / seg) + 1):
        ch = chords[k % 4]; t0 = k * seg
        i0, i1 = int(t0 * SR), min(n, int((t0 + seg + 3) * SR))
        if i0 >= n: break
        tt = np.arange(i1 - i0) / SR
        env = np.clip(tt / 2.5, 0, 1) * np.clip((seg + 3 - tt) / 3, 0, 1)
        for m in ch:
            f = hz(m)
            for det in (-0.12, 0.0, 0.11):
                out[i0:i1] += 0.035 * env * np.sin(2 * np.pi * f * (1 + det / 100) * tt + r.uniform(0, 6))
    # sparse low piano-ish notes
    notes = [50, 53, 57, 55, 50, 46, 50, 45]
    for k, m in enumerate(notes):
        t0 = 2.0 + k * 4.2
        i0 = int(t0 * SR)
        if i0 >= n: break
        L = min(n - i0, int(4 * SR)); tt = np.arange(L) / SR; f = hz(m)
        env = np.exp(-tt * 1.4) * np.clip(tt / 0.01, 0, 1)
        tone = np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(2 * np.pi * 2 * f * tt) * np.exp(-tt * 3) + 0.15 * np.sin(2 * np.pi * 3 * f * tt) * np.exp(-tt * 5)
        out[i0:i0 + L] += 0.09 * env * tone
    # simple reverb: decaying noise impulse
    ir_len = int(2.4 * SR)
    ir = r.normal(0, 1, ir_len).astype(np.float32) * np.exp(-np.arange(ir_len) / SR * 2.6)
    ir /= np.sqrt((ir ** 2).sum())
    wet = np.fft.irfft(np.fft.rfft(out, n + ir_len) * np.fft.rfft(ir, n + ir_len))[:n].astype(np.float32)
    out = 0.6 * out + 0.55 * wet
    # gentle low-pass (one-pole) to keep it dark
    a = math.exp(-2 * math.pi * 2200 / SR); y = np.zeros_like(out); prev = 0.0
    for i in range(0, n, 4096):
        blk = out[i:i + 4096]; yb = np.empty_like(blk)
        for j, v in enumerate(blk): prev = (1 - a) * v + a * prev; yb[j] = prev
        y[i:i + 4096] = yb
    fade = np.ones(n, np.float32); fl = int(2 * SR); fade[:fl] = np.linspace(0, 1, fl); fade[-fl:] = np.linspace(1, 0, fl)
    return y * fade


def rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9)


def mix(events, duration, vo_path, out_wav, music_db=-14.0, sfx_level=0.35):
    """events: [(name, frame, vol)]. The music bed sits ~music_db below the voice; SFX are normalised by catalogue LUFS."""
    cat = catalogue(); cache = {}
    n = int(duration * SR)
    voice = decode(vo_path)[:n]; voice = np.pad(voice, (0, n - len(voice)))
    sfx = np.zeros(n, np.float32)
    for name, f, vol in events:
        for sid in MAP.get(name, []):
            if sid not in cache:
                s = cat[sid]; x = decode(os.path.join(SFX_DIR, s["file"]))
                x *= 10 ** ((-20 - s["level"]["lufs"]) / 20)        # every sound to about -20 LUFS
                cache[sid] = (x, s.get("sync", {}).get("at", 0.0))
            x, sync = cache[sid]
            i0 = int(f / FPS * SR - (sync if name in ("whoosh", "sheet", "push") else 0) * SR)
            if i0 < 0: x = x[-i0:]; i0 = 0
            L = min(len(x), n - i0)
            if L > 0: sfx[i0:i0 + L] += x[:L] * vol * sfx_level
    music = music_bed(duration)
    vdb = rms_db(voice[np.abs(voice) > 0.01]) if np.any(np.abs(voice) > 0.01) else -20
    music *= 10 ** ((vdb + music_db - rms_db(music)) / 20)
    # duck the music a little under speech
    env = np.convolve(np.abs(voice), np.ones(SR // 10) / (SR // 10), "same")
    duck = 1 - 0.35 * np.clip(env / (env.max() + 1e-9) * 4, 0, 1)
    out = voice + sfx + music * duck
    out = np.stack([out, out], 1)
    raw = out.astype(np.float32).tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SR), out_wav], input=raw, check=True)
    return out_wav
