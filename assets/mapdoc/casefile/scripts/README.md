# Case file story - reference code

Example: "The Man Who Jumped" (D.B. Cooper), 1920x1080, 30 fps, 36 s.
Everything is drawn in code: Python 3, pycairo, numpy, opencv-python, Pillow, FFmpeg.

Quick start (see SKILL.md section 2 for fonts and the CC0 sound kit):
1. Put your voiceover here as `vo.mp3` and your script as `script.txt` (one line per scene).
2. `python3 align.py vo.mp3 script.txt`  -> timing.json
3. Copy `cooper.py` to `<story>.py` and write your scenes.
4. `python3 sheet.py 40,300,700 sheet.png <story>`  -> check stills
5. `SCENE=<story> python3 render.py`  -> out/<story>.mp4

`timing.json` and `script_cooper.txt` are the example's; align.py overwrites timing.json.
Sounds: SFX Kit by Wyzowl (CC0), via `npm pack @fastmotion/sfx`. Music: generated in audio.py (original, no licence needed).
