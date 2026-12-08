"""An original background theme made in code, so it is free to use: slow warm strings and a sparse soft piano, no drums.
theme(seconds) returns mono samples at engine.SR with peak 1."""
import numpy as np
from engine import SR

BAR = 5.0
# D minor 9, B flat major 7, F major 7, A minor 7 (midi notes)
CHORDS = [[50, 57, 60, 64, 65], [46, 53, 57, 62, 65], [41, 53, 57, 60, 64], [45, 52, 55, 60, 64]]
MELODY = [[(1.0, 77), (2.5, 76), (3.7, 72)], [(1.2, 74), (3.0, 69)], [(1.0, 72), (2.5, 76), (3.9, 77)], [(1.4, 76), (3.2, 72)]]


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


def theme(seconds):
    n = int(SR * seconds)
    out = np.zeros(n + SR * 8, np.float32)

    def put(x, at, level):
        i = int(at * SR)
        if i < n:
            out[i:i + len(x)] += x[:len(out) - i] * level

    for k in range(int(seconds / BAR) + 1):
        for m in CHORDS[k % 4]:
            put(strings(m, BAR + 1.8), k * BAR, 0.16)
        for at, m in MELODY[k % 4]:
            put(piano(m), k * BAR + at, 0.30)
    # a little room around it
    for delay, gain in ((0.113, 0.30), (0.197, 0.22), (0.331, 0.16), (0.523, 0.10)):
        d = int(SR * delay)
        out[d:] += out[:-d].copy() * gain
    out = out[:n]
    fade_in, fade_out = int(SR * 2.0), int(SR * 2.5)
    out[:fade_in] *= np.linspace(0, 1, fade_in)
    out[-fade_out:] *= np.linspace(1, 0, fade_out)
    return out / (np.abs(out).max() or 1)
