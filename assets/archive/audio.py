"""Foley: 40 original synthesized sounds. Each recipe is data; synth() turns it into a mono float array at 48 kHz."""
import wave
import numpy as np
from core import reg

SR = 48000
# name: length s, noise (lo Hz, hi Hz, level) or None, tones [(f0, f1, level)], attack s, decay s, tremolo (Hz, depth)
R = {
    "paper-light": (.35, (2000, 9000, 1), [], .02, .09, (22, .6)), "paper-heavy": (.5, (500, 6000, 1), [], .03, .16, (14, .5)),
    "paper-tear": (.6, (1500, 10000, 1), [], .01, .25, (45, .8)), "paper-slide": (.45, (800, 5000, 1), [], .08, .15, None),
    "page-flip": (.4, (1200, 7000, 1), [], .02, .12, (30, .7)), "crumple": (.7, (800, 9000, 1), [], .01, .3, (70, .9)),
    "tape-rip": (.55, (2500, 11000, 1), [], .01, .22, (90, .9)), "stamp-thud": (.3, (60, 900, .8), [(110, 70, .9)], .002, .07, None),
    "stamp-ink": (.25, (300, 2500, .6), [(180, 110, .5)], .002, .06, None), "pen-scratch": (.7, (3000, 9000, 1), [], .05, .3, (35, .8)),
    "pencil": (.8, (2500, 8000, .8), [], .06, .35, (22, .7)), "brush-swish": (.6, (400, 3500, 1), [], .15, .22, None),
    "match-strike": (.5, (1500, 9000, 1), [(2400, 900, .1)], .01, .18, (60, .7)), "tick-clock": (.12, (800, 5000, .6), [(1800, 1200, .8)], .001, .02, None),
    "tick-switch": (.1, (1500, 7000, .9), [(900, 400, .5)], .001, .018, None), "tick-key": (.14, (1000, 6000, .7), [(700, 500, .6)], .001, .025, None),
    "typewriter": (.18, (600, 6000, 1), [(300, 150, .5)], .001, .04, None), "shutter": (.2, (900, 8000, 1), [(150, 90, .6)], .001, .035, None),
    "projector": (1.2, (300, 3500, .5), [(24, 24, .8)], .05, 1.5, (24, .9)), "whoosh-short": (.45, (300, 6000, 1), [], .12, .12, None),
    "whoosh-long": (1.0, (200, 5000, 1), [], .35, .3, None), "wind-rush": (1.4, (100, 2500, 1), [], .5, .45, (1.3, .4)),
    "rain-light": (1.5, (3000, 12000, .7), [], .2, 1.2, (60, .5)), "water-drop": (.4, None, [(1400, 500, 1)], .001, .06, None),
    "sub-hit": (1.6, None, [(48, 32, 1)], .004, .5, None), "sub-drone": (2.0, (30, 120, .3), [(55, 55, .8)], .6, 1.0, (.8, .3)),
    "bell-small": (1.8, None, [(1318, 1318, .6), (2640, 2640, .3), (3951, 3951, .15)], .001, .4, None),
    "bell-large": (3.0, None, [(220, 220, .7), (440, 440, .4), (661, 661, .25)], .002, 1.0, None), "glass-ping": (1.2, None, [(2093, 2093, .6), (3136, 3136, .3)], .001, .25, None),
    "chime": (1.6, None, [(880, 880, .5), (1320, 1320, .4), (1760, 1760, .3)], .001, .5, None), "steel-ring": (2.0, None, [(294, 294, .6), (441, 441, .35), (743, 743, .2)], .001, .55, None),
    "door-creak": (1.0, (400, 1800, .4), [(180, 320, .5)], .2, .4, (9, .5)), "footstep": (.25, (60, 600, 1), [(90, 60, .6)], .002, .05, None),
    "engine-hum": (2.0, (50, 400, .5), [(60, 62, .8), (120, 124, .4)], .4, 1.2, (14, .3)), "train-wheels": (1.6, (200, 1800, .7), [(70, 70, .3)], .1, 1.2, (7.5, .95)),
    "whistle": (1.2, (2000, 4000, .2), [(880, 860, .8)], .12, .5, (6, .15)), "telegraph": (.9, None, [(620, 620, .7)], .002, .6, (11, .95)),
    "heartbeat": (1.0, None, [(60, 42, 1)], .005, .18, (1.9, .95)), "coin-spin": (1.3, None, [(2500, 2500, .4), (3700, 3700, .2)], .002, .5, (28, .8)),
}


def synth(name, seed=1):
    ln, nz, tones, atk, dec, trem = R[name]
    n = int(ln * SR)
    t = np.arange(n) / SR
    x = np.zeros(n)
    if nz:
        lo, hi, lv = nz
        spec = np.fft.rfft(np.random.default_rng(seed).standard_normal(n))
        f = np.fft.rfftfreq(n, 1 / SR)
        sig = np.fft.irfft(spec * ((f >= lo) & (f <= hi)), n)
        x += sig / (sig.std() + 1e-9) * .3 * lv
    for f0, f1, lv in tones:
        freq = f0 + (f1 - f0) * (t / ln)
        x += lv * .3 * np.sin(2 * np.pi * np.cumsum(freq) / SR)
    env = (1 - np.exp(-t / max(atk, 1e-4))) * np.exp(-t / max(dec, 1e-3))
    if trem:
        rate, depth = trem
        env = env * (1 - depth + depth * (.5 + .5 * np.sin(2 * np.pi * rate * t)))
    x = x * env
    x *= np.clip((ln - t) / .01, 0, 1)
    pk = np.abs(x).max()
    return (x / pk * .8) if pk > 0 else x


for _n in R:
    reg("foley", _n, (lambda n: lambda seed=1: synth(n, seed))(_n))


def write_wav(path, mono):
    with wave.open(str(path), "wb") as o:
        o.setparams((1, 2, SR, 0, "NONE", "NONE"))
        o.writeframes(np.rint(np.clip(mono, -1, 1) * 32767).astype("<i2").tobytes())
