"""Word timings for a voiceover: PocketSphinx recognition (model ships with pip) matched to the script.

usage: python3 align.py vo.mp3 script.txt   -> timing.json
script.txt: one script line per line (one line = one beat). Words are cued as written, lower-case,
punctuation stripped ("24th" -> "24th", "Seward's" -> "sewards"); numbers like 1980 stay "1980".
Lines the voice never says (e.g. a date shown only on screen) get no word times and are reported.
"""
import sys, os, re, json, subprocess, difflib

FPS = 30


def norm(w): return re.sub(r"[^a-z0-9]", "", w.lower())


ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def say(n):
    if n < 20: return ONES[n].split()
    if n < 100: return [TENS[n // 10]] + (ONES[n % 10].split() if n % 10 else [])
    if n < 1000: return [ONES[n // 100], "hundred"] + (say(n % 100) if n % 100 else [])
    if n < 1_000_000: return say(n // 1000) + ["thousand"] + (say(n % 1000) if n % 1000 else [])
    return say(n // 1_000_000) + ["million"] + (say(n % 1_000_000) if n % 1_000_000 else [])


def expand(tok):
    """How a script token is probably spoken."""
    t = norm(tok)
    m = re.fullmatch(r"(\d+)(st|nd|rd|th)?", t)
    if not m: return [t] if t else []
    n = int(m.group(1))
    if 1100 <= n <= 1999 or 2010 <= n <= 2099:          # years: nineteen eighty
        hi, lo = divmod(n, 100)
        return say(hi) + (["hundred"] if lo == 0 else (["oh"] + say(lo) if lo < 10 else say(lo)))
    words = say(n)
    if m.group(2):                                       # ordinals: twenty fourth
        last = words[-1]
        ordmap = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth", "twelve": "twelfth"}
        words[-1] = ordmap.get(last, last[:-1] + "ieth" if last.endswith("y") else last + "th")
    return words


def recognise(mp3):
    from pocketsphinx import Decoder
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", mp3, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True).stdout
    d = Decoder(samprate=16000)
    d.start_utt(); d.process_raw(raw, full_utt=True); d.end_utt()
    out = []
    for s in d.seg():
        w = re.sub(r"\(\d+\)$", "", s.word)
        if w.startswith("<") or w.startswith("[") or w == "<sil>": continue
        out.append((norm(w), s.start_frame / 100, s.end_frame / 100))
    return out


def main(mp3, script_path, out="timing.json"):
    lines = [l.strip() for l in open(script_path, encoding="utf-8") if l.strip()]
    toks = []                                    # (line, original token, [spoken words])
    for li, l in enumerate(lines):
        for tok in l.split():
            e = expand(tok)
            if e: toks.append((li, norm(tok), e))
    flat = [(i, w) for i, (_, _, e) in enumerate(toks) for w in e]
    rec = recognise(mp3)
    sm = difflib.SequenceMatcher(None, [w for _, w in flat], [w for w, _, _ in rec], autojunk=False)
    t_of = {}
    for op, a0, a1, b0, b1 in sm.get_opcodes():
        # exact matches, and misheard words where the lengths line up one-to-one ("is" for "his")
        if op == "equal" or (op == "replace" and a1 - a0 == b1 - b0):
            for k in range(a1 - a0):
                t_of.setdefault(flat[a0 + k][0], rec[b0 + k][1])
    # lines with no recognised words at all are on-screen only
    spoken = {li for i, (li, _, _) in enumerate(toks) if i in t_of}
    known = sorted(t_of)
    words = []
    for i, (li, w, _) in enumerate(toks):
        if li not in spoken: continue
        if i in t_of: t = t_of[i]
        else:                                     # interpolate between matched neighbours on the same spoken run
            prev = max([k for k in known if k < i], default=None); nxt = min([k for k in known if k > i], default=None)
            if prev is None: t = t_of[nxt]
            elif nxt is None: t = t_of[prev] + 0.3 * (i - prev)
            else: t = t_of[prev] + (t_of[nxt] - t_of[prev]) * (i - prev) / (nxt - prev)
        words.append({"w": w, "t": round(t, 3), "f": round(t * FPS), "line": li})
    end = max((e for _, _, e in rec), default=0)
    json.dump({"words": words, "vo_end": end, "fps": FPS, "lines": lines, "unspoken": sorted(set(range(len(lines))) - spoken)},
              open(out, "w"), indent=0)
    hit = sum(1 for i in range(len(toks)) if i in t_of)
    print(f"{hit}/{len(toks)} script words matched; voice ends {end:.2f}s")
    for li, l in enumerate(lines):
        ws = [w for w in words if w["line"] == li]
        print(f"  line {li}: " + (f"{ws[0]['t']:6.2f}s  " if ws else "   (on screen only)  ") + l)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], *(sys.argv[3:4]))
