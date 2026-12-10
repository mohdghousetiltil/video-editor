"""Original background themes made in code, so they are free to use. The planner names the mood of the story and the music follows it:
epic, mystery, tense, calm, sorrow, adventure. theme(seconds, mood) returns mono samples at engine.SR with peak 1."""
import numpy as np
from engine import SR

# bar length in seconds, four chords (midi), how many piano notes per bar, an optional low drum, piano register
MOODS = {
    "epic":      dict(bar=4.2, chords=[[50, 57, 60, 64, 65], [46, 53, 57, 62, 65], [41, 53, 57, 60, 64], [45, 52, 55, 60, 64]], notes=3, boom=.32, reg=72),
    "mystery":   dict(bar=6.0, chords=[[45, 52, 57, 60, 64], [43, 50, 55, 59, 62], [41, 48, 53, 57, 60], [44, 51, 56, 59, 63]], notes=2, boom=0, reg=79),
    "tense":     dict(bar=3.2, chords=[[38, 45, 50, 53, 56], [39, 46, 50, 54, 57], [38, 45, 50, 53, 56], [36, 43, 48, 51, 55]], notes=2, boom=.5, reg=76),
    "calm":      dict(bar=5.5, chords=[[48, 55, 59, 62, 64], [45, 52, 55, 60, 64], [41, 53, 57, 60, 64], [43, 50, 55, 59, 62]], notes=3, boom=0, reg=76),
    "sorrow":    dict(bar=6.5, chords=[[45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [43, 50, 55, 58, 62], [40, 47, 52, 55, 59]], notes=2, boom=.12, reg=69),
    "adventure": dict(bar=3.6, chords=[[50, 57, 62, 66, 69], [55, 59, 62, 67, 71], [47, 54, 59, 62, 66], [52, 59, 62, 64, 69]], notes=4, boom=.26, reg=76),
}


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def strings(m, dur):
    t = np.arange(int(SR * dur)) / SR
    x = np.zeros_like(t)
    for cents in (-6, 0, 7):
        w = 2 * np.pi * hz(m) * 2 ** (cents / 1200) * t
        x += np.sin(w) + 0.22 * np.sin(2 * w) + 0.07 * np.sin(3 * w)
    env = np.minimum(1, t / 1.8) * np.minimum(1, (dur - t) / 1.8)
    return (x * env / 3).astype(np.float32)


def piano(m, dur=3.5):
    t = np.arange(int(SR * dur)) / SR
    x = sum(a * np.sin(2 * np.pi * hz(m) * k * t) * np.exp(-t * (1.1 + 0.7 * k)) for k, a in ((1, 1.0), (2, 0.28), (3, 0.08)))
    x *= np.minimum(1, t / 0.02) * np.minimum(1, (dur - t) / 0.3)
    return x.astype(np.float32)


def boom(m=31, dur=1.6):
    t = np.arange(int(SR * dur)) / SR
    return (np.sin(2 * np.pi * hz(m) * (1 + .5 * np.exp(-t * 9)) * t) * np.exp(-t * 3.2)).astype(np.float32)


def theme(seconds, mood="epic"):
    M = MOODS.get(mood) or MOODS["epic"]
    bar = M["bar"]
    n = int(SR * seconds)
    out = np.zeros(n + SR * 8, np.float32)
    rng = np.random.default_rng(sum(map(ord, mood)))

    def put(x, at, level):
        i = int(at * SR)
        if i < n:
            out[i:i + len(x)] += x[:len(out) - i] * level

    for k in range(int(seconds / bar) + 1):
        chord = M["chords"][k % 4]
        for m in chord:
            put(strings(m, bar + 1.8), k * bar, 0.16)
        top = [m + 12 for m in chord[2:]]
        for j in range(M["notes"]):  # a sparse melody from the chord's own notes
            m = top[int(rng.integers(len(top)))]
            m = m - 12 if m > M["reg"] + 5 else m
            put(piano(m), k * bar + bar * (.12 + .8 * j / M["notes"]), 0.30)
        if M["boom"]:
            put(boom(), k * bar, M["boom"])
            if mood == "tense":
                put(boom(), k * bar + bar * .22, M["boom"] * .6)
    for delay, gain in ((0.113, 0.30), (0.197, 0.22), (0.331, 0.16), (0.523, 0.10)):
        d = int(SR * delay)
        out[d:] += out[:-d].copy() * gain
    out = out[:n]
    fade_in, fade_out = int(SR * 2.0), int(SR * 2.5)
    out[:fade_in] *= np.linspace(0, 1, fade_in)
    out[-fade_out:] *= np.linspace(1, 0, fade_out)
    return out / (np.abs(out).max() or 1)
