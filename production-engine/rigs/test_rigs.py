#!/usr/bin/env python3
"""Smoke tests: rigs render, mouths/expressions/blink change pixels,
lip-sync produces varied visemes from real voice lines."""
import os, sys
import numpy as np
sys.path.insert(0, os.path.expanduser("~/workspace/stph/production-engine"))
from rigs.characters import Mouth, Pose, render
from rigs.lipsync import LipSync, blink_at

def diff(a, b):
    return float(np.abs(np.asarray(a, dtype=np.int16) - np.asarray(b, dtype=np.int16)).mean())

for name in ("meera", "ramesh", "ghost"):
    base = render(name, Pose(), height=750)
    assert base.size[1] == 750 and np.asarray(base)[..., 3].max() == 255, name
    open_m = render(name, Pose(mouth=Mouth(.9, .8, 0, .6), expression="shock"), height=750)
    assert diff(base, open_m) > (0.08 if name == "ghost" else 0.5), f"{name} mouth/expression must change pixels"
    if name != "ghost":
        shut = render(name, Pose(blink=1.0), height=750)
        assert diff(base, shut) > 0.05, f"{name} blink must change pixels"
    print(name, "ok mouth-diff", round(diff(base, open_m), 2))

assert blink_at(0.06) > 0.9 and blink_at(1.5) == 0.0
voices = os.path.expanduser("~/workspace/stph/proof-v6/voices")
for line in (2, 3, 8, 11):
    ls = LipSync(f"{voices}/line{line:02d}.mp3")
    counts = ls.viseme_counts()
    assert len(counts) >= 3, (line, counts)
    assert ls.mouth_at(-1).openness == 0 and ls.amp_at(999) == 0
    print(f"line{line:02d}", round(ls.duration, 2), counts)
print("ALL RIG TESTS PASS")
